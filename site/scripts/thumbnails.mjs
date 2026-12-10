#!/usr/bin/env node
// Render every <ToolGallery> thumbnail from the live chart, map or tool its lightbox opens, so the front page's
// pictures never go stale.
//
//   npm run thumbnails                        (in site/) every thumbnail in every content page
//   node site/scripts/thumbnails.mjs --check  render and check, write nothing
//   node site/scripts/thumbnails.mjs --content <dir>   the pages in another content folder, such as a board doc's own
//
// The config is the doc itself: each <ToolGallery> item in site/content names its `image` (the file beside the doc
// this writes) and its `frame` (the page the lightbox shows, and the page shot here). An optional `shot` is a CSS
// selector to crop to, such as "figure.md-chart" for one chart on a longer page; without it the shot is the top of
// the page at 1100 by 700, trimmed of white margins. A new Part's row is new items in its <ToolGallery>, nothing here.
//
// Each shot fails the run (exit code 1) when the page answers 400 or more (except a figure page this deploy is the
// first to publish, whose committed picture stays: scripts/lib/thumbnail-rules.mjs), throws an uncaught error, never loads,
// or comes out blank (under 1% of pixels away from white). A missing image after the run also fails it.
// A page that takes over two minutes in all (THUMBNAIL_PAGE_TIMEOUT_MS), or a call Chrome never answers, fails it
// at once, naming the page, so the deploy step cannot hang.
//
// Pictures of live maps are not byte-stable from one run to the next (map tiles and anti-aliasing shift a few
// pixels), so a new shot replaces the file only when it differs from the one on disk by more than 1.5% mean
// absolute pixel difference, compared at 240 pixels wide. A run with nothing new changes no file.
//
// Chrome is $CHROME, else the macOS default, else google-chrome on PATH (the CI runners have it), run headless with
// SwiftShader so the WebGL maps draw on a machine with no GPU. The deploy workflow runs this before the build, so
// every deploy ships thumbnails of what sf-works.org shows at that moment.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

import { SITE } from "./lib/repo.mjs";
const { toolGalleryItems } = await import(path.join(SITE, "src", "md-components.mjs"));
const { embedNames } = await import(path.join(SITE, "src", "doc-embeds.mjs"));
const { notYetLive } = await import(path.join(SITE, "scripts", "lib", "thumbnail-rules.mjs"));
const EMBEDS = embedNames();

const args = process.argv.slice(2);
const CHECK_ONLY = args.includes("--check");
const at = args.indexOf("--content");
const CONTENT = at >= 0 ? path.resolve(args[at + 1]) : path.join(SITE, "content");
const WIDTH = 1100;
const HEIGHT = 700;
const TOLERANCE = 0.015;
// One page's whole shot (loading, waiting for the network to go quiet, the screenshot and the image work) has
// PAGE_TIMEOUT to finish; a page that runs over fails the run, naming the page. THUMBNAIL_PAGE_TIMEOUT_MS overrides
// it (the test sets a short one).
const PAGE_TIMEOUT = Number(process.env.THUMBNAIL_PAGE_TIMEOUT_MS) || 120000;
const LOAD_TIMEOUT = Math.min(45000, PAGE_TIMEOUT);
const CALL_TIMEOUT = Math.min(30000, PAGE_TIMEOUT);

// Every item, with the doc it sits beside.
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") || e.name === "node_modules") return [];
    const f = path.join(dir, e.name);
    return e.isDirectory() ? walk(f) : /\.mdx?$/.test(e.name) ? [f] : [];
  });
}
const jobs = [];
for (const doc of walk(CONTENT)) {
  const text = fs.readFileSync(doc, "utf8");
  if (!text.includes("<ToolGallery")) continue;
  for (const it of toolGalleryItems(text, path.relative(CONTENT, doc))) {
    if (!it.frame || !it.image) continue;
    const frame = it.frame.startsWith("/") ? `https://sf-works.org${it.frame}` : it.frame;
    jobs.push({ doc: path.relative(CONTENT, doc), label: it.label, frame, shot: it.shot, file: path.resolve(path.dirname(doc), it.image) });
  }
}
if (!jobs.length) {
  console.log("thumbnails: no <ToolGallery> item with a frame; nothing to render");
  process.exit(0);
}

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (fs.existsSync(mac)) return mac;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try { return execFileSync("which", [name], { encoding: "utf8" }).trim(); } catch {}
  }
  throw new Error("thumbnails: no Chrome found; set CHROME");
}

const port = 9900 + Math.floor(Math.random() * 90);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "thumbnails-chrome-"));
const chrome = spawn(chromePath(), ["--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run",
  "--no-default-browser-check", "--hide-scrollbars", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
process.on("exit", () => { try { chrome.kill(); } catch {} try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {} });

let target;
for (let i = 0; i < 300 && !target; i++) { // 60 s: a busy GitHub runner may need more than 15
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch {}
}
if (!target) { console.error("thumbnails: Chrome did not start"); process.exit(2); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0;
const pending = new Map();
const listeners = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) for (const l of listeners) l(m);
};
// Every call to Chrome has a deadline: a call Chrome never answers fails the run instead of hanging it.
const send = (method, params = {}, ms = CALL_TIMEOUT) => new Promise((r, j) => {
  const id = ++seq;
  const t = setTimeout(() => { pending.delete(id); j(new Error(`Chrome did not answer ${method} within ${ms / 1000} s`)); }, ms);
  pending.set(id, (m) => { clearTimeout(t); r(m); });
  ws.send(JSON.stringify({ id, method, params }));
});
// Resolves on the next event `test` accepts, or with false after `ms`; the listener is removed either way.
const nextEvent = (test, ms) => new Promise((r) => {
  const l = (m) => { if (test(m)) done(true); };
  const t = setTimeout(() => done(false), ms);
  const done = (v) => { clearTimeout(t); const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); r(v); };
  listeners.push(l);
});
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(`in page: ${r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text}`);
  return r.result?.result?.value;
};
await send("Page.enable");
await send("Runtime.enable");
await send("Network.enable");
await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false });

let problems = [];
let docStatus = 0;   // the frame's own document's HTTP status
let inflight = 0;
listeners.push((m) => {
  const p = m.params;
  if (m.method === "Runtime.exceptionThrown") problems.push(`uncaught: ${(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).split("\n")[0]}`);
  else if (m.method === "Network.responseReceived" && p.type === "Document" && p.response.status >= 400) { docStatus = docStatus || p.response.status; problems.push(`HTTP ${p.response.status}: ${p.response.url}`); }
  else if (m.method === "Network.requestWillBeSent") inflight++;
  else if (m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") inflight = Math.max(0, inflight - 1);
});

async function load(url) {
  inflight = 0;
  const loaded = nextEvent((m) => m.method === "Page.loadEventFired", LOAD_TIMEOUT);
  await send("Page.navigate", { url });
  const ok = await loaded;
  // Then wait for the network to go quiet (map tiles), at most 20 s, and let the drawing finish.
  for (let quiet = 0, i = 0; quiet < 4 && i < 80; i++) { await sleep(250); quiet = inflight === 0 ? quiet + 1 : 0; }
  await sleep(2500);
  return ok;
}

// Leave a page for about:blank and wait until the blank page has loaded. Navigating again before that commits can
// leave Chrome never answering the next Page.navigate: the deploy of 2026-12-08 hung for hours that way, on the page
// after one it had kept without shooting.
async function blank() {
  const loaded = nextEvent((m) => m.method === "Page.loadEventFired" || m.method === "Page.frameStoppedLoading", 10000);
  await send("Page.navigate", { url: "about:blank" });
  await loaded;
}

// The image work runs in a blank page: crop, trim white margins, check it is not blank, compare it to the file on
// disk, and encode it as WebP.
const PROCESS = (png, clip, old) => `(async () => {
  const img = (src) => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => j(new Error("image did not decode")); i.src = src; });
  const shot = await img("data:image/png;base64,${png}");
  const c = document.createElement("canvas");
  const clip = ${JSON.stringify(clip)};
  let [x0, y0, w0, h0] = (clip ? [clip.x * 2, clip.y * 2, clip.width * 2, clip.height * 2] : [0, 0, shot.width, shot.height]).map(Math.round);
  c.width = w0; c.height = h0;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, w0, h0);
  g.drawImage(shot, x0, y0, w0, h0, 0, 0, w0, h0);
  const d = g.getImageData(0, 0, w0, h0).data;
  let minX = w0, minY = h0, maxX = -1, maxY = -1, ink = 0;
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) {
    const k = (y * w0 + x) * 4;
    if (d[k] < 245 || d[k + 1] < 245 || d[k + 2] < 245) { ink++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  const inkShare = ink / (w0 * h0);
  if (maxX < 0) return { inkShare: 0 };
  const pad = 32;
  const tx = Math.max(0, minX - pad), ty = Math.max(0, minY - pad);
  const tw = Math.min(w0, maxX + pad) - tx, th = Math.min(h0, maxY + pad) - ty;
  // At most 1400 pixels wide: sharp in the lightbox, small in the repo.
  const k = Math.min(1, 1400 / tw);
  const out = document.createElement("canvas");
  out.width = Math.round(tw * k); out.height = Math.round(th * k);
  out.getContext("2d").drawImage(c, tx, ty, tw, th, 0, 0, out.width, out.height);
  const webp = out.toDataURL("image/webp", 0.88).split(",")[1];
  let diff = null;
  ${old ? `{
    const prev = await img("data:image/webp;base64,${old}");
    const W = 240, H = Math.round(240 * out.height / out.width);
    const pix = (src) => { const k = document.createElement("canvas"); k.width = W; k.height = H; const kg = k.getContext("2d"); kg.drawImage(src, 0, 0, W, H); return kg.getImageData(0, 0, W, H).data; };
    // Both sides as encoded, so the same picture reads as no change.
    const a = pix(await img("data:image/webp;base64," + webp)), b = pix(prev);
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    diff = sum / (a.length / 4 * 3 * 255) + (Math.abs(prev.width / prev.height - out.width / out.height) > 0.02 ? 1 : 0);
  }` : ""}
  return { inkShare, webp, diff, size: [out.width, out.height] };
})()`;

let failed = 0;
let written = 0;
async function shoot(j) {
  problems = [];
  docStatus = 0;
  const ok = await load(j.frame);
  if (!ok) problems.push("the page never finished loading");
  let clip = null;
  if (j.shot) {
    clip = await ev(`(() => { const e = document.querySelector(${JSON.stringify(j.shot)}); if (!e) return null; e.scrollIntoView({ block: "start" }); const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(r.width, ${WIDTH}), height: Math.min(r.height, ${HEIGHT}) }; })()`);
    if (!clip) problems.push(`no element matches shot ${j.shot}`);
    await sleep(400);
  }
  // A figure page this deploy is the first to publish answers 404 on sf-works.org until it lands: keep the
  // committed picture (scripts/lib/thumbnail-rules.mjs). The next deploy shoots it from the live page.
  if (notYetLive(j.frame, docStatus, { embeds: EMBEDS, imageExists: fs.existsSync(j.file) })) {
    console.log(`thumbnails: ${j.label} (${j.frame}) is not on sf-works.org yet; kept ${path.relative(CONTENT, j.file)}`);
    await blank();
    return;
  }
  const shot = await send("Page.captureScreenshot", { format: "png" });
  await blank();
  const old = fs.existsSync(j.file) && j.file.endsWith(".webp") ? fs.readFileSync(j.file).toString("base64") : null;
  const r = await ev(PROCESS(shot.result.data, clip, old));
  if (r.inkShare < 0.01) problems.push(`blank: ${(r.inkShare * 100).toFixed(2)}% of pixels away from white`);
  const name = path.relative(CONTENT, j.file);
  if (problems.length) {
    failed++;
    console.error(`thumbnails: ${j.label} (${j.frame}) FAILED\n  ${problems.join("\n  ")}`);
    return;
  }
  const changed = r.diff === null || r.diff > TOLERANCE;
  if (changed && !CHECK_ONLY) {
    fs.mkdirSync(path.dirname(j.file), { recursive: true });
    fs.writeFileSync(j.file, Buffer.from(r.webp, "base64"));
    written++;
  }
  console.log(`thumbnails: ${j.label} -> ${name} ${r.size.join("x")}, ${(r.inkShare * 100).toFixed(0)}% ink, ${r.diff === null ? "new" : `${(r.diff * 100).toFixed(2)}% different`}${changed ? (CHECK_ONLY ? " (would write)" : " (written)") : " (kept)"}`);
}
for (const j of jobs) {
  let timer;
  const overtime = new Promise((r) => { timer = setTimeout(() => r("overtime"), PAGE_TIMEOUT); });
  const result = await Promise.race([shoot(j).then(() => "done", (e) => e), overtime]);
  clearTimeout(timer);
  if (result === "overtime") {
    // Chrome may be stuck on the page, so stop here rather than shoot the rest through it.
    console.error(`thumbnails: ${j.label} (${j.frame}) FAILED\n  did not finish within ${PAGE_TIMEOUT / 1000} s`);
    process.exit(1);
  }
  if (result instanceof Error) {
    console.error(`thumbnails: ${j.label} (${j.frame}) FAILED\n  ${result.message}`);
    process.exit(1);
  }
}
for (const j of jobs) if (!CHECK_ONLY && !fs.existsSync(j.file)) { failed++; console.error(`thumbnails: ${path.relative(CONTENT, j.file)} is missing`); }
console.log(`thumbnails: ${jobs.length} checked, ${written} written, ${failed} failed`);
process.exit(failed ? 1 : 0);
