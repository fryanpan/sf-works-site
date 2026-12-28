#!/usr/bin/env node
// The story map's Open Interactive Map button opens the full map on exactly the step's map (Bryan, 2026-12-16: "can
// you make sure that clicking the button goes to exactly the same map in the full map app?"). For every page with the
// button, through the dev server's renderer at 1366 x 768, at each step of each story:
//   - once the step has drawn, the button carries the map's own address for it (data-live="1": the frame's, or the
//     inline map's, state as the full map writes its address, with the camera as drawn);
//   - clicking it (on the sampled steps: the first, the middle and the last of each story) opens the full map in a new
//     tab, which loads with the same state: the full map rewrites its own address from what it shows, and every key the
//     button gave (layer, measure, filters, area, selection) comes back with the same value and no other key is added;
//   - and with the same camera: its center within 40 px at the step's zoom, and its zoom within 0.15, of the story's
//     map as the step drew it.
//
//   node tests/open-map-same-view-browser-test.mjs [--shard k/n] [--all] [--shots <dir>]
//     --shard k/n  every nth story from the kth, counted over all the pages; --all opens the full map at every step;
//                  --shots writes the story's map and the full map side by side for each opened step
//
// Needs Playwright's Chromium and the network, for MapLibre and the basemap.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parseHTML } from "linkedom";
import { chromium } from "playwright";

const arg = (k) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : null);
const SHOTS = arg("--shots"), ALL = process.argv.includes("--all");
const [shardK, shardN] = (arg("--shard") || "1/1").split("/").map(Number);
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
process.env.SITE_SHOW_HIDDEN = "1";

// The pages with the button: every markdown page whose stories have a full map. `mine` is this shard's stories on it:
// they are dealt out story by story, since one page can hold five stories and another one.
const { mdPages, renderPage } = await import("../src/md-pages.mjs");
let dealt = 0;
const PAGES = mdPages().map((p) => ({ url: p.path.replace(/\/?$/, "/"), html: renderPage(p, { feedbackOn: false }) }))
  .filter((p) => /<a class="open-map/.test(p.html)).sort((a, b) => (a.url < b.url ? -1 : 1))
  .map(({ url, html }) => {
    const total = parseHTML(html).document.querySelectorAll(".sm-story").length;
    return { url, total, mine: new Set([...Array(total).keys()].filter(() => dealt++ % shardN === shardK - 1)) };
  }).filter((p) => p.mine.size);

const devRender = await import("../scripts/dev-render.mjs");
const site = http.createServer(async (req, res) => {
  const r = await devRender.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h);
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const ORIGIN = `http://127.0.0.1:${site.address().port}`;

let failures = 0, passes = 0;
const check = (ok, what) => { if (ok) passes++; else { failures++; console.log(`  FAIL ${what}`); } };

// A view's keys: the query, or a fragment that carries state. The camera keys are compared as a camera, not as text.
const CAMERA = new Set(["lat", "lng", "z", "v", "at", "bounds"]);
const NOISE = new Set(["noreload", "cw-frame", "cw-embed"]);
function keys(href) {
  const u = new URL(href, ORIGIN), out = {};
  for (const part of [u.search.slice(1), u.hash.includes("=") ? u.hash.slice(1) : ""]) {
    for (const [k, v] of new URLSearchParams(part)) if (!CAMERA.has(k) && !NOISE.has(k)) out[k] = v;
  }
  return out;
}
// The camera of the biggest map on screen in a document (sfMap.create puts it on its element as sfGL).
const CAMERA_OF = () => {
  const els = [...document.querySelectorAll(".maplibregl-map")].filter((e) => e.sfGL && e.offsetWidth > 0)
    .sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight);
  const m = els[0] && els[0].sfGL;
  if (!m) return null;
  const c = m.getCenter();
  return { lng: c.lng, lat: c.lat, z: m.getZoom(), moving: m.isMoving(), loaded: m.loaded() };
};
// The story's map: in its frame, or inline on the page.
async function storyCamera(page, si) {
  const iframe = await (await page.$$(".sm-story"))[si].$("iframe");
  const cf = iframe && (await iframe.contentFrame());
  return cf ? cf.evaluate(`(${CAMERA_OF})()`) : page.evaluate(`(${CAMERA_OF})()`);
}
// Pixels between two centers at zoom z (Web Mercator, 512 px tiles as MapLibre draws them).
function px(a, b, z) {
  const s = 512 * 2 ** z, y = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return Math.hypot(((a.lng - b.lng) / 360) * s, ((y(a.lat) - y(b.lat)) / (2 * Math.PI)) * s);
}

// Go to a step as a reader stops there; wait for the map to say it has drawn it and for the button's live address.
// The stories whose map is on the page itself (the Street Safety map without a frame) count their steps across the
// whole page, so their step i is offset by the steps of the inline stories above. A step the page was still settling
// under is stopped at again, as a reader would scroll back to it.
async function goTo(page, si, i) {
  for (let tries = 0; tries < 2; tries++) {
    const live = await page.evaluate(([si, i]) => {
      const all = [...document.querySelectorAll(".sm-story")], box = all[si], a = box.querySelector("a.open-map");
      // the button's data-live goes to "0" as the story moves to a new stop (a.sfStop, the stop's state) and to "1"
      // once the map has drawn it
      if (a && a.getAttribute("data-live") === "1" && box.sfAt === i) return true;
      const inline = (b) => !b.querySelector("iframe") && !b.querySelector(".fl-panel");
      const at = inline(box) ? all.slice(0, si).filter(inline).reduce((n, b) => n + b.querySelectorAll(".sm-step").length, 0) + i : i;
      box.sfWas = a ? a.sfStop : null;
      box.sfAt = i;
      box.sfStep(at);
      return false;
    }, [si, i]);
    if (live) break;
    // the story moves to the step's stop (none to move to when it is already there), then the map draws it; the first
    // step waits on the map's first load as well
    await page.waitForFunction((si) => { const b = document.querySelectorAll(".sm-story")[si], a = b.querySelector("a.open-map"); return !a || a.sfStop !== b.sfWas; }, si, { timeout: 3000 }).catch(() => {});
    await page.waitForFunction((si) => { const a = document.querySelectorAll(".sm-story")[si].querySelector("a.open-map"); return !a || a.hidden || a.getAttribute("data-live") === "1"; }, si, { timeout: i ? 15000 : 40000 }).catch(() => {});
  }
  await page.waitForTimeout(600);
}
// Wait for a full map to settle: its map still and loaded, and its own address unchanged for 1.5 s.
async function settled(page) {
  let last = "", since = Date.now();
  for (const t0 = Date.now(); Date.now() - t0 < 30000; ) {
    await page.waitForTimeout(250);
    const cam = await page.evaluate(`(${CAMERA_OF})()`).catch(() => null);
    const url = page.url();
    if (url !== last || !cam || cam.moving || !cam.loaded) { last = url; since = Date.now(); continue; }
    if (Date.now() - since > 1500) return cam;
  }
  return page.evaluate(`(${CAMERA_OF})()`).catch(() => null);
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
let opened = 0, steps = 0;
try {
  for (const { url, total, mine } of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(ORIGIN + url, { waitUntil: "load" });
    const stories = await page.evaluate(() => [...document.querySelectorAll(".sm-story")].map((b) => ({
      button: !!b.querySelector("a.open-map"), n: b.querySelectorAll(".fl-panel").length || b.querySelectorAll(".sm-step").length })));
    check(stories.length === total, `${url}: the page has the ${total} stories the shards were dealt (${stories.length})`);
    await page.waitForTimeout(1500);
    for (const [si, s] of stories.entries()) {
      if (!s.button || !mine.has(si)) continue;
      await page.waitForFunction((si) => !!document.querySelectorAll(".sm-story")[si].sfStep, si, { timeout: 40000 });
      const sample = new Set(ALL ? [...Array(s.n).keys()] : [0, Math.floor(s.n / 2), s.n - 1]);
      for (let i = 0; i < s.n; i++) {
        await goTo(page, si, i);
        const tag = `${url} story ${si + 1} step ${i + 1}`;
        const b = await page.evaluate((si) => { const a = document.querySelectorAll(".sm-story")[si].querySelector("a.open-map"); return { hidden: a.hidden, live: a.getAttribute("data-live"), href: a.href }; }, si);
        if (b.hidden) continue;   // a slide over the map, or a step that leaves the button out
        steps++;
        check(b.live === "1", `${tag}: the button carries the map's own address for the step as drawn (${b.href.replace(ORIGIN, "")})`);
        if (!sample.has(i)) continue;
        const story = await storyCamera(page, si);
        // click it, as a reader does: the full map in a new tab
        const [app] = await Promise.all([ctx.waitForEvent("page", { timeout: 15000 }), page.evaluate((si) => document.querySelectorAll(".sm-story")[si].querySelector("a.open-map").click(), si)]);
        opened++;
        await app.waitForLoadState("load");
        const cam = await settled(app);
        const want = keys(b.href), got = keys(app.url());
        const diff = [...new Set([...Object.keys(want), ...Object.keys(got)])].filter((k) => want[k] !== got[k]).map((k) => `${k}: ${want[k] ?? "-"} -> ${got[k] ?? "-"}`);
        check(!diff.length, `${tag}: the full map opens with the step's layer, filters and selection${diff.length ? " (" + diff.join("; ") + ")" : ""}`);
        if (story && cam) {
          const d = px(story, cam, story.z), dz = Math.abs(story.z - cam.z);
          check(d <= 40 && dz <= 0.15, `${tag}: and the step's camera (story ${story.lng.toFixed(4)},${story.lat.toFixed(4)} z${story.z.toFixed(2)}; full map ${cam.lng.toFixed(4)},${cam.lat.toFixed(4)} z${cam.z.toFixed(2)}: ${Math.round(d)} px, ${dz.toFixed(2)} zoom apart)`);
        } else check(false, `${tag}: both maps have a camera to compare (story ${!!story}, full map ${!!cam})`);
        if (SHOTS) {
          const slug = `${url.split("/").filter(Boolean).pop()}-s${si + 1}-p${i + 1}`;
          await page.screenshot({ path: path.join(SHOTS, `${slug}-story.png`) });
          await app.screenshot({ path: path.join(SHOTS, `${slug}-app.png`) });
        }
        await app.close();
      }
    }
    check(!errors.length, `${url}: no script errors${errors.length ? ": " + errors.slice(0, 2).join("; ") : ""}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  site.close();
}
console.log(`open-map-same-view: ${PAGES.length} pages, ${steps} steps, ${opened} opened in the full map: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
