import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { buildScene, buildSeatedCrewScene, gestureVersion, poses, seatedCrewCabVersion } from "./model.mjs";

const { values } = parseArgs({ options: {
  output: { type: "string", default: "output" },
  code: { type: "string", multiple: true },
  view: { type: "string", multiple: true },
  position: { type: "string", default: "standard" },
  "seated-crew": { type: "boolean" },
  "recipes-only": { type: "boolean" },
  resume: { type: "boolean" },
} });
const here = dirname(fileURLToPath(import.meta.url));
const crew = values["seated-crew"];
if (crew && values.position !== "standard") throw new Error("Seated crew uses the cab's default seat positions");
const sourceVersion = crew ? `cab-${seatedCrewCabVersion}-crew` : `v${gestureVersion}`;
const output = values.output === "output" ? join(here, "output", sourceVersion, values.position) : resolve(values.output);
const eligible = crew ? poses.filter(({ posture }) => posture === "sit") : poses;
const selected = values.code ? eligible.filter((pose) => values.code.includes(pose.code)) : eligible;
if (values.code && selected.length !== new Set(values.code).size) throw new Error("Unknown or unsupported gesture code");
const selections = selected.map((pose) => {
  if (crew) {
    const full = buildSeatedCrewScene(pose);
    return { pose, source: full, full, reusable: false };
  }
  const lite = buildScene(pose, { position: values.position });
  const full = buildScene(pose, { detail: "full", position: values.position });
  const { title, description, group_id, recipe, views } = lite;
  return { pose, source: { title, description, group_id, recipe, views }, full, reusable: false };
});
await mkdir(output, { recursive: true });
const stringify = (value) => JSON.stringify(value, null, 2) + "\n";
const save = (path, value) => writeFile(path, stringify(value));
for (const selection of selections) {
  const directory = join(output, selection.pose.code);
  const payload = join(directory, crew ? "scene.json" : "workbench.json");
  await mkdir(directory, { recursive: true });
  if (values.resume) {
    const previous = await readFile(payload, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    selection.reusable = previous === stringify(selection.source);
  }
  await save(payload, selection.source);
}
if (values["recipes-only"]) process.exit(0);

const require = createRequire(join(here, "../../../apps/media-hub/package.json"));
const enginePath = require.resolve("@codepawlhq/crucible/package.json");
const engineVersion = JSON.parse(await readFile(enginePath, "utf8")).version;
const jobs = await mkdtemp(join(tmpdir(), "hxd2b-gestures-"));
const args = [join(dirname(enginePath), "bin/crucible-mcp.mjs"), "--backend", "cpu", "--memory", "384", "--jobs", jobs];
if (process.env.MEDIA_HUB_PREVIS_BROWSER) args.push("--browser", process.env.MEDIA_HUB_PREVIS_BROWSER);
const child = spawn(process.execPath, args, {
  stdio: ["pipe", "pipe", "pipe"],
  env: { ...process.env, CI: "1", NO_UPDATE_NOTIFIER: "1", SIXTYSEVENJS_NO_UPDATE_CHECK: "1" },
});
const lines = createInterface({ input: child.stdout });
const ended = new Promise((resolveExit) => child.once("close", resolveExit));
let stderr = "";
let serial = 0;
let reply;
child.stderr.on("data", (data) => { stderr = (stderr + data).slice(-4000); });
const fail = (error) => reply?.reject(error);
child.on("error", fail);
child.stdin.on("error", fail);
child.on("close", (status) => fail(new Error(`Crucible exited (${status}): ${stderr}`)));
lines.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id !== reply?.id) return;
  if (message.error) reply.reject(new Error(JSON.stringify(message.error)));
  else reply.resolve(message.result);
});

async function rpc(method, params) {
  const id = ++serial;
  const timer = setTimeout(() => fail(new Error(`Crucible timeout (${method}): ${stderr}`)), 90000);
  try {
    return await new Promise((resolveReply, reject) => {
      reply = { id, resolve: resolveReply, reject };
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  } finally {
    clearTimeout(timer);
    reply = undefined;
  }
}

async function call(name, arguments_) {
  const result = await rpc("tools/call", { name, arguments: arguments_ });
  if (result.isError) throw new Error(`${name}: ${JSON.stringify(result.content)}`);
  return result.structuredContent ?? JSON.parse(result.content.find((item) => item.type === "text").text);
}

const settings = { kind: "image", width: 1344, height: 768 };
const rendered = [];
try {
  await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "hxd2b-gestures", version: "1.0.0" } });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  for (const { pose, full, reusable } of selections) {
    const views = values.view ? full.views.filter((view) => values.view.includes(view.id)) : full.views;
    if (values.view && views.length !== new Set(values.view).size) throw new Error("Unknown camera view");
    for (const view of views) {
      const file = `${pose.code}/${view.id}.png`;
      const destination = join(output, file);
      const previous = reusable ? await readFile(destination).catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      }) : null;
      const valid = (bytes) => bytes?.length > 24 && bytes.readUInt32BE(16) === settings.width && bytes.readUInt32BE(20) === settings.height;
      const checksumFor = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
      const record = (checksum) => ({ code: pose.code, view: view.id, file, checksum, camera: view.camera,
        driverOrigin: full.driverOrigin, ...(crew && { assistantOrigin: full.assistantOrigin }) });
      if (valid(previous)) {
        rendered.push(record(checksumFor(previous)));
        console.log(`${pose.code} ${view.id} reused`);
        continue;
      }
      const scene = await call("scene_create", { recipe: { ...full.recipe, camera: view.camera } });
      const job = await call("scene_render_submit", { sessionId: scene.sessionId, expectedRevision: scene.revision, settings });
      const deadline = Date.now() + 120000;
      for (;;) {
        const status = await call("scene_render_status", { jobId: job.jobId });
        if (status.state === "completed") break;
        if (!["queued", "running", "finalizing"].includes(status.state) || Date.now() >= deadline) {
          throw new Error(`${pose.code} ${view.id}: ${JSON.stringify(status)}`);
        }
        await delay(500);
      }
      const { artifacts } = await call("scene_render_result", { jobId: job.jobId, response_format: "detailed" });
      const artifact = artifacts[0];
      const bytes = await readFile(artifact.path);
      if (!valid(bytes)) throw new Error("Unexpected image size");
      const checksum = checksumFor(bytes);
      if (artifact.sha256 && artifact.sha256.replace(/^sha256:/, "") !== checksum.slice(7)) {
        throw new Error(`Unexpected image checksum for ${pose.code} ${view.id}`);
      }
      await copyFile(artifact.path, destination);
      rendered.push(record(checksum));
      console.log(`${pose.code} ${view.id} ${checksum.slice(0, 22)}`);
    }
  }
  await save(join(output, "render-manifest.json"), { engineVersion, gestureVersion, position: values.position,
    ...(crew && { cabVersion: seatedCrewCabVersion }),
    width: settings.width, height: settings.height, items: rendered });
} finally {
  child.stdin.end();
  child.kill();
  await ended;
  lines.close();
  await rm(jobs, { recursive: true, force: true });
}
