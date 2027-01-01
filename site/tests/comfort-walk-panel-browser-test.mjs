#!/usr/bin/env node
// The comfort map's walking corner panel in a real browser, from the screenshot check of 2026-12-09:
//
//   - A signal crossing's Older residents row gives the 65+ share of residents within a quarter mile and the share of
//     them who can't finish ("70 feet in 32 s; 24 in 100 residents nearby are 65+, about 33 in 100 of them can't
//     finish"), and no panel line says "Estimated" (Bryan, 2026-12-09: "Estimated" in titles only).
//   - An uncontrolled crossing shows the same HCM points table with a "Wait for a gap" row in place of the signal wait
//     (Bryan, 2026-12-09: "We want values comparable across control types"), the wait's own grade on that row, and a
//     last row saying the wait set the letter where it grades worse than the score (Bryan, 2026-12-09, "Add HCM wait
//     grade").
//   - A crossing keeps its street's suffix: "Crossing Coleman St", as "Crossing Hudson Ave".
//   - At 1366x768, the imagery row is only as tall as its text when there's no image and at most 28vh with one, so
//     Detailed Reasons keeps usable height; in a 390 px frame (a phone) the panel's rows read without the imagery
//     taking the screen.
//
// The corners are picked from site/data/comfort-map/ by what they hold, not by a fixed id. The page is rendered by the
// site's own page module. Run: node tests/comfort-walk-panel-browser-test.mjs. Needs Playwright's Chromium.

import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";
import { ROOT } from "../scripts/lib/repo.mjs";

const SHOTS = process.env.SHOTS || "";   // a folder to write screenshots to, for a person to look at
const DIR = path.join(ROOT, "site", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(path.join(DIR, ...p), "utf8"));
const corners = read("corners.json"), idx = {};
corners.node.forEach((n, k) => { idx[n] = k; });
let sig = null, gapCorner = null, block = null, noImg = null, bare = null;
for (const t of read("blocks.json").tiles) {
  const T = read("tiles", t + ".json");
  for (const [node, cd] of Object.entries(T.c)) {
    for (const r of cd.r) {
      const f = r[5] && r[5][3];
      if (!f || r[6] !== 2 || r[5][1] == null) continue;
      const older = f.terms && f.terms.pts.find((q) => q[0] === "older");
      if (!sig && f.corner_control === "signal" && older && older[2][0] > 0.05 && older[2][4] !== "citywide") sig = { k: idx[node], cant: older[2][0], ft: older[2][1], s: older[2][2], share: older[2][3] };
      // a stop sign with no marked crosswalk, graded one letter lower (lib/walk_comfort.py)
      if (!bare && f.terms && f.terms.no_crosswalk && r[5][1] > f.terms.score_grade) bare = { k: idx[node], g: r[5][1], was: f.terms.score_grade };
      // the imagery checks need a corner with no street image (most corners carry one since 065ae911)
      if (!noImg && cd.m && !cd.m.length) noImg = idx[node];
      const gapRow = f.terms && f.terms.pts.find((q) => q[0] === "gap");
      // a crossing the wait sets the letter of (Bryan, 2026-12-09, "Add HCM wait grade"), so the last row shows
      if (!gapCorner && f.corner_control === "uncontrolled" && gapRow && gapRow[2] >= 1 && gapRow[2] <= 600 &&
          f.terms.wait_grade > f.terms.score_grade && r[5][1] === f.terms.wait_grade && f.terms.wait_all <= 600)
        gapCorner = { k: idx[node], gap: gapRow[2], wg: f.terms.wait_grade, all: f.terms.wait_all };
    }
  }
  for (const [i, b] of Object.entries(T.b || {})) if (!block && JSON.stringify(b.m || []).match(/"\d{6,}"/)) block = +i;
}
if (!sig || !gapCorner || block == null || noImg == null || !bare) throw new Error("no corner or block to test: " + JSON.stringify({ sig, gapCorner, block, noImg, bare }));

const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const add = (p, body, type) => files.set(p, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type: type || typeOf(p) });
add(comfort.path + "/", await comfort.render(), "text/html; charset=utf-8");
for (const pg of await comfort.pages()) add(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
const server = http.createServer((req, res) => {
  const f = files.get(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": f.type, "cache-control": "no-store" });
  res.end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port;
const url = (q) => BASE + comfort.path + "/?" + q;
// a phone: the page in a 390 px frame (headless Chrome ignores window widths under about 500 px)
add("/phone/", `<!doctype html><style>html,body{margin:0}iframe{border:0;width:390px;height:844px}</style><iframe id="f"></iframe>`);

let failures = 0;
function check(ok, what) { if (!ok) failures++; console.log((ok ? "  ok   " : "  FAIL ") + what); }
const GRADES = ["A", "B", "C", "D", "E", "F"];
const panelReady = (fr) => fr.waitForSelector("#panel .dv-rows", { timeout: 90000 }).then(() => fr.waitForTimeout(800));
const heights = (fr) => fr.evaluate(() => Object.fromEntries(["dv-head", "dv-img", "dv-rows"].map((c) => [c, document.querySelector("." + c).getBoundingClientRect().height])));
const openAll = (fr) => fr.evaluate(() => document.querySelectorAll("#panel details.xing").forEach((d) => { d.open = true; }));

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));

  // ---- a signal corner with no street image ----
  await page.goto(url("mode=walk&corner=" + sig.k));
  await panelReady(page);
  await openAll(page);
  const older = await page.evaluate(() => [...document.querySelectorAll("#panel .pts > span")].map((s) => s.textContent));
  // the 65+ share of residents within a quarter mile, then how many of them can't finish (Bryan, 2026-12-09)
  check(typeof sig.share === "number", `signal corner ${sig.k}: the tiles carry its local 65+ share`);
  const want = sig.ft + " feet in " + sig.s + " s; " + Math.round(sig.share * 100) + " in 100 residents nearby are 65+, about " + Math.max(1, Math.round(sig.cant * 100)) + " in 100 of them can't finish";
  // each crossing's table has its own Older residents row: label, value, points
  check(older.some((t, j) => t === "Older residents" && older[j + 1] === want), `signal corner ${sig.k}: Older residents row reads "${want}"`);
  check(!/Estimated/.test(await page.locator("#panel .dv-rows").innerText()), "no panel line says Estimated");
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "walk-signal-1366.png") });
  // ---- a corner with no street image ----
  await page.goto(url("mode=walk&corner=" + noImg));
  await panelReady(page);
  let h = await heights(page);
  check(h["dv-img"] < 120, `1366x768, no image: the imagery row is its text's height (${Math.round(h["dv-img"])} px)`);
  check(h["dv-rows"] >= 200, `1366x768, no image: Detailed Reasons gets ${Math.round(h["dv-rows"])} px`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "walk-signal-noimg-1366.png") });

  // ---- an uncontrolled crossing: the same HCM table, a wait for a gap ----
  await page.goto(url("mode=walk&corner=" + gapCorner.k));
  await panelReady(page);
  await openAll(page);
  const cells = await page.evaluate(() => [...document.querySelectorAll("#panel .pts > span")].map((s) => s.textContent));
  const shownWait = (v) => (v < 10 ? Math.round(v * 10) / 10 : [5, 10, 20, 30, 45].some((c) => Math.abs(v - c) < 1) ? v.toFixed(1) : Math.round(v)) + " s";   // gapWait()
  const gapWant = shownWait(gapCorner.gap);
  check(cells.some((t, j) => t === "Wait for a gap" && cells[j + 1] === gapWant), `uncontrolled corner ${gapCorner.k}: a "Wait for a gap" row reading ${gapWant}`);
  // the graded wait is the all-ages one, on the Older residents row (Bryan, 2026-12-14, "Add slower walkers")
  const allWant = "; all ages " + shownWait(gapCorner.all) + ", grade " + "ABCDEF"[gapCorner.wg];
  check(cells.some((t, j) => t === "Older residents" && cells[j + 1].endsWith(allWant)), `uncontrolled corner ${gapCorner.k}: the Older residents row ends "${allWant}"`);
  // the wait's grade is worse than the score's, so the last row says the wait set the letter
  check(cells.some((t, j) => t === "Grade" && cells[j + 1] === "ABCDEF"[gapCorner.wg] + ", set by the wait"), `uncontrolled corner ${gapCorner.k}: the last row says the wait set the letter`);
  if (SHOTS) {
    await page.locator("#panel .pts").first().evaluate((e) => e.lastElementChild.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: path.join(SHOTS, "walk-gap-1366.png") });
  }
  check(!cells.includes("Marked crosswalk"), "no Jensen rows in the points table");
  const rows = await page.locator("#panel .dv-rows").innerText();
  check(!/Danish|Jensen|the better counts/.test(rows), "no Jensen grade in the panel");
  const names = await page.evaluate(() => [...document.querySelectorAll("#panel details.xing .xn")].map((s) => s.textContent));
  check(names.length > 0 && names.every((s) => /\s(St|Ave|Blvd|Way|Dr|Rd|Ter|Pl|Ln|Ct|Hwy|Plz|Aly|Cir|Row|Walk|Path|Sq)$/.test(s) || /^Crossing Avenue [A-Z]$/.test(s) || !/\s/.test(s.replace(/^Crossing /, ""))),   // Treasure Island's Avenue D is its whole name
    `crossings keep their street suffix: ${names.join(", ")}`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "walk-allway-1366.png") });

  // ---- a stop sign with no marked crosswalk: the letter before, the letter after and why ----
  await page.goto(url("mode=walk&corner=" + bare.k));
  await panelReady(page);
  await openAll(page);
  const low = await page.evaluate(() => [...document.querySelectorAll("#panel .pts > span")].map((s) => s.textContent));
  check(low.some((t, j) => t === "Score" && low[j + 1].startsWith("Grade " + "ABCDEF"[bare.was] + ":")), `stop sign corner ${bare.k}: the score's own letter, ${"ABCDEF"[bare.was]}`);
  check(low.includes("ABCDEF"[bare.g] + ", one letter lower: no marked crosswalk"), `stop sign corner ${bare.k}: the last row gives ${"ABCDEF"[bare.g]} and why`);
  check(/Crosswalk\s+Not marked/.test(await page.locator("#panel .dv-rows").innerText()), `stop sign corner ${bare.k}: the crosswalk reads "Not marked"`);
  if (SHOTS) {
    await page.evaluate(() => [...document.querySelectorAll("#panel .pts > span")].find((s) => /one letter lower/.test(s.textContent)).scrollIntoView({ block: "center" }));
    await page.screenshot({ path: path.join(SHOTS, "walk-bare-1366.png") });
  }

  // ---- a block with a street image: the image is capped, the rows keep room ----
  await page.goto(url("mode=walk&block=" + block));
  await panelReady(page);
  await page.waitForSelector("#panel .mly-f", { timeout: 30000 });
  h = await heights(page);
  check(h["dv-img"] <= 0.28 * 768 + 1, `1366x768, with an image: the imagery row is at most 28vh (${Math.round(h["dv-img"])} px)`);
  check(h["dv-rows"] >= 120, `1366x768, with an image: the panel's rows get ${Math.round(h["dv-rows"])} px`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "walk-block-img-1366.png") });
  check(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));

  // ---- a phone ----
  const ph = await browser.newPage({ viewport: { width: 420, height: 844 } });
  await ph.goto(BASE + "/phone/");
  await ph.evaluate((u) => { document.getElementById("f").src = u; }, url("mode=walk&corner=" + noImg));
  const fr = await (await ph.waitForSelector("#f")).contentFrame();
  await panelReady(fr);
  h = await heights(fr);
  check(h["dv-img"] < 120, `390 wide, no image: the imagery block is its text's height (${Math.round(h["dv-img"])} px)`);
  const rowsVisible = await fr.evaluate(() => { const r = document.querySelector("#panel .dv-rows details.xing"); return !!r && r.getBoundingClientRect().width > 300; });
  check(rowsVisible, "390 wide: the crossing rows span the frame");
  if (SHOTS) {
    await fr.evaluate(() => document.querySelector("#panel .dv-rows").scrollIntoView());
    await ph.screenshot({ path: path.join(SHOTS, "walk-signal-390.png") });
    await ph.evaluate((u) => { document.getElementById("f").src = u; }, url("mode=walk&corner=" + bare.k));
    await fr.waitForURL(/corner=/); await ph.waitForTimeout(6000); await openAll(fr);
    await fr.evaluate(() => [...document.querySelectorAll("#panel .pts > span")].find((s) => /one letter lower/.test(s.textContent)).scrollIntoView({ block: "center" }));
    await ph.screenshot({ path: path.join(SHOTS, "walk-bare-390.png") });
  }
} finally {
  await browser.close();
  server.close();
}
if (failures) { console.log(`comfort-walk-panel-browser-test: ${failures} failed`); process.exit(1); }
console.log("comfort-walk-panel-browser-test: all passed");
