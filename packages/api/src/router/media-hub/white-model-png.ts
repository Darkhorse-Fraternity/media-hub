import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";

import type { db } from "@acme/db/client";
import type { MediaAwThreeCaptureSource } from "@acme/db/schema";
import { and, eq, isNull, sql } from "@acme/db";
import { mediaImageAsset, mediaImageAwThreeSource } from "@acme/db/schema";
import { deleteMediaHubObject, putMediaHubObject } from "@acme/storage";
import { WHITE_MODEL_PNG_MAX_BYTES } from "@acme/validators";

import { checksumProviderValue } from "./provider-contract";

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export async function registerWhiteModelPng(input: {
  database: typeof db;
  owner: string;
  filename: string;
  content: Buffer;
  awThreeSource?: MediaAwThreeCaptureSource;
}) {
  const { database, owner, filename, content, awThreeSource } = input;
  if (
    content.length < 33 ||
    content.length > WHITE_MODEL_PNG_MAX_BYTES ||
    !content.subarray(0, 8).equals(pngSignature) ||
    content.readUInt32BE(8) !== 13 ||
    content.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new TRPCError({
      code: awThreeSource ? "BAD_GATEWAY" : "BAD_REQUEST",
      message: awThreeSource
        ? "AW Three 没有返回有效的 PNG"
        : "Registered white-model reference must be a PNG",
    });
  }
  const width = content.readUInt32BE(16);
  const height = content.readUInt32BE(20);
  if (width < 1 || height < 1 || width > 4096 || height > 4096) {
    throw new TRPCError({
      code: awThreeSource ? "BAD_GATEWAY" : "BAD_REQUEST",
      message: "PNG width and height must be between 1 and 4096 pixels",
    });
  }
  if (
    awThreeSource &&
    (width !== awThreeSource.width || height !== awThreeSource.height)
  ) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "AW Three 返回的 PNG 尺寸与请求不一致",
    });
  }

  const checksum = `sha256:${createHash("sha256").update(content).digest("hex")}`;
  const write: { storageKey?: string; committing: boolean } = {
    committing: false,
  };
  try {
    return await database.transaction(async (tx) => {
      const lockKey = `media-hub:white-model:${owner}:${checksum}`;
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
      );
      const [existing] = await tx
        .select()
        .from(mediaImageAsset)
        .where(
          and(
            eq(mediaImageAsset.ownerUserId, owner),
            eq(mediaImageAsset.checksum, checksum),
            eq(mediaImageAsset.contentType, "image/png"),
            eq(mediaImageAsset.origin, "upload"),
            isNull(mediaImageAsset.deletedAt),
          ),
        )
        .limit(1)
        .for("update");
      const id = existing?.id ?? crypto.randomUUID();
      const storageKey =
        existing?.storageKey ?? `media-hub/image/${owner}/${id}.png`;
      if (!existing) {
        write.storageKey = storageKey;
        await putMediaHubObject(storageKey, content, "image/png");
        await tx.insert(mediaImageAsset).values({
          id,
          storageKey,
          filename,
          contentType: "image/png",
          width,
          height,
          sizeBytes: content.length,
          checksum,
          origin: "upload",
          ownerUserId: owner,
        });
      }
      if (awThreeSource) {
        await tx
          .insert(mediaImageAwThreeSource)
          .values({
            assetId: id,
            snapshotChecksum: checksumProviderValue(awThreeSource),
            source: awThreeSource,
          })
          .onConflictDoNothing();
      }

      write.committing = true;
      return {
        id,
        storageKey,
        checksum,
        filename: existing?.filename ?? filename,
        width,
        height,
      };
    });
  } catch (error) {
    const { storageKey, committing } = write;
    if (
      storageKey &&
      (!committing ||
        (await database.query.mediaImageAsset
          .findFirst({
            columns: { id: true },
            where: eq(mediaImageAsset.storageKey, storageKey),
          })
          .then(
            (asset) => !asset,
            () => false,
          )))
    ) {
      await deleteMediaHubObject(storageKey).catch(() => undefined);
    }
    throw error;
  }
}
