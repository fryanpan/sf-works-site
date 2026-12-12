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
// then that Exit collapses the story to a thumbnail, with the text after it on screen.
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
const { parseSteps, stopsOf } = await import("../src/safety-map/story.mjs");
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const story = fs.readFileSync(path.join(SITE, "tests/fixtures/injury-part-1-story.mdx"), "utf8");
const block = /^<MapStory map="street-safety"([^\n]*)>\n([\s\S]*?)^<\/MapStory>/m.exec(story);
if (!block) throw new Error("the fixture has no <MapStory map=\"street-safety\"> block");
const steps = parseSteps(block[2], "injury-part-1-story.mdx");
// Every stop: each card, then each of its beats.
const stops = steps.flatMap((s, card) => stopsOf(s).map((b, k, all) => ({ state: b.state, md: s.md, card, alone: all.length === 1 })));
const plain = (md) => md.replace(/\[\d\d?\*?(?:,\s*[\d.]+s)?\](?!\()\s*/g, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim();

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
const steps = ${JSON.stringify(steps.map((s) => ({ state: s.state, states: s.states, md: s.md })))};
const tag = (fn, props, children) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }); return el; };
// The board hands a step's markdown over as one text node per paragraph.
const kids = steps.map((s) => tag(MapStep, { state: s.state, states: s.states }, s.md.split(/\\n\\s*\\n/).map((p) => document.createTextNode("\\n" + p + "\\n"))));
document.getElementById("host").replaceWith(tag(MapStory, { map: "street-safety" }, kids));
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
  const d = /^\/workspaces\/test\/apps\/site\/(?:transportation\/street-safety\/data|data\/street-safety)\/(.+)$/.exec(u);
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
    check(await page.evaluate(() => document.querySelectorAll(".ms-step").length) === stops.length, `${w}: ${stops.length} snap stops, the cards and their beats`);
    for (let i = 0; i < stops.length; i++) {
      const n = `${stops[i].card + 1} (stop ${i + 1})`, want = stops[i].state;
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
      check(at.showing.length === 1 && at.showing[0] === stops[i].card, `${w}: step ${n}: only its words are showing (showing ${at.showing})`);
      check(at.text.replace(/\s+/g, "") === plain(stops[i].md).replace(/\s+/g, ""), `${w}: step ${n} shows its words: "${at.text.slice(0, 50)}..."`);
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
      if ((want.hover || want.cameras) && !got.error) {
        const seen = await frame().evaluate(() => {
          const r = (el) => el.getBoundingClientRect(), bar = document.querySelector(".sm-hit.sst-hot"), chart = bar && r(bar.closest(".sm-chart"));
          const icons = [...document.querySelectorAll(".sst-cam")], labels = [...document.querySelectorAll(".sst-cam span")];
          const under = (l) => icons.filter((k) => { const a = r(k), b = r(l), x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2; return !k.contains(l) && x > b.left && x < b.right && y > b.top && y < b.bottom; }).length;
          return { bar: !bar ? "none" : r(bar).top >= chart.top - 1 && r(bar).bottom <= chart.bottom + 1 && r(bar).bottom <= innerHeight + 1 ? bar.dataset.key : "out of sight", icons: icons.length, labels: labels.map((l) => l.textContent), hidden: labels.reduce((n, l) => n + under(l), 0), cut: labels.filter((l) => r(l).left < 0 || r(l).right > innerWidth).length };
        });
        if (want.hover) check(seen.bar === want.hover, `${w}: step ${n}: the bar for ${want.hover} is marked and in sight (${seen.bar})`);
        if (want.cameras) {
          const [icons, labels] = want.cameras === "red-light" ? [18, ["Red light camera", "Illegal right turns"]] : [33, ["Speed camera"]];
          check(seen.icons === icons && seen.labels.join() === labels.join(), `${w}: step ${n}: ${icons} camera icons, labelled ${labels.join(" and ")} (${seen.icons}, ${seen.labels})`);
          check(!seen.hidden && !seen.cut, `${w}: step ${n}: no label covers another camera or runs off the screen (${seen.hidden}, ${seen.cut})`);
        }
      }
      if (want.crash && !got.error) {
        const card = await frame().evaluate(() => { const el = document.querySelector("[data-card]"), r = el.getBoundingClientRect(), m = el.querySelector(".sst-mark"), k = m && m.getBoundingClientRect(); return { text: el.textContent, inView: r.top >= 0 && r.bottom <= innerHeight, mark: k && k.top >= r.top - 1 && k.bottom <= r.bottom + 1 && m.textContent }; });
        check(/Aug 12, 2022/.test(card.text) && card.inView, `${w}: step ${n}: the crash card is open and on screen`);
        if (want.mark) check(/Primary factor/.test(card.mark || ""), `${w}: step ${n}: the primary factor line is marked, in view`);
      }
      if (got.error) { check(false, `${w}: step ${n}: the frame answers (${got.error})`); continue; }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const filterOk = Object.entries(want.filter || {}).every(([k, v]) => same(got.s.filter[k], v));
      check(got.s.view === (want.view || "injuries") && filterOk && (!want.hin || same(got.s.hin, want.hin)) && (!want.chart || same(got.s.chart, want.chart)),
        `${w}: step ${n}: the map takes the step's state (view ${got.s.view}, filter ${JSON.stringify(got.s.filter).slice(0, 90)}, chart ${JSON.stringify(got.s.chart)})`);
      check(got.drawn > 0 && got.headline.trim().length > 0, `${w}: step ${n}: the map draws (${got.drawn} features) under a headline ("${got.headline.slice(0, 60)}")`);
      const printed = stops[i].alone ? counts(stops[i].md) : [];
      if (got.people != null && printed.length) {
        check(printed.every((x) => x === got.people || x === got.killed),
          `${w}: step ${n}: its words' counts ${JSON.stringify(printed)} are the map's own (${got.people} people, ${got.killed} killed)`);
      }
    }
    // Exit collapses the story to a thumbnail of its map, and what follows it is on screen.
    await toStep(page, 1);
    await page.waitForTimeout(700);
    await page.click(".ms-exit");
    await page.waitForTimeout(1200);
    const lr = await page.evaluate(() => {
      const box = document.querySelector(".ms"), g = box.querySelector(".ms-graphic").getBoundingClientRect(), f = box.querySelector("iframe").getBoundingClientRect();
      return { collapsed: box.classList.contains("is-collapsed"), w: Math.round(g.width), h: Math.round(g.height), frame: Math.round(f.width), button: box.querySelector(".ms-replay").getClientRects().length > 0, end: Math.round(box.getBoundingClientRect().bottom) };
    });
    check(lr.collapsed && lr.w <= 280 && lr.h <= 160 && Math.abs(lr.frame - lr.w) < 4 && lr.button && lr.end < h * 0.45, `${w}: Exit collapses the story to a thumbnail (${JSON.stringify(lr)})`);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `injury-exit-${w}.png`) });
    if (errors.length) check(false, `${w}: no page errors (${errors.join(" | ").slice(0, 200)})`);
    await page.close();
  }

  // Every [N] is a snap point (Bryan, 2026-12-10): a small turn of the wheel, or a swipe, goes from each stop to the
  // next one's start and no further, all the way through. With a mouse the story's own scroll does it, and on a touch
  // screen the browser's snapping.
  for (const touch of [false, true]) {
    const tag = touch ? "swipe" : "wheel", [w, h] = touch ? [390, 844] : [1366, 768];
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll(".ms-text").length && document.querySelector(".ms-graphic iframe"), null, { timeout: 15000 });
    await toStep(page, 0);
    await page.waitForTimeout(2500);
    const at = () => page.evaluate(() => { const top = document.querySelector(".prose").getBoundingClientRect().top, st = [...document.querySelectorAll(".ms-step")]; return { on: st.findIndex((s) => Math.abs(s.getBoundingClientRect().top - top) <= 2), active: st.findIndex((s) => s.classList.contains("is-active")) }; });
    const css = await page.evaluate(() => ({ type: getComputedStyle(document.querySelector(".prose")).scrollSnapType, coarse: matchMedia("(pointer: coarse)").matches, points: [...document.querySelectorAll(".ms-step")].filter((s) => /start/.test(getComputedStyle(s).scrollSnapAlign) && getComputedStyle(s).scrollSnapStop === "always").length }));
    check(css.points === stops.length && css.coarse === touch && /^y/.test(css.type) === touch, `${tag}: ${stops.length} snap points, one a stop (${JSON.stringify(css)})`);
    const cdp = await ctx.newCDPSession(page), missed = [];
    if (!touch) await page.mouse.move(w / 2, h / 2);
    for (let i = 1; i < stops.length; i++) {
      if (touch) {
        // A finger moving up 260 pixels, event by event: headless Chrome's own synthesized swipe doesn't scroll the page.
        const finger = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: w / 2, y }] });
        await finger("touchStart", 700);
        for (let k = 1; k <= 13; k++) { await finger("touchMove", 700 - 20 * k); await page.waitForTimeout(16); }
        await finger("touchEnd");
      }
      else for (let k = 0; k < 4; k++) { await page.mouse.wheel(0, 40); await page.waitForTimeout(30); }
      await page.waitForTimeout(2400);
      const got = await at();
      if (got.on !== i || got.active !== i) missed.push(`${i + 1}: on ${got.on + 1}, showing ${got.active + 1}`);
      if (got.active !== i) { await toStep(page, i); await page.waitForTimeout(2400); }
    }
    check(!missed.length, `${tag}: each one goes one stop, to its start (${missed.join("; ") || stops.length + " stops"})`);
    await ctx.close();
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
