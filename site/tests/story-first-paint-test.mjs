#!/usr/bin/env node
// The comfort story's map draws its first step soon after the story comes on screen. Bryan, 2026-12-14, on the comfort
// story in Part 1 on staging: "Loading time was really slow on the map? It was blank for a while". Measured at 10 Mbps,
// the stage showed only the basemap for 5 seconds and the first step drew 6 seconds after the story came on screen:
// the staging server sent the map's data as 1.9 MB of plain JSON (466 KB gzipped), three Mapillary viewers (about
// 3 MB of script) loaded beside it for photos no early step shows, and the map asked for its data only after MapLibre
// had loaded, then for the story's layers only after that. This checks each of the three, offline:
//   1. what the story's frame must download before its first step, as the dev server sends it to a browser that takes
//      gzip, stays inside a byte budget, and decodes to the same data;
//   2. the map page asks for that data as its head is read, ahead of MapLibre, and get() takes it from there;
//   3. the story's photos wait until the map has drawn its first step.
//
// Run: node tests/story-first-paint-test.mjs
import assert from "node:assert/strict";
import zlib from "node:zlib";
import vm from "node:vm";
import { parseHTML } from "linkedom";
import { respond } from "../scripts/dev-render.mjs";
import { BASE } from "../scripts/site-files.mjs";
import * as comfort from "../src/pages/transportation-comfort-map.mjs";
import * as flow from "../content/transportation/safer-streets-whitepaper/components/flow-story.mjs";
import { beatStops } from "../src/safety-map/frame-story.mjs";

// ---- 1. bytes before the first step ----
// The frame page and every data file the story's first step waits on (comfort-map.html: setup() and storyStart()).
const BUDGET_KB = 700;   // about half a second at 10 Mbps; 1.9 MB before the fix
const NEEDED = ["?story&flow", ...comfort.EARLY_DATA, ...comfort.EARLY_STORY];
let total = 0;
for (const f of NEEDED) {
  const url = `http://127.0.0.1${BASE}/transportation/comfort-map/${f}`;
  const res = await respond(new Request(url, { headers: { "accept-encoding": "gzip, deflate, br" } }));
  assert.equal(res.status, 200, `${f}: served`);
  const body = Buffer.from(await res.arrayBuffer());
  total += body.length;
  const plain = await (await respond(new Request(url))).text();
  assert.equal(res.headers.get("content-encoding"), "gzip", `${f}: sent gzipped to a browser that takes it`);
  assert.equal(zlib.gunzipSync(body).toString("utf8").replace(/<script>[^]*?__reload[^]*?<\/script>/g, ""), plain.replace(/<script>[^]*?__reload[^]*?<\/script>/g, ""), `${f}: and decodes to what is sent plain`);
}
assert.ok(total <= BUDGET_KB * 1024, `the comfort story's frame downloads ${Math.round(total / 1024)} KB before its first step, over the ${BUDGET_KB} KB budget`);

// ---- 2. the data starts loading with the page's head ----
const page = comfort.render();
const early = page.indexOf("window.sfEarly"), lib = page.search(/<script src="[^"]*maplibre-gl\.js"/);
assert.ok(early > 0 && early < lib, "the map's data is asked for before MapLibre's script, not after it");
assert.match(page, /function get\(u\) \{ var e = window\.sfEarly && sfEarly\[u\]; if \(e\) \{ delete sfEarly\[u\]; return e; \}/, "and get() takes each early answer once");
const script = page.slice(early, page.indexOf("</script>", early));
for (const [search, want] of [["?story&flow", [...comfort.EARLY_DATA, ...comfort.EARLY_STORY]], ["", [...comfort.EARLY_DATA, ...comfort.EARLY_FULL]]]) {
  const asked = [];
  const ctx = { URLSearchParams, location: { search }, fetch: (u) => (asked.push(u), new Promise(() => {})) };
  ctx.window = ctx;
  vm.runInNewContext(script, ctx);
  assert.deepEqual(asked.sort(), [...want].sort(), `${search ? "a story" : "the full map"} asks for ${want.join(", ")} up front`);
}

// ---- 3. photos wait for the map's first step ----
{
  const { document: d } = parseHTML('<html><body><div id="box"><div id="g"></div><div id="l"></div></div></body></html>');
  const keep = [globalThis.document, globalThis.window, globalThis.requestAnimationFrame, globalThis.IntersectionObserver];
  const on = {}, sent = [], idle = [];
  globalThis.document = d;
  globalThis.window = { innerHeight: 800, matchMedia: () => ({ matches: false }), addEventListener: (k, f) => (on[k] = on[k] || []).push(f), removeEventListener() {},
    requestIdleCallback: (f) => idle.push(f) };
  globalThis.requestAnimationFrame = (f) => f();
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(d.createElement("div")));
  proto.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 800, height: 800 });
  const map = { postMessage: (m) => sent.push(m) };
  const card = d.createElement("div");
  card.innerHTML = "<p>One.</p>";
  const photo = { label: "JFK Promenade", mapillary: "789387770546237", by: "x", license: "CC BY-SA 4.0", href: "https://www.mapillary.com/app/?pKey=789387770546237&focus=photo" };
  flow.flowStory({ box: d.getElementById("box"), graphic: d.getElementById("g"), slot: d.getElementById("g"), list: d.getElementById("l"), stops: beatStops,
    messages: { state: "s", ready: "r", idle: "i" }, origin: "*", photos: [photo], cards: [{ card, state: {}, states: {} }],
    frame: () => { const f = d.createElement("iframe"); Object.defineProperty(f, "contentWindow", { value: map }); return f; } });
  await new Promise((r) => setTimeout(r, 5));
  const say = (data) => (on.message || []).forEach((f) => f({ source: map, data }));
  idle.forEach((f) => f());
  say({ type: "sfworks:story-preload", photos: [photo] });
  say({ type: "r" });
  assert.equal(d.querySelectorAll(".fl-photo").length, 0, "no photo loads while the map is still loading its data and drawing its first step");
  say({ type: "i", n: 1 });
  const pre = d.querySelector('.fl-photo iframe[src*="789387770546237"]');
  assert.ok(pre && pre.parentNode.hasAttribute("data-pre"), "once it has drawn, the photos load out of sight, ahead of their steps");
  [globalThis.document, globalThis.window, globalThis.requestAnimationFrame, globalThis.IntersectionObserver] = keep;
}

console.log(`story-first-paint: ok (${Math.round(total / 1024)} KB before the first step, budget ${BUDGET_KB} KB)`);
