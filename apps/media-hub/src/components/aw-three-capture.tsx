import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import type { MediaAwThreeScene } from "@acme/validators";
import {
  AW_THREE_SCENE_MAX_BYTES,
  mediaAwThreeSceneSchema,
} from "@acme/validators";

import { awThreeRailPresets } from "~/lib/aw-three-rail-presets";
import { useTRPC } from "~/lib/trpc";

const fieldClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none";

const statusLabel = {
  queued: "等待导出",
  running: "导出中",
  succeeded: "已完成",
  failed: "失败",
  canceled: "已取消",
};

function newExportRequestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function AwThreeCapture() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const studio = useQuery(trpc.mediaHub.image.awThreeStudio.queryOptions());
  const [selection, setSelection] = useState<{
    key: number;
    scene: MediaAwThreeScene;
    presetId?: string;
    cameraId?: string;
    timeSeconds?: number;
  } | null>(null);
  const scene = selection?.scene;
  const [error, setError] = useState("");
  const [selectedVideoId, setSelectedVideoId] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [pendingVideoRequest, setPendingVideoRequest] = useState<{
    body: string;
    id: string;
  } | null>(null);
  const [pendingRetry, setPendingRetry] = useState<{
    sourceId: string;
    requestId: string;
  } | null>(null);
  const fileSelection = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const capture = useMutation(
    trpc.mediaHub.image.captureAwThree.mutationOptions({
      onSuccess() {
        void queryClient.invalidateQueries(
          trpc.mediaHub.image.list.pathFilter(),
        );
      },
    }),
  );
  const videoAvailable = useQuery(
    trpc.mediaHub.previs.awThreeVideoAvailable.queryOptions(undefined, {
      enabled: Boolean(studio.data),
    }),
  );
  const history = useQuery(
    trpc.mediaHub.previs.awThreeVideos.queryOptions(
      { page: historyPage },
      {
        enabled: Boolean(studio.data),
        refetchInterval: ({ state }) =>
          state.data?.items.some(
            (job) => job.status === "queued" || job.status === "running",
          )
            ? 5000
            : false,
      },
    ),
  );
  const videoId =
    selectedVideoId === ""
      ? (history.data?.items[0]?.id ?? "")
      : selectedVideoId;
  const video = useQuery(
    trpc.mediaHub.previs.awThreeVideo.queryOptions(
      { id: videoId },
      {
        enabled: Boolean(videoId),
        refetchInterval: ({ state }) =>
          state.data?.status === "queued" || state.data?.status === "running"
            ? 3000
            : false,
      },
    ),
  );
  const createVideo = useMutation(
    trpc.mediaHub.previs.createAwThreeVideo.mutationOptions({
      onSuccess(job) {
        setPendingVideoRequest(null);
        queryClient.setQueryData(
          trpc.mediaHub.previs.awThreeVideo.queryKey({ id: job.id }),
          job,
        );
        setSelectedVideoId(job.id);
        setHistoryPage(1);
        void queryClient.invalidateQueries(
          trpc.mediaHub.previs.awThreeVideos.pathFilter(),
        );
      },
    }),
  );
  const retryVideo = useMutation(
    trpc.mediaHub.previs.retryAwThreeVideo.mutationOptions({
      onSuccess(job) {
        setPendingRetry(null);
        queryClient.setQueryData(
          trpc.mediaHub.previs.awThreeVideo.queryKey({ id: job.id }),
          job,
        );
        setSelectedVideoId(job.id);
        setHistoryPage(1);
        void queryClient.invalidateQueries(
          trpc.mediaHub.previs.awThreeVideos.pathFilter(),
        );
      },
    }),
  );
  const cancelVideo = useMutation(
    trpc.mediaHub.previs.cancelAwThreeVideo.mutationOptions({
      onSuccess(job) {
        queryClient.setQueryData(
          trpc.mediaHub.previs.awThreeVideo.queryKey({ id: job.id }),
          job,
        );
        void queryClient.invalidateQueries(
          trpc.mediaHub.previs.awThreeVideos.pathFilter(),
        );
      },
    }),
  );
  if (studio.isPending)
    return <p className="mb-5 text-sm text-slate-400">正在连接 AW Three…</p>;
  if (studio.error)
    return (
      <p role="alert" className="mb-5 text-sm text-amber-200">
        {studio.error.message}
      </p>
    );
  if (!studio.data)
    return (
      <p className="mb-5 text-sm text-slate-400">当前环境尚未配置 AW Three。</p>
    );
  const { url, mapIds } = studio.data;
  const asset = capture.data?.asset;
  const videoPending =
    video.data?.status === "queued" || video.data?.status === "running";
  const videoArtifact = video.data?.artifact;
  const formError =
    (error === "" ? null : error) ??
    capture.error?.message ??
    createVideo.error?.message ??
    retryVideo.error?.message ??
    history.error?.message ??
    video.error?.message ??
    cancelVideo.error?.message;

  async function loadScene(file?: File) {
    const key = ++fileSelection.current;
    setError("");
    setSelection(null);
    capture.reset();
    if (!file) return;
    if (file.size > AW_THREE_SCENE_MAX_BYTES) {
      setError("场景 JSON 不能超过 60 KiB");
      return;
    }
    try {
      const parsed = mediaAwThreeSceneSchema.parse(
        JSON.parse(await file.text()),
      );
      if (key !== fileSelection.current) return;
      if (!mapIds.includes(parsed.mapId)) {
        setError("当前试点支持 HXD2B 0196、SS4-662 和邻线对向会车");
        return;
      }
      setSelection({ key, scene: parsed });
    } catch {
      if (key === fileSelection.current) {
        setError("请选择从 AW Three 导出的有效场景 JSON");
      }
    }
  }

  const presets = awThreeRailPresets.filter(({ scene }) =>
    mapIds.includes(scene.mapId),
  );

  return (
    <section
      aria-labelledby={labelId}
      className="mb-5 rounded-xl border border-slate-800 bg-slate-900 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={labelId} className="font-semibold">
          {videoAvailable.data ? "AW Three 铁路参考" : "AW Three 铁路静帧"}
        </h2>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-sky-300 hover:text-sky-100"
        >
          在新标签页打开 AW Three ↗
        </a>
      </div>
      <p className="mt-2 mb-3 text-sm text-slate-400">
        选择铁路预设，或在 AW Three 调整场景后导入
        JSON。可修改机位和采样时刻，再渲染为图片素材。
        {videoAvailable.data && "也可从该时刻导出约 5 秒的运动参考。"}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!scene || capture.isPending) return;
          const fields = new FormData(event.currentTarget);
          const cameraId = fields.get("camera");
          if (typeof cameraId !== "string") return;
          const width = Number(fields.get("width"));
          const height = Number(fields.get("height"));
          const timeSeconds = Number(fields.get("time"));
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          if (
            submitter instanceof HTMLButtonElement &&
            submitter.value === "video"
          ) {
            if (videoPending || createVideo.isPending) return;
            const request = {
              scene,
              cameraId,
              startSeconds: timeSeconds,
              width,
              height,
            };
            const body = JSON.stringify(request);
            const requestId =
              pendingVideoRequest?.body === body
                ? pendingVideoRequest.id
                : newExportRequestKey();
            setPendingVideoRequest({ body, id: requestId });
            createVideo.mutate({ request, idempotencyKey: requestId });
            return;
          }
          capture.mutate({
            scene,
            cameraId,
            timeSeconds,
            width,
            height,
          });
        }}
        className="grid gap-3"
      >
        {presets.length > 0 && (
          <label className="grid max-w-lg gap-1.5 text-xs text-slate-400">
            铁路预设
            <select
              className={fieldClass}
              disabled={capture.isPending || createVideo.isPending}
              value={selection?.presetId ?? ""}
              onChange={(event) => {
                const preset = presets.find(
                  ({ id }) => id === event.target.value,
                );
                if (!preset) return;
                if (fileInput.current) fileInput.current.value = "";
                setError("");
                capture.reset();
                setSelection({
                  key: ++fileSelection.current,
                  scene: preset.scene,
                  presetId: preset.id,
                  cameraId: preset.cameraId,
                  timeSeconds: preset.timeSeconds,
                });
              }}
            >
              <option value="" disabled>
                选择预设
              </option>
              {presets.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="grid max-w-lg gap-1.5 text-xs text-slate-400">
          AW Three 场景 JSON
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            disabled={capture.isPending}
            onChange={(event) => void loadScene(event.currentTarget.files?.[0])}
            className={fieldClass}
          />
        </label>
        {selection && (
          <fieldset
            key={selection.key}
            disabled={capture.isPending}
            className="grid grid-cols-2 gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr]"
          >
            <label className="grid gap-1.5 text-xs text-slate-400">
              机位
              <select
                name="camera"
                required
                className={fieldClass}
                defaultValue={selection.cameraId}
              >
                {selection.scene.cameras.map((camera) => (
                  <option key={camera.id} value={camera.id}>
                    {camera.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-xs text-slate-400">
              采样时刻（秒）
              <input
                name="time"
                type="number"
                min={0}
                max={3600}
                step="any"
                defaultValue={selection.timeSeconds ?? 0}
                required
                className={fieldClass}
              />
            </label>
            <label className="grid gap-1.5 text-xs text-slate-400">
              宽度（像素）
              <input
                name="width"
                type="number"
                min={320}
                max={1920}
                defaultValue={896}
                required
                className={fieldClass}
              />
            </label>
            <label className="grid gap-1.5 text-xs text-slate-400">
              高度（像素）
              <input
                name="height"
                type="number"
                min={240}
                max={1920}
                defaultValue={512}
                required
                className={fieldClass}
              />
            </label>
          </fieldset>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={!scene || capture.isPending}
            className="rounded-lg bg-sky-300 px-4 py-2 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {capture.isPending ? "正在渲染…" : "渲染并加入素材库"}
          </button>
          {videoAvailable.data && (
            <button
              type="submit"
              value="video"
              disabled={
                scene?.mapId !== "rail-forward-meet" ||
                videoPending ||
                createVideo.isPending
              }
              className="rounded-lg border border-slate-600 px-4 py-2 text-sm text-slate-100 disabled:opacity-40"
            >
              {createVideo.isPending ? "正在提交…" : "导出 H3 运动参考"}
            </button>
          )}
        </div>
        {videoAvailable.data &&
          scene &&
          scene.mapId !== "rail-forward-meet" && (
            <p className="text-xs text-slate-400">
              运动参考首版支持邻线对向会车。
            </p>
          )}
      </form>
      {formError && (
        <p role="alert" className="mt-3 text-sm text-amber-200">
          {formError}
        </p>
      )}
      {!!history.data?.items.length && (
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-800 pt-4">
          <label className="grid min-w-0 grow gap-1 text-xs text-slate-400">
            运动参考导出记录
            <select
              className={fieldClass}
              value={videoId}
              onChange={(event) => setSelectedVideoId(event.target.value)}
            >
              {!history.data.items.some((job) => job.id === videoId) &&
                videoId && <option value={videoId}>当前导出</option>}
              {history.data.items.map((job) => (
                <option key={job.id} value={job.id}>
                  {statusLabel[job.status]} · {job.cameraId} ·{" "}
                  {job.startSeconds} 秒 · {job.width}×{job.height} ·{" "}
                  {job.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={historyPage === 1}
            className="px-2 py-2 text-xs text-sky-300 disabled:opacity-40"
            onClick={() => {
              setSelectedVideoId("");
              setHistoryPage(historyPage - 1);
            }}
          >
            上一页
          </button>
          <button
            type="button"
            disabled={!history.data.hasMore}
            className="px-2 py-2 text-xs text-sky-300 disabled:opacity-40"
            onClick={() => {
              setSelectedVideoId("");
              setHistoryPage(historyPage + 1);
            }}
          >
            下一页
          </button>
        </div>
      )}
      {video.data && (
        <div className="mt-4 border-t border-slate-800 pt-4 text-sm text-slate-200">
          {videoPending && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="status">
                {video.data.cancelRequestedAt
                  ? "正在取消"
                  : `运动参考导出 · ${video.data.framesRendered}/${video.data.frameCount} 帧`}
              </p>
              {!video.data.cancelRequestedAt && (
                <button
                  type="button"
                  disabled={cancelVideo.isPending}
                  onClick={() => cancelVideo.mutate({ id: videoId })}
                  className="text-sky-300"
                >
                  取消
                </button>
              )}
            </div>
          )}
          {video.data.status === "failed" && (
            <p role="alert" className="text-amber-200">
              {video.data.error ?? "运动参考导出失败"}
            </p>
          )}
          {video.data.status === "canceled" && (
            <p role="status">运动参考已取消</p>
          )}
          {videoAvailable.data &&
            (video.data.status === "failed" ||
              video.data.status === "canceled") && (
              <button
                type="button"
                disabled={retryVideo.isPending}
                className="mt-2 text-sky-300 disabled:opacity-40"
                onClick={() => {
                  const requestId =
                    pendingRetry?.sourceId === videoId
                      ? pendingRetry.requestId
                      : newExportRequestKey();
                  setPendingRetry({ sourceId: videoId, requestId });
                  retryVideo.mutate({ id: videoId, idempotencyKey: requestId });
                }}
              >
                {retryVideo.isPending ? "正在提交…" : "重试导出"}
              </button>
            )}
          {videoArtifact && (
            <div className="flex flex-wrap items-start gap-3">
              <video
                src={videoArtifact.url}
                controls
                preload="metadata"
                className="w-52 rounded-lg"
              />
              <div className="min-w-0">
                <p className="mb-1">可在导演台的运动参考栏选择这条视频</p>
                <code className="block text-xs break-all text-slate-400">
                  {videoArtifact.id}
                </code>
                <a
                  href={`${videoArtifact.url}?download=1`}
                  className="mt-2 inline-block text-sky-300"
                >
                  下载 MP4
                </a>
                <Link to="/" className="ml-3 text-sky-300 hover:text-sky-100">
                  打开导演台
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
      {asset && (
        <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-slate-800 pt-4">
          <img
            src={`/api/media-hub/images/${asset.id}`}
            alt="AW Three 已入库静帧"
            className="w-40 rounded-lg object-contain"
          />
          <div className="min-w-0">
            <p role="status" className="mb-1 text-sm text-slate-200">
              已加入图片素材库 · {asset.width}×{asset.height}
            </p>
            <code className="block text-xs break-all text-slate-400">
              {asset.id}
            </code>
            <Link
              to="/images"
              className="mt-2 inline-block text-sm text-sky-300 hover:text-sky-100"
            >
              打开图片素材库
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
