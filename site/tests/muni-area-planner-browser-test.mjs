#!/usr/bin/env node
// Muni Planner by Budget (src/pages/transportation-muni-area-planner.mjs) in a real browser: line edits work citywide,
// in a district and in a neighborhood, and the neighborhoods' trip files load on the board's copy.
//
// Bryan, 2026-12-06, on the planner: "Line-level editing should work citywide and at neighborhood or district level".
// So with twice the buses on the 8 in the address, each view's headline is the figure src/muni-area-model.mjs works out
// for that view's own residents, and switching views keeps the edit. And on the same page the board showed "Loading
// Bayview Hunters Point…" for good: the page asked for /transportation/muni/area-planner/<slug>.js at the host's root,
// which the board's copy (served under a SITE_BASE_PATH prefix, nothing at the root) doesn't have.
//
// Runs twice: as sf-works.org serves the page, and as the board does, built with SITE_BASE_PATH and served only under
// that prefix (this script runs itself again with the variable set).
//
//   node tests/muni-area-planner-browser-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium) and the network, for MapLibre and the basemap.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { ROOT } from "../scripts/lib/repo.mjs";
import { leverMaps, allocate, planFor, budgetRows, editDelta, editHoods, addEdits, viewRow } from "../src/muni-area-model.mjs";

const SELF = fileURLToPath(import.meta.url);
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
const { withBase } = await import("../scripts/site-files.mjs");
const pg = await import("../src/pages/transportation-muni-area-planner.mjs");

const files = new Map([[BASE + pg.path + "/", { body: withBase(pg.render()), type: "text/html; charset=utf-8" }]]);
const about = await import("../src/pages/transportation-muni-area-planner-about.mjs");
files.set(BASE + about.path + "/", { body: withBase(about.render()), type: "text/html; charset=utf-8" });
for (const p of pg.pages()) files.set(BASE + p.path, { body: p.html, type: "text/javascript" });
const server = http.createServer((req, res) => {
  const f = files.get(new URL(req.url, "http://x").pathname);
  if (!f) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": f.type }).end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = (q) => `http://127.0.0.1:${server.address().port}${BASE}${pg.path}/${q}`;
const where = BASE ? "board copy" : "sf-works.org copy";

// what each view's headline should read with an edit set, from the area files, as the page works it
const dir = path.join(ROOT, "site/data/muni-area-planner"), B = pg.BUDGET, PRICE = pg.linePrices();
const HOODS = B.hoods.map((h) => h.slug), DISTS = B.districts.map((d) => d.id), areas = {};
const area = (s) => areas[s] ||= (() => { const D = JSON.parse(fs.readFileSync(path.join(dir, `${s}.json`), "utf8")); return { D, M: leverMaps(D) }; })();
function expected(edits, by, id, dollars = 0, trip = "w") {
  const P = planFor(B, trip, by, id), a = allocate(P, dollars), F = budgetRows(B.trips[trip].today, P, a.n), deltas = {};
  for (const s of editHoods(edits, pg.LINE_HOODS)) deltas[s] = editDelta(area(s).D, area(s).M, edits, a.buses, PRICE, s, trip);
  const i = id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id);
  return [Math.round(viewRow(addEdits(F, deltas, HOODS, DISTS), by, i)[0]), Math.round(viewRow(budgetRows(B.trips[trip].today, P, a.n), by, i)[0])];
}
const peak8 = PRICE["8"].peak, twice8 = { 8: { b: peak8, k: 1, p: 0, scope: "area", stops: false } }, E8 = `e=8.${peak8}.1.0.a.0`;

const browser = await chromium.launch();
let failed = 0;
const ok = (c, msg) => { if (c) console.log(`ok: ${where}, ${msg}`); else { failed++; console.error(`FAIL: ${where}, ${msg}`); } };
// the headline once every trip file it waits for has loaded
async function headline(page) {
  await page.waitForFunction(() => { const c = document.getElementById("bp-chg"); return c && c.dataset.pending === "0" && /\d/.test(document.getElementById("bp-main").textContent); }, null, { timeout: 60000 }).catch(() => {});
  return page.evaluate(() => ({ n: +document.getElementById("bp-main").textContent.split(" of ")[0].replace(/[^\d]/g, ""), what: document.getElementById("bp-what").textContent, spent: document.getElementById("bp-spent").textContent, area: document.getElementById("bp-area").textContent, chg: document.getElementById("bp-chg").textContent, q: location.search }));
}
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));

  // the loading bug: Advanced on a neighborhood shows its lines, not "Loading …"
  await page.goto(url("?area=bayview-hunters-point&adv=1"));
  const lines = await page.waitForFunction(() => /Lines serving Bayview Hunters Point/.test(document.getElementById("bp-adv-body").textContent), null, { timeout: 30000 }).then(() => true, () => false);
  const text = (await page.textContent("#bp-adv-body")).slice(0, 60);
  ok(lines && (await page.locator("#bp-adv-body [data-line]").count()) > 5, `Advanced on Bayview Hunters Point lists its lines (${JSON.stringify(text)})`);

  // twice the buses on the 8, in each view: the headline is that view's residents' figure, and more than the budget's
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["District 10", "by=district&area=10&", "district", "10"], ["Bayview Hunters Point", "area=bayview-hunters-point&", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?${q}adv=1&${E8}`));
    const h = await headline(page), [want, base] = expected(twice8, by, id);
    ok(h.n === want && want > base && /line edits/.test(h.area), `${view} with the 8 doubled reads ${h.n} (want ${want}, budget alone ${base}; "${h.area}", "${h.chg}")`);
  }

  // a budget's gain and what it costs, for the city and for an area, and it says who is counted
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["Bayview Hunters Point", "&area=bayview-hunters-point", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?m=22${q}`));
    const h = await headline(page), [want] = expected({}, by, id, 22e6), c = /, \$([\d.]+)M to \$([\d.]+)M a year$/.exec(h.spent) || [];
    ok(h.n === want && /^\+[\d,]+ from today$/.test(h.chg) && /who work in San Francisco/.test(h.what) && +c[1] <= 22 && +c[2] > +c[1] && !/more buses in 2019/.test(h.spent), `${view} at $22 million reads ${h.n} (want ${want}; "${h.chg}", "${h.what}", "${h.spent}")`);
  }

  // every gain carries the caution while the check is redone; $0 has no gain to caution about
  const CAUTION = "Rough estimate. Gains near BART may be too high, most of all in the Excelsior, Outer Mission and the Mission. We're fixing this and redoing our accuracy check.";
  for (const [q, want] of [["", false], ["?m=22", true], ["?area=bernal-heights", false], ["?m=22&area=bernal-heights", true], ["?m=22&by=district&area=9", true]]) {
    await page.goto(url(q)); await headline(page);
    ok(await page.locator("#bp-one").isVisible() === want && await page.locator("#bp-one").textContent() === CAUTION, `the caution ${want ? "shows" : "is hidden"} at ${q || "$0"} (${await page.locator("#bp-area").textContent()})`);
  }
  ok(await page.locator("#bp-one a").getAttribute("href") === `${BASE}${about.path}#routed-whole` && about.render().includes('id="routed-whole"'), "the caution links to the accuracy section");
  // on a laptop and a phone it stays off the map and inside the page, in one place
  for (const [width, height] of [[1366, 768], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto(url("?m=22&area=excelsior")); await headline(page);
    const f = await page.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), n = r("#bp-one"), m = r(".maplibregl-map"); return { over: n.left < m.right && n.right > m.left && n.top < m.bottom && n.bottom > m.top, in: n.left >= 0 && n.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth, n: document.body.innerText.split("Gains near BART").length - 1, h: n.height }; });
    ok(!f.over && f.in && f.n === 1 && f.h > 0, `the caution stays off the map at ${width} wide (${JSON.stringify(f)})`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  await page.goto(url("?m=22"));
  const cityGain = (await headline(page)).chg.split(" ")[0];
  ok(cityGain === "+372" && about.render().includes(`${cityGain} is the sum of small shifts`), `the gain at $22 million is ${cityGain} on both pages`);

  // the about page's wide tables scroll inside themselves on a phone, not the page
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url("about/"));
  const [wide, tables] = await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelectorAll("table.tbl").length]);
  ok(tables > 0 && wide <= 390, `the about page fits a phone: ${wide}px of 390`);
  await page.setViewportSize({ width: 1366, height: 768 });

  // past the buses Muni already has, the low end buys the rest
  await page.goto(url("?m=300"));
  const big = await headline(page), a300 = allocate(planFor(B, "w", "hood", null), 300e6), n300 = Object.values(a300.buses).reduce((x, y) => x + y, 0), low = (a300.spent + (n300 - B.vehicle.spare) * B.vehicle.yearly) / 1e6;
  ok(n300 > B.vehicle.spare && big.spent.includes(`$${low.toFixed(1)}M to `) && big.spent.includes(`Muni ran ${B.vehicle.spare} more buses in 2019, so even the low cost includes buying the rest.`), `$300 million buys the buses past ${B.vehicle.spare} at the low end too ("${big.spent}")`);

  // a faster line that comes out behind says why, and one that comes out ahead doesn't
  await page.goto(url("?area=bayview-hunters-point&adv=1&e=9R.0.1.30.a.0.bayview-hunters-point"));
  const slow = await headline(page);
  ok(/^−/.test(slow.chg) === /Other lines keep today's times/.test(slow.chg), `a 9R 30% faster in Bayview, any loss explained ("${slow.chg}")`);

  // one edit set across views: District 10 to the Neighborhood switch keeps the 8 doubled, now citywide
  await page.goto(url(`?by=district&area=10&adv=1&${E8}`));
  await headline(page);
  await page.click('[data-by="hood"]');
  const sw = await headline(page), [city] = expected(twice8, "hood", null);
  ok(sw.n === city && sw.q.includes(E8), `switching from District 10 to Neighborhood keeps the edit: ${sw.n} (want ${city}), ${sw.q}`);

  // editing by hand citywide: pick the 8 in the list, slide its buses to twice today's
  await page.goto(url("?adv=1"));
  await page.waitForSelector("#bp-line", { timeout: 30000 });
  await page.selectOption("#bp-line", "8");
  await page.evaluate((v) => { const r = document.getElementById("bp-b"); r.value = v; r.dispatchEvent(new Event("input", { bubbles: true })); }, peak8);
  const hand = await headline(page);
  ok(hand.n === city && hand.q.includes(`e=8.${peak8}.1.0.`), `the 8's buses slid to +${peak8} citywide reads ${hand.n} (want ${city}), ${hand.q}`);
  ok(!errors.length, `no page errors${errors.length ? ": " + errors.join("; ") : ""}`);
} finally {
  await browser.close();
  server.close();
}

// and again as the board serves it
if (!BASE) {
  const r = spawnSync(process.execPath, [SELF], { stdio: "inherit", env: { ...process.env, SITE_BASE_PATH: "/workspaces/w-test/apps/d-test" } });
  if (r.status !== 0) failed++;
}
if (failed) { console.error(`${failed} failed`); process.exit(1); }
