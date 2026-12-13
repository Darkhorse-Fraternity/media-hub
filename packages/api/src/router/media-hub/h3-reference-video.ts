import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { TRPCError } from "@trpc/server";

import type { MediaGenerationReferenceVideo } from "@acme/db/schema";
import { getMediaHubObject } from "@acme/storage";
import {
  matchesH3ReferenceAspect,
  MEDIA_H3_REFERENCE_VIDEO_FPS,
  MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES,
  MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES,
  MEDIA_H3_REFERENCE_VIDEO_MIN_FRAMES,
} from "@acme/validators";

const execFileAsync = promisify(execFile);

export class H3ReferenceVideoChangedError extends Error {
  readonly code = "reference_video_changed";
  readonly failureStage = "input_validation";
  readonly retryable = false;

  constructor() {
    super("参考视频在提交后发生变化，请重新创建任务");
  }
}

export async function loadVerifiedH3ReferenceVideo(
  reference: MediaGenerationReferenceVideo,
): Promise<Buffer> {
  const content = await getMediaHubObject(
    reference.storageKey,
    undefined,
    MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES,
  );
  if (
    `sha256:${createHash("sha256").update(content).digest("hex")}` !==
    reference.checksum
  ) {
    throw new H3ReferenceVideoChangedError();
  }
  return content;
}

export function h3ReferenceFrameCount(durationSeconds: number): number {
  const frames = Math.ceil(durationSeconds * MEDIA_H3_REFERENCE_VIDEO_FPS);
  return Math.min(
    362,
    Math.max(
      MEDIA_H3_REFERENCE_VIDEO_MIN_FRAMES,
      Math.ceil((frames - 5) / 17) * 17 + 5,
    ),
  );
}

export function assertH3ReferenceVideoLength(frameCount: number): void {
  if (frameCount > MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `参考视频最多 ${MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES} 帧（约 5 秒，24 FPS），请选择较短的片段。成片仍可设为 5–15 秒。`,
    });
  }
}

interface ReferenceProbe {
  streams?: {
    codec_type?: string;
    codec_name?: string;
    pix_fmt?: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    nb_read_frames?: string;
    duration?: string;
  }[];
  format?: { duration?: string };
  frames?: { best_effort_timestamp_time?: string }[];
}

export function referenceVideoProbeMetadata(
  probe: ReferenceProbe,
  expected: { width: number; height: number },
): Omit<
  MediaGenerationReferenceVideo,
  "storageKey" | "name" | "contentType" | "checksum"
> {
  const video = probe.streams?.find((stream) => stream.codec_type === "video");
  const [numerator, denominator = "1"] = (video?.avg_frame_rate ?? "").split(
    "/",
  );
  const fps = Number(numerator) / Number(denominator);
  const frameCount = Number(video?.nb_read_frames);
  const durationSeconds = Number(video?.duration ?? probe.format?.duration);
  const width = video?.width ?? 0;
  const height = video?.height ?? 0;
  if (
    video?.codec_name !== "h264" ||
    !Number.isFinite(fps) ||
    Math.abs(fps - MEDIA_H3_REFERENCE_VIDEO_FPS) > 0.001 ||
    frameCount < MEDIA_H3_REFERENCE_VIDEO_MIN_FRAMES ||
    frameCount > 362 ||
    (frameCount - 5) % 17 !== 0 ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 2 ||
    durationSeconds > 15.1 ||
    Math.abs(durationSeconds - frameCount / MEDIA_H3_REFERENCE_VIDEO_FPS) >
      1 / MEDIA_H3_REFERENCE_VIDEO_FPS ||
    width < 64 ||
    height < 64 ||
    width > 1344 ||
    height > 1344 ||
    !matchesH3ReferenceAspect({ width, height }, expected)
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "参考视频必须为 H.264 MP4、24 FPS、按 17n+5 帧对齐，宽高各 64–1344 且画幅与输出一致",
    });
  }
  return { width, height, fps, frameCount, durationSeconds };
}

export function assertReferenceStorageOwner(
  key: string,
  ownerId: string,
  kind: "video" | "cover",
): void {
  const prefix = `media-hub/${kind}/${ownerId}/`;
  if (
    !key.startsWith(prefix) ||
    !/^[a-zA-Z0-9-]+\.[a-zA-Z0-9]+$/.test(key.slice(prefix.length))
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "参考素材必须由当前用户通过上传接口上传",
    });
  }
}

export async function inspectH3ReferenceVideo(
  input: { storageKey: string; name: string; contentType: "video/mp4" },
  ownerId: string,
  expected: { width: number; height: number },
): Promise<MediaGenerationReferenceVideo> {
  assertReferenceStorageOwner(input.storageKey, ownerId, "video");
  return inspectStoredH3ReferenceVideo(input, expected);
}

/** Internal: the caller must establish ownership before passing a stored artifact. */
export async function inspectStoredH3ReferenceVideo(
  input: { storageKey: string; name: string; contentType: "video/mp4" },
  expected: { width: number; height: number },
): Promise<MediaGenerationReferenceVideo> {
  let content: Buffer;
  try {
    content = await getMediaHubObject(
      input.storageKey,
      undefined,
      MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES,
    );
  } catch (error) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "参考视频未上传、不可读取或超过 50 MB",
      cause: error,
    });
  }
  return {
    ...input,
    ...(await inspectH3ReferenceVideoBytes(content, expected)),
  };
}

export async function inspectH3ReferenceVideoBytes(
  content: Buffer,
  expected: { width: number; height: number },
  awThree = false,
) {
  if (!content.length || content.length > MEDIA_H3_REFERENCE_VIDEO_MAX_BYTES)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "参考视频为空或超过 50 MB",
    });
  const dir = await mkdtemp(join(tmpdir(), "media-hub-previs-"));
  try {
    const path = join(dir, "reference.mp4");
    await writeFile(path, content);
    let probe: ReferenceProbe;
    try {
      const { stdout } = await execFileAsync(
        process.env.FFPROBE_PATH ?? "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file,pipe",
          "-count_frames",
          "-show_streams",
          "-show_format",
          ...(awThree
            ? [
                "-show_frames",
                "-show_entries",
                "frame=best_effort_timestamp_time:stream=codec_type,codec_name,pix_fmt,width,height,avg_frame_rate,nb_read_frames,duration:format=duration",
              ]
            : []),
          "-of",
          "json",
          path,
        ],
        { timeout: 30_000, maxBuffer: 2_000_000 },
      );
      probe = JSON.parse(stdout) as ReferenceProbe;
    } catch (error) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "参考视频无法通过 ffprobe 解析",
        cause: error,
      });
    }
    const metadata = referenceVideoProbeMetadata(probe, expected);
    assertH3ReferenceVideoLength(metadata.frameCount);
    if (
      awThree &&
      (content.toString("ascii", 4, 8) !== "ftyp" ||
        probe.streams?.length !== 1 ||
        probe.streams[0]?.pix_fmt !== "yuv420p" ||
        metadata.width !== expected.width ||
        metadata.height !== expected.height ||
        metadata.frameCount !== MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES ||
        probe.frames?.length !== metadata.frameCount ||
        probe.frames.some((frame, index) => {
          const seconds = Number(frame.best_effort_timestamp_time);
          return (
            !Number.isFinite(seconds) ||
            Math.abs(seconds - index / MEDIA_H3_REFERENCE_VIDEO_FPS) > 0.002
          );
        }))
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "AW Three 运动参考必须为无音轨的 H.264 yuv420p MP4、24 FPS 恒定帧率、124 帧，且尺寸与请求一致",
      });
    }
    return {
      ...metadata,
      checksum: `sha256:${createHash("sha256").update(content).digest("hex")}`,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
