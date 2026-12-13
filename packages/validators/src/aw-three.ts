import { z } from "zod/v4";

export const AW_THREE_SCENE_MAX_BYTES = 60 * 1024;
export const WHITE_MODEL_PNG_MAX_BYTES = 5_000_000;

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/);

export interface MediaAwThreeScene extends Record<string, unknown> {
  version: 1;
  projectId?: string;
  mapId: string;
  cameras: (Record<string, unknown> & { id: string; name: string })[];
}

export interface MediaAwThreeCaptureRequest {
  scene: MediaAwThreeScene;
  cameraId: string;
  width?: number;
  height?: number;
  timeSeconds?: number;
}

export type MediaAwThreeCaptureInput = Required<MediaAwThreeCaptureRequest>;

export const mediaAwThreeSceneSchema: z.ZodType<
  MediaAwThreeScene,
  MediaAwThreeScene
> = z
  .object({
    version: z.literal(1),
    projectId: id.optional(),
    mapId: id,
    cameras: z
      .array(
        z.object({ id, name: z.string().min(1).max(50) }).catchall(z.json()),
      )
      .min(1)
      .max(17),
  })
  .catchall(z.json());

export const mediaAwThreeCaptureSchema: z.ZodType<
  MediaAwThreeCaptureInput,
  MediaAwThreeCaptureRequest
> = z
  .strictObject({
    scene: mediaAwThreeSceneSchema,
    cameraId: id,
    width: z.number().int().min(320).max(1920).default(896),
    height: z.number().int().min(240).max(1920).default(512),
    timeSeconds: z.number().min(0).max(3600).default(0),
  })
  .refine(({ width, height }) => width * height <= 1920 * 1080, {
    path: ["height"],
    message: "输出不能超过 1920×1080 的像素预算",
  });

const videoDimension = z.number().int().min(64).max(1344).multipleOf(2);

export const mediaAwThreeVideoInputSchema = z.strictObject({
  scene: mediaAwThreeSceneSchema,
  cameraId: id,
  startSeconds: z.number().min(0).max(3600).default(0),
  width: videoDimension.default(1344),
  height: videoDimension.default(768),
});

export type MediaAwThreeVideoInput = z.output<
  typeof mediaAwThreeVideoInputSchema
>;

export const listMediaAwThreeVideoExportsSchema = z.strictObject({
  page: z.int().min(1).max(10_000).default(1),
  pageSize: z.int().min(1).max(100).default(20),
  status: z
    .enum(["queued", "running", "succeeded", "failed", "canceled"])
    .optional(),
});
