import { TRPCError } from "@trpc/server";
import { Agent, fetch as undiciFetch } from "undici";
import { z } from "zod/v4";

import type { db } from "@acme/db/client";
import type { MediaAwThreeCaptureSource } from "@acme/db/schema";
import type {
  MediaAwThreeCaptureInput,
  MediaAwThreeScene,
} from "@acme/validators";
import { and, desc, eq, isNull } from "@acme/db";
import { mediaImageAsset, mediaImageAwThreeSource } from "@acme/db/schema";
import {
  AW_THREE_SCENE_MAX_BYTES,
  mediaAwThreeSceneSchema,
  WHITE_MODEL_PNG_MAX_BYTES,
} from "@acme/validators";

import { registerWhiteModelPng } from "./white-model-png";

const legacyMaps = ["hxd2b-0196", "rail-forward-meet"];
const pilotMaps = ["hxd2b-0196", "ss4-662", "rail-forward-meet"];
// Requests to the configured renderer must bypass the global Meta API proxy.
const awThreeDispatcher = new Agent({ connect: { timeout: 10_000 } });
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const resolvedSceneSchema = z.object({
  scene: mediaAwThreeSceneSchema,
  sceneSha256: sha256.optional(),
  map: z.object({ id: z.string(), version: z.string().min(1).max(160) }),
  project: z.object({ id: z.string() }),
});
const captureProvenanceSchema = z.object({
  rendererRelease: z.string().min(1).max(160),
  rendererSha256: sha256,
  assetsSha256: sha256,
  sceneSha256: sha256,
  mapVersion: z.string().min(1).max(160),
  chromiumVersion: z.string().min(1).max(80).optional(),
  renderBackend: z.string().min(1).max(80).optional(),
});

function configuredOrigin(value?: string) {
  const url = URL.parse(value?.trim() ?? "");
  if (
    url &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash
  )
    return url.origin;
  return null;
}

function captureConfig() {
  const apiOrigin = awThreeApiOrigin();
  const studioOrigin = process.env.MEDIA_HUB_AW_THREE_STUDIO_ORIGIN?.trim();
  const studioUrl = studioOrigin ? configuredOrigin(studioOrigin) : apiOrigin;
  if (!apiOrigin || !studioUrl) return null;
  const release = process.env.MEDIA_HUB_AW_THREE_RELEASE?.trim();
  const legacyRelease = release && release.length <= 160 ? release : undefined;
  return { apiOrigin, studioUrl, legacyRelease };
}

export function awThreeApiOrigin() {
  return configuredOrigin(process.env.MEDIA_HUB_AW_THREE_ORIGIN);
}

export function getAwThreeStudio() {
  const config = captureConfig();
  return config ? { url: config.studioUrl, mapIds: pilotMaps } : null;
}

export function fetchAwThree(
  origin: string,
  path: string,
  options: NonNullable<Parameters<typeof undiciFetch>[1]>,
) {
  return undiciFetch(new URL(path, origin), {
    ...options,
    redirect: "error",
    dispatcher: awThreeDispatcher,
  });
}

export async function readAwThreeBytes(
  response: Awaited<ReturnType<typeof undiciFetch>>,
  limit: number,
) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return Buffer.concat(chunks, size);
      const bytes: unknown = chunk.value;
      if (!(bytes instanceof Uint8Array)) {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: "AW Three 返回了无效的文件内容",
        });
      }
      size += bytes.byteLength;
      if (size > limit) {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: "AW Three 返回的内容超过大小限制",
        });
      }
      chunks.push(bytes);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function requestAwThree(input: {
  origin: string;
  path: "/api/v1/scenes/resolve" | "/api/v1/captures";
  body: string;
  contentType: "application/json" | "image/png";
  limit: number;
  signal: AbortSignal;
}) {
  try {
    const response = await fetchAwThree(input.origin, input.path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: input.contentType,
      },
      body: input.body,
      signal: input.signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 429) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "AW Three 正在渲染其他静帧，请稍后重试",
        });
      }
      if (response.status === 400) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "AW Three 无法接受该场景或机位，请重新导出场景配置",
        });
      }
      throw new TRPCError({
        code: "BAD_GATEWAY",
        message: `AW Three 服务返回错误（${response.status}）`,
      });
    }
    if (
      response.headers.get("content-type")?.split(";")[0]?.trim() !==
      input.contentType
    ) {
      await response.body?.cancel().catch(() => undefined);
      throw new TRPCError({
        code: "BAD_GATEWAY",
        message: "AW Three 返回了意外的文件类型",
      });
    }
    return {
      bytes: await readAwThreeBytes(response, input.limit),
      headers: response.headers,
    };
  } catch (cause) {
    if (cause instanceof TRPCError) throw cause;
    throw new TRPCError({
      code: input.signal.aborted ? "GATEWAY_TIMEOUT" : "BAD_GATEWAY",
      message: input.signal.aborted
        ? "AW Three 静帧渲染超时"
        : "无法连接 AW Three",
      cause,
    });
  }
}

function captureProvenance(
  headers: Pick<Headers, "get">,
  resolved: z.infer<typeof resolvedSceneSchema>,
  legacyRelease?: string,
) {
  const raw = {
    rendererRelease: headers.get("x-aw-renderer-release"),
    rendererSha256: headers.get("x-aw-renderer-sha256"),
    assetsSha256: headers.get("x-aw-assets-sha256"),
    sceneSha256: headers.get("x-aw-scene-sha256"),
    mapVersion: headers.get("x-aw-map-version"),
    chromiumVersion: headers.get("x-aw-chromium-version") ?? undefined,
    renderBackend: headers.get("x-aw-render-backend") ?? undefined,
  };
  if (
    !resolved.sceneSha256 &&
    legacyRelease &&
    !Object.values(raw).some((value) => value != null)
  )
    return { rendererRelease: legacyRelease };

  let provenance: z.infer<typeof captureProvenanceSchema>;
  try {
    provenance = captureProvenanceSchema.parse({
      ...raw,
      mapVersion:
        raw.mapVersion === null ? null : decodeURIComponent(raw.mapVersion),
    });
    if (!resolved.sceneSha256)
      throw new Error("Missing resolved scene checksum");
  } catch (cause) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "AW Three 返回的静帧来源信息不完整或无效",
      cause,
    });
  }
  if (
    provenance.sceneSha256 !== resolved.sceneSha256 ||
    provenance.mapVersion !== resolved.map.version
  ) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "AW Three 实际使用的场景或地图版本与解析结果不一致，请重新渲染",
    });
  }
  const { mapVersion: _verifiedMapVersion, ...source } = provenance;
  return source;
}

export async function resolveAwThreeScene(
  origin: string,
  scene: MediaAwThreeScene,
  signal: AbortSignal,
) {
  if (!pilotMaps.includes(scene.mapId)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "AW Three 试点支持 HXD2B 0196、SS4-662 和邻线对向会车",
    });
  }
  const body = JSON.stringify(scene);
  if (Buffer.byteLength(body) > AW_THREE_SCENE_MAX_BYTES) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "场景配置超过 60 KiB",
    });
  }
  const { bytes: resolvedBytes } = await requestAwThree({
    origin,
    path: "/api/v1/scenes/resolve",
    body,
    contentType: "application/json",
    limit: 128 * 1024,
    signal,
  });
  try {
    const resolved = resolvedSceneSchema.parse(
      JSON.parse(resolvedBytes.toString("utf8")),
    );
    if (
      resolved.map.id !== scene.mapId ||
      resolved.scene.mapId !== resolved.map.id ||
      resolved.scene.projectId !== resolved.project.id ||
      (scene.projectId && resolved.project.id !== scene.projectId)
    )
      throw new Error("Unexpected AW Three scene scope");
    return resolved;
  } catch (cause) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "AW Three 返回的场景与请求不匹配",
      cause,
    });
  }
}

export async function captureAwThree(
  database: typeof db,
  owner: string,
  input: MediaAwThreeCaptureInput,
) {
  const config = captureConfig();
  if (!config)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "当前部署尚未配置 AW Three",
    });
  const signal = AbortSignal.timeout(65_000);
  const resolved = await resolveAwThreeScene(
    config.apiOrigin,
    input.scene,
    signal,
  );
  if (
    !resolved.sceneSha256 &&
    (!config.legacyRelease || !legacyMaps.includes(resolved.map.id))
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "该地图需要支持静帧来源信息的 AW Three 版本",
    });
  }
  const { cameraId, width, height, timeSeconds } = input;
  if (!resolved.scene.cameras.some((camera) => camera.id === cameraId)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "场景没有所选机位" });
  }
  const captureBody = JSON.stringify({
    scene: resolved.scene,
    cameraId,
    width,
    height,
    timeSeconds,
  });
  if (Buffer.byteLength(captureBody) > 64 * 1024) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "解析后的场景配置超过出图接口上限",
    });
  }
  const { bytes: content, headers } = await requestAwThree({
    origin: config.apiOrigin,
    path: "/api/v1/captures",
    body: captureBody,
    contentType: "image/png",
    limit: WHITE_MODEL_PNG_MAX_BYTES,
    signal,
  });
  const provenance = captureProvenance(headers, resolved, config.legacyRelease);
  const source: MediaAwThreeCaptureSource = {
    projectId: resolved.project.id,
    mapId: resolved.map.id,
    mapVersion: resolved.map.version,
    ...provenance,
    scene: resolved.scene,
    cameraId,
    timeSeconds,
    width,
    height,
  };
  const asset = await registerWhiteModelPng({
    database,
    owner,
    filename: `aw-three-${source.mapId}-${cameraId}.png`,
    content,
    awThreeSource: source,
  });
  return { asset, source };
}

export async function listAwThreeSources(
  database: typeof db,
  owner: string,
  assetId: string,
) {
  const asset = await database.query.mediaImageAsset.findFirst({
    columns: { id: true, checksum: true },
    where: and(
      eq(mediaImageAsset.id, assetId),
      eq(mediaImageAsset.ownerUserId, owner),
      isNull(mediaImageAsset.deletedAt),
    ),
  });
  if (!asset)
    throw new TRPCError({ code: "NOT_FOUND", message: "图片素材不存在" });
  const sources = await database
    .select({
      source: mediaImageAwThreeSource.source,
      snapshotChecksum: mediaImageAwThreeSource.snapshotChecksum,
      createdAt: mediaImageAwThreeSource.createdAt,
    })
    .from(mediaImageAwThreeSource)
    .where(eq(mediaImageAwThreeSource.assetId, asset.id))
    .orderBy(desc(mediaImageAwThreeSource.createdAt))
    .limit(25);
  return { assetId: asset.id, checksum: asset.checksum, sources };
}
