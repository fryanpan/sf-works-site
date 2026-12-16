// The convenience map's scroll story in Part 1 (Bryan, 2026-12-07: "Please add a scrolling story here with these
// elements"), through the board's <MapStory> and <MapStep> (content/transportation/safer-streets-whitepaper/
// components/) in a real browser, around the real convenience map. The story is the <MapStory map="convenience"> block
// in content/transportation/safer-streets-whitepaper/part-1/convenience.mdx, drawn in a stand-in board doc
// (tests/board-flow-story.mjs): a header and a scrolling column inside the board's own wrappers, the embeds list naming
// a `site` app door, and the door serving the map sandboxed, with a fetch bridge like the board's.
//
// The story's words scroll up over the map (flow-story.mjs; Bryan, 2026-12-11: "Have each panel scroll into view from
// the bottom. No more snapping", "Lose the next/prev buttons. Add a fixed 'Exit' button that skips over the whole
// story", "lose the titles on each text panel"). A step's words are one panel, and each part a "[2]" mark starts is
// another.
//
// At 1366 by 768, 1180 by 820 and 390 by 844, with reduced motion:
//   - the story has one panel per part, each with its words and no title;
//   - each panel, scrolled to: it is the only one on screen, whole, with Skip to End on screen too; the map's frame gets
//     the panel's state; the grid steps draw the grid of small maps, every tile coloured, framed to the step's district
//     when it names one; the one-map steps draw the blocks; the commute step opens the block's panel on its summary of
//     how its commuters would travel; the controls show only where the step asks for them; the map is pinned and fills
//     the column, and nothing is wider than the screen;
//   - Skip to End leaves a thumbnail of the map with the text after the story just below it, and its button opens the
//     story again from the start.
// With motion on, at 1366: every frame of every panel's transition shows data, and no step calls setStyle or removes a
// source or layer; turning on a district fades the rest of the city to grey in the district's shape, never a grey
// rectangle; District 3 to 10 is one move, out and back in; the commute's block is picked with no pointer drawn; and the
// Personal Circumstances clicks are acted out. Then the full map's setViewState: a link's view reads back as the same
// link, and a state set writes its link.
//
// Run: node tests/board-convenience-story-browser-test.mjs [--motion]. Needs Playwright's Chromium and the network
// (MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { storyBlocks, panelsOf, boardHost, WHERE, LISTEN, ARRIVED, skipToEnd } from "./board-flow-story.mjs";

const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const blocks = storyBlocks("content/transportation/safer-streets-whitepaper/part-1/convenience.mdx", "convenience");
if (blocks.length !== 1) throw new Error(`part-1/convenience.mdx has ${blocks.length} <MapStory map="convenience"> blocks, not 1`);
const PANELS = panelsOf(blocks[0]);
const isGrid = (st) => (st.kind || "all") === "all" && (st.overview || "multiples") === "multiples";
const label = (i) => `panel ${i + 1} (step ${PANELS[i].step + 1}${PANELS[i].beat > 1 ? ", part " + PANELS[i].beat : ""})`;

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
const HOST = boardHost("convenience", blocks[0]);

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
// Panel i in the middle of the screen, as a reader reads it.
// On a phone a part taller than a third of the screen is split at its paragraphs into boxes that follow one another
// (flow-story.mjs phoneSplit; Bryan, 2026-12-14), so a part's boxes are found by their words: DOMI[i] is part i's first.
let DOMI = null;
const toPanel = (page, i) => page.evaluate((i) => document.querySelector(".ms-flow").sfStep(i), DOMI ? DOMI[i] : i);
const bare = (t) => t.replace(/\s+/g, "");
const frameOf = (page) => page.frames().find((f) => f.url().includes(DOOR + "/"));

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
  const tb = [...document.querySelectorAll("#multi .sm[data-k]")].map((t) => t.getBoundingClientRect());
  const lowest = Math.max(...tb.map((b) => b.bottom)), highest = Math.min(...tb.map((b) => b.top));
  return { grid, tiles, blocks, view: window.convenienceMap.getViewState(), panel: ps.display !== "none" && +ps.opacity > 0.5 ? panel.innerHTML : "",
    under: window.CMStory ? window.CMStory.under() : null, faded: window.CMStory ? window.CMStory.faded() : null,
    ctl: (() => { const a = document.querySelector("#modes-w").getBoundingClientRect(), b = document.querySelector("#car-w").getBoundingClientRect(); return a.height > 0 && b.height > 0 && b.bottom <= innerHeight && a.top >= 0 && b.right <= innerWidth; })(),
    cover: (mr.width * mr.height) / (innerWidth * innerHeight), tall: tb.length ? (lowest - highest) / innerHeight : 0, fits: lowest <= innerHeight + 1 };
};

const ONLY_MOTION = process.argv.includes("--motion");
const browser = await chromium.launch();
try {
  for (const [w, h] of ONLY_MOTION ? [] : [[1366, 768], [1180, 820], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    await page.addInitScript(LISTEN, "sfworks:cm-state");
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelector(".ms-flow .fl-panel") && document.querySelector(".ms-flow .fl-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its panels and frames the map`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const texts = await page.evaluate(() => [...document.querySelectorAll(".ms-flow .fl-panel")].map((p) => p.textContent.replace(/\s+/g, " ").trim()));
    DOMI = [];
    let k = 0;
    const joined = PANELS.map((p) => { DOMI.push(k); let t = texts[k++] || ""; while (k < texts.length && bare(t) !== bare(p.text) && bare(p.text).startsWith(bare(t))) t += " " + texts[k++]; return t; });
    const wrong = PANELS.map((p, i) => (bare(joined[i]) === bare(p.text) ? null : `${label(i)}: "${joined[i].slice(0, 40)}"`)).filter(Boolean);
    check(k === texts.length && !wrong.length, `${w}: each part's words in its panel (or, on a phone, its run of panels), with no title (${texts.length} panels for ${PANELS.length} parts${wrong.length ? "; " + wrong.join("; ") : ""})`);
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms-flow").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown, null, { timeout: 90000 }).then(() => true, () => false);
    check(loaded, `${w}: the framed map loads its data through the door and draws a step`);
    for (let i = 0; i < PANELS.length; i++) {
      const st = PANELS[i].state, n = label(i);
      const before = await page.evaluate(() => document.querySelector(".ms-flow").sfShown);
      await toPanel(page, i);
      // the panel's state reaches the map, and the map says it has drawn it (the commute step's panel waits on the block's rows)
      const arrived = await frameOf(page).waitForFunction(ARRIVED, st, { timeout: 15000 }).then(() => true, () => false);
      if (i) await page.waitForFunction((b) => document.querySelector(".ms-flow").sfShown !== b, before, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(500);
      const sent = await frameOf(page).evaluate(() => (window.__states || []).slice(-1)[0]);
      check(arrived, `${w}: ${n}: the map gets the panel's state (${JSON.stringify(sent)})`);
      const at = await page.evaluate(WHERE);
      check(at.showing.length === 1 && at.showing[0] === DOMI[i], `${w}: ${n}: only its panel is on screen (${at.showing} of ${at.panels})`);
      check(!!at.text && bare(PANELS[i].text).startsWith(bare(at.text)), `${w}: ${n} shows its words: "${at.text.slice(0, 50)}..."`);
      check(!!at.box && at.box.top >= at.view.top - 1 && at.box.bottom <= at.view.bottom + 1 && at.box.left >= 0 && at.box.right <= at.vw, `${w}: ${n}: its panel is whole on screen`);
      check(at.exit.top >= at.view.top && at.exit.right <= at.vw && at.exit.bottom - at.exit.top >= 44, `${w}: ${n}: Skip to End stays on screen`);
      check(Math.abs(at.graphic.top - at.view.top) <= 2 && Math.abs(at.graphic.bottom - at.view.bottom) <= 2, `${w}: ${n}: the map is pinned and fills the column`);
      check(at.scrollWidth <= at.vw, `${w}: ${n}: nothing is wider than the screen`);
      const v = await frameOf(page).evaluate(FRAME_VIEW).catch((e) => ({ error: e.message.slice(0, 160) }));
      if (v.error) { check(false, `${w}: ${n}: the frame answers (${v.error})`); continue; }
      if (isGrid(st)) {
        const d = st.district || 0, coloured = v.tiles.filter((t) => t.n > 0).length;
        check(v.grid && v.tiles.length === 9 && coloured === v.tiles.length, `${w}: ${n}: the grid of small maps draws, every tile coloured (${coloured} of ${v.tiles.length})`);
        // fills the frame: two thirds of it, or, where the screen's height binds (1180 by 820 beside the words), 90% of its height
        check((v.cover >= 0.65 || v.tall >= 0.9) && v.fits, `${w}: ${n}: the grid fills the frame and every tile fits on screen (covers ${(v.cover * 100).toFixed(0)}%, ${(v.tall * 100).toFixed(0)}% of its height, ${v.fits ? "all tiles on screen" : "tiles run off the bottom"})`);
        check((v.view.district || 0) === d && v.tiles.every((t) => t.key.split("x")[3] === String(d)), `${w}: ${n}: the tiles frame ${d ? "District " + d : "all of SF"} (${v.tiles.slice(0, 1).map((t) => t.key)})`);
        // a step may fade the blocks at or over a share (under) or under one (over: the "in blue" step's 75%)
        check(v.under === (st.under || 0) / 100 && v.faded === !!(st.under || st.over), `${w}: ${n}: the grid's ${st.under ? "blocks at " + st.under + "% or more are faded" : st.over ? "blocks under " + st.over + "% are faded" : "blocks show at full colour"} (${v.under}, ${v.faded})`);
      } else {
        check(!v.grid && v.blocks > 0, `${w}: ${n}: the one map draws its blocks (${v.blocks})`);
      }
      if (st.controls || st.clicks) check(v.ctl, `${w}: ${n}: the mode and car controls show on screen`); else check(!v.ctl, `${w}: ${n}: no controls show`);
      if (st.clicks) check((v.view.modes || null) === (st.modes || null) && !!v.view.car === !!st.car, `${w}: ${n}: without motion, the map shows the state after the clicks (${JSON.stringify(v.view)})`);
      if (st.tour) {
        check(v.view.kind === st.kind && (v.view.district || 0) === (st.district || 0) && v.view.block != null, `${w}: ${n}: the map shows ${st.kind} from a block in District ${st.district} (${JSON.stringify(v.view)})`);
        check(/class="sumbar"/.test(v.panel) && /Best option/.test(v.panel), `${w}: ${n}: the block's panel shows its summary of how its commuters would travel`);
      }
    }
    // Skip to End leaves a thumbnail of the map with the text after the story just below it, and its button opens it again.
    const { left, again } = await skipToEnd(page);
    check(left.w <= 280 && left.h >= 60 && left.h <= 160 && left.opens && left.at >= 0 && left.at < 0.4 * h && left.below >= 0 && left.below < 200, `${w}: Skip to End leaves a thumbnail of the map with the text after the story just below it (${JSON.stringify(left)})`);
    check(Math.abs(again[0]) <= 2 && again[1] > 0.95, `${w}: and its button opens the story again from the start (${again})`);
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }
  DOMI = null;

  // No blank frame between panels: with motion on, every frame shows data. Each animation frame counts the coloured
  // samples on what is showing: the grid's tiles while the grid is visible, the one map's last drawn frame while it is.
  {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector(".ms-flow .fl-graphic iframe"), null, { timeout: 15000 });
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms-flow").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const ok = await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown, null, { timeout: 90000 }).then(() => true, () => false);
    check(ok, "motion: the framed map draws its first step");
    const frame = frameOf(page);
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
      for (let i = 1; i < PANELS.length; i++) {
        await frame.evaluate(() => { window.__frames = []; });
        await toPanel(page, i);
        await page.waitForTimeout(PANELS[i].state.tour ? 5200 : 2600);
        const fr = await frame.evaluate(() => window.__frames.slice());
        check(fr.length > 0 && Math.min(...fr) > 0, `motion: ${label(i - 1)} to ${label(i)}: every frame shows data (${fr.length} frames, fewest coloured samples ${fr.length ? Math.min(...fr) : "none"})`);
      }
      const calls = await frame.evaluate(() => window.__calls);
      check(!calls.setStyle && !calls.removeSource && !calls.removeLayer, `motion: no panel calls setStyle, removeSource or removeLayer (${JSON.stringify(calls)})`);
      // the commute step plays its clicks: the panel opens with the summary (when the story has a commute step; Part 1's
      // convenience story ends on District 10's grid)
      const hasTour = PANELS.some((p) => p.state.tour);
      if (hasTour) {
        await toPanel(page, PANELS.findIndex((p) => p.state.tour));
        await page.waitForTimeout(5500);
        const panel = await frame.evaluate(() => document.getElementById("panel").innerHTML);
        check(/class="sumbar"/.test(panel), "motion: the commute step's clicks open the block's panel on its summary");
      }

      // The district steps, with motion on. All of SF to District 3: the rest of the city fades to grey in the
      // district's own shape: no canvas carrying the grey is ever smaller than its tile (which shows as a grey
      // rectangle around the district), and the grey's opacity passes through several values rather than appearing in
      // one frame. Then District 3 to District 10: one move (one set of zoom layers, out through the city and back in,
      // no frame drawn at the city's framing).
      const iD3 = PANELS.findIndex((p) => p.state.district === 3 && isGrid(p.state)), iD10 = PANELS.findIndex((p) => p.state.district === 10 && isGrid(p.state));
      await toPanel(page, iD3 - 1); await page.waitForTimeout(2600);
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
      await toPanel(page, iD3); await page.waitForTimeout(2600);
      let wt = await frame.evaluate(() => ({ bad: window.__watch.bad, ops: window.__watch.ops.size, fades: window.__watch.fades }));
      check(wt.bad === 0, `motion: all of SF to District 3: no canvas carrying the grey is smaller than its tile (${wt.bad} frames with a grey rectangle)`);
      const fadeIn = wt.fades.filter((f) => f.from === 0 && f.to === 1 && f.ms >= 300);
      check(fadeIn.length > 0, `motion: all of SF to District 3: the rest of the city fades to grey over the move (grey layers' opacity ${JSON.stringify(wt.fades)}; ${wt.ops} distinct opacities painted)`);
      await frame.evaluate(WATCH);
      for (let i = iD3 + 1; i <= iD10; i++) { await toPanel(page, i); await page.waitForTimeout(2600); }
      wt = await frame.evaluate(() => ({ keys: window.__watch.keys, layers: window.__watch.layers, scales: window.__watch.scales }));
      const ds = wt.keys.map((k) => k.split("x")[3]);
      check(ds.length >= 1 && !ds.includes("0") && ds.at(-1) === "10", `motion: District 3 to 10 draws no frame at the city's framing on the way (districts drawn: ${ds.join(", ")})`);
      check(wt.layers === 1, `motion: District 3 to 10 is one move (${wt.layers} zoom layer sets)`);
      const sc = wt.scales;
      // District 10's frame is close to the city's own (its blocks' extent), so the move need not zoom back in much: it
      // zooms out from District 3 to at least District 10's framing
      check(sc.length > 2 && Math.min(...sc) < sc[0] * 0.8 && Math.min(...sc) <= sc.at(-1) + 1e-6, `motion: the move zooms out on the way (scale ${sc.length ? sc[0].toFixed(2) + " → " + Math.min(...sc).toFixed(2) + " → " + sc.at(-1).toFixed(2) : "none"})`);

      // The commute: one step zooms to District 10's work map with no block, and the next goes straight to a block, with
      // no pointer acting out the clicks (Bryan, 2026-12-09: "unnecessary mouse motion on this one").
      if (hasTour) {
      const iTour = PANELS.findIndex((p) => p.state.tour), pre = PANELS[iTour - 1].state;
      check(pre.kind === PANELS[iTour].state.kind && pre.district === PANELS[iTour].state.district && pre.block == null && !!PANELS[iTour - 1].text,
        `motion: the step before the commute's block shows District ${pre.district}'s ${pre.kind} map with words and no block (${JSON.stringify(pre)})`);
      await toPanel(page, iTour - 1); await page.waitForTimeout(2600);
      await frame.evaluate(() => {
        const w = window.__tour = { block: 0, grid: false };
        const tick = () => {
          if (document.getElementById("app").classList.contains("multi")) w.grid = true;
          if (!w.block && window.convenienceMap.getViewState().block != null) w.block = performance.now();
          if (!w.block) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await toPanel(page, iTour); await page.waitForTimeout(5500);
      const tour = await frame.evaluate(() => window.__tour);
      check(tour.block > 0 && !(await frame.evaluate(() => !!document.getElementById("cm-cursor"))), "motion: the commute step picks its block with no pointer drawn");
      // the Personal Circumstances steps: the pointer clicks Bike off, then Bike on and the car switch on (Bryan,
      // 2026-12-09: "show mouse clicking on turning off Biking")
      for (const i of PANELS.map((p, i) => i).filter((i) => PANELS[i].state.clicks)) {
        await toPanel(page, i); const saw = await frame.waitForFunction(() => document.querySelector(".cm-ptr.on"), null, { timeout: 6000 }).then(() => true, () => false);
        const mid = await frame.evaluate(() => ({ v: window.convenienceMap.getViewState(), ptr: true }));
        await page.waitForTimeout(5000);
        const end = await frame.evaluate(() => ({ v: window.convenienceMap.getViewState(), ptr: !!document.querySelector(".cm-ptr.on") }));
        const st = PANELS[i].state, same = (v) => (v.modes || null) === (st.modes || null) && !!v.car === !!st.car;
        check(!same(mid.v) && saw && same(end.v) && !end.ptr, `motion: ${label(i)}: the pointer clicks ${st.clicks.join(", then ")} (${JSON.stringify(mid.v)}, then ${JSON.stringify(end.v)})`);
      }
      check(!tour.grid, "motion: from the District 10 work map, the step goes straight to the block, with no return to the grid");
      }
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
    // a link that names modes waits for the mode sets' file before it sets its view (setViewState, needModes), which may
    // come after the map has loaded on a slow machine
    await page.waitForFunction((want) => window.convenienceMap.queryFromState(window.convenienceMap.getViewState()).toString() === want, LINK.replace(/,/g, "%2C"), { timeout: 20000 }).catch(() => {});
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
