import { z } from "zod/v4";

export const mediaPrevisIdempotencyKeySchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\x21-\x7e]+$/);
const resourceId = z.string().uuid();

export const listMediaPrevisScenesSchema = z
  .object({
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(30),
    search: z.string().trim().max(200).default(""),
    status: z.enum(["active", "archived", "all"]).default("active"),
    groupId: resourceId.nullable().optional(),
  })
  .strict();

export const mediaPrevisSceneIdSchema = z.object({ id: resourceId }).strict();
export const mediaPrevisRevisionIdSchema = z
  .object({ revisionId: resourceId })
  .strict();

export const listMediaPrevisRevisionsSchema = z
  .object({
    id: resourceId,
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(30),
  })
  .strict();

export const mediaPrevisRenderIdSchema = z
  .object({ renderId: resourceId })
  .strict();
export const listMediaPrevisRendersSchema = listMediaPrevisRevisionsSchema;
export const listMediaPrevisRenderItemsSchema = z
  .object({
    renderId: resourceId,
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(64),
  })
  .strict();
export const importMediaPrevisImagesSchema = z
  .object({
    renderId: resourceId,
    artifactIds: z.array(resourceId).min(1).max(64),
  })
  .strict();
export const mediaPrevisArtifactIdSchema = z
  .object({ artifactId: resourceId })
  .strict();
