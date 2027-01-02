#!/usr/bin/env node
// Faster Muni Trips by Budget (src/pages/transportation-muni-area-planner.mjs) in a real browser: line edits work citywide,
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
import { shareLabel, leverMaps, allocate, planFor, countSeries, fasterCount, countKind, countWords, lowOf, areaShare, checkRange, checksOf, budgetRows, editDelta, editHoods, addEdits, viewRow, purchases, aboutCount, twoFigures, lineNote, groups, leftOver, whyFewer, otherWords, costLine, buyLine, fleetNote, overBudget } from "../src/muni-area-model.mjs";

const SELF = fileURLToPath(import.meta.url);
// the page's words for a budget: the slider's end, $1,478 million, reads "$1.48 billion"
const budgetWords = (m) => m >= 1000 ? `$${(m / 1000).toFixed(2)} billion` : `$${m} million`;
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
// the count of faster trips an area or the city shows, whichever screen it's on, and how sure it is; plan: "own", the picked area's, or "city"
const CHK = checksOf(JSON.parse(fs.readFileSync(path.join(dir, "routed-plans.json"), "utf8")), B);
function shown(by, id, dollars, trip = "w", plan = "own", who = id, edited = null) {
  const city = plan === "city" || id == null, P = planFor(B, trip, by, city ? null : id), i = who == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(who);
  const ck = city ? (who == null ? CHK.city[trip] : CHK.area[trip][by][who]) : who !== id ? null : by === "district" ? CHK.district[trip][id] : trip === "w" ? CHK.hood[id] : null;
  const c = fasterCount(countSeries(B.trips[trip].today, P, who == null ? "hood" : by, i, ck, city || who !== id || trip !== "w" ? null : (CHK.area.w[by][id] || []).at(-1)), allocate(P, dollars).n, edited && [edited[4], edited[5]]), of = i < 0 ? B.trips[trip].today.hood.reduce((a, r) => a + r[2], 0) : B.trips[trip].today[by][i][2];
  return { ...c, kind: countKind(c), tested: !!checkRange(ck, P, dollars, 0), exact: !edited && !!c.many || !!(checkRange(ck, P, dollars, 0) || {}).exact, unscaled: !city || trip === "h", of, thin: who != null && of < pg.FEW[trip] };
}
const numbers = (x) => twoFigures(x).toLocaleString("en-US");
/** What the (i) says first about a count, and the line for a figure we're less sure of. c: shown()'s. */
const nowText = (c) => (c.kind !== "one" && c.between ? `Our tests at the budgets on either side counted ${numbers(c.lo)} and ${numbers(c.hi)}. ` : c.kind !== "one" && c.past ? "The low end is our count at the largest budget we tested. " : c.kind === "unknown" ? `The count of faster trips ran from ${numbers(c.lo)} to ${numbers(c.hi)}, depending on when the new buses start. ` : c.many ? "Faster trips are an average over 64 start times. " : c.scaled ? "Faster trips are scaled from tests at 64 start times. " : "");
const roughText = (c) => (!c.exact ? "We haven't tested this budget." : c.kind !== "one" ? "Depends on when the buses start." : c.unscaled && !c.many && c.people >= 9.5 && numbers(c.lo) !== numbers(c.hi) ? `Our tests counted ${numbers(c.lo)} to ${numbers(c.hi)}.` : "");
/** The button's words for the other plan's count, and the map's for an area's. */
const onButton = (name, plan, c) => `${name}, if ${plan === "city" ? "spread citywide" : "spent here"}: ` + (c.thin ? "too few people to say" : c.kind === "unknown" ? "don't know" : c.kind === "range" ? countWords(c, "range").replace(" to ", "–") : c.people < 9.5 ? "under 10" : numbers(c.people));
const nameOf = (by, id) => (by === "district" ? `District ${id}` : B.hoods.find((h) => h.slug === id).name);
/** Why the area's own plan shows fewer faster trips than the city's, or "". */
function whyOf(by, id, dollars, t) {
  if (id == null) return "";
  const P = B.trips[t].plans, i = (by === "district" ? DISTS : HOODS).indexOf(id), T0 = B.trips[t].today, O = shown(by, id, dollars, t), C = shown(by, id, dollars, t, "city");
  const gain = (x) => viewRow(budgetRows(T0, x, allocate(x, dollars).n), by, i)[0] - T0[by][i][0];
  return O.thin || O.kind === "unknown" || C.kind === "unknown" ? "" : whyFewer([O.people, gain(P[by][id])], [C.people, gain(P.city)], !!leftOver(null, P[by][id], dollars / 1e6));
}
const onMap = (c, picked, own) => own && !picked ? "" : (c.thin ? "Too few" : c.kind === "unknown" ? "Don't know" : areaShare(c, c.kind, c.of) || (picked ? "0%" : ""));
const mapNow = (page) => page.evaluate(async () => { const g = async (s) => { const x = window.BP_MAP.getSource(s), d = x.getData ? await x.getData() : x._data.geojson || x._data; return d.features.map((f) => f.properties); }; return { L: await g("labels"), A: await g("areas"), R: await g("plan-lines"), key: document.getElementById("bp-key-t").textContent, aria: document.getElementById("bp-map").getAttribute("aria-label") }; });
const mapReady = (page) => page.waitForFunction(() => window.BP_MAP && window.BP_MAP.getSource("labels") && window.BP_MAP.loaded(), null, { timeout: 30000 }).catch(() => {});
const peak8 = PRICE["8"].peak, twice8 = { 8: { b: peak8, k: 1, p: 0, scope: "area", stops: false } }, E8 = `e=8.${peak8}.1.0.a.0`;

const browser = await chromium.launch();
let failed = 0;
const BUDGET_ROUGH = "We haven't tested this budget.", MIX_ROUGH = "We haven't tested this mix.", people = (t) => (t === "h" ? "students" : "commuters");
const ok = (c, msg) => { if (c) console.log(`ok: ${where}, ${msg}`); else { failed++; console.error(`FAIL: ${where}, ${msg}`); } };
// the headline once every trip file it waits for has loaded
async function headline(page) {
  await page.waitForFunction(() => { const c = document.getElementById("bp-chg"); return c && c.dataset.pending === "0" && c.dataset.own != null; }, null, { timeout: 60000 }).catch(() => {});
  return page.evaluate(() => ({ n: +document.getElementById("bp-chg").dataset.own, fast: document.getElementById("bp-fast").textContent, count: +document.getElementById("bp-fast").dataset.count, what: document.getElementById("bp-what").textContent + document.getElementById("bp-what-z").textContent, rough: document.getElementById("bp-rough").textContent, tag: document.getElementById("bp-tag").hidden ? "" : document.getElementById("bp-tag").textContent, swap: document.getElementById("bp-swap").hidden ? "" : document.getElementById("bp-swap").textContent, cost: document.querySelector(".bp-cost").textContent, own: document.getElementById("bp-gain-own").textContent, buys: document.getElementById("bp-buys").textContent, spent: document.getElementById("bp-spent").textContent, now: document.getElementById("bp-now").textContent, area: document.getElementById("bp-area").textContent, line: document.getElementById("bp-chg").textContent, q: location.search }))
    .then((h) => { const M = /^(We haven't tested this (?:budget|mix)\.|Our tests counted [\d,]+ to [\d,]+\.) /.exec(h.now); return M ? { ...h, rough: h.rough + M[1], now: h.now.slice(M[0].length) } : h; })   // rough: what we haven't tested or how far our tests ran, which opens the (i)'s words, or the line under the count
    .then((h) => ({ ...h, chg: h.line.replace(/ (?:whether more |in )?(?:commuters|students) (?:with|would have) a safe alternative$/, "") }));   // the gain, and the line it opens
}
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));

  // the headline: people with a faster Muni trip, out of everyone, with what they save, and the gain in safe alternatives under it, smaller
  // (Bryan, 2026-12-06: "should show people with more convenient trip out of total people"); a count the tests don't agree on is a range or words
  const kinds = new Set();
  for (const [q, by, id, m, t] of [["?m=22", "hood", null, 22, "w"], ["?m=1200", "hood", null, 1200, "w"], ["?m=50&by=district&area=10", "district", "10", 50, "w"], ["?m=50&trip=h", "hood", null, 50, "h"], ["?m=50", "hood", null, 50, "w"], ["?m=36", "hood", null, 36, "w"], ["?m=10", "hood", null, 10, "w"], ["?m=20&area=excelsior", "hood", "excelsior", 20, "w"], ["?m=24&area=excelsior", "hood", "excelsior", 24, "w"], ["?m=5&area=excelsior", "hood", "excelsior", 5, "w"], ["?m=22&area=marina", "hood", "marina", 22, "w"], ["?m=10&area=excelsior", "hood", "excelsior", 10, "w"], ["?m=22&area=excelsior", "hood", "excelsior", 22, "w"], ["?m=22&area=portola", "hood", "portola", 22, "w"]]) {
    await page.goto(url(q)); const h = await headline(page), [gain] = expected({}, by, id, m * 1e6, t), c = shown(by, id, m * 1e6, t); kinds.add(c.kind);
    const size = await page.evaluate(() => ["bp-fast", "bp-chg"].map((x) => parseFloat(getComputedStyle(document.getElementById(x)).fontSize))), fits = await page.evaluate(() => { const e = document.getElementById("bp-fast"); return e.scrollWidth <= e.clientWidth; });
    ok(h.fast === countWords(c, c.kind) + (c.kind === "unknown" ? "" : ` ${people(t)}`) && h.count === Math.round(c.people) && h.now.startsWith(nowText(c) + (c.kind === "unknown" || nowText(c) ? "" : "The value")) && (nowText(c) || !/^(Our tests|The low end|The count|Faster trips)/.test(h.now)) && h.what === `${c.kind === "unknown" ? "how many " : ""}of about ${numbers(c.of)}${c.kind === "unknown" ? ` ${people(t)}` : ""} could get a Muni trip at least a minute faster. ${whyOf(by, id, m * 1e6, t) || (c.people < 10 * gain ? "Many would save less." : q === "?m=22" ? pg.LED : t === "w" ? "Most don't ride Muni today." : "Not all ride Muni today.")}` && h.rough === roughText(c) && h.tag === (c.exact || c.kind === "unknown" ? "" : "Rough") && size[0] > (c.kind === "range" ? 1.35 : 1.5) * size[1] && fits, `${q}: "${h.fast} ${h.what}", then "${h.chg}", "${h.rough}", "${h.now}"`);
  }
  await page.goto(url("?m=300")); await headline(page); ok(await page.evaluate(() => { const e = document.getElementById("bp-fast"); e.className = "bp-fast range"; e.innerHTML = "140,000 to 180,000<small> commuters</small>".replace(/0,000/g, ",000"); document.getElementById("bp-tag").hidden = false; return e.scrollWidth <= e.clientWidth; }), "the widest range fits");
  ok(kinds.has("one") && kinds.has("range"), `the cases have both a single figure and a range (${[...kinds]})`);
  // between two tested budgets every view says we haven't tested this one: the city, and an area under the city's plan, whose range runs from the one
  // count to the other; at a tested budget neither does
  for (const [id, by, ms] of [[null, "hood", [26, 35, 65, 150]], ["5", "district", [26, 45, 65]], ["mission-bay", "hood", [45, 65]], ["bayview-hunters-point", "hood", [35, 150]]]) for (const m of [...ms, 22, 40, 50, 60, 100, 300]) {
    await page.goto(url(`?m=${m}${by === "district" ? "&by=district" : ""}${id ? `&area=${id}&plan=city` : ""}`)); const h = await headline(page), c = shown(by, id, m * 1e6, "w", "city");
    ok(h.rough === (ms.includes(m) ? BUDGET_ROUGH : "") && h.fast.startsWith(countWords(c, c.kind)) && h.now.startsWith(nowText(c)) && (ms.includes(m) ? id == null || c.between : c.many), `${id || "the city"} at $${m}M: "${h.fast}", "${h.rough}", "${h.now}"`);
  }
  // one count: an area's big number, the button for its other plan and its label on the map agree under both plans, and go back and forth unchanged
  for (const [by, id, m, t] of [["hood", "excelsior", 22, "w"], ["hood", "excelsior", 10, "w"], ["hood", "mission", 50, "w"], ["hood", "lone-mountain-usf", 22, "w"], ["district", "5", 50, "w"], ["district", "2", 50, "w"], ["hood", "excelsior", 22, "h"]]) {
    const q = `?m=${m}${t === "h" ? "&trip=h" : ""}${by === "district" ? "&by=district" : ""}&area=${id}`, O = shown(by, id, m * 1e6, t), C = shown(by, id, m * 1e6, t, "city"), seen = [];
    await page.goto(url(q)); await headline(page); await mapReady(page);
    for (const [me, other, name] of [[O, C, "city"], [C, O, "own"]]) {
      const h = await headline(page), L = (await mapNow(page)).L.find((x) => x.id === id).label; seen.push([h.fast, h.swap, L].join(" / "));
      ok(h.fast.startsWith(countWords(me, me.kind)) && h.swap === onButton(nameOf(by, id), name, other) && L === onMap(me, true), `${q}, before the ${name} plan: ${seen.at(-1)}`);
      await page.locator("#bp-swap").click();
    }
    ok([(await headline(page)).fast, (await headline(page)).swap].join(" / ") === seen[0].split(" / ").slice(0, 2).join(" / "), `${q}: there and back reads the same`);
  }
  // a budget nobody tested is called rough, however firm its number looks
  for (const slug of ["outer-richmond", "sunset-parkside", "noe-valley"]) { await page.goto(url(`?m=100&area=${slug}`)); const own = await headline(page); await page.locator("#bp-swap").click(); const city = await headline(page); ok(own.rough === BUDGET_ROUGH && city.swap === onButton(nameOf("hood", slug), "own", shown("hood", slug, 100e6)) && city.rough !== BUDGET_ROUGH, `${slug} at $100M: "${own.fast}", "${own.rough}", then "${city.swap}"`); }
  // the button always has the other plan's figure, tested or not, or says we don't know
  { const said = []; for (const [q, by, id, m, t, other] of [["?m=100&by=district&area=5", "district", "5", 100, "w", "city"], ["?m=39&area=mission", "hood", "mission", 39, "w", "city"], ["?m=75&area=mission-bay&plan=city", "hood", "mission-bay", 75, "w", "own"], ["?m=7&area=glen-park", "hood", "glen-park", 7, "w", "city"], ["?m=19&area=mission", "hood", "mission", 19, "w", "city"], ["?m=12&trip=h&by=district&area=10", "district", "10", 12, "h", "city"], ["?m=35&area=haight-ashbury", "hood", "haight-ashbury", 35, "w", "city"], ["?m=35&area=haight-ashbury&plan=city", "hood", "haight-ashbury", 35, "w", "own"]]) {
    await page.goto(url(q)); const h = await headline(page), want = onButton(nameOf(by, id), other, shown(by, id, m * 1e6, t, other)); said.push(h.swap);
    ok(h.swap === want && /: ([\d,]+(–[\d,]+)?|under 10|don't know)$/.test(h.swap), `${q}: the button reads "${h.swap}"`); }
    ok(said.filter((x) => /\d$/.test(x)).length >= 5, "most of those have a number"); }
  // the picked area's label prints over no other: one it would cross gives way
  for (const width of [1366, 390]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=35&area=haight-ashbury&plan=city")); await headline(page); await mapReady(page); await page.waitForTimeout(600);
    const L = await page.evaluate(async () => { const s = window.BP_MAP.getSource("labels"), d = s.getData ? await s.getData() : s._data.geojson || s._data; return d.features.filter((f) => f.properties.label).map((f) => { const q = window.BP_MAP.project(f.geometry.coordinates), w = f.properties.size * f.properties.label.length * 0.25; return [f.properties.label, !!f.properties.sel, q.x - w, q.x + w, q.y - f.properties.size / 2, q.y + f.properties.size / 2]; }); }), me = L.find((x) => x[1]), over = L.filter((x) => x !== me && x[2] < me[3] && x[3] > me[2] && x[4] < me[5] && x[5] > me[4]);
    ok(me?.[0] === "Don't know" && !over.length && L.length > 10, `${width}px: "${me?.[0]}" on the picked area crosses none of the other ${L.length - 1} labels${over.length ? `; over ${over.map((x) => x[0])}` : ""}`); }
  await page.setViewportSize({ width: 1366, height: 768 });
  // with an area picked, the other areas take the color of what its plan does for them, from a file loaded then; where that fails they have no color, never "no gain",
  // and the area's own count is unchanged
  for (const fail of [false, true]) { if (fail) await page.route("**/plan-hood-*.js", (x) => x.abort()); await page.goto(url("?m=22&area=bayview-hunters-point")); const h = await headline(page); await mapReady(page); await page.waitForTimeout(800); if (fail) await page.unroute("**/plan-hood-*.js");
    const A = (await mapNow(page)).A.filter((x) => x.id !== "bayview-hunters-point"), lit = A.filter((x) => /^#/.test(x.fill) && x.fill !== pg.PALE && !x.few), i = (id) => HOODS.indexOf(id), plan = B.trips.w.plans.hood["bayview-hunters-point"], F = budgetRows(B.trips.w.today, plan, allocate(plan, 22e6).n).hood;
    ok(h.fast === countWords(shown("hood", "bayview-hunters-point", 22e6), "one") + " commuters" && (fail ? A.every((x) => x.fill === "rgba(0,0,0,0)") : lit.length > 5 && lit.every((x) => F[i(x.id)][4] >= 0.5)), `Bayview's own plan${fail ? " with its file missing" : ""}: ${h.fast}, ${lit.length} other areas colored`); }
  // both buttons name the area, and the longest name fits at both widths
  for (const width of [1366, 390]) for (const slug of ["financial-district-south-beach", "oceanview-merced-ingleside", "bayview-hunters-point"]) for (const plan of ["", "&plan=city"]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(`?m=300&area=${slug}${plan}`)); const h = await headline(page);
    const fit = await page.evaluate(() => { const b = document.getElementById("bp-swap"), r = b.getBoundingClientRect(), o = document.querySelector(".bp-other").getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(b); const w = t.getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && w.top >= r.top && w.bottom <= r.bottom && r.right <= o.right + 0.5 && r.bottom <= o.bottom + 0.5 && r.top >= o.top - 0.5; });
    ok(h.swap.startsWith(nameOf("hood", slug) + (plan ? ", if spent here: " : ", if spread citywide: ")) && fit, `${width}px: "${h.swap}" fits its button`); }
  // where an area's own plan shows fewer faster trips than the city's, both counts stand and one line says why, under either plan; and where the next
  // step costs more than what's left, the page says what is spent
  for (const [q, why, cap] of [["?m=10&area=excelsior", /Buses are picked for trips that compete with driving, not for the most faster trips\.$/, /^$/], ["?m=10&area=excelsior&plan=city", /Buses are picked for trips that compete with driving, not for the most faster trips\.$/, /^This plan spends \$8\.8 million\. The next step costs more than what's left\.$/], ["?m=5&area=west-of-twin-peaks", /(Many would save less|Most don't ride Muni today)\.$/, /^This plan spends \$1\.8 million\. The next step costs more than what's left\.$/], ["?m=10&area=outer-mission", /This area's own plan did better at the start times we picked it on\.$/, /./], ["?m=22&area=bayview-hunters-point", /Most don't ride Muni today\.$/, /^$/]]) for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); const h = await headline(page), said = await page.locator("#bp-cap").textContent(), tall = await page.evaluate(() => Math.round(document.getElementById("bp-rough").getBoundingClientRect().top - document.getElementById("bp-what").parentElement.getBoundingClientRect().top)); await page.goto(url("?m=22")); await headline(page); const usual = await page.evaluate(() => Math.round(document.getElementById("bp-rough").getBoundingClientRect().top - document.getElementById("bp-what").parentElement.getBoundingClientRect().top));
    ok(why.test(h.what) && (cap.source === "." || cap.test(said)) && tall === usual, `${width}px, ${q}: "${h.fast} ${h.what}", "${h.swap}", "${said}" (${tall}px, ${usual}px as usual)`); }
  await page.setViewportSize({ width: 1366, height: 768 });
  // the map gives the low end of a range and says so, on the label and in the key, at both widths
  const tops = {};
  for (const width of [1366, 390]) for (const [q, want] of [["?m=16", true], ["?m=97", true], ["?m=100", false], ["?m=22", false], ["?m=22&area=excelsior", false], ["?m=5&area=mission", true]]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page); await mapReady(page);
    const L = (await mapNow(page)).L.map((x) => x.label).filter((x) => /%\*$/.test(x)), key = await page.evaluate(() => { const e = document.getElementById("bp-key-low"), r = e.getBoundingClientRect(), o = [...document.querySelectorAll(".bp-keys .sk-none:not([hidden]), .bp-key")].map((x) => x.getBoundingClientRect()); return [r.width > 0, e.textContent, r.right <= innerWidth && e.scrollWidth <= e.clientWidth + 1, o.every((b) => b.right + 10 <= r.left || b.left >= r.right + 10 || b.bottom <= r.top || b.top >= r.bottom)]; });
    const top = q.includes("area") ? tops[width] : await page.evaluate(() => (innerWidth > 900 ? ["bp-rough", "bp-spent"] : ["bp-rough"]).map((x) => Math.round(document.getElementById(x).getBoundingClientRect().top + scrollY))); tops[width] ||= top;   // neither the key's words nor the opening sentence moves what's below; on a phone the list of lines sits between the two
    ok(String(top) === String(tops[width]) && key[0] === want && (L.length > 0) === want && (!want || key[1] === "* low estimate" && key[2] && key[3]) && !(await mapNow(page)).L.some((x) => /~/.test(x.label)), `${width}px, ${q}: ${L.length} labels like "${(L[0] || "").replace("\n", " ")}", key ${key}, the panel at ${top}`); }
  await page.setViewportSize({ width: 1366, height: 768 });
  // an area with too few people gets no figure on any screen
  for (const [slug, q] of [["golden-gate-park", "?m=22"], ["mclaren-park", "?m=22"], ["lincoln-park", "?m=100"]]) for (const plan of ["", "&plan=city"]) {
    await page.goto(url(`${q}&area=${slug}${plan}`)); const h = await headline(page); await mapReady(page); const M = await mapNow(page);
    ok(h.fast === "Too few to say" && / commuters live here, so we can't say how many would get a faster trip\.$/.test(h.what) && /: too few people to say$/.test(h.swap) && !await page.locator("#bp-split").isVisible() && h.rough === "" && M.L.find((x) => x.id === slug).label === "Too few" && M.A.find((x) => x.id === slug).few === 1, `${slug}${plan}: "${h.fast}", "${h.what}", "${h.swap}"`);
  }
  // few or none about a minute faster beside a gain: many trips save less, and the page says so
  for (const [q, id, m, by] of [["?m=5&by=district&area=2", "2", 5, "district"], ["?m=5&by=district&area=1", "1", 5, "district"]]) {
    await page.goto(url(q)); const h = await headline(page), [gain] = expected({}, by, id, m * 1e6), c = shown(by, id, m * 1e6);
    ok(gain >= 1 && (c.people < 10 * gain) === h.what.endsWith("Many would save less."), `${q}: "${h.fast} ${h.what}", then "${h.chg}"`);
  }
  // Advanced lists the view's own lines, by full name, in the site's shared dropdown, which filters as you type, and none without a price
  for (const [q, has, not] of [["?area=bayview-hunters-point&adv=1", "23 Monterey", "28 19th Avenue"], ["?adv=1", "28 19th Avenue", null], ["?by=district&area=4&adv=1", "28 19th Avenue", "23X"]]) {
    await page.goto(url(q)); await headline(page); await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
    await page.locator("#ss-line-btn").click(); await page.locator("#ss-line-find").waitFor({ state: "visible", timeout: 10000 });
    const L = await page.evaluate(() => [...document.querySelectorAll("#ss-line-list .ss-opt")].filter((x) => x.style.display !== "none").map((x) => x.dataset.label));
    await page.locator("#ss-line-find").fill("monterey"); const few = await page.evaluate(() => [...document.querySelectorAll("#ss-line-list .ss-opt")].filter((x) => x.style.display !== "none").map((x) => x.dataset.label));
    ok(L.includes(has) && !L.includes(not) && L.every((x) => PRICE[x.split(" ")[0]]?.cost) && !L.some((x) => /^(J|K|L|M|N|T|F|CA|PH|PM) /.test(x)) && (!L.includes("23 Monterey") || String(few) === "23 Monterey") && !await page.locator(".bp select").count(), `${q}: Advanced lists ${L.length} lines, "${L.slice(0, 3).join(", ")}" first`);
  }

  // twice the buses on the 8, in each view: the headline is that view's residents' figure, and more than the budget's
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["District 10", "by=district&area=10&", "district", "10"], ["Bayview Hunters Point", "area=bayview-hunters-point&", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?${q}adv=1&${E8}`));
    const h = await headline(page), [want, base] = expected(twice8, by, id);
    ok(h.n === want && want > base && /with your edits/.test(h.area) && h.rough === MIX_ROUGH && !h.swap && h.chg === (want < 10 ? "Almost no change" : `About +${twoFigures(want).toLocaleString("en-US")}`), `${view} with the 8 doubled reads ${h.n} (want ${want}, budget alone ${base}; "${h.area}", "${h.chg}")`);
  }

  // a budget's gain and what it costs, for the city and for an area, and it says who is counted
  for (const [view, q, by, id] of [["citywide", "", "hood", null], ["Bayview Hunters Point", "&area=bayview-hunters-point", "hood", "bayview-hunters-point"]]) {
    await page.goto(url(`?m=22${q}`));
    const h = await headline(page), [want] = expected({}, by, id, 22e6), c = /^\+\d+ buses\. Buying them could add up to \$([\d.]+)M a year\.$/.exec(h.spent) || [];
    ok(h.n === want && /^\+[\d,]+ to \+[\d,]+ commuters with a safe alternative$/.test(h.line) && +c[1] > 0 && !/to run/.test(h.cost), `${view} at $22 million reads ${h.n} (want ${want}; "${h.chg}", "${h.spent}")`);
  }

  // beside each line's added buses, what it runs and carries now and whether it runs at rush hours alone; whom the money is
  // spent for, and what the plan picks by, which isn't the headline's faster trips
  for (const [q, by, id, m, t, pick] of [["?m=50", "hood", null, 50, "w", "We pick the buses that give the most commuters a safe alternative, not the ones that make the most trips faster."], ["?m=50&by=district&area=10", "district", "10", 50, "w", "We pick the buses that give the most commuters here a safe alternative, not the ones that make the most trips faster. These lines serve neighbors too."],
    ["?m=22&trip=h&area=excelsior", "hood", "excelsior", 22, "h", "We pick the buses that give the most high school students here a safe alternative, not the ones that make the most trips faster. These lines serve neighbors too."]]) {
    await page.goto(url(q)); await headline(page); await page.locator("#bp-split summary").click();
    const got = await page.evaluate(() => ({ pick: document.getElementById("bp-pick").textContent, seen: document.getElementById("bp-pick").offsetHeight > 0 && document.querySelector(".bp-only").offsetHeight > 0, rows: [...document.querySelectorAll("#bp-buys button")].map((x) => [...x.children].map((y) => y.textContent).join(" | ")) }));
    const FACTS = pg.LINE_FACTS, fact = (n) => FACTS.find((l) => l.name === n);
    const want = purchases(allocate(planFor(B, t, by, id), m * 1e6), {}, B.lines).rows.map((x) => `${x.name} ${fact(x.name).long} | +${x.b} | ${lineNote(fact(x.name), B.lines[x.name].peak)}`);
    ok(got.seen && got.pick === pick && JSON.stringify(got.rows) === JSON.stringify(want), `${q}: "${got.pick}", ${got.rows.join("; ")}`);
    if (q === "?m=50") ok(got.rows.includes("23 Monterey | +15 | 8 now, 2,700 weekday rides") && got.rows.includes("8BX Bayshore B Express | +17 | rush hours, 12 now, 4,300 weekday rides"), "the 23's few riders and the 8BX's hours are in view, by full name");
  }

  // every view says how far to trust its gain, in one form: a range where checks give one, "not checked" where none does,
  // in words where the range goes below zero (its figures on the (i)), and nothing at $0
  const TRUST = (x) => x.replace(/^(Depends on when the buses start|Our tests counted [\d,]+ to [\d,]+)\.$/, ""), checked = /^We tested this plan 8 times with every bus running at once/, between = /and this one falls between/, only = (x) => new RegExp("^We added up what each line does on its own\\. We haven't tested " + x + " with every bus running at once\\."), range = /^\+[\d,]+ to \+[\d,]+$/, about1 = /^About \+[\d,]+$/;
  for (const [q, want, trust] of [["", range, checked], ["?m=22", range, checked], ["?m=10", /^About \+160$/, only("this budget")], ["?m=2&area=excelsior", /^Almost no change$/, only("this budget")], ["?m=45", range, between], ["?m=300", range, checked], ["?m=400", range, between], ["?m=22&trip=h", range, checked],
    ["?m=10&area=excelsior", /^\+8 to \+38$/, checked], ["?m=20&area=excelsior", range, between], ["?m=22&area=excelsior", range, checked], ["?m=30&area=excelsior", range, between], ["?m=30&area=portola", about1, only("this budget")],
    ["?m=10&area=portola", /^\+1 to \+18$/, checked], ["?m=10&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, checked], ["?m=4&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, checked], ["?m=8&area=oceanview-merced-ingleside", /^Too uncertain to tell$/, between],
    ["?m=22&trip=h&area=bernal-heights", /^Almost no change$/, only("a neighborhood's student plan")], ["?m=22&by=district&area=9", about1, only("this budget")],
    ["?m=22&by=district&area=10", /^\+88 to \+140$/, checked], ["?m=50&by=district&area=10", /^\+180 to \+210$/, checked], ["?m=30&by=district&area=10", range, between], ["?m=50&trip=h&by=district&area=10", /^\+17 to \+23$/, checked], ["?m=50&trip=h&by=district&area=1", about1, only("this district's student plan")],
    ["?m=10&area=excelsior&adv=1&e=8.6.1.0.a.0.excelsior", about1, only("line edits")]]) {
    await page.goto(url(q)); const h = await headline(page);
    ok(want.test(h.chg) && trust.test(h.own) && (TRUST(h.rough)) === (/edit/.test(String(trust)) ? MIX_ROUGH : trust === checked ? "" : BUDGET_ROUGH) && !/rough/i.test(h.fast + h.what + h.line + h.cost) && await page.locator("#bp-count-i").isVisible(), `${q || "as it opens"} reads "${h.line}", "${h.own}"`);
  }
  for (const q of ["?m=0", "?area=bernal-heights"]) { await page.goto(url(q)); const h = await headline(page); ok(h.fast === "No change yet" && h.what === "" && !await page.locator("#bp-count-i").isVisible() && /^Nothing yet\. The first purchase is \d+ bus(es)? on the \w+ [^,]+, \$[\d.]+M a year to run, up to \$[\d.]+M with buying (it|them)\.$/.test(h.buys), `${q} is $0: "${h.fast}", "${h.buys}"`); }
  // today's count is in the section on safe alternatives, so the main figure stands by itself; the range holds our own gain
  for (const [q, slug] of [["?m=5", "nob-hill"], ["?m=7", "nob-hill"], ["?m=9", "western-addition"], ["?m=10", "excelsior"]]) {
    await page.goto(url(`${q}&area=${slug}`)); const h = await headline(page), T0 = B.trips.w.today.hood[HOODS.indexOf(slug)], [lo, hi] = h.chg.replace(/[+,]/g, "").split(" to ").map(Number), now = await page.locator("#bp-bars").textContent(), G = groups(T0, T0);
    ok(G.every((g) => now.includes(`${numbers(g.yes)} of `)) && /today/.test(now) && !/today/.test(await page.locator("#bp-now").textContent()) && !/today/.test(h.line) && twoFigures(h.n) >= lo && twoFigures(h.n) <= (hi ?? lo), `${slug} ${q}: "${h.chg}" holds its own +${h.n}, "${now}"`);
  }
  // the page opens on $22 million citywide; an older link keeps its budget, and one that named none was $0
  await page.goto(url("")); await headline(page);
  ok(/^\$22 million/.test(await page.locator("#bp-mv").textContent()) && new URL(page.url()).search === "", "it opens on $22 million citywide, with a clean address");
  ok(await page.evaluate(() => { const s = document.getElementById("bp-m"); s.value = 0; s.dispatchEvent(new Event("input")); return document.getElementById("bp-mv").textContent + "|" + s.getAttribute("aria-valuetext"); }) === "$0 a year|$0 a year", "nothing spent reads $0 a year");
  for (const m of [2, 7.5, 14, 22, 54, 138, 1478]) { await page.goto(url(`?m=${m}&area=portola`)); await headline(page); ok((await page.locator("#bp-mv").textContent()).startsWith(m === 1478 ? "$1.48 billion" : `$${m} million`) && page.url().includes(`m=${m}&`), `a link to $${m} million opens there (${await page.locator("#bp-mv").textContent()})`); }
  // the slider: a pixel is worth about $1 million at the low end, checked budgets hold it, and a key moves one budget
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=0")); await headline(page);
    const box = await page.locator("#bp-m").boundingBox(), x = (f) => box.x + 8 + f * (box.width - 16);
    const seen = [];
    for (const m of pg.MARKS) { const i = pg.STOPS.indexOf(m) + ((pg.STOPS.lastIndexOf(m) - pg.STOPS.indexOf(m)) >> 1); await page.mouse.click(x(i / (pg.STOPS.length - 1)), box.y + box.height / 2); seen.push(await page.evaluate(() => document.getElementById("bp-m").getAttribute("aria-valuetext"))); }
    ok(String(seen) === String(pg.MARKS.map((m) => `${budgetWords(m)} a year`)), `${width}px: a click reaches each checked budget (${seen.join(", ")})`);
    await page.mouse.click(x(0.5), box.y + box.height / 2); const half = parseFloat((await page.locator("#bp-mv").textContent()).slice(1));
    ok(half >= 45 && half <= 65, `${width}px: halfway along is $${half} million`);
  }
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(url("?m=21")); await headline(page); await page.locator("#bp-m").focus();
  const keyed = []; for (const k of ["ArrowRight", "ArrowRight", "ArrowLeft", "PageUp", "PageDown"]) { await page.keyboard.press(k); keyed.push(parseFloat((await page.locator("#bp-mv").textContent()).slice(1))); }
  ok(String(keyed) === "22,23,22,30,22", `keys move one budget, Page Up one check (${keyed})`);

  // the slider marks the budgets this view's plan was checked at, in dollars, with no two marks touching
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    for (const [q, want] of [["?m=22", "$22 $50 $100 $300 $1.48B"], ["?m=22&trip=h", "$22 $50 $100 $300"], ["?m=22&area=excelsior", "$5 $10 $22 $50 $100 $300"], ["?m=22&area=portola", "$5 $10 $22"], ["?m=22&area=lincoln-park", "$22"], ["?m=22&by=district&area=9", "$50"], ["?m=22&by=district&area=10", "$22 $50"], ["?m=22&trip=h&by=district&area=1", ""], ["?m=22&trip=h&area=excelsior", ""], ["?m=22&area=excelsior&adv=1&e=8.6.1.20.a.0.excelsior", ""]]) {
      await page.goto(url(q)); await headline(page);
      const M = await page.evaluate(() => ({ marks: [...document.querySelectorAll(".bp-ticks button:not(.t)")].map((s) => { const b = s.getBoundingClientRect(); return [s.textContent, b.left, b.right]; }), ticks: [...document.querySelectorAll(".bp-ticks button.t")].map((e) => parseFloat(getComputedStyle(e, "::before").height)), said: document.getElementById("bp-ticks-l")?.textContent, bar: document.getElementById("bp-m").getBoundingClientRect().toJSON(), max: +document.getElementById("bp-m").max }));
      const gap = Math.min(99, ...M.marks.slice(1).map((m, i) => m[1] - M.marks[i][2])) + 0.5, off = Math.max(0, ...M.marks.map(([s, a, b]) => (/B/.test(s) ? Math.abs(b - M.bar.right) : Math.abs((a + b) / 2 - (M.bar.left + 8 + (pg.STOPS.indexOf(+s.slice(1)) + 3) / M.max * (M.bar.width - 16))))));   // the last one's number ends where the slider does
      ok(M.marks.map((m) => m[0]).join(" ") === want && gap >= 0 && off < 2 && M.ticks.every((x) => x >= 4) && M.ticks.length === (q === "?m=22" ? pg.MARKS.filter((m) => [30, 40, 60, 75, 200, 500, 800].includes(m)).length : 0) && M.said === (want ? "Budgets we tested, in millions" : ""), `${width}px, ${q}: marks "${M.marks.map((m) => m[0]).join(" ")}", ${gap.toFixed(1)}px apart, "${M.said}"`);
    }
  }
  // each mark is a button that sets its budget, by mouse and by keyboard, and the slider goes with it
  for (const width of [1366, 390]) for (const q of ["?m=7", "?m=7&trip=h", "?m=7&area=excelsior"]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page);
    const seen = [], n = await page.locator("#bp-ticks button").count();
    for (let i = 0; i < n; i++) { const b = page.locator("#bp-ticks button").nth(i), want = +await b.getAttribute("data-m"); if (i % 2) { await b.focus(); await page.keyboard.press("Enter"); } else { const x = await b.boundingBox(); await page.mouse.click(x.x + x.width / 2, x.y + 9); } seen.push(await page.evaluate(([w, words]) => document.getElementById("bp-mv").textContent.startsWith(words) && document.getElementById("bp-m").getAttribute("aria-valuetext").startsWith(`${words} a year`) && (w === 22 ? !/[?&]m=(?!22)/.test(location.search) : location.search.includes(`m=${w}`)) && document.activeElement.dataset.m === String(w), [want, budgetWords(want)])); }
    ok(n >= 3 && seen.every(Boolean), `${width}px, ${q}: each of ${n} marks sets its budget (${seen})`);
    // (read from the page: page.url() is a copy that can lag it) by mouse or finger alone too, every one of them, the small ones between two numbers as well: each gives its own value and not a neighbor's
    const hit = []; for (let i = 0; i < n; i++) { const b = page.locator("#bp-ticks button").nth(i), x = await b.boundingBox(), want = +await b.getAttribute("data-m"); await page.mouse.click(x.x + x.width / 2, x.y + 9); const [got, words] = await page.evaluate(() => [+new URLSearchParams(location.search).get("m") || 22, document.getElementById("bp-mv").textContent]); if (got !== want || !words.startsWith(budgetWords(want))) hit.push(`${want} gave ${got}`); }
    ok(!hit.length && (q !== "?m=7" || n === pg.CHECKS.city.w.length), `${width}px, ${q}: a click on each of ${n} marks gives its own budget${hit.length ? `; not ${hit}` : ""}`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // every line that gets a bus is in the list, which scrolls in its own room, and on a laptop nothing on the page moves as the budget,
  // the area, the trips or the plan changes: the tool and its About link stay on one 1366 by 768 screen
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    let views = 0; const bad = [], tops = new Set();
    for (const [q, by, id, t] of [["", "hood", null, "w"], ["&trip=h", "hood", null, "h"], ...(width > 400 ? HOODS.map((h) => [`&area=${h}`, "hood", h, "w"]) : [["&area=mission", "hood", "mission", "w"]]), ...(width > 400 ? DISTS : ["10"]).map((d) => [`&by=district&area=${d}`, "district", d, "w"])]) {
      await page.goto(url(`?m=0${q}`)); await headline(page);
      for (const m of [0, 22, 50, 100, 300, 1478]) {
        const want = m ? purchases(allocate(planFor(B, t, by, id), m * 1e6), {}, B.lines).rows.map((x) => x.name) : [];
        const got = await page.evaluate((v) => {
          const s = document.getElementById("bp-m"), ul = document.getElementById("bp-buys"), y = (e) => Math.round(document.querySelector(e).getBoundingClientRect().top); s.value = v; s.dispatchEvent(new Event("input"));
          const names = [...ul.querySelectorAll("button > span:first-child")].map((x) => x.textContent.split(" ")[0]); ul.scrollTop = 1e6; const last = ul.querySelector("li:last-child").getBoundingClientRect(), box = ul.getBoundingClientRect(); ul.scrollTop = 0;
          const right = [...ul.querySelectorAll("button > span:nth-child(2)")].map((x) => Math.round(x.getBoundingClientRect().right));
          return { names, end: last.bottom <= box.bottom + 1.5, room: box.height, lined: new Set(right).size <= 1, wide: document.documentElement.scrollWidth, at: [...["#bp-m", "#bp-buys-l", "#bp-buys", "#bp-adv", ".bp-key", "#bp-area", "#bp-fast", ".bp-what", "#bp-rough", ".bp-cost", ".about-link"].map(y), document.documentElement.scrollHeight].join(), foot: Math.max(...[".bp", ".about-link a"].map((e) => document.querySelector(e).getBoundingClientRect().bottom)) };
        }, pg.STOPS.reduce((b, y, i) => (Math.abs(y - m) < Math.abs(pg.STOPS[b] - m) ? i : b), 0));
        views++; if (width > 400) tops.add(got.at);
        if (String(got.names) !== String(want) || !got.end || !got.lined || got.room > 240 || got.wide > width || width > 400 && got.foot > 768) bad.push(`$${m}M${q}: ${JSON.stringify(got)}, want ${want}`);
      }
    }
    ok(!bad.length && tops.size <= 1, `${width}px: every line with a bus can be reached in ${views} views, counts lined up${width > 400 ? `, and nothing moves (${tops.size} layout: ${[...tops].slice(0, 2).join(" | ")})` : ""}${bad.length ? `; not in ${bad.length}: ${bad[0]}` : ""}`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // a click on an area opens the area's own plan (Bryan, 2026-12-06: "If I'm focusing on a district or neighborhood, I want the most
  // effective changes focused on that neighborhood"), says so over the big number, and has the city plan's figure for the same people beside it,
  // all on the first screen; the button shows the city plan, whose figure is the map's, and goes back
  for (const width of [1366, 390]) for (const [q, by, id, t, name] of [["?m=22&area=excelsior", "hood", "excelsior", "w", "Excelsior"], ["?m=100&area=excelsior", "hood", "excelsior", "w", "Excelsior"], ["?m=22&by=district&area=5", "district", "5", "w", "District 5"], ["?m=22&trip=h&area=excelsior", "hood", "excelsior", "h", "Excelsior"], ["?m=50&trip=h&by=district&area=10", "district", "10", "h", "District 10"], ["?m=22&area=financial-district-south-beach", "hood", "financial-district-south-beach", "w", "Financial District/South Beach"]]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); const own = await headline(page), m = +/m=(\d+)/.exec(q)[1] * 1e6;
    const seen = await page.evaluate(() => { const r = (e) => document.getElementById(e).getBoundingClientRect(), a = document.getElementById("bp-area"); return { order: r("bp-area").bottom <= r("bp-swap").top + 1 && r("bp-swap").bottom <= r("bp-fast").top + 6, foot: Math.round(r("bp-fast").bottom), whole: a.scrollWidth <= a.clientWidth }; });
    const c = shown(by, id, m, t, "city");
    await page.locator("#bp-swap").click(); const city = await headline(page), link = page.url(), fits = await page.evaluate(() => { const r = (e) => document.querySelector(e).getBoundingClientRect(); const a = document.getElementById("bp-area"); return r("#bp-swap").right <= r(".bp-head").right + 0.5 && a.scrollWidth <= a.clientWidth; }); await page.goto(link); const again = await headline(page);
    await page.locator("#bp-swap").click(); const back = await headline(page);
    await page.evaluate(() => document.querySelector('.ss-opt[data-value="all"]').click()); const all = await headline(page);
    ok(own.area === `${name}, if spent here` && own.swap === onButton(name, "city", c) && seen.order && seen.whole && seen.foot <= (width > 400 ? 768 : 844) && city.area === `${name}, if spread citywide` && city.count === Math.round(c.people) && city.swap === onButton(name, "own", shown(by, id, m, t)) && fits && /plan=city/.test(link) && again.fast === city.fast && again.area === city.area && back.fast === own.fast && !/plan=/.test(back.q) && all.area === "Citywide" && !all.swap, `${width}px, ${q}: "${own.area}", "${own.swap}", "${own.fast}", then "${city.area}", "${city.fast}", "${city.rough}" (${JSON.stringify(seen)})`);
  }
  // an area's gain under the city plan is the full check's where the city plan was checked, and the map reads the same share
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(url("?m=22&area=excelsior&plan=city")); { const h = await headline(page), v = pg.CHECKS.area.w.hood.excelsior[0].v;
    ok(h.chg === `+${twoFigures(Math.min(Math.round(v[0]), Math.round(v[2])))} to +${twoFigures(Math.max(Math.round(v[0]), Math.round(v[3])))}` && !h.rough && !/citywide only/.test(h.own), `Excelsior under the city plan gains "${h.chg}", "${h.rough}"`); }

  // the plan's lines are drawn where they run, in Muni's colors with their badges, and go with the budget
  for (const q of ["?m=22", "?m=22&area=excelsior", "?m=100", "?m=0"]) {
    await page.goto(url(q)); await headline(page); await page.waitForFunction(() => window.BP_MAP && window.BP_MAP.getSource("plan-lines") && window.BP_MAP.loaded(), null, { timeout: 30000 }).catch(() => {});
    const got = await page.evaluate(async () => { const x = window.BP_MAP.getSource("plan-lines"), d = x.getData ? await x.getData() : x._data.geojson || x._data; return { on: [...new Set(d.features.map((f) => f.properties.r))].sort(), list: [...document.querySelectorAll("#bp-buys button > span:first-child")].map((e) => e.textContent.split(" ")[0]).sort(), drawn: new Set(window.BP_MAP.queryRenderedFeatures({ layers: ["routes"] }).map((f) => f.properties.r)).size, badges: window.BP_MAP.queryRenderedFeatures({ layers: ["city-badges", "route-badges"] }).length, color: d.features.every((f) => /^#[0-9A-F]{6}$/i.test(f.properties.c)) }; });
    ok(String(got.on) === String(got.list) && got.drawn === got.list.length && got.color && (q === "?m=0" ? !got.on.length : got.badges > 0), `${q}: the map draws ${got.on.join(", ") || "no lines"}, ${got.badges} badges`);
  }

  // the map shades and labels each area by the share of its people with a faster Muni trip, by the big number's own count, and with an area
  // picked the others show what its plan does for them; too few people is striped, apart from no gain
  for (const [q, by, id, m, t] of [["?m=22", "hood", null, 22, "w"], ["?m=300", "hood", null, 300, "w"], ["?m=100", "hood", null, 100, "w"], ["?m=50&by=district&area=10", "district", "10", 50, "w"], ["?m=50&area=mission", "hood", "mission", 50, "w"], ["?m=50&trip=h", "hood", null, 50, "h"], ["?m=0", "hood", null, 0, "w"]]) {
    await page.goto(url(q)); await headline(page); await mapReady(page);
    const got = await mapNow(page), ids = by === "district" ? DISTS : HOODS, all = ids.map((x) => shown(by, id, m * 1e6, t, "own", x)), fits = (x, k) => x.replace("\n", " ") === want[k] || x === "" && ids[k] !== id, who = t === "h" ? "high school students" : "commuters";
    const want = all.map((c, k) => onMap(c, ids[k] === id, id != null)), fill = all.map((c) => { const x = lowOf(c, c.kind); return !c.thin && c.kind === "unknown" ? pg.UNSURE : c.thin || Math.round(c.kind === "range" ? c.hi : x) < 1 ? pg.PALE : pg.RAMP[pg.BREAKS.filter((b) => x / c.of >= b - 1e-9).length]; });
    ok(got.L.every((x, k) => fits(x.label, k)) && got.L.filter((x) => x.label).length >= (id == null && m ? 0.6 * want.filter(Boolean).length : 1) && (await page.locator("#bp-key-unsure").isVisible()) === all.some((c) => !c.thin && c.kind === "unknown") && String(got.A.map((x) => x.fill)) === String(fill) && String(got.A.map((x) => x.few)) === String(all.map((c) => +c.thin)) && got.key === `Percent of ${who} with a faster Muni trip` && got.aria.includes(who) && (m === 0) === want.every((x) => x === "" || x === "Too few"), `${q}: the map reads ${want.slice(0, 12).join(" ")} ..., under "${got.key}"`);
    if (q === "?m=22") { const striped = await page.evaluate(() => [window.BP_MAP.hasImage("few"), new Set(window.BP_MAP.queryRenderedFeatures({ layers: ["few"] }).map((f) => f.properties.id)).size]), key = await page.evaluate(() => [...document.querySelectorAll(".bp-keys .sk-none")].map((x) => x.textContent)); ok(striped[0] && striped[1] === 3 && String(key) === "Too few people,No gain,Don't know", `three areas are striped, with a key entry of their own (${striped}, ${key})`); }
  }
  // a line picked in the list stands out on the map and the rest fade, by mouse and keyboard; over eight lines, all are drawn thinner; each has a solid white edge
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=100")); await headline(page); await mapReady(page);
    const look = async () => { const R = (await mapNow(page)).R, o = {}; for (const x of R) o[x.r] = [x.w, x.o]; return o; }, rows = page.locator("#bp-buys button"), count = await rows.count(), name = await rows.nth(2).getAttribute("data-line"), plain = await look();
    await rows.nth(2).click(); const on = await look(), pressed = await page.locator('#bp-buys [aria-pressed="true"]').getAttribute("data-line"); await rows.nth(2).focus(); await page.keyboard.press("Enter"); const off = await look();
    const paint = await page.evaluate(() => { const m = window.BP_MAP; return [m.getPaintProperty("plan-edge", "line-color"), JSON.stringify(m.getPaintProperty("plan-edge", "line-opacity")), m.getLayer("routes") && JSON.stringify(m.getPaintProperty("city-badges", "icon-opacity"))]; });
    ok(count > 8 && pressed === name && on[name][0] > plain[name][0] && on[name][1] === 1 && Object.entries(on).every(([l, x]) => l === name || x[1] <= 0.25) && Object.values(plain).every((x) => x[1] === 1 && x[0] < 2) && JSON.stringify(off) === JSON.stringify(plain) && String(paint) === '#ffffff,["get","o"],["get","o"]', `${width}px: picking the ${name} of ${count} lines: ${JSON.stringify(on[name])}, the rest ${JSON.stringify(Object.entries(on).find((x) => x[0] !== name)[1])}`);
    // the list says how many lines there are and fades where it has more, and not at its end
    const more = await page.evaluate(async () => { const u = document.getElementById("bp-buys"), was = u.classList.contains("cut"), tall = u.scrollHeight > u.clientHeight; u.scrollTop = 1e6; await new Promise((r) => setTimeout(r, 200)); return [document.getElementById("bp-buys-l").textContent, tall, was, u.classList.contains("cut"), getComputedStyle(u).maskImage || getComputedStyle(u).webkitMaskImage]; });
    ok(more[0] === `Buses added on ${count} lines` && more[1] && more[2] && !more[3], `${width}px: "${more[0]}", and the list fades while there's more below (${more.slice(1, 4)})`);
  }
  await page.goto(url("?m=5")); await headline(page); await mapReady(page); { const R = (await mapNow(page)).R; ok(new Set(R.map((x) => x.r)).size <= 8 && R.every((x) => x.w > 2), "eight lines or fewer are drawn thicker"); }
  // a picked line lets go by the button over the list, Escape, Reset and a tap on the map off any area, and on a phone picking it brings the map into view
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); const done = [];
    for (const how of ["button", "Escape", "water", "Reset"]) {
      await page.goto(url("?m=100")); await headline(page); await mapReady(page);
      const all = page.locator("#bp-all"), before = await all.isVisible(), y = await page.evaluate(() => document.getElementById("bp-buys").getBoundingClientRect().top + scrollY);
      await page.locator("#bp-buys button").nth(2).scrollIntoViewIfNeeded(); await page.locator("#bp-buys button").nth(2).click(); await page.waitForTimeout(900);
      const lit = await page.evaluate(() => { const b = document.getElementById("bp-map").getBoundingClientRect(); return [document.querySelectorAll('#bp-buys [aria-pressed="true"]').length, Math.round(document.getElementById("bp-buys").getBoundingClientRect().top + scrollY), b.top >= -1 && b.bottom <= innerHeight + 1, document.getElementById("bp-all").scrollWidth <= document.getElementById("bp-all").clientWidth && document.querySelector(".bp-only").scrollWidth <= document.querySelector(".bp-only").clientWidth]; }), shown = await all.isVisible(), faded = (await mapNow(page)).R.some((x) => x.o < 1);
      if (how === "button") await all.click(); else if (how === "Escape") await page.keyboard.press("Escape"); else if (how === "Reset") await page.locator(".sf-reset button").click();
      else { const p = await page.evaluate(() => { const m = window.BP_MAP, r = m.getContainer().getBoundingClientRect(), q = m.project([-122.39, 37.815]); return [r.left + q.x, r.top + q.y]; }); await page.mouse.click(...p); }
      await page.waitForTimeout(300); const R = (await mapNow(page)).R;
      if (!before && lit[0] === 1 && lit[1] === Math.round(y) && lit[2] && lit[3] && shown && faded && R.every((x) => x.o === 1) && !await all.isVisible() && await page.locator('#bp-buys [aria-pressed="true"]').count() === 0) done.push(how); else done.push(`not ${how} ${JSON.stringify([before, lit, y, shown, faded])}`);
    }
    ok(String(done) === "button,Escape,water,Reset", `${width}px: a picked line lets go by ${done.join("; ")}`);
  }
  // no label on the map leaves its area or touches another, at either width, as MapLibre itself places them
  for (const width of [1366, 390]) for (const q of ["?m=16", "?m=40", "?m=45", "?m=97", "?m=100", "?m=100&trip=h", "?m=100&by=district", "?m=300"]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page); await mapReady(page); await page.waitForTimeout(800);
    const got = await page.evaluate(async () => {
      const m = window.BP_MAP, s = m.getSource("labels"), d = s.getData ? await s.getData() : s._data.geojson || s._data, bad = new Set(); let n = 0, pts = 0;
      for (const f of d.features.filter((x) => x.properties.label)) {
        const c = m.project(f.geometry.coordinates), { id, size } = f.properties, tall = 0.4 + 0.6 * (f.properties.label.split("\n").length - 1); let seen = 0;
        for (let x = -48; x <= 48; x += 2) for (let y = -tall * size; y <= tall * size; y += 0.2 * size) {
          const p = [c.x + x, c.y + y], on = [...new Set(m.queryRenderedFeatures(p, { layers: ["labels"] }).map((z) => z.properties.id))]; if (!on.includes(id)) continue;
          seen++; pts++; if (on.length > 1) bad.add(`${on} touch`);
          if (!m.queryRenderedFeatures(p, { layers: ["areas"] }).some((z) => z.properties.id === id)) bad.add(`${id} "${f.properties.label}" spills`);
        }
        if (seen) n++; else bad.add(`${id} "${f.properties.label}" isn't drawn`);
      }
      return { n, pts, bad: [...bad], none: d.features.filter((x) => !x.properties.label).map((x) => x.properties.id) };
    });
    ok(got.n >= 8 && !got.bad.length, `${width}px, ${q}: ${got.n} labels, each inside its own area${got.bad.length ? `; not: ${got.bad.join("; ")}` : ""} (no room in ${got.none.length}: ${got.none.join(", ")})`);
  }
  // the key has an entry for areas we don't know about while one is on the map, and its numbers still don't touch
  for (const width of [1366, 390]) for (const [q] of [["?m=50&trip=h"], ["?m=45"], ["?m=100"], ["?m=22"]]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page); await mapReady(page); const has = (await mapNow(page)).L.some((x) => /^Don't/.test(x.label)) || (await mapNow(page)).A.some((x) => x.unsure);
    const k = await page.evaluate(() => { const L = [...document.querySelectorAll(".bp-key .sk-l")].map((e) => e.getBoundingClientRect()), S = [...document.querySelectorAll(".bp-keys .sk-none")].filter((e) => e.offsetWidth), wide = innerWidth > 400, scale = document.querySelector(".bp-key").getBoundingClientRect(), g = S.map((e) => e.getBoundingClientRect()).concat(wide ? scale : []); return [S.map((e) => e.textContent).join(), Math.min(...L.slice(1).map((x, i) => x.left - L[i].right)), Math.min(...g.slice(1).map((x, i) => x.left - g[i].right)), g.at(-1).right <= innerWidth, Math.max(...S.map((e) => e.scrollWidth - e.clientWidth)), Math.min(...S.map((e) => parseFloat(getComputedStyle(e).fontSize))), wide || g.every((x) => x.top === g[0].top && x.bottom <= scale.top)]; });
    ok(k[0] === "Too few people,No gain" + (has ? ",Don't know" : "") && k[1] >= 3 && k[2] >= 10 && k[3] && k[5] >= 11 && k[6] && k[4] <= 0, `${width}px, ${q}: the key reads ${k}`); }
  // at city zoom a line's number shows once or twice, on its own line, clear of the map's words and the other numbers; closer in it repeats
  for (const width of [1366, 390]) for (const q of ["?m=22", "?m=100", "?m=300", "?m=22&area=excelsior", "?m=100&by=district"]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page); await mapReady(page); await page.waitForTimeout(600);
    const got = await page.evaluate(async () => {
      const m = window.BP_MAP, data = async (s) => { const x = m.getSource(s); return (x.getData ? await x.getData() : x._data.geojson || x._data).features; }, n = {}, bad = new Set(), D = await data("plan-badges"), r = m.getContainer().getBoundingClientRect();
      for (const f of D) n[f.properties.r] = (n[f.properties.r] || 0) + 1;
      for (let x = 0; x < r.width; x += 5) for (let y = 0; y < r.height; y += 5) { const on = m.queryRenderedFeatures([x, y], { layers: ["city-badges", "labels", "label-sel"] }); if (on.some((f) => f.layer.id === "city-badges") && new Set(on.filter((f) => f.layer.id === "city-badges").map((f) => f.properties.r)).size > 1) bad.add(on.map((f) => f.properties.r || f.properties.id).join(" and ")); }
      for (const f of D) { const c = m.project(f.geometry.coordinates), hw = Math.max(17, 8 + 7 * f.properties.r.length) / 2 + 3, near = m.queryRenderedFeatures([[c.x - hw, c.y - 12], [c.x + hw, c.y + 12]], { layers: ["routes"] }); if (c.x > 0 && c.x < r.width && c.y > 0 && c.y < r.height && !near.some((z) => z.properties.r === f.properties.r)) bad.add(`${f.properties.r} off its line`); }
      const L = (await data("labels")).filter((f) => f.properties.label).map((f) => [m.project(f.geometry.coordinates), f.properties]), near = [];   // badges within 5 px of a percentage's own box
      for (const f of D) { const c = m.project(f.geometry.coordinates), w = Math.max(17, 8 + 7 * f.properties.r.length) / 2; for (const [p, t] of L) { const rows = t.label.split("\n"); if (Math.abs(p.x - c.x) < w + 5 + 0.28 * t.size * Math.max(...rows.map((x) => x.length)) && Math.abs(p.y - c.y) < 14 + 0.4 * t.size + 0.6 * t.size * (rows.length - 1)) near.push(`${f.properties.r} by ${t.id}`); } }
      return { near, n, drawn: new Set(m.queryRenderedFeatures({ layers: ["city-badges"] }).map((f) => f.properties.r)).size, old: m.queryRenderedFeatures({ layers: ["route-badges"] }).length, lines: new Set((await data("plan-lines")).map((f) => f.properties.r)).size, zoom: m.getZoom(), bad: [...bad] };
    });
    ok(got.zoom < 12 && !got.old && !got.bad.length && Object.values(got.n).every((x) => x <= 2) && (got.lines <= 10 ? got.drawn === got.lines : !got.near.length && got.drawn >= 5), `${width}px, ${q}: ${got.drawn} of ${got.lines} lines numbered, each at most twice (${JSON.stringify(got.n)})${got.near.length ? `; near a percentage: ${got.near}` : ""}${got.bad.length ? `; not: ${got.bad.join("; ")}` : ""}`);
  }
  // with many lines the percentages come first: a line without room for its number shows it once it's picked in the list, and with an area picked under
  // the city's plan every line that serves it has its number
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=1478")); await headline(page); await mapReady(page); await page.waitForTimeout(600);
    const on = () => page.evaluate(async () => { const x = window.BP_MAP.getSource("plan-badges"), d = x.getData ? await x.getData() : x._data.geojson || x._data; return [...new Set(d.features.map((f) => f.properties.r))]; });
    const first = await on(), all = await page.evaluate(() => [...document.querySelectorAll("#bp-buys [data-line]")].map((b) => b.dataset.line)), bare = all.filter((l) => !first.includes(l)), shy = [];
    for (const l of bare.slice(0, 6)) { await page.locator(`#bp-buys [data-line="${l}"]`).click(); if (!(await on()).includes(l)) shy.push(l); }
    await page.goto(url("?m=1478&area=outer-richmond&plan=city")); await headline(page); await mapReady(page); await page.waitForTimeout(600); const got = await on(), serve = pg.LINE_HOODS, want = all.filter((l) => serve[l]?.includes?.("outer-richmond") ?? "outer-richmond" in (serve[l] || {}));
    ok(bare.length > 0 && !shy.length && want.length > 1 && want.every((l) => got.includes(l)), `${width}px: ${first.length} of ${all.length} lines have room for a number; the rest show it when picked${shy.length ? `, not ${shy}` : ""}; Outer Richmond's ${want} have theirs (${got})`);
  }
  // an area we don't know about is on the key whenever it's on the map, under an area's own plan too, with the key's own edge; the fold-outs aren't red
  for (const q of ["?m=22&area=excelsior", "?m=100", "?m=22"]) { await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(url(q)); await headline(page); await mapReady(page); await page.waitForTimeout(500);
    const A = (await mapNow(page)).A, white = A.filter((x) => x.fill === pg.UNSURE), edge = await page.evaluate(() => [new Set(window.BP_MAP.queryRenderedFeatures({ layers: ["unsure"] }).map((f) => f.properties.id)).size, window.BP_MAP.getPaintProperty("unsure", "line-color")]), key = await page.evaluate(() => [document.getElementById("bp-key-unsure").offsetWidth > 0, getComputedStyle(document.querySelector("#bp-key-unsure i")).borderTopColor]);
    const color = await page.evaluate(() => ["#bp-adv", "#bp-split"].map((e) => { const s = getComputedStyle(document.querySelector(e + " summary")); return [s.color, s.fontSize, s.fontWeight, s.padding].join(); }).concat(getComputedStyle(document.querySelector(".bp-money")).color));
    ok(key[0] === white.length > 0 && white.every((x) => x.unsure === 1) && edge[0] === white.length && edge[1] === "#9aa5b1" && key[1] === "rgb(154, 165, 177)" && color[0].startsWith(color[2]) && /^rgb\((\d+), (\d+), (\d+)\)/.exec(color[1]).slice(1).every((v, i, a) => Math.abs(v - a[0]) < 40), `${q}: ${white.length} areas we don't know about, on the key and edged like it (${white.map((x) => x.id)}); the fold-outs are ${color.slice(0, 2)}`); }
  // on a phone the (i)'s words never cover the count or run off the screen, wherever the page is scrolled to
  await page.setViewportSize({ width: 390, height: 844 });
  for (const q of ["?m=22&area=excelsior", "?m=100&area=marina&plan=city", "?m=22&area=oceanview-merced-ingleside", "?m=100"]) {
    await page.goto(url(q)); await headline(page); await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {}); const seen = [];
    for (const at of [830, 600, 420, 250]) {
      await page.evaluate((y) => scrollBy({ top: document.getElementById("bp-count-i").getBoundingClientRect().bottom - y, behavior: "instant" }), at); await page.waitForTimeout(200);
      await page.evaluate(() => document.getElementById("bp-count-i").click()); await page.waitForTimeout(600);
      seen.push(await page.evaluate(() => { const w = document.querySelector("wa-popover[for=bp-count-i]"), b = w.shadowRoot.querySelector("[part~=body]").getBoundingClientRect(), f = document.getElementById("bp-fast").getBoundingClientRect(); return { open: w.open, over: b.top < f.bottom && b.bottom > f.top, top: Math.round(b.top), bottom: Math.round(b.bottom), paragraphs: w.querySelectorAll("li").length }; }));
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    }
    ok(seen.every((s) => s.open && !s.over && s.top >= 0 && s.bottom <= 844 && s.bottom - s.top < 0.3 * 844 && s.paragraphs === 2), `390px, ${q}: the (i) opens clear of the count (${JSON.stringify(seen)})`);
  }
  // the safe alternatives, the split by car at home and what the buses are picked by open together under one heading, with no line edits open
  for (const [width, q] of [[1366, "?m=22&area=russian-hill"], [1366, "?m=1478&area=japantown"], [1366, "?m=5&by=district&area=7"], [1366, "?m=1478"], [390, "?m=22"]]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page); const was = await page.locator("#bp-bars").isVisible(); await page.locator("#bp-split summary").click();
    ok(!was && await page.locator("#bp-bars").isVisible() && await page.locator("#bp-split summary").textContent() === "People with a safe alternative" && await page.evaluate(() => ["bp-gain", "bp-bars", "bp-pick", "bp-gain-own"].every((x) => { const e = document.getElementById(x); return document.getElementById("bp-split").contains(e) && e.offsetHeight > 0; })) && !await page.locator("#bp-adv-body").isVisible() && !/adv=/.test(page.url()) && (width < 400 || await page.evaluate(() => document.querySelector(".about-link a").getBoundingClientRect().bottom <= 768)), `${width}px, ${q}: the count of safe alternatives opens by itself, on one screen`); }
  // on a phone the marks sit right under the slider's track
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=22")); await headline(page);
  { const gap = await page.evaluate(() => { const a = document.getElementById("bp-m").getBoundingClientRect(), b = document.querySelector("#bp-ticks button").getBoundingClientRect(); return Math.round(b.top - (a.top + a.height / 2)); }); ok(gap >= 6 && gap <= 16, `390px: the marks start ${gap}px under the middle of the slider`); }
  await page.setViewportSize({ width: 1366, height: 768 });

  // who gains, by car at home: today's count, the plan's gain to about two figures beside it and in full in the bar; today's alone where
  // the checks can't tell, and with nothing bought
  for (const [q, by, id, m, told] of [["?m=22", "hood", null, 22, 1], ["?m=300", "hood", null, 300, 1], ["?m=30&area=excelsior", "hood", "excelsior", 30, 1], ["?m=22&by=district&area=10", "district", "10", 22, 1], ["?m=10&area=oceanview-merced-ingleside", "hood", "oceanview-merced-ingleside", 10, 0], ["?m=0", "hood", null, 0, 0]]) {
    await page.goto(url(q + "&adv=1")); const h = await headline(page), T0 = B.trips.w.today, i = id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id), P = planFor(B, "w", by, id);
    const b = i < 0 ? viewRow({ hood: T0.hood }, "hood", -1) : T0[by][i], w = viewRow(budgetRows(T0, P, allocate(P, m * 1e6).n), by, i), at = told ? w : b;
    const R = await page.evaluate(() => [...document.querySelectorAll(".bp-bar")].map((x) => ({ yes: +x.querySelector(".t b").textContent.replace(/,/g, ""), gain: x.querySelector(".g b")?.textContent ?? null, fill: parseFloat(x.querySelector(".fl").style.width) })));
    const gains = R.map((x) => +String(x.gain).replace("about ", "").replace("−", "-").replace(/[+,]/g, "")), today = Math.round(b[0]), G = groups(b, w);
    ok(R.every((x, k) => x.yes === twoFigures(G[k].yes)) && (told ? R.every((x) => /^about [+−]?[\d,]+$/.test(x.gain)) && gains.every((x, k) => x === twoFigures(groups(b, w)[k].gain)) : R.every((x) => x.gain === "")) && Math.abs(R[0].fill - 100 * at[1] / at[3]) < 0.002 && Math.abs(R[1].fill - 100 * (at[0] - at[1]) / (at[2] - at[3])) < 0.002, `${q}: ${R.map((x) => `${x.yes} "${x.gain}" ${x.fill}%`).join(" and ")}, for +${h.n} on ${today}`);
  }
  // a change under one person is said in words
  await page.goto(url("?m=10&area=oceanview-merced-ingleside")); await headline(page); ok(/^Too uncertain to tell whether more commuters would have a safe alternative$/.test((await headline(page)).line), "too uncertain to tell says of what");
  await page.goto(url("?m=22")); await headline(page); ok(await page.locator("#bp-what").isVisible(), "the count is in words");
  // results of under 10 people read the same way in both numbers, with the tests' own figures on the (i)
  // where every run agrees there's no range to give, so the (i) says so: it once read "The results ran from 0."
  await page.goto(url("?m=2&area=japantown")); { const h = await headline(page); ok(/^Almost no change in commuters with a safe alternative$/.test(h.line), `Japantown at $2 million: "${h.fast} ${h.what}", "${h.line}"`); }
  // a range stretched to take in our own estimate says so
  for (const [q, ran, own] of [["?m=300&trip=h", "+241 to +250", "+230"]]) { await page.goto(url(q)); await headline(page); const s = await page.locator("#bp-gain-own").textContent(); ok(s.endsWith("The range is the lowest and highest result, stretched to take in our own estimate.") && (await page.locator("#bp-chg").textContent()).startsWith(`${own} to `) && ran, `${q}: "${s}"`); }

  await page.goto(url("?m=22&area=bernal-heights"));
  ok(await page.locator("wa-popover[for=bp-count-i] a").getAttribute("href") === `${BASE}${about.path}/#routed-whole` && await page.locator(".about-link a").getAttribute("href") === `${BASE}${about.path}/` && about.render().includes('id="routed-whole"'), "the (i) links to the accuracy section, and both About links end in a slash");

  // the section on safe alternatives and the about page say the same thing about it, and the gain is the one they name
  await page.goto(url("?m=22"));
  const cityGain = "+" + (await headline(page)).n;
  ok(cityGain === "+319" && pg.GAIN_NOTE.includes(`${cityGain} comes from`) && about.render().includes(pg.GAIN_NOTE), `the gain at $22 million is ${cityGain} on both pages`);
  await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
  await page.locator("#bp-count-i").click();
  const pop = page.locator("wa-popover[for=bp-count-i] li");
  await pop.first().waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  ok(await pop.first().isVisible() && await pop.first().textContent() === "Faster trips are an average over 64 start times. The value of a shorter gap between buses comes from European studies." && await pop.count() === 2 && await pop.nth(1).textContent() === "How we test plans" && await page.evaluate(() => document.getElementById("bp-gain").textContent.includes("with a safe alternative: Muni, walking or comfortable biking, quick enough to compete with driving.") && document.getElementById("bp-gain-own").textContent === "We tested this plan 8 times with every bus running at once. The range is the lowest and highest result."), `the (i) beside the count says how it was made ("${await pop.first().textContent()}")`);
  { const i = await page.evaluate(() => { const r = document.getElementById("bp-count-i").getBoundingClientRect(); return [r.width, r.height]; }); ok(i.every((x) => x >= 24), `1366px: the (i) is ${i.map(Math.round).join(" by ")} px`); }
  await page.goto(url("?m=10&area=oceanview-merced-ingleside")); await headline(page);
  ok(/The results ran from −1 to \+50, so we can't tell\./.test(await page.locator("#bp-gain-own").textContent()), "a range below zero is in the section");

  // moving the slider moves nothing below the gain, on a laptop or a phone
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    await page.goto(url("?area=bernal-heights")); await headline(page);
    const seen = [];
    for (const m of [0, 2, 22, 50, 400].map((x) => pg.STOPS.reduce((b, y, i) => (Math.abs(y - x) < Math.abs(pg.STOPS[b] - x) ? i : b), 0))) seen.push(String(await page.evaluate((v) => { const s = document.getElementById("bp-m"); s.value = v; s.dispatchEvent(new Event("input")); return ["bp-rough", "bp-ticks", "bp-buys-l", ...(innerWidth < 900 ? ["bp-m"] : [])].map((x) => Math.round(document.getElementById(x).getBoundingClientRect().top)); }, m)));
    ok(new Set(seen).size === 1, `${width}px: the figures stay put from $0 to $400 million (${seen.join(" | ")})`);
  }
  for (const width of [1366, 390]) {   // the longest words too, and the (i) keeps a word beside it
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22")); await headline(page);
    const seen = []; for (const m of [22, 300, 700, 1478]) seen.push(await page.evaluate((v) => { const s = document.getElementById("bp-m"); s.value = v; s.dispatchEvent(new Event("input")); const i = document.querySelector("#bp-count-i > span").getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(document.getElementById("bp-what-z")); const w = g.getBoundingClientRect(); return [Math.round(document.getElementById("bp-rough").getBoundingClientRect().top), i.top < w.bottom && i.bottom > w.top]; }, pg.STOPS.reduce((b, y, i) => (Math.abs(y - m) < Math.abs(pg.STOPS[b] - m) ? i : b), 0)));
    ok(new Set(seen.map((x) => x[0])).size === 1 && seen.every((x) => x[1]), `${width}px, the city: nothing moves up to the last budget, and the (i) has a word beside it (${seen.join(" | ")})`);
  }
  // nor does picking an area, though a district has fewer tested budgets to mark
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22")); await headline(page);
    const seen = []; for (const v of ["all", "district:10", "Portola", "Mission", "district:9"]) seen.push(String(await page.evaluate((x) => { document.querySelector(`.ss-opt[data-value="${x}"]`).click(); return ["bp-buys-l", "bp-fast", "bp-rough"].map((e) => Math.round(document.getElementById(e).getBoundingClientRect().top)); }, v)));
    ok(new Set(seen).size === 1, `${width}px: nothing moves as the area changes (${seen.join(" | ")})`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // an area by name, from the keyboard alone
  await page.goto(url("?m=22")); await headline(page);
  await page.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});
  await page.locator("#ss-area-btn").focus(); await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "ss-area-find", null, { timeout: 10000 }).catch(() => {});
  await page.keyboard.type("portola"); await page.keyboard.press("Enter"); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "Portola, if spent here" && /area=portola/.test(page.url()) && await page.locator("[data-area-label]").textContent() === "Portola", "typing a neighborhood's name and Enter picks it");
  // the list fades out over a tenth of a second, and a click in that time leaves it shut, so wait for it to close as a reader would
  await page.locator("#ss-area-find").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#ss-area-btn").click(); await page.locator('.ss-opt[data-value="district:9"]').click(); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "District 9, if spent here" && await page.locator('[data-by="district"]').getAttribute("aria-pressed") === "true", "picking a district switches the map to districts");
  await page.locator("#ss-area-find").waitFor({ state: "hidden", timeout: 10000 });
  await page.locator("#ss-area-btn").click(); await page.locator('.ss-opt[data-value="all"]').click(); await headline(page);
  ok(await page.locator("#bp-area").textContent() === "Citywide" && !/area=/.test(page.url()), "All of San Francisco goes back to the city");
  const names = await page.evaluate(() => [...document.querySelectorAll("#ss-area-list .ss-opt")].map((o) => o.dataset.value).filter((v) => v !== "all" && !v.startsWith("district:")));
  ok(names.length === B.hoods.length && B.hoods.every((h) => names.includes(h.name.replace(/ /g, "_"))), `every neighborhood on the map is in the list (${names.length})`);

  // large costs read in billions, and the last budget has nothing left over
  await page.goto(url("?m=1480")); const most = (await headline(page)).spent;
  ok(/^\+[\d,]+ buses\. Buying them could add up to \$1\d\dM a year\. Muni ran 519 buses at its busiest hour in 2025\. We haven't checked whether it has the buses or operators for this\.$/.test(most) && await page.locator("#bp-cap").textContent() === "", `the last budget says what we haven't checked ("${most}")`);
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
      const drawn = await page.waitForFunction(([name, id]) => { const m = window.BP_MAP; return document.getElementById("bp-area").textContent === `${name}, if spent here` && m.queryRenderedFeatures().some((f) => f.source === "labels" && f.properties.id === id); }, [h.name, h.slug], { timeout: 8000 }).then(() => true, () => false);
      if (!drawn) missing.push(h.name);
    }
    ok(!missing.length, `${width}px: each of the ${B.hoods.length} neighborhoods' percent is drawn when it's picked${missing.length ? `; missing: ${missing}` : ""}`);
  }
  // and on a phone most of the others have theirs too, inside their own borders
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=50")); await headline(page); await page.waitForFunction(() => window.BP_MAP && window.BP_MAP.loaded(), null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(800);
  const drawnAt = await page.evaluate(() => new Set(window.BP_MAP.queryRenderedFeatures({ layers: ["labels"] }).map((f) => f.properties.id)).size);
  ok(drawnAt >= 24, `390px: ${drawnAt} of the ${B.hoods.length} neighborhoods have their percent on the map as it opens`);
  await page.setViewportSize({ width: 1366, height: 768 });

  // on a phone the city fills most of the map's width, clear of the title, and a tap on any area, labeled or not, gives its figure
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=22")); await headline(page); await page.waitForFunction(() => window.BP_MAP && window.BP_MAP.loaded(), null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(500);
  { const fit = await page.evaluate(() => { const m = window.BP_MAP, r = m.getContainer().getBoundingClientRect(), a = m.project([-122.5149, 37.76]), b = m.project([-122.3573, 37.72]), top = m.project([-122.44, 37.811]).y, t = document.querySelector(".bp-title").getBoundingClientRect(), z = document.querySelector(".bp-map .maplibregl-ctrl-zoom-in"); return { part: (b.x - a.x) / r.width, clear: Math.round(top - (t.bottom - r.top)), zoom: !!z && z.offsetWidth > 0 }; });
    ok(fit.part >= 0.78 && fit.clear >= 0 && !fit.zoom, `390px: the city is ${Math.round(100 * fit.part)}% of the map's width, ${fit.clear}px under the title`);
    const P = B.trips.w.plans.city, F = budgetRows(B.trips.w.today, P, allocate(P, 22e6).n).hood, bare = await page.evaluate(() => { const m = window.BP_MAP, seen = new Set(m.queryRenderedFeatures({ layers: ["labels"] }).map((f) => f.properties.id)); return [...new Set(m.queryRenderedFeatures({ layers: ["areas"] }).map((f) => f.properties.id))].filter((x) => !seen.has(x)); }), miss = [];
    for (const id of bare.filter((x) => F[HOODS.indexOf(x)][4] >= 10)) {
      await page.goto(url("?m=22")); await headline(page); await page.waitForFunction(() => window.BP_MAP && window.BP_MAP.loaded(), null, { timeout: 30000 }).catch(() => {});
      const at = await page.evaluate(async (x) => { const m = window.BP_MAP, s = m.getSource("labels"), d = s.getData ? await s.getData() : s._data.geojson || s._data, p = m.project(d.features.find((f) => f.properties.id === x).geometry.coordinates), r = m.getContainer().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }, id);
      await page.mouse.click(...at); const h = await headline(page); if (!h.q.includes(`area=${id}`) || !/, if spread citywide: /.test(h.swap)) miss.push(`${id}: ${h.q} ${h.swap}`);
    }
    ok(!miss.length, `390px: the areas with people gaining and no label on the map give their figure when tapped (of ${bare.length} with none)${miss.length ? `; not ${miss}` : ""}`); }
  await page.setViewportSize({ width: 1366, height: 768 });

  // with a line edited, its buses and cost are counted once, under What it buys, and nowhere else
  for (const [q, by, id, m, edits] of [[`?m=10&area=excelsior&adv=1&e=8.20.1.0.a.0`, "hood", "excelsior", 10, { 8: { b: 20, k: 1, p: 0, scope: "area", stops: false } }], [`?m=22&adv=1&e=14R.9.1.0.l.0`, "hood", null, 22, { "14R": { b: 9, k: 1, p: 0, scope: "line", stops: false } }]]) {
    await page.goto(url(q)); const h = await headline(page), w = purchases(allocate(planFor(B, "w", by, id), m * 1e6), edits, PRICE), name = Object.keys(edits)[0];
    ok(h.spent === `+${w.buses} buses: ${costLine(w.cost, w.buses, B.vehicle.yearly)}.${overBudget(w.cost, m) ? ` ${overBudget(w.cost, m)}.` : ""}` && (overBudget(w.cost, m) !== "") === (w.cost > m * 1e6 + 5e4) && h.buys.includes(`${name} ${pg.LINE_FACTS.find((l) => l.name === name).long}+${edits[name].b}`) && !/pick|serve neighbors/.test(h.cost) && !/a year|Buses on these lines/.test(await page.locator("#bp-adv-body").textContent()), `${q}: "${h.buys}", "${h.spent}"`);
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

  // a budget past what an area can use says so beside the cost, once and rounded, with no second total by the buses, and one it can use says nothing
  for (const [q, by, id, m, t, name] of [["?m=1478&area=japantown", "hood", "japantown", 1478, "w", "Japantown"], ["?m=1478&by=district&area=10", "district", "10", 1478, "w", "District 10"], ["?m=22&trip=h&area=presidio", "hood", "presidio", 22, "h", "Presidio"], ["?m=1478&area=financial-district-south-beach", "hood", "financial-district-south-beach", 1478, "w", "Financial District/South Beach"], ["?m=100&area=japantown", "hood", "japantown", 100, "w", "Japantown"], ["?m=300", "hood", null, 300, "w", null]]) for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(q)); await headline(page);
    const c = await page.evaluate(() => { const e = document.getElementById("bp-cap"), b = e.getBoundingClientRect(); return { said: e.textContent, fits: e.scrollWidth <= e.clientWidth && b.height <= 40, spent: document.getElementById("bp-spent").textContent }; }), P = planFor(B, t, by, id), want = leftOver(name, P, m), a = allocate(P, m * 1e6), n = purchases(a, {}, PRICE).buses;
    ok(c.said === want && c.fits && (!want || !n ? true : c.spent.startsWith(`+${n} bus${n > 1 ? "es" : ""}. ${buyLine(n, B.vehicle.yearly)}.`) && !/a year to run/.test(c.spent)) && c.spent.includes(fleetNote(P, m, a.spent, pg.FLEET_FROM, B.vehicle.peak[2025])) && !/All the money is spent/.test(await page.locator(".bp").textContent()), `${width}px, ${q}: "${c.said}"`);
  }
  // on a phone everything tapped is 44 px each way, and the buses come right after the result
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=22&by=district&area=10&adv=1")); await headline(page); await page.waitForSelector("#bp-b", { timeout: 30000 }); await page.waitForSelector(".sf-reset button", { timeout: 30000 }).catch(() => {});
  const small = await page.evaluate(() => [...document.querySelectorAll(".bp button, .bp select, .bp input, .bp summary")].concat([...document.querySelectorAll(".about-link a, .site-license a")]).filter((e) => e.offsetWidth && !e.closest("wa-popover") && !e.closest(".bp-ticks")).map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.className || e.tagName, Math.round(b.width), Math.round(b.height)]; }).filter((x) => x[1] < 44 && !/^A$|gh-link/.test(x[0]) || x[2] < 44));
  // the marks sit closer than 44 px, so each is as wide as its room and 44 px tall; the map's credits are 24 px or more
  await page.goto(url("?m=22&area=excelsior")); await headline(page); await page.waitForSelector(".bp-map .maplibregl-ctrl-attrib a", { state: "attached", timeout: 30000 }).catch(() => {});
  const marksAt = await page.evaluate(() => [[...document.querySelectorAll("#bp-ticks button:not(.t)")].map((e) => { const b = e.getBoundingClientRect(), x = document.elementFromPoint(b.left + b.width / 2, b.bottom - 3); return [Math.round(b.width), Math.round(b.height), x === e]; }), [...document.querySelectorAll(".bp-map .maplibregl-ctrl-attrib a")].filter((e) => e.offsetWidth).map((e) => Math.round(e.getBoundingClientRect().height))]);
  ok(marksAt[0].length >= 3 && marksAt[0].every((x) => x[0] >= 36 && x[1] >= 44 && x[2]) && marksAt[1].every((x) => x >= 24), `390px: the marks and the map's credits are big enough to tap (${JSON.stringify(marksAt)})`);
  await page.goto(url("?m=22&by=district&area=10&adv=1")); await headline(page);
  ok(!small.length, `390px: every button, slider and list is at least 44 px each way${small.length ? `; smaller: ${small.join("; ")}` : ""}`);
  const foot = await page.evaluate(() => { const L = [...document.querySelectorAll(".site-license a")].map((e) => e.getBoundingClientRect()), g = document.querySelector(".site-license .gh-link"), b = g && g.getBoundingClientRect(), x = g && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); const t = document.createRange(); t.selectNodeContents(document.querySelector(".site-license a")); const c = t.getBoundingClientRect(); return !g || c.bottom <= b.top + 1 || c.top >= b.bottom || c.right <= b.left || c.left >= b.right; });
  ok(foot, "390px: the footer's GitHub button covers no words");
  const flow = await page.evaluate(() => [".bp-mapwrap", ".bp-trip", ".bp-slide", ".bp-head", ".bp-list", ".bp-cost", ".bp-adv"].map((x) => Math.round(document.querySelector(x).getBoundingClientRect().top)));
  ok(String(flow) === String(flow.slice().sort((a, b) => a - b)), `390px: map, trips, slider, result, buses, cost, Advanced (${flow})`);
  await page.setViewportSize({ width: 1366, height: 768 });
  // the way back from an area, beside its name; the color key has a number at every change of color
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22&area=portola")); await headline(page);
    await page.evaluate(() => document.querySelector('.ss-opt[data-value="all"]').click()); await headline(page);
    ok(await page.locator("#bp-area").textContent() === "Citywide" && !await page.locator("#bp-clear").count() && await page.locator("[data-area-label]").textContent() === "All of San Francisco", `${width}px: the menu, and no second button, goes back to the city`);
    const key = await page.evaluate(() => { const L = [...document.querySelectorAll(".bp-key .sk-l")].map((e) => [e.textContent, e.getBoundingClientRect()]); return [L.map((x) => x[0]).join(" "), Math.min(...L.slice(1).map((x, i) => x[1].left - L[i][1].right))]; });
    ok(key[0] === "0% 5 10 20 30 40 60 80 100" && key[1] >= 2, `${width}px: the key reads ${key[0]}, ${key[1].toFixed(1)}px apart`);
  }
  await page.setViewportSize({ width: 1366, height: 768 });

  // the open Advanced box keeps its text off its border
  for (const width of [1366, 390]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22&adv=1")); await headline(page); await page.waitForSelector("#bp-b", { timeout: 30000 });
    const pad = await page.evaluate(() => { const b = document.getElementById("bp-adv").getBoundingClientRect(), k = [...document.querySelectorAll("#bp-adv-body > *, #bp-adv .ss-area-row")].map((e) => e.getBoundingClientRect()).filter((x) => x.width); return [Math.min(...k.map((x) => x.left)) - b.left, b.right - Math.max(...k.map((x) => x.right)), b.bottom - Math.max(...k.map((x) => x.bottom))].map(Math.round); });
    ok(pad.every((x) => x >= 10), `${width}px: the open Advanced box has room inside its border (${pad})`); }
  await page.setViewportSize({ width: 1366, height: 768 });

  // Advanced opens in the room the list gives up, so the page keeps its height with an edit in it
  { const H = []; for (const q of ["?m=22", "?m=22&adv=1", "?m=22&area=excelsior&adv=1&e=8.12.1.0.a.0", "?m=1478&adv=1"]) { await page.goto(url(q)); await headline(page); await mapReady(page); await page.waitForTimeout(800); H.push(await page.evaluate(() => [document.documentElement.scrollHeight, Math.round(document.querySelector(".about-link a").getBoundingClientRect().bottom)].join())); }
    ok(new Set(H).size === 1 && +H[0].split(",")[1] <= 768, `1366px: Advanced moves nothing under it (${H.join(" | ")})`); }

  // no control for faster riding, whose counts came out far above a full routing, and an older link that set one opens without it
  const noSpeed = []; for (const q of ["?m=22&adv=1", "?m=22&adv=1&e=14R.0.1.10.a.0"]) { await page.goto(url(q)); noSpeed.push((await headline(page)).fast); await page.waitForSelector("#bp-b", { timeout: 30000 }); }
  ok(noSpeed[0] === noSpeed[1] && !/faster riding|% faster/i.test(await page.textContent("#bp-adv")) && !await page.locator("#bp-p").count(), `an old link to a faster 14R opens on the budget alone ("${noSpeed[1]}")`);

  // no control for fewer stops either: an older link that set it opens without it, and keeps buses added beside it
  for (const [q, want, e] of [["?m=22&area=excelsior&adv=1&e=14.0.1.0.a.1.excelsior", "?m=22&area=excelsior&adv=1", false], ["?m=22&area=excelsior&adv=1&e=8.6.1.0.a.1.excelsior", "?m=22&area=excelsior&adv=1&e=8.6.1.0.a.0", true]]) {
    await page.goto(url(want)); const plain = await headline(page); await page.goto(url(q)); const h = await headline(page); await page.waitForSelector("#bp-b", { timeout: 30000 });
    ok(h.fast === plain.fast && h.q === want && (h.rough === MIX_ROUGH) === e && !/fewer stops/i.test(await page.textContent("#bp-adv")) && !await page.locator("#bp-st").count(), `an old link to fewer stops opens without them ("${h.fast}", ${h.q})`);
  }
  // a train, a cable car or a bus with no price isn't offered, so nothing free can be added; an older link that had one opens without it, and keeps
  // the buses beside it
  for (const [q, want] of [["?m=22&adv=1&e=N.17.1.0.l.0", "?m=22&adv=1"], ["?m=22&area=inner-sunset&adv=1&e=N.0.2.0.a.0", "?m=22&area=inner-sunset&adv=1"], ["?m=50&by=district&area=3&adv=1&e=CA.0.2.0.a.0", "?m=50&by=district&area=3&adv=1"], ["?m=22&adv=1&e=35.0.3.0.l.0", "?m=22&adv=1"], ["?m=22&adv=1&e=8.6.1.0.l.0,N.17.1.0.l.0", "?m=22&adv=1&e=8.6.1.0.l.0"]]) {
    await page.goto(url(want)); const plain = await headline(page); await page.goto(url(q)); const h = await headline(page);
    ok(h.fast === plain.fast && h.cost === plain.cost && h.q === want && h.rough === plain.rough && !/train|priced/i.test(h.buys + h.cost), `${q} opens as ${want} ("${h.fast}", "${h.rough}")`);
  }

  // the switch between districts and neighborhoods: the 8 doubled citywide stays, counted the same, and doubled in District 10 it stays with District 10
  await page.goto(url(`?by=district&area=10&adv=1&${E8}`)); const ten = await headline(page); await page.click('[data-by="hood"]'); const gone = await headline(page);
  ok(ten.q.includes(E8) && !/[?&]e=/.test(gone.q) && gone.area === "Citywide" && gone.n === 0, `an edit made in District 10 stays there when the switch goes to Neighborhood: ${ten.q}, then ${gone.q}`);
  await page.goto(url(`?by=district&adv=1&${E8}`));
  await headline(page);
  await page.click('[data-by="hood"]');
  const sw = await headline(page), [city] = expected(twice8, "hood", null);
  ok(sw.n === city && sw.q.includes(E8), `switching from District to Neighborhood keeps a citywide edit: ${sw.n} (want ${city}), ${sw.q}`);

  // the plan the reader chose goes with them from area to area, and Reset puts it back to the area's own
  await page.goto(url("?m=50&area=excelsior")); await headline(page); await page.locator("#bp-swap").click(); await headline(page);
  { const choose = async (v) => { await page.evaluate((x) => document.querySelector(`.ss-opt[data-value="${x}"]`).click(), v); return headline(page); }, a = await choose("Mission"), b = await choose("district:5"), c = await choose("all"), d = await choose("Portola"); await page.locator("#bp-swap").click(); await headline(page); const e = await choose("Mission");
    ok([a, b, d].every((x) => /, if spread citywide$/.test(x.area) && /plan=city/.test(x.q)) && c.area === "Citywide" && !/plan=/.test(c.q) && e.area === "Mission, if spent here", `the plan choice stays from area to area: ${[a, b, c, d, e].map((x) => x.area).join(" | ")}`); }

  // Back undoes a change of trips, area or plan, one at a time and on this page, and not a slider move, whose budget it keeps
  await page.goto(url("?m=22")); await headline(page);
  { const view = async () => { const h = await headline(page); return [await page.locator('[data-trip="h"]').getAttribute("aria-pressed") === "true" ? "h" : "w", h.area, /^\$(\d+)/.exec(await page.locator("#bp-mv").textContent())?.[1], await page.locator("[data-area-label]").textContent()].join(" "); }, slide = (m) => page.evaluate((v) => { const s = document.getElementById("bp-m"); s.value = v; s.dispatchEvent(new Event("input")); }, pg.STOPS.indexOf(m)), seen = [];
    await page.click('[data-trip="h"]'); await headline(page); await page.evaluate(() => document.querySelector('.ss-opt[data-value="Excelsior"]').click()); await headline(page); await slide(40); await slide(45); await slide(50); await page.locator("#bp-swap").click(); seen.push(await view());
    for (let i = 0; i < 3; i++) { await page.goBack(); seen.push(await view()); } await page.goForward(); seen.push(await view());
    ok(String(seen) === ["h Excelsior, if spread citywide 50 Excelsior", "h Excelsior, if spent here 50 Excelsior", "h Citywide 50 All of San Francisco", "w Citywide 50 All of San Francisco", "h Citywide 50 All of San Francisco"].join(), `Back takes one step each: ${seen.join(" | ")}`); }

  // and after line edits Back undoes one at a time, the last first, keeping the area and the other edits, then the area
  await page.goto(url("?m=22&adv=1")); await headline(page); await page.waitForSelector("#bp-b", { timeout: 30000 });
  { const view = async () => { const h = await headline(page); return [new URLSearchParams(h.q).get("e")?.split(",").map((x) => x.split(".").slice(0, 2).join("+")).join(" ") || "no edits", await page.locator("[data-area-label]").textContent()].join(", "); }, seen = [];
    const buses = async (line, n) => { await page.evaluate((l) => document.querySelector(`#ss-line-list .ss-opt[data-value="${l}"]`).click(), line); await headline(page); await page.evaluate((v) => { const e = document.getElementById("bp-b"); for (const x of [1, v]) { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); } e.dispatchEvent(new Event("change", { bubbles: true })); }, n); await headline(page); };
    await page.evaluate(() => document.querySelector('.ss-opt[data-value="Excelsior"]').click()); await headline(page); await buses("14", 5); await buses("49", 7); seen.push(await view());
    for (let i = 0; i < 3; i++) { await page.goBack(); seen.push(await view()); }
    ok(/14\+5/.test(seen[0]) && /49\+7/.test(seen[0]) && /14\+5/.test(seen[1]) && !/49\+/.test(seen[1]) && seen[2] === "no edits, Excelsior" && seen[3] === "no edits, All of San Francisco" && seen.slice(0, 3).every((x) => x.endsWith(", Excelsior")), `Back after two line edits: ${seen.join(" | ")}`); }
  // a line edit stays with the area it was made in, and Back brings it back; one made citywide can be looked at in an area. With an edit the other plan's
  // count stays in view, as words and without the edit
  { const go = async (v) => { await page.evaluate((x) => document.querySelector(`.ss-opt[data-value="${x}"]`).click(), v); return headline(page); }, E = (h) => /[?&]e=/.test(h.q);
    await page.goto(url(`?m=22&area=excelsior&adv=1&${E8}`)); const a = await headline(page), hint = await page.locator("#bp-hint").textContent(), seen = await page.locator("#bp-hint").isVisible(), b = await go("Bayview_Hunters_Point"), d = await go("district:5"); await page.goBack(); await headline(page); await page.goBack(); const c = await headline(page);
    ok(E(a) && /with your edits/.test(a.area) && !E(b) && b.area === "Bayview Hunters Point, if spent here" && !E(d) && E(c) && c.fast === a.fast, `an edit made in Excelsior stays there: ${[a, b, d, c].map((x) => x.area).join(" | ")}`);
    ok(seen && hint === onButton("Excelsior", "city", shown("hood", "excelsior", 22e6, "w", "city")) + ", without your edits" && !a.swap, `with an edit: "${hint}"`);
    await page.goto(url(`?m=22&adv=1&${E8}`)); await headline(page); const f = await go("Excelsior"); ok(E(f), `a citywide edit can be looked at in Excelsior: "${f.area}"`);
    // and from there in the next area, and after a reload, while one made in an area is gone citywide and in the area after that
    const g = await go("Bayview_Hunters_Point"); await page.reload(); const g2 = await headline(page), g3 = await go("all"), g4 = await go("Mission"); ok([g, g2, g3, g4].every(E) && g2.fast === g.fast, `and on into the next areas: ${[g, g2, g3, g4].map((x) => x.area + " " + x.q).join(" | ")}`);
    await page.goto(url(`?m=22&area=excelsior&adv=1&${E8}`)); await headline(page); const i = await go("all"), j = await go("Bayview_Hunters_Point"); await page.goBack(); await headline(page); await page.goBack(); const k = await headline(page); ok(!E(i) && !E(j) && E(k) && k.fast === a.fast, `an edit made in Excelsior doesn't reach another area by way of the city: ${[i, j, k].map((x) => x.area).join(" | ")}`);
    await page.goto(url(`?m=22&area=excelsior&adv=1&${E8}`)); await headline(page); await page.locator('[data-by="district"]').click(); const l = await headline(page); ok(!E(l), `nor by way of the districts: "${l.area}"`);
    // one of each: the city's goes on, the area's stays
    await page.goto(url(`?m=22&adv=1&e=8.30.1.0.l.0`)); await headline(page); await go("Excelsior"); await page.evaluate(() => document.querySelector('#ss-line-list .ss-opt[data-value="14"]').click()); await headline(page); await page.evaluate(() => { const e = document.getElementById("bp-b"); e.value = 7; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }); const both = await headline(page), one = await go("Mission"); ok(both.q.includes("14.7.") && both.q.includes("8.30.") && !one.q.includes("14.7.") && one.q.includes("8.30."), `one edit of each kind: ${both.q}, then ${one.q}`); }
  // what we haven't tested, and how far our tests ran, are on the (i) and nowhere beside the count
  for (const width of [1366, 390]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 });
    for (const [q, want, tag] of [["?m=35", BUDGET_ROUGH, true], [`?m=22&area=excelsior&adv=1&${E8}`, MIX_ROUGH, true], ["?m=22&area=bayview-hunters-point", roughText(shown("hood", "bayview-hunters-point", 22e6)), false]]) {
      await page.goto(url(q)); await headline(page); const s = await page.evaluate(() => { const h = document.querySelector(".bp-head").cloneNode(true), p = h.querySelector("wa-popover"), on = p.querySelector("li").textContent; p.remove(); return [on, h.textContent, !document.getElementById("bp-tag").hidden]; });
      ok(want && s[0].startsWith(want + " ") && !/haven't tested|Our tests counted/.test(s[1]) && s[2] === tag, `${width}px, ${q}: the (i) says "${want}" and the panel doesn't`); } }
  // on a phone the key keeps to one line, so the slider stays put at every budget; the (i) has its circle, clear of the word before it
  for (const width of [390, 360]) for (const q of ["?m=22", "?m=35&area=haight-ashbury&plan=city", "?m=35&trip=h"]) { await page.setViewportSize({ width, height: 844 }); await page.goto(url(q)); await headline(page);
    const s = await page.evaluate(() => { const e = document.getElementById("bp-m"), at = new Set(), on = (x) => !document.getElementById(x).hidden; let full = 0, bare = 0; for (let v = +e.min; v <= +e.max; v++) { e.value = v; e.dispatchEvent(new Event("input")); at.add(Math.round(e.getBoundingClientRect().top + scrollY)); if (on("bp-key-unsure") && on("bp-key-low")) full++; if (!on("bp-key-unsure") && !on("bp-key-low")) bare++; } return [[...at], full, bare]; });
    ok(s[0].length === 1 && (q !== "?m=22" || s[1] && s[2]), `${width}px, ${q}: the slider stays ${s[0]}px down at every budget, ${s[1]} of them with the longest key and ${s[2]} with the shortest`); }
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=22&area=bayview-hunters-point")); await headline(page);
  { const c = await page.evaluate(() => { const b = document.getElementById("bp-count-i"), e = b.firstElementChild, s = getComputedStyle(e), r = e.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(document.getElementById("bp-what-z")); return [Math.round(r.width), Math.round(r.height), s.borderTopWidth, s.borderTopColor, s.borderRadius, Math.round(r.left - g.getBoundingClientRect().right), b.offsetWidth, b.offsetHeight]; });
    ok(c[0] >= 18 && c[0] === c[1] && c[2] === "1px" && c[3] === "rgb(154, 163, 173)" && c[4] === "50%" && c[5] >= 2 && c[6] >= 44 && c[7] >= 44, `390px: the (i) has its circle (${c})`); }
  // the title is on one line, clear of the share button
  for (const width of [1366, 390, 360]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22")); await headline(page);
    const t = await page.evaluate(() => { const h = document.querySelector(".bp-title h1"), w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT), n = w.nextNode(), g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(), b = document.querySelector(".bp-title .share-btn").getBoundingClientRect(); return [n.textContent.trim(), g.getClientRects().length, Math.round(b.left - r.right), document.title]; });
    ok(t[0] === "Estimated Faster Muni Trips by Budget" && t[1] === 1 && t[2] >= 4 && t[3].startsWith("Estimated Faster Muni Trips by Budget"), `${width}px: the title is ${t}`); }
  for (const width of [1366, 390]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url(`?m=22&area=financial-district-south-beach&adv=1&${E8}`)); await headline(page);
    ok(await page.evaluate(() => { const a = document.getElementById("bp-hint").getBoundingClientRect(), b = document.querySelector(".bp-other").getBoundingClientRect(); return a.bottom <= b.bottom + 1 && a.top >= b.top - 1 && a.right <= b.right + 0.5; }), `${width}px: the longest name's comparison fits with an edit`); }
  // on a phone: an edit's effect is beside its slider, in the headline's own number and the headline is off the screen by then;
  // and a long list of lines opens to its full length and shortens again. None of this is on a laptop
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(url("?m=22&area=excelsior&adv=1")); await headline(page); await page.waitForSelector("#bp-b", { timeout: 30000 });
  { const move = async (v) => { await page.evaluate((x) => { const e = document.getElementById("bp-b"); e.scrollIntoView({ block: "center", behavior: "instant" }); e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v); const h = await headline(page); return page.evaluate((fast) => { const e = document.getElementById("bp-adv-n"), b = e.getBoundingClientRect(); return [e.textContent, b.height > 0 && b.top >= 0 && b.bottom <= innerHeight, document.getElementById("bp-fast").getBoundingClientRect().bottom < 0, fast]; }, h.fast); }, one = await move(1), two = await move(30);
    ok([one, two].every((x) => x[1] && x[2] && x[0].startsWith(x[3]) && x[0].endsWith("with a faster trip")) && one[0] !== two[0], `390px: the edit's effect by its slider: "${one[0]}", then "${two[0]}"`); }
  await page.goto(url("?m=300")); await headline(page);
  { const size = () => page.evaluate(() => { const u = document.getElementById("bp-buys"), b = document.getElementById("bp-more-l"); return [u.clientHeight, u.scrollHeight, b.textContent, b.offsetHeight]; }), a = await size(); await page.locator("#bp-more-l").click(); const b = await size(); await page.locator("#bp-more-l").click(); const c = await size(), n = await page.locator("#bp-buys button").count();
    ok(a[0] <= 222 && a[1] > 1000 && a[2] === `List all ${n} lines` && a[3] >= 44 && b[0] >= b[1] - 1 && b[2] === "Shorten the list" && String(c) === String(a), `390px: the list of ${n} lines opens from ${a[0]}px to ${b[0]}px and back`); }
  await page.goto(url("?m=22")); await headline(page); const short = await page.locator("#bp-more-l").isVisible(); await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(url("?m=300&adv=1")); await headline(page);
  ok(!short && !await page.locator("#bp-more-l").isVisible() && !await page.locator("#bp-adv-n").isVisible(), "a short list has no such button, and a laptop has neither");
  // the last budget's label ends within the slider, and it still picks its own budget
  for (const width of [1366, 390]) { await page.setViewportSize({ width, height: width > 400 ? 768 : 844 }); await page.goto(url("?m=22")); await headline(page);
    const e = await page.evaluate(() => { const b = [...document.querySelectorAll("#bp-ticks button")].at(-1), g = document.createRange(); g.selectNodeContents(b); const r = g.getBoundingClientRect(), s = document.getElementById("bp-m").getBoundingClientRect(); return [b.textContent, r.right, s.right, r.left + r.width / 2, r.top + r.height / 2]; }); await page.mouse.click(e[3], e[4]); await headline(page);
    ok(e[0] === "$1.48B" && e[1] <= e[2] + 0.5 && /^\$1\.48 billion/.test(await page.locator("#bp-mv").textContent()), `${width}px: "${e[0]}" ends ${Math.round(e[2] - e[1])}px inside the slider's edge and picks its budget`); }

  // the buses in Advanced go with a real drag, by mouse and by finger, all the way: redrawing the slider mid-drag once let go of it after one step
  for (const width of [1366, 390]) { const touch = width < 400, cx = await browser.newContext({ viewport: { width, height: touch ? 844 : 768 }, hasTouch: touch, isMobile: touch }), p = await cx.newPage(); await p.goto(url("?m=22&adv=1&line=14")); await headline(p); await p.waitForSelector("#bp-b", { timeout: 30000 });
    await p.evaluate(() => document.querySelector('#ss-line-list .ss-opt[data-value="14"]').click()); await headline(p); await p.locator("#bp-b").scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    const box = await p.locator("#bp-b").boundingBox(), max = +await p.locator("#bp-b").getAttribute("max"), from = +await p.locator("#bp-b").inputValue(), y = box.y + box.height / 2, x = (f) => box.x + 8 + f * (box.width - 16), a = x(from / max), b = x(0.6), at = [];
    await p.evaluate(() => { window.SAME = document.getElementById("bp-b"); });
    if (touch) { const c = await cx.newCDPSession(p); await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: a, y }] }); for (let i = 1; i <= 12; i++) { await c.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: a + (b - a) * i / 12, y }] }); await p.waitForTimeout(40); at.push(+await p.locator("#bp-b").inputValue()); } await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
    else { await p.mouse.move(a, y); await p.mouse.down(); for (let i = 1; i <= 12; i++) { await p.mouse.move(a + (b - a) * i / 12, y); await p.waitForTimeout(40); at.push(+await p.locator("#bp-b").inputValue()); } await p.mouse.up(); }
    const end = await p.evaluate(() => ({ b: +document.getElementById("bp-b").value, said: document.getElementById("bp-b-v").textContent, same: window.SAME === document.getElementById("bp-b"), undo: document.getElementById("bp-reseed").offsetWidth > 0, q: location.search }));
    const key = touch ? end.b + 1 : (await p.keyboard.press("ArrowRight"), +await p.locator("#bp-b").inputValue());
    ok(Math.abs(end.b - 0.6 * max) <= 1.5 && new Set(at).size >= 5 && end.same && end.undo && end.said === `+${end.b}` && end.q.includes(`e=14.${end.b}.`) && key === end.b + 1, `${width}px: dragging the 14's buses by ${touch ? "finger" : "mouse"} goes from ${from} to ${end.b} of ${max} (${at})`); await cx.close(); }

  // the second measure is plainly second: in its own section, smaller and grayer than the sentence over it
  await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(url("?m=22")); await headline(page);
  { const z = await page.evaluate(() => ["#bp-fast", "#bp-what", "#bp-chg b", "#bp-split summary"].map((e) => { const c = getComputedStyle(document.querySelector(e)); return [parseFloat(c.fontSize), c.color]; }));
    ok(z[2][0] < z[1][0] && z[3][0] < z[1][0] && z[0][0] > 1.6 * z[2][0] && z[2][1] !== z[1][1] && z[3][1] !== z[1][1], `the headline leads and the second measure follows (${JSON.stringify(z)})`); }
  // nothing bought, so nothing about how much service grows
  await page.goto(url("?m=0")); await headline(page); ok(!await page.locator("#bp-upto").isVisible(), "$0 says nothing about today's service tripling");

  // editing by hand citywide: pick the 8 in the list, slide its buses to twice today's
  await page.goto(url("?adv=1"));
  await page.waitForSelector("#bp-b", { timeout: 30000 });
  await page.evaluate(() => document.querySelector('#ss-line-list .ss-opt[data-value="8"]').click());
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
