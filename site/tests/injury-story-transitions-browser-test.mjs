// Part 1.8's injury story, its "Crash Details", "Top Causes" and "Pedestrian Violations" steps, in a stand-in board doc
// with motion on (tests/fixtures/injury-steps-story.mdx, the three steps as content/transportation/
// safer-streets-whitepaper/part-1/injuries.mdx carries them, with the callout below).
//
// 0. The crash card. Bryan, 2026-12-12, on Crash Details: "No details about the crash came up for this text box". The
//    step's crash (SFPD case 220540995) opens its card once the pointer has clicked it: who was hurt, on screen and
//    clear of the step's words; at the step's [2] its primary factor line is marked, in view and clear of the words.
// 1. No blink between causes. Bryan, 2026-12-12, on the hover beats: "During this section, all of the data blinks in
//    between switching to the next filtered item (e.g. pederstrian violation). That causes change blindness. ... Built
//    all transition in a way where there's no intermediate step." Every frame the map renders while it goes from one
//    hovered cause to the next is checked: its people are drawn (some feature on screen) and the map shows one of the
//    two causes, never all of them. The count over the key is that cause's people, the ones the map shows.
// 2. The callout. Bryan, 2026-12-12: "Add a callout on Pedestrian violation just slightly after the text appears". On
//    the Pedestrian Violations step a label comes in about a second after the step's map has drawn, not at once, to the
//    left of the chart and level with the Pedestrian violation bar, with a line ending at that bar; it holds still once
//    in; and it is gone at the step's next part.
//
// At 1366 by 768 and 390 by 844. Run: node tests/injury-story-transitions-browser-test.mjs. Needs Playwright's Chromium
// and the network (MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const DOOR = "/workspaces/test/apps/site";
process.env.SITE_BASE_PATH = DOOR;
const { storyBlocks, panelsOf, boardHost, LISTEN, ARRIVED } = await import("./board-flow-story.mjs");
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const blocks = storyBlocks("tests/fixtures/injury-steps-story.mdx", "street-safety");
if (blocks.length !== 1) throw new Error("the fixture has no <MapStory map=\"street-safety\"> block");
const PANELS = panelsOf(blocks[0]);
const hoverPanels = PANELS.map((p, i) => ({ i, hover: p.state.hover })).filter((p) => p.hover);
const calloutAt = PANELS.findIndex((p) => p.state.callout);
const crashAt = PANELS.findIndex((p) => p.state.crash), markAt = PANELS.findIndex((p) => p.state.mark === "factor");
if (hoverPanels.length < 3 || calloutAt < 0 || crashAt < 0 || markAt < 0) throw new Error(`the fixture lost its crash (${crashAt}, ${markAt}), hover beats (${hoverPanels.length}) or callout (${calloutAt})`);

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
const toPanel = (page, i) => page.evaluate((i) => document.querySelector(".ms-flow").sfStep(i), i);

// In the frame: from now on, at every frame the map renders, which causes its people layers name (in the heat map's
// filter and the icons' opacity, where a hovered cause lives) and how many people it draws.
const SAMPLE = () => {
  const ctl = window.__ctl, map = ctl.map(), S = window.SafetyMapState;
  const layers = S.layersFor(ctl.getState()).filter((id) => map.getLayer(id) && !/^(hin|worst|area-|hl-)/.test(id) && map.getLayoutProperty(id, "visibility") !== "none");
  window.__frames = [];
  if (window.__sampler) map.off("render", window.__sampler);
  window.__sampler = () => {
    let n = 0;
    try { n = map.queryRenderedFeatures({ layers }).length; } catch (e) { n = -1; }
    const props = JSON.stringify([map.getLayer("heat") && map.getFilter("heat"), map.getLayer("fan") && map.getPaintProperty("fan", "icon-opacity")]);
    window.__frames.push({ n, props });
  };
  map.on("render", window.__sampler);
};

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [390, 844]].filter(([w]) => !process.env.W || +process.env.W === w)) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "no-preference" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(LISTEN, "sfworks:sm-state");
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelector(".ms-flow .fl-panel") && document.querySelector(".ms-flow .fl-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its panels and frames the map`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms-flow").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown != null, null, { timeout: 120000 }).then(() => true, () => false);
    check(loaded, `${w}: the framed map loads its data and draws a step`);
    if (!loaded) { console.log(errors.join("\n")); await page.close(); continue; }

    // 0. The crash card, at the step's first part and at its [2], each against the words on screen.
    const cardAt = (want) => frame().evaluate((want) => {
      const el = document.querySelector("[data-card]"), r = el.getBoundingClientRect(), m = el.querySelector(".sst-mark");
      const head = [...el.querySelectorAll("li, p")].find((x) => /walking/.test(x.textContent));
      const box = (x) => { if (!x) return null; const b = x.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
      return { open: getComputedStyle(el).display !== "none" && /Aug 12, 2022/.test(el.textContent), card: box(el), head: box(head), mark: box(m), markText: m ? m.textContent : "", h: innerHeight };
    }, want);
    const panelBox = (i) => page.evaluate((i) => { const f = document.querySelector(".ms-flow .fl-graphic iframe").getBoundingClientRect(), p = document.querySelectorAll(".ms-flow .fl-panel")[i].getBoundingClientRect(); return { top: p.top - f.top, bottom: p.bottom - f.top, left: p.left - f.left, right: p.right - f.left }; }, i);
    const clear = (a, b) => !!a && !(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
    for (const [i, part] of [[crashAt, "first part"], [markAt, "[2]"]]) {
      await toPanel(page, i);
      await frame().waitForFunction(ARRIVED, PANELS[i].state, { timeout: 15000 }).catch(() => {});
      const opened = await frame().waitForFunction(() => /Aug 12, 2022/.test(document.querySelector("[data-card]").textContent), null, { timeout: 8000 }).then(() => true, () => false);
      await page.waitForTimeout(600);
      const c = await cardAt(), words = await panelBox(i);
      check(opened && c.open && c.card.top >= 0 && c.card.bottom <= c.h + 1, `${w}: Crash Details ${part}: the crash card is open and on screen (${JSON.stringify(c.card)})`);
      check(clear(c.head, words), `${w}: Crash Details ${part}: who was hurt shows, clear of the step's words (${JSON.stringify(c.head)} vs ${JSON.stringify(words)})`);
      if (i === markAt) check(/Primary factor/.test(c.markText) && clear(c.mark, words) && c.mark.top >= c.card.top - 1 && c.mark.bottom <= c.card.bottom + 1, `${w}: Crash Details [2]: the primary factor line is marked, in view and clear of the words (${JSON.stringify(c.mark)})`);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `injury-crash-${i}-${w}.png`) });
    }

    // 1. Each hover beat from the one before it, every rendered frame on the way.
    for (let i = markAt + 1; i <= hoverPanels[0].i; i++) {
      await toPanel(page, i);
      await frame().waitForFunction(ARRIVED, PANELS[i].state, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(i === hoverPanels[0].i ? 2500 : 1800);
    }
    for (let k = 1; k < hoverPanels.length; k++) {
      const a = hoverPanels[k - 1], b = hoverPanels[k];
      await frame().evaluate(SAMPLE);
      await toPanel(page, b.i);
      // a card's last panel may also carry a later part with no words of its own (the red light hover), which comes
      // in as the panel passes the middle of the screen: either is the panel's
      const ends = [PANELS[b.i].state, ...PANELS[b.i].late], hovers = [a.hover, ...ends.map((s) => s.hover)].filter(Boolean);
      const arrived = await frame().waitForFunction(ARRIVED, ends, { timeout: 15000 }).then(() => true, () => false);
      await page.waitForTimeout(1800);
      const frames = await frame().evaluate(() => { const map = window.__ctl.map(); map.off("render", window.__sampler); return window.__frames; });
      const cause = (f) => hovers.some((k) => f.props.includes(`"${k}"`));
      const blank = frames.filter((f) => f.n === 0).length, all = frames.filter((f) => !cause(f)).length;
      check(arrived && frames.length > 0, `${w}: ${a.hover} to ${b.hover}: the map gets the step and renders (${frames.length} frames)`);
      check(!blank && !all, `${w}: ${a.hover} to ${b.hover}: no frame is empty (${blank}) or shows every cause (${all}) on the way`);
      check(frames.length > 0 && hovers.slice(1).some((k) => frames[frames.length - 1].props.includes(`"${k}"`)), `${w}: ${a.hover} to ${b.hover}: the map ends on the panel's cause`);
      // The count over the key is of the people on the map: the hovered bar's, not everyone's.
      const count = await frame().evaluate(() => {
        const bar = document.querySelector(".sm-hit.sst-hot"), line = document.querySelector("[data-headline]").textContent;
        const num = (t) => Number(t.replace(/,/g, "")), all = window.__ctl.figures().people;
        return { line, all, shown: (line.match(/[\d,]+/g) || []).reduce((n, t) => n + num(t), 0), bar: bar ? num(bar.getAttribute("aria-label").match(/: ([\d,]+)/)[1]) : 0 };
      });
      check(count.bar > 0 && count.bar < count.all && count.shown === count.bar, `${w}: ${a.hover} to ${b.hover}: the count is the hovered bar's ${count.bar} people, not all ${count.all} ("${count.line}")`);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `injury-hover-${b.hover}-${w}.png`) });
    }

    // 2. The callout on Pedestrian Violations.
    const want = PANELS[calloutAt].state.callout;
    for (let i = hoverPanels[hoverPanels.length - 1].i + 1; i <= calloutAt; i++) {
      await toPanel(page, i);
      if (i < calloutAt) { await page.waitForTimeout(1500); continue; }
      // the step's map has drawn when its severity takes; the callout must not be there yet
      await frame().waitForFunction((sev) => window.__ctl.getState().filter.severity === sev, PANELS[i].state.filter.severity, { timeout: 15000 });
      const t0 = Date.now();
      const early = await frame().evaluate(() => !!document.querySelector(".sst-callout:not([hidden])"));
      const came = await frame().waitForFunction(() => document.querySelector(".sst-callout:not([hidden])"), null, { timeout: 8000 }).then(() => Date.now() - t0, () => -1);
      check(!early && came >= 600 && came <= 3000, `${w}: the callout comes in about ${want.after}s after the step's map draws, not at once (${early ? "already there" : came + " ms"})`);
      const at = async () => frame().evaluate((bar) => {
        const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
        const label = document.querySelector(".sst-callout"), line = document.querySelector(".sst-callout-line line"), chart = document.querySelector("[data-chart]");
        const hits = [...document.querySelectorAll(".sm-chart-hits .sm-hit")], hit = document.querySelector(`.sm-hit[data-key="${bar}"]`);
        const rect = hit && document.querySelectorAll('.sm-chart-slot g[aria-label="bar"] rect')[hits.indexOf(hit)];
        return { label: label && r(label), text: label && label.textContent, chart: r(chart), legend: r(document.querySelector(".sm-legend")), bar: rect && r(rect), end: line && [+line.getAttribute("x2"), +line.getAttribute("y2")], start: line && [+line.getAttribute("x1"), +line.getAttribute("y1")], vw: innerWidth };
      }, want.bar);
      const c1 = await at();
      if (!c1.label) { check(false, `${w}: the callout is drawn`); continue; }
      await page.waitForTimeout(1200);
      const c2 = await at();
      check(c1.text === want.text, `${w}: the callout reads "${want.text}" ("${c1.text}")`);
      check(!!c1.bar && c1.label.right <= c1.chart.left - 4 && c1.label.left >= 0, `${w}: the label sits left of the chart, on screen (${JSON.stringify(c1.label)}, chart left ${c1.chart.left})`);
      const overlaps = (p, q) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
      check(!overlaps(c1.label, c1.legend), `${w}: the label covers nothing in the key`);
      check(!!c1.bar && Math.abs(c1.end[1] - (c1.bar.top + c1.bar.bottom) / 2) <= 3 && Math.abs(c1.end[0] - c1.bar.left) <= 6, `${w}: its line ends at the ${want.bar} bar (${c1.end} vs bar ${JSON.stringify(c1.bar)})`);
      check(Math.abs(c1.start[0] - c1.label.right) <= 2, `${w}: its line starts at the label (${c1.start} vs label right ${c1.label.right})`);
      check(JSON.stringify(c1.label) === JSON.stringify(c2.label) && JSON.stringify(c1.end) === JSON.stringify(c2.end), `${w}: the callout holds still once in`);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `injury-callout-${w}.png`) });
      await toPanel(page, i + 1);
      await page.waitForTimeout(1500);
      check(await frame().evaluate(() => !document.querySelector(".sst-callout")), `${w}: the callout is gone at the step's next part`);
    }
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
console.log("\nall injury story transition checks passed");
