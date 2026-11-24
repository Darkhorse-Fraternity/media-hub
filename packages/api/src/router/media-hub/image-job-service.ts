import type { db as database } from "@acme/db/client";
import { mediaImageJob, mediaImageJobInput } from "@acme/db/schema";

import {
  defaultMediaImageProfile,
  scheduleMediaImageJob,
  startMediaImageScheduler,
} from "./image-generation";

type ImageJobTransaction = Parameters<
  Parameters<typeof database.transaction>[0]
>[0];

interface MediaImageJobInput {
  userId: string;
  title?: string;
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  seed?: number;
  outputCount: number;
  diversity: number;
  inputAssetIds?: string[];
  scriptId?: string;
  scriptShotId?: string;
  purpose?: "general" | "script-first-frame" | "image-batch";
}

export async function insertMediaImageJob(
  tx: ImageJobTransaction,
  input: MediaImageJobInput,
) {
  const id = crypto.randomUUID();
  const now = new Date();
  const inputAssetIds = input.inputAssetIds ?? [];
  const normalizedTitle = input.title?.trim();
  await tx.insert(mediaImageJob).values({
    id,
    scriptId: input.scriptId ?? null,
    scriptShotId: input.scriptShotId ?? null,
    purpose: input.purpose ?? "general",
    kind: inputAssetIds.length > 0 ? "edit" : "generate",
    title: normalizedTitle?.length ? normalizedTitle : null,
    prompt: input.prompt,
    negativePrompt: input.negativePrompt ?? "",
    width: input.width,
    height: input.height,
    seed: input.seed ?? null,
    outputCount: input.outputCount,
    diversity: input.diversity,
    profile: defaultMediaImageProfile(),
    status: "queued",
    createdBy: input.userId,
    createdAt: now,
    updatedAt: now,
  });
  if (inputAssetIds.length > 0) {
    await tx.insert(mediaImageJobInput).values(
      inputAssetIds.map((assetId, position) => ({
        id: crypto.randomUUID(),
        jobId: id,
        assetId,
        position,
        role: "reference",
      })),
    );
  }
  return id;
}

export async function queueMediaImageJob(
  input: MediaImageJobInput & { db: typeof database },
) {
  startMediaImageScheduler();
  const id = await input.db.transaction((tx) => insertMediaImageJob(tx, input));
  scheduleMediaImageJob(id);
  return { id, status: "queued" as const };
}
