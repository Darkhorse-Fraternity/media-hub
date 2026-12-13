import type { z } from "zod/v4";
import { TRPCError } from "@trpc/server";

import type { db as applicationDb } from "@acme/db/client";
import type { importMediaPrevisImagesSchema } from "@acme/validators";
import { and, count, desc, eq, inArray } from "@acme/db";
import {
  mediaImageAsset,
  mediaPrevisArtifact,
  mediaPrevisRender,
  mediaPrevisRenderAttempt,
  mediaPrevisRenderItem,
  mediaPrevisScene,
} from "@acme/db/schema";

type Database = typeof applicationDb;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Pick<Database, "select">;
const missing = () =>
  new TRPCError({ code: "NOT_FOUND", message: "白模资源不存在" });

export async function ownedPrevisRender(
  database: Reader,
  owner: string,
  renderId: string,
) {
  const [render] = await database
    .select()
    .from(mediaPrevisRender)
    .where(
      and(
        eq(mediaPrevisRender.id, renderId),
        eq(mediaPrevisRender.ownerUserId, owner),
      ),
    )
    .limit(1);
  if (!render) throw missing();
  return render;
}

export async function findOwnedPrevisArtifact(
  database: Reader,
  owner: string,
  artifactId: string,
) {
  const [row] = await database
    .select({
      artifact: mediaPrevisArtifact,
      item: mediaPrevisRenderItem,
      render: mediaPrevisRender,
    })
    .from(mediaPrevisArtifact)
    .innerJoin(
      mediaPrevisRenderItem,
      eq(mediaPrevisArtifact.itemId, mediaPrevisRenderItem.id),
    )
    .innerJoin(
      mediaPrevisRender,
      eq(mediaPrevisRenderItem.renderId, mediaPrevisRender.id),
    )
    .where(
      and(
        eq(mediaPrevisArtifact.id, artifactId),
        eq(mediaPrevisRender.ownerUserId, owner),
        eq(mediaPrevisRenderItem.status, "succeeded"),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function ownedPrevisArtifact(
  database: Reader,
  owner: string,
  artifactId: string,
) {
  const row = await findOwnedPrevisArtifact(database, owner, artifactId);
  if (!row) throw missing();
  return row;
}

export async function getPrevisRender(
  database: Database,
  owner: string,
  renderId: string,
) {
  const render = await ownedPrevisRender(database, owner, renderId);
  const groups = await database
    .select({ status: mediaPrevisRenderItem.status, count: count() })
    .from(mediaPrevisRenderItem)
    .where(eq(mediaPrevisRenderItem.renderId, renderId))
    .groupBy(mediaPrevisRenderItem.status);
  const counts = Object.fromEntries(
    groups.map((group) => [group.status, group.count]),
  );
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  const pending = (counts.queued ?? 0) + (counts.running ?? 0);
  const status = pending
    ? counts.running
      ? "running"
      : "queued"
    : counts.succeeded === total
      ? "succeeded"
      : counts.canceled === total
        ? "canceled"
        : counts.succeeded
          ? "partial"
          : "failed";
  return { ...render, status, counts, total, completed: total - pending };
}

export async function listPrevisRenders(
  database: Database,
  owner: string,
  input: { id: string; page: number; pageSize: number },
) {
  const [scene] = await database
    .select({ id: mediaPrevisScene.id })
    .from(mediaPrevisScene)
    .where(
      and(
        eq(mediaPrevisScene.id, input.id),
        eq(mediaPrevisScene.ownerUserId, owner),
      ),
    )
    .limit(1);
  if (!scene) throw missing();
  const where = and(
    eq(mediaPrevisRender.sceneId, scene.id),
    eq(mediaPrevisRender.ownerUserId, owner),
    eq(mediaPrevisRender.purpose, "render"),
  );
  const renders = await database
    .select()
    .from(mediaPrevisRender)
    .where(where)
    .orderBy(desc(mediaPrevisRender.createdAt), desc(mediaPrevisRender.id))
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize);
  const [total] = await database
    .select({ total: count() })
    .from(mediaPrevisRender)
    .where(where);
  return {
    items: await Promise.all(
      renders.map((render) => getPrevisRender(database, owner, render.id)),
    ),
    total: total?.total ?? 0,
    page: input.page,
    pageSize: input.pageSize,
  };
}

export async function listPrevisRenderItems(
  database: Database,
  owner: string,
  input: { renderId: string; page: number; pageSize: number },
) {
  const render = await getPrevisRender(database, owner, input.renderId);
  const items = await database
    .select()
    .from(mediaPrevisRenderItem)
    .where(eq(mediaPrevisRenderItem.renderId, render.id))
    .orderBy(mediaPrevisRenderItem.position)
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize);
  const ids = items.map((item) => item.id);
  const artifacts = ids.length
    ? await database
        .select()
        .from(mediaPrevisArtifact)
        .where(inArray(mediaPrevisArtifact.itemId, ids))
    : [];
  const attempts = ids.length
    ? await database
        .select()
        .from(mediaPrevisRenderAttempt)
        .where(inArray(mediaPrevisRenderAttempt.itemId, ids))
        .orderBy(mediaPrevisRenderAttempt.number)
    : [];
  return {
    items: items.map((item) => ({
      ...item,
      attempts: attempts.filter((attempt) => attempt.itemId === item.id),
      artifact:
        artifacts.find((artifact) => artifact.itemId === item.id) ?? null,
    })),
    total: render.total,
    page: input.page,
    pageSize: input.pageSize,
  };
}

export async function importPrevisImages(
  database: Database,
  owner: string,
  input: z.infer<typeof importMediaPrevisImagesSchema>,
) {
  await ownedPrevisRender(database, owner, input.renderId);
  if (new Set(input.artifactIds).size !== input.artifactIds.length)
    throw new TRPCError({ code: "BAD_REQUEST", message: "产物不能重复" });
  return database.transaction(async (tx) => {
    const assets = [];
    for (const id of [...input.artifactIds].sort()) {
      const owned = await ownedPrevisArtifact(tx, owner, id);
      if (
        owned.render.id !== input.renderId ||
        owned.artifact.contentType !== "image/png"
      )
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "只能导入本批次的 PNG 产物",
        });
      const assetId = await linkPrevisImageAsset(tx, owner, owned, true);
      assets.push({ artifactId: id, assetId });
    }
    return { assets };
  });
}

/** Reuse the rendered PNG in place. Batch inputs never publish it to the library. */
export async function linkPrevisImageAsset(
  tx: Transaction,
  owner: string,
  owned: Awaited<ReturnType<typeof ownedPrevisArtifact>>,
  visible: boolean,
) {
  const [artifact] = await tx
    .select()
    .from(mediaPrevisArtifact)
    .where(eq(mediaPrevisArtifact.id, owned.artifact.id))
    .for("update");
  if (!artifact) throw missing();
  if (artifact.imageAssetId) {
    if (visible) {
      await tx
        .update(mediaImageAsset)
        .set({ deletedAt: null })
        .where(
          and(
            eq(mediaImageAsset.id, artifact.imageAssetId),
            eq(mediaImageAsset.ownerUserId, owner),
          ),
        );
    }
    return artifact.imageAssetId;
  }
  const assetId = crypto.randomUUID();
  await tx.insert(mediaImageAsset).values({
    id: assetId,
    storageKey: artifact.storageKey,
    filename: `白模-${owned.item.position + 1}.png`,
    contentType: "image/png",
    width: artifact.width,
    height: artifact.height,
    sizeBytes: artifact.sizeBytes,
    checksum: artifact.checksum,
    origin: "previs",
    ownerUserId: owner,
    deletedAt: visible ? null : new Date(),
  });
  await tx
    .update(mediaPrevisArtifact)
    .set({ imageAssetId: assetId })
    .where(eq(mediaPrevisArtifact.id, artifact.id));
  return assetId;
}
