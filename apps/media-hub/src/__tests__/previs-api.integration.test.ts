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
import type { MediaPrevisRecipe } from "@acme/validators";
import { and, count, eq } from "@acme/db";
import { migrate } from "@acme/db/migrate";
import {
  mediaApiToken,
  mediaAwThreeVideoExport,
  mediaImageAsset,
  mediaImageJob,
  mediaImageJobInput,
  mediaPrevisArtifact,
  mediaPrevisRender,
  mediaPrevisRenderAttempt,
  mediaPrevisRenderItem,
  mediaPrevisRequest,
  mediaPrevisRevision,
  mediaPrevisScene,
  user,
} from "@acme/db/schema";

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

type Document =
  inferRouterOutputs<MediaHubAppRouter>["mediaHub"]["previs"]["create"];
let handlers: typeof import("../lib/agent-previs");
let renderHandlers: typeof import("../lib/agent-previs-render");
let worker: typeof import("../../../../packages/api/src/router/media-hub/previs-render-worker");
let database: typeof applicationDb;
let container: StartedPostgreSqlContainer | undefined;
const owner = "previs-owner";
const other = "previs-other";
const tokens = {
  owner: "mh_agent_previs_owner_token",
  other: "mh_agent_previs_other_token",
};
const recipe = {
  format: "crucible.scene",
  schemaVersion: 1,
  geometries: [{ id: "box", type: "box", bevel: 0 }],
  materials: [{ id: "grey", color: [0.5, 0.5, 0.5] }],
  nodes: [
    {
      id: "proxy",
      geometry: "box",
      material: "grey",
      translation: [0, 0.5, 0],
    },
  ],
  camera: { eye: [0, 3, 8], target: [0, 0.5, 0], fov: 40 },
} satisfies MediaPrevisRecipe;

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

async function document(response: Response) {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBeLessThan(300);
  return body as Document;
}

async function fixture(token: string = tokens.owner) {
  return document(
    await handlers.handlePrevisCreate(
      request(
        "POST",
        {
          title: `Scene ${crypto.randomUUID()}`,
          recipe,
          views: [{ id: "front", label: "Front", camera: { eye: [0, 3, 8] } }],
        },
        undefined,
        token,
      ),
    ),
  );
}

function edit(parent: Document, x: number, setCurrent = false) {
  return {
    parent_revision_id: parent.revision.id,
    operations: [{ type: "set-node", id: "proxy", translation: [x, 0.5, 0] }],
    set_current: setCurrent,
    ...(setCurrent
      ? { expected_head_revision_id: parent.scene.headRevisionId }
      : {}),
  };
}

async function revisionCount(sceneId: string) {
  const [row] = await database
    .select({ total: count() })
    .from(mediaPrevisRevision)
    .where(eq(mediaPrevisRevision.sceneId, sceneId));
  return row?.total;
}

describe("Crucible scene/version HTTP services with PostgreSQL", () => {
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
    worker =
      await import("../../../../packages/api/src/router/media-hub/previs-render-worker");
  }, 120_000);

  afterAll(async () => {
    try {
      await database?.$client.end({ timeout: 5 });
    } finally {
      await container?.stop();
    }
  });

  it("creates an empty static scene and downloads a pinned canonical source", async () => {
    const created = await document(
      await handlers.handlePrevisCreate(request("POST", { title: "Empty" })),
    );
    expect(created.scene).toMatchObject({
      ownerUserId: owner,
      headRevisionId: created.revision.id,
      revisionCount: 1,
      version: 1,
    });
    expect(created.revision).toMatchObject({
      revisionNumber: 1,
      engineVersion: "0.20.0",
      recipe: { nodes: [] },
    });
    const read = await document(
      await handlers.handlePrevisGet(request("GET"), created.scene.id),
    );
    expect(read).toEqual(created);
    const source = await handlers.handlePrevisRevisionSource(
      request("GET"),
      created.revision.id,
    );
    expect(source.status).toBe(200);
    expect(source.headers.get("content-disposition")).toContain(`v1.json`);
    expect(source.headers.get("cache-control")).toBe("no-store");
    expect(await source.json()).toMatchObject({
      engineVersion: "0.20.0",
      recipe: created.revision.recipe,
      checksum: created.revision.checksum,
    });
  });

  it("keeps branches immutable and explicitly selects and rolls back the head", async () => {
    const original = await fixture();
    const branch = await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", edit(original, 2)),
        original.scene.id,
      ),
    );
    expect(branch.scene).toMatchObject({
      headRevisionId: original.revision.id,
      revisionCount: 2,
      version: 2,
    });
    expect(branch.revision).toMatchObject({
      parentRevisionId: original.revision.id,
      revisionNumber: 2,
    });
    expect(branch.revision.views).toEqual(original.revision.views);
    const selected = await document(
      await handlers.handlePrevisPatch(
        request("PATCH", {
          version: branch.scene.version,
          head_revision_id: branch.revision.id,
          expected_head_revision_id: original.revision.id,
        }),
        original.scene.id,
      ),
    );
    expect(selected.scene.headRevisionId).toBe(branch.revision.id);
    const restored = await document(
      await handlers.handlePrevisPatch(
        request("PATCH", {
          version: selected.scene.version,
          head_revision_id: original.revision.id,
          expected_head_revision_id: branch.revision.id,
        }),
        original.scene.id,
      ),
    );
    expect(restored.revision).toEqual(original.revision);
    const retained = await document(
      await handlers.handlePrevisRevisionGet(
        request("GET"),
        branch.revision.id,
      ),
    );
    expect(retained.revision).toEqual(branch.revision);
    const history = await handlers.handlePrevisRevisionList(
      request("GET"),
      original.scene.id,
    );
    expect(await history.json()).toMatchObject({
      total: 2,
      headRevisionId: original.revision.id,
      items: [
        { revisionNumber: 2, parentRevisionId: original.revision.id },
        { revisionNumber: 1, parentRevisionId: null },
      ],
    });
  }, 15_000);

  it("allows only one concurrent head advance and rolls back the losing reservation", async () => {
    const original = await fixture();
    const keys = [crypto.randomUUID(), crypto.randomUUID()];
    const results = await Promise.all(
      [1, 2].map((x, i) =>
        handlers.handlePrevisRevisionCreate(
          request("POST", edit(original, x, true), keys[i]),
          original.scene.id,
        ),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(await revisionCount(original.scene.id)).toBe(2);
    const reservations = await database
      .select()
      .from(mediaPrevisRequest)
      .where(eq(mediaPrevisRequest.sceneId, original.scene.id));
    expect(reservations).toHaveLength(1);
    const current = await document(
      await handlers.handlePrevisGet(request("GET"), original.scene.id),
    );
    expect(current.scene.headRevisionId).not.toBe(original.revision.id);
    expect(current.scene.revisionCount).toBe(2);
  });

  it("serializes concurrent branches into unique sequence numbers without moving the head", async () => {
    const original = await fixture();
    const results = await Promise.all(
      [1, 2, 3].map((x) =>
        handlers.handlePrevisRevisionCreate(
          request("POST", edit(original, x)),
          original.scene.id,
        ),
      ),
    );
    expect(results.map((result) => result.status)).toEqual([201, 201, 201]);
    const history = await handlers.handlePrevisRevisionList(
      request("GET"),
      original.scene.id,
    );
    expect(await history.json()).toMatchObject({
      total: 4,
      headRevisionId: original.revision.id,
      items: [
        { revisionNumber: 4 },
        { revisionNumber: 3 },
        { revisionNumber: 2 },
        { revisionNumber: 1 },
      ],
    });
  });

  it("deduplicates concurrent creation and scopes idempotency keys to the owner", async () => {
    const key = crypto.randomUUID();
    const input = { title: `Idempotent ${key}`, recipe };
    const [first, second] = await Promise.all([
      handlers.handlePrevisCreate(request("POST", input, key)),
      handlers.handlePrevisCreate(request("POST", input, key)),
    ]);
    const one = await document(first);
    const two = await document(second);
    expect(two.scene.id).toBe(one.scene.id);
    expect(two.revision.id).toBe(one.revision.id);
    expect(await revisionCount(one.scene.id)).toBe(1);
    expect(
      (
        await handlers.handlePrevisCreate(
          request("POST", { ...input, title: "Different" }, key),
        )
      ).status,
    ).toBe(409);
    const anotherOwner = await document(
      await handlers.handlePrevisCreate(
        request("POST", input, key, tokens.other),
      ),
    );
    expect(anotherOwner.scene.id).not.toBe(one.scene.id);
    expect(anotherOwner.scene.ownerUserId).toBe(other);
  }, 15_000);

  it("replays a saved revision after the selected head changed without creating another revision", async () => {
    const original = await fixture();
    const key = crypto.randomUUID();
    const input = edit(original, 2, true);
    const saved = await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", input, key),
        original.scene.id,
      ),
    );
    const replay = await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", input, key),
        original.scene.id,
      ),
    );
    expect(replay.revision).toEqual(saved.revision);
    expect(await revisionCount(original.scene.id)).toBe(2);
    expect(
      (
        await handlers.handlePrevisRevisionCreate(
          request("POST", edit(original, 3, true), key),
          original.scene.id,
        )
      ).status,
    ).toBe(409);
  });

  it("detects stale scene versions even when the head has not changed", async () => {
    const original = await fixture();
    await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", edit(original, 2)),
        original.scene.id,
      ),
    );
    expect(
      (
        await handlers.handlePrevisPatch(
          request("PATCH", { version: 1, title: "Stale" }),
          original.scene.id,
        )
      ).status,
    ).toBe(409);
    const current = await document(
      await handlers.handlePrevisGet(request("GET"), original.scene.id),
    );
    expect(current.scene.title).toBe(original.scene.title);
  });

  it("rejects parents and selected revisions from another owned scene", async () => {
    const first = await fixture();
    const second = await fixture();
    expect(
      (
        await handlers.handlePrevisRevisionCreate(
          request("POST", edit(second, 2)),
          first.scene.id,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handlers.handlePrevisPatch(
          request("PATCH", {
            version: first.scene.version,
            head_revision_id: second.revision.id,
            expected_head_revision_id: first.revision.id,
          }),
          first.scene.id,
        )
      ).status,
    ).toBe(404);
    expect(await revisionCount(first.scene.id)).toBe(1);
  });

  it("enforces ownership on every scene, version, download and mutation entry point", async () => {
    const foreign = await fixture(tokens.other);
    const attempts = [
      () => handlers.handlePrevisGet(request("GET"), foreign.scene.id),
      () => handlers.handlePrevisRevisionList(request("GET"), foreign.scene.id),
      () =>
        handlers.handlePrevisRevisionGet(request("GET"), foreign.revision.id),
      () =>
        handlers.handlePrevisRevisionSource(
          request("GET"),
          foreign.revision.id,
        ),
      () =>
        handlers.handlePrevisPatch(
          request("PATCH", { version: 1, archived: true }),
          foreign.scene.id,
        ),
      () =>
        handlers.handlePrevisRevisionCreate(
          request("POST", edit(foreign, 2)),
          foreign.scene.id,
        ),
      () =>
        handlers.handlePrevisFork(
          request("POST", { revision_id: foreign.revision.id }),
          foreign.scene.id,
        ),
    ];
    for (const attempt of attempts) expect((await attempt()).status).toBe(404);
    const list = await handlers.handlePrevisList(
      new Request(
        `http://previs.test/api/v1/previs?search=${foreign.scene.title}`,
        { headers: { authorization: `Bearer ${tokens.owner}` } },
      ),
    );
    expect(await list.json()).toMatchObject({ items: [], total: 0 });
  }, 15_000);

  it("archives without losing versions, filters the list and restores before editing", async () => {
    const original = await fixture();
    const archived = await document(
      await handlers.handlePrevisPatch(
        request("PATCH", {
          version: 1,
          archived: true,
          description: "Keep history",
        }),
        original.scene.id,
      ),
    );
    expect(archived.scene.archivedAt).toBeTruthy();
    expect(archived.revision).toEqual(original.revision);
    expect(
      (
        await handlers.handlePrevisRevisionCreate(
          request("POST", edit(original, 2)),
          original.scene.id,
        )
      ).status,
    ).toBe(412);
    const listUrl = `http://previs.test/api/v1/previs?search=${encodeURIComponent(original.scene.title)}`;
    const headers = { authorization: `Bearer ${tokens.owner}` };
    expect(
      await (
        await handlers.handlePrevisList(new Request(listUrl, { headers }))
      ).json(),
    ).toMatchObject({ total: 0 });
    expect(
      await (
        await handlers.handlePrevisList(
          new Request(`${listUrl}&status=archived`, { headers }),
        )
      ).json(),
    ).toMatchObject({ total: 1 });
    const restored = await document(
      await handlers.handlePrevisPatch(
        request("PATCH", { version: archived.scene.version, archived: false }),
        original.scene.id,
      ),
    );
    expect(restored.scene).toMatchObject({
      archivedAt: null,
      description: "Keep history",
    });
    expect(
      (
        await handlers.handlePrevisRevisionCreate(
          request("POST", edit(original, 2)),
          original.scene.id,
        )
      ).status,
    ).toBe(201);
  }, 15_000);

  it("copies the specified historic revision independently and deduplicates the fork", async () => {
    const original = await fixture();
    await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", edit(original, 2, true)),
        original.scene.id,
      ),
    );
    const key = crypto.randomUUID();
    const forkBody = { revision_id: original.revision.id };
    const forked = await document(
      await handlers.handlePrevisFork(
        request("POST", forkBody, key),
        original.scene.id,
      ),
    );
    const replay = await document(
      await handlers.handlePrevisFork(
        request("POST", forkBody, key),
        original.scene.id,
      ),
    );
    expect(replay.scene.id).toBe(forked.scene.id);
    expect(forked.scene).toMatchObject({
      revisionCount: 1,
      forkedFromRevisionId: original.revision.id,
    });
    expect(forked.revision).toMatchObject({
      revisionNumber: 1,
      parentRevisionId: null,
      recipe: original.revision.recipe,
      checksum: original.revision.checksum,
    });
    const edited = await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", edit(forked, 3, true)),
        forked.scene.id,
      ),
    );
    expect(edited.revision.sceneId).toBe(forked.scene.id);
    expect(
      (
        await document(
          await handlers.handlePrevisRevisionGet(
            request("GET"),
            original.revision.id,
          ),
        )
      ).revision,
    ).toEqual(original.revision);
  }, 15_000);

  it("rolls back invalid operations and validates the request boundary", async () => {
    const original = await fixture();
    const invalid = await handlers.handlePrevisRevisionCreate(
      request("POST", {
        parent_revision_id: original.revision.id,
        operations: [
          { type: "set-node", id: "proxy", translation: [9, 0.5, 0] },
          { type: "remove-material", id: "grey" },
        ],
      }),
      original.scene.id,
    );
    expect(invalid.status).toBe(400);
    expect(await revisionCount(original.scene.id)).toBe(1);
    expect(
      (
        await document(
          await handlers.handlePrevisGet(request("GET"), original.scene.id),
        )
      ).revision,
    ).toEqual(original.revision);
    expect(
      (
        await handlers.handlePrevisCreate(
          request("POST", { title: "Injected owner", ownerUserId: other }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handlers.handlePrevisCreate(
          request("POST", {
            title: "Unsafe recipe",
            recipe: { ...recipe, game: {} },
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handlers.handlePrevisRevisionCreate(
          request("POST", { ...edit(original, 2), recipe }),
          original.scene.id,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handlers.handlePrevisPatch(
          request("PATCH", {
            version: 1,
            head_revision_id: original.revision.id,
          }),
          original.scene.id,
        )
      ).status,
    ).toBe(400);
    expect(
      (await handlers.handlePrevisGet(request("GET"), "not-a-uuid")).status,
    ).toBe(400);
    expect(
      (
        await handlers.handlePrevisCreate(
          new Request("http://previs.test", { method: "POST", body: "{}" }),
        )
      ).status,
    ).toBe(401);
  }, 15_000);

  it("keeps referenced scene versions protected by database foreign keys", async () => {
    const original = await fixture();
    await expect(
      database
        .delete(mediaPrevisRevision)
        .where(eq(mediaPrevisRevision.id, original.revision.id)),
    ).rejects.toThrow();
    expect(await revisionCount(original.scene.id)).toBe(1);
    const [stored] = await database
      .select()
      .from(mediaPrevisScene)
      .where(
        and(
          eq(mediaPrevisScene.id, original.scene.id),
          eq(mediaPrevisScene.ownerUserId, owner),
        ),
      );
    expect(stored?.headRevisionId).toBe(original.revision.id);
  });

  type Render =
    inferRouterOutputs<MediaHubAppRouter>["mediaHub"]["previs"]["createRender"];
  type Items =
    inferRouterOutputs<MediaHubAppRouter>["mediaHub"]["previs"]["renderItems"];
  async function renderFixture(frames = [1]) {
    const original = await fixture();
    const response = await renderHandlers.handlePrevisRenderCreate(
      request("POST", {
        revision_id: original.revision.id,
        width: 64,
        height: 64,
        frames,
      }),
      original.scene.id,
    );
    expect(response.status).toBe(202);
    return { original, render: (await response.json()) as Render };
  }
  async function renderItems(id: string) {
    const response = await renderHandlers.handlePrevisRenderItems(
      request("GET"),
      id,
    );
    expect(response.status).toBe(200);
    return (await response.json()) as Items;
  }
  function output() {
    return {
      content: Buffer.from("injected-test-render-output"),
      contentType: "image/png" as const,
      checksum: "sha256:test",
      width: 64,
      height: 64,
      frameCount: 1,
      fps: 24,
      durationSeconds: 0,
      metadata: { backend: "injected-test" },
    };
  }

  it("blocks new Crucible work in read-only mode while retaining legacy references and rollback", async () => {
    const { handleImageBatchCreate } = await import("../lib/agent-image-batch");
    const { handlePost: createScript } =
      await import("../routes/api/v1/scripts");
    const { inspectPrevisReferenceVideo } =
      await import("../../../../packages/api/src/router/media-hub/previs-video-reference");
    const { original, render: image } = await renderFixture();
    const videoInput = {
      revision_id: original.revision.id,
      output_type: "video",
      profile: "h3_reference",
      width: 64,
      height: 64,
      duration_seconds: 5,
    };
    const videoResponse = await renderHandlers.handlePrevisRenderCreate(
      request("POST", videoInput),
      original.scene.id,
    );
    expect(videoResponse.status).toBe(202);
    const video = (await videoResponse.json()) as Render;
    const put = vi.fn(() => Promise.resolve());
    const folder = await mkdtemp(join(tmpdir(), "previs-read-only-"));
    try {
      const clipPath = join(folder, "reference.mp4");
      await promisify(execFile)("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=s=64x64:r=24",
        "-frames:v",
        "124",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        clipPath,
      ]);
      const clip = await readFile(clipPath);
      const checksum = `sha256:${createHash("sha256").update(clip).digest("hex")}`;
      vi.stubEnv("MEDIA_HUB_PREVIS_LEGACY_READ_ONLY", "true");
      await worker.runPrevisWorkerTick(database, {
        render: () => Promise.resolve(output()),
        put,
      });
      await worker.runPrevisWorkerTick(database, {
        render: () =>
          Promise.resolve({
            ...output(),
            content: clip,
            contentType: "video/mp4",
            checksum,
            frameCount: 124,
            durationSeconds: 124 / 24,
          }),
        put,
      });
      const pngArtifact = (await renderItems(image.id)).items[0]!.artifact!;
      const videoArtifact = (await renderItems(video.id)).items[0]!.artifact!;
      outputStorage.get.mockImplementation((key: string) => {
        const content =
          key === videoArtifact.storageKey ? clip : output().content;
        return Promise.resolve({
          body: content,
          contentLength: content.length,
        });
      });
      outputStorage.getBytes.mockResolvedValue(clip);
      const { id } = original.scene;
      const mutations = await Promise.all([
        handlers.handlePrevisCreate(request("POST", { title: "cannot write" })),
        handlers.handlePrevisGroups(request("POST", { name: "cannot group" })),
        handlers.handlePrevisPatch(
          request("PATCH", { version: 1, archived: true }),
          id,
        ),
        handlers.handlePrevisRevisionCreate(
          request("POST", edit(original, 2)),
          id,
        ),
        handlers.handlePrevisFork(
          request("POST", { revision_id: original.revision.id }),
          id,
        ),
        handlers.handlePrevisThumbnail(request("POST"), id),
        renderHandlers.handlePrevisRenderCreate(
          request("POST", videoInput),
          id,
        ),
        renderHandlers.handlePrevisRenderChange(
          request("POST", {}),
          image.id,
          "retry",
        ),
      ]);
      expect(mutations.map(({ status }) => status)).toEqual(Array(8).fill(412));
      expect((await handlers.handlePrevisGet(request("GET"), id)).status).toBe(
        200,
      );
      expect(
        (
          await handlers.handlePrevisRevisionSource(
            request("GET"),
            original.revision.id,
          )
        ).status,
      ).toBe(200);
      for (const artifact of [pngArtifact, videoArtifact]) {
        const response = await renderHandlers.handlePrevisArtifactDownload(
          request("GET"),
          artifact.id,
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe(artifact.contentType);
        expect(
          (
            await renderHandlers.handlePrevisArtifactDownload(
              request("GET", undefined, undefined, tokens.other),
              artifact.id,
            )
          ).status,
        ).toBe(404);
      }
      expect(
        (
          await handleImageBatchCreate(
            request(
              "POST",
              {
                width: 64,
                height: 64,
                items: [
                  {
                    item_id: "legacy-png",
                    seed: 42,
                    prompt: "Match the layout",
                    previs_artifact_id: pngArtifact.id,
                  },
                ],
              },
              crypto.randomUUID(),
            ),
          )
        ).status,
      ).toBe(202);
      expect(
        (
          await createScript(
            request("POST", {
              title: "Legacy motion reference",
              brief: "Use the preserved white-model MP4.",
              width: 64,
              height: 64,
              shots: [
                {
                  title: "Motion",
                  visual_description: "Match the reference.",
                  duration_seconds: 5,
                  reference_artifact_id: videoArtifact.id,
                },
              ],
            }),
          )
        ).status,
      ).toBe(201);
      expect(
        await inspectPrevisReferenceVideo(database, owner, videoArtifact.id, {
          width: 64,
          height: 64,
        }),
      ).toMatchObject({
        artifactId: videoArtifact.id,
        revisionId: original.revision.id,
        checksum,
      });
      vi.stubEnv("MEDIA_HUB_PREVIS_LEGACY_READ_ONLY", "false");
      const resumed = await handlers.handlePrevisRevisionCreate(
        request("POST", edit(original, 2)),
        id,
      );
      expect(resumed.status).toBe(201);
      expect((await renderItems(video.id)).items[0]!.artifact!.id).toBe(
        videoArtifact.id,
      );
    } finally {
      vi.unstubAllEnvs();
      outputStorage.get.mockReset();
      outputStorage.getBytes.mockReset();
      await rm(folder, { recursive: true, force: true });
    }
  }, 20_000);

  it("organizes reusable scenes in owned groups, preserves introductions on fork and retains scenes when deleting groups", async () => {
    type Group =
      inferRouterOutputs<MediaHubAppRouter>["mediaHub"]["previs"]["createGroup"];
    const name = `Rooms ${crypto.randomUUID()}`;
    const response = await handlers.handlePrevisGroups(
      request("POST", { name }),
    );
    expect(response.status).toBe(201);
    const { group } = (await response.json()) as Group;
    expect(
      (await handlers.handlePrevisGroups(request("POST", { name }))).status,
    ).toBe(409);
    expect(
      (
        await handlers.handlePrevisGroups(
          request("POST", { name }, undefined, tokens.other),
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await handlers.handlePrevisCreate(
          request(
            "POST",
            { title: "Foreign", group_id: group.id },
            undefined,
            tokens.other,
          ),
        )
      ).status,
    ).toBe(404);
    const original = await document(
      await handlers.handlePrevisCreate(
        request("POST", {
          title: "Reusable room",
          description: "Living room with space for tracking shots",
          group_id: group.id,
          recipe,
        }),
      ),
    );
    const copied = await document(
      await handlers.handlePrevisFork(
        request("POST", { revision_id: original.revision.id }),
        original.scene.id,
      ),
    );
    expect(copied.scene).toMatchObject({
      groupId: group.id,
      description: original.scene.description,
    });
    const listed = await handlers.handlePrevisList(
      new Request(
        `http://previs.test/api/v1/previs?group_id=${group.id}&search=tracking`,
        { headers: request("GET").headers },
      ),
    );
    expect(
      ((await listed.json()) as { items: { id: string }[] }).items
        .map((item) => item.id)
        .sort(),
    ).toEqual([original.scene.id, copied.scene.id].sort());
    const renameResults = await Promise.all(
      ["A", "B"].map((suffix) =>
        handlers.handlePrevisGroup(
          request("PATCH", { version: 1, name: `${name}-${suffix}` }),
          group.id,
        ),
      ),
    );
    expect(renameResults.map((result) => result.status).sort()).toEqual([
      200, 409,
    ]);
    expect(
      (
        await handlers.handlePrevisGroup(
          request("DELETE", { version: 2 }, undefined, tokens.other),
          group.id,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handlers.handlePrevisGroup(
          request("DELETE", { version: 1 }),
          group.id,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await handlers.handlePrevisGroup(
          request("DELETE", { version: 2 }),
          group.id,
        )
      ).status,
    ).toBe(200);
    const retained = await document(
      await handlers.handlePrevisGet(request("GET"), original.scene.id),
    );
    expect(retained.scene).toMatchObject({
      groupId: null,
      description: original.scene.description,
      revisionCount: 1,
      version: original.scene.version + 1,
    });
    expect(retained.revision.id).toBe(original.revision.id);
    expect(
      (
        await document(
          await handlers.handlePrevisGet(request("GET"), copied.scene.id),
        )
      ).scene.groupId,
    ).toBeNull();
  }, 20_000);

  it("protects manually selected covers, deduplicates automatic thumbnails and restores the current revision cover", async () => {
    const { original, render } = await renderFixture([1, 2]);
    const dependencies = {
      render: () => Promise.resolve(output()),
      put: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    };
    await worker.runPrevisWorkerTick(database, dependencies);
    await worker.runPrevisWorkerTick(database, dependencies);
    const results = await renderItems(render.id);
    const first = results.items[0]!.artifact!,
      second = results.items[1]!.artifact!;
    let current = await document(
      await handlers.handlePrevisGet(request("GET"), original.scene.id),
    );
    expect(current.scene).toMatchObject({
      thumbnailArtifactId: null,
      thumbnailRevisionId: null,
      version: original.scene.version,
    });
    current = await document(
      await handlers.handlePrevisPatch(
        request("PATCH", {
          version: current.scene.version,
          thumbnail_artifact_id: second.id,
        }),
        original.scene.id,
      ),
    );
    expect(current.scene.thumbnailMode).toBe("manual");
    const advanced = await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", edit(original, 3, true)),
        original.scene.id,
      ),
    );
    expect(advanced.scene.thumbnailArtifactId).toBe(second.id);
    expect(
      (await handlers.handlePrevisThumbnail(request("POST"), original.scene.id))
        .status,
    ).toBe(412);
    const unrelated = await fixture();
    expect(
      (
        await handlers.handlePrevisPatch(
          request("PATCH", {
            version: unrelated.scene.version,
            thumbnail_artifact_id: first.id,
          }),
          unrelated.scene.id,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await handlers.handlePrevisThumbnail(
          request("POST", undefined, undefined, tokens.other),
          original.scene.id,
        )
      ).status,
    ).toBe(404);
    current = await document(
      await handlers.handlePrevisPatch(
        request("PATCH", {
          version: advanced.scene.version,
          thumbnail_artifact_id: null,
        }),
        original.scene.id,
      ),
    );
    const thumbnails = await Promise.all(
      [1, 2].map(async () => {
        const response = await handlers.handlePrevisThumbnail(
          request("POST"),
          original.scene.id,
        );
        expect(response.status).toBe(202);
        return (await response.json()) as Render;
      }),
    );
    expect(thumbnails[0]!.id).toBe(thumbnails[1]!.id);
    expect(thumbnails[0]!.purpose).toBe("thumbnail");
    await worker.runPrevisWorkerTick(database, dependencies);
    const thumbnail = (await renderItems(thumbnails[0]!.id)).items[0]!
      .artifact!;
    const covered = await document(
      await handlers.handlePrevisGet(request("GET"), original.scene.id),
    );
    expect(covered.scene).toMatchObject({
      thumbnailMode: "auto",
      thumbnailArtifactId: thumbnail.id,
      thumbnailRevisionId: advanced.revision.id,
      version: current.scene.version,
    });
    const batches = await renderHandlers.handlePrevisRenderList(
      request("GET"),
      original.scene.id,
    );
    expect(
      ((await batches.json()) as { items: { id: string }[] }).items.map(
        (batch) => batch.id,
      ),
    ).toEqual([render.id]);
  }, 20_000);

  it("pins render inputs, preserves expansion order beyond eight stills and deduplicates requests", async () => {
    const original = await fixture();
    const body = {
      revision_id: original.revision.id,
      view_ids: ["front"],
      frames: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      width: 64,
      height: 64,
    };
    const responses = await Promise.all(
      [1, 2].map(() =>
        renderHandlers.handlePrevisRenderCreate(
          request("POST", body, "render-once"),
          original.scene.id,
        ),
      ),
    );
    const batches = await Promise.all(
      responses.map(async (response) => {
        expect(response.status).toBe(202);
        return (await response.json()) as Render;
      }),
    );
    expect(batches[0]!.id).toBe(batches[1]!.id);
    expect(
      (
        await handlers.handlePrevisCreate(
          request("POST", { title: "Key collision" }, "render-once"),
        )
      ).status,
    ).toBe(409);
    const keyed = await document(
      await handlers.handlePrevisCreate(
        request("POST", { title: "Authoring key" }, "authoring-key"),
      ),
    );
    expect(
      (
        await renderHandlers.handlePrevisRenderCreate(
          request("POST", { revision_id: keyed.revision.id }, "authoring-key"),
          keyed.scene.id,
        )
      ).status,
    ).toBe(409);
    const items = await renderItems(batches[0]!.id);
    expect(items.items.map((item) => item.spec.frame)).toEqual(body.frames);
    expect(items.items.map((item) => item.position)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", edit(original, 7, true)),
        original.scene.id,
      ),
    );
    expect(batches[0]!.revisionId).toBe(original.revision.id);
    expect(
      (
        await renderHandlers.handlePrevisRenderCreate(
          request("POST", { ...body, width: 128 }, "render-once"),
          original.scene.id,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await renderHandlers.handlePrevisRenderCreate(
          request("POST", { ...body, profile: "h3_reference" }),
          original.scene.id,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await renderHandlers.handlePrevisRenderGet(
          request("GET", undefined, undefined, tokens.other),
          batches[0]!.id,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await renderHandlers.handlePrevisRenderChange(
          request("POST", {}, undefined, tokens.other),
          batches[0]!.id,
          "cancel",
        )
      ).status,
    ).toBe(404);
    await renderHandlers.handlePrevisRenderChange(
      request("POST", {}),
      batches[0]!.id,
      "cancel",
    );
  });

  it("retries only failed items, retains successes and imports PNGs idempotently with provenance", async () => {
    const { render } = await renderFixture([1, 2]);
    const put = vi.fn(() => Promise.resolve());
    const remove = vi.fn(() => Promise.resolve());
    await worker.runPrevisWorkerTick(database, {
      render: () => Promise.resolve(output()),
      put,
      remove,
    });
    await worker.runPrevisWorkerTick(database, {
      render: () => Promise.reject(new Error("deliberate renderer failure")),
      put,
      remove,
    });
    let items = await renderItems(render.id);
    expect(items.items.map((item) => item.status)).toEqual([
      "succeeded",
      "failed",
    ]);
    const firstArtifact = items.items[0]!.artifact!;
    await renderHandlers.handlePrevisRenderChange(
      request("POST", {}),
      render.id,
      "retry",
    );
    await worker.runPrevisWorkerTick(database, {
      render: () => Promise.resolve(output()),
      put,
      remove,
    });
    items = await renderItems(render.id);
    expect(items.items.map((item) => item.status)).toEqual([
      "succeeded",
      "succeeded",
    ]);
    expect(items.items[0]!.artifact!.id).toBe(firstArtifact.id);
    expect(items.items.map((item) => item.attempts.length)).toEqual([1, 2]);
    expect(put).toHaveBeenCalledTimes(2);
    const imports = await Promise.all(
      [1, 2].map(() =>
        renderHandlers.handlePrevisImagesImport(
          request("POST", { artifact_ids: [firstArtifact.id] }),
          render.id,
        ),
      ),
    );
    const results = await Promise.all(
      imports.map(async (response) => {
        expect(response.status).toBe(200);
        return (await response.json()) as { assets: { assetId: string }[] };
      }),
    );
    expect(results[0]).toEqual(results[1]);
    const assetId = results[0]!.assets[0]!.assetId;
    const [asset] = await database
      .select()
      .from(mediaImageAsset)
      .where(eq(mediaImageAsset.id, assetId));
    expect(asset).toMatchObject({
      origin: "previs",
      ownerUserId: owner,
      checksum: firstArtifact.checksum,
    });
    await database
      .update(mediaImageAsset)
      .set({ deletedAt: new Date() })
      .where(eq(mediaImageAsset.id, assetId));
    await renderHandlers.handlePrevisImagesImport(
      request("POST", { artifact_ids: [firstArtifact.id] }),
      render.id,
    );
    const [restored] = await database
      .select()
      .from(mediaImageAsset)
      .where(eq(mediaImageAsset.id, assetId));
    expect(restored?.deletedAt).toBeNull();
    expect(
      (
        await renderHandlers.handlePrevisArtifactDownload(
          request("GET", undefined, undefined, tokens.other),
          firstArtifact.id,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await renderHandlers.handlePrevisImagesImport(
          request(
            "POST",
            { artifact_ids: [firstArtifact.id] },
            undefined,
            tokens.other,
          ),
          render.id,
        )
      ).status,
    ).toBe(404);
  }, 20_000);

  it("fences expired attempts after interruption and allows only the replacement to publish", async () => {
    const { render } = await renderFixture();
    const old = (await worker.claimPrevisItem(database))!;
    await database
      .update(mediaPrevisRenderAttempt)
      .set({ leaseExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(mediaPrevisRenderAttempt.id, old.attemptId));
    expect(await worker.recoverPrevisAttempts(database)).toBe(1);
    expect((await renderItems(render.id)).items[0]!.status).toBe("interrupted");
    await renderHandlers.handlePrevisRenderChange(
      request("POST", {}),
      render.id,
      "retry",
    );
    const current = (await worker.claimPrevisItem(database))!;
    const { content, ...metadata } = output();
    expect(
      await worker.publishPrevisOutput(
        database,
        old,
        metadata,
        "stale-output",
        content.length,
      ),
    ).toBe(false);
    expect(
      await worker.publishPrevisOutput(
        database,
        current,
        metadata,
        `current-${current.attemptId}`,
        content.length,
      ),
    ).toBe(true);
    const items = await renderItems(render.id);
    expect(items.items[0]!.attempts.map((attempt) => attempt.status)).toEqual([
      "interrupted",
      "succeeded",
    ]);
    expect(items.items[0]!.artifact!.attemptId).toBe(current.attemptId);
  });

  it("hands independent seeded images off to the caller without publishing a template or output to the library", async () => {
    const batchApi = await import("../lib/agent-image-batch");
    const { original, render } = await renderFixture([7]);
    await worker.runPrevisWorkerTick(database, {
      render: () => Promise.resolve(output()),
      put: vi.fn(() => Promise.resolve()),
      remove: vi.fn(() => Promise.resolve()),
    });
    const artifact = (await renderItems(render.id)).items[0]!.artifact!;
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
      revisionId: original.revision.id,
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
      vi.stubEnv("MEDIA_HUB_PREVIS_LEGACY_READ_ONLY", "true");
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

  it("ignores late historical covers and restores cached thumbnails after rollback", async () => {
    const original = await fixture();
    const service =
      await import("../../../../packages/api/src/router/media-hub/previs-render-service");
    await service.requestPrevisThumbnail(database, owner, original.scene.id);
    const claim = (await worker.claimPrevisItem(database))!;
    const advanced = await document(
      await handlers.handlePrevisRevisionCreate(
        request("POST", edit(original, 4, true)),
        original.scene.id,
      ),
    );
    const { content, ...metadata } = output();
    expect(
      await worker.publishPrevisOutput(
        database,
        claim,
        metadata,
        `previs/history/${crypto.randomUUID()}.png`,
        content.length,
      ),
    ).toBe(true);
    expect(
      (
        await document(
          await handlers.handlePrevisGet(request("GET"), original.scene.id),
        )
      ).scene.thumbnailArtifactId,
    ).toBeNull();
    const automatic = await service.requestPrevisThumbnail(
      database,
      owner,
      original.scene.id,
    );
    const dependencies = {
      render: () => Promise.resolve(output()),
      put: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    };
    await worker.runPrevisWorkerTick(database, dependencies);
    const coverId = (await renderItems(automatic.id)).items[0]!.artifact!.id;
    let scene = await document(
      await handlers.handlePrevisGet(request("GET"), original.scene.id),
    );
    expect(scene.scene.thumbnailArtifactId).toBe(coverId);
    scene = await document(
      await handlers.handlePrevisPatch(
        request("PATCH", {
          version: scene.scene.version,
          head_revision_id: original.revision.id,
          expected_head_revision_id: advanced.revision.id,
        }),
        original.scene.id,
      ),
    );
    await service.requestPrevisThumbnail(database, owner, original.scene.id);
    await worker.runPrevisWorkerTick(database, dependencies);
    scene = await document(
      await handlers.handlePrevisGet(request("GET"), original.scene.id),
    );
    await document(
      await handlers.handlePrevisPatch(
        request("PATCH", {
          version: scene.scene.version,
          head_revision_id: advanced.revision.id,
          expected_head_revision_id: original.revision.id,
        }),
        original.scene.id,
      ),
    );
    expect(
      (await service.requestPrevisThumbnail(database, owner, original.scene.id))
        .id,
    ).toBe(automatic.id);
    expect(
      (
        await document(
          await handlers.handlePrevisGet(request("GET"), original.scene.id),
        )
      ).scene.thumbnailArtifactId,
    ).toBe(coverId);
  }, 20_000);

  it("cancels running work before upload and serializes concurrent claims", async () => {
    const { render } = await renderFixture([1, 2]);
    const claims = await Promise.all([
      worker.claimPrevisItem(database),
      worker.claimPrevisItem(database),
    ]);
    expect(new Set(claims.map((claim) => claim!.item.id)).size).toBe(2);
    await renderHandlers.handlePrevisRenderChange(
      request("POST", {}),
      render.id,
      "cancel",
    );
    for (const claim of claims)
      expect(await worker.heartbeatPrevisAttempt(database, claim!)).toBe(false);
    await database
      .update(mediaPrevisRenderAttempt)
      .set({ leaseExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(mediaPrevisRenderAttempt.status, "running"));
    await worker.recoverPrevisAttempts(database);
    expect(
      (await renderItems(render.id)).items.every(
        (item) => item.status === "canceled",
      ),
    ).toBe(true);
    const fresh = await renderFixture();
    const put = vi.fn(() => Promise.resolve());
    await worker.runPrevisWorkerTick(database, {
      render: async () => {
        await renderHandlers.handlePrevisRenderChange(
          request("POST", {}),
          fresh.render.id,
          "cancel",
        );
        return output();
      },
      put,
    });
    expect(put).not.toHaveBeenCalled();
    expect((await renderItems(fresh.render.id)).items[0]!.status).toBe(
      "canceled",
    );
  }, 20_000);

  it("keeps a committed object when publish throws before acknowledging success", async () => {
    const { render } = await renderFixture([1, 2]);
    const remove = vi.fn(() => Promise.resolve());
    const dependencies = {
      render: () => Promise.resolve(output()),
      put: () => Promise.resolve(),
      remove,
    };
    await worker.runPrevisWorkerTick(database, {
      ...dependencies,
      publish: async (...args) => {
        expect(await worker.publishPrevisOutput(...args)).toBe(true);
        throw new Error("Lost commit acknowledgement");
      },
    });
    expect(remove).not.toHaveBeenCalled();
    await worker.runPrevisWorkerTick(database, {
      ...dependencies,
      publish: () => Promise.reject(new Error("Transaction rolled back")),
    });
    expect(remove).toHaveBeenCalledTimes(1);
    const { items } = await renderItems(render.id);
    expect(items.map((item) => item.status)).toEqual(["succeeded", "failed"]);
    expect(remove).not.toHaveBeenCalledWith(items[0]!.artifact!.storageKey);
  }, 20_000);

  it("admits a thumbnail while an overlapping revision insert holds the owner foreign-key lock", async () => {
    const original = await fixture();
    const result = await database.transaction(async (tx) => {
      await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, owner))
        .for("key share");
      const admission = handlers.handlePrevisThumbnail(
        request("POST"),
        original.scene.id,
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), 5_000);
      });
      try {
        const admitted = await Promise.race([
          admission.then((response) => response.status === 202),
          deadline,
        ]);
        return { admission, admitted };
      } finally {
        clearTimeout(timer);
      }
    });
    const response = await result.admission;
    expect(response.status).toBe(202);
    const thumbnail = (await response.json()) as Render;
    await renderHandlers.handlePrevisRenderChange(
      request("POST", {}),
      thumbnail.id,
      "cancel",
    );
    expect(result.admitted).toBe(true);
  }, 20_000);

  it("scans beyond a full page of over-quota thumbnail candidates", async () => {
    await database.update(mediaPrevisScene).set({ archivedAt: new Date() });
    const seed = (await fixture()).revision;
    const scenes = Array.from({ length: 11 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      ownerUserId: i === 10 ? other : owner,
      title: `Thumbnail candidate ${i}`,
    }));
    await database.insert(mediaPrevisScene).values(scenes);
    for (const scene of scenes) {
      const revisionId = crypto.randomUUID();
      await database.insert(mediaPrevisRevision).values({
        id: revisionId,
        sceneId: scene.id,
        revisionNumber: 1,
        createdBy: scene.ownerUserId,
        recipe: seed.recipe,
        views: seed.views,
        checksum: seed.checksum,
        engineVersion: seed.engineVersion,
        schemaVersion: seed.schemaVersion,
      });
      await database
        .update(mediaPrevisScene)
        .set({ headRevisionId: revisionId, revisionCount: 1 })
        .where(eq(mediaPrevisScene.id, scene.id));
    }
    const reserved = await renderFixture();
    const [reservedItem] = await database
      .select()
      .from(mediaPrevisRenderItem)
      .where(eq(mediaPrevisRenderItem.renderId, reserved.render.id));
    expect(reservedItem).toBeDefined();
    await database.insert(mediaPrevisRenderItem).values(
      Array.from({ length: 127 }, (_, i) => ({
        id: crypto.randomUUID(),
        renderId: reserved.render.id,
        spec: reservedItem!.spec,
        position: i + 1,
      })),
    );
    const service =
      await import("../../../../packages/api/src/router/media-hub/previs-render-service");
    expect(await service.queuePrevisThumbnail(database)).toBe(true);
    const thumbnails = await database
      .select()
      .from(mediaPrevisRender)
      .where(
        and(
          eq(mediaPrevisRender.purpose, "thumbnail"),
          eq(mediaPrevisRender.ownerUserId, other),
        ),
      );
    expect(thumbnails.map((item) => item.sceneId)).toEqual([scenes[10]!.id]);
  }, 20_000);
});
