import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";

import type { db as applicationDb } from "@acme/db/client";
import type { MediaAwThreeVideoRequest } from "@acme/db/schema";
import type {
  listMediaAwThreeVideoExportsSchema,
  MediaAwThreeVideoInput,
} from "@acme/validators";
import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from "@acme/db";
import { db } from "@acme/db/client";
import { mediaAwThreeVideoExport as exports } from "@acme/db/schema";
import { deleteMediaHubObject, putMediaHubObject } from "@acme/storage";
import {
  MEDIA_H3_REFERENCE_VIDEO_FPS,
  MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES,
  MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES,
} from "@acme/validators";

import {
  awThreeApiOrigin,
  fetchAwThree,
  readAwThreeBytes,
  resolveAwThreeScene,
} from "./aw-three";
import { inspectH3ReferenceVideoBytes } from "./h3-reference-video";
import { previsChecksum } from "./previs-document";
import { isMediaGenerationWorkerEnabled } from "./worker-config";

type Database = typeof applicationDb;
type VideoExport = typeof exports.$inferSelect;
const pending = ["queued", "running"] as const;
const frameCount = MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES;
const pollMs = 5_000;
const leaseMs = 120_000;
const deadlineMs = 45 * 60_000;
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const awArtifactSchema = z.object({
  sha256,
  sizeBytes: z.int().positive().max(MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES),
  durationSeconds: z.number(),
  codec: z.literal("h264"),
  contentType: z.literal("video/mp4"),
});
const awSourceSchema = z.object({
  rendererRelease: z.string().min(1).max(160),
  rendererSha256: sha256,
  assetsSha256: sha256,
  chromiumVersion: z.string().min(1).max(80).optional(),
  backend: z.string().min(1).max(80).optional(),
});
const awStatusSchema = z.object({
  id: z.uuid(),
  status: z.enum([
    "queued",
    "running",
    "cancelling",
    "succeeded",
    "failed",
    "cancelled",
  ]),
  renderedFrames: z.int().min(0).max(frameCount),
  sceneSha256: sha256,
  mapVersion: z.string().min(1).max(160),
  request: z.object({
    cameraId: z.string(),
    startSeconds: z.number(),
    width: z.int(),
    height: z.int(),
    fps: z.literal(MEDIA_H3_REFERENCE_VIDEO_FPS),
    frameCount: z.literal(frameCount),
  }),
  source: awSourceSchema.optional(),
  artifact: awArtifactSchema.optional(),
  error: z.object({ code: z.string().regex(/^[A-Z0-9_]{1,80}$/i) }).optional(),
});

function videoConfig() {
  const origin = awThreeApiOrigin();
  if (!origin) return null;
  const tokenFile = process.env.MEDIA_HUB_AW_THREE_VIDEO_TOKEN_FILE?.trim();
  try {
    const token = (
      tokenFile
        ? readFileSync(tokenFile, "utf8")
        : process.env.MEDIA_HUB_AW_THREE_VIDEO_TOKEN
    )?.trim();
    return token ? { origin, token } : null;
  } catch {
    return null;
  }
}

export function isAwThreeVideoEnabled() {
  return Boolean(videoConfig());
}

function exportResult(job: VideoExport) {
  const {
    id,
    status,
    framesRendered,
    error,
    request,
    output,
    cancelRequestedAt,
    createdAt,
    updatedAt,
  } = job;
  const artifact = output && {
    id,
    contentType: "video/mp4" as const,
    checksum: output.checksum,
    sizeBytes: output.sizeBytes,
    width: output.width,
    height: output.height,
    fps: output.fps,
    frameCount: output.frameCount,
    durationSeconds: output.durationSeconds,
    source: {
      ...request,
      exportId: job.remoteId,
      rendererRelease: output.rendererRelease,
      rendererSha256: output.rendererSha256,
      assetsSha256: output.assetsSha256,
      chromiumVersion: output.chromiumVersion,
      backend: output.backend,
    },
    url: `/api/media-hub/previs-artifacts/${id}`,
  };
  return {
    id,
    status,
    framesRendered,
    frameCount: request.frameCount,
    error,
    artifact,
    cancelRequestedAt,
    createdAt,
    updatedAt,
  };
}

function exportKey(owner: string, idempotencyKey: string) {
  return and(
    eq(exports.ownerUserId, owner),
    eq(exports.idempotencyKey, idempotencyKey),
  );
}

function replayExport(job: VideoExport, requestHash: string) {
  if (job.requestHash !== requestHash)
    throw new TRPCError({
      code: "CONFLICT",
      message: "同一个幂等键已用于不同的 AW Three 导出请求",
    });
  return exportResult(job);
}

async function reserveExport(
  database: Database,
  owner: string,
  idempotencyKey: string,
  requestHash: string,
  request: MediaAwThreeVideoRequest,
) {
  const [created] = await database
    .insert(exports)
    .values({
      id: randomUUID(),
      ownerUserId: owner,
      idempotencyKey,
      requestHash,
      request,
    })
    .onConflictDoNothing({
      target: [exports.ownerUserId, exports.idempotencyKey],
    })
    .returning();
  if (created) return exportResult(created);
  const [concurrent] = await database
    .select()
    .from(exports)
    .where(exportKey(owner, idempotencyKey));
  if (!concurrent) throw new Error("AW Three export reservation was lost");
  return replayExport(concurrent, requestHash);
}

export async function createAwThreeVideoExport(
  database: Database,
  owner: string,
  input: MediaAwThreeVideoInput,
  idempotencyKey: string,
) {
  const requestHash = previsChecksum(input);
  const [existing] = await database
    .select()
    .from(exports)
    .where(exportKey(owner, idempotencyKey));
  if (existing) return replayExport(existing, requestHash);
  if (input.scene.mapId !== "rail-forward-meet")
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "AW Three 运动参考首版支持邻线对向会车地图",
    });
  const config = videoConfig();
  if (!config)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "当前部署尚未启用 AW Three 视频导出",
    });
  const resolved = await resolveAwThreeScene(
    config.origin,
    input.scene,
    AbortSignal.timeout(10_000),
  );
  if (!resolved.sceneSha256)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "AW Three 未返回可锁定的场景校验值",
    });
  if (!resolved.scene.cameras.some(({ id }) => id === input.cameraId))
    throw new TRPCError({ code: "BAD_REQUEST", message: "场景没有所选机位" });
  return reserveExport(database, owner, idempotencyKey, requestHash, {
    ...input,
    scene: resolved.scene,
    sceneSha256: resolved.sceneSha256,
    projectId: resolved.project.id,
    mapId: resolved.map.id,
    mapVersion: resolved.map.version,
    fps: MEDIA_H3_REFERENCE_VIDEO_FPS,
    frameCount,
  });
}

function ownerQuery(owner: string, id: string) {
  return and(eq(exports.id, id), eq(exports.ownerUserId, owner));
}

async function ownedAwThreeVideoExport(
  database: Database,
  owner: string,
  id: string,
) {
  const [job] = await database
    .select()
    .from(exports)
    .where(ownerQuery(owner, id));
  if (!job)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "AW Three 导出任务不存在",
    });
  return job;
}

export async function getAwThreeVideoExport(
  database: Database,
  owner: string,
  id: string,
) {
  return exportResult(await ownedAwThreeVideoExport(database, owner, id));
}

export async function listAwThreeVideoExports(
  database: Database,
  owner: string,
  input: z.output<typeof listMediaAwThreeVideoExportsSchema>,
) {
  const { page, pageSize, status } = input;
  const rows = await database
    .select({
      id: exports.id,
      status: exports.status,
      framesRendered: exports.framesRendered,
      cancelRequestedAt: exports.cancelRequestedAt,
      createdAt: exports.createdAt,
      cameraId: sql<string>`${exports.request}->>'cameraId'`,
      startSeconds: sql<number>`(${exports.request}->>'startSeconds')::double precision`,
      width: sql<number>`(${exports.request}->>'width')::integer`,
      height: sql<number>`(${exports.request}->>'height')::integer`,
    })
    .from(exports)
    .where(
      and(
        eq(exports.ownerUserId, owner),
        status ? eq(exports.status, status) : undefined,
      ),
    )
    .orderBy(desc(exports.createdAt), desc(exports.id))
    .limit(pageSize + 1)
    .offset((page - 1) * pageSize);
  return {
    items: rows.slice(0, pageSize),
    page,
    pageSize,
    hasMore: rows.length > pageSize,
  };
}

export async function retryAwThreeVideoExport(
  database: Database,
  owner: string,
  id: string,
  idempotencyKey: string,
) {
  const original = await ownedAwThreeVideoExport(database, owner, id);
  const requestHash = previsChecksum({ retryOf: original.id });
  const [existing] = await database
    .select()
    .from(exports)
    .where(exportKey(owner, idempotencyKey));
  if (existing) return replayExport(existing, requestHash);
  if (original.status !== "failed" && original.status !== "canceled")
    throw new TRPCError({
      code: "CONFLICT",
      message: "只有失败或已取消的 AW Three 导出可以重试",
    });
  if (!videoConfig())
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "当前部署尚未启用 AW Three 视频导出",
    });
  return reserveExport(
    database,
    owner,
    idempotencyKey,
    requestHash,
    original.request,
  );
}

export async function cancelAwThreeVideoExport(
  database: Database,
  owner: string,
  id: string,
) {
  const now = new Date();
  const [updated] = await database
    .update(exports)
    .set({
      status: sql`case when ${exports.status} = 'queued' then 'canceled' else ${exports.status} end`,
      cancelRequestedAt: now,
      nextCheckAt: now,
      updatedAt: now,
    })
    .where(
      and(
        ownerQuery(owner, id),
        inArray(exports.status, pending),
        isNull(exports.cancelRequestedAt),
      ),
    )
    .returning();
  return updated
    ? exportResult(updated)
    : getAwThreeVideoExport(database, owner, id);
}

export async function findOwnedAwThreeVideoArtifact(
  database: Database,
  owner: string,
  id: string,
) {
  const [job] = await database
    .select()
    .from(exports)
    .where(and(ownerQuery(owner, id), eq(exports.status, "succeeded")));
  if (!job?.output) return null;
  const { artifact } = exportResult(job);
  return (
    artifact && {
      ...artifact,
      storageKey: job.output.storageKey,
      createdAt: job.updatedAt,
    }
  );
}

class RemoteExportError extends Error {
  constructor(
    message: string,
    readonly retryMs?: number,
  ) {
    super(message);
  }
}

type VideoConfig = NonNullable<ReturnType<typeof videoConfig>>;

async function remoteRequest(
  config: VideoConfig,
  path: string,
  options: {
    method: "POST" | "GET";
    body?: unknown;
    mp4?: boolean;
    idempotencyKey?: string;
    cancel?: boolean;
  },
) {
  const signal = AbortSignal.timeout(options.mp4 ? 30_000 : 10_000);
  let response;
  try {
    response = await fetchAwThree(config.origin, path, {
      method: options.method,
      signal,
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: options.mp4 ? "video/mp4" : "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.idempotencyKey
          ? { "Idempotency-Key": options.idempotencyKey }
          : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new RemoteExportError("AW Three 视频服务暂时不可达", pollMs);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    if (options.cancel && (response.status === 404 || response.status === 409))
      return null;
    if (response.status === 429 || response.status >= 500) {
      const seconds =
        Number(response.headers.get("retry-after")) || pollMs / 1000;
      throw new RemoteExportError(
        `AW Three 视频服务暂时不可用（${response.status}）`,
        Math.max(pollMs, Math.min(seconds * 1000, 60_000)),
      );
    }
    throw new RemoteExportError(
      `AW Three 拒绝视频导出请求（${response.status}）`,
    );
  }
  if (
    response.headers.get("content-type")?.split(";")[0]?.trim() !==
    (options.mp4 ? "video/mp4" : "application/json")
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new RemoteExportError("AW Three 视频服务返回了错误的媒体类型");
  }
  try {
    return await readAwThreeBytes(
      response,
      options.mp4 ? MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES : 32_768,
    );
  } catch (error) {
    if (error instanceof TRPCError) throw new RemoteExportError(error.message);
    throw new RemoteExportError("AW Three 视频响应未完整下载", pollMs);
  }
}

const remoteExportsPath = "/api/v1/video-exports";

function parseAwStatus(body: Buffer | null) {
  if (!body) throw new RemoteExportError("AW Three 视频任务没有返回状态");
  return awStatusSchema.parse(JSON.parse(body.toString("utf8")));
}

async function claimExport(database: Database) {
  return database.transaction(async (tx) => {
    const now = new Date();
    const [job] = await tx
      .select()
      .from(exports)
      .where(
        and(
          inArray(exports.status, pending),
          lte(exports.nextCheckAt, now),
          or(isNull(exports.leaseExpiresAt), lte(exports.leaseExpiresAt, now)),
        ),
      )
      .orderBy(asc(exports.nextCheckAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!job) return null;
    const leaseId = randomUUID();
    await tx
      .update(exports)
      .set({
        leaseId,
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
        status: "running",
        updatedAt: now,
      })
      .where(eq(exports.id, job.id));
    return { ...job, leaseId };
  });
}

export async function runAwThreeVideoExportTick(database: Database) {
  const config = videoConfig();
  if (!config) return false;
  const job = await claimExport(database);
  if (!job) return false;
  const lease = and(eq(exports.id, job.id), eq(exports.leaseId, job.leaseId));
  let uploadedKey: string | undefined;
  const update = (
    values: Partial<typeof exports.$inferInsert>,
    acceptCancel = false,
  ) =>
    database
      .update(exports)
      .set({
        leaseId: null,
        leaseExpiresAt: null,
        updatedAt: new Date(),
        nextCheckAt: new Date(Date.now() + pollMs),
        ...values,
      })
      .where(
        acceptCancel ? lease : and(lease, isNull(exports.cancelRequestedAt)),
      )
      .returning({ id: exports.id });
  try {
    if (
      !job.cancelRequestedAt &&
      Date.now() - job.createdAt.getTime() > deadlineMs
    )
      throw new RemoteExportError("AW Three 视频导出超过等待时限");
    const requested = job.request;
    const {
      scene,
      cameraId,
      startSeconds,
      width,
      height,
      fps,
      frameCount: frames,
    } = requested;
    const status = parseAwStatus(
      job.remoteId
        ? await remoteRequest(config, `${remoteExportsPath}/${job.remoteId}`, {
            method: "GET",
          })
        : await remoteRequest(config, remoteExportsPath, {
            method: "POST",
            idempotencyKey: job.id,
            body: {
              scene,
              cameraId,
              startSeconds,
              width,
              height,
              fps,
              frameCount: frames,
            },
          }),
    );
    if (job.remoteId && status.id !== job.remoteId)
      throw new RemoteExportError("AW Three 返回了不同的导出任务 ID");
    if (!job.remoteId) {
      const [mapped] = await database
        .update(exports)
        .set({ remoteId: status.id })
        .where(lease)
        .returning({ id: exports.id });
      if (!mapped) return true;
    }
    const path = `${remoteExportsPath}/${status.id}`;
    if (job.cancelRequestedAt) {
      if (status.status === "running" || status.status === "queued") {
        await remoteRequest(config, `${path}/cancel`, {
          method: "POST",
          cancel: true,
        });
        await update({ error: null }, true);
      } else if (status.status === "cancelling") {
        await update({ error: null }, true);
      } else {
        await update({ status: "canceled", error: null }, true);
      }
      return true;
    }
    if (
      status.sceneSha256 !== requested.sceneSha256 ||
      status.mapVersion !== requested.mapVersion ||
      status.request.cameraId !== cameraId ||
      status.request.startSeconds !== startSeconds ||
      status.request.width !== width ||
      status.request.height !== height
    ) {
      if (status.status === "running" || status.status === "queued")
        await remoteRequest(config, `${path}/cancel`, {
          method: "POST",
          cancel: true,
        });
      throw new RemoteExportError(
        "AW Three 视频任务与锁定的场景、机位或取样参数不符",
      );
    }
    const framesRendered = Math.max(job.framesRendered, status.renderedFrames);
    if (status.status !== "succeeded") {
      const localStatus =
        status.status === "failed"
          ? "failed"
          : status.status === "cancelled"
            ? "canceled"
            : "running";
      await update({
        status: localStatus,
        framesRendered,
        error: status.error?.code ?? null,
      });
      return true;
    }
    const receipt = status.artifact;
    const source = status.source;
    if (!receipt || !source || status.renderedFrames !== frameCount)
      throw new RemoteExportError("AW Three 视频回执未包含完整的产物和来源");
    const content = await remoteRequest(config, `${path}/file`, {
      method: "GET",
      mp4: true,
    });
    if (content?.length !== receipt.sizeBytes)
      throw new RemoteExportError("AW Three 视频产物大小与回执不符");
    const actual = await inspectH3ReferenceVideoBytes(content, requested, true);
    if (actual.checksum !== `sha256:${receipt.sha256}`)
      throw new RemoteExportError("AW Three 视频产物 SHA-256 与回执不符");
    if (Math.abs(actual.durationSeconds - receipt.durationSeconds) > 0.002)
      throw new RemoteExportError("AW Three 视频产物时长与回执不符");
    uploadedKey = `media-hub/previs/${job.ownerUserId}/aw-three/${job.id}/${job.leaseId}.mp4`;
    await putMediaHubObject(uploadedKey, content, "video/mp4");
    const [published] = await update({
      status: "succeeded",
      framesRendered: frameCount,
      error: null,
      output: {
        ...actual,
        storageKey: uploadedKey,
        sizeBytes: content.length,
        ...source,
      },
    });
    if (published) uploadedKey = undefined;
  } catch (error) {
    if (
      !(
        error instanceof RemoteExportError ||
        error instanceof TRPCError ||
        error instanceof z.ZodError ||
        error instanceof SyntaxError
      )
    ) {
      // A storage or database failure can be retried with the same upstream job.
      throw error;
    }
    const retryMs =
      error instanceof RemoteExportError ? error.retryMs : undefined;
    const expiresFrom = job.cancelRequestedAt ?? job.createdAt;
    const expired = Date.now() - expiresFrom.getTime() > deadlineMs;
    const message =
      error instanceof RemoteExportError || error instanceof TRPCError
        ? error.message
        : "AW Three 视频服务返回了无效的任务回执";
    await update(
      retryMs && !expired
        ? { nextCheckAt: new Date(Date.now() + retryMs), error: message }
        : { status: "failed", error: message },
      Boolean(job.cancelRequestedAt),
    );
  } finally {
    if (uploadedKey) {
      const [current] = await database
        .select({ output: exports.output })
        .from(exports)
        .where(eq(exports.id, job.id));
      if (current?.output?.storageKey !== uploadedKey)
        await deleteMediaHubObject(uploadedKey).catch(() => undefined);
    }
    // Cancellation may have arrived while the current poll was in flight.
    await database
      .update(exports)
      .set({ leaseId: null, leaseExpiresAt: null })
      .where(and(lease, sql`${exports.cancelRequestedAt} is not null`));
  }
  return true;
}

let started = false;
let busy = false;
export function startAwThreeVideoExportScheduler() {
  if (
    started ||
    process.env.NODE_ENV === "test" ||
    process.env.MEDIA_HUB_PREVIS_ENABLED === "false" ||
    !isMediaGenerationWorkerEnabled() ||
    !videoConfig()
  )
    return;
  started = true;
  const tick = () => {
    if (busy || process.env.MEDIA_HUB_PREVIS_ENABLED === "false") return;
    busy = true;
    void runAwThreeVideoExportTick(db)
      .catch((error) => console.error("AW Three 视频导出队列错误", error))
      .finally(() => {
        busy = false;
      });
  };
  setInterval(tick, 2000).unref();
  tick();
}
