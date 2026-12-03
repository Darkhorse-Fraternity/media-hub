import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import {
  dimensions, photoRightConsoleV15, photoViews, photoViewsV13, recipe as recipeV3,
  recipeV4, recipeV5, recipeV6, recipeV7, recipeV8, recipeV9, recipeV10, recipeV11, recipeV12,
  recipeV13, recipeV14, recipeV15, recipeV16, recipeV17, recipeV18, recipeV19, recipeV20, recipeV21, recipeV22,
  seatLayout, seatLayoutV17, seatLayoutV18, views, viewsV14,
} from "./model.mjs";

const project = dirname(fileURLToPath(import.meta.url));
const positional = process.argv.slice(2);
const versions = {
  v3: recipeV3, v4: recipeV4, v5: recipeV5, v6: recipeV6, v7: recipeV7, v8: recipeV8,
  v9: recipeV9, v10: recipeV10, v11: recipeV11, v12: recipeV12, v13: recipeV13, v14: recipeV14,
  v15: recipeV15, v16: recipeV16, v17: recipeV17, v18: recipeV18,
  v19: recipeV19, v20: recipeV20, v21: recipeV21, v22: recipeV22,
};
const version = positional[0]?.startsWith("--") ? positional.shift().slice(2) : "v22";
if (!Object.hasOwn(versions, version)) throw new Error(`Unknown cab version: ${version}`);
const recipe = versions[version];
const versionNumber = Number(version.slice(1));
const layout = versionNumber >= 18 ? seatLayoutV18 : (versionNumber === 17 ? seatLayoutV17 : seatLayout);
const modelFilename = `hxd2b-0196-cab-${version}.glb`;
const output = resolve(positional[0] ?? join(project, `output-${version}`));
const select = new Set(positional.slice(1));
const comparisonViews = versionNumber >= 13 ? photoViewsV13 : photoViews;
const extraViews = versionNumber >= 15 ? [photoRightConsoleV15] : [];
const allViews = [...comparisonViews, ...extraViews, ...(versionNumber >= 14 ? viewsV14 : views)];
const versionViews = ["v3", "v4", "v5"].includes(version) ? views : allViews;
const selected = select.size ? allViews.filter((view) => select.has(view.id)) : versionViews;
if (select.size && selected.length !== select.size) throw new Error("Unknown camera view");
const sourceViews = selected.some(({ width }) => width) ? allViews : versionViews;
const require = createRequire(join(project, "../../apps/media-hub/package.json"));
const packagePath = require.resolve("@codepawlhq/crucible/package.json");
const cli = join(dirname(packagePath), "bin/crucible-mcp.mjs");
const engineVersion = JSON.parse(await readFile(packagePath, "utf8")).version;
const jobs = await mkdtemp(join(tmpdir(), "hxd2b-0196-build-"));
const args = [cli, "--backend", "cpu", "--memory", "384", "--jobs", jobs];
if (process.env.MEDIA_HUB_PREVIS_BROWSER) args.push("--browser", process.env.MEDIA_HUB_PREVIS_BROWSER);
const child = spawn(process.execPath, args, {
  env: { ...process.env, CI: "1", NO_UPDATE_NOTIFIER: "1", SIXTYSEVENJS_NO_UPDATE_CHECK: "1" },
  stdio: ["pipe", "pipe", "pipe"],
});
const messages = createInterface({ input: child.stdout });
const pending = new Map();
let serial = 0;
let stderr = "";
child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-5000); });
const stopped = new Promise((done) => child.on("close", done));
function fail(error) {
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    entry.reject(error);
  }
  pending.clear();
}
child.on("error", fail);
child.stdin.on("error", fail);
child.on("close", (code) => fail(new Error(`Crucible stopped (${code}): ${stderr}`)));
messages.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  const entry = pending.get(message.id);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(message.id);
  if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
  else entry.resolve(message.result);
});
function rpc(method, params) {
  if (child.exitCode !== null || child.killed) throw new Error(`Crucible stopped: ${stderr}`);
  const id = ++serial;
  return new Promise((resolveReply, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Crucible timeout (${method}): ${stderr}`));
    }, 90000);
    pending.set(id, { resolve: resolveReply, reject, timer });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
async function call(name, args) {
  const result = await rpc("tools/call", { name, arguments: args });
  if (result.isError) throw new Error(`${name}: ${JSON.stringify(result.content)}`);
  return result.structuredContent ?? JSON.parse(result.content.find(({ type }) => type === "text").text);
}
function renderNodes(view) {
  if (!view.cutaway) return recipe.nodes;
  if (view.cutaway === "left") {
    return recipe.nodes.filter(({ id }) =>
      !/^(yard-|left-(side-wall|side-lining|window-(surround|rebate|fastener)|side-glass|side-grab-rail))/.test(id));
  }
  return recipe.nodes.filter(({ id }) =>
    !id.startsWith("roof-") && !id.startsWith("yard-") && id !== "right-roof-cove" &&
    (view.cutaway === "top" || !/^(rear-|right-(side-wall|side-lining|window-(surround|rebate|fastener)|side-glass|side-grab-rail|door-))/.test(id)));
}
const checksum = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const saveJson = (name, data) => writeFile(join(output, name), JSON.stringify(data, null, 2) + "\n");

// The pinned renderer can distort exported thin rotated boxes. Its mesh data
// remains useful when exported without rotation and assigned authored glTF TRS.
function restoreExportTransforms(glb, nodes) {
  const jsonLength = glb.readUInt32LE(12);
  const model = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  const sourceByName = new Map(nodes.map((node) => [node.id, node]));
  for (const node of model.nodes) {
    const source = sourceByName.get(node.name);
    if (!source) throw new Error(`Unknown exported GLB node: ${node.name}`);
    delete node.matrix;
    node.translation = source.translation;
    node.rotation = source.rotation ?? [0, 0, 0, 1];
    node.scale = source.scale;
  }
  if (model.nodes.length !== nodes.length) throw new Error("GLB node count differs from the authored interior");
  const json = Buffer.from(JSON.stringify(model));
  const aligned = Math.ceil(json.length / 4) * 4;
  const header = Buffer.from(glb.subarray(0, 20));
  const padded = Buffer.alloc(aligned, 0x20);
  json.copy(padded);
  const binary = glb.subarray(20 + jsonLength);
  header.writeUInt32LE(20 + aligned + binary.length, 8);
  header.writeUInt32LE(aligned, 12);
  return Buffer.concat([header, padded, binary]);
}

try {
  await mkdir(output, { recursive: true });
  await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "hxd2b-0196-builder", version: "1.0.0" } });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  await saveJson("scene-source.json", { engineVersion, title: `HXD2B 0196 I端司机室 ${version}`, dimensions,
    seatLayout: layout, views: sourceViews, recipe });
  const interior = recipe.nodes.filter(({ id }) => !id.startsWith("yard-"));
  // The cab export excludes the external perspective guides.
  if (!select.size) {
    const scene = await call("scene_create", { recipe: { ...recipe, nodes: interior.map((node) => ({ ...node, rotation: [0, 0, 0, 1] })) } });
    const exported = await call("scene_export_glb", { sessionId: scene.sessionId });
    const glb = restoreExportTransforms(await readFile(exported.path), interior);
    await writeFile(join(output, modelFilename), glb);
    console.log(JSON.stringify({ model: modelFilename, nodes: interior.length, checksum: checksum(glb) }));
  }
  const rendered = [];
  for (const view of selected) {
    const session = await call("scene_create", {
      recipe: {
        ...recipe,
        camera: view.camera,
        environment: { ...recipe.environment, ...view.environment },
        nodes: renderNodes(view),
      },
    });
    const settings = { kind: "image", width: view.width ?? 1344, height: view.height ?? 768 };
    const job = await call("scene_render_submit", { sessionId: session.sessionId, expectedRevision: session.revision, settings });
    const deadline = Date.now() + 150000;
    for (;;) {
      const result = await call("scene_render_status", { jobId: job.jobId });
      if (result.state === "completed") break;
      if (!["queued", "running", "finalizing"].includes(result.state) || Date.now() > deadline) {
        throw new Error(`${view.id}: ${JSON.stringify(result)}`);
      }
      await delay(600);
    }
    const result = await call("scene_render_result", { jobId: job.jobId, response_format: "detailed" });
    const artifact = result.artifacts[0];
    const bytes = await readFile(artifact.path);
    const sha256 = checksum(bytes);
    if (artifact.sha256 && sha256 !== `sha256:${artifact.sha256}`) throw new Error(`Bad render checksum: ${view.id}`);
    if (bytes.readUInt32BE(16) !== settings.width || bytes.readUInt32BE(20) !== settings.height) throw new Error(`Bad image size: ${view.id}`);
    const filename = `model-${view.id}.png`;
    await copyFile(artifact.path, join(output, filename));
    rendered.push({ id: view.id, filename, camera: view.camera, checksum: sha256,
      ...(view.width && { width: view.width, height: view.height }) });
    console.log(JSON.stringify(rendered.at(-1)));
  }
  await saveJson(select.size ? "selected-render-manifest.json" : "render-manifest.json", {
    engineVersion, width: 1344, height: 768, rendered,
  });
} finally {
  child.stdin.end();
  child.kill();
  await stopped;
  messages.close();
  await rm(jobs, { recursive: true, force: true });
}
