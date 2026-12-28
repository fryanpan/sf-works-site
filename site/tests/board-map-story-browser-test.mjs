// The board's <MapStory> and <MapStep> (content/transportation/safer-streets-whitepaper/components/) in a real
// browser, at a laptop and a phone, around the real comfort map.
//
// Bryan, 2026-12-07, on the comfort map story in Part 1's board doc: "the scrolling story looks totally broken", then
// "Scrolling boxes are weird. Have them cross fade while map transitions. Right now also, I don't see anything on the
// map itself?" The board drew the <MapStory> block as its raw text; then the framed map drew no data, because the
// board's app door sends a sandboxed page's fetches to its parent and nothing answered them. So, in a stand-in for the
// board (a doc page with a header and a scrolling column; the embeds list naming a `site` app door; the door serving
// the comfort map sandboxed, with a fetch bridge like the board's), at 1366 by 768 and 390 by 844, for each of the
// comfort story's steps (content/transportation/comfort-map/story.md):
//   - only that step's panel is on screen, whole, with its words and no title, and Exit is too;
//   - the map draws that step's layers (rendered features in the comfort scores, the HIN or traffic it asks for);
//   - the map stays pinned to the top of the column and fills it, and nothing is wider than the screen.
// Then that the comfort map's story mode takes a state from a parent of another origin, which a board frame always is.
//
// Run: node tests/board-map-story-browser-test.mjs [--motion] [--shard i/n]. --shard runs every nth of the parts in PARTS
// from the ith, so CI can split them over n machines; the n shards together run every part. Needs Playwright's Chromium (npx playwright install chromium) and
// the network (Scrollama from esm.sh, MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";

const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const story = fs.readFileSync(path.join(SITE, "content/transportation/comfort-map/story.md"), "utf8");
const block = /^<MapStory map="comfort">\n([\s\S]*?)^<\/MapStory>/m.exec(story);
if (!block) throw new Error("comfort-map/story.md has no <MapStory map=\"comfort\"> block");
const steps = parseSteps(block[1], "comfort-map/story.md");
const plain = (md) => md.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\s+/g, " ").trim();

const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const DOOR = "/workspaces/test/apps/site";
// The board's bridge, in brief: a fetch to the page's own host goes to the parent with a port to answer on.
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
const files = new Map();
const fullPage = await comfort.render();
files.set(comfort.path + "/", { body: Buffer.from(fullPage.replace("<head>", "<head>" + BRIDGE)), type: "text/html; charset=utf-8" });
for (const pg of await comfort.pages()) files.set(pg.path, { body: Buffer.isBuffer(pg.html) ? pg.html : Buffer.from(pg.html), type: pg.path.endsWith(".json") ? "application/json" : pg.path.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" });

// The board compiles the tag as JSX: each step's markdown reaches <MapStep> as text nodes, and each function tag is
// mounted into a div of its own, inner tags first. This page does the same with the two modules.
const HOST = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html, body { margin: 0; height: 100%; overflow: hidden; font: 16px/1.5 Georgia, serif; }
header { height: 80px; background: #eee; }
.prose { position: absolute; top: 80px; bottom: 0; left: 0; right: 0; overflow-y: auto; padding: 24px 16px; box-sizing: border-box; }
.col { max-width: 1010px; margin: 0 auto; }
.filler { height: 900px; }
</style></head><body><header></header><div class="prose"><div class="col">
<p class="filler">Text above the story.</p>
<div class="mdx-block has-component"><div class="mdx-view"><div class="mdx-live"><div id="host"></div><div class="mdx-live-status" hidden></div></div><button class="mdx-edit" hidden>Edit</button></div>TYPED</div>
<div class="mdx-block"><code>import MapStory, MapStep</code></div>
<p class="filler">Text below the story.</p>
</div></div>
<script type="module">
import MapStory from "/components/map-story.mjs";
import MapStep from "/components/map-step.mjs";
const TYPED_STEPS = null, steps = TYPED_STEPS || ${JSON.stringify(steps.map((s) => ({ state: s.state, md: s.md })))};
const tag = (fn, props, children) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }); return el; };
const kids = steps.map((s) => tag(MapStep, { state: s.state }, [document.createTextNode("\\n" + s.md + "\\n")]));
document.getElementById("host").replaceWith(tag(MapStory, { map: "comfort" }, kids));   // inside the board's own wrappers
</script></body></html>`;
// The same page with two steps of several paragraphs and parts, which the board's JSX runs together; their source, as
// typed, is in the block's .mdx-source.
const TYPED = [{ state: {}, md: "**A Title**\n\nOne.\n\nTwo. [2] Three." }, { state: {}, md: "Four.\n\nFive." }];
const TYPED_HOST = HOST.replace("TYPED_STEPS = null", "TYPED_STEPS = " + JSON.stringify(TYPED.map((s) => ({ ...s, md: s.md.replace(/\s+/g, " ") }))))
  .replace("</div>TYPED</div>", '</div><pre class="mdx-source" hidden>' + ('<MapStory map="comfort">\n' + TYPED.map((s) => "<MapStep state={{}}>\n\n" + s.md + "\n\n</MapStep>").join("\n") + "\n</MapStory>").replace(/</g, "&lt;") + "</pre></div>");

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  const send = (body, type, extra = {}) => { res.writeHead(200, { "content-type": type, ...extra }); res.end(body); };
  if (u === "/workspaces/test/docs/d") return send(HOST.replace("</div>TYPED</div>", "</div></div>"), "text/html; charset=utf-8");
  if (u === "/workspaces/test/docs/typed") return send(TYPED_HOST, "text/html; charset=utf-8");
  if (u === "/workspaces/test/embeds") return send(JSON.stringify({ embeds: { site: { appDocId: "site", pathTemplate: "{mount}/{block}/" } } }), "application/json");
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return send(fs.readFileSync(path.join(COMPONENTS, m[1])), "text/javascript; charset=utf-8");
  // The full map, as the site serves it, for the view-state checks.
  if (u === comfort.path + "/") return send(fullPage, "text/html; charset=utf-8");
  if (u.startsWith(comfort.path + "/") && files.get(u)) return send(files.get(u).body, files.get(u).type);
  if (u.startsWith(DOOR + "/")) {
    const f = files.get(u.slice(DOOR.length));
    // The door's page is sandboxed, with an opaque origin, as the board's app door serves it.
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

// The layers a step's state must draw: traffic in place of the scores, or the mode's marks (walking draws the corners
// alone and biking the blocks alone, the map's drawn(); Bryan, 2026-12-08), and the HIN when it is asked for.
function expected(st) {
  const want = [];
  if (st.top === "traffic" || (st.ctx || []).includes("vph")) want.push("vph");
  else want.push(st.mode === "walk" ? "corners" : "bike");
  if ((st.ctx || []).includes("hin")) want.push("hin");
  return want;
}

// --motion runs only the no-blank-frame check.
const ONLY_MOTION = process.argv.includes("--motion");
const PARTS = ["1366", "1180", "390", "motion", "full map"];
const [shardI, shardN] = process.argv.includes("--shard") ? process.argv[process.argv.indexOf("--shard") + 1].split("/").map(Number) : [1, 1];
if (!(shardI >= 1 && shardI <= shardN && shardN <= PARTS.length)) throw new Error(`--shard wants i/n with 1 <= i <= n <= ${PARTS.length}`);
const mine = PARTS.filter((p, j) => (ONLY_MOTION ? p === "motion" : j % shardN === shardI - 1));
console.log(`parts: ${mine.join(", ")}`);
const browser = await chromium.launch();
try {
  if (!ONLY_MOTION) {
    const page = await browser.newPage();
    await page.goto(url.replace(/d$/, "typed"));
    await page.waitForSelector(".fl-panel", { state: "attached", timeout: 15000 }).catch(() => {});
    // A "[2]" mark starts a panel; a paragraph with no mark stays in the panel before it, as its own paragraph (Bryan,
    // 2026-12-11: "Please keep paragraph formatting"). Panels are split by " | ", their paragraphs by " / ".
    const got = await page.evaluate(() => [...document.querySelectorAll(".fl-panel")].map((p) => [...p.children].map((c) => c.textContent.trim()).join(" / ")).join(" | "));
    check(got === "One. / Two. | Three. | Four. / Five.", `a card's "[2]" parts are panels in the doc, and its other paragraphs stay paragraphs in their panel, as on the site (${got})`);
    await page.close();
  }
  for (const [w, h] of [[1366, 768], [1180, 820], [390, 844]].filter(([w]) => mine.includes(String(w)))) {
    // Reduced motion: the map jumps rather than flies, and the words swap at once, so each step settles quickly.
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelector(".ms-flow .fl-panel"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its panels`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    // A frame off screen gets no animation frames, so the map draws once the story is scrolled to.
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms-flow").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown, null, { timeout: 90000 }).then(() => true, () => false);
    check(loaded, `${w}: the framed map loads its data through the door and draws a step`);
    if (!loaded) console.log(await frame().evaluate(() => { const m = document.getElementById("map").sfGL; return { cls: document.documentElement.className, loaded: m && m.loaded(), tiles: m && m.areTilesLoaded(), styleLoaded: m && m.isStyleLoaded() }; }).catch((e) => e.message));
    // The step i is the one read and sits at the top of the view. A move redraws the map, which on CI's software
    // renderer holds the page for up to 1.5 seconds, so wait for the step instead of a fixed time; a step that is never
    // reached fails the check that follows.
    const settled = (i) => page.waitForFunction((i) => {
      const sc = document.querySelector(".prose"), st = document.querySelectorAll(".ms-step"), active = [...st].findIndex((s) => s.classList.contains("is-active"));
      return active === i && Math.abs(st[i].getBoundingClientRect().top - sc.getBoundingClientRect().top) <= 2;
    }, i, { timeout: 15000 }).catch(() => {});
    for (let i = 0; i < steps.length; i++) {
      await page.evaluate((i) => document.querySelector(".ms-flow").sfStep(i), i);
      await page.waitForTimeout(700);
      await settled(i);
      const at = await page.evaluate(() => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
        // On a phone the panels stack at the foot of the screen and a passed one fades out where it sits (opacity 0,
        // visibility hidden), so "on screen" means a panel a reader can see, not one whose box is in the viewport.
        const seen = (t) => { const c = getComputedStyle(t); return c.visibility !== "hidden" && +c.opacity > 0.05; };
        const sc = document.querySelector(".prose"), view = box(sc), all = [...document.querySelectorAll(".fl-panel")];
        const showing = all.map((t, k) => ({ k, t, b: box(t) })).filter(({ t, b }) => b.bottom > view.top && b.top < view.bottom && seen(t)), one = showing[0];
        return { panels: all.length, showing: showing.map(({ k }) => k), text: one ? one.t.textContent.replace(/\s+/g, " ").trim() : "", box: one?.b, graphic: box(document.querySelector(".fl-graphic")), exit: box(document.querySelector(".fl-exit")),
          view, vw: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth };
      });
      const want = expected(steps[i].state);
      const got = await frame().evaluate(async (want) => {
        const map = document.getElementById("map").sfGL;
        await new Promise((ok) => setTimeout(ok, 300));
        await new Promise((ok) => { map.once("idle", ok); map.triggerRepaint(); });
        return Object.fromEntries(want.map((id) => [id, map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none" ? map.queryRenderedFeatures({ layers: [id] }).length : 0]));
      }, want).catch((e) => ({ error: e.message.slice(0, 120) }));
      const n = i + 1;
      check(at.panels === steps.length && at.showing.length === 1 && at.showing[0] === i, `${w}: step ${n}: only its panel is on screen (${at.showing} of ${at.panels})`);
      check(at.text === plain(steps[i].md.replace(/^\s*\*\*[^*]+\*\*\s+/, "").replace(/\[([^\]]+)\]\(https?:[^)]*\)/g, "$1")), `${w}: step ${n} shows its words, without a title: "${at.text.slice(0, 50)}..."`);
      check(at.box.top >= at.view.top - 1 && at.box.bottom <= at.view.bottom + 1 && at.box.left >= 0 && at.box.right <= at.vw, `${w}: step ${n}'s panel is whole on screen`);
      check(at.exit.top >= at.view.top && at.exit.right <= at.vw && at.exit.bottom - at.exit.top >= 44, `${w}: step ${n}: Exit stays on screen`);
      check(want.every((id) => got[id] > 0), `${w}: step ${n}: the map draws ${want.join(", ")} (${JSON.stringify(got)})`);
      // A walking step (the story's opening "Intro to Walking Comfort Map", like Part 1's "Our Walking Comfort Score")
      // draws the graded intersections and no biking blocks, and its key reads grades A to F with no % (Bryan,
      // 2026-12-08: that step showed the bike map).
      if (steps[i].state.mode === "walk" && !want.includes("vph")) {
        const k = await frame().evaluate(() => {
          const map = document.getElementById("map").sfGL;
          // story mode fades a hidden layer to opacity 0 (sfShown) rather than setting its visibility
          return { key: (document.getElementById("skey") || {}).textContent || "", bike: map.sfShown ? map.sfShown("bike") : map.getLayoutProperty("bike", "visibility") !== "none" };
        });
        check(/Walking: grade A \(calmest\) to F \(highest stress\)/.test(k.key) && !/%/.test(k.key) && !k.bike,
          `${w}: step ${n}: walking corners graded A to F, no biking blocks, no % in the key (${JSON.stringify(k).slice(0, 120)})`);
      }
      check(Math.abs(at.graphic.top - at.view.top) <= 2 && Math.abs(at.graphic.bottom - at.view.bottom) <= 2, `${w}: step ${n}: the map is pinned and fills the column`);
      check(at.scrollWidth <= at.vw, `${w}: step ${n}: nothing is wider than the screen`);
      // Steps naming streets (Bryan, 2026-12-07, on 17th St: "Leave the quality filter the same when we transition ...
      // when we zoom in on 17th, also select just 17th, and then turn on intersections and remove filter on quality
      // level"): the map's view has the step's comfort filter, layers and streets, and draws only those streets.
      if (steps[i].state.streets) {
        const v = await frame().evaluate(() => {
          const map = document.getElementById("map").sfGL, vs = window.comfortMap.getViewState();
          const bike = map.queryRenderedFeatures({ layers: ["bike"] }), names = new Set(bike.map((f) => f.properties.nm));
          return { min: vs.min, t: vs.t, streets: vs.streets || [], bike: bike.length, names: names.size, corners: map.sfShown ? map.sfShown("corners") : map.getLayoutProperty("corners", "visibility") !== "none" };
        });
        const want = steps[i].state;
        const same = (want.min || 0) === v.min && JSON.stringify(want.streets.map((x) => x.toUpperCase())) === JSON.stringify(v.streets);
        check(same && v.bike > 0 && v.names === 1 && !v.corners, `${w}: step ${n}: the map keeps the step's comfort filter (${v.min}%), draws only ${want.streets.join(", ")} and no corners on the biking map (${JSON.stringify(v)})`);
      }
      // A district step frames the whole district on the map with its outline drawn (Bryan, 2026-12-07: "I want D3 to
      // fit on screen with a boundary"). The words may cover it: a story's fit fills the whole frame (Bryan, 2026-12-14:
      // "it's okay to be behind the text boxes"; tests/story-map-focus-fill-browser-test.mjs).
      if (steps[i].state.d) {
        const d = steps[i].state.d;
        const fr = await page.evaluate(() => { const r = document.querySelector(".ms-flow iframe").getBoundingClientRect(); return { left: r.left, top: r.top }; });
        const dist = await frame().evaluate((d) => {
          const map = document.getElementById("map").sfGL;
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          const walk = (c) => { if (typeof c[0] === "number") { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(walk); };
          map.querySourceFeatures("dist").filter((f) => f.properties.k === "d" && f.properties.n === d).forEach((f) => walk(f.geometry.coordinates));
          const a = map.project([x0, y1]), b = map.project([x1, y0]);
          return { left: a.x, top: a.y, right: b.x, bottom: b.y, line: map.getLayoutProperty("dist-line", "visibility") !== "none" ? map.queryRenderedFeatures({ layers: ["dist-line"] }).length : 0 };
        }, d);
        const r = { left: dist.left + fr.left, top: dist.top + fr.top, right: dist.right + fr.left, bottom: dist.bottom + fr.top };
        const inside = r.left >= at.graphic.left - 1 && r.right <= at.graphic.right + 1 && r.top >= at.graphic.top - 1 && r.bottom <= at.graphic.bottom + 1;
        check(inside && dist.line > 0, `${w}: step ${n}: District ${d} fits on the map with its outline drawn (${JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)])))}, words ${JSON.stringify(Object.fromEntries(Object.entries(at.box).map(([k, v]) => [k, Math.round(v)])))}, outline ${dist.line})`);
      }
    }
    // Exit leaves a small thumbnail of the map with the text after the story just below it, and the button opens it again.
    await page.click(".fl-exit"); await page.waitForTimeout(700);
    const left = await page.evaluate(() => {
      const g = document.querySelector(".fl-graphic").getBoundingClientRect(), b = document.querySelector(".ms-flow").getBoundingClientRect(), top = document.querySelector(".prose").getBoundingClientRect().top;
      return { w: Math.round(g.width), h: Math.round(g.height), at: Math.round(g.top - top), opens: document.querySelector(".fl-replay").getClientRects().length > 0, below: Math.round([...document.querySelectorAll(".filler")].pop().getBoundingClientRect().top - b.bottom) };
    });
    check(left.w <= 280 && left.h >= 60 && left.h <= 160 && left.opens && left.at >= 0 && left.at < 0.4 * h && left.below >= 0 && left.below < 200, `${w}: Exit leaves a thumbnail of the map with the text after the story just below it (${JSON.stringify(left)})`);
    await page.click(".fl-replay"); await page.waitForTimeout(700);
    const again = await page.evaluate(() => { const g = document.querySelector(".fl-graphic").getBoundingClientRect(), v = document.querySelector(".prose").getBoundingClientRect(); return [g.top - v.top, g.height / v.height]; });
    check(Math.abs(again[0]) <= 2 && again[1] > 0.95, `${w}: and the button opens it again from the start (${again})`);
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }

  // No blank map between steps (Bryan, 2026-12-07: the map blinked and reloaded between steps). With motion on, as the
  // reader scrolls from each step to the next, every frame the map draws still shows data: on a grid over the canvas,
  // some samples differ from the bare basemap of that same frame. A probe layer under the data reads the frame as the
  // basemap left it, and the finished frame is compared with it, so a pale mark counts (walking's grade B, #d9d2c3, is
  // close to grey) and a frame with nothing drawn over the basemap counts none. And no step calls setStyle or removes
  // a source or layer.
  if (mine.includes("motion")) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector(".ms-flow iframe"), null, { timeout: 15000 });
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms-flow").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const ok = await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown, null, { timeout: 90000 }).then(() => true, () => false);
    check(ok, "motion: the framed map draws its first step");
    const frame = page.frames().find((f) => f.url().includes(DOOR + "/"));
    if (ok) {
      await frame.evaluate(() => {
        const map = document.getElementById("map").sfGL, gl = map.painter.context.gl;
        window.__calls = { setStyle: 0, removeSource: 0, removeLayer: 0 };
        for (const k of Object.keys(window.__calls)) { const f = map[k].bind(map); map[k] = (...a) => { window.__calls[k]++; return f(...a); }; }
        window.__frames = [];
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4), under = new Uint8Array(W * H * 4);
        // The data are the layers on GeoJSON sources; the basemap is the background, the vector tiles or the raster.
        const isData = (l) => l.source && map.getSource(l.source)?.type === "geojson";
        const first = map.getStyle().layers.find(isData);
        let fresh = false;
        map.addLayer({ id: "zz-probe-under", type: "custom", renderingMode: "2d",
          render: (g) => { g.readPixels(0, 0, W, H, g.RGBA, g.UNSIGNED_BYTE, under); fresh = true; } }, first.id);
        // (getStyle() leaves custom layers out, so the probe's place is just under the layer it was put before)
        window.__probeAbove = () => { const ls = map.getStyle().layers, at = ls.findIndex((l) => l.id === first.id); return ls.slice(at).filter((l) => !isData(l)).map((l) => l.id); };
        // With Google's tiles unavailable the map falls back to Positron, whose street and place names are drawn over
        // the data on purpose (src/maplibre.mjs). Put those names under the probe, or the count below takes them for data.
        const namesUnder = () => map.getStyle().layers.forEach((l) => { if (l.type === "symbol" && l.source === "openmaptiles") map.moveLayer(l.id, "zz-probe-under"); });
        namesUnder();
        map.on("sfbasemap", namesUnder);
        map.on("render", () => {
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
          if (!fresh) return;   // a frame drawn without the probe has nothing to compare with
          fresh = false;
          let n = 0;
          // a 6 px grid, fine enough for thin street lines at city zoom; a sample is drawn where some layer over the
          // basemap moved one of its channels by more than 20 of 255
          for (let y = 3; y < H; y += 6) for (let x = 3; x < W; x += 6) {
            const i = (y * W + x) * 4;
            if (Math.abs(px[i] - under[i]) > 20 || Math.abs(px[i + 1] - under[i + 1]) > 20 || Math.abs(px[i + 2] - under[i + 2]) > 20) n++;
          }
          window.__frames.push(n);
        });
      });
      // Down through the steps, then back up, where a flight out from a close step once crossed an empty city (2026-12-10).
      const down = steps.map((_, i) => [i - 1, i]).slice(1);
      for (const [from, i] of [...down, ...down.map(([a, b]) => [b, a]).reverse()]) {
        await frame.evaluate(() => { window.__frames = []; });
        await page.evaluate((i) => document.querySelector(".ms-flow").sfStep(i), i);
        await page.waitForTimeout(2600);   // the flight is 1400ms and the fades 400ms
        const fr = await frame.evaluate(() => window.__frames.slice());
        check(fr.length > 0 && Math.min(...fr) > 0, `motion: step ${from + 1} to ${i + 1}: every frame shows data (${fr.length} frames, fewest drawn samples ${fr.length ? Math.min(...fr) : "none"})`);
      }
      // The probe sees the basemap only if every basemap layer is under it.
      const above = await frame.evaluate(() => window.__probeAbove());
      check(!above.length, `motion: no basemap layer is drawn over the data, so the probe under the data sees the whole basemap (${above.length ? above.join(", ") : "none above"})`);
      const calls = await frame.evaluate(() => window.__calls);
      check(!calls.setStyle && !calls.removeSource && !calls.removeLayer, `motion: no step calls setStyle, removeSource or removeLayer (${JSON.stringify(calls)})`);
    }
    await page.close();
  }

  // The full map's one view-state API (window.comfortMap), which its controls, its URL and the story all go through:
  // a URL's view read back writes the same URL, a state set writes that state's URL, and each story step's state
  // draws its layers on the full map too.
  if (mine.includes("full map")) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const base = `http://127.0.0.1:${server.address().port}${comfort.path}/`;
  // an old link's lay= drops out of the URL it reads back as
  const LINK = "t=pm&d=3&min=70&ctx=hin,fac&z=14.20&lat=37.79000&lng=-122.41000";
  await page.goto(base + "?lay=both&" + LINK, { waitUntil: "load" });
  const ready = await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 }).then(() => true, () => false);
  check(ready, "full map: loads from a link with a view in it");
  if (ready) {
    const back = await page.evaluate(() => window.comfortMap.queryFromState(window.comfortMap.getViewState()).toString().replace(/%2C/g, ","));
    check(back === LINK, `full map: the link's view reads back as the same URL (${back})`);
    const OTHER = "top=traffic&z=15.00&lat=37.76200&lng=-122.42150";
    const url = await page.evaluate(async (q) => {
      const cm = window.comfortMap;
      await cm.setViewState(cm.stateFromQuery(new URLSearchParams(q)), { animate: false });
      await new Promise((ok) => setTimeout(ok, 500));   // the URL is written 300ms after a change
      return location.search.slice(1).replace(/%2C/g, ",");
    }, OTHER);
    check(url === OTHER, `full map: setViewState writes the state's URL (${url})`);
    for (let i = 0; i < steps.length; i++) {
      const want = expected(steps[i].state);
      const got = await page.evaluate(async ([st, want]) => {
        const map = document.getElementById("map").sfGL;
        await window.comfortMap.setViewState(st, { animate: false });
        await new Promise((ok) => { map.once("idle", ok); map.triggerRepaint(); });
        return Object.fromEntries(want.map((id) => [id, map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none" ? map.queryRenderedFeatures({ layers: [id] }).length : 0]));
      }, [steps[i].state, want]);
      check(want.every((id) => got[id] > 0), `full map: story step ${i + 1}'s state draws ${want.join(", ")} (${JSON.stringify(got)})`);
    }
  }
  check(!errors.length, `full map: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
  await page.close();
  }
} finally {
  await browser.close();
  server.close();
}

// The comfort map's story mode, framed by a board doc, sits in a sandboxed frame whose origin is opaque, so it must
// take a state from its parent whatever the parent's origin, and answer to any origin.
const map = fs.readFileSync(path.join(SITE, "data/comfort-map/page.html"), "utf8");
const listener = /addEventListener\("message", function \(e\) \{[\s\S]*?sfworks:comfort-state[\s\S]*?\n {4}\}\);/.exec(map)?.[0] ?? "";
check(listener.includes("e.source !== window.parent") && !/e\.origin/.test(listener), "the comfort map's story mode takes a state from its parent, whatever its origin");
check(!/postMessage\(\{ type: "sfworks:comfort-(ready|idle)"[^)]*\}, location\.origin\)/.test(map), "the comfort map answers its parent at any origin");

if (failures.length) {
  console.error(`\n${failures.length} failed`);
  process.exit(1);
}
console.log("\nall passed");
