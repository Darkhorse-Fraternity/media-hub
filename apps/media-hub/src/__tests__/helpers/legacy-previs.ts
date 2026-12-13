import { createHash } from "node:crypto";

import type { db as applicationDb } from "@acme/db/client";
import type { MediaPrevisRenderSpec } from "@acme/db/schema";
import { eq } from "@acme/db";
import {
  mediaPrevisArtifact,
  mediaPrevisRender,
  mediaPrevisRenderAttempt,
  mediaPrevisRenderItem,
  mediaPrevisRevision,
  mediaPrevisScene,
} from "@acme/db/schema";

/** Seed the format written by earlier Crucible releases, without loading that runtime. */
export async function seedLegacyPrevis(
  database: typeof applicationDb,
  owner: string,
  content: Buffer,
  overrides: Partial<MediaPrevisRenderSpec> = {},
) {
  const spec: MediaPrevisRenderSpec = {
    outputType: "image",
    profile: "standard",
    viewId: null,
    camera: null,
    sampleTime: 0,
    frame: 1,
    width: 64,
    height: 64,
    fps: 24,
    frameCount: 1,
    nominalDurationSeconds: 0,
    durationSeconds: 0,
    engineVersion: "0.20.0",
    ...overrides,
  };
  const sceneId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const renderId = crypto.randomUUID();
  const itemId = crypto.randomUUID();
  const attemptId = crypto.randomUUID();
  const artifactId = crypto.randomUUID();
  const checksum = `sha256:${createHash("sha256").update(content).digest("hex")}`;
  const extension = spec.outputType === "video" ? "mp4" : "png";
  const storageKey = `test-archive/${artifactId}.${extension}`;
  const recipe = { format: "crucible.scene", schemaVersion: 1, nodes: [] };
  await database.transaction(async (tx) => {
    await tx.insert(mediaPrevisScene).values({
      id: sceneId,
      ownerUserId: owner,
      title: "Historical composition",
      revisionCount: 1,
    });
    await tx.insert(mediaPrevisRevision).values({
      id: revisionId,
      sceneId,
      revisionNumber: 1,
      createdBy: owner,
      engineVersion: spec.engineVersion,
      recipe,
      views: [],
      checksum: "sha256:archived-document",
    });
    await tx
      .update(mediaPrevisScene)
      .set({ headRevisionId: revisionId })
      .where(eq(mediaPrevisScene.id, sceneId));
    await tx.insert(mediaPrevisRender).values({
      id: renderId,
      sceneId,
      revisionId,
      ownerUserId: owner,
      request: {},
      requestHash: "sha256:archived-request",
    });
    await tx.insert(mediaPrevisRenderItem).values({
      id: itemId,
      renderId,
      position: 0,
      spec,
      status: "succeeded",
      attemptNumber: 1,
      currentAttemptId: attemptId,
    });
    await tx.insert(mediaPrevisRenderAttempt).values({
      id: attemptId,
      itemId,
      number: 1,
      workerId: "old-worker",
      status: "succeeded",
      heartbeatAt: new Date(0),
      leaseExpiresAt: new Date(0),
      finishedAt: new Date(0),
    });
    await tx.insert(mediaPrevisArtifact).values({
      id: artifactId,
      itemId,
      attemptId,
      revisionId,
      storageKey,
      contentType: extension === "mp4" ? "video/mp4" : "image/png",
      checksum,
      sizeBytes: content.length,
      width: spec.width,
      height: spec.height,
      frameCount: spec.frameCount,
      fps: spec.fps,
      durationSeconds: spec.durationSeconds,
      metadata: {},
    });
  });
  return {
    sceneId,
    revisionId,
    renderId,
    artifact: { id: artifactId, storageKey, checksum },
  };
}
