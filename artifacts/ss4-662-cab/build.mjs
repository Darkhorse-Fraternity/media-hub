// Build artifacts only: PNG views, GLB, and importable workbench JSON.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { copyFile, writeFile, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { recipe, views, scene } from "./model.mjs";

const output = dirname(fileURLToPath(import.meta.url));
const root = dirname(dirname(output));
const require = createRequire(join(root, "apps/media-hub/package.json"));
const cli = join(dirname(require.resolve("@codepawlhq/crucible/package.json")), "bin/crucible-mcp.mjs");
const browser = process.env.MEDIA_HUB_PREVIS_BROWSER || join(homedir(), "Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell");
const child = spawn(process.execPath, [cli, "--backend", "cpu", "--memory", "384", "--jobs", join(output, "engine-jobs"), "--browser", browser], {
  env: { ...process.env, CI: "1", NO_UPDATE_NOTIFIER: "1", SIXTYSEVENJS_NO_UPDATE_CHECK: "1" },
  stdio: ["pipe", "pipe", "pipe"],
});
let sequence = 0;
let stderr = "";
const pending = new Map();
const wire = createInterface({ input: child.stdout });
child.stderr.on("data", (data) => { stderr = (stderr + data).slice(-6000); });
const fail = (error) => {
  for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
  pending.clear();
};
child.once("error", fail);
child.once("exit", () => fail(new Error(`Crucible exited: ${stderr}`)));
child.stdin.on("error", fail);
wire.on("line", (line) => {
  let reply;
  try { reply = JSON.parse(line); } catch { return; }
  const entry = pending.get(reply.id);
  if (!entry) return;
  pending.delete(reply.id);
  clearTimeout(entry.timer);
  if (reply.error) entry.reject(new Error(JSON.stringify(reply.error)));
  else entry.resolve(reply.result);
});
const request = (method, params) => new Promise((resolve, reject) => {
  const id = ++sequence;
  const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}; ${stderr}`)); }, 90000);
  pending.set(id, { resolve, reject, timer });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
});
const call = async (name, args) => {
  const reply = await request("tools/call", { name, arguments: args });
  if (reply.isError) throw new Error(JSON.stringify(reply));
  return reply.structuredContent ?? JSON.parse(reply.content.find((item) => item.type === "text").text);
};
const saveJson = (name, value) => writeFile(join(output, name), JSON.stringify(value, null, 2) + "\n");

try {
  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "ss4-cab-builder", version: "1.0.0" } });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  await saveJson("create-scene.json", scene);
  await saveJson("scene-source.json", { engineVersion: "0.20.0", schemaVersion: 1, recipe, views });
  const outputs = [];
  for (const view of views) {
    const session = await call("scene_create", { recipe: { ...recipe, camera: view.camera } });
    console.log(JSON.stringify({ view: view.id, session: session.sessionId, nodes: recipe.nodes.length }));
    if (view.id === "reference") {
      const exported = await call("scene_export_glb", { sessionId: session.sessionId });
      console.log(JSON.stringify({ export: exported }));
      await copyFile(exported.path, join(output, "ss4-662-cab.glb"));
      const template = await readFile(join(output, "viewer-template.html"), "utf8");
      const encoded = (await readFile(exported.path)).toString("base64");
      await writeFile(join(output, "viewer.html"), template.replace("__GLB_BASE64__", encoded));
      outputs.push({ type: "glb", ...exported, savedAs: "ss4-662-cab.glb" });
    }
    const job = await call("scene_render_submit", { sessionId: session.sessionId, expectedRevision: session.revision, settings: { kind: "image", width: 1600, height: 1000 } });
    const deadline = Date.now() + 120000;
    for (;;) {
      if (Date.now() > deadline) throw new Error(`Render deadline exceeded: ${view.id}`);
      const status = await call("scene_render_status", { jobId: job.jobId });
      if (status.state === "completed") break;
      if (["failed", "canceled", "interrupted"].includes(status.state)) throw new Error(JSON.stringify(status));
      await delay(400);
    }
    const result = await call("scene_render_result", { jobId: job.jobId, response_format: "detailed" });
    const name = `model-${view.id}.png`;
    await copyFile(result.artifacts[0].path, join(output, name));
    outputs.push({ view, savedAs: name, ...result });
    console.log(JSON.stringify({ rendered: name, bytes: result.artifacts[0].bytes }));
  }
  await saveJson("build-manifest.json", { builtAt: new Date().toISOString(), engineVersion: "0.20.0", backend: "cpu", nodes: recipe.nodes.length, outputs });
} finally {
  child.stdin.end();
  await delay(1500);
  child.kill("SIGKILL");
  wire.close();
}
