import { TRPCError } from "@trpc/server";

import type { db as database } from "@acme/db/client";
import { and, eq, inArray, isNull } from "@acme/db";
import { mediaImageAsset } from "@acme/db/schema";

/** Ordinary image-library access is owner-only, including for administrators. */
export function canAccessMediaImageAsset(input: {
  actorUserId: string;
  ownerUserId: string;
}): boolean {
  return input.actorUserId === input.ownerUserId;
}

export async function requireOwnedImageAssets(
  db: Pick<typeof database, "query">,
  ownerUserId: string,
  assetIds: string[],
) {
  if (new Set(assetIds).size !== assetIds.length) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "不能重复选择同一张图片",
    });
  }
  if (assetIds.length === 0) return [];
  const assets = await db.query.mediaImageAsset.findMany({
    where: and(
      inArray(mediaImageAsset.id, assetIds),
      eq(mediaImageAsset.ownerUserId, ownerUserId),
      isNull(mediaImageAsset.deletedAt),
    ),
  });
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return assetIds.map((assetId) => {
    const asset = byId.get(assetId);
    if (!asset) {
      throw new TRPCError({ code: "NOT_FOUND", message: "图片素材不存在" });
    }
    return asset;
  });
}
