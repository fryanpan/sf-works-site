#!/usr/bin/env node
// The comfort map's story step with a corner and panel: true (Part 1's Kearny and Commercial card, moved from Stockton
// and Broadway with Bryan's approval, 2026-12-14) shows the corner's
// details on a phone as well as on a laptop (Bryan, 2026-12-09, on the board's comfort story: "No details in mobile
// view of Stockton and Broadway?").
//
// The map is framed as the story frames it (src/safety-map/flow-story.mjs, ?story&flow) and sent the step's state by
// postMessage from its parent, with the padding the story sends. At both widths:
//
//   - the corner's panel shows its name, its walking grade, why it was graded that way down to the Score row, and the
//     street picture, all of it inside the frame and, on a phone, in about the top third (Bryan, 2026-12-11: "keep the
//     scoring panel simple", "It must fit on a phone without cutting off the score row"), and nothing else;
//   - the story key stays clear of the panel, the panel's words stay clear of Exit, and the picked corner lands on the
//     map where the panel doesn't cover it (tool UX Fail Check 4).
// Then its two biggest stress factors are marked in the panel and named beside it, clear of everything, as many as the
// step asks for and the ones the panel's own points say.
// And the Intro to Biking step's callouts sit inside the frame, clear of Exit, the key and the left column's panels,
// each with its street's figure from the data.
//
// The page is rendered by the site's own page module. Run: node tests/comfort-story-phone-panel-browser-test.mjs.
// SHOTS=<folder> writes a screenshot at each width. Needs Playwright's Chromium.

import path from "node:path";
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";

const SHOTS = process.env.SHOTS || "";
const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const { CALLOUTS } = await import("../src/comfort-map/callouts.mjs");
const { calloutShare } = await import("../src/comfort-map/story.mjs");
const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const add = (p, body, type) => files.set(p, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type: type || typeOf(p) });
add(comfort.path + "/", await comfort.render(), "text/html; charset=utf-8");
for (const pg of await comfort.pages()) add(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
// The story's frame: the map in an iframe of the given size (headless Chrome ignores window widths under about 500 px,
// so a phone is a 390 px frame), with a stand-in for the story's words box where the story puts it.
add("/frame/", '<!doctype html><style>html,body{margin:0}iframe{display:block;border:0}</style><iframe id="f"></iframe>');
const server = http.createServer((req, res) => {
  const f = files.get(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": f.type, "cache-control": "no-store" });
  res.end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port;

let failures = 0;
function check(ok, what) { if (!ok) failures++; console.log((ok ? "  ok   " : "  FAIL ") + what); }

// Part 1's Kearny and Commercial step, as site/content/transportation/safer-streets-whitepaper/part-1/comfort.mdx has it.
const PT = [-122.40471, 37.79402];
const STATE = { mode: "walk", d: 3, corner: PT, panel: true, camera: { center: PT, zoom: 17 } };
const STEPS = [["JFK Promenade", "Slow Sanchez", "Portola painted lane"], ["JFK Promenade", "Valencia", "17th Street Quick Build"]];
// The padding flow-story.mjs's pad() sends, and where its Exit button sits.
const PROFILES = [
  { label: "1366x768", w: 1366, h: 768, pad: { top: 72, right: 24, bottom: 30, left: 448 }, exit: { left: 1275, top: 12, right: 1347, bottom: 56 } },
  ...[844, 667].map((h) => ({ label: `390x${h} phone`, w: 390, h, phone: true, pad: { top: 84, right: 12, bottom: 36, left: 12 }, exit: { left: 310, top: 8, right: 382, bottom: 52 } })),
];

const inside = (p, r) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const browser = await chromium.launch();
try {
  for (const prof of PROFILES) {
    const page = await browser.newPage({ viewport: { width: Math.max(prof.w, 520), height: prof.h } });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(BASE + "/frame/");
    await page.evaluate(({ prof, url }) => {
      const f = document.getElementById("f");
      f.style.width = prof.w + "px"; f.style.height = prof.h + "px";
      f.src = url;
    }, { prof, url: BASE + comfort.path + "/?story&flow" });
    const fr = await (await page.waitForSelector("#f")).contentFrame();
    await fr.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
    // Sent as the story sends it, from the frame's parent; answered with sfworks:comfort-idle once drawn.
    const send = (state) => page.evaluate(({ state, pad }) => new Promise((ok) => {
      const f = document.getElementById("f");
      const on = (e) => { if (e.data && e.data.type === "sfworks:comfort-idle") { removeEventListener("message", on); ok(true); } };
      addEventListener("message", on);
      setTimeout(() => ok(false), 60000);
      f.contentWindow.postMessage({ type: "sfworks:comfort-state", state, pad, cover: null, duration: 0 }, "*");
    }), { state, pad: prof.pad });
    const idle = await send(STATE);
    check(idle, `${prof.label}: the Kearny and Commercial step draws and says it is idle`);
    await fr.waitForSelector("#panel .dv-head h3", { timeout: 30000 }).catch(() => {});
    await fr.waitForTimeout(800);
    const r = await fr.evaluate((pt) => {
      const P = document.getElementById("panel"), map = document.getElementById("map").sfGL;
      const box = (el) => { if (!el) return null; const q = el.getBoundingClientRect(); return { left: q.left, top: q.top, right: q.right, bottom: q.bottom, width: q.width, height: q.height }; };
      const shown = (el) => !!el && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden" && el.getClientRects().length > 0;
      const head = P.querySelector(".dv-head"), img = P.querySelector(".dv-img"), key = document.getElementById("skey");
      const c = map.project(pt), mr = map.getContainer().getBoundingClientRect();
      return {
        W: innerWidth, H: innerHeight, panelShown: shown(P), panel: box(P), name: (P.querySelector(".dv-head h3") || {}).textContent || "",
        grade: (P.querySelector(".wgrade") || {}).textContent || "", head: box(head), img: box(img),
        imgThing: !!(img && img.querySelector("iframe")), keyShown: shown(key), key: box(key),
        total: box([...P.querySelectorAll("details.xing[open] .pts .pt.tot")].pop()), reasons: [...P.querySelectorAll("details.xing[open] .pts .pt")].filter(shown).length,
        extra: [...P.querySelectorAll(".tchart, .gloss, .mly-bs, details.xing:not([open]), .back")].filter(shown).length, cut: P.scrollHeight > P.clientHeight + 1,
        words: [...P.querySelectorAll("h3, .wgrade, summary, .pts span")].filter(shown).map(box),
        corner: { x: c.x + mr.left, y: c.y + mr.top },
      };
    }, PT);
    check(r.panelShown && r.panel.width > 0 && r.panel.height > 0, `${prof.label}: the corner's details panel shows (${r.panel ? Math.round(r.panel.width) + "x" + Math.round(r.panel.height) : "none"})`);
    check(/Kearny/.test(r.name) && /Commercial/.test(r.name), `${prof.label}: the panel names the corner ("${r.name}")`);
    check(/^[D-F]$/.test(r.grade), `${prof.label}: its walking grade shows, D to F ("${r.grade}")`);
    check(r.total && r.reasons >= 4 && r.total.bottom <= r.panel.bottom && !r.cut, `${prof.label}: its reasons show down to the Score row, uncut (${r.reasons} rows)`);
    check(r.imgThing && r.img && r.img.height > 40 && r.img.bottom <= r.panel.bottom + 1, `${prof.label}: its street picture shows whole`);
    check(!r.extra, `${prof.label}: and nothing else (${r.extra} other parts)`);
    check(r.panel && r.panel.right <= r.W + 1 && r.panel.bottom <= r.H + 1 && r.panel.left >= -1 && r.panel.top >= -1, `${prof.label}: the panel sits inside the frame`);
    if (prof.phone) check(r.panel.bottom <= Math.max(225, r.H / 3), `${prof.label}: the panel keeps to about the top third (${Math.round(r.panel.bottom)} px)`);
    check(!r.words.some((b) => overlap(b, prof.exit)), `${prof.label}: the panel's words stay clear of Exit`);
    check(!r.keyShown || !overlap(r.key, r.panel), `${prof.label}: the story key stays clear of the panel`);
    const clear = r.panel && !inside(r.corner, r.panel) && !(r.keyShown && inside(r.corner, r.key)) &&
      r.corner.x > 0 && r.corner.x < r.W && r.corner.y > 0 && r.corner.y < r.H;
    check(clear, `${prof.label}: the corner lands on the map clear of the panel and the key (at ${Math.round(r.corner.x)}, ${Math.round(r.corner.y)})`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `comfort-story-kearny-${prof.w}x${prof.h}.png`), clip: { x: 0, y: 0, width: prof.w, height: prof.h } });
    const LABELS = [["Wait for a gap", "No signal, long wait for a gap"], ["Lanes", "Wide road is hard to cross for seniors"]];
    await send({ ...STATE, factors: LABELS });
    await fr.waitForTimeout(500);
    const x = await fr.evaluate(() => {
      const q = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, text: el.textContent }; };
      const cells = [...document.querySelectorAll("#panel details.xing[open] .pts > span")].map((e) => e.textContent), rows = [];
      for (let i = 0; i + 2 < cells.length; i += 3) if (!["Base", "Score"].includes(cells[i])) rows.push([cells[i], parseFloat(cells[i + 2])]);
      return { W: innerWidth, H: innerHeight, marked: [...new Set([...document.querySelectorAll(".pts .fx")].map((e) => { const all = [...e.parentNode.children]; return all[all.indexOf(e) - (all.indexOf(e) % 3)].textContent; }))],
        numbered: document.querySelectorAll(".fx[data-n], .fx-card b").length,
        lines: [...document.querySelectorAll(".fx-lines polyline")].map((l) => (l.getAttribute("points") || "").trim().split(/[ ,]+/).length),
        cards: [...document.querySelectorAll(".fx-card")].map(q), panel: q(document.getElementById("panel")), key: getComputedStyle(document.getElementById("skey")).display === "none" ? null : q(document.getElementById("skey")) };
    });
    // Bryan's own labels, word for word, each pointing at its row, no numbers (Bryan, 2026-12-12 and 2026-12-14)
    check(JSON.stringify([...x.marked].sort()) === JSON.stringify([...new Set(LABELS.map((l) => l[0]))].sort()), `${prof.label}: the named rows are marked in the panel, each one a row it has (${x.marked})`);
    check(JSON.stringify(x.cards.map((c) => c.text).sort()) === JSON.stringify(LABELS.map((l) => l[1]).sort()) && !x.numbered, `${prof.label}: and labelled in Bryan's words, with no numbers (${x.cards.map((c) => c.text)})`);
    check(x.lines.length === LABELS.length && x.lines.every((n) => n >= 4), `${prof.label}: a line from each label to its row (${x.lines.join(",")})`);
    check(x.cards.length === LABELS.length && x.cards.every((c, k) => x.cards.every((d, j) => j === k || !overlap(c, d))) && x.cards.every((c) => c.left >= prof.pad.left - 12 && c.right <= x.W && c.top >= 0 && c.bottom <= x.H / (prof.phone ? 2 : 1) && !overlap(c, x.panel) && !overlap(c, prof.exit) && !(x.key && overlap(c, x.key))), `${prof.label}: clear of the panel, the key, Exit and the words`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `comfort-story-factors-${prof.w}x${prof.h}.png`), clip: { x: 0, y: 0, width: prof.w, height: prof.h } });
    await send(STATE);
    check(await fr.evaluate(() => !document.querySelector(".fx, .fx-card, .fx-lines")), `${prof.label}: and a step without factors drops them`);
    for (const names of STEPS) {
      const kept = await fr.evaluate(() => { const el = [...document.querySelectorAll(".callout")].find((x) => /JFK/.test(x.textContent)); window.__jfk = el; return !!el; });
      await page.evaluate(() => { window.__photos = null; addEventListener("message", (e) => { if (e.data?.type === "sfworks:story-photos") window.__photos = e.data.photos; }); });
      await send({ mode: "bike", min: names.includes("Valencia") ? 70 : 0, callouts: names });
      await fr.waitForTimeout(800);
      if (kept) check(await fr.evaluate(() => window.__jfk.isConnected), `${prof.label}: JFK Promenade stays on from one step to the next`);
      const c = await fr.evaluate(() => ({ W: innerWidth, H: innerHeight, lines: document.getElementById("map").sfGL.getSource("callouts")._data.geojson?.features.length ?? document.getElementById("map").sfGL.querySourceFeatures("callouts").length,
        list: [...document.querySelectorAll(".callout span, #skey")].map((el) => { const q = el.getBoundingClientRect(); return { text: el.id || el.textContent, left: q.left, top: q.top, right: q.right, bottom: q.bottom }; }) }));
      const key = c.list.find((x) => x.text === "skey"), labels = c.list.filter((x) => x !== key), photos = await page.evaluate(() => window.__photos);
      check(c.lines > names.length, `${prof.label}: the named streets' blocks are outlined (${c.lines})`);
      for (const o of names) {
        const want = `${o} (${Math.round(calloutShare(o).pct)}% comfortable)`, b = labels.find((x) => x.text === want);
        check(b && b.left >= prof.pad.left - 12 && b.top >= 0 && b.right <= c.W && b.bottom <= c.H && !overlap(b, prof.exit) && !overlap(b, key) && !labels.some((x) => x !== b && overlap(x, b)),
          `${prof.label}: the callout "${want}" shows, clear of everything (${JSON.stringify(b || labels.map((x) => x.text))})`);
        if (!CALLOUTS[o].photo) continue;
        const ph = (photos || []).find((x) => x.label === o);
        check(ph && b && ph.by && ph.href && ph.box[0] >= b.left - 1 && ph.box[1] >= b.top - 1 && ph.box[0] + ph.box[2] <= b.right + 1 && ph.box[1] + ph.box[3] <= b.bottom + 1 && ph.box[3] >= 60, `${prof.label}: with room in its card for its photo and credit (${JSON.stringify(ph)})`);
      }
    }
    await send(STATE);
    check(await fr.evaluate(() => !document.querySelector(".callout")), `${prof.label}: and a step without callouts drops them`);
    check(!errors.length, `${prof.label}: no script errors (${errors.slice(0, 2).join("; ")})`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures) { console.log(`comfort-story-phone-panel-browser-test: ${failures} failed`); process.exit(1); }
console.log("comfort-story-phone-panel-browser-test: all passed");
