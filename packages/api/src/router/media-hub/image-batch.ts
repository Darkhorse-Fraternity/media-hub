import { TRPCError } from "@trpc/server";

import type { db as applicationDb } from "@acme/db/client";
import type { MediaImageBatchItem } from "@acme/db/schema";
import type { CreateMediaImageBatch } from "@acme/validators";
import { and, count, eq, inArray, isNull } from "@acme/db";
import {
  mediaImageAsset,
  mediaImageBatch,
  mediaImageJob,
  user,
} from "@acme/db/schema";
import { deleteMediaHubObject } from "@acme/storage";

import { requireOwnedImageAssets } from "./image-access";
import { scheduleMediaImageJob } from "./image-generation";
import { insertMediaImageJob } from "./image-job-service";
import { imageBatchScenePrompt } from "./image-prompt";
import {
  linkPrevisImageAsset,
  ownedPrevisArtifact,
} from "./previs-render-service";
import { checksumProviderValue } from "./provider-contract";

type Database = typeof applicationDb;
type Batch = typeof mediaImageBatch.$inferSelect;
const MAX_PENDING_IMAGES = 128;
const notFound = () =>
  new TRPCError({
    code: "NOT_FOUND",
    message: "Image batch or result not found",
  });

function ownedBatchWhere(owner: string, batchId: string) {
  return and(
    eq(mediaImageBatch.id, batchId),
    eq(mediaImageBatch.ownerUserId, owner),
  );
}

function batchJobsWhere(batch: Batch) {
  return and(
    eq(mediaImageJob.createdBy, batch.ownerUserId),
    eq(mediaImageJob.purpose, "image-batch"),
    inArray(
      mediaImageJob.id,
      batch.items.map(({ jobId }) => jobId),
    ),
  );
}

async function ownedBatch(database: Database, owner: string, batchId: string) {
  const batch = await database.query.mediaImageBatch.findFirst({
    where: ownedBatchWhere(owner, batchId),
  });
  if (!batch) throw notFound();
  return batch;
}

export async function createImageBatch(
  database: Database,
  owner: string,
  requestKey: string,
  input: CreateMediaImageBatch,
) {
  const requestChecksum = checksumProviderValue(input);
  const { batchId, jobIds } = await database.transaction(async (tx) => {
    // The same lock covers request replay and the per-account queue limit.
    await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, owner))
      .for("no key update");
    const existing = await tx.query.mediaImageBatch.findFirst({
      where: and(
        eq(mediaImageBatch.ownerUserId, owner),
        eq(mediaImageBatch.requestKey, requestKey),
      ),
    });
    if (existing) {
      if (existing.requestChecksum !== requestChecksum) {
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "Idempotency-Key was already used with a different image batch",
        });
      }
      return { batchId: existing.id, jobIds: [] };
    }

    const [pending] = await tx
      .select({ total: count() })
      .from(mediaImageJob)
      .where(
        and(
          eq(mediaImageJob.createdBy, owner),
          eq(mediaImageJob.purpose, "image-batch"),
          inArray(mediaImageJob.status, ["queued", "running"]),
        ),
      );
    if ((pending?.total ?? 0) + input.items.length > MAX_PENDING_IMAGES) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message:
          "At most 128 batch images may be queued or running per account",
      });
    }

    const artifactIds = new Set(
      input.items.flatMap((item) =>
        "previs_artifact_id" in item ? [item.previs_artifact_id] : [],
      ),
    );
    const anchors = new Map<
      string,
      { assetId: string; whiteModel: MediaImageBatchItem["whiteModel"] }
    >();
    for (const artifactId of [...artifactIds].sort()) {
      const owned = await ownedPrevisArtifact(tx, owner, artifactId);
      if (owned.artifact.contentType !== "image/png") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "The white-model reference must be a successful PNG render",
        });
      }
      const { artifact, item, render } = owned;
      const assetId = await linkPrevisImageAsset(tx, owner, owned, false);
      anchors.set(artifactId, {
        assetId,
        whiteModel: {
          source: "previs",
          artifactId,
          sceneId: render.sceneId,
          revisionId: artifact.revisionId,
          viewId: item.spec.viewId,
          frame: item.spec.frame,
          checksum: artifact.checksum,
        },
      });
    }

    const items: MediaImageBatchItem[] = [];
    for (const entry of input.items) {
      let assetId: string;
      let whiteModel: MediaImageBatchItem["whiteModel"];
      if ("previs_artifact_id" in entry) {
        const anchor = anchors.get(entry.previs_artifact_id);
        if (!anchor) throw notFound();
        ({ assetId, whiteModel } = anchor);
        if (entry.reference_asset_ids.includes(assetId)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Do not repeat the white-model PNG as an additional reference",
          });
        }
        await requireOwnedImageAssets(tx, owner, entry.reference_asset_ids);
      } else {
        assetId = entry.previs_asset_id;
        const [asset] = await requireOwnedImageAssets(tx, owner, [
          assetId,
          ...entry.reference_asset_ids,
        ]);
        if (asset?.contentType !== "image/png") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "The white-model asset must be a PNG",
          });
        }
        whiteModel = { source: "asset", assetId, checksum: asset.checksum };
      }
      const jobId = await insertMediaImageJob(tx, {
        userId: owner,
        purpose: "image-batch",
        prompt: imageBatchScenePrompt(entry.prompt, entry.variation),
        negativePrompt: entry.negative_prompt,
        width: input.width,
        height: input.height,
        seed: entry.seed,
        outputCount: 1,
        diversity: 0,
        inputAssetIds: [assetId, ...entry.reference_asset_ids],
      });
      items.push({
        itemId: entry.item_id,
        jobId,
        whiteModel,
        ...(entry.variation ? { variation: entry.variation } : {}),
      });
    }
    const id = crypto.randomUUID();
    await tx
      .insert(mediaImageBatch)
      .values({ id, ownerUserId: owner, requestKey, requestChecksum, items });
    return { batchId: id, jobIds: items.map(({ jobId }) => jobId) };
  });
  jobIds.forEach(scheduleMediaImageJob);
  return getImageBatch(database, owner, batchId);
}

export async function getImageBatch(
  database: Database,
  owner: string,
  batchId: string,
) {
  const batch = await ownedBatch(database, owner, batchId);
  const rows = await database
    .select({ job: mediaImageJob, image: mediaImageAsset })
    .from(mediaImageJob)
    .leftJoin(
      mediaImageAsset,
      and(
        eq(mediaImageAsset.jobId, mediaImageJob.id),
        eq(mediaImageAsset.ownerUserId, owner),
      ),
    )
    .where(batchJobsWhere(batch));

  const byJob = new Map(rows.map((row) => [row.job.id, row]));
  const counts = {
    queued: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    canceled: 0,
  };
  const items = batch.items.map((entry) => {
    const row = byJob.get(entry.jobId);
    if (!row) throw new Error("Image batch job is missing");
    const { job, image } = row;
    const status = job.status as keyof typeof counts;
    counts[status] += 1;
    return {
      ...entry,
      status,
      seed: job.seed,
      profile: job.profile,
      modelVersion: job.modelVersion,
      workflowVersion: job.workflowVersion,
      error: job.errorMessage,
      image: image && {
        id: image.id,
        contentType: image.contentType,
        width: image.width,
        height: image.height,
        sizeBytes: image.sizeBytes,
        checksum: image.checksum,
        downloadUrl: batch.releaseRequestedAt
          ? null
          : `/api/v1/image-batches/${batch.id}/assets/${image.id}`,
      },
    };
  });
  let status = "queued";
  if (counts.queued !== items.length) {
    if (counts.queued + counts.running > 0) status = "running";
    else if (counts.succeeded === items.length) status = "succeeded";
    else status = counts.succeeded > 0 ? "partial" : "failed";
  }
  return {
    id: batch.id,
    status,
    counts,
    createdAt: batch.createdAt,
    releaseRequestedAt: batch.releaseRequestedAt,
    releasedAt: batch.releasedAt,
    items,
  };
}

export async function getImageBatchAsset(
  database: Database,
  owner: string,
  batchId: string,
  assetId: string,
) {
  const batch = await ownedBatch(database, owner, batchId);
  if (batch.releaseRequestedAt) throw notFound();
  const [row] = await database
    .select({ image: mediaImageAsset })
    .from(mediaImageAsset)
    .innerJoin(mediaImageJob, eq(mediaImageAsset.jobId, mediaImageJob.id))
    .where(
      and(
        batchJobsWhere(batch),
        eq(mediaImageAsset.id, assetId),
        eq(mediaImageAsset.ownerUserId, owner),
        eq(mediaImageJob.status, "succeeded"),
      ),
    );
  if (!row) throw notFound();
  return row.image;
}

export async function releaseImageBatch(
  database: Database,
  owner: string,
  batchId: string,
) {
  const release = await database.transaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(mediaImageBatch)
      .where(ownedBatchWhere(owner, batchId))
      .for("update");
    if (!batch) throw notFound();
    if (batch.releasedAt) return false;
    const active = await tx.query.mediaImageJob.findFirst({
      where: and(
        batchJobsWhere(batch),
        inArray(mediaImageJob.status, ["queued", "running"]),
      ),
      columns: { id: true },
    });
    if (active)
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "Wait for all batch items to finish before releasing the result files",
      });
    if (!batch.releaseRequestedAt) {
      await tx
        .update(mediaImageBatch)
        .set({ releaseRequestedAt: new Date() })
        .where(eq(mediaImageBatch.id, batch.id));
    }
    return batch;
  });
  if (!release) return;

  const outputs = await database
    .select({ storageKey: mediaImageAsset.storageKey })
    .from(mediaImageAsset)
    .innerJoin(mediaImageJob, eq(mediaImageAsset.jobId, mediaImageJob.id))
    .where(
      and(
        batchJobsWhere(release),
        eq(mediaImageAsset.ownerUserId, owner),
        eq(mediaImageAsset.origin, "generated"),
      ),
    );
  const deletion = await Promise.allSettled(
    outputs.map(({ storageKey }) => deleteMediaHubObject(storageKey)),
  );
  const failure = deletion.find((result) => result.status === "rejected");
  if (failure)
    throw new Error("Image batch storage cleanup failed", {
      cause: failure.reason,
    });
  await database
    .update(mediaImageBatch)
    .set({ releasedAt: new Date() })
    .where(
      and(ownedBatchWhere(owner, batchId), isNull(mediaImageBatch.releasedAt)),
    );
}
