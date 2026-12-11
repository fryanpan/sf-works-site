// The board's <MapStory> and <MapStep> (content/transportation/safer-streets-whitepaper/components/) in a real
// browser, at a laptop and a phone, around the real comfort map.
//
// Bryan, 2026-12-07, on the comfort map story in Part 1's board doc: "the scrolling story looks totally broken", then
// "Scrolling boxes are weird. Have them cross fade while map transitions. Right now also, I don't see anything on the
// map itself?" The board drew the <MapStory> block as its raw text; then the framed map drew no data, because the
// board's app door sends a sandboxed page's fetches to its parent and nothing answered them. So, in a stand-in for the
// board (a doc page with a header and a scrolling column; the embeds list naming a `site` app door; the door serving
// the comfort map sandboxed, with a fetch bridge like the board's), at 1366 by 768 and 390 by 844, for each of the
// steps of Part 1's comfort story (part-1/comfort.mdx), less the ones that open one corner's panel:
//   - only that step's words are showing, in one box that is whole on screen, and that step is the active one;
//   - the map draws that step's layers (rendered features in the comfort scores, the HIN or traffic it asks for);
//   - the map stays pinned to the top of the column and fills it, and nothing is wider than the screen.
// Then that the comfort map's story mode takes a state from a parent of another origin, which a board frame always is.
//
// Run: node tests/board-map-story-browser-test.mjs. Needs Playwright's Chromium (npx playwright install chromium) and
// the network (Scrollama from esm.sh, MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";

const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const story = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/comfort.mdx"), "utf8");
const block = /^<MapStory map="comfort"[^\n]*>\n([\s\S]*?)^<\/MapStory>/m.exec(story);
if (!block) throw new Error("comfort.mdx has no <MapStory map=\"comfort\"> block");
const steps = parseSteps(block[1], "comfort.mdx").filter((s) => !s.state.corner);
// A step's words as the page draws them, without the spaces, which paragraphs lose.
const plain = (md) => md.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, "");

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
<div class="mdx-block has-component"><div class="mdx-view"><div class="mdx-live"><div id="host"></div><div class="mdx-live-status" hidden></div></div><button class="mdx-edit" hidden>Edit</button></div></div>
<div class="mdx-block"><code>import MapStory, MapStep</code></div>
<p class="filler">Text below the story.</p>
</div></div>
<script type="module">
import MapStory from "/components/map-story.mjs";
import MapStep from "/components/map-step.mjs";
const steps = ${JSON.stringify(steps.map((s) => ({ state: s.state, md: s.md })))};
const tag = (fn, props, children) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }); return el; };
const kids = steps.map((s) => tag(MapStep, { state: s.state }, [document.createTextNode("\\n" + s.md + "\\n")]));
document.getElementById("host").replaceWith(tag(MapStory, { map: "comfort" }, kids));   // inside the board's own wrappers
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  const send = (body, type, extra = {}) => { res.writeHead(200, { "content-type": type, ...extra }); res.end(body); };
  if (u === "/workspaces/test/docs/d") return send(HOST, "text/html; charset=utf-8");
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
const browser = await chromium.launch();
try {
  for (const [w, h] of ONLY_MOTION ? [] : [[1366, 768], [1180, 820], [390, 844]]) {
    // Reduced motion: the map jumps rather than flies, and the words swap at once, so each step settles quickly.
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelectorAll(".ms-text").length && document.querySelector(".ms-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its text box and frames the map`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    // A frame off screen gets no animation frames, so the map draws once the story is scrolled to.
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-graphic").dataset.shown, null, { timeout: 90000 }).then(() => true, () => false);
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
      await page.evaluate((i) => {
        // To the step's start, where the doc snaps.
        const step = document.querySelectorAll(".ms-step")[i], sc = document.querySelector(".prose");
        sc.scrollTop += step.getBoundingClientRect().top - (sc.getBoundingClientRect().top + 0);
      }, i);
      await page.waitForTimeout(700);
      await settled(i);
      const at = await page.evaluate(() => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
        const sc = document.querySelector(".prose"), cs = getComputedStyle(sc);
        const showing = [...document.querySelectorAll(".ms-text")].map((t, k) => ({ k, t })).filter(({ t }) => getComputedStyle(t).visibility === "visible" && +getComputedStyle(t).opacity > 0.01);
        return {
          active: [...document.querySelectorAll(".ms-step")].map((s, k) => (s.classList.contains("is-active") ? k : -1)).filter((k) => k >= 0),
          showing: showing.map(({ k }) => k),
          text: showing.length ? showing[0].t.textContent.replace(/\s+/g, " ").trim() : "",
          box: box(document.querySelector(".ms-box")),
          graphic: box(document.querySelector(".ms-graphic")),
          view: { top: box(sc).top + 0, bottom: box(sc).bottom },
          vw: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
        };
      });
      const want = expected(steps[i].state);
      const got = await frame().evaluate(async (want) => {
        const map = document.getElementById("map").sfGL;
        await new Promise((ok) => setTimeout(ok, 300));
        await new Promise((ok) => { map.once("idle", ok); map.triggerRepaint(); });
        return Object.fromEntries(want.map((id) => [id, map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none" ? map.queryRenderedFeatures({ layers: [id] }).length : 0]));
      }, want).catch((e) => ({ error: e.message.slice(0, 120) }));
      const n = i + 1;
      check(at.active.length === 1 && at.active[0] === i, `${w}: step ${n} is the one marked active (got ${at.active})`);
      check(at.showing.length === 1 && at.showing[0] === i, `${w}: step ${n}: only its words are showing (showing ${at.showing})`);
      check(at.text.replace(/\s+/g, "") === plain(steps[i].md), `${w}: step ${n} shows its words: "${at.text.slice(0, 50)}..."`);
      check(at.box.top >= at.view.top - 1 && at.box.bottom <= at.view.bottom + 1 && at.box.left >= 0 && at.box.right <= at.vw, `${w}: step ${n}'s text box is whole on screen`);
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
        check(/Walking: grade A \(calmest\) to F/.test(k.key) && !/%/.test(k.key) && !k.bike,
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
      // A district step frames the whole district, clear of the words, with its outline drawn (Bryan, 2026-12-07:
      // "I want D3 to fit on screen with a boundary").
      if (steps[i].state.d) {
        const d = steps[i].state.d;
        const fr = await page.evaluate(() => { const r = document.querySelector(".ms-graphic iframe").getBoundingClientRect(); return { left: r.left, top: r.top }; });
        const dist = await frame().evaluate((d) => {
          const map = document.getElementById("map").sfGL;
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          const walk = (c) => { if (typeof c[0] === "number") { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(walk); };
          map.querySourceFeatures("dist").filter((f) => f.properties.k === "d" && f.properties.n === d).forEach((f) => walk(f.geometry.coordinates));
          const a = map.project([x0, y1]), b = map.project([x1, y0]);
          return { left: a.x, top: a.y, right: b.x, bottom: b.y, line: map.getLayoutProperty("dist-line", "visibility") !== "none" ? map.queryRenderedFeatures({ layers: ["dist-line"] }).length : 0 };
        }, d);
        const r = { left: dist.left + fr.left, top: dist.top + fr.top, right: dist.right + fr.left, bottom: dist.bottom + fr.top };
        const clear = r.right <= at.box.left || r.left >= at.box.right || r.bottom <= at.box.top || r.top >= at.box.bottom;
        const inside = r.left >= at.graphic.left - 1 && r.right <= at.graphic.right + 1 && r.top >= at.graphic.top - 1 && r.bottom <= at.graphic.bottom + 1;
        check(inside && clear && dist.line > 0, `${w}: step ${n}: District ${d} fits on the map, clear of the words, with its outline drawn (${JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)])))}, words ${JSON.stringify(Object.fromEntries(Object.entries(at.box).map(([k, v]) => [k, Math.round(v)])))}, outline ${dist.line})`);
      }
    }
    // Scrolling past a step is hard (Bryan, 2026-12-07: "Scrolling past a section is too easy"): the doc snaps, with
    // one snap point per step, each step is one height of the view, and one hard fling from a step lands on
    // the next step's start rather than past it. And the map is big (Bryan, same day: "The map is too small").
    const snap = await page.evaluate(() => {
      const sc = document.querySelector(".prose"), cs = getComputedStyle(sc);
      const view = sc.clientHeight - 0;
      const st = [...document.querySelectorAll(".ms-step")];
      const g = document.querySelector(".ms-graphic").getBoundingClientRect();
      return {
        type: cs.scrollSnapType,
        points: st.filter((s) => getComputedStyle(s).scrollSnapAlign.includes("start")).length,
        stops: st.filter((s) => getComputedStyle(s).scrollSnapStop === "always").length,
        minH: Math.min(...st.map((s) => s.getBoundingClientRect().height)) / view,
        mapShare: (g.width * g.height) / (innerWidth * innerHeight),
        belowHeader: (g.width * g.height) / (innerWidth * (innerHeight - sc.getBoundingClientRect().top)),
      };
    });
    check(snap.points === steps.length && snap.stops === steps.length, `${w}: the doc snaps once per step (${snap.points} snap points, ${snap.stops} stops, ${steps.length} steps, snap type "${snap.type}")`);
    check(snap.minH >= 0.99, `${w}: each step is at least one height of the view (shortest ${snap.minH.toFixed(2)})`);
    check(snap.belowHeader >= 0.9, `${w}: the map covers at least 90% of the screen below the header (${(snap.belowHeader * 100).toFixed(0)}%)`);
    if (w === 1366) {
      check(snap.mapShare >= 0.7, `${w}: the map is at least 70% of the screen (${(snap.mapShare * 100).toFixed(0)}%)`);
      // One fling from step 2's start, a wheel turn of two and a half steps, ends on step 3.
      const from = 1;
      await page.evaluate((i) => {
        const sc = document.querySelector(".prose"), cs = getComputedStyle(sc);
        sc.scrollTop += document.querySelectorAll(".ms-step")[i].getBoundingClientRect().top - (sc.getBoundingClientRect().top + 0);
      }, from);
      await page.waitForTimeout(600);
      await settled(from);
      const stepH = await page.evaluate(() => document.querySelector(".ms-step").getBoundingClientRect().height);
      await page.mouse.move(w / 2, h / 2);
      await page.mouse.wheel(0, Math.round(stepH * 2.5));
      await page.waitForTimeout(1500);
      await settled(from + 1);
      const land = await page.evaluate(() => {
        const sc = document.querySelector(".prose"), cs = getComputedStyle(sc), top = sc.getBoundingClientRect().top + 0;
        const st = [...document.querySelectorAll(".ms-step")];
        return {
          on: st.findIndex((s) => Math.abs(s.getBoundingClientRect().top - top) <= 2),
          active: st.findIndex((s) => s.classList.contains("is-active")),
        };
      });
      check(land.on === from + 1 && land.active === from + 1, `${w}: a fast scroll from step ${from + 1} lands on step ${from + 2}, not past it (landed on ${land.on + 1}, active ${land.active + 1})`);
    }
    // Previous, next and Exit on the card (Bryan, 2026-12-07: "give me a next/prev arrow and exit link on the text
    // card ... Exit takes you to right after the story").
    {
      const where = () => page.evaluate(() => {
        const sc = document.querySelector(".prose"), top = sc.getBoundingClientRect().top + 0;
        const st = [...document.querySelectorAll(".ms-step")];
        const vis = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).visibility === "visible" && e.getClientRects().length > 0; };
        const below = [...document.querySelectorAll(".filler")].pop();
        return {
          on: st.findIndex((s) => Math.abs(s.getBoundingClientRect().top - top) <= 2),
          active: st.findIndex((s) => s.classList.contains("is-active")),
          prev: vis(".ms-prev"), next: vis(".ms-next"),
          belowAt: Math.round(below.getBoundingClientRect().top - top),
          storyEnd: Math.round(document.querySelector(".ms").getBoundingClientRect().bottom - top),
          mapEnd: Math.round(document.querySelector(".ms-graphic").getBoundingClientRect().bottom - top),
          labels: [...document.querySelectorAll(".ms-nav button, .ms-nav a")].every((b) => b.getAttribute("aria-label")),
        };
      });
      await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelectorAll(".ms-step")[0].getBoundingClientRect().top - (sc.getBoundingClientRect().top + 0); });
      await settled(0);
      let at = await where();
      check(at.active === 0 && !at.prev && at.next && at.labels, `${w}: on step 1 the card shows next and no previous, each button labelled (${JSON.stringify(at)})`);
      await page.click(".ms-next"); await settled(1);
      at = await where();
      check(at.on === 1 && at.active === 1 && at.prev, `${w}: next scrolls to step 2 (on ${at.on + 1}, active ${at.active + 1})`);
      await page.click(".ms-next"); await settled(2);
      await page.click(".ms-prev"); await settled(1);
      at = await where();
      check(at.on === 1 && at.active === 1, `${w}: previous scrolls back to step 2 (on ${at.on + 1}, active ${at.active + 1})`);
      await page.waitForTimeout(1000);   // the step the click went to has let go of the scroll
      await page.evaluate((n) => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelectorAll(".ms-step")[n].getBoundingClientRect().top - (sc.getBoundingClientRect().top + 0); }, steps.length - 1);
      await settled(steps.length - 1);
      at = await where();
      check(at.active === steps.length - 1 && !at.next && at.prev, `${w}: on the last step the card shows previous and no next (${JSON.stringify(at)})`);
      await page.click(".ms-exit"); await page.waitForTimeout(900);
      at = await where();
      check(Math.abs(at.belowAt) <= 2 && at.storyEnd <= 2 && at.mapEnd <= 2, `${w}: Exit, inside the board's wrappers, scrolls past the import lines to the text right after the story, with the map off screen (its top ${at.belowAt}px from the view's top, story ends at ${at.storyEnd}px, map at ${at.mapEnd}px)`);
    }
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }

  // No blank map between steps (Bryan, 2026-12-07: the map blinked and reloaded between steps). With motion on, as the
  // reader scrolls from each step to the next, every frame the map draws still shows data: on a grid over the canvas,
  // some samples differ from the bare basemap of that same frame. A probe layer under the data reads the frame as the
  // basemap left it, and the finished frame is compared with it, so a pale mark counts (walking's grade B, #d9d2c3, is
  // close to grey) and a frame with nothing drawn over the basemap counts none. And no step calls setStyle or removes
  // a source or layer.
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
      for (let i = 1; i < steps.length; i++) {
        await frame.evaluate(() => { window.__frames = []; });
        await page.evaluate((i) => {
          const step = document.querySelectorAll(".ms-step")[i], sc = document.querySelector(".prose");
          sc.scrollTop += step.getBoundingClientRect().top - (sc.getBoundingClientRect().top + 0);
        }, i);
        await page.waitForTimeout(2600);   // the flight is 1400ms and the fades 400ms
        const fr = await frame.evaluate(() => window.__frames.slice());
        check(fr.length > 0 && Math.min(...fr) > 0, `motion: step ${i} to ${i + 1}: every frame shows data (${fr.length} frames, fewest drawn samples ${fr.length ? Math.min(...fr) : "none"})`);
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
  if (!ONLY_MOTION) {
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
