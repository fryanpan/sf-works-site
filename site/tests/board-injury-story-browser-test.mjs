// The injury map's scroll story in Part 1.8 (Bryan, 2026-12-09: "Add a story for this map
// please based on existing stories and discoveries"), through the board's <MapStory map="street-safety"> and
// <MapStep> (content/transportation/safer-streets-whitepaper/components/) in a real browser, around the Street Safety
// map's story frame (src/pages/embed-street-safety.mjs storyFrame()). The story is the block in
// content/transportation/safer-streets-whitepaper/part-1/injuries.mdx, drawn in a stand-in board doc
// (tests/board-flow-story.mjs): a header and a scrolling column; the embeds list naming a `site` app door; the door
// serving the frame sandboxed, with a fetch bridge like the board's.
//
// The story's words scroll up over the map (flow-story.mjs; Bryan, 2026-12-11: "Have each panel scroll into view from
// the bottom. No more snapping", "Lose the next/prev buttons. Add a fixed 'Exit' button that skips over the whole
// story", "lose the titles on each text panel"). A step's words are one panel, and each part a "[2]" mark starts is
// another.
//
// At 1366 by 768 and 390 by 844, with reduced motion:
//   - the story has one panel per part, each with its words and no title;
//   - each panel, scrolled to: it is the only one on screen, whole, with Skip to End on screen too; the framed map gets
//     the panel's state (view, network, filters, chart), takes it, and draws people (or blocks) under a headline;
//   - in a step of one panel, every whole number of people its words print that the map counts (the people shown, or
//     the people killed) is the map's own count for that state, so the words and the map's headline never disagree;
//   - the map is pinned and fills the column, and nothing is wider than the screen;
// then that Skip to End collapses the story to a thumbnail with the text after it just below, and opens it again.
//
// Run: node tests/board-injury-story-browser-test.mjs. Needs Playwright's Chromium and the network (MapLibre and the
// basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const DOOR = "/workspaces/test/apps/site";
// The board serves the site under its app door, so the frame's data rides inline and its addresses carry the door.
process.env.SITE_BASE_PATH = DOOR;
// (set before the site modules load, since they read it once: so they are imported here, not at the top)
const { storyBlocks, panelsOf, boardHost, WHERE, LISTEN, ARRIVED, stateSent, skipToEnd } = await import("./board-flow-story.mjs");
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const blocks = storyBlocks("content/transportation/safer-streets-whitepaper/part-1/injuries.mdx", "street-safety");
if (blocks.length !== 1) throw new Error(`part-1/injuries.mdx has ${blocks.length} <MapStory map="street-safety"> blocks, not 1`);
const PANELS = panelsOf(blocks[0]);
const alone = (i) => PANELS.filter((p) => p.step === PANELS[i].step).length === 1;
const label = (i) => `panel ${i + 1} (step ${PANELS[i].step + 1}${PANELS[i].beat > 1 ? ", part " + PANELS[i].beat : ""})`;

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

const HOST = boardHost("street-safety", blocks[0]);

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
// Panel i in the middle of the screen, as a reader reads it.
const toPanel = (page, i) => page.evaluate((i) => document.querySelector(".ms-flow").sfStep(i), i);
// The whole numbers a step's words print beside "people" or "killed", e.g. "1,234 people", "61 were killed".
const counts = (text) => [...text.matchAll(/\b(\d{1,3}(?:,\d{3})*)\b(?= (?:people|of them|were killed|killed|died))/g)].map((x) => Number(x[1].replace(/,/g, "")));

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(LISTEN, "sfworks:sm-state");
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelector(".ms-flow .fl-panel") && document.querySelector(".ms-flow .fl-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its panels and frames the map`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    const texts = await page.evaluate(() => [...document.querySelectorAll(".ms-flow .fl-panel")].map((p) => p.textContent.replace(/\s+/g, " ").trim()));
    const wrong = PANELS.map((p, i) => (texts[i] === p.text ? null : `${label(i)}: "${(texts[i] || "").slice(0, 40)}"`)).filter(Boolean);
    check(texts.length === PANELS.length && !wrong.length, `${w}: one panel per part, each with its words and no title (${texts.length} of ${PANELS.length}${wrong.length ? "; " + wrong.join("; ") : ""})`);
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms-flow").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown != null, null, { timeout: 120000 }).then(() => true, () => false);
    check(loaded, `${w}: the framed map loads its data and draws a step`);
    if (!loaded) { console.log(errors.join("\n")); await page.close(); continue; }
    for (let i = 0; i < PANELS.length; i++) {
      const n = label(i);
      const before = await page.evaluate(() => document.querySelector(".ms-flow").sfShown);
      await toPanel(page, i);
      // a card's last panel sits, in the middle of the screen, right where a later part with no words of its own comes in
      // (step 3's "6", its hover on red lights), so either state is the panel's
      const arrived = await frame().waitForFunction(ARRIVED, [PANELS[i].state, ...PANELS[i].late], { timeout: 15000 }).then(() => true, () => false);
      if (i) await page.waitForFunction((b) => document.querySelector(".ms-flow").sfShown !== b, before, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(900);
      const sent = await frame().evaluate(() => (window.__states || []).slice(-1)[0]), want = stateSent(PANELS[i], sent);
      check(arrived, `${w}: ${n}: the map gets the panel's state (${JSON.stringify(sent).slice(0, 120)})`);
      const at = await page.evaluate(WHERE);
      check(at.showing.length === 1 && at.showing[0] === i, `${w}: ${n}: only its panel is on screen (${at.showing} of ${at.panels})`);
      check(at.text === PANELS[i].text, `${w}: ${n} shows its words: "${at.text.slice(0, 50)}..."`);
      check(!!at.box && at.box.top >= at.view.top - 1 && at.box.bottom <= at.view.bottom + 1 && at.box.left >= 0 && at.box.right <= at.vw, `${w}: ${n}: its panel is whole on screen`);
      check(at.exit.top >= at.view.top && at.exit.right <= at.vw && at.exit.bottom - at.exit.top >= 44, `${w}: ${n}: Skip to End stays on screen`);
      check(Math.abs(at.graphic.top - at.view.top) <= 2 && Math.abs(at.graphic.bottom - at.view.bottom) <= 2, `${w}: ${n}: the map is pinned and fills the column`);
      check(at.scrollWidth <= at.vw, `${w}: ${n}: nothing is wider than the screen`);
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
          const icons = [...document.querySelectorAll(".sst-cam")], labels = [...document.querySelectorAll(".sf-callout span, .sst-cam span")];
          const under = (l) => icons.filter((k) => { const a = r(k), b = r(l), x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2; return !k.contains(l) && x > b.left && x < b.right && y > b.top && y < b.bottom; }).length;
          return { bar: !bar ? "none" : r(bar).top >= chart.top - 1 && r(bar).bottom <= chart.bottom + 1 && r(bar).bottom <= innerHeight + 1 ? bar.dataset.key : "out of sight", icons: icons.length, labels: labels.map((l) => l.textContent), hidden: labels.reduce((n, l) => n + under(l), 0), cut: labels.filter((l) => r(l).left < 0 || r(l).right > innerWidth).length };
        });
        if (want.hover) check(seen.bar === want.hover, `${w}: ${n}: the bar for ${want.hover} is marked and in sight (${seen.bar})`);
        // one shared callout per kind of camera, none for right turns (Bryan, 2026-12-15; tests/injury-story-area-control-browser-test.mjs)
        if (want.cameras) {
          const [icons, labels] = want.cameras === "red-light" ? [18, ["Red light camera"]] : [33, ["Speed camera"]];
          check(seen.icons === icons && seen.labels.join() === labels.join(), `${w}: ${n}: ${icons} camera icons, labelled ${labels.join(" and ")} (${seen.icons}, ${seen.labels})`);
          check(!seen.hidden && !seen.cut, `${w}: ${n}: no label covers another camera or runs off the screen (${seen.hidden}, ${seen.cut})`);
        }
      }
      if (want.crash && !got.error) {
        const card = await frame().evaluate(() => { const el = document.querySelector("[data-card]"), r = el.getBoundingClientRect(), m = el.querySelector(".sst-mark"), k = m && m.getBoundingClientRect(); return { text: el.textContent, inView: r.top >= 0 && r.bottom <= innerHeight, at: [Math.round(r.top), Math.round(r.bottom), innerHeight], mark: k && k.top >= r.top - 1 && k.bottom <= r.bottom + 1 && m.textContent }; });
        check(/Aug 12, 2022/.test(card.text) && card.inView, `${w}: ${n}: the crash card is open and on screen (${JSON.stringify({ at: card.at, text: card.text.slice(0, 60) })})`);
        if (want.mark) check(/Primary factor/.test(card.mark || ""), `${w}: ${n}: the primary factor line is marked, in view`);
      }
      if (got.error) { check(false, `${w}: ${n}: the frame answers (${got.error})`); continue; }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const filterOk = Object.entries(want.filter || {}).every(([k, v]) => same(got.s.filter[k], v));
      check(got.s.view === (want.view || "injuries") && filterOk && (!want.hin || same(got.s.hin, want.hin)) && (!want.chart || same(got.s.chart, want.chart)),
        `${w}: ${n}: the map takes the step's state (view ${got.s.view}, filter ${JSON.stringify(got.s.filter).slice(0, 90)}, chart ${JSON.stringify(got.s.chart)})`);
      check(got.drawn > 0 && got.headline.trim().length > 0, `${w}: ${n}: the map draws (${got.drawn} features) under a headline ("${got.headline.slice(0, 60)}")`);
      const printed = alone(i) ? counts(PANELS[i].text) : [];
      if (got.people != null && printed.length) {
        check(printed.every((x) => x === got.people || x === got.killed),
          `${w}: ${n}: its words' counts ${JSON.stringify(printed)} are the map's own (${got.people} people, ${got.killed} killed)`);
      }
    }
    // Skip to End leaves a thumbnail of the map with the text after the story just below it, and its button opens it again.
    const { left, again } = await skipToEnd(page);
    check(left.w <= 280 && left.h >= 60 && left.h <= 160 && left.opens && left.at >= 0 && left.at < 0.4 * h && left.below >= 0 && left.below < 200, `${w}: Skip to End leaves a thumbnail of the map with the text after the story just below it (${JSON.stringify(left)})`);
    check(Math.abs(again[0]) <= 2 && again[1] > 0.95, `${w}: and its button opens the story again from the start (${again})`);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `injury-exit-${w}.png`) });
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
