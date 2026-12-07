// The board's <MapStory> and <MapStep> (content/transportation/safer-streets-whitepaper/components/) in a real
// browser, at a laptop and a phone, around the real comfort map.
//
// Bryan, 2026-12-07, on the comfort map story in Part 1's board doc: "the scrolling story looks totally broken", then
// "Scrolling boxes are weird. Have them cross fade while map transitions. Right now also, I don't see anything on the
// map itself?" The board drew the <MapStory> block as its raw text; then the framed map drew no data, because the
// board's app door sends a sandboxed page's fetches to its parent and nothing answered them. So, in a stand-in for the
// board (a doc page with a header and a scrolling column; the embeds list naming a `site` app door; the door serving
// the comfort map sandboxed, with a fetch bridge like the board's), at 1366 by 768 and 390 by 844, for each of the
// comfort story's seven steps (content/transportation/comfort-map/story.md):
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
<p class="filler">Text above the story.</p><div id="host"></div><p class="filler">Text below the story.</p>
</div></div>
<script type="module">
import MapStory from "/components/map-story.mjs";
import MapStep from "/components/map-step.mjs";
const steps = ${JSON.stringify(steps.map((s) => ({ state: s.state, md: s.md })))};
const tag = (fn, props, children) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }); return el; };
const kids = steps.map((s) => tag(MapStep, { state: s.state }, [document.createTextNode("\\n" + s.md + "\\n")]));
document.getElementById("host").append(tag(MapStory, { map: "comfort" }, kids));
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

// The layers a step's state must draw: traffic in place of the scores, or the mode's blocks and (unless only the
// streets are asked for on the biking map) the corners, and the HIN when it is asked for.
function expected(st) {
  const want = [];
  if (st.top === "traffic" || (st.ctx || []).includes("vph")) want.push("vph");
  else {
    // Walking draws the corners alone (the map's drawn()); biking draws what lay picks.
    if (st.mode === "bike" && st.lay !== "corners") want.push("bike");
    if (st.mode !== "bike" || st.lay === "both" || st.lay === "corners") want.push("corners");
  }
  if ((st.ctx || []).includes("hin")) want.push("hin");
  return want;
}

// --motion runs only the no-blank-frame check.
const ONLY_MOTION = process.argv.includes("--motion");
const browser = await chromium.launch();
try {
  for (const [w, h] of ONLY_MOTION ? [] : [[1366, 768], [390, 844]]) {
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
    for (let i = 0; i < steps.length; i++) {
      await page.evaluate((i) => {
        // To the step's start, where the doc snaps.
        const step = document.querySelectorAll(".ms-step")[i], sc = document.querySelector(".prose");
        sc.scrollTop += step.getBoundingClientRect().top - (sc.getBoundingClientRect().top + parseFloat(getComputedStyle(sc).paddingTop));
      }, i);
      await page.waitForTimeout(700);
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
          view: { top: box(sc).top + parseFloat(cs.paddingTop), bottom: box(sc).bottom - parseFloat(cs.paddingBottom) },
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
      check(at.text === plain(steps[i].md), `${w}: step ${n} shows its words: "${at.text.slice(0, 50)}..."`);
      check(at.box.top >= at.view.top - 1 && at.box.bottom <= at.view.bottom + 1 && at.box.left >= 0 && at.box.right <= at.vw, `${w}: step ${n}'s text box is whole on screen`);
      check(want.every((id) => got[id] > 0), `${w}: step ${n}: the map draws ${want.join(", ")} (${JSON.stringify(got)})`);
      check(Math.abs(at.graphic.top - at.view.top) <= 2 && Math.abs(at.graphic.bottom - at.view.bottom) <= 2, `${w}: step ${n}: the map is pinned and fills the column`);
      check(at.scrollWidth <= at.vw, `${w}: step ${n}: nothing is wider than the screen`);
    }
    // Scrolling past a step is hard (Bryan, 2026-12-07: "Scrolling past a section is too easy"): the doc snaps, with
    // one snap point per step, each step is at least 1.5 heights of the view, and one hard fling from a step lands on
    // the next step's start rather than past it. And the map is big (Bryan, same day: "The map is too small").
    const snap = await page.evaluate(() => {
      const sc = document.querySelector(".prose"), cs = getComputedStyle(sc);
      const view = sc.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const st = [...document.querySelectorAll(".ms-step")];
      const g = document.querySelector(".ms-graphic").getBoundingClientRect();
      return {
        type: cs.scrollSnapType,
        points: st.filter((s) => getComputedStyle(s).scrollSnapAlign.includes("start")).length,
        stops: st.filter((s) => getComputedStyle(s).scrollSnapStop === "always").length,
        minH: Math.min(...st.map((s) => s.getBoundingClientRect().height)) / view,
        mapShare: (g.width * g.height) / (innerWidth * innerHeight),
      };
    });
    check(/y/.test(snap.type) && snap.points === steps.length && snap.stops === steps.length, `${w}: the doc snaps once per step (${snap.points} snap points, ${snap.stops} stops, ${steps.length} steps, snap type "${snap.type}")`);
    check(snap.minH >= 1.5, `${w}: each step is at least 1.5 heights of the view (shortest ${snap.minH.toFixed(2)})`);
    if (w === 1366) {
      check(snap.mapShare >= 0.7, `${w}: the map is at least 70% of the screen (${(snap.mapShare * 100).toFixed(0)}%)`);
      // One fling from step 2's start, a wheel turn of two and a half steps, ends on step 3.
      const from = 1;
      await page.evaluate((i) => {
        const sc = document.querySelector(".prose"), cs = getComputedStyle(sc);
        sc.scrollTop += document.querySelectorAll(".ms-step")[i].getBoundingClientRect().top - (sc.getBoundingClientRect().top + parseFloat(cs.paddingTop));
      }, from);
      await page.waitForTimeout(600);
      const stepH = await page.evaluate(() => document.querySelector(".ms-step").getBoundingClientRect().height);
      await page.mouse.move(w / 2, h / 2);
      await page.mouse.wheel(0, Math.round(stepH * 2.5));
      await page.waitForTimeout(1500);
      const land = await page.evaluate(() => {
        const sc = document.querySelector(".prose"), cs = getComputedStyle(sc), top = sc.getBoundingClientRect().top + parseFloat(cs.paddingTop);
        const st = [...document.querySelectorAll(".ms-step")];
        return {
          on: st.findIndex((s) => Math.abs(s.getBoundingClientRect().top - top) <= 2),
          active: st.findIndex((s) => s.classList.contains("is-active")),
        };
      });
      check(land.on === from + 1 && land.active === from + 1, `${w}: a fast scroll from step ${from + 1} lands on step ${from + 2}, not past it (landed on ${land.on + 1}, active ${land.active + 1})`);
    }
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }

  // No blank map between steps (Bryan, 2026-12-07: the map blinked and reloaded between steps). With motion on, as the
  // reader scrolls from each step to the next, every frame the map draws still shows data: on a grid over the canvas,
  // some samples carry a colour (the comfort scale, traffic, the HIN), where the basemap is grey. And no step calls
  // setStyle or removes a source or layer.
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
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4);
        map.on("render", () => {
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
          let n = 0;
          for (let y = 4; y < H; y += 12) for (let x = 4; x < W; x += 12) {
            const i = (y * W + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2];
            if (Math.max(r, g, b) - Math.min(r, g, b) > 60) n++;
          }
          window.__frames.push(n);
        });
      });
      for (let i = 1; i < steps.length; i++) {
        await frame.evaluate(() => { window.__frames = []; });
        await page.evaluate((i) => {
          const step = document.querySelectorAll(".ms-step")[i], sc = document.querySelector(".prose");
          sc.scrollTop += step.getBoundingClientRect().top - (sc.getBoundingClientRect().top + parseFloat(getComputedStyle(sc).paddingTop));
        }, i);
        await page.waitForTimeout(2600);   // the flight is 1400ms and the fades 400ms
        const fr = await frame.evaluate(() => window.__frames.slice());
        check(fr.length > 0 && Math.min(...fr) > 0, `motion: step ${i} to ${i + 1}: every frame shows data (${fr.length} frames, fewest coloured samples ${fr.length ? Math.min(...fr) : "none"})`);
      }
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
  const LINK = "mode=bike&t=pm&d=3&lay=both&min=70&ctx=hin,fac&z=14.20&lat=37.79000&lng=-122.41000";
  await page.goto(base + "?" + LINK, { waitUntil: "load" });
  const ready = await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 }).then(() => true, () => false);
  check(ready, "full map: loads from a link with a view in it");
  if (ready) {
    const back = await page.evaluate(() => window.comfortMap.queryFromState(window.comfortMap.getViewState()).toString().replace(/%2C/g, ","));
    check(back === LINK, `full map: the link's view reads back as the same URL (${back})`);
    const OTHER = "mode=bike&lay=corners&top=traffic&z=15.00&lat=37.76200&lng=-122.42150";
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
