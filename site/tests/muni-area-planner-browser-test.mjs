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
import { leverMaps, allocate, planFor, countSeries, fasterCount, checksOf, budgetRows, editDelta, editHoods, addEdits, viewRow, purchases, aboutCount, twoFigures, lineNote, groups, leftOver, costLine, buyLine, fleetNote, overBudget } from "../src/muni-area-model.mjs";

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

// what each view's own gain should be with an edit set, and with the budget alone, from the area files, as the page
// works it (the headline gives it as a range, or as "about")
const dir = path.join(ROOT, "site/data/muni-area-planner"), B = pg.BUDGET, PRICE = pg.linePrices();
const HOODS = B.hoods.map((h) => h.slug), DISTS = B.districts.map((d) => d.id), areas = {};
const area = (s) => areas[s] ||= (() => { const D = JSON.parse(fs.readFileSync(path.join(dir, `${s}.json`), "utf8")); return { D, M: leverMaps(D) }; })();
function expected(edits, by, id, dollars = 0, trip = "w") {
  const P = planFor(B, trip, by, id), a = allocate(P, dollars), F = budgetRows(B.trips[trip].today, P, a.n), deltas = {};
  for (const s of editHoods(edits, pg.LINE_HOODS)) deltas[s] = editDelta(area(s).D, area(s).M, edits, a.buses, PRICE, s, trip);
  const i = id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id), T0 = B.trips[trip].today, base = i < 0 ? viewRow({ hood: T0.hood }, "hood", -1) : T0[by][i];
  const [now, plain] = [addEdits(F, deltas, HOODS, DISTS), budgetRows(T0, P, a.n)].map((x) => viewRow(x, by, i));
  return [Math.round(now[0] - base[0]), Math.round(plain[0] - base[0]), now];
}
// the count of faster trips a view shows: the full check's where it was over a tenth off
const CHK = checksOf(JSON.parse(fs.readFileSync(path.join(dir, "routed-plans.json"), "utf8")), B), shown = (r, by, id, dollars, trip, edited) => { const P = planFor(B, trip, by, id);
  return fasterCount(countSeries(B.trips[trip].today, P, id == null ? "hood" : by, id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id), id == null ? null : by === "district" ? CHK.district[trip][id] : trip === "w" ? CHK.hood[id] : null), allocate(P, dollars).n, dollars, edited ? [r[4], r[5]] : null); };
const peak8 = PRICE["8"].peak, twice8 = { 8: { b: peak8, k: 1, p: 0, scope: "area", stops: false } }, E8 = `e=8.${peak8}.1.0.a.0`;

const browser = await chromium.launch();
let failed = 0;
const ok = (c, msg) => { if (c) console.log(`ok: ${where}, ${msg}`); else { failed++; console.error(`FAIL: ${where}, ${msg}`); } };
// the headline once every trip file it waits for has loaded
async function headline(page) {
  await page.waitForFunction(() => { const c = document.getElementById("bp-chg"); return c && c.dataset.pending === "0" && c.dataset.own != null; }, null, { timeout: 60000 }).catch(() => {});
  return page.evaluate(() => ({ n: +document.getElementById("bp-chg").dataset.own, fast: document.getElementById("bp-fast").textContent, count: +document.getElementById("bp-fast").dataset.count, what: document.getElementById("bp-what").textContent, own: document.getElementById("bp-gain-own").textContent, buys: document.getElementById("bp-buys").textContent, spent: document.getElementById("bp-spent").textContent, avg: document.getElementById("bp-avg").textContent, area: document.getElementById("bp-area").textContent, line: document.getElementById("bp-chg").textContent + " today", q: location.search }))
    .then((h) => ({ ...h, chg: h.line.replace(/ (?:with|whether more would have|in who has) a safe alternative(, rough estimate)?, on top of (?:about )?[\d,]+ today.*$/, "$1") }));   // the gain, and the line it opens
}
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));

  // the loading bug: Advanced on a neighborhood shows its lines, not "Loading …"
  await page.goto(url("?area=bayview-hunters-point&adv=1"));
  const lines = await page.waitForFunction(() => /Lines serving Bayview Hunters Point/.test(document.getElementById("bp-adv-body").textContent), null, { timeout: 30000 }).then(() => true, () => false);
  const text = (await page.textContent("#bp-adv-body")).slice(0, 60);
  // the headline: people whose Muni trip would be a minute or more faster, out of everyone, with what they save, and the gain in
  // safe alternatives under it, smaller (Bryan, 2026-12-06: "should show people with more convenient trip out of total people")
  for (const [q, by, id, m, t] of [["?m=22", "hood", null, 22, "w"], ["?m=50&by=district&area=10", "district", "10", 50, "w"], ["?m=50&trip=h", "hood", null, 50, "h"], ["?m=10&area=excelsior", "hood", "excelsior", 10, "w"]]) {
    await page.goto(url(q)); const h = await headline(page), [r2, , r0] = expected({}, by, id, m * 1e6, t), c = shown(r0, by, id, m * 1e6, t), r = Object.assign([...r0], { 4: c.people, 5: c.minutes });
    const size = await page.evaluate(() => ["bp-fast", "bp-chg"].map((x) => parseFloat(getComputedStyle(document.getElementById(x)).fontSize)));
    ok(h.fast === aboutCount(r[4]) && h.count === Math.round(r[4]) && h.avg === `The faster trips save ${(r[5] / r[4]).toFixed(1)} minutes on average. ` && h.what === `of about ${twoFigures(r[2]).toLocaleString("en-US")} ${t === "w" ? "commuters" : "high school students"} would have a Muni trip at least a minute faster if they took it.${t === "w" ? " Most commuters don't ride Muni today." : " This counts students who could ride, not only riders."}${r[4] < 10 * r2 ? " Many more would save less." : ""}` && size[0] > 1.5 * size[1], `${q}: "${h.fast} ${h.what}", then "${h.chg}"`);
  }
  // few or none a whole minute faster beside a gain: many trips save less, and the page says so
  for (const [q, id, m, by] of [["?m=5&by=district&area=2", "2", 5, "district"], ["?m=5&by=district&area=1", "1", 5, "district"]]) {
    await page.goto(url(q)); const h = await headline(page), [gain, , r] = expected({}, by, id, m * 1e6);
    ok(gain >= 1 && r[4] < 10 * gain && (r[4] >= 9.5 || h.fast === "Almost no change" && h.what.startsWith("Fewer than 10 of about ")) && h.what.endsWith(Math.round(r[4]) ? " Many more would save less." : "at least a minute faster if they took it. Many would save less."), `${q}: "${h.fast} ${h.what}", then "${h.chg}"`);
  }
  await page.goto(url("?area=bayview-hunters-point&adv=1"));
  await page.waitForFunction(() => /Lines serving Bayview Hunters Point/.test(document.getElementById("bp-adv-body").textContent), null, { timeout: 30000 }).catch(() => {});
  ok(lines && (await page.locator("#bp-adv-body [data-line]").count()) > 5, `Advanced on Bayview Hunters Point lists its lines (${JSON.stringify(text)})`);

  // twice the buses on the 8, in each view: the headline is that view's residents' figure, and more than the budget's
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["District 10", "by=district&area=10&", "district", "10"], ["Bayview Hunters Point", "area=bayview-hunters-point&", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?${q}adv=1&${E8}`));
    const h = await headline(page), [want, base] = expected(twice8, by, id);
    ok(h.n === want && want > base && /line edits/.test(h.area) && h.chg === (want < 10 ? "Almost no change" : `about +${twoFigures(want).toLocaleString("en-US")}, rough estimate`), `${view} with the 8 doubled reads ${h.n} (want ${want}, budget alone ${base}; "${h.area}", "${h.chg}")`);
  }

  // a budget's gain and what it costs, for the city and for an area, and it says who is counted
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["Bayview Hunters Point", "&area=bayview-hunters-point", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?m=22${q}`));
    const h = await headline(page), [want] = expected({}, by, id, 22e6), c = /: \$([\d.]+)M a year to run, up to \$([\d.]+)M with buying them\.$/.exec(h.spent) || [];
    ok(h.n === want && /^\+[\d,]+ to \+[\d,]+ with a safe alternative, on top of about [\d,]+ today$/.test(h.line) && +c[1] <= 22 && +c[2] > +c[1], `${view} at $22 million reads ${h.n} (want ${want}; "${h.chg}", "${h.spent}")`);
  }

  // beside each line's added buses, what it runs and carries now and whether it runs at rush hours alone; whom the money is
  // spent for, and what the plan picks by, which isn't the headline's faster trips
  for (const [q, by, id, m, t, pick] of [["?m=50", "hood", null, 50, "w", "Buses are picked to give the most commuters a safe alternative for the money."], ["?m=50&by=district&area=10", "district", "10", 50, "w", "Every bus is picked for commuters in District 10, to give the most of them a safe alternative for the money. Each area's plan spends the whole budget on itself, so areas don't add up to the city."],
    ["?m=22&trip=h&area=excelsior", "hood", "excelsior", 22, "h", "Every bus is picked for high school students in Excelsior, to give the most of them a safe alternative for the money. Each area's plan spends the whole budget on itself, so areas don't add up to the city."]]) {
    await page.goto(url(q)); await headline(page);
    const got = await page.evaluate(() => ({ pick: document.getElementById("bp-pick").textContent, seen: document.getElementById("bp-pick").offsetHeight > 0 && document.querySelector(".bp-only").offsetHeight > 0, rows: [...document.querySelectorAll("#bp-buys li:not(.more):not([hidden])")].map((x) => x.textContent) }));
    const FACTS = pg.LINE_FACTS;
    const want = purchases(allocate(planFor(B, t, by, id), m * 1e6), {}, B.lines).rows.slice(0, 6).map((x) => `+${x.b} bus${x.b > 1 ? "es" : ""} on the ${x.name}${FACTS.find((l) => l.name === x.name).rush ? ", rush hours only" : ""}` + lineNote(FACTS.find((l) => l.name === x.name), B.lines[x.name].peak));
    ok(got.seen && got.pick === pick && JSON.stringify(got.rows) === JSON.stringify(want), `${q}: "${got.pick}", ${got.rows.join("; ")}`);
    if (q === "?m=50") ok(got.rows.includes("+15 buses on the 238 now, 2,700 weekday rides") && got.rows.includes("+17 buses on the 8BX, rush hours only12 now, 4,300 weekday rides"), "the 23's few riders and the 8BX's hours are in view");
  }

  // every view says how far to trust its gain, in one form: a range where checks give one, "not checked" where none does,
  // in words where the range goes below zero (its figures on the (i)), and nothing at $0
  const checked = /^We tested this plan 8 times with every bus running at once/, between = /and this one falls between/, only = (x) => new RegExp("^We added up what each line does on its own\\. We haven't tested " + x + " with every bus running at once\\."), range = /^\+[\d,]+ to \+[\d,]+$/, about1 = /^about \+[\d,]+, rough estimate$/;
  for (const [q, want, trust] of [["", range, checked], ["?m=22", range, checked], ["?m=10", /^about \+160, rough estimate$/, only("this budget")], ["?m=2&area=excelsior", /^Almost no change$/, only("this budget")], ["?m=22&area=lincoln-park", /^Almost no change$/, checked], ["?m=40", range, between], ["?m=300", range, checked], ["?m=400", about1, only("this budget")], ["?m=22&trip=h", range, checked],
    ["?m=10&area=excelsior", /^\+8 to \+38$/, checked], ["?m=20&area=excelsior", range, between], ["?m=22&area=excelsior", range, checked], ["?m=30&area=excelsior", /^about \+36, rough estimate$/, only("this budget")],
    ["?m=10&area=portola", /^\+1 to \+18$/, checked], ["?m=10&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, checked], ["?m=4&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, checked], ["?m=8&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, between],
    ["?m=22&trip=h&area=bernal-heights", /^Almost no change$/, only("a neighborhood's student plan")], ["?m=22&by=district&area=9", about1, only("this budget")],
    ["?m=22&by=district&area=10", /^\+88 to \+140$/, checked], ["?m=50&by=district&area=10", /^\+180 to \+210$/, checked], ["?m=30&by=district&area=10", range, between], ["?m=50&trip=h&by=district&area=10", /^\+17 to \+23$/, checked], ["?m=50&trip=h&by=district&area=1", about1, only("this district's student plan")],
    ["?m=10&area=excelsior&adv=1&e=8.6.1.0.a.0.excelsior", about1, only("line edits")]]) {
    await page.goto(url(q)); const h = await headline(page);
    ok(want.test(h.chg) && trust.test(h.own) && await page.locator("#bp-gain-i").isVisible(), `${q || "as it opens"} reads "${h.line}", "${h.own}"`);
  }
  // where the full check of an area's plan counted over a tenth more or fewer faster trips, the count shown is the check's, and at
  // a budget or edit it can't speak for the page calls its own count rough, in plain sight
  for (const [q, want, rough, test] of [["?m=50&by=district&area=2", "4,800", false, "is from that test too"], ["?m=50&by=district&area=5", "4,100", false, "is from that test too"], ["?m=22&area=excelsior", "1,900", false, "is from that test too"], ["?m=16&area=excelsior", null, false, "is set by those tests too"], ["?m=50&by=district&area=10", null, false, ""], ["?m=50", null, false, ""],
    ["?m=30&by=district&area=2", null, true, "At $50 million that test found about 4,800 faster trips."], ["?m=20&by=district&area=2", null, true, ""], ["?m=30&area=excelsior", null, true, "At $22 million that test found about 1,900 faster trips."], ["?m=22&area=excelsior&adv=1&e=8.6.1.0.a.0.excelsior", null, true, "At $22 million that test found about 1,900 faster trips."]]) {
    await page.goto(url(q)); const h = await headline(page);
    ok(/ This count is rough\.$/.test(h.what) === rough && (!want || h.fast.includes(want)) && (test ? h.own.includes(test) : !/faster trips/.test(h.own)) && await page.locator("#bp-what").isVisible(), `${q}: "${h.fast} ${h.what}", "${h.own}"`);
  }
  for (const q of ["?m=0", "?area=bernal-heights"]) { await page.goto(url(q)); const h = await headline(page); ok(h.fast === "No change yet" && h.what === "" && !await page.locator("#bp-gain").isVisible() && /^Nothing yet\. The first purchase is \d+ bus(es)? on the \w+, \$[\d.]+M a year to run, up to \$[\d.]+M with buying (it|them)\.$/.test(h.buys), `${q} is $0: "${h.fast}", "${h.buys}"`); }
  // the total is today's, so it can't put the gain outside its range
  for (const [q, slug] of [["?m=5", "nob-hill"], ["?m=7", "nob-hill"], ["?m=9", "western-addition"], ["?m=10", "excelsior"]]) {
    await page.goto(url(`${q}&area=${slug}`)); const h = await headline(page), T0 = B.trips.w.today.hood[HOODS.indexOf(slug)], [lo, hi] = h.chg.replace(/[+,]/g, "").split(" to ").map(Number);
    ok(h.line.endsWith(`, on top of about ${twoFigures(T0[0]).toLocaleString("en-US")} today`) && twoFigures(h.n) >= lo && twoFigures(h.n) <= (hi ?? lo), `${slug} ${q}: "${h.chg}" holds its own +${h.n}, in "${h.line}"`);
  }
  // the page opens on $22 million citywide; an older link keeps its budget, and one that named none was $0
  await page.goto(url("")); await headline(page);
  ok(/^\$22 million/.test(await page.locator("#bp-mv").textContent()) && new URL(page.url()).search === "", "it opens on $22 million citywide, with a clean address");
  for (const m of [2, 7.5, 14, 22, 54, 138, 1478]) { await page.goto(url(`?m=${m}&area=portola`)); await headline(page); ok((await page.locator("#bp-mv").textContent()).startsWith(m === 1478 ? "$1.48 billion" : `$${m} million`) && page.url().includes(`m=${m}&`), `a link to $${m} million opens there (${await page.locator("#bp-mv").textContent()})`); }
  // the slider: a pixel is worth about $1 million at the low end, checked budgets hold it, and a key moves one budget
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=0")); await headline(page);
    const box = await page.locator("#bp-m").boundingBox(), x = (f) => box.x + 8 + f * (box.width - 16);
    const seen = [];
    for (const m of pg.MARKS) { const i = pg.STOPS.indexOf(m) + 3; await page.mouse.click(x(i / (pg.STOPS.length - 1)), box.y + box.height / 2); seen.push(await page.evaluate(() => document.getElementById("bp-m").getAttribute("aria-valuetext"))); }
    ok(String(seen) === String(pg.MARKS.map((m) => `$${m} million a year`)), `${width}px: a click reaches each checked budget (${seen.join(", ")})`);
    await page.mouse.click(x(0.5), box.y + box.height / 2); const half = parseFloat((await page.locator("#bp-mv").textContent()).slice(1));
    ok(half >= 45 && half <= 65, `${width}px: halfway along is $${half} million`);
  }
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(url("?m=21")); await headline(page); await page.locator("#bp-m").focus();
  const keyed = []; for (const k of ["ArrowRight", "ArrowRight", "ArrowLeft", "PageUp", "PageDown"]) { await page.keyboard.press(k); keyed.push(parseFloat((await page.locator("#bp-mv").textContent()).slice(1))); }
  ok(String(keyed) === "22,23,22,50,22", `keys move one budget, Page Up one check (${keyed})`);

  // the slider marks the budgets this view's plan was checked at, in dollars, with no two marks touching
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    for (const [q, want] of [["?m=22", "$22 $50 $100 $300"], ["?m=22&trip=h", "$22 $50 $100 $300"], ["?m=22&area=excelsior", "$5 $10 $22"], ["?m=22&area=lincoln-park", "$22"], ["?m=22&by=district&area=9", "$50"], ["?m=22&by=district&area=10", "$22 $50"], ["?m=22&trip=h&by=district&area=1", ""], ["?m=22&trip=h&area=excelsior", ""], ["?m=22&area=excelsior&adv=1&e=8.6.1.20.a.0.excelsior", ""]]) {
      await page.goto(url(q)); await headline(page);
      const M = await page.evaluate(() => ({ marks: [...document.querySelectorAll(".bp-ticks button")].map((s) => { const b = s.getBoundingClientRect(); return [s.textContent, b.left, b.right]; }), said: document.getElementById("bp-ticks-l")?.textContent, bar: document.getElementById("bp-m").getBoundingClientRect().toJSON(), max: +document.getElementById("bp-m").max }));
      const gap = Math.min(99, ...M.marks.slice(1).map((m, i) => m[1] - M.marks[i][2])) + 0.5, off = Math.max(0, ...M.marks.map(([s, a, b]) => Math.abs((a + b) / 2 - (M.bar.left + 8 + (pg.STOPS.indexOf(+s.slice(1)) + 3) / M.max * (M.bar.width - 16)))));
      ok(M.marks.map((m) => m[0]).join(" ") === want && gap >= 0 && off < 2 && M.said === (want ? "Budgets we tested, in millions" : ""), `${width}px, ${q}: marks "${M.marks.map((m) => m[0]).join(" ")}", ${gap.toFixed(1)}px apart, "${M.said}"`);
    }
  }
  // each mark is a button that sets its budget, by mouse and by keyboard, and the slider goes with it
  for (const width of [1366, 390]) for (const q of ["?m=7", "?m=7&trip=h", "?m=7&area=excelsior"]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page);
    const seen = [], n = await page.locator("#bp-ticks button").count();
    for (let i = 0; i < n; i++) { const b = page.locator("#bp-ticks button").nth(i), want = +await b.getAttribute("data-m"); if (i % 2) { await b.focus(); await page.keyboard.press("Enter"); } else await b.click(); seen.push(await page.evaluate((w) => document.getElementById("bp-mv").textContent.startsWith(`$${w} million`) && document.getElementById("bp-m").getAttribute("aria-valuetext") === `$${w} million a year` && (w === 22 ? !/[?&]m=(?!22)/.test(location.search) : location.search.includes(`m=${w}`)) && document.activeElement.dataset.m === String(w), want)); }
    ok(n >= 3 && seen.every(Boolean), `${width}px, ${q}: each of ${n} marks sets its budget (${seen})`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // every line that gets a bus is listed, at every tested budget and in every view: past the sixth, a button opens the whole list in
  // the same room, scrolling inside it, and nothing on the page moves
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    let views = 0; const bad = [];
    for (const [q, by, id, t] of [["", "hood", null, "w"], ["&trip=h", "hood", null, "h"], ...(width > 400 ? HOODS.map((h) => [`&area=${h}`, "hood", h, "w"]) : [["&area=mission", "hood", "mission", "w"]]), ...(width > 400 ? DISTS : ["10"]).map((d) => [`&by=district&area=${d}`, "district", d, "w"])]) {
      await page.goto(url(`?m=0${q}`)); await headline(page);
      for (const m of id == null ? [22, 50, 100, 300, 1478] : [50, 300]) {
        const want = purchases(allocate(planFor(B, t, by, id), m * 1e6), {}, B.lines).rows.map((x) => x.name);
        const got = await page.evaluate((v) => {
          const s = document.getElementById("bp-m"), ul = document.getElementById("bp-buys"), b = document.getElementById("bp-lines"), at = () => ["bp-lines", "bp-spent", "bp-adv", "bp-m", "bp-fast"].map((x) => Math.round(document.getElementById(x).getBoundingClientRect().top)).concat(document.documentElement.scrollHeight);
          s.value = v; s.dispatchEvent(new Event("input"));
          const names = () => [...ul.querySelectorAll("li")].filter((x) => !x.hidden && x.offsetHeight).map((x) => / on the (\S+?)(?:, rush hours only)?$/.exec(x.childNodes[0].textContent)?.[1]);
          if (b.hidden) return { names: names(), more: 0 };
          const was = at(), said = b.textContent; b.click();
          const all = names(), now = at(), seventh = ul.children[6].getBoundingClientRect(), room = ul.getBoundingClientRect(); ul.scrollTop = 1e6; const last = ul.querySelector("li:last-child").getBoundingClientRect(), box = ul.getBoundingClientRect();
          const r = { names: all, more: +/^and (\d+) more lines?$/.exec(said)?.[1], still: String(was) === String(now), was, now, next: seventh.top >= room.top && seventh.bottom <= room.bottom + 1, end: last.bottom <= box.bottom + 1.5 && last.top >= box.top, open: b.getAttribute("aria-expanded"), key: ul.tabIndex };
          b.click(); return { ...r, shut: names().length };
        }, pg.STOPS.reduce((b, y, i) => (Math.abs(y - m) < Math.abs(pg.STOPS[b] - m) ? i : b), 0));
        const fine = String(got.names) === String(want) && got.more === Math.max(0, want.length - 6) && (!got.more || got.still && got.next && got.end && got.open === "true" && got.key === 0 && got.shut === 6);
        views++; if (!fine) bad.push(`$${m}M${q}: ${JSON.stringify(got)}, want ${want}`);
      }
    }
    ok(!bad.length, `${width}px: every line with a bus can be reached in ${views} views, and opening the list moves nothing${bad.length ? `; not in ${bad.length}: ${bad[0]}` : ""}`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  // the open list stays open, in the same room, as the slider moves, and Reset closes it
  await page.goto(url("?m=50")); await headline(page); await page.locator("#bp-lines").click(); await page.locator('#bp-ticks [data-m="300"]').click();
  ok(await page.locator("#bp-lines").textContent() === "Show fewer lines" && await page.evaluate(() => { const u = document.getElementById("bp-buys"); return u.scrollHeight > 3 * u.clientHeight && u.clientHeight < 300; }), "the open list stays open and in its box at $300 million");

  // the map shades and labels each area by the share of its people whose Muni trip would be a minute or more faster, from the page's own
  // rows, and with an area picked the others show what its plan does for them
  for (const [q, by, id, m, t] of [["?m=22", "hood", null, 22, "w"], ["?m=300", "hood", null, 300, "w"], ["?m=50&by=district&area=10", "district", "10", 50, "w"], ["?m=50&area=mission", "hood", "mission", 50, "w"], ["?m=50&trip=h", "hood", null, 50, "h"], ["?m=0", "hood", null, 0, "w"]]) {
    await page.goto(url(q)); await headline(page); await page.waitForFunction(() => window.BP_MAP && window.BP_MAP.getSource("labels"), null, { timeout: 30000 }).catch(() => {});
    const got = await page.evaluate(async () => { const g = async (s) => { const x = window.BP_MAP.getSource(s), d = x.getData ? await x.getData() : x._data.geojson || x._data; return d.features.map((f) => f.properties); }; return { L: await g("labels"), A: await g("areas"), key: document.getElementById("bp-key-t").textContent, aria: document.getElementById("bp-map").getAttribute("aria-label") }; });
    const P = planFor(B, t, by, id), F = budgetRows(B.trips[t].today, P, allocate(P, m * 1e6).n)[by], few = t === "h" ? pg.FEW / 10 : pg.FEW, who = t === "h" ? "high school students" : "commuters";
    const want = F.map((x) => (x[2] < few ? "Too few" : `${Math.round(100 * Math.max(0, x[4] / x[2]))}%`)), fill = F.map((x) => { const s = Math.max(0, x[4] / x[2]); return x[2] < few ? "#d6dde4" : pg.RAMP[pg.BREAKS.filter((b) => s >= b - 1e-9).length]; });
    ok(String(got.L.map((x) => x.label)) === String(want) && String(got.A.map((x) => x.fill)) === String(fill) && got.key === `Percent of ${who} with a faster Muni trip` && got.aria.includes(who) && (m === 0) === want.every((x) => x === "0%" || x === "Too few"), `${q}: the map reads ${want.slice(0, 12).join(" ")} ..., under "${got.key}"`);
  }

  // who gains, by car at home: today's count, the plan's gain to about two figures beside it and in full in the bar; today's alone where
  // the checks can't tell, and with nothing bought
  for (const [q, by, id, m, told] of [["?m=22", "hood", null, 22, 1], ["?m=300", "hood", null, 300, 1], ["?m=30&area=excelsior", "hood", "excelsior", 30, 1], ["?m=22&by=district&area=10", "district", "10", 22, 1], ["?m=10&area=oceanview-merced-ingleside", "hood", "oceanview-merced-ingleside", 10, 0], ["?m=0", "hood", null, 0, 0]]) {
    await page.goto(url(q)); const h = await headline(page), T0 = B.trips.w.today, i = id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id), P = planFor(B, "w", by, id);
    const b = i < 0 ? viewRow({ hood: T0.hood }, "hood", -1) : T0[by][i], w = viewRow(budgetRows(T0, P, allocate(P, m * 1e6).n), by, i), at = told ? w : b;
    const R = await page.evaluate(() => [...document.querySelectorAll(".bp-bar")].map((x) => ({ yes: +x.querySelector(".t b").textContent.replace(/,/g, ""), gain: x.querySelector(".g b")?.textContent ?? null, fill: parseFloat(x.querySelector(".fl").style.width) })));
    const gains = R.map((x) => +String(x.gain).replace("about ", "").replace("−", "-").replace(/[+,]/g, "")), today = Math.round(b[0]), G = groups(b, w);
    ok(R.every((x, k) => x.yes === twoFigures(G[k].yes)) && (told ? R.every((x) => /^about [+−]?[\d,]+$/.test(x.gain)) && gains.every((x, k) => x === twoFigures(groups(b, w)[k].gain)) : R.every((x) => x.gain === "")) && Math.abs(R[0].fill - 100 * at[1] / at[3]) < 0.002 && Math.abs(R[1].fill - 100 * (at[0] - at[1]) / (at[2] - at[3])) < 0.002, `${q}: ${R.map((x) => `${x.yes} "${x.gain}" ${x.fill}%`).join(" and ")}, for +${h.n} on ${today}`);
  }
  // where the checks can't tell, the line about commuters is hidden; a change under one person is said in words
  await page.goto(url("?m=10&area=oceanview-merced-ingleside")); await headline(page); ok(/^Too uncertain to tell whether more would have a safe alternative, on top of about [\d,]+ today$/.test((await headline(page)).line), "too uncertain to tell says of what");
  await page.goto(url("?m=22&area=lincoln-park")); await headline(page); ok(/^Almost no change in who has a safe alternative, on top of \d+ today$/.test((await headline(page)).line), "almost no change is in safe alternatives");
  await page.goto(url("?m=22")); await headline(page); ok(await page.locator("#bp-what").isVisible(), "the count is in words");
  // results of under 10 people read the same way in both numbers, with the tests' own figures on the (i)
  // where every run agrees there's no range to give, so the (i) says so: it once read "The results ran from 0."
  for (const [slug, name, of, own] of [["golden-gate-park", "Golden Gate Park", "80", "Every result came out at about 0."], ["mclaren-park", "McLaren Park", "about 290", "The results ran from 0 to +1."]]) {
    await page.goto(url("?m=5&area=" + slug)); const tiny = await headline(page);
    ok(tiny.fast === "Almost no change" && tiny.what.startsWith(`Fewer than 10 of ${of} commuters`) && /^Almost no change in who has a safe alternative, on top of/.test(tiny.line) && tiny.own.endsWith(own), `${name} at $5 million: "${tiny.fast} ${tiny.what}", "${tiny.line}", "${tiny.own}"`);
  }
  // a range stretched to take in our own estimate says so
  for (const [q, ran, own] of [["?m=300&trip=h", "+241 to +250", "+230"]]) { await page.goto(url(q)); await headline(page); const s = await page.locator("#bp-gain-own").textContent(); ok(s.endsWith("The range is the lowest and highest result, stretched to take in our own estimate.") && (await page.locator("#bp-chg").textContent()).startsWith(`${own} to `) && ran, `${q}: "${s}"`); }

  await page.goto(url("?m=22&area=bernal-heights"));
  ok(await page.locator("wa-popover[for=bp-gain-i] a").getAttribute("href") === `${BASE}${about.path}/#routed-whole` && await page.locator(".about-link a").getAttribute("href") === `${BASE}${about.path}/` && about.render().includes('id="routed-whole"'), "the caution links to the accuracy section, and both About links end in a slash");

  // the gain's (i) and the about page say the same thing about it, and the gain is the one they name
  await page.goto(url("?m=22"));
  const cityGain = "+" + (await headline(page)).n;
  ok(cityGain === "+319" && pg.GAIN_NOTE.includes(`${cityGain} comes from`) && about.render().includes(pg.GAIN_NOTE), `the gain at $22 million is ${cityGain} on both pages`);
  await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
  await page.locator("#bp-gain-i").click();
  const pop = page.locator("wa-popover[for=bp-gain-i] li");
  await pop.first().waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  ok(await pop.first().isVisible() && /^We tested this plan 8 times with every bus running at once, starting at different minutes\. The range is the lowest and highest result\. How we test plans$/.test(await pop.first().textContent()) && await pop.count() === 3 && (await pop.nth(1).textContent()).startsWith("The faster trips save 2.7 minutes on average. Morning rush trips only.") && await pop.nth(2).textContent() === pg.BUSY, `the (i) beside the gain says how the range was tested ("${await pop.first().textContent()}")`);
  await page.goto(url("?m=10&area=oceanview-merced-ingleside")); await headline(page);
  ok(/The results ran from −1 to \+50, so we can't tell\./.test(await page.locator("#bp-gain-own").textContent()), "a range below zero is on the (i)");

  // moving the slider moves nothing below the gain, on a laptop or a phone
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    await page.goto(url("?area=bernal-heights")); await headline(page);
    const seen = [];
    for (const m of [0, 2, 22, 50, 400].map((x) => pg.STOPS.reduce((b, y, i) => (Math.abs(y - x) < Math.abs(pg.STOPS[b] - x) ? i : b), 0))) seen.push(String(await page.evaluate((v) => { const s = document.getElementById("bp-m"); s.value = v; s.dispatchEvent(new Event("input")); return ["bp-gain", "bp-def", "bp-ticks", "bp-cap", "bp-buys-l", ...(innerWidth < 900 ? ["bp-m"] : [])].map((x) => Math.round(document.getElementById(x).getBoundingClientRect().top)); }, m)));
    ok(new Set(seen).size === 1, `${width}px: the figures stay put from $0 to $400 million (${seen.join(" | ")})`);
  }
  for (const width of [1366, 390]) {   // the longest words too, and the (i) keeps a word beside it
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22")); await headline(page);
    const seen = []; for (const m of [22, 300, 700, 1478]) seen.push(await page.evaluate((v) => { const s = document.getElementById("bp-m"); s.value = v; s.dispatchEvent(new Event("input")); const i = document.querySelector("#bp-gain-i > span").getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(document.querySelector(".bp-nw").firstChild); const w = g.getBoundingClientRect(); return [Math.round(document.getElementById("bp-def").getBoundingClientRect().top), i.top < w.bottom && i.bottom > w.top]; }, pg.STOPS.reduce((b, y, i) => (Math.abs(y - m) < Math.abs(pg.STOPS[b] - m) ? i : b), 0)));
    ok(new Set(seen.map((x) => x[0])).size === 1 && seen.every((x) => x[1]), `${width}px, the city: nothing moves up to the last budget, and the (i) has a word beside it (${seen.join(" | ")})`);
  }
  // nor does picking an area, though a district has fewer tested budgets to mark
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22")); await headline(page);
    const seen = []; for (const v of ["all", "district:10", "Portola", "Mission", "district:9"]) seen.push(String(await page.evaluate((x) => { document.querySelector(`.ss-opt[data-value="${x}"]`).click(); return ["bp-cap", "bp-buys-l", "bp-fast", "bp-gain", "bp-def"].map((e) => Math.round(document.getElementById(e).getBoundingClientRect().top)); }, v)));
    ok(new Set(seen).size === 1, `${width}px: nothing moves as the area changes (${seen.join(" | ")})`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // an area by name, from the keyboard alone
  await page.goto(url("?m=22")); await headline(page);
  await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
  await page.locator("#ss-area-btn").focus(); await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "ss-area-find", null, { timeout: 10000 }).catch(() => {});
  await page.keyboard.type("portola"); await page.keyboard.press("Enter"); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "Portola" && /area=portola/.test(page.url()) && await page.locator("[data-area-label]").textContent() === "Portola", "typing a neighborhood's name and Enter picks it");
  // the list fades out over a tenth of a second, and a click in that time leaves it shut, so wait for it to close as a reader would
  await page.locator("#ss-area-find").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#ss-area-btn").click(); await page.locator('.ss-opt[data-value="district:9"]').click(); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "District 9" && await page.locator('[data-by="district"]').getAttribute("aria-pressed") === "true", "picking a district switches the map to districts");
  await page.locator("#ss-area-find").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#ss-area-btn").click(); await page.locator('.ss-opt[data-value="all"]').click(); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "Citywide" && !/area=/.test(page.url()), "All of San Francisco goes back to the city");
  const names = await page.evaluate(() => [...document.querySelectorAll(".ss-opt")].map((o) => o.dataset.value).filter((v) => v !== "all" && !v.startsWith("district:")));
  ok(names.length === B.hoods.length && B.hoods.every((h) => names.includes(h.name.replace(/ /g, "_"))), `every neighborhood on the map is in the list (${names.length})`);

  // large costs read in billions, the last budget has nothing left over, and one line is one line
  await page.goto(url("?m=1480")); const most = (await headline(page)).spent;
  ok(/^[\d,]+ buses: \$1\.48B a year to run, up to \$1\.6\dB with buying them\. Muni ran 519 buses at its busiest hour in 2025\. We haven't checked whether it has the buses or operators for this\.$/.test(most) && await page.locator("#bp-cap").textContent() === "", `a large plan's cost is in billions ("${most}")`);
  // the list names six lines, so take a district and budget whose plan adds buses to exactly seven
  let seven = null;
  for (const id of DISTS) for (let m = 1; m <= 100 && !seven; m++) if (Object.keys(allocate(planFor(B, "w", "district", id), m * 1e6).buses).length === 7) seven = [m, id];
  ok(seven, `a district's plan adds buses to seven lines at some budget (District ${seven?.[1]} at $${seven?.[0]} million)`);
  await page.goto(url(`?m=${seven[0]}&by=district&area=${seven[1]}`)); await headline(page);
  ok(await page.locator("#bp-lines").textContent() === "and 1 more line", "one more line, not lines");

  // on a phone the slider sits straight under the map and the gain under that, both on the first screen, and the open
  // list of areas covers neither
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url("")); await headline(page);
  const top = await page.evaluate(() => Object.fromEntries(["bp-map", "bp-m", "bp-fast"].map((id) => { const b = document.getElementById(id).getBoundingClientRect(); return [id, [Math.round(b.top), Math.round(b.bottom)]]; })));
  const under = await page.evaluate(() => Math.round(document.querySelector(".bp-trip").getBoundingClientRect().top - document.querySelector(".bp-mapwrap").getBoundingClientRect().bottom));
  ok(top["bp-m"][0] >= top["bp-map"][1] && under >= 0 && under < 24 && top["bp-fast"][0] >= top["bp-m"][1] && top["bp-fast"][1] <= 844, `390px: map, trips, slider, gain, all on the first screen, the trips ${under}px under the map and its key (${JSON.stringify(top)})`);
  await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
  await page.locator("#ss-area-btn").click(); await page.locator("#ss-area-find").waitFor({ state: "visible", timeout: 10000 }).catch(() => {}); await page.waitForTimeout(400);
  const listAt = await page.evaluate(() => { const p = document.querySelector(".ss-area-pop"), b = p.shadowRoot.querySelector("[part~=body]").getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.height)]; });
  ok(listAt[2] >= 150 && listAt[1] <= top["bp-m"][0], `390px: the list of areas ends above the slider and the gain (${listAt})`);

  // the about page and its check tables fit a phone, the Range column too
  await page.goto(url("about/"));
  const [wide, tables, cut] = await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelectorAll("table.tbl").length, [...document.querySelectorAll("table.fit")].filter((t) => t.getBoundingClientRect().right > t.parentElement.getBoundingClientRect().right + 0.5).map((t) => t.id)]);
  ok(tables > 0 && wide <= 390 && !cut.length, `the about page fits a phone: ${wide}px of 390${cut.length ? `; cut off: ${cut}` : ""}`);
  await page.setViewportSize({ width: 1366, height: 768 });

  // the picked area's percent is always on the map, on a laptop and a phone, whatever its neighbors
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    const missing = [];
    for (const h of B.hoods) {
      await page.evaluate((n) => document.querySelector(`.ss-opt[data-value="${n}"]`).click(), h.name.replace(/ /g, "_")).catch(() => {});
      if (h === B.hoods[0]) { await page.goto(url(`?m=22&area=${h.slug}`)); await headline(page); await page.waitForFunction(() => window.BP_MAP && window.BP_MAP.loaded(), null, { timeout: 30000 }).catch(() => {}); }
      const drawn = await page.waitForFunction(([name, id]) => { const m = window.BP_MAP; return document.getElementById("bp-area").textContent === name && m.queryRenderedFeatures().some((f) => f.source === "labels" && f.properties.id === id); }, [h.name, h.slug], { timeout: 8000 }).then(() => true, () => false);
      if (!drawn) missing.push(h.name);
    }
    ok(!missing.length, `${width}px: each of the ${B.hoods.length} neighborhoods' percent is drawn when it's picked${missing.length ? `; missing: ${missing}` : ""}`);
  }
  // and on a phone most of the others have theirs too, inside their own borders
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=50")); await headline(page); await page.waitForFunction(() => window.BP_MAP && window.BP_MAP.loaded(), null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(800);
  const drawnAt = await page.evaluate(() => new Set(window.BP_MAP.queryRenderedFeatures({ layers: ["labels"] }).map((f) => f.properties.id)).size);
  ok(drawnAt >= 30, `390px: ${drawnAt} of the ${B.hoods.length} neighborhoods have their percent on the map as it opens`);
  await page.setViewportSize({ width: 1366, height: 768 });

  // with a line edited, its buses and cost are counted once, under What it buys, and nowhere else
  for (const [q, by, id, m, edits] of [[`?m=10&area=excelsior&adv=1&e=8.20.1.0.a.0`, "hood", "excelsior", 10, { 8: { b: 20, k: 1, p: 0, scope: "area", stops: false } }], [`?m=22&adv=1&e=14R.9.1.0.l.0`, "hood", null, 22, { "14R": { b: 9, k: 1, p: 0, scope: "line", stops: false } }]]) {
    await page.goto(url(q)); const h = await headline(page), w = purchases(allocate(planFor(B, "w", by, id), m * 1e6), edits, PRICE), name = Object.keys(edits)[0];
    ok(h.spent === `${w.buses} buses: ${costLine(w.cost, w.buses, B.vehicle.yearly)}.${overBudget(w.cost, m) ? ` ${overBudget(w.cost, m)}.` : ""}` && (overBudget(w.cost, m) !== "") === (w.cost > m * 1e6 + 5e4) && h.buys.includes(`+${edits[name].b} buses on the ${name}`) && !/a year|Buses on these lines/.test(await page.locator("#bp-adv-body").textContent()), `${q}: "${h.buys}", "${h.spent}"`);
  }

  // ten more buses on the 38R at $22 million go past the budget, and the cost says by how much
  await page.goto(url("?m=22&adv=1&e=38R.10.1.0.l.0")); ok(/ \$12 million over your budget\.$/.test((await headline(page)).spent), `edits past the budget: "${(await headline(page)).spent}"`);
  await page.goto(url("?m=50")); ok(!/over your budget/.test((await headline(page)).spent), "a budget alone never goes over itself");

  // an address with an area that isn't one says so; Reset puts back the budget, trips, area and edits
  await page.goto(url("?m=22&area=nowhere")); await headline(page);
  ok(/couldn't find .nowhere./.test(await page.locator("#bp-bad").textContent()) && await page.locator("#bp-bad").isVisible(), "a link to an area that isn't one says so");
  await page.goto(url("?m=100&trip=h&by=district&area=10&adv=1&e=8.20.1.0.a.0")); await headline(page);
  await page.locator(".sf-reset button").click(); await headline(page); await page.waitForTimeout(1200);
  ok(/^\$22 million/.test(await page.locator("#bp-mv").textContent()) && await page.locator("#bp-area").textContent() === "Citywide" && new URL(page.url()).search === "" && await page.locator('[data-trip="w"]').getAttribute("aria-pressed") === "true", `Reset clears everything (${new URL(page.url()).search})`);

  // a budget past what an area can use says so by the slider, once and rounded, with no second total by the buses, and one it can use says nothing
  for (const [q, by, id, m, t, name] of [["?m=300&area=japantown", "hood", "japantown", 300, "w", "Japantown"], ["?m=1478&by=district&area=10", "district", "10", 1478, "w", "District 10"], ["?m=22&trip=h&area=presidio", "hood", "presidio", 22, "h", "Presidio"], ["?m=1478&area=financial-district-south-beach", "hood", "financial-district-south-beach", 1478, "w", "Financial District/South Beach"], ["?m=100&area=japantown", "hood", "japantown", 100, "w", "Japantown"], ["?m=300", "hood", null, 300, "w", null]]) for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page);
    const c = await page.evaluate(() => { const e = document.getElementById("bp-cap"), b = e.getBoundingClientRect(); return { said: e.textContent, fits: e.scrollWidth <= e.clientWidth && b.height <= 34, spent: document.getElementById("bp-spent").textContent, gap: Math.round(b.top - document.getElementById("bp-m").getBoundingClientRect().bottom) }; }), P = planFor(B, t, by, id), want = leftOver(name, P, m), a = allocate(P, m * 1e6), n = purchases(a, {}, PRICE).buses;
    ok(c.said === want && c.fits && c.gap < 60 && (!want || !n ? true : c.spent.startsWith(`${n} buses. ${buyLine(n, B.vehicle.yearly)}.`) && !/a year to run/.test(c.spent)) && c.spent.includes(fleetNote(P, m, a.spent, pg.TESTED, B.vehicle.peak[2025])) && !/All the money is spent/.test(await page.locator(".bp").textContent()), `${width}px, ${q}: "${c.said}", ${c.gap}px under the slider`);
  }
  // on a phone everything tapped is 44 px each way, and the buses come right after the result
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=22&by=district&area=10&adv=1")); await headline(page); await page.waitForSelector("#bp-line", { timeout: 30000 }); await page.waitForSelector(".sf-reset button", { timeout: 30000 }).catch(() => {});
  const small = await page.evaluate(() => [...document.querySelectorAll(".bp button, .bp select, .bp input, .bp summary")].concat([...document.querySelectorAll(".about-link a, .site-license a")]).filter((e) => e.offsetWidth && !e.closest("wa-popover") && !e.closest(".bp-ticks")).map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.className || e.tagName, Math.round(b.width), Math.round(b.height)]; }).filter((x) => x[1] < 44 && !/^A$|gh-link/.test(x[0]) || x[2] < 44));
  // the marks sit closer than 44 px, so each is as wide as its room and 44 px tall; the map's credits are 24 px or more
  await page.goto(url("?m=22&area=excelsior")); await headline(page); await page.waitForSelector(".bp-map .maplibregl-ctrl-attrib a", { state: "attached", timeout: 30000 }).catch(() => {});
  const marksAt = await page.evaluate(() => [[...document.querySelectorAll("#bp-ticks button")].map((e) => { const b = e.getBoundingClientRect(), x = document.elementFromPoint(b.left + b.width / 2, b.bottom - 3); return [Math.round(b.width), Math.round(b.height), x === e]; }), [...document.querySelectorAll(".bp-map .maplibregl-ctrl-attrib a")].filter((e) => e.offsetWidth).map((e) => Math.round(e.getBoundingClientRect().height))]);
  ok(marksAt[0].length === 3 && marksAt[0].every((x) => x[0] >= 36 && x[1] >= 44 && x[2]) && marksAt[1].every((x) => x >= 24), `390px: the marks and the map's credits are big enough to tap (${JSON.stringify(marksAt)})`);
  await page.goto(url("?m=22&by=district&area=10&adv=1")); await headline(page);
  ok(!small.length, `390px: every button, slider and list is at least 44 px each way${small.length ? `; smaller: ${small.join("; ")}` : ""}`);
  const foot = await page.evaluate(() => { const L = [...document.querySelectorAll(".site-license a")].map((e) => e.getBoundingClientRect()), g = document.querySelector(".site-license .gh-link"), b = g && g.getBoundingClientRect(), x = g && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); const t = document.createRange(); t.selectNodeContents(document.querySelector(".site-license a")); const c = t.getBoundingClientRect(); return !g || c.bottom <= b.top + 1 || c.top >= b.bottom || c.right <= b.left || c.left >= b.right; });
  ok(foot, "390px: the footer's GitHub button covers no words");
  const flow = await page.evaluate(() => [".bp-mapwrap", ".bp-trip", ".bp-slide", ".bp-head", ".bp-list", ".bp-adv"].map((x) => Math.round(document.querySelector(x).getBoundingClientRect().top)));
  ok(String(flow) === String(flow.slice().sort((a, b) => a - b)), `390px: map, trips, slider, result, buses, Advanced (${flow})`);
  await page.setViewportSize({ width: 1366, height: 768 });
  // the way back from an area, beside its name; the color key has a number at every change of color
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22&area=portola")); await headline(page);
    const there = await page.locator("#bp-clear").isVisible(); await page.locator("#bp-clear").click(); await headline(page);
    ok(there && await page.locator("#bp-area").textContent() === "Citywide" && !await page.locator("#bp-clear").isVisible() && await page.locator("[data-area-label]").textContent() === "All of San Francisco", `${width}px: Back to citywide clears the area`);
    const key = await page.evaluate(() => { const L = [...document.querySelectorAll(".bp-key .sk-l")].map((e) => [e.textContent, e.getBoundingClientRect()]); return [L.map((x) => x[0]).join(" "), Math.min(...L.slice(1).map((x, i) => x[1].left - L[i][1].right))]; });
    ok(key[0] === "0% 5 10 20 30 40 60 80 100" && key[1] >= 2, `${width}px: the key reads ${key[0]}, ${key[1].toFixed(1)}px apart`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // the open Advanced box keeps its text off its border
  for (const width of [1366, 390]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22&adv=1")); await headline(page); await page.waitForSelector("#bp-line", { timeout: 30000 });
    const pad = await page.evaluate(() => { const b = document.getElementById("bp-adv").getBoundingClientRect(), k = [...document.querySelectorAll("#bp-adv-body > *, #bp-bars > *, #bp-bars-l")].map((e) => e.getBoundingClientRect()); return [Math.min(...k.map((x) => x.left)) - b.left, b.right - Math.max(...k.map((x) => x.right)), b.bottom - Math.max(...k.map((x) => x.bottom))].map(Math.round); });
    ok(pad.every((x) => x >= 10), `${width}px: the open Advanced box has room inside its border (${pad})`); }
  await page.setViewportSize({ width: 1366, height: 768 });

  // no control for faster riding, whose counts came out far above a full routing, and an older link that set one opens without it
  const noSpeed = []; for (const q of ["?m=22&adv=1", "?m=22&adv=1&e=14R.0.1.10.a.0"]) { await page.goto(url(q)); noSpeed.push((await headline(page)).fast); await page.waitForSelector("#bp-line", { timeout: 30000 }); }
  ok(noSpeed[0] === noSpeed[1] && !/faster riding|% faster/i.test(await page.textContent("#bp-adv")) && !await page.locator("#bp-p").count(), `an old link to a faster 14R opens on the budget alone ("${noSpeed[1]}")`);

  // no control for fewer stops either: an older link that set it opens without it, and keeps buses added beside it
  for (const [q, want, e] of [["?m=22&area=excelsior&adv=1&e=14.0.1.0.a.1.excelsior", "?m=22&area=excelsior&adv=1", false], ["?m=22&area=excelsior&adv=1&e=8.6.1.0.a.1.excelsior", "?m=22&area=excelsior&adv=1&e=8.6.1.0.a.0", true]]) {
    await page.goto(url(want)); const plain = await headline(page); await page.goto(url(q)); const h = await headline(page); await page.waitForSelector("#bp-adv-body [data-line]", { timeout: 30000 });
    ok(h.fast === plain.fast && h.q === want && / This count is rough\.$/.test(h.what) === e && !/fewer stops/i.test(await page.textContent("#bp-adv")) && !await page.locator("#bp-st").count(), `an old link to fewer stops opens without them ("${h.fast}", ${h.q})`);
  }
  // trains and cable cars were routed without BART, so a count with any added by hand is called rough, in every view
  for (const q of ["?m=22&adv=1&e=N.0.2.0.l.0", "?m=22&area=inner-sunset&adv=1&e=N.0.2.0.a.0", "?m=0&by=district&area=3&adv=1&e=CA.0.2.0.a.0", "?m=100&trip=h&adv=1&e=N.0.3.0.l.0"]) {
    await page.goto(url(q)); const h = await headline(page); ok(/ This count is rough\.$/.test(h.what) && await page.locator("#bp-what").isVisible(), `${q}: "${h.fast} ${h.what}"`);
  }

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
