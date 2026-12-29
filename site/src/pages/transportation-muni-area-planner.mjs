// Muni Planner by Budget: choose how much a year to spend on Muni, and see how many San Franciscans' commutes get a
// safe, convenient way other than driving, by neighborhood or supervisor district. The money buys buses one at a
// time on the lines where each frees the most commuters per dollar; Advanced edits any line, citywide, in a district or
// in a neighborhood (Bryan, 2026-12-06: "Line-level editing should work citywide and at neighborhood or district
// level"). The edits are one set by line name that carries across views and lives in the address; each view's figure
// is the budget's plus what the edits change for its own residents (src/muni-area-model.mjs editDelta()).
//
// Bryan, 2026-12-05: "turn transit planning from a corridor based activity to a community one ... an area based
// scenario planner that tries to increase the number of people with a convenient trip vs driving using Muni changes."
// And 2026-12-06, on the per-line version: "Line-level tweaks are okay, but too hard to use. Prefer instead to show a
// map by region that shows fraction of people with a safe alternative by Muni, biking, or walking. And then the top
// level simple control is simply to choose how much money to spend. Underneath, this applies money to the most cost
// effective methods and lines, in chunks that are granular enough to make sense (like you can add one bus at a time to
// increase frequency, if you're adding busses). If the user goes into advanced mode, then let them edit per line".
// Same day: the result as people out of the total ("should show people with more convenient trip out of total
// people"), the breakdown on the same measure as a bar, every figure naming its area, and areas "by neighborhood or
// district".
//
// The plan is scripts/muni-budget-build.mjs's (site/data/muni-area-planner/budget.json); the arithmetic is
// src/muni-area-model.mjs's, sent to the browser by its source. Each neighborhood's trip data is its own .js file,
// loaded by script tag only when Advanced needs it (the picked neighborhood, or one an edited line serves), since a
// board frame can't fetch; its address comes from a <link> so the board's SITE_BASE_PATH copy finds it. Method and caveats are on the
// About page. With an area picked, the money follows that area's own plan, which ranks lines by its residents' trips
// alone (Bryan, 2026-12-06: "If I'm focusing on a district or neighborhood, I want the most effective changes focused
// on that neighborhood"). The Commute / High school switch is the planner's trip choice from its first version, which
// the budget rewrite dropped (Bryan, same day: "where did the commute vs. high school selector go?"). Built to
// docs/product/tool-ux-guidelines.md: opens on the map with one control, controls left, map in
// the middle, figures right at 1366; on a phone the figures, the slider and the map stack in that order.

import fs from "node:fs";
import nodePath from "node:path";
import { page, EARLY_PREVIEW } from "../layout.mjs";
import { MAP_HEAD, inlineJson } from "../maplibre.mjs";
import { areaControl, AREA_CSS, AREA_JS } from "../area-select.mjs";
import { INFO_ICON_CSS, WA_HEAD, infoIcon } from "../info-icon.mjs";
import { DATA } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";
import * as model from "../muni-area-model.mjs";
import { plannerCrowd } from "../muni-crowded-commutes.mjs";

export const path = "/transportation/muni/area-planner";
export const file = "transportation/muni/area-planner/index.html";
export const sitemap = false;
export const listing = { draft: true, title: "Muni Planner by Budget", line: "How many more commuters get a safe, convenient trip without a car for each dollar spent on Muni.", order: 4 };

const DIR = nodePath.join(DATA, "muni-area-planner");
const INDEX = JSON.parse(fs.readFileSync(nodePath.join(DIR, "index.json"), "utf8"));
export const BUDGET = JSON.parse(fs.readFileSync(nodePath.join(DIR, "budget.json"), "utf8"));
const AREAS = INDEX.areas;
export const dataUpdated = INDEX.updated.transit_read;
const readArea = (slug) => fs.readFileSync(nodePath.join(DIR, `${slug}.json`), "utf8").trim();

// the slider's top: the money at which the next bus frees no one, at the end of the longest plan, on the step
const PLANS = Object.values(BUDGET.trips).flatMap((T) => [T.plans.city, ...Object.values(T.plans.hood), ...Object.values(T.plans.district)]);
export const MAX = Math.ceil(Math.max(...PLANS.map((P) => P.reduce((a, b) => a + b[2], 0))) / BUDGET.step) * BUDGET.step;

// the map key's steps, the same for both trip types since both count by the same rule
const STEPS = [0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75];
// the trip types (the planner's from its first version: commutes, and SFUSD high school trips), each with its people's
// word
export const TRIPS = {
  w: { label: "Commute", what: "commuters who work in San Francisco have a safe alternative", breaks: STEPS },
  h: { label: "High school", what: "high school students have a safe alternative", breaks: STEPS },
};

// ColorBrewer YlGnBu, 8 classes: one sequential ramp, so lightness carries the order under every colour-vision type
export const RAMP = ["#a3a56a", "#798444", "#587947", "#017161", "#035e67", "#004c68", "#023a70", "#002474"];
export const BREAKS = TRIPS.w.breaks;   // the share free to choose at each step up
// an area with fewer resident commuters than this (Golden Gate Park, Lincoln Park) is grey: its share is a handful of
// people, and in the ramp's darkest shade it read as the best-served place in the city (UX review, 2026-12-06)
export const FEW = 200;

/** A ring's area-weighted centre, for its label. */
function centre(rings) {
  let best = null;
  for (const r of rings) {
    let a = 0, x = 0, y = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
      a += f; x += (r[j][0] + r[i][0]) * f; y += (r[j][1] + r[i][1]) * f;
    }
    if (a && (!best || Math.abs(a) > best.a)) best = { a: Math.abs(a), c: [+(x / (3 * a)).toFixed(5), +(y / (3 * a)).toFixed(5)] };
  }
  return best ? best.c : rings[0][0];
}

/** A ring thinned by Douglas-Peucker to within tol degrees (about 10 m at 0.0001), its ends kept. */
function thin(ring, tol = 0.0001) {
  if (ring.length < 4) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = ring[i], [bx, by] = ring[j], L = Math.hypot(bx - ax, by - ay);
    let far = -1, at = -1;
    for (let m = i + 1; m < j; m++) {
      const off = L ? Math.abs((bx - ax) * (ay - ring[m][1]) - (ax - ring[m][0]) * (by - ay)) / L : Math.hypot(ring[m][0] - ax, ring[m][1] - ay);
      if (off > far) { far = off; at = m; }
    }
    if (far > tol) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  const out = ring.filter((_, k) => keep[k]);
  return out.length >= 4 ? out : ring;
}

/** Each neighborhood's and district's outline and label point, in the budget plan's order. */
export function outlines() {
  const hood = BUDGET.hoods.map((h) => {
    const D = JSON.parse(readArea(h.slug));
    const rings = D.outline.map((r) => thin(r));
    return { rings, at: centre(rings) };
  });
  const SD = JSON.parse(fs.readFileSync(nodePath.join(DATA, "supervisor-districts.json"), "utf8")).districts;
  const district = BUDGET.districts.map((d) => {
    const f = SD.find((x) => String(x.district) === d.id);
    const rings = f.coords.map((poly) => thin(poly[0]));
    return { rings, at: centre(rings) };
  });
  return { hood, district };
}

// the line facts Advanced needs: buses at the busiest hour and a bus's yearly cost (Upgrade a Bus Line's), every line
export function linePrices() {
  const opt = nodePath.join(DATA, "muni-optimizer", `${BUDGET.priceMonth}.json`);
  const O = JSON.parse(fs.readFileSync(opt, "utf8")).lines, out = {};
  for (const [name, L] of Object.entries(O)) {
    const more = (L.fixes || []).find((f) => f.id === "more");
    if (L.peak && L.peak.buses > 0) out[name] = { peak: L.peak.buses, cost: more && more.unitRun > 0 ? more.unitRun : null };
  }
  return out;
}

// Every line any neighborhood's trips use, for editing a line citywide or in a district: its name, kind and riders
// (carTrips()), and the neighborhoods whose residents it serves, with its stops in each. And each neighborhood's homes'
// districts, so a district's figure knows which neighborhoods' trips to count.
function lineFacts() {
  const lines = {}, hoodDists = {};
  for (const a of AREAS) {
    const D = JSON.parse(readArea(a.slug));
    hoodDists[a.slug] = [...new Set(D.odist)].sort((x, y) => +x - +y);
    for (const l of D.lines) {
      const L = lines[l.name] ||= { name: l.name, long: l.long || "", kind: l.kind || "", weekday: l.weekday ?? null, stops: l.stops || 0, carWeight: l.carWeight ?? 1, in: {} };
      L.in[a.slug] = l.stopsIn || 0;
    }
  }
  const order = { metro: 0, bus: 1 };
  const sorted = Object.values(lines).sort((a, b) => (order[a.kind] ?? 2) - (order[b.kind] ?? 2) || a.name.localeCompare(b.name, "en", { numeric: true }));
  return { lines: sorted, hoodDists };
}
const FACTS = lineFacts();
export const HOOD_DISTS = FACTS.hoodDists;
export const LINE_HOODS = Object.fromEntries(FACTS.lines.map((l) => [l.name, Object.keys(l.in).sort()]));
const ELASTICITY = JSON.parse(readArea(AREAS[0].slug)).elasticity;

const MODEL_JS = [model.leverMaps, model.delta, model.pCurve, model.freeShare, model.anchor, model.pairShare, model.lineParts,
  model.together, model.ownCaution, model.ownRange, model.rangeText, model.pairMinutes, model.scenario, model.tallyFree, model.carTrips, model.busK, model.allocate, model.costRange, model.headline, model.groups, model.areaLabels,
  model.planFor, model.editScenario, model.tallySplit, model.editDelta, model.editHoods, model.viewHoods, model.budgetRows,
  model.addEdits, model.viewRow]
  .map((f) => f.toString().replace(/^export /, "")).join("\n");

/** What a gain is, on the (i) beside it and first in the about page: many small shifts, from the citywide plan routed whole. */
const ROUTED = JSON.parse(fs.readFileSync(nodePath.join(DIR, "routed-plans.json"), "utf8")), SPED = ROUTED.w[0];
export const GAIN_NOTE = `The gain adds up many small shifts. At $${SPED.budget / 1e6} million citywide, +${Math.round(SPED.page)} comes from about ${(Math.round(SPED.sped[0] / 100) * 100).toLocaleString("en-US")} commuters, who save about ${SPED.sped[1].toFixed(1)} minutes each on average.`;

// ---- page --------------------------------------------------------------------------------------------------------

const CSS = `${WA_HEAD}<style>
${AREA_CSS}${INFO_ICON_CSS}.bp { display: grid; grid-template-columns: 270px minmax(0, 1fr) 300px; gap: 18px; align-items: start;
  width: min(1320px, 100vw - 32px); margin-left: calc(50% - min(660px, 50vw - 16px)); }
.bp-l { display: block; font-size: 0.78rem; font-weight: 600; color: var(--muted); margin: 12px 0 4px; text-transform: uppercase; letter-spacing: 0.03em; }
.bp-l:first-child { margin-top: 0; }
.bp-trip { margin-bottom: 4px; }
.bp-money { font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.bp-money small { font-size: 0.9rem; font-weight: 400; color: var(--muted); }
.bp input[type=range] { width: 100%; accent-color: var(--seq-3); margin: 6px 0 2px; }
.bp-buys { list-style: none; margin: 4px 0 0; padding: 0; font-size: 0.92rem; font-variant-numeric: tabular-nums; }
.bp-buys li { padding: 2px 0; }
.bp-buys .more { color: var(--muted); }
.bp-spent { color: var(--muted); font-size: 0.85rem; margin-top: 4px; }
.bp-mapwrap { position: relative; }
.bp-map { height: clamp(440px, calc(100vh - 250px), 640px); }
/* The title sits on the map, Share beside it (maplibre.mjs MAP_CSS .map-title, the site's standard for a map tool),
   the Neighborhood and District switch under it. */
.bp-areas { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.bp-areas .ss-area-field { pointer-events: auto; width: 190px; }
.bp-areas .ss-lab { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.bp-areas .ss-field-open { box-shadow: 0 1px 4px rgba(0,0,0,0.12); }
.bp-switch { pointer-events: auto; width: max-content; display: flex; background: #fff; border: 1px solid #c9ced6; border-radius: 16px; overflow: hidden; box-shadow: 0 1px 4px rgba(0,0,0,0.12); }
.bp-switch button { font: inherit; font-size: 0.85rem; border: 0; background: #fff; padding: 5px 12px; cursor: pointer; color: var(--ink); }
.bp-switch button[aria-pressed="true"] { background: var(--btn, #2f7d76); color: #fff; }
.bp-key { display: flex; align-items: center; gap: 0; font-size: 0.78rem; color: var(--muted); margin-top: 6px; flex-wrap: wrap; }
.bp-key i { display: inline-block; width: 26px; height: 10px; }
.bp-key span { margin: 0 6px; }
.bp-area { font-size: 1rem; font-weight: 700; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bp-area button { font: inherit; font-size: 0.82rem; font-weight: 400; margin-left: 8px; background: none; border: 0; padding: 0; text-decoration: underline; cursor: pointer; color: var(--muted); }
.bp-main { font-size: 2.3rem; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; margin-top: 2px; }
.bp-main small { font-size: 1.15rem; font-weight: 600; color: var(--muted); }
.bp-crowd { margin: 10px 0 12px; font-size: 0.9rem; line-height: 1.3; color: var(--ink); }
.bp-crowd:empty { display: none; }
.bp-crowd b { font-size: 1.35rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.bp-crowd small { font-size: 0.9rem; font-weight: 600; color: var(--muted); margin: 0 6px 0 5px; }
.bp-crowd span { display: block; color: var(--muted); }
.bp-what { font-size: 0.9rem; color: var(--ink); margin-top: 2px; }
.bp-chg { font-size: 1rem; font-weight: 600; color: var(--seq-3); font-variant-numeric: tabular-nums; margin-top: 4px; }
.bp-gain { display: flex; align-items: baseline; }
.bp-one { font-size: 0.85rem; line-height: 1.35; min-height: 2.7em; color: var(--muted); margin: 0; }
.bp-one a { color: inherit; }
.bp-one[hidden] { display: none; }
.bp-one.off, .ii.off { visibility: hidden; }
.bp-chg small { display: block; font-weight: 400; font-size: 0.85rem; color: var(--muted); }
.bp-bar { margin: 8px 0 10px; }
.bp-bar .t { display: flex; justify-content: space-between; font-size: 0.88rem; }
.bp-bar .t b { font-variant-numeric: tabular-nums; }
.bp-bar .t small { color: var(--muted); font-weight: 400; margin-left: 4px; }
.bp-bar .tr { height: 12px; background: var(--seq-3-soft); border-radius: 2px; margin-top: 3px; }
.bp-bar .fl { height: 100%; background: var(--seq-3); border-radius: 2px; }
.bp-adv { margin-top: 14px; border-top: 1px solid var(--rule); padding-top: 8px; }
.bp-adv summary { cursor: pointer; font-size: 0.9rem; font-weight: 600; }
.bp-note { font-size: 0.85rem; color: var(--muted); margin: 6px 0; }
.bp-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.bp-chip { font: inherit; font-size: 0.85rem; border: 1px solid #c9ced6; background: #fff; border-radius: 14px; padding: 3px 9px; cursor: pointer; min-width: 34px; }
.bp-chip[aria-pressed="true"] { background: var(--ink); color: #fff; border-color: var(--ink); }
.bp-chip.on:not([aria-pressed="true"]) { border-color: var(--seq-3); box-shadow: inset 0 0 0 1px var(--seq-3); }
.bp-sel { font: inherit; font-size: 0.9rem; width: 100%; padding: 4px 6px; border: 1px solid #c9ced6; border-radius: 6px; background: #fff; }
.bp-row { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 6px; margin: 6px 0 0; font-size: 0.9rem; }
.bp-val { font-variant-numeric: tabular-nums; text-align: right; font-weight: 600; }
.bp-more { margin-top: 6px; } .bp-more summary { cursor: pointer; font-size: 0.85rem; color: var(--muted); }
.bp-reset { font: inherit; font-size: 0.85rem; background: none; border: 0; text-decoration: underline; cursor: pointer; padding: 0; color: var(--ink); margin-top: 8px; }
.bp-ct { font-size: 0.88rem; margin-top: 8px; }
@media (max-width: 900px) {
  .bp { grid-template-columns: 1fr; width: auto; margin-left: 0; gap: 8px; }
  .bp-ctl, .bp-res { display: contents; }
  .bp-head { order: 0; } .bp-trip { order: 1; } .bp-slide { order: 1; } .bp-mapwrap { order: 2; } .bp-split { order: 3; } .bp-list { order: 4; } .bp-adv { order: 5; }
  .bp-slide .bp-l { margin-top: 4px; }
  .bp-what { font-size: 0.85rem; }
  .bp-map { height: 50vh; }
  .bp-main { font-size: 2rem; }
  .bp-switch button { padding: 8px 11px; }
  /* the switch and the area's name share a row, so the map keeps its height; All of San Francisco in the list clears it */
  .bp-areas { flex-wrap: nowrap; } .bp-areas .ss-area-field { flex: 1 1 0; min-width: 0; width: auto; max-width: 220px; }
  .bp-areas [data-clear-area] { display: none; }
  /* the map comes first, with the page's title on it */
  .bp-mapwrap { order: -1; }
  .bp-title { right: 8px; }
  /* the map's buttons go to its bottom right, clear of the title */
  .bp-mapwrap .maplibregl-ctrl-top-right { top: auto; bottom: 22px; }
  .bp-chip, .bp-reset, .bp-area button, .bp-sel { min-height: 36px; }
}
</style>`;

export function render() {
  const O = outlines();
  const body = `${CSS}${MAP_HEAD}
<div class="bp">
  <div class="bp-ctl">
    <div class="bp-trip">
      <span class="bp-l">Trips</span>
      <div class="bp-chips" role="group" aria-label="Trips">${Object.entries(TRIPS).map(([t, T]) => `<button type="button" class="bp-chip" data-trip="${t}" aria-pressed="${t === "w"}">${T.label}</button>`).join("")}</div>
    </div>
    <div class="bp-slide">
      <label class="bp-l" for="bp-m">Spend on Muni</label>
      <div class="bp-money" id="bp-mv"></div>
      <input type="range" id="bp-m" min="0" max="${MAX / 1e6}" step="${BUDGET.step / 1e6}" value="0" aria-describedby="bp-spent">
    </div>
    <div class="bp-list">
      <span class="bp-l" id="bp-buys-l">What it buys, citywide</span>
      <ul class="bp-buys" id="bp-buys"></ul>
      <div class="bp-spent" id="bp-spent"></div>
    </div>
    <link rel="ap-data" href="${path}/">
    <details class="bp-adv" id="bp-adv"><summary>Advanced: edit each line</summary>
      <div id="bp-adv-body"></div>
    </details>
  </div>
  <div class="bp-mapwrap">
    <div class="map-title bp-title" data-site-share>
    <h1 class="title">Estimated Muni Planner by Budget ${EARLY_PREVIEW}</h1>
    <div class="bp-areas">
    <div class="bp-switch" role="group" aria-label="Areas">
      <button type="button" data-by="hood" aria-pressed="true">Neighborhood</button>
      <button type="button" data-by="district" aria-pressed="false">District</button>
    </div>
    ${areaControl()}
    </div>
    </div>
    <div class="glmap bp-map" id="bp-map" role="img" aria-label="Map of San Francisco's areas, shaded by the share of commuters with a safe, convenient trip without a car"></div>
    <div class="bp-key" aria-hidden="true"><span id="bp-key-lo">Under 45%</span>${RAMP.map((c) => `<i style="background:${c}"></i>`).join("")}<span id="bp-key-hi">75%+</span></div>
  </div>
  <div class="bp-res" aria-live="polite">
    <div class="bp-head">
      <div class="bp-area" id="bp-area"></div>
      <div class="bp-main" id="bp-main"></div>
      <div class="bp-what" id="bp-what">${TRIPS.w.what}</div>
      <div class="bp-gain"><div class="bp-chg" id="bp-chg"></div>${infoIcon("bp-gain-i", "the gain", [GAIN_NOTE])}</div>
      <p class="bp-one" id="bp-one" hidden>Rough estimate. <a href="${path}/about#routed-whole"></a></p>
      <div class="bp-crowd" id="bp-crowd"></div>
    </div>
    <div class="bp-split">
      <span class="bp-l" id="bp-bars-l"></span>
      <div id="bp-bars"></div>
    </div>
  </div>
</div>
<script>
${AREA_JS}
${MODEL_JS}
(function () {
  // the neighborhoods' trip files: a <link> href, not a URL in the script, so a SITE_BASE_PATH build (the board's copy)
  // prefixes it like every other href. With the bare path the board's frame asked its own host's root for
  // /transportation/muni/area-planner/<slug>.js, got a 404, and Advanced said "Loading …" for good.
  var BASE = document.querySelector("link[rel=ap-data]").getAttribute("href").replace(/\\/$/, "");
  var B = ${inlineJson(BUDGET)}, OUT = ${inlineJson(O)}, PRICE = ${inlineJson(linePrices())};
  var LINES = ${inlineJson(FACTS.lines)}, LH = ${inlineJson(LINE_HOODS)}, HD = ${inlineJson(HOOD_DISTS)}, ELAST = ${inlineJson(ELASTICITY)};
  var RAMP = ${inlineJson(RAMP)}, TRIPS = ${inlineJson(TRIPS)}, STEP = B.step / 1e6, FEW = ${FEW}, CROWD = ${inlineJson(plannerCrowd())}, OWN_CHECK = ${inlineJson(model.ownCheck(ROUTED).map((r, i) => ({ budget: r.budget, half: r.half, of: r.of, areas: ROUTED.own[i].areas })))}, STUDENTS_CHECKED = ${model.studentsChecked(ROUTED)};
  var HOOD_SLUGS = B.hoods.map(function (h) { return h.slug; }), DIST_IDS = B.districts.map(function (d) { return d.id; });
  window.AP_DATA = window.AP_DATA || {};
  // edits: the reader's line edits, one set by line name that carries across views (each line's whole setting; a line
  // with none keeps what the budget buys it)
  var st = { m: 0, trip: "w", by: "hood", area: null, adv: false, edits: {}, line: null };
  var Ms = {}, loading = {}, failed = {}, dcache = {}, map = null, cur = null;
  var fmt = function (x) { return Math.round(x).toLocaleString("en-US"); };
  var pct = function (a, b) { return b ? Math.round(100 * a / b) + "%" : "0%"; };
  function money(m) { return m >= 1000 ? "$" + (m / 1000).toFixed(m % 1000 ? 2 : 0).replace(/0$/, "") + " billion" : "$" + m + " million"; }
  function areaName(by, id) {
    if (id == null) return "Citywide";
    if (by === "district") return "District " + id;
    var h = B.hoods[HOOD_SLUGS.indexOf(id)]; return h ? h.name : "Citywide";
  }
  function list(by) { return by === "district" ? B.districts : B.hoods; }
  function today(by) { return B.trips[st.trip].today[by === "district" ? "district" : "hood"]; }
  // the plan the money follows: the picked area's own residents' when one is picked, else citywide
  function plan() { return planFor(B, st.trip, st.by, st.area); }
  function idOf(by, i) { return by === "district" ? B.districts[i].id : B.hoods[i].slug; }
  function indexOf(by, id) { var L = list(by); for (var i = 0; i < L.length; i++) if (idOf(by, i) === id) return i; return -1; }
  function hoodView() { return st.by === "hood" && st.area != null; }
  function hasEdits() { return st.adv && Object.keys(st.edits).length > 0; }

  // ---- the neighborhoods' trips, loaded by script tag (a board frame can't fetch) --------------------------------
  function load(slug) {
    if (window.AP_DATA[slug] || loading[slug] || failed[slug]) return;
    loading[slug] = true;
    var s = document.createElement("script"); s.src = BASE + "/" + slug + ".js";
    s.onload = function () { loading[slug] = false; if (!window.AP_DATA[slug]) failed[slug] = true; update(); };
    s.onerror = function () { loading[slug] = false; failed[slug] = true; s.remove(); update(); };
    document.head.appendChild(s);
  }
  function data(slug) { var D = window.AP_DATA[slug]; if (D && !Ms[slug]) Ms[slug] = leverMaps(D); return D; }
  // the neighborhoods whose trips the page needs: every one an edit can change, and the picked one in Advanced
  function needed() {
    var s = st.adv ? editHoods(st.edits, LH) : [];
    if (st.adv && hoodView() && s.indexOf(st.area) < 0) s.push(st.area);
    return s;
  }
  // of them, the ones the headline waits for: those of the view's own residents
  function waiting() {
    var mine = viewHoods(st.by, st.area, HD);
    return needed().filter(function (h) { return mine.indexOf(h) >= 0 && !window.AP_DATA[h]; });
  }
  function retry() { Object.keys(failed).forEach(function (h) { delete failed[h]; }); update(); }

  // ---- the figures for every area: the budget's, plus what the line edits change ---------------------------------
  function figures() {
    var P = plan(), a = allocate(P, st.m * 1e6), F = budgetRows(B.trips[st.trip].today, P, a.n);
    F.alloc = a;
    if (hasEdits()) {
      var key = st.trip + "|" + JSON.stringify(a.buses) + "|" + JSON.stringify(st.edits), deltas = {};
      editHoods(st.edits, LH).forEach(function (h) {
        var D = data(h); if (!D) return;
        var c = dcache[h]; if (!c || c.key !== key) c = dcache[h] = { key: key, d: editDelta(D, Ms[h], st.edits, a.buses, PRICE, h, st.trip) };
        deltas[h] = c.d;
      });
      addEdits(F, deltas, HOOD_SLUGS, DIST_IDS);
    }
    return F;
  }

  function update() {
    needed().forEach(load);
    var F = cur = figures(), i = st.area == null ? -1 : indexOf(st.by, st.area);
    if (st.area != null && i < 0) { st.area = null; i = -1; }
    var now = viewRow(F, st.by, i);
    var base = i < 0 ? viewRow({ hood: today("hood") }, "hood", -1) : today(st.by)[i];
    var LB = areaLabels(i < 0 ? null : areaName(st.by, st.area), hasEdits());
    document.getElementById("bp-area").textContent = LB.area;
    named.show(areaValue()); clearArea.hidden = i < 0;
    var H = headline(now[0], now[2], base[0]);
    var parts = H.main.split(" of ");
    document.getElementById("bp-main").innerHTML = parts[0] + " <small>of " + parts[1] + "</small>";
    // one neighborhood's own commuter plan: a range where a single number would say too much (ownRange())
    var ownPlan = i >= 0 && st.by === "hood" && st.trip === "w" && !hasEdits(), span = ownPlan ? ownRange(OWN_CHECK, st.area, st.m * 1e6, now[0] - base[0]) : null;
    var wait = waiting(), bad = wait.filter(function (h) { return failed[h]; });
    var chg = document.getElementById("bp-chg");
    chg.textContent = bad.length ? "Couldn't load the trips for " + bad.length + " neighborhood" + (bad.length > 1 ? "s" : "") + ". " : wait.length ? "Counting your line edits…" : span ? rangeText(span) : H.change;
    // R5 keeps every other line's times, so a faster line can miss a transfer: a real timetable would be redrawn
    var quick = hasEdits() && Object.keys(st.edits).some(function (x) { return st.edits[x].p > 0; });
    if (quick && H.change.charAt(0) === "−" && !wait.length) chg.innerHTML = chg.textContent + "<small>Other lines keep today's times here, so some transfers get worse.</small>";
    if (bad.length) { var tb = document.createElement("button"); tb.type = "button"; tb.className = "bp-reset"; tb.textContent = "Try again"; tb.addEventListener("click", retry); chg.appendChild(tb); }
    var none = !!wait.length || !(st.m > 0 || hasEdits()), one = document.getElementById("bp-one");
    var students = st.trip === "h" && !STUDENTS_CHECKED;
    one.hidden = i < 0 && !students; one.classList.toggle("off", none);
    // what we've checked: commuter plans made for one neighborhood, up to $22 million (routed-plans.json own)
    one.querySelector("a").textContent = students ? "We haven't checked student figures." : span ? "The range is from 8 fuller checks." : ownPlan && ownCaution(OWN_CHECK, st.m * 1e6) || "We haven't checked plans like this one.";
    document.getElementById("bp-gain-i").classList.toggle("off", none);
    chg.dataset.pending = wait.length ? "1" : "0";
    document.getElementById("bp-what").textContent = TRIPS[st.trip].what;
    // today's transit commuters whose rush-hour commute rides a bus at standing room or fuller (the Muni dashboard's
    // "Who has crowded commutes" map, src/muni-crowded-commutes.mjs), count first, the share smaller; commutes only
    var cr = st.trip !== "w" ? null : i < 0 ? CROWD.city : CROWD[st.by === "district" ? "district" : "hood"][st.by === "district" ? st.area : areaName("hood", st.area)];
    document.getElementById("bp-crowd").innerHTML = cr && cr[0] ? '<div class="bp-l">Standing room today</div><b>' + fmt(cr[1]) + "</b><small>" + pct(cr[1], cr[0]) + "</small><span>of " + fmt(cr[0]) +
      " transit commuters ride a bus at standing room or fuller in the evening rush, " + CROWD.hours + "</span>" : "";
    var br = TRIPS[st.trip].breaks;
    document.getElementById("bp-key-lo").textContent = "Under " + Math.round(100 * br[0]) + "%";
    document.getElementById("bp-key-hi").textContent = Math.round(100 * br[br.length - 1]) + "%+";
    document.getElementById("bp-bars-l").textContent = LB.bars;
    document.getElementById("bp-buys-l").textContent = LB.buys;
    document.getElementById("bp-bars").innerHTML = groups(now).map(function (g) {
      var y = g.yes, n = g.all;
      return '<div class="bp-bar" data-group="' + g.name + '"><div class="t"><span>' + g.name + '</span><span><b>' + fmt(y) + "</b> of " + fmt(n) +
        "<small>" + pct(y, n) + '</small></span></div><div class="tr"><div class="fl" style="width:' + (n ? 100 * y / n : 0).toFixed(1) + '%"></div></div></div>';
    }).join("");
    // the money and what it buys
    document.getElementById("bp-mv").innerHTML = money(st.m) + " <small>a year</small>";
    var a = F.alloc, names = Object.keys(a.buses).sort(function (x, y) { return a.buses[y] - a.buses[x] || x.localeCompare(y, "en", { numeric: true }); });
    var n = 0; names.forEach(function (x) { n += a.buses[x]; });
    var li = names.slice(0, 6).map(function (x) { return "<li>+" + a.buses[x] + " bus" + (a.buses[x] > 1 ? "es" : "") + " on the " + x + "</li>"; });
    if (names.length > 6) li.push('<li class="more">and ' + (names.length - 6) + " more line" + (names.length > 7 ? "s" : "") + "</li>");
    document.getElementById("bp-buys").innerHTML = names.length ? li.join("") : '<li class="more">Nothing yet. Move the slider.</li>';
    document.getElementById("bp-spent").textContent = n ? fmt(n) + " bus" + (n > 1 ? "es" : "") + ", " + costRange(a.spent, n, B.vehicle.yearly, B.vehicle.spare) + " a year" + (n > B.vehicle.spare ? ". Muni ran " + B.vehicle.spare + " more buses in 2019, so even the low cost includes buying the rest." : "") : "";
    paint();
    if (st.adv) drawAdv();
    saveUrl();
  }

  // ---- the map -------------------------------------------------------------------------------------------------
  function colour(s) { var BR = TRIPS[st.trip].breaks, k = 0; while (k < BR.length && s >= BR[k] - 1e-9) k++; return RAMP[k]; }
  function features() {
    var rows = cur[st.by], O = OUT[st.by];
    return sfMap.collection(rows.map(function (r, i) {
      var s = r[2] ? r[0] / r[2] : 0, id = idOf(st.by, i), c = r[2] < few() ? "#d6dde4" : colour(s);
      return { type: "Feature", properties: { id: id, fill: c, sel: id === st.area ? 1 : 0 },
        geometry: { type: "MultiPolygon", coordinates: O[i].rings.map(function (r) { return [r]; }) } };
    }));
  }
  function labels() {
    var rows = cur[st.by], O = OUT[st.by];
    return sfMap.collection(rows.map(function (r, i) {
      var s = r[2] ? r[0] / r[2] : 0, c = colour(s), thin = r[2] < few();
      return { type: "Feature", properties: { label: thin ? "Few homes" : Math.round(100 * s) + "%", ink: !thin && RAMP.indexOf(c) >= 5 ? "#fff" : "#15181c" }, geometry: { type: "Point", coordinates: O[i].at } };
    }));
  }
  // an area with too few people for its share to mean much is grey: 200 commuters, or 20 high school students
  function few() { return st.trip === "h" ? FEW / 10 : FEW; }
  function paint() {
    if (!map || !map.getSource("areas")) return;
    map.getSource("areas").setData(features());
    map.getSource("labels").setData(labels());
  }
  function pick(id) { st.area = id; update(); }
  // by name: "all", "district:9" or a neighborhood's name with spaces as "_" (area-select.mjs)
  function areaValue() { return st.area == null ? "all" : st.by === "district" ? "district:" + st.area : areaName("hood", st.area).replace(/ /g, "_"); }
  function pickNamed(v) {
    var d = /^district:(.+)$/.exec(v);
    if (d) setBy("district"); else if (v !== "all") setBy("hood");
    pick(v === "all" ? null : d ? d[1] : B.hoods.filter(function (h) { return h.name.replace(/ /g, "_") === v; })[0].slug);
  }
  function setBy(by) {
    st.by = by; st.area = null;
    document.querySelectorAll("[data-by]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.by === by)); });
  }
  var named = areaPicker(pickNamed), clearArea = document.querySelector("[data-clear-area]");
  clearArea.addEventListener("click", function () { pick(null); });

  // ---- Advanced: edit any line, in whichever view is open ------------------------------------------------------
  // the lines a view offers: a neighborhood's own (its trips' file), a district's neighborhoods', or every line
  function viewLines() {
    if (hoodView()) { var D = data(st.area); return D ? D.lines.map(function (l) { return lineOf(l.name) || l; }) : null; }
    var hs = viewHoods(st.by, st.area, HD);
    return LINES.filter(function (l) { return hs.some(function (h) { return h in l.in; }); });
  }
  function lineOf(name) { for (var i = 0; i < LINES.length; i++) if (LINES[i].name === name) return LINES[i]; return null; }
  function budgetBuses() { return allocate(plan(), st.m * 1e6).buses; }
  // a line's setting: the reader's edit, else what the budget buys it
  function lineSet(name) {
    return st.edits[name] || { b: budgetBuses()[name] || 0, k: 1, p: 0, scope: hoodView() ? "area" : "line", stops: false };
  }
  function kOf(name, s) { var P = PRICE[name]; return P ? busK(s.b || 0, P.peak) : s.k; }
  function stopsHere(name) { var D = hoodView() && data(st.area), l = D && D.lines.find(function (x) { return x.name === name; }); return l ? l.stopsDropped : 0; }
  function drawAdv() {
    var box = document.getElementById("bp-adv-body"), L0 = viewLines();
    if (!L0) {
      box.innerHTML = '<p class="bp-note">' + (failed[st.area] ? "Couldn't load the trips for " + areaName("hood", st.area) + '. <button type="button" class="bp-reset" id="bp-retry">Try again</button>' : "Loading " + areaName("hood", st.area) + "…") + "</p>";
      var rb = document.getElementById("bp-retry"); if (rb) rb.addEventListener("click", retry);
      return;
    }
    var names = L0.map(function (l) { return l.name; });
    // the line shown first: an edited one, so a shared link opens on its change
    if (!st.line || names.indexOf(st.line) < 0) st.line = names.filter(function (x) { return st.edits[x]; })[0] || names[0];
    var name = st.line, L = lineOf(name) || L0[0], s = lineSet(name), P = PRICE[name], here = hoodView();
    var where = areaName(st.by, st.area);
    // a neighborhood's lines are a row of chips; a district's or the city's, too many for chips, a list by kind
    var picker;
    if (here) picker = '<div class="bp-chips" role="group" aria-label="Line">' + L0.map(function (l) {
      return '<button type="button" class="bp-chip' + (st.edits[l.name] ? " on" : "") + '" data-line="' + l.name + '" aria-pressed="' + (l.name === name) + '" title="' + (l.long || "") + '">' + l.name + "</button>";
    }).join("") + "</div>";
    else {
      var kinds = [["metro", "Metro"], ["bus", "Bus"], ["", "Other"]];
      picker = '<label class="bp-l" for="bp-line">Line</label><select id="bp-line" class="bp-sel">' + kinds.map(function (k) {
        var ls = L0.filter(function (l) { return (l.kind === "metro" || l.kind === "bus" ? l.kind : "") === k[0]; });
        return ls.length ? '<optgroup label="' + k[1] + '">' + ls.map(function (l) {
          return '<option value="' + l.name + '"' + (l.name === name ? " selected" : "") + ">" + l.name + (l.long ? " " + l.long : "") + (st.edits[l.name] ? " (edited)" : "") + "</option>";
        }).join("") + "</optgroup>" : "";
      }).join("") + "</select>";
    }
    var freq = P
      ? '<div class="bp-row"><label for="bp-b">Buses added</label><span class="bp-val">+' + (s.b || 0) + " (" + busK(s.b || 0, P.peak).toFixed(2).replace(/\\.?0+$/, "") + "×)</span></div>" +
        '<input type="range" id="bp-b" min="0" max="' + Math.floor(2 * P.peak) + '" step="1" value="' + (s.b || 0) + '">'
      : '<div class="bp-row"><label for="bp-k">Service</label><span class="bp-val">' + (s.k === 1 ? "Today" : s.k + "×") + "</span></div>" +
        '<input type="range" id="bp-k" min="1" max="3" step="0.25" value="' + s.k + '">';
    // faster riding or fewer stops set within one neighborhood stays there: its levers were routed for that stretch
    var local = s.in && (s.scope !== "line" && s.p > 0 || s.stops) && !(here && s.in === st.area);
    // what the view's lines run: the budget's buses and the edits, and the riders they'd draw citywide
    var cost = 0, buses = 0, S = { lines: {} }, CL = [];
    L0.forEach(function (l) {
      var x = lineSet(l.name), Q = PRICE[l.name];
      if (Q && Q.cost && x.b) { cost += x.b * Q.cost; buses += x.b; }
      var k = kOf(l.name, x), line = x.scope === "line", p = x.p > 0 && (line || x.in === (here ? st.area : null) || here && !x.in) ? x.p : 0;
      if (k > 1 || p > 0) S.lines[l.name] = { k: k, p: p, scope: line ? "line" : "area" };
      var F = lineOf(l.name) || l;
      CL.push({ id: l.name, name: l.name, weekday: F.weekday, stops: F.stops, stopsIn: F.in ? F.in[here ? st.area : x.in] || 0 : 0, carWeight: F.carWeight });
    });
    var ct = carTrips({ lines: CL, elasticity: ELAST }, S)[1];
    var edited = Object.keys(st.edits).length;
    box.innerHTML = '<p class="bp-note">' + (here ? "Lines serving " + where : where === "Citywide" ? "Every line, citywide" : "Lines serving " + where) + "</p>" + picker + freq +
      '<div class="bp-row"><label for="bp-p">Faster riding</label><span class="bp-val">' + s.p + "%</span></div>" +
      '<input type="range" id="bp-p" min="0" max="30" step="5" value="' + s.p + '">' +
      (here ? '<details class="bp-more"><summary>More changes</summary>' +
        '<div class="bp-chips" role="group" aria-label="Where faster"><button type="button" class="bp-chip" data-scope="area" aria-pressed="' + (s.scope !== "line") + '">In neighborhood</button><button type="button" class="bp-chip" data-scope="line" aria-pressed="' + (s.scope === "line") + '">Whole line</button></div>' +
        (stopsHere(name) ? '<div class="bp-row"><label for="bp-st">Fewer stops here</label><input type="checkbox" id="bp-st"' + (s.stops ? " checked" : "") + "></div>" : "") +
        "</details>" : "") +
      (local ? '<p class="bp-note">Faster riding or fewer stops set in ' + areaName("hood", s.in) + " count for its residents only.</p>" : "") +
      '<div class="bp-ct">Buses on these lines: ' + buses + ", " + costRange(cost, buses, B.vehicle.yearly, B.vehicle.spare) + " a year</div>" +
      '<div class="bp-ct" id="bp-cartrips">Car trips replaced daily, citywide: <b>' + fmt(ct) + "</b></div>" +
      (edited ? '<button class="bp-reset" type="button" id="bp-reseed">Back to the budget (' + edited + " line" + (edited > 1 ? "s" : "") + " edited)</button>" : "");
    function set(patch) {
      var e = Object.assign({}, s, patch);
      if (!here && "p" in patch) e.scope = "line";           // outside a neighborhood, faster means the whole line
      if (here && (e.scope !== "line" && e.p > 0 || e.stops)) e.in = st.area;
      if (!(e.scope !== "line" && e.p > 0 || e.stops)) delete e.in;
      var b0 = budgetBuses()[name] || 0;
      if ((e.b || 0) === b0 && !(e.k > 1) && !(e.p > 0) && !e.stops) delete st.edits[name]; else st.edits[name] = e;
      update();
    }
    box.querySelectorAll("[data-line]").forEach(function (b) { b.addEventListener("click", function () { st.line = b.dataset.line; drawAdv(); saveUrl(); }); });
    var sel = document.getElementById("bp-line"); if (sel) sel.addEventListener("change", function () { st.line = sel.value; drawAdv(); saveUrl(); });
    var bb = document.getElementById("bp-b"); if (bb) bb.addEventListener("input", function (e) { set({ b: +e.target.value }); });
    var bk = document.getElementById("bp-k"); if (bk) bk.addEventListener("input", function (e) { set({ k: +e.target.value }); });
    document.getElementById("bp-p").addEventListener("input", function (e) { set({ p: +e.target.value }); });
    box.querySelectorAll("[data-scope]").forEach(function (b) { b.addEventListener("click", function () { set({ scope: b.dataset.scope }); }); });
    var stp = document.getElementById("bp-st"); if (stp) stp.addEventListener("change", function (e) { set({ stops: e.target.checked }); });
    var rs = document.getElementById("bp-reseed"); if (rs) rs.addEventListener("click", function () { st.edits = {}; update(); });
  }

  // ---- the address: ?m=50&by=district&area=5&adv=1&e=8.12.1.0.a.0,9R.0.1.30.l.0&line=8&lat=&lng=&z= (each edit
  // line.buses.service.faster.scope.stops[.neighborhood]; the map's view once moved, sfMap.viewTo and keepView) -----
  function query() {
    var q = [];
    if (st.m) q.push("m=" + st.m);
    if (st.trip !== "w") q.push("trip=" + st.trip);
    if (st.by !== "hood") q.push("by=" + st.by);
    if (st.area != null) q.push("area=" + encodeURIComponent(st.area));
    if (st.adv) q.push("adv=1");
    if (hasEdits()) {
      var e = Object.keys(st.edits).sort().map(function (id) { var s = st.edits[id]; return [encodeURIComponent(id), s.b || 0, s.k, s.p, s.scope === "line" ? "l" : "a", s.stops ? 1 : 0].concat(s.in ? [s.in] : []).join("."); });
      q.push("e=" + e.join(","));
    }
    if (map) sfMap.viewTo(new URLSearchParams(), map).forEach(function (v, k) { q.push(k + "=" + v); });
    return q.length ? "?" + q.join("&") : "";
  }
  function saveUrl() {
    var q = query();
    if (q !== location.search) history.replaceState(null, "", location.pathname + q);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: q }));
  }
  (function readUrl() {
    var q = new URLSearchParams(location.search), m = +q.get("m");
    if (m > 0) st.m = Math.min(${MAX / 1e6}, Math.round(m / STEP) * STEP);
    if (q.get("trip") === "h") st.trip = "h";
    if (q.get("by") === "district") st.by = "district";
    var a = q.get("area"); if (a != null && indexOf(st.by, a) >= 0) st.area = a;
    st.adv = q.get("adv") === "1";
    if (q.get("e")) q.get("e").split(",").forEach(function (x) {
      var p = x.split("."); if (p.length < 6) return;
      var name = decodeURIComponent(p[0]); if (!LH[name]) return;
      var e = { b: +p[1] || 0, k: +p[2] || 1, p: +p[3] || 0, scope: p[4] === "l" ? "line" : "area", stops: p[5] === "1" };
      // an older link's neighborhood-only change carries no neighborhood: it's the one picked
      var inn = p[6] || (st.by === "hood" && st.area) || null;
      if (inn && (e.scope !== "line" && e.p > 0 || e.stops)) e.in = inn;
      st.edits[name] = e;
    });
  })();

  // ---- wiring --------------------------------------------------------------------------------------------------
  var slider = document.getElementById("bp-m"); slider.value = st.m;
  slider.addEventListener("input", function (e) { st.m = +e.target.value; update(); });
  document.querySelectorAll("[data-by]").forEach(function (b) {
    b.setAttribute("aria-pressed", String(b.dataset.by === st.by));
    b.addEventListener("click", function () {
      if (st.by === b.dataset.by) return;
      setBy(b.dataset.by); update();
    });
  });
  document.querySelectorAll("[data-trip]").forEach(function (b) {
    b.setAttribute("aria-pressed", String(b.dataset.trip === st.trip));
    b.addEventListener("click", function () {
      if (st.trip === b.dataset.trip) return;
      st.trip = b.dataset.trip;
      document.querySelectorAll("[data-trip]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      update();
    });
  });
  var adv = document.getElementById("bp-adv"); adv.open = st.adv;
  adv.addEventListener("toggle", function () { st.adv = adv.open; update(); });
  update();
  var cityBounds = [[-122.515, 37.705], [-122.355, 37.835]];
  map = sfMap.create(document.getElementById("bp-map"), { bounds: cityBounds, padding: function () { var t = document.querySelector(".bp-title"); return { top: (t ? t.offsetTop + t.offsetHeight : 0) + 10, bottom: 10, left: 10, right: 10 }; }, onReset: function () { pick(null); } });
  sfMap.keepView(map, saveUrl);
  if (map) map.on("load", function () {
    map.addSource("areas", { type: "geojson", data: features() });
    map.addSource("labels", { type: "geojson", data: labels() });
    map.addLayer({ id: "areas", type: "fill", source: "areas", paint: { "fill-color": ["get", "fill"], "fill-opacity": 0.9 } });
    map.addLayer({ id: "edges", type: "line", source: "areas", paint: { "line-color": "#ffffff", "line-width": 1 } });
    map.addLayer({ id: "sel", type: "line", source: "areas", filter: ["==", ["get", "sel"], 1], paint: { "line-color": "#15181c", "line-width": 3 } });
    map.addLayer({ id: "labels", type: "symbol", source: "labels", layout: { "text-field": ["get", "label"], "text-size": 12, "text-font": ["Noto Sans Bold"], "text-allow-overlap": false },
      paint: { "text-color": ["get", "ink"] } });
    map.on("click", "areas", function (e) { var f = e.features && e.features[0]; if (f) pick(f.properties.id === st.area ? null : f.properties.id); });
    map.on("mouseenter", "areas", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "areas", function () { map.getCanvas().style.cursor = ""; });
  });
})();
</script>`;
  return page({
    title: draftTitle("Muni Planner by Budget"),
    description: "Choose how much to spend on Muni a year and see how many more San Francisco commuters get a safe, convenient trip without a car, by neighborhood or district.",
    path,
    body,
    dataUpdated,
    about: { href: `${path}/about`, label: "About the data" },
  });
}

/** Each neighborhood's trip data as a .js file the page loads by script tag when Advanced opens on it. */
export function pages() {
  return AREAS.map((a) => ({
    path: `${path}/${a.slug}.js`, file: `${path.slice(1)}/${a.slug}.js`, sitemap: false,
    html: `window.AP_DATA = window.AP_DATA || {}; window.AP_DATA[${JSON.stringify(a.slug)}] = ${readArea(a.slug)};\n`,
  }));
}
