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
import { leverMaps, allocate, planFor, budgetRows, editDelta, editHoods, addEdits, viewRow, purchases, costRange, aboutCount, twoFigures, lineNote, groups } from "../src/muni-area-model.mjs";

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
const peak8 = PRICE["8"].peak, twice8 = { 8: { b: peak8, k: 1, p: 0, scope: "area", stops: false } }, E8 = `e=8.${peak8}.1.0.a.0`;

const browser = await chromium.launch();
let failed = 0;
const ok = (c, msg) => { if (c) console.log(`ok: ${where}, ${msg}`); else { failed++; console.error(`FAIL: ${where}, ${msg}`); } };
// the headline once every trip file it waits for has loaded
async function headline(page) {
  await page.waitForFunction(() => { const c = document.getElementById("bp-chg"); return c && c.dataset.pending === "0" && c.dataset.own != null; }, null, { timeout: 60000 }).catch(() => {});
  return page.evaluate(() => ({ n: +document.getElementById("bp-chg").dataset.own, fast: document.getElementById("bp-fast").textContent, count: +document.getElementById("bp-fast").dataset.count, what: document.getElementById("bp-what").textContent, own: document.getElementById("bp-gain-own").textContent, buys: document.getElementById("bp-buys").textContent, spent: document.getElementById("bp-spent").textContent, area: document.getElementById("bp-area").textContent, line: document.getElementById("bp-chg").textContent, q: location.search }))
    .then((h) => ({ ...h, chg: h.line.replace(/ (?:with|whether more would have|in who has) a safe alternative(, not checked)?, on top of (?:about )?[\d,]+ today.*$/, "$1") }));   // the gain, and the line it opens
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
    await page.goto(url(q)); const h = await headline(page), [r2, , r] = expected({}, by, id, m * 1e6, t);
    const size = await page.evaluate(() => ["bp-fast", "bp-chg"].map((x) => parseFloat(getComputedStyle(document.getElementById(x)).fontSize)));
    ok(h.fast === aboutCount(r[4]) && h.count === Math.round(r[4]) && h.what === `of about ${twoFigures(r[2]).toLocaleString("en-US")} ${t === "w" ? "commuters" : "high school students"} would have a Muni trip at least a minute faster if they took it, by ${(r[5] / r[4]).toFixed(1)} minutes on average.${t === "w" ? " Most commuters don't ride Muni today." : ""}${r[4] < 10 * r2 ? " Many more would save less." : ""}` && size[0] > 1.5 * size[1], `${q}: "${h.fast} ${h.what}", then "${h.chg}"`);
  }
  // few or none a whole minute faster beside a gain: many trips save less, and the page says so
  for (const [q, id, m, by] of [["?m=5&by=district&area=2", "2", 5, "district"], ["?m=5&by=district&area=1", "1", 5, "district"]]) {
    await page.goto(url(q)); const h = await headline(page), [gain, , r] = expected({}, by, id, m * 1e6);
    ok(gain >= 1 && r[4] < 10 * gain && h.what.endsWith(Math.round(r[4]) ? " Many more would save less." : "at least a minute faster if they took it. Many would save less."), `${q}: "${h.fast} ${h.what}", then "${h.chg}"`);
  }
  await page.goto(url("?area=bayview-hunters-point&adv=1"));
  await page.waitForFunction(() => /Lines serving Bayview Hunters Point/.test(document.getElementById("bp-adv-body").textContent), null, { timeout: 30000 }).catch(() => {});
  ok(lines && (await page.locator("#bp-adv-body [data-line]").count()) > 5, `Advanced on Bayview Hunters Point lists its lines (${JSON.stringify(text)})`);

  // twice the buses on the 8, in each view: the headline is that view's residents' figure, and more than the budget's
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["District 10", "by=district&area=10&", "district", "10"], ["Bayview Hunters Point", "area=bayview-hunters-point&", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?${q}adv=1&${E8}`));
    const h = await headline(page), [want, base] = expected(twice8, by, id);
    ok(h.n === want && want > base && /line edits/.test(h.area) && h.chg === `about +${twoFigures(want).toLocaleString("en-US")}, not checked`, `${view} with the 8 doubled reads ${h.n} (want ${want}, budget alone ${base}; "${h.area}", "${h.chg}")`);
  }

  // a budget's gain and what it costs, for the city and for an area, and it says who is counted
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["Bayview Hunters Point", "&area=bayview-hunters-point", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?m=22${q}`));
    const h = await headline(page), [want] = expected({}, by, id, 22e6), c = /, \$([\d.]+)M to \$([\d.]+)M a year$/.exec(h.spent) || [];
    ok(h.n === want && /^\+[\d,]+ to \+[\d,]+ with a safe alternative, on top of about [\d,]+ today$/.test(h.line) && +c[1] <= 22 && +c[2] > +c[1] && !/more buses in 2019/.test(h.spent), `${view} at $22 million reads ${h.n} (want ${want}; "${h.chg}", "${h.spent}")`);
  }

  // beside each line's added buses, what it runs and carries now and whether it runs at rush hours alone; whom the money is
  // spent for, and what the plan picks by, which isn't the headline's faster trips
  for (const [q, by, id, m, t, pick] of [["?m=50", "hood", null, 50, "w", "We pick the buses that give the most commuters a safe alternative for the money."], ["?m=50&by=district&area=10", "district", "10", 50, "w", "We pick the buses that give the most commuters in District 10 a safe alternative for the money. All the money is spent for its residents."],
    ["?m=22&trip=h&area=excelsior", "hood", "excelsior", 22, "h", "We pick the buses that give the most high school students in Excelsior a safe alternative for the money. All the money is spent for its residents."]]) {
    await page.goto(url(q)); await headline(page);
    const got = await page.evaluate(() => ({ pick: document.getElementById("bp-pick").textContent, counts: document.getElementById("bp-counts").textContent, seen: document.getElementById("bp-counts").offsetHeight > 0 && document.getElementById("bp-pick").offsetHeight > 0, rows: [...document.querySelectorAll("#bp-buys li:not(.more)")].map((x) => x.textContent) }));
    const FACTS = pg.LINE_FACTS;
    const want = purchases(allocate(planFor(B, t, by, id), m * 1e6), {}, B.lines).rows.slice(0, 6).map((x) => `+${x.b} bus${x.b > 1 ? "es" : ""} on the ${x.name}${FACTS.find((l) => l.name === x.name).rush ? ", rush hours only" : ""}` + lineNote(FACTS.find((l) => l.name === x.name), B.lines[x.name].peak));
    ok(got.seen && got.pick === pick && got.counts.startsWith("This counts morning rush trips only.") && JSON.stringify(got.rows) === JSON.stringify(want), `${q}: "${got.pick}", ${got.rows.join("; ")}`);
    if (q === "?m=50") ok(got.rows.includes("+15 buses on the 238 now, 2,700 rides a weekday") && got.rows.includes("+18 buses on the 8BX, rush hours only12 now, 4,300 rides a weekday"), "the 23's few riders and the 8BX's hours are in view");
  }

  // every view says how far to trust its gain, in one form: a range where checks give one, "not checked" where none does,
  // in words where the range goes below zero (its figures on the (i)), and nothing at $0
  const checked = /8 fuller checks/, between = /read off between the plans we checked/, range = /^\+[\d,]+ to \+[\d,]+$/, about1 = /^about \+[\d,]+, not checked$/;
  for (const [q, want, trust] of [["", range, checked], ["?m=22", range, checked], ["?m=10", /^about \+160, not checked$/, /We checked only from \$22 million to \$300 million\./], ["?m=2&area=excelsior", about1, /We checked only from \$5 million to \$22 million\./], ["?m=22&area=lincoln-park", /^Almost no change$/, checked], ["?m=40", range, between], ["?m=300", range, checked], ["?m=400", about1, /We checked only from \$22 million to \$300 million\./], ["?m=22&trip=h", range, checked],
    ["?m=10&area=excelsior", /^\+7 to \+39$/, checked], ["?m=20&area=excelsior", range, between], ["?m=22&area=excelsior", range, checked], ["?m=30&area=excelsior", /^about \+36, not checked$/, /We checked only from \$5 million to \$22 million\./],
    ["?m=10&area=portola", /^0 to \+18$/, checked], ["?m=10&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, checked], ["?m=4&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, checked], ["?m=8&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, between],
    ["?m=22&trip=h&area=bernal-heights", about1, /We haven't checked student plans by area\./], ["?m=22&by=district&area=9", about1, /We haven't checked district plans\./],
    ["?m=10&area=excelsior&adv=1&e=8.6.1.20.a.0.excelsior", about1, /We haven't checked line edits\./]]) {
    await page.goto(url(q)); const h = await headline(page);
    ok(want.test(h.chg) && trust.test(h.own) && await page.locator("#bp-gain-i").isVisible(), `${q || "as it opens"} reads "${h.line}", "${h.own}"`);
  }
  for (const q of ["?m=0", "?area=bernal-heights"]) { await page.goto(url(q)); const h = await headline(page); ok(h.fast === "No change yet" && h.what === "" && !await page.locator("#bp-gain").isVisible() && /^Nothing yet\. The first purchase is \d+ bus(es)? on the \w+, \$[\d.]+M to \$[\d.]+M a year\.$/.test(h.buys), `${q} is $0: "${h.fast}", "${h.buys}"`); }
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
    for (const [q, want] of [["?m=22", "$22 $50 $100 $300"], ["?m=22&trip=h", "$22 $50 $100 $300"], ["?m=22&area=excelsior", "$5 $10 $22"], ["?m=22&area=lincoln-park", "$22"], ["?m=22&by=district&area=9", ""], ["?m=22&trip=h&area=excelsior", ""], ["?m=22&area=excelsior&adv=1&e=8.6.1.20.a.0.excelsior", ""]]) {
      await page.goto(url(q)); await headline(page);
      const M = await page.evaluate(() => ({ marks: [...document.querySelectorAll(".bp-ticks span")].map((s) => { const b = s.getBoundingClientRect(); return [s.textContent, b.left, b.right]; }), said: document.getElementById("bp-ticks-l")?.textContent, bar: document.getElementById("bp-m").getBoundingClientRect().toJSON(), max: +document.getElementById("bp-m").max }));
      const gap = Math.min(99, ...M.marks.slice(1).map((m, i) => m[1] - M.marks[i][2])), off = Math.max(0, ...M.marks.map(([s, a, b]) => Math.abs((a + b) / 2 - (M.bar.left + 8 + (pg.STOPS.indexOf(+s.slice(1)) + 3) / M.max * (M.bar.width - 16)))));
      ok(M.marks.map((m) => m[0]).join(" ") === want && gap >= 6 && off < 2 && M.said === (want ? "Budgets we checked, in millions" : "No budget checked here"), `${width}px, ${q}: marks "${M.marks.map((m) => m[0]).join(" ")}", ${gap.toFixed(1)}px apart, "${M.said}"`);
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // who gains, by car at home: today's count, the plan's gain to about two figures beside it and in full in the bar; today's alone where
  // the checks can't tell, and with nothing bought
  for (const [q, by, id, m, told] of [["?m=22", "hood", null, 22, 1], ["?m=300", "hood", null, 300, 1], ["?m=30&area=excelsior", "hood", "excelsior", 30, 1], ["?m=22&by=district&area=10", "district", "10", 22, 1], ["?m=10&area=oceanview-merced-ingleside", "hood", "oceanview-merced-ingleside", 10, 0], ["?m=0", "hood", null, 0, 0]]) {
    await page.goto(url(q)); const h = await headline(page), T0 = B.trips.w.today, i = id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id), P = planFor(B, "w", by, id);
    const b = i < 0 ? viewRow({ hood: T0.hood }, "hood", -1) : T0[by][i], w = viewRow(budgetRows(T0, P, allocate(P, m * 1e6).n), by, i), at = told ? w : b;
    const R = await page.evaluate(() => [...document.querySelectorAll(".bp-bar")].map((x) => ({ yes: +x.querySelector(".t b").textContent.replace(/,/g, ""), gain: x.querySelector(".g b")?.textContent ?? null, fill: parseFloat(x.querySelector(".fl").style.width) })));
    const gains = R.map((x) => +String(x.gain).replace("about ", "").replace("−", "-").replace(/[+,]/g, "")), today = Math.round(b[0]);
    ok(R[0].yes + R[1].yes === today && (told ? R.every((x) => /^about [+−]?[\d,]+$/.test(x.gain)) && gains.every((x, k) => x === twoFigures(groups(b, w)[k].gain)) : R.every((x) => x.gain === "")) && Math.abs(R[0].fill - 100 * at[1] / at[3]) < 0.002 && Math.abs(R[1].fill - 100 * (at[0] - at[1]) / (at[2] - at[3])) < 0.002, `${q}: ${R.map((x) => `${x.yes} "${x.gain}" ${x.fill}%`).join(" and ")}, for +${h.n} on ${today}`);
  }
  // where the checks can't tell, the line about commuters is hidden; a change under one person is said in words
  await page.goto(url("?m=10&area=oceanview-merced-ingleside")); await headline(page); ok(/^Too uncertain to tell whether more would have a safe alternative, on top of about [\d,]+ today$/.test(await page.locator("#bp-chg").textContent()), "too uncertain to tell says of what");
  await page.goto(url("?m=22&area=lincoln-park")); await headline(page); ok(/^Almost no change in who has a safe alternative, on top of \d+ today$/.test(await page.locator("#bp-chg").textContent()), "almost no change is in safe alternatives");
  await page.goto(url("?m=22")); await headline(page); ok(await page.locator("#bp-what").isVisible() && await page.locator(".bp-key-t").textContent() === "Safe alternative at this budget", "the map key says what it shows");
  // a range stretched to take in our own estimate says so
  for (const [q, ran, own] of [["?m=22&area=treasure-island", "+23 to +28", "+22"]]) { await page.goto(url(q)); await headline(page); const s = await page.locator("#bp-gain-own").textContent(); ok(s === `Our own estimate is ${own}. The 8 fuller checks ran from ${ran}, so we stretched the range to take ours in.`, `${q}: "${s}"`); }

  await page.goto(url("?m=22&area=bernal-heights"));
  ok(await page.locator("wa-popover[for=bp-gain-i] a").getAttribute("href") === `${BASE}${about.path}/#routed-whole` && await page.locator(".about-link a").getAttribute("href") === `${BASE}${about.path}/` && about.render().includes('id="routed-whole"'), "the caution links to the accuracy section, and both About links end in a slash");

  // the gain's (i) and the about page say the same thing about it, and the gain is the one they name
  await page.goto(url("?m=22"));
  const cityGain = "+" + (await headline(page)).n;
  ok(cityGain === "+294" && pg.GAIN_NOTE.includes(`${cityGain} comes from`) && about.render().includes(pg.GAIN_NOTE), `the gain at $22 million is ${cityGain} on both pages`);
  await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
  await page.locator("#bp-gain-i").click();
  const pop = page.locator("wa-popover[for=bp-gain-i] li");
  await pop.first().waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  ok(await pop.first().isVisible() && /^Our own estimate is \+294\. The range, \+257 to \+313, is the lowest and highest of 8 fuller checks\.$/.test(await pop.first().textContent()) && (await pop.last().textContent()) === pg.GAIN_NOTE + " How we checked", `the (i) beside the gain gives our own estimate ("${await pop.first().textContent()}")`);
  await page.goto(url("?m=10&area=oceanview-merced-ingleside")); await headline(page);
  ok(/The range, −4 to \+49,/.test(await page.locator("#bp-gain-own").textContent()), "a range below zero is on the (i)");

  // moving the slider moves nothing below the gain, on a laptop or a phone
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    await page.goto(url("?area=bernal-heights")); await headline(page);
    const seen = [];
    for (const m of [0, 2, 22, 50, 400].map((x) => pg.STOPS.reduce((b, y, i) => (Math.abs(y - x) < Math.abs(pg.STOPS[b] - x) ? i : b), 0))) seen.push(String(await page.evaluate((v) => { const s = document.getElementById("bp-m"); s.value = v; s.dispatchEvent(new Event("input")); return ["bp-gain", "bp-crowd", "bp-bars", ...(innerWidth < 900 ? ["bp-m"] : [])].map((x) => Math.round(document.getElementById(x).getBoundingClientRect().top)); }, m)));
    ok(new Set(seen).size === 1, `${width}px: the figures stay put from $0 to $400 million (${seen.join(" | ")})`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // an area by name, from the keyboard alone
  await page.goto(url("?m=22")); await headline(page);
  await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
  await page.locator("#ss-area-btn").focus(); await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "ss-area-find", null, { timeout: 10000 }).catch(() => {});
  await page.keyboard.type("portola"); await page.keyboard.press("Enter"); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "Portola" && /area=portola/.test(page.url()) && await page.locator("[data-area-label]").textContent() === "Portola", "typing a neighborhood's name and Enter picks it");
  await page.locator("#ss-area-btn").click(); await page.locator('.ss-opt[data-value="district:9"]').click(); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "District 9" && await page.locator('[data-by="district"]').getAttribute("aria-pressed") === "true", "picking a district switches the map to districts");
  // the list fades out over a tenth of a second, and a click in that time leaves it shut, so wait for it to close as a reader would
  await page.locator("#ss-area-find").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#ss-area-btn").click(); await page.locator('.ss-opt[data-value="all"]').click(); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "Citywide" && !/area=/.test(page.url()), "All of San Francisco goes back to the city");
  const names = await page.evaluate(() => [...document.querySelectorAll(".ss-opt")].map((o) => o.dataset.value).filter((v) => v !== "all" && !v.startsWith("district:")));
  ok(names.length === B.hoods.length && B.hoods.every((h) => names.includes(h.name.replace(/ /g, "_"))), `every neighborhood on the map is in the list (${names.length})`);

  // crowding is today's whatever the budget, large costs read in billions, and one line is one line
  ok(/^Standing room today/.test(await page.locator("#bp-crowd").textContent()), "the standing room figure is labelled as today's");
  await page.goto(url("?m=1480")); const most = (await headline(page)).spent;
  ok(/\$1\.6\dB to \$1\.6\dB a year/.test(most), `a large plan's cost is in billions ("${most}")`);
  // the list names six lines, so take a district and budget whose plan adds buses to exactly seven
  let seven = null;
  for (const id of DISTS) for (let m = 1; m <= 100 && !seven; m++) if (Object.keys(allocate(planFor(B, "w", "district", id), m * 1e6).buses).length === 7) seven = [m, id];
  ok(seven, `a district's plan adds buses to seven lines at some budget (District ${seven?.[1]} at $${seven?.[0]} million)`);
  await page.goto(url(`?m=${seven[0]}&by=district&area=${seven[1]}`)); await headline(page);
  ok(/and 1 more line$/.test(await page.locator("#bp-buys").textContent()), "one more line, not lines");

  // on a phone the slider sits straight under the map and the gain under that, both on the first screen, and the open
  // list of areas covers neither
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url("")); await headline(page);
  const top = await page.evaluate(() => Object.fromEntries(["bp-map", "bp-m", "bp-fast", "bp-bars"].map((id) => { const b = document.getElementById(id).getBoundingClientRect(); return [id, [Math.round(b.top), Math.round(b.bottom)]]; })));
  const under = await page.evaluate(() => Math.round(document.querySelector(".bp-slide").getBoundingClientRect().top - document.querySelector(".bp-mapwrap").getBoundingClientRect().bottom));
  ok(top["bp-m"][0] >= top["bp-map"][1] && under >= 0 && under < 24 && top["bp-fast"][0] >= top["bp-m"][1] && top["bp-fast"][1] <= 844, `390px: map, slider, gain, all on the first screen, the slider ${under}px under the map and its key (${JSON.stringify(top)})`);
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
  await page.setViewportSize({ width: 1366, height: 768 });

  // with a line edited, its buses and cost are counted once, under What it buys, and nowhere else
  for (const [q, by, id, m, edits] of [[`?m=10&area=excelsior&adv=1&e=8.20.1.0.a.0`, "hood", "excelsior", 10, { 8: { b: 20, k: 1, p: 0, scope: "area", stops: false } }], [`?m=22&adv=1&e=14R.9.1.0.l.0`, "hood", null, 22, { "14R": { b: 9, k: 1, p: 0, scope: "line", stops: false } }]]) {
    await page.goto(url(q)); const h = await headline(page), w = purchases(allocate(planFor(B, "w", by, id), m * 1e6), edits, PRICE), name = Object.keys(edits)[0];
    ok(h.spent === `${w.buses} buses, ${costRange(w.cost, w.buses, B.vehicle.yearly, B.vehicle.spare)} a year` && h.buys.includes(`+${edits[name].b} buses on the ${name}`) && !/a year|Buses on these lines/.test(await page.locator("#bp-adv-body").textContent()), `${q}: "${h.buys}", "${h.spent}"`);
  }

  // an address with an area that isn't one says so; Reset puts back the budget, trips, area and edits
  await page.goto(url("?m=22&area=nowhere")); await headline(page);
  ok(/couldn't find .nowhere./.test(await page.locator("#bp-bad").textContent()) && await page.locator("#bp-bad").isVisible(), "a link to an area that isn't one says so");
  await page.goto(url("?m=100&trip=h&by=district&area=10&adv=1&e=8.20.1.0.a.0")); await headline(page);
  await page.locator(".sf-reset button").click(); await headline(page); await page.waitForTimeout(1200);
  ok(/^\$22 million/.test(await page.locator("#bp-mv").textContent()) && await page.locator("#bp-area").textContent() === "Citywide" && new URL(page.url()).search === "" && await page.locator('[data-trip="w"]').getAttribute("aria-pressed") === "true", `Reset clears everything (${new URL(page.url()).search})`);

  // past the buses Muni already has, the low end buys the rest
  await page.goto(url("?m=300"));
  const big = await headline(page), a300 = allocate(planFor(B, "w", "hood", null), 300e6), n300 = Object.values(a300.buses).reduce((x, y) => x + y, 0), low = (a300.spent + (n300 - B.vehicle.spare) * B.vehicle.yearly) / 1e6;
  ok(n300 > B.vehicle.spare && big.spent.includes(`$${low.toFixed(1)}M to `) && big.spent.includes(`Muni ran ${B.vehicle.spare} more buses in 2019, so even the low cost includes buying the rest.`), `$300 million buys the buses past ${B.vehicle.spare} at the low end too ("${big.spent}")`);

  // a faster line that comes out behind says why, and one that comes out ahead doesn't
  await page.goto(url("?area=bayview-hunters-point&adv=1&e=9R.0.1.30.a.0.bayview-hunters-point"));
  const slow = await headline(page);
  ok(/^−/.test(slow.chg.replace("about ", "")) === /Other lines keep today's times/.test(slow.line), `a 9R 30% faster in Bayview, any loss explained ("${slow.chg}")`);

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
