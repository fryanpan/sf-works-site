// The convenience map's scroll story in Part 1 (Bryan, 2026-12-07: "Please add a scrolling story here with these
// elements"), through the board's <MapStory> and <MapStep> (content/transportation/safer-streets-whitepaper/
// components/) in a real browser, around the real convenience map. A stand-in for the board, as in
// tests/board-map-story-browser-test.mjs: a doc page with a header and a scrolling column, inside the board's own
// wrappers; the embeds list naming a `site` app door; the door serving the map sandboxed, with a fetch bridge like the
// board's. The steps are tests/fixtures/convenience-part-1-story.mdx, the same block Part 1 carries.
//
// At 1366 by 768, 1180 by 820 and 390 by 844, for each step:
//   - that step is the active one and only its words show (a step with no words shows the map alone);
//   - the grid steps draw the grid of small maps, every tile coloured, framed to the step's district when it names
//     one (steps 4 and 6: District 3, then 10); the one-map steps draw the blocks;
//   - the commute step opens the block's panel on its summary of how its commuters would travel;
// then that the doc snaps once per step, a fast scroll moves one step, previous, next and Exit work, and the map
// covers the screen below the header. With motion on, at 1366: every frame of every step's transition shows data, and
// no step calls setStyle or removes a source or layer; turning on a district fades the rest of the city to grey in the
// district's shape, never a grey rectangle; District 3 to 10 is one move, out and back in, while the words are out; and
// the commute's block is clicked at least 500 ms before the map moves to it. Then the full map's setViewState: a link's view reads back as
// the same link, and a state set writes its link.
//
// Run: node tests/board-convenience-story-browser-test.mjs [--motion]. Needs Playwright's Chromium and the network
// (Scrollama from esm.sh, MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";

const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const story = fs.readFileSync(path.join(SITE, "tests/fixtures/convenience-part-1-story.mdx"), "utf8");
const block = /^<MapStory map="convenience">\n([\s\S]*?)^<\/MapStory>/m.exec(story);
if (!block) throw new Error("the fixture has no <MapStory map=\"convenience\"> block");
const steps = parseSteps(block[1], "convenience-part-1-story.mdx");
const plain = (md) => md.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, "");
const isGrid = (st) => (st.kind || "all") === "all" && (st.overview || "multiples") === "multiples";
// The view a step shows: its own state, or, for a wordless step that is the next step's state less its district, the
// next step's (map-story.mjs's stateOf(): the zoom between two districts made as one move while the words are out).
const canon = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
const viewOf = (i) => {
  const st = steps[i].state, next = steps[i + 1]?.state;
  if (steps[i].md || !next?.district) return st;
  const less = { ...next };
  delete less.district;
  return canon(less) === canon(st) ? next : st;
};

const conv = await import("../src/pages/transportation-convenience-map.mjs");
const DOOR = "/workspaces/test/apps/site";
const BRIDGE = `<script>(function () {
  var own = window.fetch.bind(window);
  window.fetch = function (u, o) {
    var q = new Request(u, o), url = new URL(q.url);
    if (url.host !== location.host) return own(u, o);
    return new Promise(function (ok, no) {
      var c = new MessageChannel();
      parent.postMessage({ cw: "relay", kind: "fetch", url: url.pathname + url.search, method: q.method, headers: [...q.headers], body: null }, "*", [c.port2]);
      c.port1.onmessage = function (e) { var d = e.data; c.port1.close(); if (d.error) return no(new TypeError(d.error)); ok(new Response(d.body, { status: d.status, headers: d.headers })); };
    });
  };
})();</script>`;
const type = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const files = new Map();
const fullPage = await conv.render();
files.set(conv.path + "/", { body: Buffer.from(fullPage.replace("<head>", "<head>" + BRIDGE)), type: "text/html; charset=utf-8" });
for (const pg of await conv.pages()) files.set(pg.path, { body: Buffer.isBuffer(pg.html) ? pg.html : Buffer.from(pg.html), type: type(pg.path) });

const HOST = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html, body { margin: 0; height: 100%; overflow: hidden; font: 16px/1.5 Georgia, serif; }
header { height: 80px; background: #eee; }
.prose { position: absolute; top: 80px; bottom: 0; left: 0; right: 0; overflow-y: auto; padding: 24px 16px; box-sizing: border-box; }
.col { max-width: 1010px; margin: 0 auto; }
.filler { height: 900px; }
</style></head><body><header></header><div class="prose"><div class="col">
<p class="filler">Text above the story.</p>
<div class="mdx-block has-component"><div class="mdx-view"><div class="mdx-live"><div id="host"></div><div class="mdx-live-status" hidden></div></div><button class="mdx-edit" hidden>Edit</button></div></div>
<div class="mdx-block"><code>import MapStory, MapStep</code></div>
<p class="filler">Text below the story.</p>
</div></div>
<script type="module">
import MapStory from "/components/map-story.mjs";
import MapStep from "/components/map-step.mjs";
const steps = ${JSON.stringify(steps.map((s) => ({ state: s.state, md: s.md })))};
const tag = (fn, props, children) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }); return el; };
const kids = steps.map((s) => tag(MapStep, { state: s.state }, s.md ? [document.createTextNode("\\n" + s.md + "\\n")] : []));
document.getElementById("host").replaceWith(tag(MapStory, { map: "convenience" }, kids));
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  const send = (body, t, extra = {}) => { res.writeHead(200, { "content-type": t, ...extra }); res.end(body); };
  if (u === "/workspaces/test/docs/d") return send(HOST, "text/html; charset=utf-8");
  if (u === "/workspaces/test/embeds") return send(JSON.stringify({ embeds: { site: { appDocId: "site", pathTemplate: "{mount}/{block}/" } } }), "application/json");
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return send(fs.readFileSync(path.join(COMPONENTS, m[1])), "text/javascript; charset=utf-8");
  if (u === conv.path + "/") return send(fullPage, "text/html; charset=utf-8");
  if (u.startsWith(conv.path + "/") && files.get(u)) return send(files.get(u).body, files.get(u).type);
  if (u.startsWith(DOOR + "/")) {
    const f = files.get(u.slice(DOOR.length));
    if (f) return send(f.body, f.type, f.type.startsWith("text/html") ? { "content-security-policy": "sandbox allow-scripts" } : {});
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/workspaces/test/docs/d`;

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};
const toStep = (page, i) => page.evaluate((i) => {
  const step = document.querySelectorAll(".ms-step")[i], sc = document.querySelector(".prose");
  sc.scrollTop += step.getBoundingClientRect().top - sc.getBoundingClientRect().top;
}, i);

// What the framed map shows: the grid (every tile coloured, its frame's district) or the one map (its blocks drawn),
// and the panel.
const FRAME_VIEW = async () => {
  const map = document.getElementById("map").sfGL, app = document.getElementById("app");
  const grid = app.classList.contains("multi");
  const tiles = [...document.querySelectorAll("#multi .sm[data-k] canvas:not(.ghost)")].map((cv) => {
    const x = cv.getContext("2d"), d = x.getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4 * 97) if (d[i + 3] > 0 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 30) n++;
    return { n, key: cv.dataset.key || "" };
  });
  let blocks = 0;
  if (!grid && map) {
    await new Promise((ok) => setTimeout(ok, 300));
    await new Promise((ok) => { map.once("idle", ok); map.triggerRepaint(); });
    blocks = map.queryRenderedFeatures({ layers: ["b-fill"] }).length;
  }
  const panel = document.getElementById("panel"), ps = getComputedStyle(panel);
  const mr = document.getElementById("multi").getBoundingClientRect();
  const lowest = Math.max(...[...document.querySelectorAll("#multi .sm[data-k]")].map((t) => t.getBoundingClientRect().bottom));
  return { grid, tiles, blocks, view: window.convenienceMap.getViewState(), panel: ps.display !== "none" && +ps.opacity > 0.5 ? panel.innerHTML : "",
    under: window.CMStory ? window.CMStory.under() : null, faded: window.CMStory ? window.CMStory.faded() : null,
    ctl: (() => { const a = document.querySelector("#modes-w").getBoundingClientRect(), b = document.querySelector("#car-w").getBoundingClientRect(); return a.height > 0 && b.height > 0 && b.bottom <= innerHeight && a.top >= 0 && b.right <= innerWidth; })(),
    cover: (mr.width * mr.height) / (innerWidth * innerHeight), fits: lowest <= innerHeight + 1 };
};

const ONLY_MOTION = process.argv.includes("--motion");
const browser = await chromium.launch();
try {
  for (const [w, h] of ONLY_MOTION ? [] : [[1366, 768], [1180, 820], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelectorAll(".ms-text").length && document.querySelector(".ms-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its text box and frames the map`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-graphic").dataset.shown, null, { timeout: 90000 }).then(() => true, () => false);
    check(loaded, `${w}: the framed map loads its data through the door and draws a step`);
    for (let i = 0; i < steps.length; i++) {
      const before = await page.evaluate(() => document.querySelector(".ms-graphic").dataset.shown);
      await toStep(page, i);
      const st = viewOf(i), n = i + 1;
      // the step has drawn: the map's idle message for it (the commute step's panel waits on the block's rows)
      if (i) await page.waitForFunction((b) => document.querySelector(".ms-graphic").dataset.shown !== b, before, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(500);
      const at = await page.evaluate(() => {
        const showing = [...document.querySelectorAll(".ms-text")].map((t, k) => ({ k, t })).filter(({ t }) => getComputedStyle(t).visibility === "visible" && +getComputedStyle(t).opacity > 0.01);
        const box = document.querySelector(".ms-box");
        return {
          active: [...document.querySelectorAll(".ms-step")].map((s, k) => (s.classList.contains("is-active") ? k : -1)).filter((k) => k >= 0),
          showing: showing.map(({ k }) => k),
          text: showing.length ? showing[0].t.textContent.replace(/\s+/g, " ").trim() : "",
          boxShown: +getComputedStyle(box).opacity > 0.5,
        };
      });
      check(at.active.length === 1 && at.active[0] === i, `${w}: step ${n} is the one marked active (got ${at.active})`);
      if (steps[i].md) check(at.boxShown && at.showing.length === 1 && at.showing[0] === i && at.text.replace(/\s+/g, "") === plain(steps[i].md), `${w}: step ${n} shows only its words: "${at.text.slice(0, 50)}..."`);
      else check(!at.boxShown, `${w}: step ${n} has no words, and shows the map alone`);
      const v = await frame().evaluate(FRAME_VIEW).catch((e) => ({ error: e.message.slice(0, 160) }));
      if (v.error) { check(false, `${w}: step ${n}: the frame answers (${v.error})`); continue; }
      if (isGrid(st)) {
        const d = st.district || 0, coloured = v.tiles.filter((t) => t.n > 0).length;
        check(v.grid && v.tiles.length === 9 && coloured === v.tiles.length, `${w}: step ${n}: the grid of small maps draws, every tile coloured (${coloured} of ${v.tiles.length})`);
        check(v.cover >= 0.65 && v.fits, `${w}: step ${n}: the grid fills the frame beside the left panel and every tile fits on screen (covers ${(v.cover * 100).toFixed(0)}%, ${v.fits ? "all tiles on screen" : "tiles run off the bottom"})`);
        check((v.view.district || 0) === d && v.tiles.every((t) => t.key.split("x")[3] === String(d)), `${w}: step ${n}: the tiles frame ${d ? "District " + d : "all of SF"} (${v.tiles.slice(0, 1).map((t) => t.key)})`);
      } else {
        check(!v.grid && v.blocks > 0, `${w}: step ${n}: the one map draws its blocks (${v.blocks})`);
      }
      if (isGrid(st)) check(v.under === (st.under || 0) / 100 && v.faded === !!st.under, `${w}: step ${n}: the grid's ${st.under ? "blocks at 50% or more are faded" : "blocks show at full colour"} (${v.under}, ${v.faded})`);
      if (st.controls || st.clicks) check(v.ctl, `${w}: step ${n}: the mode and car controls show on screen`); else check(!v.ctl, `${w}: step ${n}: no controls show`);
      if (st.clicks) check((v.view.modes || null) === (st.modes || null) && !!v.view.car === !!st.car, `${w}: step ${n}: without motion, the map shows the state after the clicks (${JSON.stringify(v.view)})`);
      if (st.tour) {
        check(v.view.kind === st.kind && (v.view.district || 0) === (st.district || 0) && v.view.block != null, `${w}: step ${n}: the map shows ${st.kind} from a block in District ${st.district} (${JSON.stringify(v.view)})`);
        check(/class="sumbar"/.test(v.panel) && /Best option/.test(v.panel), `${w}: step ${n}: the block's panel shows its summary of how its commuters would travel`);
      }
    }
    // snapping, one step per fling, previous, next and Exit, and the map's size
    const snap = await page.evaluate(() => {
      const sc = document.querySelector(".prose"), st = [...document.querySelectorAll(".ms-step")], g = document.querySelector(".ms-graphic").getBoundingClientRect();
      return {
        type: getComputedStyle(sc).scrollSnapType,
        points: st.filter((s) => getComputedStyle(s).scrollSnapAlign.includes("start")).length,
        minH: Math.min(...st.map((s) => s.getBoundingClientRect().height)) / sc.clientHeight,
        belowHeader: (g.width * g.height) / (innerWidth * (innerHeight - sc.getBoundingClientRect().top)),
      };
    });
    check(snap.points === steps.length && steps.length >= 7, `${w}: one snap point per step (${snap.points} snap points, ${steps.length} steps)`);
    check(snap.minH >= 0.99, `${w}: each step is at least one height of the view (shortest ${snap.minH.toFixed(2)})`);
    check(snap.belowHeader >= 0.9, `${w}: the map covers at least 90% of the screen below the header (${(snap.belowHeader * 100).toFixed(0)}%)`);
    const where = () => page.evaluate(() => {
      const sc = document.querySelector(".prose"), top = sc.getBoundingClientRect().top, st = [...document.querySelectorAll(".ms-step")];
      return {
        on: st.findIndex((s) => Math.abs(s.getBoundingClientRect().top - top) <= 2),
        active: st.findIndex((s) => s.classList.contains("is-active")),
        belowAt: Math.round([...document.querySelectorAll(".filler")].pop().getBoundingClientRect().top - top),
        mapEnd: Math.round(document.querySelector(".ms-graphic").getBoundingClientRect().bottom - top),
      };
    });
    if (w === 1366) {
      await toStep(page, 1); await page.waitForTimeout(600);
      const stepH = await page.evaluate(() => document.querySelector(".ms-step").getBoundingClientRect().height);
      await page.mouse.move(w / 2, h / 2);
      await page.mouse.wheel(0, Math.round(stepH * 2.5));
      await page.waitForTimeout(1500);
      const land = await where();
      check(land.on === 2 && land.active === 2, `${w}: a fast scroll from step 2 lands on step 3, not past it (landed on ${land.on + 1}, active ${land.active + 1})`);
    }
    await toStep(page, 0); await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelector(".ms-next").click()); await page.waitForTimeout(900);
    let at = await where();
    check(at.on === 1 && at.active === 1, `${w}: next scrolls to step 2 (on ${at.on + 1}, active ${at.active + 1})`);
    await page.evaluate(() => document.querySelector(".ms-prev").click()); await page.waitForTimeout(900);
    at = await where();
    check(at.on === 0 && at.active === 0, `${w}: previous scrolls back to step 1 (on ${at.on + 1}, active ${at.active + 1})`);
    await page.evaluate(() => document.querySelector(".ms-exit").click()); await page.waitForTimeout(900);
    at = await where();
    const left = await page.evaluate(() => { const g = document.querySelector(".ms-graphic").getBoundingClientRect(); return { collapsed: document.querySelector(".ms").classList.contains("is-collapsed"), w: Math.round(g.width), h: Math.round(g.height), opens: document.querySelector(".ms-replay").getClientRects().length > 0 }; });
    check(left.collapsed && left.w <= 280 && left.h >= 60 && left.h <= 160 && left.opens && at.mapEnd > 0 && at.belowAt >= at.mapEnd && at.belowAt <= 0.5 * h, `${w}: Exit leaves a thumbnail of the map with the text after the story just below it (${JSON.stringify(left)}, text at ${at.belowAt}px)`);
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }

  // No blank frame between steps: with motion on, every frame shows data. Each animation frame counts the coloured
  // samples on what is showing: the grid's tiles while the grid is visible, the one map's last drawn frame while it is.
  {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector(".ms-graphic iframe"), null, { timeout: 15000 });
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const ok = await page.waitForFunction(() => document.querySelector(".ms-graphic").dataset.shown, null, { timeout: 90000 }).then(() => true, () => false);
    check(ok, "motion: the framed map draws its first step");
    const frame = page.frames().find((f) => f.url().includes(DOOR + "/"));
    if (ok) {
      await frame.evaluate(() => {
        const map = document.getElementById("map").sfGL, gl = map.painter.context.gl;
        window.__calls = { setStyle: 0, removeSource: 0, removeLayer: 0 };
        for (const k of Object.keys(window.__calls)) { const f = map[k].bind(map); map[k] = (...a) => { window.__calls[k]++; return f(...a); }; }
        let mapN = 0;
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4);
        map.on("render", () => {
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
          let n = 0;
          for (let y = 4; y < H; y += 12) for (let x = 4; x < W; x += 12) { const i = (y * W + x) * 4; if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 30) n++; }
          mapN = n;
        });
        const vis = (el) => { const s = getComputedStyle(el); return s.display !== "none" && s.visibility !== "hidden" && +s.opacity > 0.05; };
        window.__frames = [];
        const tick = () => {
          let n = vis(document.getElementById("map")) ? mapN : 0;
          if (vis(document.getElementById("multi"))) for (const cv of document.querySelectorAll("#multi canvas")) {
            if (!vis(cv) || !cv.width) continue;
            const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
            for (let i = 0; i < d.length; i += 4 * 211) if (d[i + 3] > 0 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 30) n++;
          }
          window.__frames.push(n);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      for (let i = 1; i < steps.length; i++) {
        await frame.evaluate(() => { window.__frames = []; });
        await toStep(page, i);
        await page.waitForTimeout(steps[i].state.tour ? 5200 : 2600);
        const fr = await frame.evaluate(() => window.__frames.slice());
        check(fr.length > 0 && Math.min(...fr) > 0, `motion: step ${i} to ${i + 1}: every frame shows data (${fr.length} frames, fewest coloured samples ${fr.length ? Math.min(...fr) : "none"})`);
      }
      const calls = await frame.evaluate(() => window.__calls);
      check(!calls.setStyle && !calls.removeSource && !calls.removeLayer, `motion: no step calls setStyle, removeSource or removeLayer (${JSON.stringify(calls)})`);
      // the commute step plays its clicks: the panel opens with the summary
      await toStep(page, steps.findIndex((s) => s.state.tour));
      await page.waitForTimeout(5500);
      const panel = await frame.evaluate(() => document.getElementById("panel").innerHTML);
      check(/class="sumbar"/.test(panel), "motion: the commute step's clicks open the block's panel on its summary");

      // The district steps, with motion on. All of SF to District 3: the rest of the city fades to grey in the
      // district's own shape: no canvas carrying the grey is ever smaller than its tile (which shows as a grey
      // rectangle around the district), and the grey's opacity passes through several values rather than appearing in
      // one frame. Then District 3, the wordless step and District 10: one move (one set of zoom layers, out through the
      // city and back in, no frame drawn at the city's framing) while the words are out, and one fade out and in.
      const iD3 = steps.findIndex((s) => s.state.district === 3 && isGrid(s.state)), iD10 = steps.findIndex((s) => s.state.district === 10 && isGrid(s.state));
      await toStep(page, iD3 - 1); await page.waitForTimeout(2600);
      const WATCH = () => {
        const cell = document.querySelector('#multi .sm[data-k="work"] .cw'), cv = cell.querySelector("canvas:not(.ghost)");
        const greyOf = new Map(), w = window.__watch = { keys: [], layers: 0, bad: 0, ops: new Set(), scales: [], fades: [] };
        const hasGrey = (c) => {
          const id = c.classList.contains("ghost") ? c : c.dataset.key;   // the tile's own canvas is redrawn under the same element
          if (!greyOf.has(id)) {
            const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
            let g = false; for (let i = 0; i < d.length && !g; i += 4 * 7) g = d[i + 3] > 250 && d[i] === 0xec && d[i + 1] === 0xec && d[i + 2] === 0xec;
            greyOf.set(id, g);
          }
          return greyOf.get(id);
        };
        new MutationObserver(() => w.keys.push(cv.dataset.key)).observe(cv, { attributes: true, attributeFilter: ["data-key"] });
        // a grey layer's fade is read from its own animation (its keyframes' opacities and duration) rather than from
        // the frames a slow runner happens to paint, which can be two
        new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
          if (!n.classList?.contains("ghost")) return;
          // the zoom's scales come from its animation too: its keyframes' transforms, in order
          if (n.style.zIndex === "1") { w.layers++; n.getAnimations().forEach((an) => an.effect.getKeyframes().forEach((f) => w.scales.push(new DOMMatrix(f.transform).a))); }
          if (n.style.zIndex === "2") n.getAnimations().forEach((an) => {
            const kf = an.effect.getKeyframes().map((f) => f.opacity == null ? null : +f.opacity);
            w.fades.push({ from: kf[0], to: kf[kf.length - 1], ms: +an.effect.getTiming().duration || 0 });
          });
        }))).observe(cell, { childList: true });
        const tick = () => {
          const r = cell.getBoundingClientRect();
          for (const c of cell.querySelectorAll("canvas")) {
            const s = getComputedStyle(c);
            if (s.visibility === "hidden" || +s.opacity < 0.05 || !c.width || !hasGrey(c)) continue;
            const q = c.getBoundingClientRect();
            if (q.left > r.left + 1 || q.top > r.top + 1 || q.right < r.right - 1 || q.bottom < r.bottom - 1) w.bad++;
            if (c.classList.contains("ghost") && +s.opacity > 0.05 && +s.opacity < 0.95) w.ops.add(Math.round(+s.opacity * 20));
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      };
      await frame.evaluate(WATCH);
      await toStep(page, iD3); await page.waitForTimeout(2600);
      let wt = await frame.evaluate(() => ({ bad: window.__watch.bad, ops: window.__watch.ops.size, fades: window.__watch.fades }));
      check(wt.bad === 0, `motion: all of SF to District 3: no canvas carrying the grey is smaller than its tile (${wt.bad} frames with a grey rectangle)`);
      const fadeIn = wt.fades.filter((f) => f.from === 0 && f.to === 1 && f.ms >= 300);
      check(fadeIn.length > 0, `motion: all of SF to District 3: the rest of the city fades to grey over the move (grey layers' opacity ${JSON.stringify(wt.fades)}; ${wt.ops} distinct opacities painted)`);
      await frame.evaluate(WATCH);
      await page.evaluate(() => { const b = document.querySelector(".ms-box"), w = window.__box = { out: 0, in: 0 }; let was = b.classList.contains("is-empty"); new MutationObserver(() => { const now = b.classList.contains("is-empty"); if (now !== was) w[now ? "out" : "in"]++; was = now; }).observe(b, { attributes: true, attributeFilter: ["class"] }); });
      for (let i = iD3 + 1; i <= iD10; i++) { await toStep(page, i); await page.waitForTimeout(2600); }
      wt = await frame.evaluate(() => ({ keys: window.__watch.keys, layers: window.__watch.layers, scales: window.__watch.scales }));
      const box = await page.evaluate(() => window.__box);
      const ds = wt.keys.map((k) => k.split("x")[3]);
      check(ds.length >= 1 && !ds.includes("0") && ds.at(-1) === "10", `motion: District 3 to 10 draws no frame at the city's framing on the way (districts drawn: ${ds.join(", ")})`);
      check(wt.layers === 1, `motion: District 3 to 10 is one move (${wt.layers} zoom layer sets)`);
      const sc = wt.scales;
      // District 10's frame is close to the city's own (its blocks' extent), so the move need not zoom back in much: it
      // zooms out from District 3 to at least District 10's framing
      check(sc.length > 2 && Math.min(...sc) < sc[0] * 0.8 && Math.min(...sc) <= sc.at(-1) + 1e-6, `motion: the move zooms out on the way (scale ${sc.length ? sc[0].toFixed(2) + " → " + Math.min(...sc).toFixed(2) + " → " + sc.at(-1).toFixed(2) : "none"})`);
      check(iD10 === iD3 + 1 ? box.out === 0 : box.out === 1 && box.in === 1, `motion: the words box goes out at most once over District 3 to 10 (out ${box.out}, in ${box.in})`);

      // The commute: one step zooms to District 10's work map with no block, and the next goes straight to a block, with
      // no pointer acting out the clicks (Bryan, 2026-12-09: "unnecessary mouse motion on this one").
      const iTour = steps.findIndex((s) => s.state.tour), pre = steps[iTour - 1].state;
      check(pre.kind === steps[iTour].state.kind && pre.district === steps[iTour].state.district && pre.block == null && !!steps[iTour - 1].md,
        `motion: the step before the commute's block shows District ${pre.district}'s ${pre.kind} map with words and no block (${JSON.stringify(pre)})`);
      await toStep(page, iTour - 1); await page.waitForTimeout(2600);
      await frame.evaluate(() => {
        const w = window.__tour = { block: 0, grid: false };
        const tick = () => {
          if (document.getElementById("app").classList.contains("multi")) w.grid = true;
          if (!w.block && window.convenienceMap.getViewState().block != null) w.block = performance.now();
          if (!w.block) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await toStep(page, iTour); await page.waitForTimeout(5500);
      const tour = await frame.evaluate(() => window.__tour);
      check(tour.block > 0 && !(await frame.evaluate(() => !!document.getElementById("cm-cursor"))), "motion: the commute step picks its block with no pointer drawn");
      // the Personal Circumstances steps: the pointer clicks Bike off, then Bike on and the car switch on (Bryan,
      // 2026-12-09: "show mouse clicking on turning off Biking")
      for (const i of steps.map((s, i) => i).filter((i) => steps[i].state.clicks)) {
        await toStep(page, i); const saw = await frame.waitForFunction(() => document.querySelector(".cm-ptr.on"), null, { timeout: 6000 }).then(() => true, () => false);
        const mid = await frame.evaluate(() => ({ v: window.convenienceMap.getViewState(), ptr: true }));
        await page.waitForTimeout(5000);
        const end = await frame.evaluate(() => ({ v: window.convenienceMap.getViewState(), ptr: !!document.querySelector(".cm-ptr.on") }));
        const st = steps[i].state, same = (v) => (v.modes || null) === (st.modes || null) && !!v.car === !!st.car;
        check(!same(mid.v) && saw && same(end.v) && !end.ptr, `motion: step ${i + 1}: the pointer clicks ${st.clicks.join(", then ")} (${JSON.stringify(mid.v)}, then ${JSON.stringify(end.v)})`);
      }
      check(!tour.grid, "motion: from the District 10 work map, the step goes straight to the block, with no return to the grid");
    }
    await page.close();
  }

  // The full map's one view-state API (window.convenienceMap), which its controls, its URL and the story go through.
  if (!ONLY_MOTION) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const base = `http://127.0.0.1:${server.address().port}${conv.path}/`;
    const LINK = "district=10&modes=muni,bike&kind=work";
    await page.goto(base + "?" + LINK, { waitUntil: "load" });
    const ready = await page.waitForFunction(() => window.convenienceMap && window.__ready, null, { timeout: 90000 }).then(() => true, () => false);
    check(ready, "full map: loads from a link with a view in it");
    const back = await page.evaluate(() => window.convenienceMap.queryFromState(window.convenienceMap.getViewState()).toString());
    check(back === LINK.replace(/,/g, "%2C"), `full map: the link's view reads back as the same link (${back})`);
    const OTHER = "district=3&overview=count";
    const wrote = await page.evaluate((o) => { const c = window.convenienceMap; c.setViewState(c.stateFromQuery(new URLSearchParams(o)), { animate: false }); return location.search.slice(1); }, OTHER);
    check(wrote === OTHER, `full map: setViewState writes the state's link (${wrote})`);
    // the Trip control goes through it too
    const viaControl = await page.evaluate(() => { const k = document.getElementById("kind"); k.value = "work"; k.dispatchEvent(new Event("change")); return window.convenienceMap.getViewState().kind; });
    check(viaControl === "work", `full map: the Trip control sets the view through setViewState (kind ${viaControl})`);
    check(!errors.length, `full map: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
process.exit(failures.length ? 1 : 0);
