import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { inferRouterOutputs } from "@trpc/server";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { MediaHubAppRouter } from "@acme/api";
import type { db as applicationDb } from "@acme/db/client";
import { eq } from "@acme/db";
import { migrate } from "@acme/db/migrate";
import {
  mediaApiToken,
  mediaAwThreeVideoExport,
  mediaImageAsset,
  mediaImageJob,
  mediaImageJobInput,
  mediaPrevisArtifact,
  user,
} from "@acme/db/schema";

import { seedLegacyPrevis } from "./helpers/legacy-previs";
import { closeTestServer, configureTestDockerHost } from "./helpers/postgres";

const outputStorage = vi.hoisted(() => ({
  get: vi.fn(),
  getBytes: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@acme/storage", async (original) => ({
  ...(await original<typeof import("@acme/storage")>()),
  getMediaHubObjectResponse: outputStorage.get,
  getMediaHubObject: outputStorage.getBytes,
  putMediaHubObject: outputStorage.put,
  deleteMediaHubObject: outputStorage.remove,
}));

let handlers: typeof import("../lib/agent-previs");
let renderHandlers: typeof import("../lib/agent-previs-render");
let database: typeof applicationDb;
let container: StartedPostgreSqlContainer | undefined;
const owner = "previs-owner";
const other = "previs-other";
const tokens = {
  owner: "mh_agent_previs_owner_token",
  other: "mh_agent_previs_other_token",
};
function request(
  method: string,
  body?: unknown,
  key?: string,
  token: string = tokens.owner,
) {
  return new Request("http://previs.test/api/v1/previs", {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("AW Three and archived white-model HTTP services", () => {
  beforeAll(async () => {
    configureTestDockerHost();
    container = await new PostgreSqlContainer(
      process.env.TEST_POSTGRES_IMAGE ?? "postgres:17",
    ).start();
    process.env.POSTGRES_URL = container.getConnectionUri();
    process.env.NODE_ENV = "development";
    process.env.MEDIA_HUB_GENERATION_WORKER_ENABLED = "false";
    process.env.APP_URL = "http://previs.test";
    process.env.AUTH_SECRET = "previs-integration-test-secret";
    process.env.MEDIA_HUB_CRYPTO_KEY = Buffer.alloc(32, 9).toString("base64");
    database = (await import("@acme/db/client")).db;
    await migrate(database, {
      migrationsFolder: fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    });
    await database.insert(user).values(
      [owner, other].map((id) => ({
        id,
        name: id,
        email: `${id}@test.invalid`,
        emailVerified: true,
        role: "member",
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    );
    await database.insert(mediaApiToken).values([
      {
        id: "previs-owner-token",
        label: "Test",
        tokenHash: createHash("sha256").update(tokens.owner).digest("hex"),
        tokenEnc: "not-used",
        createdBy: owner,
      },
      {
        id: "previs-other-token",
        label: "Test",
        tokenHash: createHash("sha256").update(tokens.other).digest("hex"),
        tokenEnc: "not-used",
        createdBy: other,
      },
    ]);
    handlers = await import("../lib/agent-previs");
    renderHandlers = await import("../lib/agent-previs-render");
  }, 120_000);

  afterAll(async () => {
    try {
      await database?.$client.end({ timeout: 5 });
    } finally {
      await container?.stop();
    }
  });

  it("keeps original scene, source, batch and PNG IDs accessible to their owner", async () => {
    const retired = handlers.handleRetiredPrevisWrite();
    expect(retired.status).toBe(410);
    expect(await retired.json()).toMatchObject({ error: { code: "GONE" } });
    const bytes = Buffer.from("historic-fixture-png");
    const saved = await seedLegacyPrevis(database, owner, bytes);
    const scenes = await handlers.handlePrevisList(request("GET"));
    expect(scenes.status).toBe(200);
    expect(await scenes.json()).toMatchObject({
      items: [{ id: saved.sceneId }],
    });
    const scene = await handlers.handlePrevisGet(request("GET"), saved.sceneId);
    expect(scene.status).toBe(200);
    expect(await scene.json()).toMatchObject({
      revision: { id: saved.revisionId },
    });
    const source = await handlers.handlePrevisRevisionSource(
      request("GET"),
      saved.revisionId,
    );
    expect(source.status).toBe(200);
    expect(await source.json()).toMatchObject({
      engineVersion: "0.20.0",
      checksum: "sha256:archived-document",
    });
    const items = await renderHandlers.handlePrevisRenderItems(
      request("GET"),
      saved.renderId,
    );
    expect(await items.json()).toMatchObject({
      items: [
        {
          artifact: {
            id: saved.artifact.id,
            checksum: saved.artifact.checksum,
          },
        },
      ],
    });
    outputStorage.get.mockResolvedValueOnce({
      body: bytes,
      contentLength: bytes.length,
    });
    const download = await renderHandlers.handlePrevisArtifactDownload(
      request("GET"),
      saved.artifact.id,
    );
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(bytes);
    const imported = await renderHandlers.handlePrevisImagesImport(
      request("POST", { artifact_ids: [saved.artifact.id] }),
      saved.renderId,
    );
    expect(imported.status).toBe(200);
    expect(await imported.json()).toMatchObject({
      assets: [{ artifactId: saved.artifact.id, assetId: expect.any(String) }],
    });
    const otherRequest = request("GET", undefined, undefined, tokens.other);
    expect(
      (await handlers.handlePrevisGet(otherRequest, saved.sceneId)).status,
    ).toBe(404);
    expect(
      (
        await handlers.handlePrevisRevisionSource(
          otherRequest,
          saved.revisionId,
        )
      ).status,
    ).toBe(404);
    expect(
      (await renderHandlers.handlePrevisRenderGet(otherRequest, saved.renderId))
        .status,
    ).toBe(404);
    expect(
      (
        await renderHandlers.handlePrevisArtifactDownload(
          otherRequest,
          saved.artifact.id,
        )
      ).status,
    ).toBe(404);
  });

  it("hands independent seeded images off to the caller without publishing a template or output to the library", async () => {
    const batchApi = await import("../lib/agent-image-batch");
    const { artifact, revisionId } = await seedLegacyPrevis(
      database,
      owner,
      Buffer.from("legacy layout"),
      { frame: 7 },
    );
    const variation = {
      camera_framing: "Match the wide downward view in the render reference",
      seat_layout: "Right seat turned toward the aisle",
      person_placement: "Seated in the left driver's seat",
      body_build: "Stocky, with a wider torso and ordinary seated posture",
      wardrobe: "Navy railway workwear",
      interior_props: "An enamel kettle on the center floor plate",
      outside_environment: "Tree-lined rail corridor",
      lighting: "Soft overcast light",
    };
    const items = [
      {
        item_id: "ydc-raised-hand",
        seed: 31,
        prompt: "Raise left hand",
        variation,
      },
      { item_id: "ydc-console", seed: 32, prompt: "Reach for console" },
    ].map((item) => ({ ...item, previs_artifact_id: artifact.id }));
    const body = { width: 64, height: 64, items };
    const key = crypto.randomUUID();

    expect(
      (await batchApi.handleImageBatchCreate(request("POST", body))).status,
    ).toBe(400);
    expect(
      (
        await batchApi.handleImageBatchCreate(
          request("POST", body, key, tokens.other),
        )
      ).status,
    ).toBe(404);
    const responses = await Promise.all(
      [1, 2].map(() =>
        batchApi.handleImageBatchCreate(request("POST", body, key)),
      ),
    );
    expect(responses.map(({ status }) => status)).toEqual([202, 202]);
    type Batch = Awaited<
      ReturnType<(typeof import("@acme/api"))["getImageBatch"]>
    >;
    const batch = (await responses[0]!.json()) as Batch;
    expect(await responses[1]!.json()).toEqual(batch);
    expect(batch).toMatchObject({ status: "queued", counts: { queued: 2 } });
    expect(batch.items.map(({ itemId, seed }) => [itemId, seed])).toEqual(
      items.map((item) => [item.item_id, item.seed]),
    );
    expect(batch.items[0]?.variation).toEqual(variation);
    const variedJob = await database.query.mediaImageJob.findFirst({
      where: eq(mediaImageJob.id, batch.items[0]!.jobId),
    });
    expect(variedJob?.prompt).toMatch(/^Raise left hand\n/);
    for (const instruction of Object.values(variation))
      expect(variedJob?.prompt).toContain(instruction);
    expect(batch.items[0]?.whiteModel).toMatchObject({
      artifactId: artifact.id,
      revisionId,
      frame: 7,
      checksum: artifact.checksum,
    });
    expect(
      (
        await batchApi.handleImageBatchCreate(
          request("POST", { ...body, width: 96 }, key),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await batchApi.handleImageBatchGet(
          request("GET", undefined, undefined, tokens.other),
          batch.id,
        )
      ).status,
    ).toBe(404);
    expect(
      (await batchApi.handleImageBatchRelease(request("DELETE"), batch.id))
        .status,
    ).toBe(409);

    const [seed] = await database
      .select()
      .from(mediaPrevisArtifact)
      .where(eq(mediaPrevisArtifact.id, artifact.id));
    const input = await database.query.mediaImageAsset.findFirst({
      where: eq(mediaImageAsset.id, seed!.imageAssetId!),
    });
    expect(input).toMatchObject({
      storageKey: artifact.storageKey,
      deletedAt: expect.any(Date),
    });
    const [success, failure] = batch.items;
    for (const item of batch.items) {
      const refs = await database
        .select()
        .from(mediaImageJobInput)
        .where(eq(mediaImageJobInput.jobId, item.jobId));
      expect(refs).toMatchObject([{ assetId: input!.id, position: 0 }]);
    }

    const assetId = crypto.randomUUID();
    const storageKey = `mock/${assetId}.png`;
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aHwAAAAASUVORK5CYII=",
      "base64",
    );
    const checksum = `sha256:${createHash("sha256").update(png).digest("hex")}`;
    await database.transaction(async (tx) => {
      await tx
        .update(mediaImageJob)
        .set({ status: "succeeded", modelVersion: "test-model" })
        .where(eq(mediaImageJob.id, success!.jobId));
      await tx
        .update(mediaImageJob)
        .set({ status: "failed", errorMessage: "Injected failure" })
        .where(eq(mediaImageJob.id, failure!.jobId));
      await tx.insert(mediaImageAsset).values({
        id: assetId,
        jobId: success!.jobId,
        ownerUserId: owner,
        origin: "generated",
        width: 1,
        height: 1,
        filename: "result.png",
        storageKey,
        checksum,
        contentType: "image/png",
        sizeBytes: png.length,
        deletedAt: new Date(),
      });
    });
    const current = (await (
      await batchApi.handleImageBatchGet(request("GET"), batch.id)
    ).json()) as Batch;
    expect(current).toMatchObject({
      status: "partial",
      counts: { succeeded: 1, failed: 1 },
    });
    expect(current.items[0]).toMatchObject({
      modelVersion: "test-model",
      image: { checksum },
    });
    expect(current.items[1]).toMatchObject({
      status: "failed",
      error: "Injected failure",
      image: null,
    });

    outputStorage.get.mockResolvedValueOnce({
      body: new Response(png).body,
      contentLength: png.length,
    });
    expect(
      (
        await batchApi.handleImageBatchDownload(
          request("GET", undefined, undefined, tokens.other),
          batch.id,
          assetId,
        )
      ).status,
    ).toBe(404);
    const image = await batchApi.handleImageBatchDownload(
      request("GET"),
      batch.id,
      assetId,
    );
    expect(image.status).toBe(200);
    expect(image.headers.get("Content-Type")).toBe("image/png");
    expect(Buffer.from(await image.arrayBuffer())).toEqual(png);
    expect(outputStorage.get).toHaveBeenCalledWith(storageKey);

    outputStorage.remove.mockResolvedValueOnce(undefined);
    expect(
      (
        await batchApi.handleImageBatchRelease(
          request("DELETE", undefined, undefined, tokens.other),
          batch.id,
        )
      ).status,
    ).toBe(404);
    expect(
      (await batchApi.handleImageBatchRelease(request("DELETE"), batch.id))
        .status,
    ).toBe(204);
    expect(
      (await batchApi.handleImageBatchRelease(request("DELETE"), batch.id))
        .status,
    ).toBe(204);
    expect(outputStorage.remove.mock.calls).toEqual([[storageKey]]);
    expect(
      (
        await batchApi.handleImageBatchDownload(
          request("GET"),
          batch.id,
          assetId,
        )
      ).status,
    ).toBe(404);
    const finished = (await (
      await batchApi.handleImageBatchGet(request("GET"), batch.id)
    ).json()) as Batch;
    expect(finished.releasedAt).toBeTruthy();
    expect(finished.items[0]?.image).toMatchObject({
      checksum,
      downloadUrl: null,
    });

    const upload = await import("../routes/api/v1/uploads/presign");
    const pngUpload = {
      filename: "existing-white-model.png",
      content_type: "image/png",
      size_bytes: png.length,
      content_base64: png.toString("base64"),
      register_image_asset: true,
    };
    outputStorage.put.mockClear().mockResolvedValueOnce(undefined);
    const registered = await upload.handlePost(request("POST", pngUpload));
    expect(registered.status).toBe(201);
    const registeredAsset = (await registered.json()) as {
      image_asset_id: string;
      checksum: string;
    };
    const uploadedId = registeredAsset.image_asset_id;
    expect(registeredAsset.checksum).toBe(checksum);
    const repeated = await upload.handlePost(request("POST", pngUpload));
    expect(await repeated.json()).toMatchObject({ image_asset_id: uploadedId });
    expect(outputStorage.put).toHaveBeenCalledTimes(1);
    const uploaded = await batchApi.handleImageBatchCreate(
      request(
        "POST",
        {
          items: [
            {
              item_id: "v16",
              previs_asset_id: uploadedId,
              seed: 40,
              prompt: "Use the original cab layout",
            },
          ],
        },
        crypto.randomUUID(),
      ),
    );
    expect(uploaded.status).toBe(202);
    const uploadedBatch = (await uploaded.json()) as Batch;
    expect(uploadedBatch.items[0]?.whiteModel).toEqual({
      source: "asset",
      assetId: uploadedId,
      checksum,
    });
  });

  it("resumes AW Three video exports and gives only verified MP4s an owned motion reference ID", async () => {
    const { handleAwThreeVideoCreate, handleAwThreeVideoList } =
      await import("../routes/api/v1/aw-three-video-exports");
    const { handleAwThreeVideoRetry } =
      await import("../routes/api/v1/aw-three-video-exports/$exportId/retry");
    const { handleAwThreeVideoStatus } =
      await import("../routes/api/v1/aw-three-video-exports/$exportId");
    const { handlePost: handleScriptCreate } =
      await import("../routes/api/v1/scripts");
    const { runAwThreeVideoExportTick } =
      await import("../../../../packages/api/src/router/media-hub/aw-three-video-export");
    const { inspectPrevisReferenceVideo } =
      await import("../../../../packages/api/src/router/media-hub/previs-video-reference");
    const scene = {
      version: 1,
      projectId: "rail",
      mapId: "rail-forward-meet",
      cameras: [{ id: "forward", name: "前向" }],
    };
    const sceneSha256 = "a".repeat(64);
    const startSeconds = 17.5;
    const width = 320;
    const height = 192;
    const source = {
      sceneSha256,
      mapVersion: "rail-test-v1",
      cameraId: "forward",
      startSeconds,
      width,
      height,
      fps: 24,
      frameCount: 124,
      rendererRelease: "sha-video-test",
      rendererSha256: "b".repeat(64),
      assetsSha256: "c".repeat(64),
    };
    const remote = new Map<
      string,
      "running" | "succeeded" | "cancelling" | "cancelled"
    >();
    const remoteIds = new Map<string, string>();
    const remoteSubmissions = vi.fn();
    let checksum = "";
    let clip: Buffer;
    let badChecksum = false;
    let lostFirstReceipt = false;
    let cancelCount = 0;
    const renderer = createServer((incoming, response) => {
      incoming.setEncoding("utf8");
      let body = "";
      incoming.on("data", (chunk: string) => {
        body += chunk;
      });
      incoming.on("end", () => {
        if (incoming.url === "/api/v1/scenes/resolve") {
          response.setHeader("Content-Type", "application/json");
          return response.end(
            JSON.stringify({
              scene,
              sceneSha256,
              map: { id: scene.mapId, version: source.mapVersion },
              project: { id: scene.projectId },
            }),
          );
        }
        if (incoming.headers.authorization !== "Bearer aw-test-video-service")
          return response.writeHead(401).end();
        let id = incoming.url?.split("/")[4] ?? "";
        if (
          incoming.method === "POST" &&
          incoming.url === "/api/v1/video-exports"
        ) {
          const key = incoming.headers["idempotency-key"];
          if (typeof key !== "string") return response.writeHead(400).end();
          id = remoteIds.get(key) ?? crypto.randomUUID();
          if (!remoteIds.has(key)) {
            remoteSubmissions(key, JSON.parse(body));
            remoteIds.set(key, id);
            remote.set(id, "running");
            if (!lostFirstReceipt) {
              lostFirstReceipt = true;
              return response.writeHead(503).end();
            }
          }
          response.statusCode = 202;
        }
        let status = remote.get(id);
        if (!status) return response.writeHead(404).end();
        if (incoming.method === "POST" && incoming.url?.endsWith("/cancel")) {
          cancelCount++;
          status = "cancelling";
          remote.set(id, status);
          response.statusCode = 202;
        }
        if (incoming.url?.endsWith("/file")) {
          response.setHeader("Content-Type", "video/mp4");
          return response.end(clip);
        }
        response.setHeader("Content-Type", "application/json");
        return response.end(
          JSON.stringify({
            id,
            status,
            renderedFrames: status === "succeeded" ? 124 : 60,
            request: source,
            sceneSha256,
            mapVersion: source.mapVersion,
            source: status === "succeeded" ? source : undefined,
            artifact:
              status === "succeeded"
                ? {
                    sizeBytes: clip.length,
                    sha256: badChecksum ? "0".repeat(64) : checksum.slice(7),
                    contentType: "video/mp4",
                    codec: "h264",
                    durationSeconds: 124 / 24,
                  }
                : undefined,
          }),
        );
      });
    });
    const folder = await mkdtemp(join(tmpdir(), "aw-three-motion-"));
    const payload = {
      scene,
      camera_id: "forward",
      start_seconds: startSeconds,
      width,
      height,
    };
    type Job =
      inferRouterOutputs<MediaHubAppRouter>["mediaHub"]["previs"]["awThreeVideo"];
    function setRemoteStatus(id: string, status: "succeeded" | "cancelled") {
      const remoteId = remoteIds.get(id);
      if (!remoteId) throw new Error("Missing submitted AW Three ID");
      remote.set(remoteId, status);
    }
    async function ready(id: string) {
      await database
        .update(mediaAwThreeVideoExport)
        .set({ nextCheckAt: new Date(0) })
        .where(eq(mediaAwThreeVideoExport.id, id));
      expect(await runAwThreeVideoExportTick(database)).toBe(true);
      const response = await handleAwThreeVideoStatus(request("GET"), id);
      expect(response.status).toBe(200);
      return (await response.json()) as Job;
    }

    try {
      const path = join(folder, "rail.mp4");
      await promisify(execFile)("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        `testsrc2=s=${width}x${height}:r=24`,
        "-frames:v",
        "124",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        path,
      ]);
      clip = await readFile(path);
      checksum = `sha256:${createHash("sha256").update(clip).digest("hex")}`;
      renderer.listen(0, "127.0.0.1");
      await once(renderer, "listening");
      const address = renderer.address();
      if (!address || typeof address === "string")
        throw new Error("Expected an AW Three HTTP fixture");
      vi.stubEnv(
        "MEDIA_HUB_AW_THREE_ORIGIN",
        `http://127.0.0.1:${address.port}`,
      );
      const tokenFile = join(folder, "aw-token");
      await writeFile(tokenFile, "aw-test-video-service\n", { mode: 0o600 });
      vi.stubEnv("MEDIA_HUB_AW_THREE_VIDEO_TOKEN", "unused-when-mounted");
      vi.stubEnv("MEDIA_HUB_AW_THREE_VIDEO_TOKEN_FILE", tokenFile);
      outputStorage.put.mockClear().mockResolvedValue(undefined);
      outputStorage.get.mockResolvedValue({
        body: clip,
        contentLength: clip.length,
        contentRange: null,
      });
      outputStorage.getBytes.mockResolvedValue(clip);

      const first = await handleAwThreeVideoCreate(
        request("POST", payload, "aw-video-primary"),
      );
      expect(first.status).toBe(202);
      const { id } = (await first.json()) as Job;
      const repeat = await handleAwThreeVideoCreate(
        request("POST", payload, "aw-video-primary"),
      );
      expect(await repeat.json()).toMatchObject({ id });
      expect(
        (
          await handleAwThreeVideoCreate(
            request(
              "POST",
              { ...payload, start_seconds: 18 },
              "aw-video-primary",
            ),
          )
        ).status,
      ).toBe(409);
      expect(
        (
          await handleAwThreeVideoStatus(
            request("GET", undefined, undefined, tokens.other),
            id,
          )
        ).status,
      ).toBe(404);
      expect(await ready(id)).toMatchObject({
        status: "running",
        framesRendered: 0,
        error: expect.stringContaining("503"),
      });
      expect(await ready(id)).toMatchObject({
        status: "running",
        framesRendered: 60,
        artifact: null,
      });
      expect(remoteSubmissions).toHaveBeenCalledExactlyOnceWith(
        id,
        expect.objectContaining({
          scene,
          startSeconds,
          frameCount: 124,
        }),
      );

      setRemoteStatus(id, "succeeded");
      await database
        .update(mediaAwThreeVideoExport)
        .set({ leaseId: "interrupted-worker", leaseExpiresAt: new Date(0) })
        .where(eq(mediaAwThreeVideoExport.id, id));
      expect(await ready(id)).toMatchObject({
        status: "succeeded",
        artifact: { id, checksum, width, height, frameCount: 124, source },
      });
      expect(outputStorage.put).toHaveBeenCalledTimes(1);
      const list = (params: string, token = tokens.owner) =>
        handleAwThreeVideoList(
          new Request(
            `http://previs.test/api/v1/aw-three-video-exports?${params}`,
            { headers: { authorization: `Bearer ${token}` } },
          ),
        );
      expect(
        await (await list("status=succeeded&page_size=1")).json(),
      ).toMatchObject({
        hasMore: false,
        items: [
          {
            id,
            status: "succeeded",
            cameraId: "forward",
            startSeconds,
            width,
            height,
          },
        ],
      });
      expect(
        await (await list("status=succeeded", tokens.other)).json(),
      ).toMatchObject({ items: [] });
      expect(
        (
          await handleAwThreeVideoRetry(
            request("POST", undefined, "aw-video-terminal"),
            id,
          )
        ).status,
      ).toBe(409);
      const download = await renderHandlers.handlePrevisArtifactDownload(
        request("GET"),
        id,
      );
      expect(download.status).toBe(200);
      expect(
        createHash("sha256")
          .update(Buffer.from(await download.arrayBuffer()))
          .digest("hex"),
      ).toBe(checksum.slice(7));
      expect(
        (
          await renderHandlers.handlePrevisArtifactDownload(
            request("GET", undefined, undefined, tokens.other),
            id,
          )
        ).status,
      ).toBe(404);
      const script = await handleScriptCreate(
        request("POST", {
          title: "AW Three 会车",
          brief: "使用已经通过校验的 AW Three 会车参考片。",
          width,
          height,
          shots: [
            {
              title: "交会",
              visual_description: "按参考片复现列车交会",
              duration_seconds: 5,
              reference_artifact_id: id,
            },
          ],
        }),
      );
      expect(script.status).toBe(201);
      expect(await script.json()).toMatchObject({
        shots: [{ referenceArtifactId: id }],
      });
      expect(
        await inspectPrevisReferenceVideo(database, owner, id, {
          width,
          height,
        }),
      ).toMatchObject({
        artifactId: id,
        checksum,
        width,
        height,
        frameCount: 124,
      });

      const damaged = await handleAwThreeVideoCreate(
        request("POST", payload, "aw-video-bad-digest"),
      );
      const damagedId = ((await damaged.json()) as Job).id;
      await ready(damagedId);
      setRemoteStatus(damagedId, "succeeded");
      badChecksum = true;
      expect(await ready(damagedId)).toMatchObject({
        status: "failed",
        artifact: null,
        error: expect.stringContaining("SHA-256"),
      });
      expect(outputStorage.put).toHaveBeenCalledTimes(1);

      const cancel = await handleAwThreeVideoCreate(
        request("POST", payload, "aw-video-cancel"),
      );
      const canceledId = ((await cancel.json()) as Job).id;
      await ready(canceledId);
      expect(
        (await handleAwThreeVideoStatus(request("DELETE"), canceledId, true))
          .status,
      ).toBe(202);
      expect(await ready(canceledId)).toMatchObject({
        status: "running",
        cancelRequestedAt: expect.any(String),
        artifact: null,
      });
      expect(await ready(canceledId)).toMatchObject({
        status: "running",
        artifact: null,
      });
      setRemoteStatus(canceledId, "cancelled");
      expect(await ready(canceledId)).toMatchObject({
        status: "canceled",
        artifact: null,
      });
      expect(cancelCount).toBe(1);
      expect(
        (
          await handleAwThreeVideoRetry(
            request("POST", undefined, "aw-video-cross-owner", tokens.other),
            damagedId,
          )
        ).status,
      ).toBe(404);
      const retry = () =>
        handleAwThreeVideoRetry(
          request("POST", undefined, "aw-video-retry"),
          damagedId,
        );
      const acceptedRetry = await retry();
      expect(acceptedRetry.status).toBe(202);
      const retryId = ((await acceptedRetry.json()) as Job).id;
      expect(retryId).not.toBe(damagedId);
      expect(await (await retry()).json()).toMatchObject({ id: retryId });
      expect(await (await list("status=failed")).json()).toMatchObject({
        items: [{ id: damagedId }],
      });
      expect(await ready(retryId)).toMatchObject({ status: "running" });
      expect(remoteSubmissions).toHaveBeenCalledWith(
        retryId,
        expect.objectContaining({ scene, startSeconds, cameraId: "forward" }),
      );
      setRemoteStatus(retryId, "succeeded");
      badChecksum = false;
      expect(await ready(retryId)).toMatchObject({
        status: "succeeded",
        artifact: { id: retryId, checksum },
      });
      const firstPage = await list("status=succeeded&page_size=1");
      expect(await firstPage.json()).toMatchObject({
        hasMore: true,
        items: [{ id: retryId }],
      });
      expect(
        await (await list("status=succeeded&page_size=1&page=2")).json(),
      ).toMatchObject({ hasMore: false, items: [{ id }] });
    } finally {
      vi.unstubAllEnvs();
      outputStorage.get.mockReset();
      outputStorage.getBytes.mockReset();
      await closeTestServer(renderer);
      await rm(folder, { recursive: true, force: true });
    }
  }, 30_000);

  it("registers AW Three stills by owned PNG and keeps the resolved capture sources", async () => {
    const awThree = await import("../routes/api/v1/image-assets/aw-three");
    const batchApi = await import("../lib/agent-image-batch");
    const scene = {
      version: 1,
      mapId: "hxd2b-0196",
      cameras: [{ id: "gesture-side", name: "副司机侧机位" }],
    };
    const resolvedScene = { ...scene, projectId: "cab-gestures", seed: 17 };
    const input = { scene, camera_id: "gesture-side", width: 320, height: 240 };
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAAAAABURuK3AAAAYklEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4NcALP8AAaOXqyUAAAAASUVORK5CYII=",
      "base64",
    );
    const checksum = `sha256:${createHash("sha256").update(png).digest("hex")}`;
    const captureBodies: string[] = [];
    const rendererSha256 = "a".repeat(64);
    const assetsSha256 = "b".repeat(64);
    const sceneSha256 = "c".repeat(64);
    const modernMapVersion = "测试地图 v16";
    let modern = false;
    let captureSceneSha256 = sceneSha256;
    let captureAssetsSha256 = assetsSha256;
    const renderer = createServer((upstream, response) => {
      upstream.setEncoding("utf8");
      let body = "";
      upstream.on("data", (chunk: string) => {
        body += chunk;
      });
      upstream.on("end", () => {
        if (upstream.url === "/api/v1/scenes/resolve") {
          response.setHeader("Content-Type", "application/json");
          response.end(
            JSON.stringify({
              scene: modern
                ? { ...resolvedScene, mapId: "ss4-662" }
                : resolvedScene,
              sceneSha256: modern ? sceneSha256 : undefined,
              map: modern
                ? { id: "ss4-662", version: modernMapVersion }
                : { id: scene.mapId, version: "v22" },
              project: { id: "cab-gestures" },
            }),
          );
        } else if (upstream.url === "/api/v1/captures") {
          captureBodies.push(body);
          response.setHeader("Content-Type", "image/png");
          if (modern) {
            response.setHeader("X-AW-Renderer-Release", "sha-actual");
            response.setHeader("X-AW-Renderer-SHA256", rendererSha256);
            response.setHeader("X-AW-Assets-SHA256", captureAssetsSha256);
            response.setHeader("X-AW-Scene-SHA256", captureSceneSha256);
            response.setHeader(
              "X-AW-Map-Version",
              encodeURIComponent(modernMapVersion),
            );
            response.setHeader("X-AW-Chromium-Version", "145.0");
            response.setHeader("X-AW-Render-Backend", "angle-swiftshader");
          }
          response.end(png);
        } else {
          response.writeHead(404).end();
        }
      });
    });

    try {
      renderer.listen(0, "127.0.0.1");
      await once(renderer, "listening");
      const address = renderer.address();
      if (!address || typeof address === "string")
        throw new Error("Expected a test renderer TCP address");
      vi.stubEnv(
        "MEDIA_HUB_AW_THREE_ORIGIN",
        `http://127.0.0.1:${address.port}`,
      );
      vi.stubEnv("MEDIA_HUB_AW_THREE_RELEASE", "aw-three-test-release");
      outputStorage.put.mockClear().mockResolvedValue(undefined);

      const [first, repeated] = await Promise.all([
        awThree.handleCapture(request("POST", input)),
        awThree.handleCapture(request("POST", input)),
      ]);
      expect(first.status).toBe(201);
      expect(repeated.status).toBe(201);
      const asset = (await first.json()) as { image_asset_id: string };
      expect(await repeated.json()).toMatchObject({
        image_asset_id: asset.image_asset_id,
        checksum,
        source: {
          scene: resolvedScene,
          mapVersion: "v22",
          rendererRelease: "aw-three-test-release",
          cameraId: input.camera_id,
          width: 320,
          height: 240,
          timeSeconds: 0,
        },
      });
      const anotherTime = await awThree.handleCapture(
        request("POST", { ...input, time_seconds: 2 }),
      );
      expect(anotherTime.status).toBe(201);
      expect(await anotherTime.json()).toMatchObject({
        image_asset_id: asset.image_asset_id,
        source: { timeSeconds: 2 },
      });
      expect(outputStorage.put).toHaveBeenCalledTimes(1);

      const sourcesUrl = `http://previs.test/api/v1/image-assets/aw-three?asset_id=${asset.image_asset_id}`;
      const getSource = (token: string) =>
        awThree.handleSources(
          new Request(sourcesUrl, {
            headers: { authorization: `Bearer ${token}` },
          }),
        );
      expect((await getSource(tokens.other)).status).toBe(404);
      const sources = await getSource(tokens.owner);
      expect(sources.status).toBe(200);
      expect(await sources.json()).toMatchObject({
        checksum,
        sources: [
          { source: { timeSeconds: 2 } },
          { source: { timeSeconds: 0 } },
        ],
      });

      const batch = await batchApi.handleImageBatchCreate(
        request(
          "POST",
          {
            items: [
              {
                item_id: "aw-three",
                previs_asset_id: asset.image_asset_id,
                seed: 17,
                prompt: "Use the cab composition",
              },
            ],
          },
          crypto.randomUUID(),
        ),
      );
      expect(batch.status).toBe(202);
      expect(await batch.json()).toMatchObject({
        items: [
          {
            whiteModel: {
              source: "asset",
              assetId: asset.image_asset_id,
              checksum,
            },
          },
        ],
      });

      expect(captureBodies).toHaveLength(3);
      expect(JSON.parse(captureBodies[2]!)).toMatchObject({
        scene: resolvedScene,
        cameraId: input.camera_id,
        width: input.width,
        height: input.height,
        timeSeconds: 2,
      });
      const unsupported = await awThree.handleCapture(
        request("POST", {
          ...input,
          scene: { ...scene, mapId: "unauthorized-map" },
        }),
      );
      expect(unsupported.status).toBe(400);
      expect(captureBodies).toHaveLength(3);

      const mismatchedSize = await awThree.handleCapture(
        request("POST", { ...input, width: 384 }),
      );
      expect(mismatchedSize.status).toBe(502);
      expect(outputStorage.put).toHaveBeenCalledTimes(1);

      const ss4 = { ...input, scene: { ...scene, mapId: "ss4-662" } };
      modern = true;
      captureSceneSha256 = "d".repeat(64);
      expect((await awThree.handleCapture(request("POST", ss4))).status).toBe(
        409,
      );
      captureSceneSha256 = sceneSha256;
      captureAssetsSha256 = "invalid";
      expect((await awThree.handleCapture(request("POST", ss4))).status).toBe(
        502,
      );
      expect(outputStorage.put).toHaveBeenCalledTimes(1);
      captureAssetsSha256 = assetsSha256;
      const verified = await awThree.handleCapture(request("POST", ss4));
      expect(verified.status).toBe(201);
      const proof = {
        mapId: "ss4-662",
        mapVersion: modernMapVersion,
        rendererRelease: "sha-actual",
        rendererSha256,
        assetsSha256,
        sceneSha256,
        chromiumVersion: "145.0",
        renderBackend: "angle-swiftshader",
      };
      expect(await verified.json()).toMatchObject({
        image_asset_id: asset.image_asset_id,
        source: proof,
      });
      const recorded = await getSource(tokens.owner);
      expect(await recorded.json()).toMatchObject({
        sources: [
          { source: proof },
          { source: { timeSeconds: 2 } },
          { source: { timeSeconds: 0 } },
        ],
      });
      expect(outputStorage.put).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
      await closeTestServer(renderer);
    }
  });
});
