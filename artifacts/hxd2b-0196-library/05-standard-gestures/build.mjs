import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

import { gestureMaskRecipe, projectGestureHands } from "./hand-guides.mjs";
import { buildScene, buildSeatedCrewScene, gestureVersion, poses, seatedCrewCabVersion, seatedCrewGestureVersion } from "./model.mjs";

const { values } = parseArgs({ options: {
  output: { type: "string", default: "output" },
  code: { type: "string", multiple: true },
  view: { type: "string", multiple: true },
  position: { type: "string", default: "standard" },
  "point-stage": { type: "string", default: "standard" },
  "seated-crew": { type: "boolean" },
  "recipes-only": { type: "boolean" },
  resume: { type: "boolean" },
} });
const here = dirname(fileURLToPath(import.meta.url));
const crew = values["seated-crew"];
const pointStage = values["point-stage"];
if (crew && values.position !== "standard") throw new Error("Seated crew uses the cab's default seat positions");
if (pointStage !== "standard" && (!crew || values.code?.length !== 1 || values.code[0] !== "xcbzdz02")) {
  throw new Error("A point stage requires --seated-crew --code xcbzdz02");
}
const sourceVersion = crew ? `cab-${seatedCrewCabVersion}-crew-v${seatedCrewGestureVersion}` : `v${gestureVersion}`;
const output = values.output === "output" ? join(here, "output", sourceVersion, crew ? pointStage : values.position) : resolve(values.output);
const eligible = crew ? poses.filter(({ posture }) => posture === "sit") : poses;
const selected = values.code ? eligible.filter((pose) => values.code.includes(pose.code)) : eligible;
if (values.code && selected.length !== new Set(values.code).size) throw new Error("Unknown or unsupported gesture code");
const selections = selected.map((pose) => {
  if (crew) {
    const full = buildSeatedCrewScene(pose, { pointStage });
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
const valid = (bytes) => bytes?.length > 24 && bytes.readUInt32BE(16) === settings.width && bytes.readUInt32BE(20) === settings.height;
const checksumFor = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const run = promisify(execFile);

async function renderImage(recipe) {
  const scene = await call("scene_create", { recipe });
  const job = await call("scene_render_submit", { sessionId: scene.sessionId, expectedRevision: scene.revision, settings });
  const deadline = Date.now() + 120000;
  for (;;) {
    const status = await call("scene_render_status", { jobId: job.jobId });
    if (status.state === "completed") break;
    if (!["queued", "running", "finalizing"].includes(status.state) || Date.now() >= deadline) {
      throw new Error(`Render ${job.jobId}: ${JSON.stringify(status)}`);
    }
    await delay(500);
  }
  const { artifacts } = await call("scene_render_result", { jobId: job.jobId, response_format: "detailed" });
  const artifact = artifacts[0];
  const bytes = await readFile(artifact.path);
  if (!valid(bytes)) throw new Error("Unexpected image size");
  const checksum = checksumFor(bytes);
  if (artifact.sha256 && artifact.sha256.replace(/^sha256:/, "") !== checksum.slice(7)) {
    throw new Error(`Unexpected image checksum for ${job.jobId}`);
  }
  return { path: artifact.path, checksum };
}

async function exportHandGuides(code, full, view, image) {
  const palette = await renderImage(gestureMaskRecipe(full.recipe, view.camera, full.gestureHands));
  const stem = `${code}/${view.id}`;
  const left = `${stem}-left-seat-mask.png`;
  const right = `${stem}-right-seat-mask.png`;
  await run(process.env.FFMPEG_PATH || "ffmpeg", [
    "-v", "error", "-y", "-i", palette.path,
    "-filter_complex",
    // Compare the seat colors so neutral highlights cannot become part of the masks.
    "format=rgb24,colorchannelmixer=rr=1:rg=-1:gr=-1:gg=1,extractplanes=r+g[r][g];[r]lut=y='if(gte(val,128),255,0)'[left];[g]lut=y='if(gte(val,128),255,0)'[right]",
    "-map", "[left]", "-frames:v", "1", join(output, left),
    "-map", "[right]", "-frames:v", "1", join(output, right),
  ]);
  const points = projectGestureHands(full.gestureHands, view.camera, settings);
  const path = `${stem}-hand-landmarks.json`;
  const mask = async (file) => ({ file, checksum: checksumFor(await readFile(join(output, file))) });
  await save(join(output, path), {
    code, view: view.id, camera: view.camera, image,
    width: settings.width, height: settings.height,
    worldAxes: "metres, +Y up, -Z toward the windscreen",
    pixelOrigin: "top-left",
    hands: {
      left: { ...points.left, visibleHandMask: await mask(left) },
      right: { ...points.right, visibleHandMask: await mask(right) },
    },
  });
  return path;
}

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
      let checksum;
      if (valid(previous)) {
        checksum = checksumFor(previous);
        console.log(`${pose.code} ${view.id} reused`);
      } else {
        const image = await renderImage({ ...full.recipe, camera: view.camera });
        checksum = image.checksum;
        await copyFile(image.path, destination);
        console.log(`${pose.code} ${view.id} ${checksum.slice(0, 22)}`);
      }
      const handGuide = full.gestureHands && await exportHandGuides(pose.code, full, view, { file, checksum });
      rendered.push({ code: pose.code, view: view.id, file, checksum, camera: view.camera,
        driverOrigin: full.driverOrigin, ...(crew && { assistantOrigin: full.assistantOrigin }),
        ...(handGuide && { handGuide }) });
    }
  }
  await save(join(output, "render-manifest.json"), { engineVersion, gestureVersion, position: values.position,
    ...(crew && { cabVersion: seatedCrewCabVersion, crewGestureVersion: seatedCrewGestureVersion, pointStage }),
    width: settings.width, height: settings.height, items: rendered });
} finally {
  child.stdin.end();
  child.kill();
  await ended;
  lines.close();
  await rm(jobs, { recursive: true, force: true });
}
