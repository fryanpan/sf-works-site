// The injury map's scroll story in Part 1.8 (Bryan, 2026-12-09: "Add a story for this map
// please based on existing stories and discoveries"), through the board's <MapStory map="street-safety"> and
// <MapStep> (content/transportation/safer-streets-whitepaper/components/) in a real browser, around the Street Safety
// map's story frame (src/pages/embed-street-safety.mjs storyFrame()). A stand-in for the board, as in
// tests/board-convenience-story-browser-test.mjs: a doc page with a header and a scrolling column; the embeds list
// naming a `site` app door; the door serving the frame sandboxed, with a fetch bridge like the board's. The steps are
// tests/fixtures/injury-part-1-story.mdx, the same block Part 1.8 carries.
//
// At 1366 by 768 and 390 by 844, for each step:
//   - that step is the active one, only its words show, and its box is whole on screen;
//   - the framed map takes the step's state (view, network, filters, chart), and draws people (or blocks);
//   - every whole number of people the step's words print that the map counts (the people shown, or the people
//     killed) is the map's own count for that state, so the card and the map's headline never disagree;
//   - the map is pinned and fills the column, and nothing is wider than the screen;
// then that Exit collapses the story into its four Key Learnings.
//
// Run: node tests/board-injury-story-browser-test.mjs. Needs Playwright's Chromium and the network (Scrollama from
// esm.sh, MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const DOOR = "/workspaces/test/apps/site";
// The board serves the site under its app door, so the frame's data rides inline and its addresses carry the door.
process.env.SITE_BASE_PATH = DOOR;
// (set before the site modules load, since they read it once: so they are imported here, not at the top)
const { parseSteps, parseLearnings } = await import("../src/safety-map/story.mjs");
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const story = fs.readFileSync(path.join(SITE, "tests/fixtures/injury-part-1-story.mdx"), "utf8");
const block = /^<MapStory map="street-safety"([^\n]*)>\n([\s\S]*?)^<\/MapStory>/m.exec(story);
if (!block) throw new Error("the fixture has no <MapStory map=\"street-safety\"> block");
const steps = parseSteps(block[2], "injury-part-1-story.mdx");
const learnings = parseLearnings(block[1], "injury-part-1-story.mdx");
const plain = (md) => md.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim();

const embed = await import("../src/pages/embed-street-safety.mjs");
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
const framePage = embed.pages().find((p) => p.path === embed.STORY_PATH.replace(/\/$/, ""));
if (!framePage) throw new Error("embed-street-safety.mjs has no story frame page");
const FRAME = Buffer.from(framePage.html.replace("<head>", "<head>" + BRIDGE));
const DATA = path.join(SITE, "data/street-safety");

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
// The board hands a step's markdown over as one text node per paragraph.
const kids = steps.map((s) => tag(MapStep, { state: s.state }, s.md.split(/\\n\\s*\\n/).map((p) => document.createTextNode("\\n" + p + "\\n"))));
document.getElementById("host").replaceWith(tag(MapStory, { map: "street-safety", learnings: ${JSON.stringify(learnings)} }, kids));
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  const send = (body, t, extra = {}) => { res.writeHead(200, { "content-type": t, ...extra }); res.end(body); };
  if (u === "/workspaces/test/docs/d") return send(HOST, "text/html; charset=utf-8");
  if (u === "/workspaces/test/embeds") return send(JSON.stringify({ embeds: { site: { appDocId: "site", pathTemplate: "{mount}/{block}/" } } }), "application/json");
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return send(fs.readFileSync(path.join(COMPONENTS, m[1])), "text/javascript; charset=utf-8");
  if (u === DOOR + embed.STORY_PATH) return send(FRAME, "text/html; charset=utf-8", { "content-security-policy": "sandbox allow-scripts" });
  // The crash cards and the other files the map reads, from the site's data folder.
  const d = /^\/workspaces\/test\/apps\/site\/data\/street-safety\/(.+)$/.exec(u);
  if (d && !d[1].includes("..") && fs.existsSync(path.join(DATA, d[1])) && fs.statSync(path.join(DATA, d[1])).isFile()) return send(fs.readFileSync(path.join(DATA, d[1])), "application/json");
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
// The whole numbers a step's words print beside "people" or "killed", e.g. "1,234 people", "61 were killed".
const counts = (md) => [...plain(md).matchAll(/\b(\d{1,3}(?:,\d{3})*)\b(?= (?:people|of them|were killed|killed|died))/g)].map((x) => Number(x[1].replace(/,/g, "")));

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelectorAll(".ms-text").length && document.querySelector(".ms-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its text box and frames the map`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-graphic").dataset.shown, null, { timeout: 120000 }).then(() => true, () => false);
    check(loaded, `${w}: the framed map loads its data and draws a step`);
    if (!loaded) { console.log(errors.join("\n")); await page.close(); continue; }
    for (let i = 0; i < steps.length; i++) {
      const n = i + 1, want = steps[i].state;
      await toStep(page, i);
      await page.waitForTimeout(900);
      const at = await page.evaluate(() => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
        const sc = document.querySelector(".prose");
        const showing = [...document.querySelectorAll(".ms-text")].map((t, k) => ({ k, t })).filter(({ t }) => getComputedStyle(t).visibility === "visible" && +getComputedStyle(t).opacity > 0.01);
        return {
          active: [...document.querySelectorAll(".ms-step")].map((s, k) => (s.classList.contains("is-active") ? k : -1)).filter((k) => k >= 0),
          showing: showing.map(({ k }) => k),
          text: showing.length ? showing[0].t.textContent.replace(/\s+/g, " ").trim() : "",
          box: box(document.querySelector(".ms-box")), graphic: box(document.querySelector(".ms-graphic")), view: box(sc),
          vw: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
        };
      });
      check(at.active.length === 1 && at.active[0] === i, `${w}: step ${n} is the one marked active (got ${at.active})`);
      check(at.showing.length === 1 && at.showing[0] === i, `${w}: step ${n}: only its words are showing (showing ${at.showing})`);
      check(at.text.replace(/\s+/g, "") === plain(steps[i].md).replace(/\s+/g, ""), `${w}: step ${n} shows its words: "${at.text.slice(0, 50)}..."`);
      check(at.box.top >= at.view.top - 1 && at.box.bottom <= at.view.bottom + 1 && at.box.left >= 0 && at.box.right <= at.vw, `${w}: step ${n}'s text box is whole on screen`);
      check(Math.abs(at.graphic.top - at.view.top) <= 2 && Math.abs(at.graphic.bottom - at.view.bottom) <= 2, `${w}: step ${n}: the map is pinned and fills the column`);
      check(at.scrollWidth <= at.vw, `${w}: step ${n}: nothing is wider than the screen`);
      const got = await frame().evaluate(async () => {
        const ctl = window.__ctl, map = ctl.map();
        await new Promise((ok) => setTimeout(ok, 300));
        await new Promise((ok) => { map.once("idle", ok); map.triggerRepaint(); });
        const s = ctl.getState(), f = s.view === "injuries" ? ctl.figures() : null;
        // the people (or the blocks) the state draws: its own layers, less the networks and the area's mask
        const layers = window.SafetyMapState.layersFor(s).filter((id) => map.getLayer(id) && !/^(hin|worst|area-|hl-)/.test(id) && map.getLayoutProperty(id, "visibility") !== "none");
        let drawn = 0;
        try { drawn = map.queryRenderedFeatures({ layers }).length; } catch (e) { drawn = -1; }
        return { s, people: f && f.people, killed: f && f.killed, drawn, headline: (document.querySelector("[data-headline]") || {}).textContent || "" };
      }).catch((e) => ({ error: e.message.slice(0, 160) }));
      if (got.error) { check(false, `${w}: step ${n}: the frame answers (${got.error})`); continue; }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const filterOk = Object.entries(want.filter || {}).every(([k, v]) => same(got.s.filter[k], v));
      check(got.s.view === (want.view || "injuries") && filterOk && (!want.hin || same(got.s.hin, want.hin)) && (!want.chart || same(got.s.chart, want.chart)),
        `${w}: step ${n}: the map takes the step's state (view ${got.s.view}, filter ${JSON.stringify(got.s.filter).slice(0, 90)}, chart ${JSON.stringify(got.s.chart)})`);
      check(got.drawn > 0 && got.headline.trim().length > 0, `${w}: step ${n}: the map draws (${got.drawn} features) under a headline ("${got.headline.slice(0, 60)}")`);
      const printed = counts(steps[i].md);
      if (got.people != null && printed.length) {
        check(printed.every((x) => x === got.people || x === got.killed),
          `${w}: step ${n}: its words' counts ${JSON.stringify(printed)} are the map's own (${got.people} people, ${got.killed} killed)`);
      }
    }
    // Exit collapses the story into its Key Learnings.
    await toStep(page, 1);
    await page.waitForTimeout(700);
    await page.click(".ms-exit");
    await page.waitForTimeout(400);
    const lr = await page.evaluate(() => {
      const box = document.querySelector(".ms"), panel = document.querySelector(".ms-learn"), r = panel.getBoundingClientRect();
      return { collapsed: box.classList.contains("is-collapsed"), items: panel.querySelectorAll("li").length, inView: r.top < innerHeight && r.bottom > 80 };
    });
    check(lr.collapsed && lr.items === 4 && lr.inView, `${w}: Exit collapses the story into its 4 Key Learnings, on screen (${JSON.stringify(lr)})`);
    if (errors.length) check(false, `${w}: no page errors (${errors.join(" | ").slice(0, 200)})`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.log(`\n${failures.length} failure(s)`);
  process.exit(1);
}
console.log("\nall injury story checks passed");
