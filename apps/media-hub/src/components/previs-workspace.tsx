import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES } from "@acme/validators";

import { authClient } from "~/auth/client";
import { useTRPC } from "~/lib/trpc";
import { AwThreeCapture } from "./aw-three-capture";

const field =
  "rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm";
const button =
  "rounded-lg border border-slate-700 px-3 py-2 text-sm hover:border-sky-400 disabled:opacity-40";
const link = "text-sm text-sky-300 hover:text-sky-100";
const pageSize = 20;

export function PrevisWorkspace() {
  const session = authClient.useSession();
  const [historyOpen, setHistoryOpen] = useState(false);
  if (session.isPending)
    return (
      <main className="grid min-h-screen place-items-center bg-slate-950 text-slate-300">
        正在打开白模参考…
      </main>
    );
  if (!session.data?.user)
    return (
      <main className="grid min-h-screen place-items-center bg-slate-950 p-8 text-slate-200">
        <div>
          <h1 className="text-2xl font-semibold">登录后打开白模参考</h1>
          <Link to="/" className={link}>
            返回登录
          </Link>
        </div>
      </main>
    );
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <h1 className="text-lg font-semibold">白模参考</h1>
          <nav className="flex flex-wrap gap-4 text-sm text-slate-300">
            <Link to="/" className="hover:text-white">
              导演台
            </Link>
            <Link to="/images" className="hover:text-white">
              图片素材库
            </Link>
            <Link to="/videos" className="hover:text-white">
              视频生成
            </Link>
            <a href="/api/openapi" className="hover:text-white">
              API
            </a>
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-5 py-6">
        <AwThreeCapture />
        <details
          className="rounded-xl border border-slate-800 bg-slate-900 p-4"
          onToggle={(event) => setHistoryOpen(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-semibold">
            历史白模场景与产物
          </summary>
          {historyOpen && <PrevisArchive />}
        </details>
      </div>
    </main>
  );
}

function Pages({
  page,
  total,
  onChange,
}: {
  page: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-400">
      <button
        type="button"
        className={button}
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        上一页
      </button>
      <span>
        {page} / {last}
      </span>
      <button
        type="button"
        className={button}
        disabled={page >= last}
        onClick={() => onChange(page + 1)}
      >
        下一页
      </button>
    </div>
  );
}

function PrevisArchive() {
  const trpc = useTRPC();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("all");
  const [page, setPage] = useState(1);
  const [sceneId, setSceneId] = useState("");
  const groups = useQuery(trpc.mediaHub.previs.groups.queryOptions());
  const scenes = useQuery(
    trpc.mediaHub.previs.list.queryOptions({
      search,
      status: "all",
      page,
      pageSize,
      groupId:
        group === "all" ? undefined : group === "ungrouped" ? null : group,
    }),
  );
  return (
    <div className="mt-4 grid items-start gap-5 md:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="grid gap-2">
        <input
          aria-label="搜索历史场景"
          className={field}
          placeholder="搜索历史场景"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="历史场景分组"
          className={field}
          value={group}
          onChange={(event) => {
            setGroup(event.target.value);
            setPage(1);
          }}
        >
          <option value="all">全部分组</option>
          <option value="ungrouped">未分组</option>
          {groups.data?.items.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {scenes.isPending && (
          <p className="text-sm text-slate-400">正在读取历史场景…</p>
        )}
        {scenes.error && <p role="alert">{scenes.error.message}</p>}
        {scenes.data?.items.length === 0 && (
          <p className="text-sm text-slate-400">没有匹配的历史场景。</p>
        )}
        {scenes.data?.items.map((scene) => (
          <button
            key={scene.id}
            type="button"
            aria-pressed={sceneId === scene.id}
            className={button + " text-left aria-pressed:border-sky-400"}
            onClick={() => setSceneId(scene.id)}
          >
            {scene.thumbnailArtifactId && (
              <img
                className="mb-2 aspect-video w-full rounded object-contain"
                loading="lazy"
                src={artifactUrl(scene.thumbnailArtifactId)}
                alt=""
              />
            )}
            <span className="block">{scene.title}</span>
            <span className="text-xs text-slate-400">
              {scene.revisionCount} 个版本{scene.archivedAt && " · 已归档"}
            </span>
          </button>
        ))}
        {scenes.data && (
          <Pages page={page} total={scenes.data.total} onChange={setPage} />
        )}
      </div>
      {sceneId && <ArchivedScene key={sceneId} sceneId={sceneId} />}
    </div>
  );
}

function ArchivedScene({ sceneId }: { sceneId: string }) {
  const trpc = useTRPC();
  const [revisionId, setRevisionId] = useState("");
  const [revisionPage, setRevisionPage] = useState(1);
  const [batchId, setBatchId] = useState("");
  const [batchPage, setBatchPage] = useState(1);
  const scene = useQuery(
    trpc.mediaHub.previs.get.queryOptions({ id: sceneId }),
  );
  const revisions = useQuery(
    trpc.mediaHub.previs.revisions.queryOptions({
      id: sceneId,
      page: revisionPage,
      pageSize,
    }),
  );
  const revision = useQuery(
    trpc.mediaHub.previs.revision.queryOptions(
      { revisionId },
      { enabled: !!revisionId },
    ),
  );
  const batches = useQuery(
    trpc.mediaHub.previs.renders.queryOptions({
      id: sceneId,
      page: batchPage,
      pageSize,
    }),
  );
  const document = revisionId ? revision.data : scene.data;
  const revisionError = revision.error ?? revisions.error;
  function downloadSource() {
    if (!document) return;
    const {
      engineVersion,
      schemaVersion,
      recipe,
      views,
      checksum,
      revisionNumber,
    } = document.revision;
    const file = new Blob(
      [
        JSON.stringify(
          { engineVersion, schemaVersion, recipe, views, checksum },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(file);
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = `previs-v${revisionNumber}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="min-w-0 space-y-5 rounded-lg border border-slate-800 p-4">
      {scene.error && <p role="alert">{scene.error.message}</p>}
      {scene.data && (
        <div>
          <h2 className="font-semibold">{scene.data.scene.title}</h2>
          {scene.data.scene.description && (
            <p className="mt-2 text-sm text-slate-300">
              {scene.data.scene.description}
            </p>
          )}
        </div>
      )}
      <div>
        <h3 className="mb-2 text-sm font-semibold">版本</h3>
        <div className="flex flex-wrap gap-2">
          {revisions.data?.items.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.message}
              aria-pressed={document?.revision.id === item.id}
              className={button + " aria-pressed:border-sky-400"}
              onClick={() => setRevisionId(item.id)}
            >
              v{item.revisionNumber}
            </button>
          ))}
          <button
            type="button"
            className={button}
            disabled={!document}
            onClick={downloadSource}
          >
            下载源码
          </button>
        </div>
        {revisionError && <p role="alert">{revisionError.message}</p>}
        {revisions.data && (
          <Pages
            page={revisionPage}
            total={revisions.data.total}
            onChange={setRevisionPage}
          />
        )}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold">已保存的渲染批次</h3>
        {batches.error && <p role="alert">{batches.error.message}</p>}
        {batches.data?.items.length === 0 && (
          <p className="text-sm text-slate-400">这个场景没有历史渲染批次。</p>
        )}
        <div className="flex flex-wrap gap-2">
          {batches.data?.items.map((batch, index) => (
            <button
              key={batch.id}
              type="button"
              aria-pressed={batchId === batch.id}
              className={button + " aria-pressed:border-sky-400"}
              onClick={() => setBatchId(batch.id)}
            >
              批次 {batches.data.total - (batchPage - 1) * pageSize - index} ·{" "}
              {batch.counts.succeeded ?? 0} / {batch.total}
            </button>
          ))}
        </div>
        {batches.data && (
          <Pages
            page={batchPage}
            total={batches.data.total}
            onChange={setBatchPage}
          />
        )}
        {batchId && <ArchivedArtifacts key={batchId} batchId={batchId} />}
      </div>
    </section>
  );
}

function artifactUrl(id: string) {
  return `/api/media-hub/previs-artifacts/${id}`;
}

function ArchivedArtifacts({ batchId }: { batchId: string }) {
  const trpc = useTRPC();
  const [message, setMessage] = useState("");
  const { data, error } = useQuery(
    trpc.mediaHub.previs.renderItems.queryOptions({
      renderId: batchId,
      pageSize: 64,
    }),
  );
  const imported = useMutation(
    trpc.mediaHub.previs.importImages.mutationOptions({
      onSuccess: ({ assets }) =>
        setMessage(`${assets.length} 张图片已加入素材库`),
      onError: (error) => setMessage(error.message),
    }),
  );
  const pngIds =
    data?.items.flatMap(({ artifact }) =>
      artifact?.contentType === "image/png" ? [artifact.id] : [],
    ) ?? [];
  return (
    <div className="mt-4">
      {pngIds.length > 0 && (
        <button
          type="button"
          className={button}
          disabled={imported.isPending}
          onClick={() =>
            imported.mutate({ renderId: batchId, artifactIds: pngIds })
          }
        >
          PNG 加入图片素材库
        </button>
      )}
      {message && (
        <p role="status" className="my-2 text-sm text-slate-300">
          {message}
        </p>
      )}
      {error && <p role="alert">{error.message}</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {data?.items.map(({ artifact, spec, id, position, status }) =>
          artifact ? (
            <article
              key={id}
              className="min-w-0 overflow-hidden rounded-lg border border-slate-800"
            >
              {artifact.contentType === "image/png" ? (
                <img
                  src={artifactUrl(artifact.id)}
                  alt={`白模产物 ${position + 1}`}
                  className="aspect-video w-full object-contain"
                  loading="lazy"
                />
              ) : (
                <video
                  src={artifactUrl(artifact.id)}
                  controls
                  preload="metadata"
                  className="aspect-video w-full"
                />
              )}
              <div className="flex flex-wrap gap-3 p-2">
                <a
                  className={link}
                  href={artifactUrl(artifact.id) + "?download=1"}
                >
                  下载
                </a>
                {artifact.contentType === "video/mp4" &&
                  spec.profile === "h3_reference" &&
                  artifact.frameCount <=
                    MEDIA_H3_REFERENCE_VIDEO_MAX_FRAMES && (
                    <button
                      type="button"
                      className={link}
                      onClick={() =>
                        void navigator.clipboard.writeText(artifact.id).then(
                          () => setMessage("运动参考 ID 已复制"),
                          () => setMessage(`产物 ID ${artifact.id}`),
                        )
                      }
                    >
                      复制运动参考 ID
                    </button>
                  )}
              </div>
            </article>
          ) : (
            <p key={id} className="text-sm text-slate-400">
              #{position + 1} 无可用产物（{status}）
            </p>
          ),
        )}
      </div>
    </div>
  );
}
