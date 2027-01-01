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
// docs/product/tool-ux-guidelines.md: opens on the map at $22 million a year citywide, a budget checked in full, with
// controls left, the map in the middle and figures right at 1366; on a phone the map, the trips, the slider, the gain and
// the buses stack in that order. The people whose Muni trip would be a minute or more faster lead, out of everyone, each counted once
// (Bryan, 2026-12-06: "should show people with more convenient trip out of total people"), and the gain in safe
// alternatives comes second, as gainView() words it, beside today's total, so no exact total sits against a range.

import fs from "node:fs";
import nodePath from "node:path";
import { page, EARLY_PREVIEW } from "../layout.mjs";
import { MAP_HEAD, inlineJson } from "../maplibre.mjs";
import { areaControl, AREA_CSS, AREA_JS } from "../area-select.mjs";
import { INFO_ICON_CSS, WA_HEAD, infoButton, infoPopover } from "../info-icon.mjs";
import { DATA } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";
import * as model from "../muni-area-model.mjs";
import { seqKeyHtml, seqKeyAttrs, SEQ_KEY_CSS } from "../seq-key.mjs";

export const path = "/transportation/muni/area-planner";
export const file = "transportation/muni/area-planner/index.html";
export const sitemap = false;
export const listing = { draft: true, title: "Muni Planner by Budget", line: "How many commuters would have a faster Muni trip for the money we spend on buses.", order: 4, crumb: "Planner by Budget" };

const DIR = nodePath.join(DATA, "muni-area-planner");
const INDEX = JSON.parse(fs.readFileSync(nodePath.join(DIR, "index.json"), "utf8"));
export const BUDGET = JSON.parse(fs.readFileSync(nodePath.join(DIR, "budget.json"), "utf8"));
const AREAS = INDEX.areas;
export const dataUpdated = INDEX.updated.transit_read;
const readArea = (slug) => fs.readFileSync(nodePath.join(DIR, `${slug}.json`), "utf8").trim();

// the slider's top: the money at which the next bus frees no one, at the end of the longest plan, on the step
const PLANS = Object.values(BUDGET.trips).flatMap((T) => [T.plans.city, ...Object.values(T.plans.hood), ...Object.values(T.plans.district)]);
export const MAX = Math.ceil(Math.max(...PLANS.map((P) => P.reduce((a, b) => a + b[2], 0))) / BUDGET.step) * BUDGET.step;

// the map key's steps, from 0% and the same for every budget, area and trip type, so a shade always means one share of an
// area's people with a faster Muni trip (Bryan, 2026-12-06: "should show people with more convenient trip out of total people")
const STEPS = [0.05, 0.1, 0.2, 0.3, 0.4, 0.6, 0.8];
// the trip types (the planner's from its first version: commutes, and SFUSD high school trips), each with its people's
// word
export const TRIPS = {
  w: { label: "Commute", who: "commuters", breaks: STEPS },
  h: { label: "High school", who: "high school students", breaks: STEPS },
};

// ColorBrewer YlGnBu, 8 classes: one sequential ramp, so lightness carries the order under every colour-vision type
export const RAMP = ["#a3a56a", "#798444", "#587947", "#017161", "#035e67", "#004c68", "#023a70", "#002474"];
export const BREAKS = TRIPS.w.breaks;   // the share with a faster trip at each step up
// an area with fewer resident commuters than this (Golden Gate Park, Lincoln Park) is grey: its share is a handful of
// people, and in the ramp's darkest shade it read as the best-served place in the city (UX review, 2026-12-06)
export const FEW = 200;

/** The point farthest inside an area's largest ring, for its label, so a percent sits in its own area and not across a border.
 * A label is about twice as wide as it is tall, so a step east counts as half a step north. */
export function labelPoint(rings) {
  const size = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i || r.length) - 1]; return a + q[0] * p[1] - p[0] * q[1]; }, 0));
  const ring = rings.reduce((a, r) => (size(r) > size(a) ? r : a)), kx = Math.cos(37.76 * Math.PI / 180) / 2, R = ring.map(([x, y]) => [x * kx, y]);
  const room = (x, y) => {   // the distance to the nearest edge, below zero outside
    let inside = false, near = Infinity;
    for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
      const [ax, ay] = R[j], [bx, by] = R[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      if (ay > y !== by > y && x < ax + (y - ay) / dy * dx) inside = !inside;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      near = Math.min(near, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return inside ? near : -near;
  };
  const xs = R.map((p) => p[0]), ys = R.map((p) => p[1]);
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], best = null;
  for (let pass = 0; pass < 3; pass++) {
    const sx = (x1 - x0) / 24, sy = (y1 - y0) / 24;
    for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) { const x = x0 + i * sx, y = y0 + j * sy, d = room(x, y); if (!best || d > best.d) best = { d, x, y }; }
    [x0, x1, y0, y1] = [best.x - sx, best.x + sx, best.y - sy, best.y + sy];
  }
  return [+(best.x / kx).toFixed(5), +best.y.toFixed(5)];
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
    return { rings, at: labelPoint(rings) };
  });
  const SD = JSON.parse(fs.readFileSync(nodePath.join(DATA, "supervisor-districts.json"), "utf8")).districts;
  const district = BUDGET.districts.map((d) => {
    const f = SD.find((x) => String(x.district) === d.id);
    const rings = f.coords.map((poly) => thin(poly[0]));
    return { rings, at: labelPoint(rings) };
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
  const lines = {}, hoodDists = {}, gaps = {}, month = JSON.parse(fs.readFileSync(nodePath.join(DATA, "muni-optimizer", `${BUDGET.priceMonth}.json`), "utf8")).lines;
  // a line whose stops see buses on weekdays, and none from 11 AM to 3 PM
  const rush = (name) => { const h = month[name]?.cover?.weekday || []; return h.length > 0 && ![11, 12, 13, 14].some((x) => h.includes(x)); };
  for (const a of AREAS) {
    const D = JSON.parse(readArea(a.slug));
    hoodDists[a.slug] = [...new Set(D.odist)].sort((x, y) => +x - +y);
    for (const l of D.lines) {
      const L = lines[l.name] ||= { name: l.name, long: l.long || "", kind: l.kind || "", weekday: l.weekday ?? null, stops: l.stops || 0, carWeight: l.carWeight ?? 1, ...(rush(l.name) ? { rush: true } : {}), in: {} };
      L.in[a.slug] = l.stopsIn || 0;
      gaps[l.name] = Math.max(0, ...Object.values(l.headway || {}));
    }
  }
  const order = { metro: 0, bus: 1 };
  const sorted = Object.values(lines).sort((a, b) => (order[a.kind] ?? 2) - (order[b.kind] ?? 2) || a.name.localeCompare(b.name, "en", { numeric: true }));
  return { lines: sorted, hoodDists, gaps };
}
const FACTS = lineFacts();
export const HOOD_DISTS = FACTS.hoodDists;
/** Each line's facts for the about page, with the longer of its two directions' gaps between buses today, in minutes. */
export const LINE_FACTS = FACTS.lines.map((l) => ({ ...l, gap: FACTS.gaps[l.name] }));
export const LINE_HOODS = Object.fromEntries(FACTS.lines.map((l) => [l.name, Object.keys(l.in).sort()]));

const MODEL_JS = [model.leverMaps, model.delta, model.pCurve, model.freeShare, model.anchor, model.pairShare, model.lineParts,
  model.together, model.checkedAt, model.checkRange, model.countNote, model.gainView, model.faster, model.twoFigures, model.aboutCount, model.lineNote, model.wholeParts, model.stopOf, model.purchases, model.leftOver, model.fleetNote, model.overBudget, model.buyLine, model.costLine, model.pairMinutes, model.scenario, model.tallyFree, model.busK, model.allocate, model.groups, model.areaLabels,
  model.planFor, model.editScenario, model.tallySplit, model.editDelta, model.editHoods, model.viewHoods, model.budgetRows,
  model.addEdits, model.viewRow]
  .map((f) => f.toString().replace(/^export /, "")).join("\n");

/** What a gain is, first in the about page: many small shifts, from the citywide plan routed whole. */
export const ROUTED = JSON.parse(fs.readFileSync(nodePath.join(DIR, "routed-plans.json"), "utf8")), SPED = BUDGET.sped;
export const GAIN_NOTE = `The gain adds up many small shifts. At $${SPED.budget / 1e6} million citywide, +${SPED.v[2]} comes from about ${(Math.round(SPED.v[0] / 100) * 100).toLocaleString("en-US")} commuters whose trip gets faster at all, by about ${SPED.v[1].toFixed(1)} minutes on average. Fewer of them save a whole minute, which is what the planner's first figure counts.`;

/** The budgets checked in full, for each view that has them: the city's plans for both trips, each neighborhood's own
 * plan for commutes, and each district's. Every one is {budget, v: [the page's gain, the check's average, its lowest run, its highest]}. A check
 * counts only for a plan that buys what the checked one did, with the first wait counted the same way. */
export const CHECKS = model.checksOf(ROUTED, BUDGET);
/** The budget the page opens on, and the slider's stops with the checked budgets marked, all in millions a year. */
export const OPEN = SPED.budget / 1e6;
export const MARKS = [...new Set([CHECKS.city.w, CHECKS.city.h, ...Object.values(CHECKS.hood), ...Object.values(CHECKS.district.w), ...Object.values(CHECKS.district.h)].flatMap((L) => (L || []).map((r) => r.budget / 1e6)))].sort((a, b) => a - b);
export const STOPS = model.sliderStops(MAX / 1e6, MARKS);
/** The largest budget any full check covers, in millions a year, 0 for none. */
export const TESTED = Math.max(0, ...MARKS);
/** What the counts leave out, on the (i): the hour, and today's wait on a line that seldom comes. */
const COUNTS = `Morning rush trips only.${BUDGET.wait === "show-up" ? " People who time a bus that comes every 15 to 20 minutes would save less." : /^gap /.test(BUDGET.wait) ? " A shorter gap between buses counts too, at a value borrowed from European studies." : ""}`;
const DEFINE = "A safe alternative is a Muni, walking or comfortable bike trip quick enough to compete with driving. A couple of minutes off a 40 minute trip is rarely enough for that.";
/** Why a line everyone knows can get nothing, on the (i): the 38R comes every 5 or 6 minutes, and one more bus on it saves a
 * commuter's trip about 6 seconds (tests/muni-area-planner-test.mjs works both out from the area files). */
export const BUSY = "A small budget may skip busy lines like the 38R, because they already come every few minutes, so one more bus saves each trip only seconds.";

// ---- page --------------------------------------------------------------------------------------------------------

const CSS = `${WA_HEAD}<style>
${AREA_CSS}${INFO_ICON_CSS}.bp { display: grid; grid-template-columns: 270px minmax(0, 1fr) 300px; gap: 18px; align-items: start;
  width: min(1320px, 100vw - 32px); margin-left: calc(50% - min(660px, 50vw - 16px)); }
.bp-l { display: block; font-size: 0.78rem; font-weight: 600; color: var(--muted); margin: 12px 0 4px; text-transform: uppercase; letter-spacing: 0.03em; }
.bp-l:first-child { margin-top: 0; }
.bp-trip { margin-bottom: 12px; } .bp-list { margin-top: 6px; } .bp-split { margin-top: 14px; }
.bp-money { font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.bp-money small { font-size: 0.9rem; font-weight: 400; color: var(--muted); }
.bp input[type=range] { width: 100%; accent-color: var(--seq-3); margin: 6px 0 2px; }
.bp-ticks { position: relative; height: 1.1rem; margin: 0 8px; font-size: 0.7rem; letter-spacing: 0; color: var(--muted); font-variant-numeric: tabular-nums; }
/* each mark is a button, tall enough to tap over the words under it, which nothing else there needs */
.bp-ticks button { position: absolute; z-index: 1; transform: translateX(-50%); min-width: 26px; height: 26px; margin: 0; padding: 5px 0 0; border: 0; background: none; font: inherit; line-height: 1; color: inherit; display: flex; justify-content: center; align-items: flex-start; cursor: pointer; }
.bp-ticks button:hover, .bp-ticks button[aria-pressed="true"] { color: var(--ink); font-weight: 700; } .bp-ticks button:hover { text-decoration: underline; }
.bp-ticks button:focus-visible { outline: 2px solid #4269d0; }
.bp-ticks button::before { content: ""; position: absolute; left: 50%; top: 0; height: 4px; border-left: 1px solid #8a929c; }
.bp-ticks-l { font-size: 0.72rem; color: var(--muted); margin: 0 0 0 2px; line-height: 1.2; min-height: 1.2em; }
.bp-slide.bare .bp-ticks, .bp-slide.bare .bp-ticks-l { visibility: hidden; }   /* their room is kept, so nothing moves */
.bp-cap { font-size: 0.8rem; font-weight: 600; letter-spacing: 0; line-height: 1.25; min-height: 2.5em; margin: 4px 0 0; }
.bp-buys { list-style: none; margin: 4px 0 0; padding: 0; font-size: 0.92rem; font-variant-numeric: tabular-nums; }
.bp-buys li { padding: 1px 0; line-height: 1.35; }
.bp-buys .more { color: var(--muted); } .bp-buys li[hidden] { display: none; }
.bp-buys.open { overflow-y: auto; overscroll-behavior: contain; border: solid var(--rule); border-width: 1px 0; box-sizing: border-box; }
.bp-buys.open:focus-visible { outline: 2px solid #4269d0; }
.bp-only { font-size: 0.8rem; line-height: 1.3; color: var(--muted); margin: 0; }
.bp-lines { margin-top: 2px; } .bp-lines[hidden] { display: none; }
.bp-buys small { display: block; font-size: 0.8rem; line-height: 1.25; color: var(--muted); }
.bp-spent { color: var(--muted); font-size: 0.85rem; line-height: 1.4; margin-top: 4px; } .bp-pick { line-height: 1.35; margin-bottom: 0; }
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
.bp-key-t { font-size: 0.78rem; font-weight: 600; color: var(--muted); margin: 6px 0 0 6px; }
.bp-key { max-width: 340px; margin: 2px 0 0 6px; }
.bp-area { font-size: 1rem; font-weight: 700; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bp-areahead { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 32px; }
.bp-clear { flex: none; font: inherit; font-size: 0.82rem; min-height: 32px; padding: 0 10px; border: 1px solid #c9ced6; border-radius: 16px; background: #fff; color: var(--ink); cursor: pointer; }
.bp-clear[hidden], .bp-areas [data-clear-area] { display: none; }
.bp-fast { font-size: 1.75rem; font-weight: 700; line-height: 1.15; color: var(--seq-3); font-variant-numeric: tabular-nums; margin-top: 2px; }
/* the lines kept for each sentence, so the figures below stay put as its words change */
.bp-what { font-size: 0.9rem; line-height: 1.45; min-height: 5.8em; color: var(--ink); margin-top: 2px; font-variant-numeric: tabular-nums; } .bp-what.h { min-height: 7.25em; }
.bp-gain { font-size: 0.9rem; line-height: 1.45; min-height: 4.75em; font-variant-numeric: tabular-nums; margin-top: 6px; }
.bp-gain.off { visibility: hidden; }
.bp-gain b { font-size: 1rem; } .bp-nw { white-space: nowrap; }
.bp-gain small.why { display: block; color: var(--muted); font-size: 0.85rem; }
.bp-def, .bp-bad { font-size: 0.85rem; line-height: 1.35; color: var(--muted); margin: 4px 0 0; }
.bp-bad { color: var(--ink); } .bp-bad[hidden] { display: none; }
.bp-bar { margin: 8px 0 10px; }
.bp-bar .t { display: flex; justify-content: space-between; font-size: 0.88rem; }
.bp-bar .t b { font-variant-numeric: tabular-nums; }
.bp-bar .t small { color: var(--muted); font-weight: 400; margin-left: 4px; }
.bp-bar .g { display: flex; align-items: center; gap: 8px; margin-top: 3px; } .bp-bar .g .tr { flex: 1; margin: 0; }
.bp-bar .g b { flex: none; width: 5.4rem; font-size: 0.82rem; font-weight: 600; color: var(--seq-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.bp-bar .tr { height: 12px; background: var(--seq-3-soft); border-radius: 2px; margin-top: 3px; }
.bp-bar .fl { height: 100%; background: var(--seq-3); border-radius: 2px; }
.bp-adv { margin-top: 14px; border-top: 1px solid var(--rule); padding-top: 8px; }
.bp-adv > div { padding: 0 14px; } .bp-adv > div:first-of-type { padding-top: 6px; } .bp-adv > div:last-child { padding-bottom: 12px; }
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
@media (max-width: 900px) {
  .bp { grid-template-columns: 1fr; width: auto; margin-left: 0; gap: 8px; }
  .bp-ctl, .bp-res { display: contents; }
  /* the trips and the slider straight under the map, then what they change */
  .bp-trip { order: 0; margin: 0; } .bp-trip .bp-l { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .bp-slide { order: 1; } .bp-head { order: 2; } .bp-list { order: 3; } .bp-adv { order: 4; }
  .bp-slide .bp-l { margin-top: 4px; }
  .bp-what, .bp-gain { font-size: 0.85rem; min-height: 2.9em; } .bp-what { min-height: 4.35em; } .bp-what.h { min-height: 5.8em; }
  .bp-map { height: 42vh; }
  /* the list of areas opens over the map and stops above the slider and the gain */
  .bp-areas wa-popover.ss-pop::part(body) { max-height: max(180px, calc(42vh - 110px)); }
  .bp-switch button { padding: 8px 11px; min-height: 44px; }
  /* the switch and the area's name share a row, so the map keeps its height */
  .bp-areas { flex-wrap: nowrap; } .bp-areas .ss-area-field { flex: 1 1 0; min-width: 0; width: auto; max-width: 220px; }
  /* the map comes first, with the page's title on it */
  .bp-mapwrap { order: -1; }
  .bp-title { right: 8px; }
  /* the map's buttons go to its bottom right, clear of the title */
  .bp-mapwrap .maplibregl-ctrl-top-right { top: auto; bottom: 22px; }
  /* everything tapped is at least 44 px each way; the (i) keeps its small circle inside a larger button */
  .bp-chip, .bp-reset, .bp-clear, .bp-sel, .bp-adv summary, .bp-more summary { min-height: 44px; } .bp-ticks button { min-width: 36px; height: 44px; } .bp-chip { min-width: 44px; border-radius: 22px; padding: 3px 14px; } .bp-clear { border-radius: 22px; }
  .bp-adv summary, .bp-more summary { line-height: 44px; } .bp-areahead { min-height: 44px; }
  .bp input[type=range] { height: 44px; margin: -6px 0 -10px; }
  .about-link a, .site-license a:not(.gh-link) { display: inline-block; padding: 14px 0; margin: -14px 0; } .site-license { line-height: 2.4; } .site-license .gh-link { min-height: 44px; box-sizing: border-box; }
  .glmap.bp-map .maplibregl-ctrl-attrib a { display: inline-block; padding: 7px 0; margin: -7px 0; }
  .bp input[type=checkbox] { width: 44px; height: 44px; margin: 0; }
  .bp-title .share-btn { min-width: 44px; min-height: 44px; justify-content: center; }
  .glmap.bp-map .maplibregl-ctrl-group button { width: 44px; height: 44px; } .glmap.bp-map .sf-reset button { width: auto; }
  .glmap.bp-map .maplibregl-ctrl-top-right { flex-direction: column; align-items: flex-end; }   /* one column over the bay, clear of the city */
  .bp-gain .ii { width: 44px; height: 44px; margin: -14px -8px -14px -8px; border-color: transparent; background: none; vertical-align: middle; }
  .bp-gain .ii > span { display: flex; align-items: center; justify-content: center; width: 1.6em; height: 1.6em; border: 1px solid #9aa3ad; border-radius: 50%; background: #fff; }
}
</style>`;

export function render() {
  const O = outlines();
  const body = `${CSS}${SEQ_KEY_CSS}${MAP_HEAD}
<div class="bp">
  <div class="bp-ctl">
    <div class="bp-trip">
      <span class="bp-l">Trips</span>
      <div class="bp-chips" role="group" aria-label="Trips">${Object.entries(TRIPS).map(([t, T]) => `<button type="button" class="bp-chip" data-trip="${t}" aria-pressed="${t === "w"}">${T.label}</button>`).join("")}</div>
    </div>
    <div class="bp-slide">
      <label class="bp-l" for="bp-m">Money to run buses</label>
      <div class="bp-money" id="bp-mv"></div>
      <input type="range" id="bp-m" min="0" max="${STOPS.length - 1}" step="1" value="${model.stopOf(STOPS, OPEN)}" aria-describedby="bp-spent">
      <div class="bp-ticks" id="bp-ticks" role="group" aria-label="Budgets we tested"></div>
      <p class="bp-ticks-l" id="bp-ticks-l"></p>
      <p class="bp-cap" id="bp-cap"></p>
    </div>
    <div class="bp-list">
      <span class="bp-l" id="bp-buys-l">Buses, citywide</span>
      <p class="bp-only">Buses only, up to triple today's service</p>
      <ul class="bp-buys" id="bp-buys"></ul>
      <button type="button" class="bp-reset bp-lines" id="bp-lines" aria-controls="bp-buys" aria-expanded="false" hidden></button>
      <div class="bp-spent" id="bp-spent"></div>
      <p class="bp-spent bp-pick" id="bp-pick"></p>
    </div>
    <link rel="ap-data" href="${path}/">
    <details class="bp-adv" id="bp-adv"><summary>Advanced: edit lines</summary>
      <div id="bp-adv-body"></div>
      <div class="bp-split">
        <span class="bp-l" id="bp-bars-l"></span>
        <div id="bp-bars"></div>
      </div>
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
    <div class="glmap bp-map" id="bp-map" role="img" aria-label="Map of San Francisco's areas, shaded by the share of commuters whose Muni trip would be at least a minute faster"></div>
    <p class="bp-key-t" id="bp-key-t"></p>
    <div class="bp-key" aria-hidden="true"><div ${seqKeyAttrs(RAMP.length)}>${seqKeyHtml({ colors: RAMP, labels: ["0%", ...STEPS.map((x) => String(Math.round(100 * x))), "100"], slider: false })}</div></div>
  </div>
  <div class="bp-res" aria-live="polite">
    <div class="bp-head">
      <div class="bp-areahead"><div class="bp-area" id="bp-area"></div><button type="button" class="bp-clear" id="bp-clear" hidden>Back to citywide</button></div>
      <p class="bp-bad" id="bp-bad" role="status" hidden></p>
      <div class="bp-fast" id="bp-fast"></div>
      <div class="bp-what" id="bp-what"></div>
      <div class="bp-gain" id="bp-gain"><span id="bp-chg"></span> <span class="bp-nw">today${infoButton("bp-gain-i", "these figures")}</span><span id="bp-why"></span>${infoPopover("bp-gain-i", ['<span id="bp-gain-own"></span>' + ` <a href="${path}/about/#routed-whole">How we test plans</a>`, '<span id="bp-avg"></span>' + COUNTS, BUSY])}</div>
      <p class="bp-def" id="bp-def">${DEFINE}</p>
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
  var LINES = ${inlineJson(FACTS.lines)}, LH = ${inlineJson(LINE_HOODS)}, HD = ${inlineJson(HOOD_DISTS)};
  var RAMP = ${inlineJson(RAMP)}, TRIPS = ${inlineJson(TRIPS)}, FEW = ${FEW}, CHECKS = ${inlineJson(CHECKS)}, STOPS = ${inlineJson(STOPS)}, MARKS = ${inlineJson(MARKS)}, TESTED = ${TESTED}, PEAK = ${BUDGET.vehicle.peak[2025]};
  var HOOD_SLUGS = B.hoods.map(function (h) { return h.slug; }), DIST_IDS = B.districts.map(function (d) { return d.id; });
  window.AP_DATA = window.AP_DATA || {};
  // edits: the reader's line edits, one set by line name that carries across views (each line's whole setting; a line
  // with none keeps what the budget buys it)
  function fresh() { return { m: ${OPEN}, trip: "w", by: "hood", area: null, adv: false, edits: {}, line: null }; }
  var st = fresh(), badArea = null, marks = [], allLines = false;
  var Ms = {}, loading = {}, failed = {}, dcache = {}, map = null, cur = null;
  var slider = document.getElementById("bp-m");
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
    // with line edits the cost line has the whole of it, so the plan's own end would be a second total
    var cap = hasEdits() ? "" : leftOver(i < 0 ? null : areaName(st.by, st.area), plan(), st.m); document.getElementById("bp-cap").textContent = cap;
    var bad0 = document.getElementById("bp-bad");
    bad0.hidden = badArea == null; bad0.textContent = badArea == null ? "" : "We couldn't find \u201c" + badArea + "\u201d, so this is all of San Francisco.";
    // the gain, in one form everywhere (gainView()), from the checks this view has
    var own = i >= 0 && st.by === "hood", budget = st.m * 1e6, gain = now[0] - base[0];
    var CK = i < 0 ? CHECKS.city[st.trip] : !own ? CHECKS.district[st.trip][st.area] : st.trip === "w" ? CHECKS.hood[st.area] : null;
    marks = hasEdits() ? [] : checkedAt(CK, plan());
    var span = checkRange(CK, plan(), budget, gain), G = gainView(gain, span, F.alloc.n > 0 || hasEdits(), hasEdits());
    var wait = waiting(), bad = wait.filter(function (h) { return failed[h]; });
    var chg = document.getElementById("bp-chg"), fast = document.getElementById("bp-fast"), what = document.getElementById("bp-what"), who = TRIPS[st.trip].who;
    // the headline: everyone whose Muni trip would be a minute or more faster, out of everyone, each counted once
    var none = !!wait.length || G.kind === "none", quicker = aboutCount(now[4]), noted = none || hasEdits() ? "" : countNote(CK, plan(), budget);
    if (bad.length) fast.textContent = "Couldn't load the trips for " + bad.length + " neighborhood" + (bad.length > 1 ? "s" : "") + ". ";
    else if (wait.length) fast.textContent = "Counting your line edits…";
    else fast.textContent = none ? "No change yet" : quicker;
    what.textContent = none ? "" : (now[4] < 9.5 ? "Fewer than 10 of " : "of ") + (base[2] >= 100 ? "about " : "") + fmt(twoFigures(base[2])) + " " + who + " would have a Muni trip at least a minute faster if they took it" + "." +
      (!Math.round(now[4]) ? "" : st.trip === "w" ? " Most commuters don't ride Muni today." : " This counts students who could ride, not only riders.") + (noted || now[4] < 10 * gain && gain >= 1 ? noted || " Many " + (Math.round(now[4]) ? "more " : "") + "would save less." : "");   // the full check's count takes the place of that line where it differs, so the figures under it stay put; a gain of many small shifts, with few whole minutes in it
    document.getElementById("bp-avg").textContent = !none && now[4] >= 9.5 ? "The faster trips save " + (now[5] / now[4]).toFixed(1) + " minutes on average. " : "";
    what.classList.toggle("h", st.trip === "h");
    // second, the gain in safe alternatives, with today's total beside it: a total with the gain added would be one exact number again
    chg.innerHTML = "<b>" + G.big + "</b>" + (G.unsure ? " whether more would have a safe alternative" : G.big === "Almost no change" ? " in who has a safe alternative" : " with a safe alternative") + G.small + ", on top of " + (base[0] >= 100 ? "about " : "") + fmt(twoFigures(base[0]));
    // R5 keeps every other line's times, so a faster line can miss a transfer: a real timetable would be redrawn
    var quick = hasEdits() && Object.keys(st.edits).some(function (x) { return st.edits[x].p > 0; });
    document.getElementById("bp-why").innerHTML = quick && Math.round(gain) < 0 && !wait.length ? "<small class='why'>Other lines keep today's times here, so some transfers get worse.</small>" : "";
    if (bad.length) { var tb = document.createElement("button"); tb.type = "button"; tb.className = "bp-reset"; tb.textContent = "Try again"; tb.addEventListener("click", retry); fast.appendChild(tb); }
    chg.dataset.pending = wait.length ? "1" : "0"; chg.dataset.kind = G.kind; chg.dataset.own = String(Math.round(gain));
    fast.dataset.count = String(Math.round(now[4])); fast.dataset.minutes = now[4] ? (now[5] / now[4]).toFixed(1) : "0";
    document.getElementById("bp-gain").classList.toggle("off", none);
    // how far to trust it, in every view: what the range is, or what wasn't checked
    document.getElementById("bp-gain-own").textContent = G.kind === "unchecked" ? "We added up what each line does on its own. We haven't tested " + (hasEdits() ? "line edits" : !CK ? (own ? "a neighborhood's student plan" : "this district's student plan") : "this budget") + " with every bus running at once." :
      (G.kind === "checked" ? "We tested this plan 8 times with every bus running at once, starting at different minutes." : "We tested a smaller and a larger budget with every bus running at once, and this one falls between.") +
      (G.unsure ? " The results ran from " + G.range + ", so we can't tell." : G.tiny ? (G.range.includes(" to ") ? " The results ran from " + G.range + "." : " Every result came out at about " + G.range + ".") : " The range is the lowest and highest result" + (G.ran ? ", stretched to take in our own estimate." : "."));
    document.getElementById("bp-bars-l").textContent = LB.bars;
    document.getElementById("bp-buys-l").textContent = LB.buys;
    // today's count in each group, and what the plan adds to it, unless the tests can't tell a gain from a loss
    var told = !wait.length && G.kind !== "none" && !G.unsure;
    document.getElementById("bp-bars").innerHTML = groups(base, told ? now : base).map(function (g) {
      return '<div class="bp-bar" data-group="' + g.name + '"><div class="t"><span>' + g.name + '</span><span><b>' + fmt(twoFigures(g.yes)) + "</b> of " + fmt(twoFigures(g.all)) +
        "<small>" + pct(g.yes, g.all) + '</small></span></div><div class="g"><div class="tr"><div class="fl" style="width:' + (100 * g.full).toFixed(3) + '%"></div></div><b>' +
        (told ? "about " + (g.gain > 0 ? "+" : g.gain < 0 ? "\u2212" : "") + fmt(twoFigures(Math.abs(g.gain))) : "") + "</b></div></div>";
    }).join("");
    // the slider's marks: the budgets this view's plan was checked at
    document.getElementById("bp-ticks").innerHTML = marks.map(function (m) { return '<button type="button" data-m="' + m + '" aria-label="$' + m + ' million a year" aria-pressed="' + (m === st.m) + '" style="left:' + (100 * stopOf(STOPS, m) / (STOPS.length - 1)).toFixed(1) + '%">$' + m + "</button>"; }).join("");
    document.querySelector(".bp-slide").classList.toggle("bare", !marks.length);   // by view, never by budget
    document.getElementById("bp-ticks-l").textContent = marks.length ? "Budgets we tested, in millions" : "";
    // the money and what it buys
    document.getElementById("bp-mv").innerHTML = money(st.m) + " <small>a year</small>";
    // the budget's buses and the reader's edits together, and the one place either's buses and cost are shown
    var buy = purchases(F.alloc, hasEdits() ? st.edits : {}, PRICE), n = buy.buses, first = plan()[0];
    var bus = function (k, name) { var L = lineOf(name); return k + (L && L.kind === "metro" ? " train" + (k > 1 ? "s" : "") : " bus" + (k > 1 ? "es" : "")); };
    var li = buy.rows.map(function (x, k) {
      var also = [x.k > 1 ? x.k + "× service" : "", x.p > 0 ? x.p + "% faster" : "", x.stops ? "fewer stops" : ""].filter(Boolean).join(", ");
      return "<li" + (k > 5 ? " hidden" : "") + ">" + (x.b ? "+" + bus(x.b, x.name) + " on the " + x.name + (lineOf(x.name) && lineOf(x.name).rush ? ", rush hours only" : "") + (also ? ", " + also : "") : x.name + ": " + also) + "<small>" + lineNote(lineOf(x.name), (PRICE[x.name] || {}).peak) + "</small></li>";
    });
    document.getElementById("bp-buys").innerHTML = li.length ? li.join("") : '<li class="more">' + (hasEdits() ? "No buses added" : first ? "Nothing yet. The first purchase is " + bus(first[1], first[0]) + " on the " + first[0] + ", " + costLine(first[2], first[1], B.vehicle.yearly) + "." : "No bus we can price helps here.") + "</li>";
    drawLines(buy.rows.length);
    document.getElementById("bp-spent").innerHTML = (n ? fmt(n) + (buy.rows.some(function (x) { return x.b && (lineOf(x.name) || {}).kind === "metro"; }) ? " buses and trains" : " bus" + (n > 1 ? "es" : "")) + (cap ? ". " + buyLine(n, B.vehicle.yearly) : ": " + costLine(buy.cost, n, B.vehicle.yearly)) + "." : "") + (hasEdits() && overBudget(buy.cost, st.m) ? " <b>" + overBudget(buy.cost, st.m) + ".</b>" : "") + (buy.unpriced ? (n ? " " : "") + "Some changes aren't priced." : "") + (fleetNote(plan(), st.m, buy.cost, TESTED, PEAK) ? '<span id="bp-fleet"> ' + fleetNote(plan(), st.m, buy.cost, TESTED, PEAK) + "</span>" : "");
    // the headline counts faster trips, and the plan picks for people newly free to choose; an area's plan is for its own homes
    document.getElementById("bp-pick").textContent = !first ? "" : i < 0 ? "Buses are picked to give the most " + who + " a safe alternative for the money." : "Every bus is picked for " + who + " in " + areaName(st.by, st.area) + ", to give the most of them a safe alternative for the money.";
    slider.value = stopOf(STOPS, st.m); slider.setAttribute("aria-valuetext", money(st.m) + " a year");
    paint();
    if (st.adv) drawAdv();
    saveUrl();
  }

  // the lines past the sixth: a button opens the whole list in the room the six took, scrolling inside it, so nothing moves
  function drawLines(n) {
    var ul = document.getElementById("bp-buys"), b = document.getElementById("bp-lines"), more = n > 6, open = more && allLines, at = ul.scrollTop;
    ul.classList.remove("open"); ul.style.height = ""; ul.removeAttribute("tabindex");
    b.hidden = !more; b.textContent = open ? "Show fewer lines" : "and " + (n - 6) + " more line" + (n > 7 ? "s" : ""); b.setAttribute("aria-expanded", String(open));
    ul.querySelectorAll("li").forEach(function (x, k) { x.hidden = k > 5; });
    if (!open) return;
    var h = ul.getBoundingClientRect().height;
    ul.querySelectorAll("li").forEach(function (x) { x.hidden = false; });
    ul.style.height = h + "px"; ul.classList.add("open"); ul.tabIndex = 0; ul.scrollTop = at;
  }

  // ---- the map -------------------------------------------------------------------------------------------------
  function colour(s) { var BR = TRIPS[st.trip].breaks, k = 0; while (k < BR.length && s >= BR[k] - 1e-9) k++; return RAMP[k]; }
  // the share of an area's people whose Muni trip the money makes a minute or more faster
  function part(r) { return r[2] ? Math.max(0, r[4] / r[2]) : 0; }
  function features() {
    var rows = cur[st.by], O = OUT[st.by];
    return sfMap.collection(rows.map(function (r, i) {
      var s = part(r), id = idOf(st.by, i), c = r[2] < few() ? "#d6dde4" : colour(s);
      return { type: "Feature", properties: { id: id, fill: c, sel: id === st.area ? 1 : 0 },
        geometry: { type: "MultiPolygon", coordinates: O[i].rings.map(function (r) { return [r]; }) } };
    }));
  }
  function labels() {
    var rows = cur[st.by], O = OUT[st.by];
    return sfMap.collection(rows.map(function (r, i) {
      var s = part(r), c = colour(s), thin = r[2] < few();
      return { type: "Feature", properties: { id: idOf(st.by, i), sel: idOf(st.by, i) === st.area ? 1 : 0, label: thin ? "Too few" : Math.round(100 * s) + "%", ink: !thin && RAMP.indexOf(c) >= 2 ? "#fff" : "#15181c", halo: thin ? "#d6dde4" : c }, geometry: { type: "Point", coordinates: O[i].at } };
    }));
  }
  // an area with too few people for its share to mean much is grey: 200 commuters, or 20 high school students
  function few() { return st.trip === "h" ? FEW / 10 : FEW; }
  function paint() {
    var who = TRIPS[st.trip].who;
    document.getElementById("bp-key-t").textContent = "Percent of " + who + " with a faster Muni trip";
    document.getElementById("bp-map").setAttribute("aria-label", "Map of San Francisco's areas, shaded by the share of " + who + " whose Muni trip would be at least a minute faster");
    if (!map || !map.getSource("areas")) return;
    map.getSource("areas").setData(features());
    map.getSource("labels").setData(labels());
  }
  function pick(id) { st.area = id; badArea = null; update(); }
  // by name: "all", "district:9" or a neighborhood's name with spaces as "_" (area-select.mjs)
  function areaValue() { return st.area == null ? "all" : st.by === "district" ? "district:" + st.area : areaName("hood", st.area).replace(/ /g, "_"); }
  function pickNamed(v) {
    var d = /^district:(.+)$/.exec(v);
    if (d) setBy("district"); else if (v !== "all") setBy("hood");
    pick(v === "all" ? null : d ? d[1] : B.hoods.filter(function (h) { return h.name.replace(/ /g, "_") === v; })[0].slug);
  }
  function setBy(by) {
    st.by = by; st.area = null; badArea = null;
    document.querySelectorAll("[data-by]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.by === by)); });
  }
  var named = areaPicker(pickNamed), clearArea = document.getElementById("bp-clear");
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
      ? '<div class="bp-row"><label for="bp-b">' + (L.kind === "metro" ? "Trains" : "Buses") + ' added</label><span class="bp-val">+' + (s.b || 0) + " (" + busK(s.b || 0, P.peak).toFixed(2).replace(/\\.?0+$/, "") + "×)</span></div>" +
        '<input type="range" id="bp-b" min="0" max="' + Math.floor(2 * P.peak) + '" step="1" value="' + (s.b || 0) + '">'
      : '<div class="bp-row"><label for="bp-k">Service</label><span class="bp-val">' + (s.k === 1 ? "Today" : s.k + "×") + "</span></div>" +
        '<input type="range" id="bp-k" min="1" max="3" step="0.25" value="' + s.k + '">';
    // faster riding or fewer stops set within one neighborhood stays there: its levers were routed for that stretch
    var local = s.in && (s.scope !== "line" && s.p > 0 || s.stops) && !(here && s.in === st.area);
    var edited = Object.keys(st.edits).length;
    box.innerHTML = '<p class="bp-note">' + (here ? "Lines serving " + where : where === "Citywide" ? "Every line, citywide" : "Lines serving " + where) + "</p>" + picker + freq +
      '<div class="bp-row"><label for="bp-p">Faster riding</label><span class="bp-val">' + s.p + "%</span></div>" +
      '<input type="range" id="bp-p" min="0" max="30" step="5" value="' + s.p + '">' +
      (here ? '<details class="bp-more"><summary>More changes</summary>' +
        '<div class="bp-chips" role="group" aria-label="Where faster"><button type="button" class="bp-chip" data-scope="area" aria-pressed="' + (s.scope !== "line") + '">In neighborhood</button><button type="button" class="bp-chip" data-scope="line" aria-pressed="' + (s.scope === "line") + '">Whole line</button></div>' +
        (stopsHere(name) ? '<div class="bp-row"><label for="bp-st">Fewer stops here</label><input type="checkbox" id="bp-st"' + (s.stops ? " checked" : "") + "></div>" : "") +
        "</details>" : "") +
      (local ? '<p class="bp-note">Faster riding or fewer stops set in ' + areaName("hood", s.in) + " count for its residents only.</p>" : "") +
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
    if (st.trip !== "w") q.push("trip=" + st.trip);
    if (st.by !== "hood") q.push("by=" + st.by);
    if (st.area != null) q.push("area=" + encodeURIComponent(st.area));
    if (st.adv) q.push("adv=1");
    if (hasEdits()) {
      var e = Object.keys(st.edits).sort().map(function (id) { var s = st.edits[id]; return [encodeURIComponent(id), s.b || 0, s.k, s.p, s.scope === "line" ? "l" : "a", s.stops ? 1 : 0].concat(s.in ? [s.in] : []).join("."); });
      q.push("e=" + e.join(","));
    }
    if (map) sfMap.viewTo(new URLSearchParams(), map).forEach(function (v, k) { q.push(k + "=" + v); });
    // the budget is always named, but for the page as it opens: older links left $0 out (readUrl)
    if (q.length || st.m !== ${OPEN}) q.unshift("m=" + st.m);
    return q.length ? "?" + q.join("&") : "";
  }
  function saveUrl() {
    var q = query();
    if (q !== location.search) history.replaceState(null, "", location.pathname + q);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: q }));
  }
  (function readUrl() {
    var q = new URLSearchParams(location.search), m = parseFloat(q.get("m"));
    if (isFinite(m)) st.m = Math.max(0, Math.min(${MAX / 1e6}, Math.round(m * 2) / 2));
    // a link from before the page opened on $${OPEN} million: with no budget named it meant $0
    else if (["trip", "by", "area", "adv", "e", "line", "lat"].some(function (k) { return q.has(k); })) st.m = 0;
    if (q.get("trip") === "h") st.trip = "h";
    if (q.get("by") === "district") st.by = "district";
    var a = q.get("area"); if (a) { if (indexOf(st.by, a) >= 0) st.area = a; else badArea = a.slice(0, 40); }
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
  slider.addEventListener("input", function () { st.m = STOPS[+slider.value]; update(); });
  document.getElementById("bp-ticks").addEventListener("click", function (e) {
    var b = e.target.closest("[data-m]"); if (!b) return;
    st.m = +b.dataset.m; update();
    var again = document.querySelector('#bp-ticks [data-m="' + st.m + '"]'); if (again) again.focus({ preventScroll: true });
  });
  document.getElementById("bp-lines").addEventListener("click", function () { allLines = !allLines; update(); if (!allLines) return;
    var ul = document.getElementById("bp-buys"), next = ul.children[6];   // the first line that was out of sight, so the click shows something new
    if (next) ul.scrollTop += next.getBoundingClientRect().bottom - ul.getBoundingClientRect().bottom + next.offsetHeight / 2;
  });
  // a key moves one budget, not one position (a checked budget holds seven); Page Up and Page Down go to a checked one
  slider.addEventListener("keydown", function (e) {
    var up = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: 0, ArrowDown: 0 }[e.key], far = { PageUp: 1, PageDown: 0 }[e.key], go = up == null ? far : up;
    if (go == null) return;
    e.preventDefault();
    var L = (up == null ? [0].concat(marks.length ? marks : MARKS, STOPS[STOPS.length - 1]) : STOPS).filter(function (x) { return go ? x > st.m : x < st.m; });
    if (L.length) { st.m = go ? L[0] : L[L.length - 1]; update(); }
  });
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
  // Reset: the page as it opens, the budget, trips, area and line edits too
  function reset() {
    st = fresh(); badArea = null; allLines = false; adv.open = false;
    document.querySelectorAll("[data-by]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.by === st.by)); });
    document.querySelectorAll("[data-trip]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.trip === st.trip)); });
    update();
    // and the map's own view, which the button is taking back to the whole city
    if (map) map.once("moveend", function () { map.sfMoved = false; saveUrl(); });
  }
  adv.addEventListener("toggle", function () { st.adv = adv.open; update(); });
  update();
  var cityBounds = [[-122.515, 37.705], [-122.355, 37.835]];
  map = sfMap.create(document.getElementById("bp-map"), { bounds: cityBounds, padding: function () { var t = document.querySelector(".bp-title"); return { top: (t ? t.offsetTop + t.offsetHeight : 0) + 10, bottom: 10, left: 10, right: 10 }; }, onReset: reset, resetLabel: ["Reset", "Reset the budget, trips, area and line edits"] });
  sfMap.keepView(map, saveUrl);
  window.BP_MAP = map;   // for the browser test, which asks what the map drew
  if (map) map.on("load", function () {
    map.addSource("areas", { type: "geojson", data: features() });
    map.addSource("labels", { type: "geojson", data: labels() });
    map.addLayer({ id: "areas", type: "fill", source: "areas", paint: { "fill-color": ["get", "fill"], "fill-opacity": 0.9 } });
    map.addLayer({ id: "edges", type: "line", source: "areas", paint: { "line-color": "#ffffff", "line-width": 1 } });
    map.addLayer({ id: "sel", type: "line", source: "areas", filter: ["==", ["get", "sel"], 1], paint: { "line-color": "#15181c", "line-width": 3 } });
    var text = { "text-field": ["get", "label"], "text-size": innerWidth <= 900 ? 10 : 12, "text-padding": 0, "text-variable-anchor": ["center", "bottom", "top"], "text-radial-offset": 0, "text-font": ["Noto Sans Bold"] };
    map.addLayer({ id: "labels", type: "symbol", source: "labels", filter: ["!=", ["get", "sel"], 1], layout: Object.assign({ "text-allow-overlap": false }, text),
      paint: { "text-color": ["get", "ink"], "text-halo-color": ["get", "halo"], "text-halo-width": 1.5 } });
    // the picked area's percent is placed before the others, never dropped for one, and has a halo
    map.addLayer({ id: "label-sel", type: "symbol", source: "labels", filter: ["==", ["get", "sel"], 1], layout: Object.assign({}, text, { "text-size": 14, "text-allow-overlap": true }),
      paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    map.on("click", "areas", function (e) { var f = e.features && e.features[0]; if (f) pick(f.properties.id === st.area ? null : f.properties.id); });
    map.on("mouseenter", "areas", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "areas", function () { map.getCanvas().style.cursor = ""; });
  });
})();
</script>`;
  return page({
    title: draftTitle("Muni Planner by Budget"),
    description: "Choose how much to spend on Muni a year and see how many San Francisco commuters would have a faster Muni trip, by neighborhood or district.",
    path,
    body,
    dataUpdated,
    about: { href: `${path}/about/`, label: "About the data" },
  });
}

/** Each neighborhood's trip data as a .js file the page loads by script tag when Advanced opens on it. */
export function pages() {
  return AREAS.map((a) => ({
    path: `${path}/${a.slug}.js`, file: `${path.slice(1)}/${a.slug}.js`, sitemap: false,
    html: `window.AP_DATA = window.AP_DATA || {}; window.AP_DATA[${JSON.stringify(a.slug)}] = ${readArea(a.slug)};\n`,
  }));
}
