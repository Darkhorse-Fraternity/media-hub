import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { and, asc, eq, inArray } from "@acme/db";
import { db } from "@acme/db/client";
import { mediaGenerationJob, mediaTask } from "@acme/db/schema";
import { log } from "@acme/logger";
import { getMediaHubObject, putMediaHubObject } from "@acme/storage";

import type { ProviderQueueSnapshot } from "./generation-queue";
import { deliverGenerationResultNotification } from "./generation-notification";
import {
  GenerationOutputValidationError,
  validateGeneratedVideoOutput,
  validateGeneratedVideoPicture,
} from "./generation-output-validation";
import { providerQueueSnapshotSchema } from "./generation-queue";
import { prepareGenerationRetry } from "./generation-retry";
import {
  GenerationSpeechValidationError,
  isSpeechValidationInfrastructureError,
  validateGeneratedDialogue,
} from "./generation-speech-validation";
import { cancelGenerationGpuRequest } from "./gpu-resource-broker";
import {
  FASTH3_OMNI_REFERENCE_PROFILE,
  H3_FPS,
  H3_I2VA_ALIGNMENT,
  H3_SEGMENT_FRAMES,
  h3SegmentCount,
  h3SegmentPrompts,
} from "./h3-generation-config";
import {
  extractH3AVContext,
  H3_AV_MAX_SHOT_SECONDS,
  h3ContinuationPrompt,
  h3NativeContinuationFrameCount,
  trimH3AVContinuation,
} from "./h3-native-continuation";
import {
  H3ReferenceVideoChangedError,
  loadVerifiedH3ReferenceVideo,
} from "./h3-reference-video";
import {
  checksumProviderValue,
  providerOrchestrationRunId,
} from "./provider-contract";
import {
  ProviderJobWaitTimeoutError,
  providerTimestamp,
  waitForGenerationProviderJob,
} from "./provider-job-wait";
import {
  ProviderRequestError,
  requestGenerationProvider,
} from "./provider-request";
import { extractMediaGenerationLastFrame } from "./video-frame";
import { maybeAssembleCompletedVideoScript } from "./video-script-assembly";
import { isMediaGenerationWorkerEnabled } from "./worker-config";

const execFileAsync = promisify(execFile);
const PROVIDER_CONTRACT = "ydc_generated_media_provider_request.v1";
const GENERATION_QUEUE_SWEEP_INTERVAL_MS = 5_000;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let recoveryStarted = false;
let generationQueueSweepRunning = false;
let providerHealthCache:
  | { expiresAt: number; value: MediaGenerationProviderHealth }
  | undefined;

export interface MediaGenerationProviderHealth {
  status: "healthy" | "unreachable" | "misconfigured";
  latencyMs: number | null;
  checkedAt: string;
  message: string;
  providerVersion: string | null;
  profiles: MediaGenerationProviderProfile[];
}

export interface MediaGenerationProviderProfile {
  id: string;
  kind: "generate" | "edit" | "reference";
  adapter: string | null;
  workflowVersion: string | null;
  modelVersion: string | null;
  maxReferenceImages: number | null;
  maxReferenceAudios: number;
  supportsReferenceVideo: boolean;
  supportsNativeAVContinuation: boolean;
  minimumSteps: number | null;
}

interface ProviderHealthProfile {
  id?: string;
  kind?: string;
  adapter?: string;
  workflow_version?: string;
  model_version?: string;
  max_reference_images?: number;
  max_reference_audios?: number;
  supports_reference_video?: boolean;
  supports_native_av_continuation?: boolean;
  minimum_steps?: number;
}

function normalizeProviderProfiles(
  profileIds: string[] | undefined,
  details: ProviderHealthProfile[] | undefined,
): MediaGenerationProviderProfile[] {
  const detailById = new Map(
    (details ?? [])
      .filter(
        (profile): profile is ProviderHealthProfile & { id: string } =>
          typeof profile.id === "string",
      )
      .map((profile) => [profile.id, profile]),
  );
  return (profileIds ?? [])
    .filter((id) => {
      const kind = detailById.get(id)?.kind;
      if (kind)
        return kind === "generate" || kind === "edit" || kind === "reference";
      return !id.includes("hidream");
    })
    .map((id) => {
      const detail = detailById.get(id);
      const kind =
        detail?.kind === "reference"
          ? "reference"
          : detail?.kind === "edit" ||
              (!detail?.kind && id.toLowerCase().includes("ref2va"))
            ? "edit"
            : "generate";
      return {
        id,
        kind,
        adapter: detail?.adapter ?? null,
        workflowVersion: detail?.workflow_version ?? null,
        modelVersion: detail?.model_version ?? null,
        maxReferenceImages:
          typeof detail?.max_reference_images === "number"
            ? detail.max_reference_images
            : null,
        maxReferenceAudios:
          typeof detail?.max_reference_audios === "number"
            ? detail.max_reference_audios
            : 0,
        supportsReferenceVideo: detail?.supports_reference_video === true,
        supportsNativeAVContinuation:
          detail?.supports_native_av_continuation === true,
        minimumSteps:
          typeof detail?.minimum_steps === "number"
            ? detail.minimum_steps
            : null,
      };
    });
}

interface ProviderSample {
  sample_id?: string;
  content_base64?: string;
  content_type?: string;
}

interface ProviderJob {
  job_id: string;
  status: string;
  created_at?: string;
  started_at?: string;
  error_message?: string;
  error_code?: string;
  failure_stage?: string;
  retryable?: boolean;
  model_version?: string;
  workflow_version?: string;
  samples?: ProviderSample[];
}

class GenerationProviderJobError extends Error {
  readonly code: string;
  readonly failureStage: string;
  readonly retryable: boolean;

  constructor(job: ProviderJob) {
    super(job.error_message ?? `生成任务${job.status}`);
    this.name = "GenerationProviderJobError";
    this.code = job.error_code ?? `provider_job_${job.status}`;
    this.failureStage = job.failure_stage ?? "provider_execution";
    this.retryable = job.retryable ?? job.status === "failed";
  }
}

function structuredGenerationFailure(error: unknown): {
  code: string;
  failureStage: string;
  retryable: boolean;
} {
  if (
    error instanceof GenerationProviderJobError ||
    error instanceof ProviderJobWaitTimeoutError ||
    error instanceof GenerationOutputValidationError ||
    error instanceof GenerationSpeechValidationError ||
    error instanceof H3ReferenceVideoChangedError
  ) {
    return {
      code: error.code,
      failureStage: error.failureStage,
      retryable: error.retryable,
    };
  }
  if (error instanceof ProviderRequestError) {
    return {
      code: error.status
        ? `provider_http_${error.status}`
        : "provider_transport_failed",
      failureStage: "provider_transport",
      retryable: error.retryable,
    };
  }
  return {
    code: "generation_pipeline_failed",
    failureStage: "media_hub_orchestration",
    retryable: true,
  };
}

function providerConfig() {
  const baseUrl = process.env.MEDIA_HUB_GENERATION_PROVIDER_URL?.trim();
  const token = process.env.MEDIA_HUB_GENERATION_PROVIDER_TOKEN?.trim();
  if (!baseUrl || !token) {
    throw new Error(
      "Missing MEDIA_HUB_GENERATION_PROVIDER_URL or MEDIA_HUB_GENERATION_PROVIDER_TOKEN",
    );
  }
  return { baseUrl: baseUrl.replace(/\/$/, ""), token };
}

async function providerRequest<T>(
  path: string,
  init: RequestInit = {},
  options: { timeoutMs?: number; maxAttempts?: number } = {},
): Promise<T> {
  const { baseUrl, token } = providerConfig();
  return requestGenerationProvider<T>({
    baseUrl,
    token,
    path,
    init,
    ...options,
    onRetry: ({ attempt, maxAttempts, delayMs, error }) => {
      log.warn("H3 provider request will retry", {
        code: "MEDIA_GENERATION_PROVIDER_RETRY",
        path,
        attempt,
        max_attempts: maxAttempts,
        delay_ms: delayMs,
        err: error,
      });
    },
  });
}

export async function getMediaGenerationQueueSnapshot(): Promise<ProviderQueueSnapshot | null> {
  try {
    const raw = await providerRequest<unknown>(
      "/v1/generated-media/queue",
      {},
      { timeoutMs: 1_500, maxAttempts: 1 },
    );
    const snapshot = providerQueueSnapshotSchema.safeParse(raw);
    return snapshot.success ? snapshot.data : null;
  } catch {
    // Queue details are optional for a rolling upgrade or a Provider outage.
    return null;
  }
}

export function prepareMediaGenerationRetry(
  job: typeof mediaGenerationJob.$inferSelect,
) {
  return prepareGenerationRetry(job, (id) =>
    providerRequest<ProviderJob>(
      `/v1/generated-media/jobs/${encodeURIComponent(id)}`,
    ),
  );
}

export async function getMediaGenerationProviderHealth(
  force = false,
): Promise<MediaGenerationProviderHealth> {
  const now = Date.now();
  if (!force && providerHealthCache && providerHealthCache.expiresAt > now) {
    return providerHealthCache.value;
  }

  const checkedAt = new Date().toISOString();
  const startedAt = performance.now();
  let value: MediaGenerationProviderHealth;
  try {
    providerConfig();
    const health = await providerRequest<{
      status?: string;
      contract?: string;
      profiles?: string[];
      profile_details?: ProviderHealthProfile[];
      provider_version?: string;
    }>(
      "/healthz",
      {},
      {
        timeoutMs: 5_000,
        maxAttempts: 2,
      },
    );
    if (health.status !== "healthy") {
      throw new Error(`H3 Provider 状态异常：${health.status ?? "unknown"}`);
    }
    if (health.contract !== PROVIDER_CONTRACT) {
      throw new Error(
        `H3 Provider 协议不匹配：${health.contract ?? "unknown"}`,
      );
    }
    const profiles = normalizeProviderProfiles(
      health.profiles,
      health.profile_details,
    );
    if (!profiles.length) throw new Error("H3 Provider 未注册可用工作流");
    value = {
      status: "healthy",
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      checkedAt,
      message: "H3 Provider 链路正常",
      providerVersion: health.provider_version ?? null,
      profiles,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    value = {
      status: message.startsWith("Missing ") ? "misconfigured" : "unreachable",
      latencyMs: null,
      checkedAt,
      message,
      providerVersion: null,
      profiles: [],
    };
  }

  providerHealthCache = { expiresAt: now + 5_000, value };
  return value;
}

function checksumBytes(value: Buffer): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function h3FrameCount(durationSeconds: number): number {
  const requestedFrames = Math.ceil(durationSeconds * H3_FPS);
  const aligned = Math.ceil((Math.max(5, requestedFrames) - 5) / 17) * 17 + 5;
  return Math.min(H3_SEGMENT_FRAMES, Math.max(56, aligned));
}

function fallbackJobSeed(job: typeof mediaGenerationJob.$inferSelect): number {
  return Number.parseInt(
    createHash("sha256").update(job.id).digest("hex").slice(0, 7),
    16,
  );
}

async function createProviderJob(
  job: typeof mediaGenerationJob.$inferSelect,
  segmentPrompt: string,
  segmentIndex: number,
  continuationFrame?: Buffer,
  continuationVideo?: Buffer,
) {
  let sourceArtifacts: Record<string, string>[] = [];
  let firstFrame:
    | { content: Buffer; name: string; contentType: string }
    | undefined;
  if (continuationFrame) {
    firstFrame = {
      content: continuationFrame,
      name: `segment-${segmentIndex}-continuity.png`,
      contentType: "image/png",
    };
  } else if (job.sourceImageStorageKey) {
    firstFrame = {
      content: await getMediaHubObject(job.sourceImageStorageKey),
      name: job.sourceImageName ?? "source.png",
      contentType: job.sourceImageContentType ?? "image/png",
    };
  }
  if (firstFrame) {
    sourceArtifacts = [
      {
        name: firstFrame.name,
        content_type: firstFrame.contentType,
        checksum: checksumBytes(firstFrame.content),
        contract: "generated_media_source.v1",
        role: "first_frame",
        content_base64: firstFrame.content.toString("base64"),
      },
    ];
  }
  const referenceArtifacts = await Promise.all(
    job.referenceImages.map(async (reference) => {
      const content = await getMediaHubObject(reference.storageKey);
      return {
        name: reference.name,
        content_type: reference.contentType,
        checksum: checksumBytes(content),
        contract: "generated_media_source.v1",
        role: reference.role,
        content_base64: content.toString("base64"),
      };
    }),
  );
  sourceArtifacts = [...sourceArtifacts, ...referenceArtifacts];
  if (job.referenceVideo) {
    if (
      continuationFrame ||
      continuationVideo ||
      firstFrame ||
      job.durationSeconds > 15
    ) {
      throw new Error("整段参考生成不能与首帧、原生延续或长视频分段混用");
    }
    const content = await loadVerifiedH3ReferenceVideo(job.referenceVideo);
    sourceArtifacts.unshift({
      name: job.referenceVideo.name,
      content_type: "video/mp4",
      checksum: job.referenceVideo.checksum,
      contract: "generated_media_source.v1",
      role: "reference_video",
      content_base64: content.toString("base64"),
    });
  }
  if (continuationVideo) {
    sourceArtifacts.push({
      name: "previous-shot-av-context.mp4",
      content_type: "video/mp4",
      checksum: checksumBytes(continuationVideo),
      contract: "generated_media_source.v1",
      role: "continuation_video",
      content_base64: continuationVideo.toString("base64"),
    });
  }

  const segmentDurationSeconds =
    job.durationSeconds / h3SegmentCount(job.durationSeconds);
  const effectivePrompt = continuationVideo
    ? h3ContinuationPrompt(segmentPrompt)
    : firstFrame && !segmentPrompt.includes(H3_I2VA_ALIGNMENT)
      ? `${H3_I2VA_ALIGNMENT}\n\n${segmentPrompt}`
      : segmentPrompt;
  const generationSpec = {
    profile: job.profile,
    parameters: {
      behavior_prompts: { main: effectivePrompt },
      negative_prompt:
        "low quality, blurry, distorted anatomy, temporal flicker, duplicate objects, watermark",
      width: job.width,
      height: job.height,
      length: continuationVideo
        ? h3NativeContinuationFrameCount(segmentDurationSeconds)
        : h3FrameCount(segmentDurationSeconds),
      fps: H3_FPS,
      steps: job.steps,
      cfg: 1,
      seed: (job.seed ?? fallbackJobSeed(job)) + segmentIndex,
      ...(job.referenceVideo
        ? { reference_mode: "generation", preserve_source_audio: false }
        : {}),
    },
  };
  const payload = {
    schema_version: PROVIDER_CONTRACT,
    orchestration_run_id: `${providerOrchestrationRunId(
      job.id,
      job.startedAt ?? job.createdAt,
    )}:segment:${segmentIndex + 1}`,
    project_id: "pumpkii-media-hub",
    attempt: 1,
    deficits: { main: 1 },
    max_outputs: 1,
    generation_spec: generationSpec,
    generation_spec_checksum: checksumProviderValue(generationSpec),
    source_artifacts: sourceArtifacts,
  };

  return providerRequest<ProviderJob>(
    "/v1/generated-media/jobs",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    { timeoutMs: 20_000, maxAttempts: 3 },
  );
}

async function createEditProviderJob(
  job: typeof mediaGenerationJob.$inferSelect,
  segment: (typeof job.editSegments)[number],
  sourceVideo: Buffer,
) {
  const referenceArtifacts = await Promise.all(
    segment.referenceImages.map(async (reference) => {
      const content = await getMediaHubObject(reference.storageKey);
      return {
        name: reference.name,
        content_type: reference.contentType,
        checksum: checksumBytes(content),
        contract: "generated_media_source.v1",
        role: reference.role,
        content_base64: content.toString("base64"),
      };
    }),
  );
  const generationSpec = {
    profile: job.profile,
    parameters: {
      behavior_prompts: { main: segment.prompt },
      negative_prompt: "",
      width: job.width,
      height: job.height,
      length: h3FrameCount(segment.endSeconds - segment.startSeconds),
      fps: H3_FPS,
      steps: 20,
      cfg: 1,
      preserve_source_audio: segment.preserveSourceAudio,
    },
  };
  const sourceArtifacts = [
    {
      name: `source-${segment.id}.mp4`,
      content_type: "video/mp4",
      checksum: checksumBytes(sourceVideo),
      contract: "generated_media_source.v1",
      role: "source_video",
      content_base64: sourceVideo.toString("base64"),
    },
    ...referenceArtifacts,
  ];
  const payload = {
    schema_version: PROVIDER_CONTRACT,
    orchestration_run_id: `${providerOrchestrationRunId(
      job.id,
      job.startedAt ?? job.createdAt,
    )}:${segment.id}`,
    project_id: "pumpkii-media-hub",
    attempt: 1,
    deficits: { main: 1 },
    max_outputs: 1,
    generation_spec: generationSpec,
    generation_spec_checksum: checksumProviderValue(generationSpec),
    source_artifacts: sourceArtifacts,
  };
  return providerRequest<ProviderJob>("/v1/generated-media/jobs", {
    method: "POST",
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });
}

async function waitForProviderJob(
  providerJobId: string,
  mediaJobId: string,
): Promise<ProviderJob> {
  const completed = await waitForGenerationProviderJob({
    isRetryableError: (error) =>
      error instanceof ProviderRequestError && error.retryable,
    fetchJob: () =>
      providerRequest<ProviderJob>(
        `/v1/generated-media/jobs/${encodeURIComponent(providerJobId)}`,
      ),
    onPoll: async (current) => {
      const localStatus = await db.query.mediaGenerationJob.findFirst({
        where: eq(mediaGenerationJob.id, mediaJobId),
        columns: {
          status: true,
          generationStartedAt: true,
          providerJobIds: true,
        },
      });
      if (
        !localStatus ||
        !["running", "waiting_for_gpu"].includes(localStatus.status)
      ) {
        throw new Error(
          `生成任务已停止（${localStatus?.status ?? "missing"}）`,
        );
      }
      // The Provider owns the only GPU Broker lease. Mirror its queue phase so
      // Media Hub does not claim the GPU itself or label queue time as inference.
      const nextStatus =
        current.status === "queued" ? "waiting_for_gpu" : "running";
      const actualStartedAt = providerTimestamp(current.started_at);
      const shouldStoreStart =
        actualStartedAt !== null &&
        localStatus.providerJobIds[0] === providerJobId &&
        localStatus.generationStartedAt?.getTime() !== actualStartedAt;
      if (localStatus.status !== nextStatus || shouldStoreStart) {
        const [updated] = await db
          .update(mediaGenerationJob)
          .set({
            status: nextStatus,
            ...(shouldStoreStart
              ? { generationStartedAt: new Date(actualStartedAt) }
              : {}),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(mediaGenerationJob.id, mediaJobId),
              inArray(mediaGenerationJob.status, [
                "running",
                "waiting_for_gpu",
              ]),
            ),
          )
          .returning({ id: mediaGenerationJob.id });
        if (!updated) throw new Error("生成任务已停止");
      }
    },
  });
  if (completed.status !== "succeeded") {
    throw new GenerationProviderJobError(completed);
  }
  return completed;
}

async function joinVideoSamples(samples: ProviderSample[]): Promise<Buffer> {
  const contents = samples
    .map((sample) => sample.content_base64)
    .filter((value): value is string => Boolean(value))
    .map((value) => Buffer.from(value, "base64"));
  if (!contents.length) throw new Error("生成服务没有返回视频文件");
  if (contents.length === 1) {
    const first = contents.at(0);
    if (!first) throw new Error("生成服务没有返回视频文件");
    return first;
  }

  const dir = await mkdtemp(join(tmpdir(), "media-hub-h3-"));
  try {
    const listPath = join(dir, "concat.txt");
    const outputPath = join(dir, "joined.mp4");
    const lines: string[] = [];
    for (const [index, content] of contents.entries()) {
      const filePath = join(dir, `segment-${index}.mp4`);
      await writeFile(filePath, content);
      lines.push(`file '${filePath}'`);
    }
    await writeFile(listPath, `${lines.join("\n")}\n`);
    const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
    await execFileAsync(ffmpeg, [
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      outputPath,
      "-y",
      "-loglevel",
      "error",
    ]);
    return await readFile(outputPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

interface GenerationPipelineResult {
  video: Buffer;
  providerJobIds: string[];
  modelVersion: string | null;
  workflowVersion: string | null;
}

async function runVideoGenerationPipeline(
  job: typeof mediaGenerationJob.$inferSelect,
): Promise<GenerationPipelineResult> {
  const totalSegments = h3SegmentCount(job.durationSeconds);
  const segmentDuration = job.durationSeconds / totalSegments;
  const prompts = h3SegmentPrompts(job.prompt, totalSegments);
  const providerJobIds: string[] = [];
  const samples: ProviderSample[] = [];
  let continuationFrame: Buffer | undefined;
  let modelVersion: string | null = null;
  let workflowVersion: string | null = null;
  let continuationVideo: Buffer | undefined;
  if (job.sourceGenerationJobId) {
    if (job.durationSeconds > H3_AV_MAX_SHOT_SECONDS) {
      throw new Error(`原生音视频延续镜头超过 ${H3_AV_MAX_SHOT_SECONDS} 秒`);
    }
    const source = await db.query.mediaGenerationJob.findFirst({
      where: and(
        eq(mediaGenerationJob.id, job.sourceGenerationJobId),
        eq(mediaGenerationJob.createdBy, job.createdBy),
      ),
    });
    if (source?.status !== "succeeded" || !source.outputStorageKey) {
      throw new Error("上一镜头尚未通过验收，不能开始原生音视频延续");
    }
    continuationVideo = await extractH3AVContext(
      await getMediaHubObject(source.outputStorageKey),
      source.durationSeconds,
    );
  }

  for (const [segmentIndex, segmentPrompt] of prompts.entries()) {
    const current = await db.query.mediaGenerationJob.findFirst({
      where: eq(mediaGenerationJob.id, job.id),
      columns: { status: true },
    });
    if (!current || !["running", "waiting_for_gpu"].includes(current.status)) {
      throw new Error(`生成任务已停止（${current?.status ?? "missing"}）`);
    }
    const existingProviderJobId =
      job.providerJobIds[segmentIndex] ??
      (segmentIndex === 0 && !job.providerJobIds.length
        ? job.providerJobId
        : null);
    const submitted = existingProviderJobId
      ? { job_id: existingProviderJobId }
      : await createProviderJob(
          job,
          segmentPrompt,
          segmentIndex,
          continuationFrame,
          continuationVideo,
        );
    providerJobIds.push(submitted.job_id);
    const [runningUpdate] = await db
      .update(mediaGenerationJob)
      .set({
        providerJobId: submitted.job_id,
        providerJobIds: [
          ...providerJobIds,
          ...job.providerJobIds.slice(segmentIndex + 1),
        ],
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(mediaGenerationJob.id, job.id),
          eq(mediaGenerationJob.status, "running"),
        ),
      )
      .returning({ id: mediaGenerationJob.id });
    if (!runningUpdate) {
      try {
        await providerRequest(
          `/v1/generated-media/jobs/${encodeURIComponent(submitted.job_id)}:cancel`,
          { method: "POST", body: "{}" },
        );
      } catch {
        // The local canceled state remains authoritative.
      }
      throw new Error("生成任务已停止");
    }

    const completed = await waitForProviderJob(submitted.job_id, job.id);
    modelVersion = completed.model_version ?? modelVersion;
    workflowVersion = completed.workflow_version ?? workflowVersion;
    const generatedVideo = await joinVideoSamples(completed.samples ?? []);
    const segmentVideo = continuationVideo
      ? await trimH3AVContinuation(generatedVideo, segmentDuration)
      : generatedVideo;
    // Check each constituent shot before it can be used for continuity.
    if (totalSegments > 1) {
      await validateGeneratedVideoOutput(segmentVideo, {
        durationSeconds: segmentDuration,
        width: job.width,
        height: job.height,
        fps: job.fps,
      });
    }
    samples.push({
      content_base64: segmentVideo.toString("base64"),
      content_type: "video/mp4",
    });
    if (segmentIndex + 1 < totalSegments) {
      continuationFrame = await extractMediaGenerationLastFrame(segmentVideo);
    }
  }

  return {
    video: await joinVideoSamples(samples),
    providerJobIds,
    modelVersion,
    workflowVersion,
  };
}

async function extractEditSourceClip(
  sourcePath: string,
  outputPath: string,
  startSeconds: number,
  durationSeconds: number,
  width: number,
  height: number,
): Promise<void> {
  const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
  await execFileAsync(ffmpeg, [
    "-ss",
    startSeconds.toFixed(3),
    "-t",
    durationSeconds.toFixed(3),
    "-i",
    sourcePath,
    "-vf",
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${H3_FPS},format=yuv420p`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-movflags",
    "+faststart",
    outputPath,
    "-y",
    "-loglevel",
    "error",
  ]);
}

async function mergeEditedSegments(
  sourcePath: string,
  editedPaths: string[],
  outputPath: string,
  segments: (typeof mediaGenerationJob.$inferSelect)["editSegments"],
  durationSeconds: number,
  width: number,
  height: number,
): Promise<void> {
  const inputs = ["-i", sourcePath];
  for (const editedPath of editedPaths) inputs.push("-i", editedPath);

  const filters: string[] = [];
  const videoLabels: string[] = [];
  let cursor = 0;
  let outputIndex = 0;
  const addSourceRange = (start: number, end: number) => {
    if (end - start < 0.001) return;
    const label = `v${outputIndex++}`;
    filters.push(
      `[0:v]trim=start=${start.toFixed(3)}:end=${end.toFixed(3)},setpts=PTS-STARTPTS,fps=${H3_FPS},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p[${label}]`,
    );
    videoLabels.push(`[${label}]`);
  };
  for (const [index, segment] of segments.entries()) {
    addSourceRange(cursor, segment.startSeconds);
    const label = `v${outputIndex++}`;
    const clipDuration = segment.endSeconds - segment.startSeconds;
    filters.push(
      `[${index + 1}:v]trim=duration=${clipDuration.toFixed(3)},setpts=PTS-STARTPTS,fps=${H3_FPS},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p[${label}]`,
    );
    videoLabels.push(`[${label}]`);
    cursor = segment.endSeconds;
  }
  addSourceRange(cursor, durationSeconds);
  if (videoLabels.length === 1) {
    filters.push(`${videoLabels[0]}null[vout]`);
  } else {
    filters.push(
      `${videoLabels.join("")}concat=n=${videoLabels.length}:v=1:a=0[vout]`,
    );
  }

  const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
  await execFileAsync(ffmpeg, [
    ...inputs,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[vout]",
    "-map",
    "0:a?",
    "-t",
    durationSeconds.toFixed(3),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    outputPath,
    "-y",
    "-loglevel",
    "error",
  ]);
}

async function runVideoEditPipeline(
  job: typeof mediaGenerationJob.$inferSelect,
): Promise<GenerationPipelineResult> {
  const sourceJob = job.sourceGenerationJobId
    ? await db.query.mediaGenerationJob.findFirst({
        where: eq(mediaGenerationJob.id, job.sourceGenerationJobId),
      })
    : null;
  if (!sourceJob?.outputStorageKey || sourceJob.status !== "succeeded") {
    throw new Error("源视频不存在或已经不可用");
  }
  if (!job.editSegments.length) throw new Error("编辑任务没有时间片段");

  const dir = await mkdtemp(join(tmpdir(), "media-hub-ref2va-"));
  const providerJobIds: string[] = [];
  let modelVersion: string | null = null;
  let workflowVersion: string | null = null;
  try {
    const sourcePath = join(dir, "source.mp4");
    const outputPath = join(dir, "edited.mp4");
    await writeFile(
      sourcePath,
      await getMediaHubObject(sourceJob.outputStorageKey),
    );
    const editedPaths: string[] = [];
    for (const [index, segment] of job.editSegments.entries()) {
      const current = await db.query.mediaGenerationJob.findFirst({
        where: eq(mediaGenerationJob.id, job.id),
        columns: { status: true },
      });
      if (
        !current ||
        !["running", "waiting_for_gpu"].includes(current.status)
      ) {
        throw new Error(`编辑任务已停止（${current?.status ?? "missing"}）`);
      }
      const clipPath = join(dir, `source-segment-${index}.mp4`);
      const editedPath = join(dir, `edited-segment-${index}.mp4`);
      await extractEditSourceClip(
        sourcePath,
        clipPath,
        segment.startSeconds,
        segment.endSeconds - segment.startSeconds,
        job.width,
        job.height,
      );
      const existingProviderJobId =
        job.providerJobIds[index] ??
        (index === 0 && !job.providerJobIds.length ? job.providerJobId : null);
      const submitted = existingProviderJobId
        ? { job_id: existingProviderJobId }
        : await createEditProviderJob(job, segment, await readFile(clipPath));
      providerJobIds.push(submitted.job_id);
      await db
        .update(mediaGenerationJob)
        .set({
          providerJobId: submitted.job_id,
          providerJobIds: [
            ...providerJobIds,
            ...job.providerJobIds.slice(index + 1),
          ],
          updatedAt: new Date(),
        })
        .where(eq(mediaGenerationJob.id, job.id));
      const completed = await waitForProviderJob(submitted.job_id, job.id);
      modelVersion = completed.model_version ?? modelVersion;
      workflowVersion = completed.workflow_version ?? workflowVersion;
      await writeFile(
        editedPath,
        await joinVideoSamples(completed.samples ?? []),
      );
      await validateGeneratedVideoPicture(
        editedPath,
        segment.endSeconds - segment.startSeconds,
      );
      editedPaths.push(editedPath);
    }
    await mergeEditedSegments(
      sourcePath,
      editedPaths,
      outputPath,
      job.editSegments,
      job.durationSeconds,
      job.width,
      job.height,
    );
    return {
      video: await readFile(outputPath),
      providerJobIds,
      modelVersion,
      workflowVersion,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function createDraftFromGeneration(
  job: typeof mediaGenerationJob.$inferSelect,
  outputStorageKey: string,
): Promise<string> {
  const now = new Date();
  const taskId = crypto.randomUUID();
  const requestedTitle = job.title?.trim();
  const title =
    requestedTitle && requestedTitle.length > 0
      ? requestedTitle
      : `${job.language === "en" ? "AI Video" : "AI 视频"}: ${job.prompt.slice(0, eightyChars(job.prompt))}`;
  await db.insert(mediaTask).values({
    id: taskId,
    title,
    description: job.prompt,
    language: job.language,
    videoStorageKey: outputStorageKey,
    aiPrompts: {
      source:
        job.profile === FASTH3_OMNI_REFERENCE_PROFILE
          ? "fasth3-omni"
          : job.kind === "edit" || job.referenceVideo
            ? "minimax-h3-ref2va"
            : "minimax-h3",
      generationJobId: job.id,
      sourceGenerationJobId: job.sourceGenerationJobId,
      editSegments: job.editSegments,
      referenceVideo: job.referenceVideo,
      prompt: job.prompt,
      durationSeconds: job.durationSeconds,
      language: job.language,
      qualityPreset: job.qualityPreset,
      steps: job.steps,
      seed: job.seed ?? fallbackJobSeed(job),
      profile: job.profile,
      resolution: `${job.width}x${job.height}`,
    },
    status: "draft",
    createdBy: job.createdBy,
    createdAt: now,
    updatedAt: now,
  });
  return taskId;
}

function eightyChars(value: string): number {
  return Math.min(value.length, 80);
}

async function runGenerationJob(jobId: string, resume = false): Promise<void> {
  const pending = await db.query.mediaGenerationJob.findFirst({
    where: eq(mediaGenerationJob.id, jobId),
  });
  if (
    pending?.kind === "generate" &&
    ["scheduled", "queued"].includes(pending.status) &&
    pending.sourceGenerationJobId
  ) {
    const dependency = await db.query.mediaGenerationJob.findFirst({
      where: and(
        eq(mediaGenerationJob.id, pending.sourceGenerationJobId),
        eq(mediaGenerationJob.createdBy, pending.createdBy),
      ),
    });
    if (
      dependency &&
      [
        "scheduled",
        "queued",
        "waiting_for_gpu",
        "running",
        "validating_audio",
      ].includes(dependency.status)
    ) {
      scheduleMediaGenerationJob(jobId, new Date(Date.now() + 5_000));
      return;
    }
  }
  const claimedAt = new Date();
  const [job] = await db
    .update(mediaGenerationJob)
    .set({
      status: "running",
      ...(resume
        ? {}
        : {
            startedAt: pending?.startedAt ?? claimedAt,
            ...(pending?.startedAt ? {} : { generationStartedAt: null }),
          }),
      gpuBrokerRequestId: null,
      gpuBrokerLeaseId: null,
      updatedAt: claimedAt,
    })
    .where(
      and(
        eq(mediaGenerationJob.id, jobId),
        inArray(
          mediaGenerationJob.status,
          resume ? ["waiting_for_gpu", "running"] : ["scheduled", "queued"],
        ),
      ),
    )
    .returning();
  if (!job) return;
  const startedAt = job.startedAt ?? claimedAt;
  if (job.seed === null) {
    job.seed = fallbackJobSeed(job);
    await db
      .update(mediaGenerationJob)
      .set({ seed: job.seed, updatedAt: new Date() })
      .where(eq(mediaGenerationJob.id, job.id));
  }

  try {
    job.startedAt = startedAt;
    // An admission outage can leave a previously submitted segment intact.
    // Reattach to the existing Provider jobs before considering new work.
    if (!job.providerJobId && !job.providerJobIds.length) {
      const providerHealth = await getMediaGenerationProviderHealth(true);
      if (providerHealth.status !== "healthy") {
        throw new Error(`H3 生成链路安全检查失败：${providerHealth.message}`);
      }
      const expectedProfileKind = job.kind === "edit" ? "edit" : "generate";
      const activeProfile = providerHealth.profiles.find(
        (profile) => profile.id === job.profile,
      );
      if (!activeProfile) {
        throw new Error(`H3 Provider 未启用任务工作流 ${job.profile}`);
      }
      if (
        job.referenceVideo
          ? !activeProfile.supportsReferenceVideo
          : activeProfile.kind !== expectedProfileKind
      ) {
        throw new Error(
          `H3 工作流 ${job.profile} 不支持${job.kind === "edit" ? "视频编辑" : "视频生成"}`,
        );
      }
      if (
        job.kind === "generate" &&
        job.sourceGenerationJobId &&
        !activeProfile.supportsNativeAVContinuation
      ) {
        throw new Error(
          "当前工作流未启用 H3 原生音视频延续；不能用静态首帧代替声音条件",
        );
      }
    }
    const result =
      job.kind === "edit"
        ? await runVideoEditPipeline(job)
        : await runVideoGenerationPipeline(job);
    const { video, providerJobIds, modelVersion, workflowVersion } = result;
    await validateGeneratedVideoOutput(video, {
      durationSeconds: job.durationSeconds,
      width: job.width,
      height: job.height,
      fps: job.fps,
    });
    const currentBeforeFinalize = await db.query.mediaGenerationJob.findFirst({
      where: eq(mediaGenerationJob.id, jobId),
      columns: { status: true },
    });
    if (currentBeforeFinalize?.status !== "running") return;
    const outputStorageKey = `media-hub/${job.kind === "edit" ? "edited" : "generated"}/${job.createdBy}/${job.id}.mp4`;
    await putMediaHubObject(outputStorageKey, video, "video/mp4");
    const [storedOutput] = await db
      .update(mediaGenerationJob)
      .set({
        outputStorageKey,
        providerJobIds,
        modelVersion,
        workflowVersion,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(mediaGenerationJob.id, jobId),
          eq(mediaGenerationJob.status, "running"),
        ),
      )
      .returning({ id: mediaGenerationJob.id });
    if (!storedOutput) return;

    let speechValidation: Awaited<
      ReturnType<typeof validateGeneratedDialogue>
    > = null;
    let audioValidationStatus: "verified" | "unverified" | null = null;
    let audioValidationError: string | null = null;
    try {
      speechValidation = await validateGeneratedDialogue(
        video,
        job.prompt,
        job.language,
      );
      if (speechValidation) audioValidationStatus = "verified";
    } catch (error) {
      if (isSpeechValidationInfrastructureError(error)) {
        audioValidationStatus = "unverified";
        audioValidationError = error.message.slice(0, 1000);
        log.warn(
          "H3 dialogue validation unavailable; preserving original video",
          {
            code: "MEDIA_GENERATION_AUDIO_UNVERIFIED",
            job_id: job.id,
            asr_error_code: error.code,
            err: error,
          },
        );
      } else if (error instanceof GenerationSpeechValidationError) {
        await db
          .update(mediaGenerationJob)
          .set({
            audioValidationStatus: "mismatch",
            audioValidationError: error.message.slice(0, 1000),
            updatedAt: new Date(),
          })
          .where(eq(mediaGenerationJob.id, jobId));
        throw error;
      } else {
        throw error;
      }
    }
    // Script shots are intermediate assets. A single publishable draft is
    // created only after every latest shot succeeds and is assembled.
    const mediaTaskId = job.scriptId
      ? null
      : await createDraftFromGeneration(job, outputStorageKey);
    const finishedAt = new Date();

    const [completedUpdate] = await db
      .update(mediaGenerationJob)
      .set({
        status: "succeeded",
        outputStorageKey,
        mediaTaskId,
        providerJobIds,
        modelVersion,
        workflowVersion,
        asrTranscript: speechValidation?.transcript ?? null,
        asrMatchPercent: speechValidation?.matchPercent ?? null,
        audioValidationStatus,
        audioValidationError,
        notificationStatus: job.scriptId ? null : "pending",
        notificationAttempts: 0,
        notificationError: null,
        notificationNextAttemptAt: null,
        notificationDeliveredAt: null,
        finishedAt,
        updatedAt: finishedAt,
      })
      .where(
        and(
          eq(mediaGenerationJob.id, jobId),
          eq(mediaGenerationJob.status, "running"),
        ),
      )
      .returning({ id: mediaGenerationJob.id });
    if (!completedUpdate) return;
    if (job.scriptId) {
      await maybeAssembleCompletedVideoScript(job.scriptId, job.createdBy);
    } else {
      await deliverGenerationResultNotification(job.id).catch(
        (notificationError: unknown) => {
          log.error("Media generation success notification failed", {
            code: "MEDIA_GENERATION_RESULT_CARD_FAILED",
            job_id: job.id,
            status: "succeeded",
            err:
              notificationError instanceof Error
                ? notificationError
                : new Error(String(notificationError)),
          });
        },
      );
    }
  } catch (error) {
    const current = await db.query.mediaGenerationJob.findFirst({
      where: eq(mediaGenerationJob.id, jobId),
      columns: { status: true },
    });
    if (current?.status === "canceled") return;
    const errorMessage = (
      error instanceof Error ? error.message : String(error)
    ).slice(0, 1000);
    const structuredFailure = structuredGenerationFailure(error);
    const finishedAt = new Date();
    await db
      .update(mediaGenerationJob)
      .set({
        status: "failed",
        errorMessage,
        errorCode: structuredFailure.code,
        failureStage: structuredFailure.failureStage,
        errorRetryable: structuredFailure.retryable,
        notificationStatus: "pending",
        notificationAttempts: 0,
        notificationError: null,
        notificationNextAttemptAt: null,
        notificationDeliveredAt: null,
        finishedAt,
        updatedAt: finishedAt,
      })
      .where(eq(mediaGenerationJob.id, jobId));
    await deliverGenerationResultNotification(job.id).catch(
      (notificationError: unknown) => {
        log.error("Media generation failure notification failed", {
          code: "MEDIA_GENERATION_RESULT_CARD_FAILED",
          job_id: job.id,
          status: "failed",
          err:
            notificationError instanceof Error
              ? notificationError
              : new Error(String(notificationError)),
        });
      },
    );
  }
}

export function scheduleMediaGenerationJob(
  jobId: string,
  scheduledAt?: Date | null,
): void {
  if (!isMediaGenerationWorkerEnabled()) return;
  if (timers.has(jobId)) return;
  const delay = Math.max(
    0,
    (scheduledAt?.getTime() ?? Date.now()) - Date.now(),
  );
  const timer = setTimeout(
    () => {
      // Only remove this callback's timer. A failed job may be retried while
      // its previous Feishu notification is still finishing.
      if (timers.get(jobId) === timer) timers.delete(jobId);
      void runGenerationJob(jobId);
    },
    Math.min(delay, 2_147_483_647),
  );
  timers.set(jobId, timer);
}

async function scheduleQueuedMediaGenerationJobs(): Promise<void> {
  const jobs = await db.query.mediaGenerationJob.findMany({
    where: inArray(mediaGenerationJob.status, ["scheduled", "queued"]),
    orderBy: asc(mediaGenerationJob.createdAt),
  });
  for (const job of jobs) {
    scheduleMediaGenerationJob(
      job.id,
      job.status === "scheduled" ? job.scheduledAt : null,
    );
  }
}

/** 编辑排队任务后，清除旧计时器并按新时间重新调度。 */
export function rescheduleMediaGenerationJob(
  jobId: string,
  scheduledAt?: Date | null,
): void {
  const existingTimer = timers.get(jobId);
  if (existingTimer) clearTimeout(existingTimer);
  timers.delete(jobId);
  scheduleMediaGenerationJob(jobId, scheduledAt);
}

/** 进程重启后恢复尚未执行的定时任务。 */
export function startMediaGenerationScheduler(): void {
  if (!isMediaGenerationWorkerEnabled()) return;
  if (recoveryStarted) return;
  recoveryStarted = true;
  void db.query.mediaGenerationJob
    .findMany({
      where: inArray(mediaGenerationJob.status, [
        "scheduled",
        "queued",
        "waiting_for_gpu",
        "running",
      ]),
      // FIFO recovery prevents newer jobs from jumping ahead after a restart.
      orderBy: asc(mediaGenerationJob.createdAt),
    })
    .then(async (jobs) => {
      for (const job of jobs) {
        if (["waiting_for_gpu", "running"].includes(job.status)) {
          // Reattach to the persisted Provider jobs. A UI/worker deployment must
          // not cancel GPU work or discard samples from completed segments.
          if (job.gpuBrokerRequestId) {
            try {
              await cancelGenerationGpuRequest(job.gpuBrokerRequestId);
            } catch {
              // Legacy outer leases expire when the old worker stops heartbeating.
            }
          }
          void runGenerationJob(job.id, true);
          continue;
        }
        scheduleMediaGenerationJob(
          job.id,
          job.status === "scheduled" ? job.scheduledAt : null,
        );
      }
    })
    .catch((error: unknown) => {
      log.error("Media generation scheduler recovery failed", {
        code: "MEDIA_GENERATION_SCHEDULER_RECOVERY_FAILED",
        err: error instanceof Error ? error : new Error(String(error)),
      });
    });

  const sweep = () => {
    if (generationQueueSweepRunning) return;
    generationQueueSweepRunning = true;
    void scheduleQueuedMediaGenerationJobs()
      .catch((error: unknown) => {
        log.error("Media generation queue sweep failed", {
          code: "MEDIA_GENERATION_QUEUE_SWEEP_FAILED",
          err: error instanceof Error ? error : new Error(String(error)),
        });
      })
      .finally(() => {
        generationQueueSweepRunning = false;
      });
  };
  const interval = setInterval(sweep, GENERATION_QUEUE_SWEEP_INTERVAL_MS);
  interval.unref();
}

export async function cancelMediaGenerationJob(jobId: string): Promise<void> {
  const job = await db.query.mediaGenerationJob.findFirst({
    where: eq(mediaGenerationJob.id, jobId),
  });
  if (!job || ["succeeded", "failed", "canceled"].includes(job.status)) return;
  if (job.providerJobId) {
    try {
      await providerRequest(
        `/v1/generated-media/jobs/${encodeURIComponent(job.providerJobId)}:cancel`,
        { method: "POST", body: "{}" },
      );
    } catch {
      // 本地状态仍然要可取消；provider 可能已经完成或暂时不可达。
    }
  }
  const timer = timers.get(jobId);
  if (timer) clearTimeout(timer);
  timers.delete(jobId);
  const [canceledJob] = await db
    .update(mediaGenerationJob)
    .set({ status: "canceled", finishedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(mediaGenerationJob.id, jobId),
        eq(mediaGenerationJob.status, job.status),
      ),
    )
    .returning({ gpuBrokerRequestId: mediaGenerationJob.gpuBrokerRequestId });
  if (canceledJob?.gpuBrokerRequestId) {
    try {
      await cancelGenerationGpuRequest(canceledJob.gpuBrokerRequestId);
    } catch {
      // Only pre-fix jobs own an outer Broker request. Its lease expires after
      // the old worker stops heartbeating even if explicit cancellation fails.
    }
  }
}
