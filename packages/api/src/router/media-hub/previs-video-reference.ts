import { TRPCError } from "@trpc/server";

import type { db as applicationDb } from "@acme/db/client";

import { findOwnedAwThreeVideoArtifact } from "./aw-three-video-export";
import {
  assertH3ReferenceVideoLength,
  inspectStoredH3ReferenceVideo,
} from "./h3-reference-video";
import { findOwnedPrevisArtifact } from "./previs-render-service";

export async function ownedMotionReferenceArtifact(
  database: typeof applicationDb,
  owner: string,
  artifactId: string,
) {
  const legacy = await findOwnedPrevisArtifact(database, owner, artifactId);
  if (!legacy) {
    const artifact = await findOwnedAwThreeVideoArtifact(
      database,
      owner,
      artifactId,
    );
    if (!artifact)
      throw new TRPCError({ code: "NOT_FOUND", message: "白模资源不存在" });
    return { artifact, revisionId: undefined };
  }
  if (
    legacy.artifact.contentType !== "video/mp4" ||
    legacy.item.spec.profile !== "h3_reference"
  )
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "请使用白模工作台的 H3 参考 MP4 产物",
    });
  return { artifact: legacy.artifact, revisionId: legacy.artifact.revisionId };
}

export async function findOwnedPrevisDownload(
  database: typeof applicationDb,
  owner: string,
  artifactId: string,
) {
  const legacy = await findOwnedPrevisArtifact(database, owner, artifactId);
  return (
    legacy?.artifact ??
    findOwnedAwThreeVideoArtifact(database, owner, artifactId)
  );
}

export async function inspectPrevisReferenceVideo(
  database: typeof applicationDb,
  owner: string,
  artifactId: string,
  expected: { width: number; height: number },
) {
  const { artifact, revisionId } = await ownedMotionReferenceArtifact(
    database,
    owner,
    artifactId,
  );
  assertH3ReferenceVideoLength(artifact.frameCount);
  const reference = await inspectStoredH3ReferenceVideo(
    {
      storageKey: artifact.storageKey,
      name: `${artifact.id}.mp4`,
      contentType: "video/mp4",
    },
    expected,
  );
  if (reference.checksum !== artifact.checksum)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "白模产物与保存的校验和不符",
    });
  return {
    ...reference,
    artifactId: artifact.id,
    ...(revisionId ? { revisionId } : {}),
  };
}
