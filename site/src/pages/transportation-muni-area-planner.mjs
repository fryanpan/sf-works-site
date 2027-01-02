// Faster Muni Trips by Budget: choose how much a year to spend on Muni, and see how many San Franciscans' commutes get a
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
// the buses stack in that order. The people with a faster Muni trip lead, out of everyone, by one count on every screen: the big
// number, the button for the other plan and the map (countSeries() and faster() in src/muni-area-model.mjs)
// (Bryan, 2026-12-06: "should show people with more convenient trip out of total people"), and the gain in safe
// alternatives comes second, as gainView() words it, beside today's total, so no exact total sits against a range.

import fs from "node:fs";
import nodePath from "node:path";
import { page, EARLY_PREVIEW } from "../layout.mjs";
import { MAP_HEAD, inlineJson } from "../maplibre.mjs";
import { areaControl, findPicker, AREA_CSS, AREA_JS } from "../area-select.mjs";
import { INFO_ICON_CSS, WA_HEAD, infoButton, infoPopover } from "../info-icon.mjs";
import { DATA } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";
import * as model from "../muni-area-model.mjs";
import { seqKeyHtml, seqKeyAttrs, seqKeyNone, SEQ_KEY_CSS } from "../seq-key.mjs";
import { ROUTE_JS } from "../muni-routes.mjs";

export const path = "/transportation/muni/area-planner";
export const file = "transportation/muni/area-planner/index.html";
export const sitemap = false;
export const listing = { draft: true, title: "Faster Muni Trips by Budget", line: "How many commuters would have a faster Muni trip for the money we spend on buses.", order: 4, crumb: "Faster Trips by Budget" };

const DIR = nodePath.join(DATA, "muni-area-planner");
const INDEX = JSON.parse(fs.readFileSync(nodePath.join(DIR, "index.json"), "utf8"));
export const BUDGET = JSON.parse(fs.readFileSync(nodePath.join(DIR, "budget.json"), "utf8"));
const AREAS = INDEX.areas;
export const dataUpdated = INDEX.updated.transit_read;
const SPLIT = model.splitPlans(BUDGET);   // what an area's own plan does for other areas comes in a file of its own, when that area is picked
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
// an area with fewer people than this is striped and says "Too few", with no figure anywhere: its share is a handful of
// people, and in the ramp's darkest shade it read as the best-served place in the city (UX review, 2026-12-06). 300 commuters
// falls between McLaren Park's 294, routed from two points, and the next area up, Treasure Island with 524
export const FEW = { w: 300, h: 20 };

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

/** The lines Advanced offers and the money buys: those with a price for one more bus. Trains, cable cars and a few buses have none. */
const PRICED = linePrices(), SOLD = FACTS.lines.filter((l) => PRICED[l.name] && PRICED[l.name].cost);
/** Each of those lines' route, its color and its badge's, as src/muni-routes.mjs draws them. */
function routes() {
  const L = JSON.parse(fs.readFileSync(nodePath.join(DATA, "muni-map.json"), "utf8")).lines;
  return Object.fromEntries(SOLD.filter((l) => L[l.name]).map(({ name }) => [name, { s: L[name].shape.map((c) => c.map((p) => p.map((x) => +x.toFixed(4)))), c: L[name].color, t: L[name].text, y: +L[name].type }]));
}

const MODEL_JS = `const UNSPENT = ${model.UNSPENT}, STEADY = ${model.STEADY}, UNKNOWN = ${model.UNKNOWN}, SMALL = ${model.SMALL}, LOW = ${model.LOW};\n` + [model.leverMaps, model.delta, model.pCurve, model.freeShare, model.anchor, model.pairShare, model.lineParts,
  model.together, model.checkedAt, model.markRow, model.checkRange, model.countSeries, model.fasterCount, model.countKind, model.countWords, model.lowOf, model.areaShare, model.labelEms, model.labelSpot, model.badgeSpot, model.gainView, model.faster, model.twoFigures, model.aboutCount, model.lineNote, model.shareLabel, model.roughLine, model.otherWords, model.whyFewer, model.joinPlan, model.wholeParts, model.stopOf, model.purchases, model.leftOver, model.fleetNote, model.overBudget, model.buyLine, model.costLine, model.pairMinutes, model.scenario, model.tallyFree, model.busK, model.allocate, model.groups, model.areaLabels,
  model.planFor, model.editScenario, model.tallySplit, model.editDelta, model.editHoods, model.viewHoods, model.budgetRows,
  model.addEdits, model.viewRow]
  .map((f) => f.toString().replace(/^export /, "")).join("\n");

/** What a gain is, first in the about page: many small shifts, from the citywide plan routed whole. */
export const ROUTED = JSON.parse(fs.readFileSync(nodePath.join(DIR, "routed-plans.json"), "utf8")), SPED = BUDGET.sped;
export const GAIN_NOTE = `The gain adds up many small shifts. At $${SPED.budget / 1e6} million citywide, +${SPED.v[2]} comes from about ${(Math.round(SPED.v[0] / 100) * 100).toLocaleString("en-US")} commuters whose trip gets faster at all, by about ${SPED.v[1].toFixed(1)} minutes on average. Fewer of them save at least a minute, which is what the planner's first figure counts.`;

/** The budgets checked in full, for each view that has them: the city's plans for both trips, each neighborhood's own
 * plan for commutes, and each district's. Every one is {budget, v: [the page's gain, the check's average, its lowest run, its highest]}. A check
 * counts only for a plan that buys what the checked one did, with the first wait counted the same way. */
export const CHECKS = model.checksOf(ROUTED, BUDGET);
/** The budget the page opens on, and the slider's stops with the checked budgets marked, all in millions a year. */
export const OPEN = SPED.budget / 1e6;
export const MARKS = [...new Set([CHECKS.city.w, CHECKS.city.h, ...Object.values(CHECKS.hood), ...Object.values(CHECKS.district.w), ...Object.values(CHECKS.district.h)].flatMap((L) => (L || []).map((r) => r.budget / 1e6)))].sort((a, b) => a - b);
const LATE = (CHECKS.city.w || []).filter((c) => c.more).map((c) => c.budget / 1e6);   // budgets added after the slider was laid out
export const STOPS = model.sliderStops(MAX / 1e6, MARKS.filter((m) => !LATE.includes(m)), LATE);
/** The budget, in millions a year, past which the page says nobody has checked that Muni has the buses or operators: $300 million adds 232 to the 519
 * it ran at its busiest hour. Our choice. */
export const FLEET_FROM = 300;
/** At the budget the page opens on, the line most of the headline's people get their best trip from, in one sentence, or "". */
export const LED = model.topLine(BUDGET.opening, (LINE_FACTS.find((l) => l.name === BUDGET.opening.top[0][0]) || {}).weekday || 0);
/** What a safe alternative is, right after the words: Bryan's term (2026-12-06, "people with a safe alternative by Muni, biking, or
 * walking"). */
const DEFINE = ": Muni, walking or comfortable biking, quick enough to compete with driving.";
/** The pale fill of an area where nobody's trip gets faster, and the stripes of one with too few people to say, and the white of one we don't know about. */
export const PALE = "#d6dde4", STRIPE = ["#ffffff", "#9aa5b1"], UNSURE = "#ffffff";
/** Why a faster trip often isn't a safe alternative, and why a line everyone knows can get nothing, on the about page: the 38R comes every 5 or 6
 * minutes, and one more bus on it saves a commuter's trip about 6 seconds (tests/muni-area-planner-test.mjs works both out from the area files). */
/** Where the value of a shorter gap between buses comes from, which the page must say (index.json's wait rule). */
export const BORROWED = /^gap /.test(BUDGET.wait) ? "The value of a shorter gap between buses comes from European studies. " : "";
export const SELDOM = "A couple of minutes off a 40 minute trip is rarely enough to compete with driving.";
export const BUSY = "A small budget may skip busy lines like the 38R, because they already come every few minutes, so one more bus saves each trip only seconds.";

// ---- page --------------------------------------------------------------------------------------------------------

const CSS = `${WA_HEAD}<style>
${AREA_CSS}${INFO_ICON_CSS}.bp { display: grid; grid-template-columns: 270px minmax(0, 1fr) 300px; gap: 18px; align-items: start;
  width: min(1320px, 100vw - 32px); margin-left: calc(50% - min(660px, 50vw - 16px)); }
.bp-l { display: block; font-size: 0.78rem; font-weight: 600; color: var(--muted); margin: 12px 0 4px; text-transform: uppercase; letter-spacing: 0.03em; }
.bp-l:first-child { margin-top: 0; }
.bp-trip { margin-bottom: 10px; } .bp-list { margin-top: 4px; }
.bp-money { font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.bp-money small { font-size: 0.9rem; font-weight: 400; color: var(--muted); }
.bp input[type=range] { width: 100%; accent-color: var(--seq-3); margin: 6px 0 2px; }
.bp-ticks { position: relative; height: 1.1rem; margin: 0 8px; font-size: 0.75rem; letter-spacing: 0; color: var(--muted); font-variant-numeric: tabular-nums; }
/* each mark is a button, tall enough to tap over the words under it, which nothing else there needs */
.bp-ticks button { position: absolute; z-index: 1; transform: translateX(-50%); min-width: 26px; height: 26px; margin: 0; padding: 5px 0 0; border: 0; background: none; font: inherit; line-height: 1; color: inherit; display: flex; justify-content: center; align-items: flex-start; cursor: pointer; }
.bp-ticks button:hover, .bp-ticks button[aria-pressed="true"] { color: var(--ink); font-weight: 700; } .bp-ticks button:hover { text-decoration: underline; }
.bp-ticks button:focus-visible { outline: 2px solid #4269d0; }
.bp-ticks button.t { z-index: 2; min-width: 0; width: 10px; } .bp-ticks button.t[aria-pressed="true"]::before { height: 9px; border-left: 2px solid var(--ink); }   /* a mark with no room for its number */
.bp-ticks button.end { transform: translateX(calc(-100% + 8px)); justify-content: flex-end; padding-right: 0; letter-spacing: -0.04em; } .bp-ticks button.end::before { left: auto; right: 7px; }   /* the slider's end: its number stays within the track */
.bp-ticks button::before { content: ""; position: absolute; left: 50%; top: 0; height: 4px; border-left: 1px solid #8a929c; }
.bp-ticks-l { font-size: 0.75rem; color: var(--muted); margin: 0 0 0 2px; line-height: 1.2; min-height: 1.2em; }
.bp-slide.bare .bp-ticks, .bp-slide.bare .bp-ticks-l { visibility: hidden; }   /* their room is kept, so nothing moves */
/* the lines scroll inside their own room, so nothing under them moves; an open Advanced takes some of it */
.bp-more-l, .bp-adv-n { display: none; } .bp-buys { list-style: none; margin: 4px 0 0; padding: 0; height: 232px; overflow-y: auto; overscroll-behavior: contain; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
.bp-ctl:has(.bp-adv[open]) .bp-buys { height: 100px; }
.bp-buys:focus-visible { outline: 2px solid #4269d0; }
.bp-buys.cut { -webkit-mask-image: linear-gradient(#000 calc(100% - 34px), transparent); mask-image: linear-gradient(#000 calc(100% - 34px), transparent); }   /* more rows below */
.bp-buys button { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 8px; width: 100%; margin: 0; padding: 1px 6px 1px 4px; border: 0; border-radius: 4px; background: none; font: inherit; color: inherit; text-align: left; line-height: 1.3; cursor: pointer; }
.bp-buys button:hover { background: #eef1f4; } .bp-buys button[aria-pressed="true"] { background: #e1e7ed; } .bp-buys button:focus-visible { outline: 2px solid #4269d0; outline-offset: -2px; }
.bp-buys button > span:first-child { overflow-wrap: anywhere; }
.bp-buys .more { display: block; color: var(--muted); }
.bp-buys small { grid-column: 1 / -1; font-size: 0.78rem; line-height: 1.25; color: var(--muted); }
.bp-only { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 0.8rem; line-height: 1.3; color: var(--muted); margin: 0; white-space: nowrap; }
.bp-only .no { visibility: hidden; } .bp-only button { font: inherit; color: var(--ink); background: none; border: 0; padding: 0 6px; margin: -14px 0; text-decoration: underline; cursor: pointer; } .bp-only button[hidden] { display: none; }
.bp-cost { border-top: 1px solid var(--rule); margin-top: 10px; padding-top: 8px; color: var(--muted); font-size: 0.85rem; line-height: 1.4; }
.bp-cost p { margin: 0 0 4px; } .bp-cost p:empty { display: none; }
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
.bp-keys { display: flex; align-items: flex-end; gap: 14px; margin: 2px 0 0 6px; } .bp-key { flex: 0 1 340px; min-width: 0; }
.bp-area { font-size: 1rem; font-weight: 700; line-height: 24px; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bp-area.long { font-size: 0.78rem; letter-spacing: -0.01em; }
/* the same area under the other plan: the row is kept citywide too, so a pick moves nothing */
.bp-other { display: flex; align-items: center; justify-content: space-between; gap: 6px; height: 44px; font-size: 0.85rem; color: var(--muted); }
.bp-clear { flex: 0 1 auto; font: inherit; font-size: 0.82rem; line-height: 1.25; min-height: 32px; padding: 3px 10px; border: 1px solid #c9ced6; border-radius: 16px; background: #fff; color: var(--ink); cursor: pointer; text-align: left; }   /* two lines hold the longest area's name */
.bp-clear[hidden], .bp-areas [data-clear-area], .bp-other span[hidden] { display: none; }
.bp-figure { display: flex; align-items: center; gap: 5px; margin-top: 4px; height: 1.75rem; }
.bp-tag { flex: none; font-size: 0.75rem; font-weight: 600; line-height: 1.2; padding: 2px 4px; border: 1px solid #8a929c; border-radius: 4px; color: var(--ink); } .bp-tag[hidden] { display: none; }
.bp-fast { min-width: 0; height: 1.75rem; font-size: 1.4rem; font-weight: 700; line-height: 1.75rem; color: var(--seq-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.bp-fast.range { font-size: 1.15rem; letter-spacing: -0.01em; } .bp-fast small { font-size: 0.85rem; line-height: 1; letter-spacing: 0; }
/* the lines kept for each sentence, so the figures below stay put as its words change */
.bp-what { font-size: 0.9rem; line-height: 1.45; min-height: 5.8em; color: var(--ink); margin-top: 2px; font-variant-numeric: tabular-nums; }
/* the second measure, in its own closed section */
.bp-gain { font-size: 0.8rem; line-height: 1.35; font-variant-numeric: tabular-nums; margin: 0 0 6px; color: var(--muted); } .bp-gain[hidden] { display: none; }
#bp-more { padding: 6px 14px 4px; } @media (min-width: 901px) { #bp-more { max-height: 240px; overflow-y: auto; } .bp-cost:has(#bp-cap:not(:empty), #bp-fleet) + .bp-split #bp-more { max-height: 185px; } }   /* open, it still fits one laptop screen */
  #bp-more p { font-size: 0.8rem; line-height: 1.35; margin: 0 0 6px; color: var(--muted); } #bp-more p:empty { display: none; }
.bp-gain b { font-weight: 600; }
.bp-what .ii { width: 24px; height: 24px; margin: -6px 0 -6px 2px; vertical-align: middle; } .bp-what .ii > span { font-size: 15px; }
 .bp-nw { white-space: nowrap; }
.bp-rough { font-size: 0.85rem; line-height: 1.35; min-height: 1.35em; color: var(--muted); margin: 2px 0 0; }
.bp-bad { font-size: 0.85rem; line-height: 1.35; margin: 4px 0 0; color: var(--ink); } .bp-bad[hidden] { display: none; }
.bp-split { margin-top: 10px; } .bp-split[hidden], .bp-keys .sk-none[hidden] { display: none; } .bp-split summary { cursor: pointer; font-size: 0.82rem; font-weight: 400; color: var(--muted); } .bp-adv summary { color: var(--ink); }
.bp-low { order: 2; align-self: flex-end; font-size: 0.75rem; line-height: 14px; font-weight: 600; white-space: nowrap; color: var(--ink); } .bp-low[hidden] { display: none; }
#bp-key-unsure i { box-sizing: border-box; border: 1px solid #9aa5b1; }
.bp-bar { margin: 8px 0 10px; }
.bp-bar .t { display: flex; justify-content: space-between; font-size: 0.88rem; }
.bp-bar .t b { font-variant-numeric: tabular-nums; }
.bp-bar .t small { color: var(--muted); font-weight: 400; margin-left: 4px; }
.bp-bar .g { display: flex; align-items: center; gap: 8px; margin-top: 3px; } .bp-bar .g .tr { flex: 1; margin: 0; }
.bp-bar .g b { flex: none; width: 5.4rem; font-size: 0.82rem; font-weight: 600; color: var(--seq-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.bp-bar .tr { height: 12px; background: var(--seq-3-soft); border-radius: 2px; margin-top: 3px; }
.bp-bar .fl { height: 100%; background: var(--seq-3); border-radius: 2px; }
.bp-adv { margin-top: 10px; }
.bp-adv > div { padding: 0 14px; } .bp-adv > div:first-of-type { padding-top: 6px; } .bp-adv > div:last-child { padding-bottom: 12px; }
.bp-adv summary { cursor: pointer; font-size: 0.9rem; font-weight: 600; }
.bp-note { font-size: 0.85rem; color: var(--muted); margin: 6px 0; }
.bp-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.bp-chip { font: inherit; font-size: 0.85rem; border: 1px solid #c9ced6; background: #fff; border-radius: 14px; padding: 3px 9px; cursor: pointer; min-width: 34px; }
.bp-chip[aria-pressed="true"] { background: var(--ink); color: #fff; border-color: var(--ink); }
.bp-row { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 6px; margin: 6px 0 0; font-size: 0.9rem; }
.bp-val { font-variant-numeric: tabular-nums; text-align: right; font-weight: 600; }

.bp-reset { font: inherit; font-size: 0.85rem; background: none; border: 0; text-decoration: underline; cursor: pointer; padding: 0; color: var(--ink); margin-top: 8px; }
@media (max-width: 900px) {
  .bp { grid-template-columns: 1fr; width: auto; margin: -24px 0 0; gap: 6px; }
  .bp-ctl, .bp-res { display: contents; }
  /* the trips and the slider straight under the map, then what they change */
  /* the three fills have a row of their own, over the scale */
  .bp-pp { display: none; } .bp-keys { flex-wrap: wrap; gap: 4px 10px; margin-left: 0; }   /* "Too few", so the key keeps to one line whatever it holds, and the slider under it stays put */
  .bp-keys .sk-none { flex-direction: row; align-items: center; gap: 5px; font-size: 0.75rem; } .bp-keys .sk-none i { order: 0; width: 15px; } .bp-low { order: 0; } .bp-key { order: 1; } .bp-key { flex: 1 0 100%; } .bp-key .sk-l { letter-spacing: -0.04em; }
  .bp-trip { order: 0; margin: 0; } .bp-trip .bp-l { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .bp-slide { order: 1; } .bp-head { order: 2; } .bp-list { order: 3; } .bp-cost { order: 4; margin-top: 0; } .bp-adv { order: 5; } .bp-split { order: 6; }
  .bp-slide .bp-l { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .bp-buys, .bp-ctl:has(.bp-adv[open]) .bp-buys { height: auto; max-height: 222px; } .bp-list.long .bp-buys.full { max-height: none; } .bp-list.long .bp-more-l { display: block; min-height: 44px; margin: 0; }
  .bp-adv-n { display: block; font-size: 0.85rem; margin: 14px 0 0; }
  .bp-what { font-size: 0.85rem; min-height: 4.35em; }   /* three lines: the opening budget's sentence takes them */
  /* room for the city at the map's full width, under the title and the area's switch */
  .bp-map { height: clamp(400px, 53vh, 460px); } .bp-title .map-title-row + p { margin-top: -20px; }
  .bp-title h1.title { position: relative; font-size: min(17px, 4.15vw); letter-spacing: -0.02em; white-space: nowrap; } .bp-title h1 .early-preview { position: absolute; top: calc(100% + 3px); right: 0; }
  .bp-mapwrap .maplibregl-ctrl-top-right .maplibregl-ctrl-group:not(.sf-reset) { display: none; }   /* two fingers zoom, and the buttons covered the city's east side */
  /* the list of areas opens over the map and stops above the slider and the gain */
  .bp-areas wa-popover.ss-pop::part(body) { max-height: max(180px, calc(53vh - 110px)); }
  .bp-switch button { padding: 8px 11px; min-height: 44px; }
  /* the switch and the area's name share a row, so the map keeps its height */
  .bp-areas { flex-wrap: nowrap; } .bp-areas .ss-area-field { flex: 1 1 0; min-width: 0; width: auto; max-width: 220px; }
  /* the map comes first, with the page's title on it */
  .bp-mapwrap { order: -1; }
  .bp-title { right: 8px; }
  /* the map's buttons go to its bottom right, clear of the title */
  .bp-mapwrap .maplibregl-ctrl-top-right { top: auto; bottom: 22px; }
  /* everything tapped is at least 44 px each way; the (i) keeps its small circle inside a larger button */
  .bp-chip, .bp-reset, .bp-clear, .bp-adv summary, .bp-split summary, .bp-only button { min-height: 44px; } .bp-ticks button { min-width: 36px; height: 44px; } .bp-chip { min-width: 44px; border-radius: 22px; padding: 3px 14px; } .bp-clear { border-radius: 22px; }
  .bp-adv summary, .bp-split summary { line-height: 44px; } .bp-other { min-height: 44px; }
  .bp input[type=range] { height: 44px; margin: -10px 0 -18px; } .bp input#bp-m { display: block; margin-bottom: -14px; }   /* the marks start right under the track */
  .bp-buys button { min-height: 44px; align-content: center; }
  .about-link a, .site-license a:not(.gh-link) { display: inline-block; padding: 14px 0; margin: -14px 0; } .site-license { line-height: 2.4; } .site-license .gh-link { min-height: 44px; box-sizing: border-box; }
  .glmap.bp-map .maplibregl-ctrl-attrib a { display: inline-block; padding: 7px 0; margin: -7px 0; }
  .bp-title .share-btn { min-width: 44px; min-height: 44px; justify-content: center; }
  .glmap.bp-map .maplibregl-ctrl-group button { width: 44px; height: 44px; } .glmap.bp-map .sf-reset button { width: auto; }
  .glmap.bp-map .maplibregl-ctrl-top-right { flex-direction: column; align-items: flex-end; }   /* one column over the bay, clear of the city */
  .bp-what .ii { width: 44px; height: 44px; margin: -14px -8px -14px -8px; border-color: transparent; background: none; vertical-align: middle; }
  .bp-what .ii > span { display: flex; align-items: center; justify-content: center; box-sizing: border-box; width: 20px; height: 20px; font-size: 13px; border: 1px solid #9aa3ad; border-radius: 50%; background: #fff; }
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
    </div>
    <div class="bp-list">
      <span class="bp-l" id="bp-buys-l">Buses added</span>
      <p class="bp-only"><span id="bp-upto">Up to triple today's service</span><button type="button" id="bp-all" hidden>Show all lines</button></p>
      <ul class="bp-buys" id="bp-buys" tabindex="0" aria-labelledby="bp-buys-l"></ul>
      <button type="button" class="bp-reset bp-more-l" id="bp-more-l" aria-expanded="false" aria-controls="bp-buys"></button>
    </div>
    <link rel="ap-data" href="${path}/">
    <details class="bp-adv" id="bp-adv"><summary>Advanced: edit lines</summary>
      <div>${findPicker({ key: "line", label: "Line", find: "Search bus lines", none: "No bus line matches.", groups: [{ title: "Bus lines", items: SOLD.map((l) => ({ value: l.name, label: `${l.name} ${l.long}`.trim() })) }] })}
      <div id="bp-adv-body"></div></div>
    </details>
  </div>
  <div class="bp-mapwrap">
    <div class="map-title bp-title" data-site-share>
    <h1 class="title">Estimated Faster Muni Trips by Budget ${EARLY_PREVIEW}</h1>
    <div class="bp-areas">
    <div class="bp-switch" role="group" aria-label="Areas">
      <button type="button" data-by="hood" aria-pressed="true">Neighborhood</button>
      <button type="button" data-by="district" aria-pressed="false">District</button>
    </div>
    ${areaControl()}
    </div>
    </div>
    <div class="glmap bp-map" id="bp-map" role="img" aria-label="Map of San Francisco's areas, shaded by the share of commuters with a faster Muni trip"></div>
    <p class="bp-key-t" id="bp-key-t"></p>
    <div class="bp-keys" aria-hidden="true">${seqKeyNone(`repeating-linear-gradient(45deg, ${STRIPE[0]} 0 3px, ${STRIPE[1]} 3px 5px)`, '<span>Too few<span class="bp-pp"> people</span></span>')}${seqKeyNone(PALE, "No gain")}${seqKeyNone(UNSURE, "Don't know").replace("<span ", '<span id="bp-key-unsure" hidden ')}<span class="bp-low" id="bp-key-low" hidden>* low estimate</span><div class="bp-key"><div ${seqKeyAttrs(RAMP.length)}>${seqKeyHtml({ colors: RAMP, labels: ["0%", ...STEPS.map((x) => String(Math.round(100 * x))), "100"], slider: false })}</div></div></div>
  </div>
  <div class="bp-res" aria-live="polite">
    <div class="bp-head">
      <div class="bp-area" id="bp-area"></div>
      <div class="bp-other"><span id="bp-hint">Pick an area to compare</span><button type="button" class="bp-clear" id="bp-swap" hidden></button></div>
      <p class="bp-bad" id="bp-bad" role="status" hidden></p>
      <div class="bp-figure"><div class="bp-fast" id="bp-fast"></div><span class="bp-tag" id="bp-tag" hidden>Rough</span></div>
      <div class="bp-what"><span id="bp-what"></span><span class="bp-nw"><span id="bp-what-z"></span><span id="bp-what-i">${infoButton("bp-count-i", "this count")}</span></span>${infoPopover("bp-count-i", ['<span id="bp-now"></span>', `<a href="${path}/about/#routed-whole">How we test plans</a>`])}</div>
      <p class="bp-rough" id="bp-rough"></p>
    </div>
    <div class="bp-cost"><p id="bp-spent"></p><p id="bp-cap"></p></div>
    <details class="bp-split" id="bp-split"><summary>People with a safe alternative</summary><div id="bp-more">
      <div class="bp-gain" id="bp-gain"><span id="bp-chg"></span><span id="bp-def">${DEFINE}</span></div>
      <p id="bp-pick"></p>
      <div id="bp-bars"></div>
      <p id="bp-gain-own"></p></div></details>
  </div>
</div>
${ROUTE_JS}
<script>
${AREA_JS}
${MODEL_JS}
(function () {
  // the neighborhoods' trip files: a <link> href, not a URL in the script, so a SITE_BASE_PATH build (the board's copy)
  // prefixes it like every other href. With the bare path the board's frame asked its own host's root for
  // /transportation/muni/area-planner/<slug>.js, got a 404, and Advanced said "Loading …" for good.
  var BASE = document.querySelector("link[rel=ap-data]").getAttribute("href").replace(/\\/$/, "");
  var B = ${inlineJson(SPLIT.first)}, OUT = ${inlineJson(O)}, PRICE = ${inlineJson(PRICED)};
  var LINES = ${inlineJson(SOLD)}, ROUTES = ${inlineJson(routes())}, LH = ${inlineJson(LINE_HOODS)}, HD = ${inlineJson(HOOD_DISTS)};
  var RAMP = ${inlineJson(RAMP)}, TRIPS = ${inlineJson(TRIPS)}, FEW = ${inlineJson(FEW)}, CHECKS = ${inlineJson(CHECKS)}, STOPS = ${inlineJson(STOPS)}, MARKS = ${inlineJson(MARKS)}, FLEET_FROM = ${FLEET_FROM}, PEAK = ${BUDGET.vehicle.peak[2025]};
  var LED = ${inlineJson(LED)};   // at the opening budget, the line most of these people gain from
  var HOOD_SLUGS = B.hoods.map(function (h) { return h.slug; }), DIST_IDS = B.districts.map(function (d) { return d.id; });
  window.AP_DATA = window.AP_DATA || {}; window.AP_PLAN = window.AP_PLAN || {};
  // edits: the reader's line edits, one set by line name that carries across views (each line's whole setting; a line
  // with none keeps what the budget buys it)
  function fresh() { return { m: ${OPEN}, trip: "w", by: "hood", area: null, city: false, adv: false, edits: {}, line: null }; }
  var st = fresh(), badArea = null, marks = [];
  var Ms = {}, loading = {}, failed = {}, joined = {}, dcache = {}, map = null, cur = null, buy = null, series = {}, shares = {}, hot = null;   // hot: the line picked in the list, drawn over the rest
  var whole = true;   // false while the other areas' figures under an area's own plan aren't in: the map leaves them without a color
  var slider = document.getElementById("bp-m"), allLines = document.getElementById("bp-all");
  var fmt = function (x) { return Math.round(x).toLocaleString("en-US"); };
  var pct = function (a, b) { return b ? Math.round(100 * a / b) + "%" : "0%"; };
  function money(m) { return !m ? "$0" : m >= 1000 ? "$" + (m / 1000).toFixed(m % 1000 ? 2 : 0).replace(/0$/, "") + " billion" : "$" + m + " million"; }
  function areaName(by, id) {
    if (id == null) return "Citywide";
    if (by === "district") return "District " + id;
    var h = B.hoods[HOOD_SLUGS.indexOf(id)]; return h ? h.name : "Citywide";
  }
  function list(by) { return by === "district" ? B.districts : B.hoods; }
  function today(by) { return B.trips[st.trip].today[by === "district" ? "district" : "hood"]; }
  // the plan the money follows: the picked area's own residents' when one is picked, as a click gives it (Bryan, 2026-12-06), else
  // the city's, which the result's button shows for the same area
  function planOf(city) { return planFor(B, st.trip, st.by, city ? null : st.area); }
  function plan() { return planOf(st.city); }
  // the full checks of that plan that speak for one area's people, or for the city's (id null): the city's plan was checked in every area
  function checks(city, id) {
    if (city || st.area == null) return id == null ? CHECKS.city[st.trip] : CHECKS.area[st.trip][st.by][id];
    return id !== st.area ? null : st.by === "district" ? CHECKS.district[st.trip][id] : st.trip === "w" ? CHECKS.hood[id] : null;
  }
  // the counts of faster trips in one area, or the city (id null), under either plan, kept once worked out: the one count behind every figure
  function counts(city, id) {
    var k = [st.trip, st.by, city ? "" : st.area, id].join();
    return series[k] || (series[k] = countSeries(B.trips[st.trip].today, planOf(city), id == null ? "hood" : st.by, id == null ? -1 : indexOf(st.by, id), checks(city, id), city || id !== st.area || st.trip !== "w" ? null : (CHECKS.area.w[st.by][id] || []).slice(-1)[0]));
  }
  // one area's count at the budget, with how sure it is; row: its figures with the line edits in, or null for the plan alone
  function countOf(city, id, row) {
    var c = fasterCount(counts(city, id), allocate(planOf(city), st.m * 1e6).n, row ? [row[4], row[5]] : null);
    c.kind = countKind(c); return c;
  }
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
  // what the picked area's own plan does for the other areas, for the map's colors alone: true once it's in
  function others() {
    if (st.area == null || st.city) return true;
    var by = st.by, id = st.area, k = by + "-" + id; if (joined[k]) return true;
    if (window.AP_PLAN[k]) { joinPlan(B, by, id, window.AP_PLAN[k]); joined[k] = true; series = {}; return true; }
    if (!loading[k] && !failed[k]) {
      loading[k] = true;
      var s = document.createElement("script"); s.src = BASE + "/plan-" + k + ".js";
      s.onload = function () { loading[k] = false; if (!window.AP_PLAN[k]) failed[k] = true; update(); };
      s.onerror = function () { loading[k] = false; failed[k] = true; s.remove(); update(); };
      document.head.appendChild(s);
    }
    return false;
  }
  function data(slug) { var D = window.AP_DATA[slug]; if (D && !Ms[slug]) Ms[slug] = leverMaps(D); return D; }
  // the neighborhoods whose trips the page needs: every one an edit can change
  function needed() { return st.adv ? editHoods(st.edits, LH) : []; }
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
    needed().forEach(load); whole = others();
    var F = cur = figures(), i = st.area == null ? -1 : indexOf(st.by, st.area);
    if (st.area != null && i < 0) { st.area = null; i = -1; }
    var now = viewRow(F, st.by, i);
    var base = i < 0 ? viewRow({ hood: today("hood") }, "hood", -1) : today(st.by)[i];
    var named1 = areaLabels(i < 0 ? null : areaName(st.by, st.area), hasEdits(), st.city), head = document.getElementById("bp-area");
    head.textContent = named1; head.classList.toggle("long", named1.length > 34);
    named.show(areaValue());
    // with line edits the cost line has the whole of it, so the plan's own end would be a second total
    var cap = hasEdits() ? "" : leftOver(i < 0 || st.city ? null : areaName(st.by, st.area), plan(), st.m); document.getElementById("bp-cap").textContent = cap;
    var bad0 = document.getElementById("bp-bad");
    bad0.hidden = badArea == null; bad0.textContent = badArea == null ? "" : "We couldn't find \u201c" + badArea + "\u201d, so this is all of San Francisco.";
    // the gain, in one form everywhere (gainView()), from the checks this view has
    var own = i >= 0 && st.by === "hood", budget = st.m * 1e6, gain = now[0] - base[0], CK = checks(st.city, st.area), CITY = i < 0 || st.city ? CHECKS.city[st.trip] : CK;
    marks = hasEdits() ? [] : checkedAt(CITY, plan());
    var span = checkRange(CK, plan(), budget, gain), G = gainView(gain, span, F.alloc.n > 0 || hasEdits(), hasEdits());
    var wait = waiting(), bad = wait.filter(function (h) { return failed[h]; });
    var chg = document.getElementById("bp-chg"), fast = document.getElementById("bp-fast"), what = document.getElementById("bp-what"), who = TRIPS[st.trip].who;
    // the headline: everyone with a faster Muni trip, out of everyone, the same count as the map's and the button's. A count our tests don't
    // agree on shows as a range, or as words
    var C = countOf(st.city, i < 0 ? null : st.area, hasEdits() ? now : null), thin = i >= 0 && base[2] < FEW[st.trip], sure = C.kind === "one";
    shares = {}; list(st.by).forEach(function (x, j) { var id = idOf(st.by, j); shares[id] = countOf(st.city, id, hasEdits() ? F[st.by][j] : null); });
    var none = !!wait.length || G.kind === "none", people = st.trip === "h" ? "students" : "commuters", said = countWords(C, C.kind), unit = C.kind === "unknown" || C.people < 9.5 && sure ? "" : " " + people;
    // the one line for a figure we're less sure of, whichever it is
    var tested = C.many || (checkRange(CITY, plan(), budget, 0) || {}).exact;
    var rough = none || thin ? "" : roughLine(hasEdits(), tested, C.kind, !C.many && (i >= 0 && !st.city || st.trip === "h"), C);
    var spread = tested && !hasEdits() && C.kind !== "one"; document.getElementById("bp-rough").textContent = spread ? rough : "";   // what a range is stays in view; what we haven't tested, and how far our tests ran, are on the (i)
    document.getElementById("bp-tag").hidden = !rough || C.kind === "unknown" || !hasEdits() && tested;   // beside a number nobody tested
    // the same area under the other plan, on the button that switches to it
    var swap = document.getElementById("bp-swap"), other = i < 0 ? null : countOf(!st.city, st.area, null);
    swap.hidden = i < 0 || hasEdits();
    var gainOf = function (city) { var P = planOf(city); return viewRow(budgetRows(B.trips[st.trip].today, P, allocate(P, budget).n), st.by, i)[0] - base[0]; };
    var mine = !other || hasEdits() || none || thin || C.kind === "unknown" || other.kind === "unknown" ? null : st.city ? [other, C] : [C, other];
    var why = mine ? whyFewer([mine[0].people, gainOf(false)], [mine[1].people, gainOf(true)], !!leftOver(null, planOf(false), st.m)) : "";
    swap.textContent = other ? otherWords(areaName(st.by, st.area), !st.city, other, other.kind, thin) : "";
    var hint = document.getElementById("bp-hint"); hint.hidden = !swap.hidden; hint.textContent = other ? swap.textContent + (thin ? "" : ", without your edits") : "Pick an area to compare";
    if (bad.length) fast.textContent = "Couldn't load the trips for " + bad.length + " neighborhood" + (bad.length > 1 ? "s" : "") + ". ";
    else if (wait.length) fast.textContent = "Counting your line edits…";
    else fast.textContent = none ? "No change yet" : thin ? "Too few to say" : said;
    if (unit && !none && !thin) { var u = document.createElement("small"); u.textContent = unit; fast.appendChild(u); }
    advSaid = fast.textContent + (unit && !none && !thin ? " with a faster trip" : "");
    var few = sure && C.people < 9.5, of = (base[2] >= 100 ? "about " : "") + fmt(twoFigures(base[2]));
    what.textContent = none ? "" : thin ? (base[2] >= 100 ? "About " : "Only ") + fmt(twoFigures(base[2])) + " " + people + " live here, so we can't say how many would get a faster trip." :
      (few ? "Fewer than 10 of " : C.kind === "unknown" ? "how many of " : "of ") + of + (few || C.kind === "unknown" ? " " + people : "") + " could get a Muni trip at least a minute faster. " +
      (why ? why : C.people < 10 * gain && gain >= 1 ? "Many would save less." : i < 0 && st.trip === "w" && st.m === ${OPEN} && !hasEdits() && LED ? LED : st.trip === "w" ? "Most don't ride Muni today." : "Not all ride Muni today.");   // a gain of many small shifts, with few near a minute
    // second, the gain in safe alternatives, defined where it's named; today's total is on the (i)
    chg.innerHTML = "<b>" + G.big.charAt(0).toUpperCase() + G.big.slice(1) + "</b>" + (G.unsure ? " whether more " + people + " would have a safe alternative" : G.big === "Almost no change" ? " in " + people + " with a safe alternative" : " " + people + " with a safe alternative");
    document.getElementById("bp-now").textContent = (rough && !spread ? rough + " " : "") + (C.between && !sure && !thin ? "Our tests at the budgets on either side counted " + fmt(twoFigures(C.lo)) + " and " + fmt(twoFigures(C.hi)) + ". " : C.past && !sure && !thin ? "The low end is our count at the largest budget we tested. " : C.kind === "unknown" && !thin ? "The count of faster trips ran from " + fmt(twoFigures(C.lo)) + " to " + fmt(twoFigures(C.hi)) + ", depending on when the new buses start. " : C.many && !thin && !none ? "Faster trips are an average over 64 start times. " : C.scaled && !none ? "Faster trips are scaled from tests at 64 start times. " : "") +
      ${inlineJson(BORROWED.trim())};
    document.getElementById("bp-what-i").hidden = none || thin;
    var z = document.getElementById("bp-what-z"), cut = what.textContent.lastIndexOf(" ") + 1; z.textContent = what.textContent.slice(cut); what.textContent = what.textContent.slice(0, cut);   // the last word keeps the (i) beside it
    if (bad.length) { var tb = document.createElement("button"); tb.type = "button"; tb.className = "bp-reset"; tb.textContent = "Try again"; tb.addEventListener("click", retry); fast.appendChild(tb); }
    chg.dataset.pending = wait.length || !whole && loading[st.by + "-" + st.area] ? "1" : "0"; chg.dataset.kind = G.kind; chg.dataset.own = String(Math.round(gain));
    fast.dataset.count = String(Math.round(C.people)); fast.dataset.kind = C.kind; fast.classList.toggle("range", !none && !thin && C.kind === "range");
    document.getElementById("bp-gain").hidden = none || thin;
    // how far to trust it, in every view: what the range is, or what wasn't checked
    document.getElementById("bp-gain-own").textContent = (G.kind === "unchecked" ? "We added up what each line does on its own. We haven't tested " + (hasEdits() ? "line edits" : !CK ? (own ? "a neighborhood's student plan" : "this district's student plan") : "this budget") + " with every bus running at once." :
      (G.kind === "checked" ? "We tested this plan 8 times with every bus running at once." : "We tested a smaller and a larger budget with every bus running at once, and this one falls between.") +
      (G.unsure ? " The results ran from " + G.range + ", so we can't tell." : G.tiny ? (G.range.includes(" to ") ? " The results ran from " + G.range + "." : " Every result came out at about " + G.range + ".") : " The range is the lowest and highest result" + (G.ran ? ", stretched to take in our own estimate." : ".")));
    document.getElementById("bp-split").hidden = thin;
    // today's count in each group, and what the plan adds to it, unless the tests can't tell a gain from a loss
    var told = !wait.length && G.kind !== "none" && !G.unsure;
    document.getElementById("bp-bars").innerHTML = groups(base, told ? now : base).map(function (g) {
      return '<div class="bp-bar" data-group="' + g.name + '"><div class="t"><span>' + g.name + '</span><span><b>' + fmt(twoFigures(g.yes)) + "</b> of " + fmt(twoFigures(g.all)) +
        "<small>today, " + pct(g.yes, g.all) + '</small></span></div><div class="g"><div class="tr"><div class="fl" style="width:' + (100 * g.full).toFixed(3) + '%"></div></div><b>' +
        (told ? "about " + (g.gain > 0 ? "+" : g.gain < 0 ? "\u2212" : "") + fmt(twoFigures(Math.abs(g.gain))) : "") + "</b></div></div>";
    }).join("");
    // the slider's marks: the budgets this view's plan was checked at
    document.getElementById("bp-ticks").innerHTML = (marks.length ? markRow(CITY, plan(), STOPS) : []).map(function (x) { var m = x[0]; return '<button type="button"' + (x[1] ? m === STOPS[STOPS.length - 1] ? ' class="end"' : "" : ' class="t"') + ' title="' + money(m) + '" data-m="' + m + '" aria-label="$' + m + ' million a year" aria-pressed="' + (m === st.m) + '" style="left:' + (100 * stopOf(STOPS, m) / (STOPS.length - 1)).toFixed(1) + '%">' + (!x[1] ? "" : m >= 1000 ? "$" + (m / 1000).toFixed(2) + "B" : "$" + m) + "</button>"; }).join("");
    document.querySelector(".bp-slide").classList.toggle("bare", !marks.length);   // by view, never by budget
    document.getElementById("bp-ticks-l").textContent = marks.length ? "Budgets we tested, in millions" : "";
    // the money and what it buys
    document.getElementById("bp-mv").innerHTML = money(st.m) + " <small>a year</small>";
    // the budget's buses and the reader's edits together, and the one place either's buses and cost are shown
    buy = purchases(F.alloc, hasEdits() ? st.edits : {}, PRICE); var n = buy.buses, first = plan()[0];
    var bus = function (k) { return k + " bus" + (k > 1 ? "es" : ""); }, full = function (name) { var L = lineOf(name); return (name + " " + (L ? L.long : "")).trim(); };
    var rows = buy.rows.filter(function (x) { return x.b; }); if (!rows.some(function (x) { return x.name === hot; })) hot = null; allLines.hidden = !hot;
    var li = rows.map(function (x) { return '<li><button type="button" data-line="' + x.name + '" aria-pressed="' + (x.name === hot) + '"><span>' + full(x.name) + "</span><span>+" + x.b + "</span><small>" + lineNote(lineOf(x.name), (PRICE[x.name] || {}).peak) + "</small></button></li>"; });
    document.getElementById("bp-buys-l").textContent = "Buses added" + (li.length ? " on " + li.length + " line" + (li.length > 1 ? "s" : "") : "");
    document.getElementById("bp-buys").innerHTML = li.length ? li.join("") : '<li class="more">' + (hasEdits() ? "No buses added" : first ? "Nothing yet. The first purchase is " + bus(first[1]) + " on the " + full(first[0]) + ", " + costLine(first[2], first[1], B.vehicle.yearly) + "." : "No bus we can price helps here.") + "</li>";
    document.getElementById("bp-upto").classList.toggle("no", !li.length);
    edge();
    var fleet = fleetNote(plan(), st.m, buy.cost, FLEET_FROM, PEAK);
    document.getElementById("bp-spent").innerHTML = (n ? "+" + fmt(n) + " bus" + (n > 1 ? "es" : "") + (hasEdits() ? ": " + costLine(buy.cost, n, B.vehicle.yearly) : ". " + buyLine(n, B.vehicle.yearly)) + "." : "") + (hasEdits() && overBudget(buy.cost, st.m) ? " <b>" + overBudget(buy.cost, st.m) + ".</b>" : "") + (fleet ? '<span id="bp-fleet"> ' + fleet + "</span>" : "");
    // the headline counts faster trips, and the plan picks for people newly free to choose; lines changed by hand were picked by nobody
    document.getElementById("bp-pick").textContent = !first || hasEdits() ? "" : "We pick the buses that give the most " + who + (i < 0 || st.city ? "" : " here") + " a safe alternative, not the ones that make the most trips faster." + (i < 0 || st.city ? "" : " These lines serve neighbors too.");
    slider.value = stopOf(STOPS, st.m); slider.setAttribute("aria-valuetext", money(st.m) + " a year");
    paint();
    if (st.adv) drawAdv();
    was = st.area; fold();
    saveUrl();
  }
  // a phone's list of lines: whether there's more than its box holds, and the button that opens it
  function fold() {
    var ul = document.getElementById("bp-buys"), b = document.getElementById("bp-more-l"), n = ul.querySelectorAll("button").length, full = ul.classList.contains("full"), long = n > 5;
    document.querySelector(".bp-list").classList.toggle("long", long);
    b.textContent = full ? "Shorten the list" : "List all " + n + " lines"; b.setAttribute("aria-expanded", String(full));
  }
  document.getElementById("bp-more-l").addEventListener("click", function () { document.getElementById("bp-buys").classList.toggle("full"); fold(); });

  // ---- the map -------------------------------------------------------------------------------------------------
  function colour(s) { var BR = TRIPS[st.trip].breaks, k = 0; while (k < BR.length && s >= BR[k] - 1e-9) k++; return RAMP[k]; }
  // an area's look on the map: too few people to say, or its count's share of them
  function look(r, i) {
    var id = idOf(st.by, i), C = shares[id], thin = r[2] < FEW[st.trip], x = lowOf(C, C.kind), no = thin || Math.round(C.kind === "range" ? C.hi : x) < 1;
    if (!whole && id !== st.area) return { id: id, C: C, thin: thin, fill: "rgba(0,0,0,0)", blank: true };
    return { id: id, C: C, thin: thin, fill: !thin && C.kind === "unknown" ? "${UNSURE}" : no ? "${PALE}" : colour(x / r[2]) };
  }
  function features() {
    var rows = cur[st.by], O = OUT[st.by];
    return sfMap.collection(rows.map(function (r, i) {
      var L = look(r, i);
      return { type: "Feature", properties: { id: L.id, fill: L.fill, few: L.thin ? 1 : 0, unsure: !L.thin && L.C.kind === "unknown" ? 1 : 0, sel: L.id === st.area ? 1 : 0 },
        geometry: { type: "MultiPolygon", coordinates: O[i].rings.map(function (r) { return [r]; }) } };
    }));
  }
  // each label's words, and a place inside its own area where they fit at this zoom; where they fit nowhere the area has no label, and a tap gives
  // its figure. An area's own plan labels that area alone
  var spots = {};
  function place(i, text, size) {
    var z = map.getZoom(), w = size * labelEms(text) + 2, h = size * (0.8 + 1.2 * (text.split("\\n").length - 1)) + 2, k = [st.by, i, z.toFixed(2), Math.round(w), Math.round(h)].join();
    if (k in spots) return spots[k];
    var o = OUT[st.by][i], px = function (p) { var q = map.project(p); return [q.x, q.y]; }, s = labelSpot(o.rings.map(function (r) { return r.map(px); }), px(o.at), w, h);
    if (s) { var ll = map.unproject(s); s = [ll.lng, ll.lat]; }
    return (spots[k] = s);
  }
  function labels() {
    var rows = cur[st.by], own = st.area != null && !st.city, sizes = innerWidth <= 900 ? [10, 9] : [12, 11, 10, 9];
    var F = rows.map(function (r, i) {
      var L = look(r, i), on = L.id === st.area, text = own && !on ? "" : L.thin ? "Too few" : L.C.kind === "unknown" ? "Don't know" : areaShare(L.C, L.C.kind, r[2]) || (on ? "0%" : "");
      var at = on || !text ? OUT[st.by][i].at : null, size = 14;
      // smaller, or words on two lines, before no label at all
      if (!at) sizes.some(function (s) { return [text, text.replace(" ", "\\n")].some(function (x) { at = place(i, x, s); if (at) { size = s; text = x; } return at; }); });
      return { type: "Feature", properties: { id: L.id, sel: on ? 1 : 0, label: at ? text : "", size: size, ink: RAMP.indexOf(L.fill) >= 2 ? "#fff" : "#15181c", halo: L.thin ? "#fff" : L.fill }, geometry: { type: "Point", coordinates: at || OUT[st.by][i].at } };
    });
    // the picked area's label is larger and always shows, so one it would cross gives way
    var box = function (f) { var p = f.properties, q = map.project(f.geometry.coordinates), w = p.size * labelEms(p.label) / 2 + 1, h = p.size * (0.4 + 0.6 * (p.label.split("\\n").length - 1)) + 1; return [q.x - w, q.y - h, q.x + w, q.y + h]; };
    var mine = F.filter(function (f) { return f.properties.sel && f.properties.label; })[0], m = mine && box(mine);
    if (m) F.forEach(function (f) { if (f === mine || !f.properties.label) return; var b = box(f); if (b[0] < m[2] && b[2] > m[0] && b[1] < m[3] && b[3] > m[1]) f.properties.label = ""; });
    return sfMap.collection(F);
  }
  function paint() {
    var who = TRIPS[st.trip].who;
    document.getElementById("bp-key-t").textContent = "Percent of " + who + " with a faster Muni trip";
    document.getElementById("bp-map").setAttribute("aria-label", "Map of San Francisco's areas, shaded by the share of " + who + " with a faster Muni trip");
    document.getElementById("bp-key-unsure").hidden = !cur[st.by].some(function (r, i) { var L = look(r, i); return !L.thin && L.C.kind === "unknown"; });
    document.getElementById("bp-key-low").hidden = !cur[st.by].some(function (r, i) { var L = look(r, i); return !L.thin && /\\*$/.test(areaShare(L.C, L.C.kind, r[2])) && L.C.kind === "range" && (st.area == null || st.city || L.id === st.area); });   // an area's own plan labels that area alone
    if (!map || !map.getSource("areas")) return;
    map.getSource("areas").setData(features());
    var words = labels(); map.getSource("labels").setData(words); map.getSource("plan-badges").setData(badges(words));
    map.getSource("plan-lines").setData(lines());
  }
  // the lines the money and the edits add buses to, where they run: thinner where there are many, and with one picked in the list the rest faded
  function lines() {
    var on = {}; buy.rows.forEach(function (x) { if (x.b && ROUTES[x.name]) on[x.name] = ROUTES[x.name]; });
    var f = muniRoutes.feats(on), n = Object.keys(on).length;
    f.features.forEach(function (x) { var p = x.properties, me = p.r === hot; p.w = me ? 4 : n > 20 ? 1 : n > 8 ? 1.5 : 2.5; p.e = p.w + (n > 20 && !me ? 1.2 : 2.5); p.o = hot && !me ? 0.2 : 1; });
    return f;
  }
  // each line's number, at most twice, clear of the map's words and of each other; closer in, they repeat along the line.
  // the picked line goes first, then the shortest, which have the fewest spots; every line gets one before any gets its second. Over ten lines the
  // percentages come first: only a line picked in the list, or one that serves the picked area, is sure of its number, and the others have one where
  // it stays well clear of every percentage
  function badges(words) {
    var px = function (p) { var q = map.project(p); return [q.x, q.y]; }, out = [];
    var taken = words.features.filter(function (f) { return f.properties.label; }).map(function (f) { var p = f.properties, n = p.label.split("\\n").length; return px(f.geometry.coordinates).concat([p.size * labelEms(p.label) + 2, p.size * (0.8 + 1.2 * (n - 1)) + 2]); });
    var L = buy.rows.filter(function (x) { return x.b && ROUTES[x.name]; }), crowd = L.length > 10, mine = st.area == null ? [] : viewLines(), air = 14;
    // what a line picked in the list, or serving the picked area, still keeps clear of where there's no better spot: that area's percentage and the other numbers
    var others = taken.filter(function (b, i) { return words.features.filter(function (f) { return f.properties.label; })[i].properties.id !== st.area; }), keep = function (b) { return others.indexOf(b) < 0; };
    L = L.map(function (x) {
      var s = ROUTES[x.name].s.map(function (c) { return c.map(px); });
      return { r: x.name, s: s, mine: [], sure: !crowd || x.name === hot || mine.indexOf(x.name) >= 0, long: s.reduce(function (a, c) { return a + c.slice(1).reduce(function (b, p, i) { return b + Math.hypot(p[0] - c[i][0], p[1] - c[i][1]); }, 0); }, 0) };
    }).sort(function (a, b) { return (b.r === hot) - (a.r === hot) || b.sure - a.sure || a.long - b.long; });
    (crowd ? [1] : [1, 2]).forEach(function () { L.forEach(function (x) {
      var R = ROUTES[x.r], w = Math.max(17, 8 + 7 * x.r.length) + 1, s = x.sure ? badgeSpot(x.s, w, 18, taken, x.mine, 110) || crowd && badgeSpot(x.s, w, 18, taken.filter(keep), x.mine, 110) : badgeSpot(x.s, w + air, 18 + air, taken, [[-1e4, -1e4]], 110), ll = s && map.unproject(s);
      if (s) { x.mine.push(s); out.push({ type: "Feature", properties: { r: x.r, c: R.c, t: R.t, y: R.y, o: hot && x.r !== hot ? 0.2 : 1 }, geometry: { type: "Point", coordinates: [ll.lng, ll.lat] } }); }
    }); });
    return sfMap.collection(out);
  }
  // the list fades at its foot while it has more rows
  var buys = document.getElementById("bp-buys");
  function edge() { buys.classList.toggle("cut", buys.scrollTop + buys.clientHeight < buys.scrollHeight - 4); }
  buys.addEventListener("scroll", edge);
  buys.addEventListener("click", function (e) {
    var b = e.target.closest("[data-line]"); if (!b) return;
    light(hot === b.dataset.line ? null : b.dataset.line);
    // on a phone the map is off the screen by the time the list is on it
    if (hot && innerWidth <= 900) document.querySelector(".bp-mapwrap").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  // one line lit, or none: back to all of them by its row again, the button over the list, Escape, a tap on the map off any area, or Reset
  function light(name) {
    hot = name; allLines.hidden = !hot;
    buys.querySelectorAll("[data-line]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.line === hot)); });
    paint();
  }
  allLines.addEventListener("click", function () { light(null); buys.focus({ preventScroll: true }); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && hot && !document.querySelector("wa-popover[open]")) light(null); });
  // on a phone the (i)'s words open under it: where there's no room, the page moves up first, so they never cover the count
  document.getElementById("bp-count-i").addEventListener("click", function () {
    var short = 230 - (innerHeight - this.getBoundingClientRect().bottom); if (innerWidth <= 900 && short > 0) scrollBy({ top: short, behavior: "instant" });
  }, true);
  // the stripes of an area with too few people, 16 px a side, so they meet at the tile's edges
  function stripes() {
    var n = 16, cv = document.createElement("canvas"); cv.width = cv.height = n; var g = cv.getContext("2d");
    g.fillStyle = "${STRIPE[0]}"; g.fillRect(0, 0, n, n); g.strokeStyle = "${STRIPE[1]}"; g.lineWidth = 4;
    [-n, 0, n].forEach(function (x) { g.beginPath(); g.moveTo(x - 4, n + 4); g.lineTo(x + n + 4, -4); g.stroke(); });
    return { width: n, height: n, data: g.getImageData(0, 0, n, n).data };
  }
  // the reader's choice of plan goes with them from area to area
  // the plan goes with them, and line edits made on one area's plan don't: they stay with that area. Edits made on the citywide view (all) go into any area
  function leave() { Object.keys(st.edits).forEach(function (x) { if (!st.edits[x].all) delete st.edits[x]; }); }
  function pick(id) { if (id !== was) leave(); st.area = id; badArea = null; go(); }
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
  function setTrip(t) {
    st.trip = t;
    document.querySelectorAll("[data-trip]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.trip === t)); });
  }
  var was = null;   // the area the page last showed
  var named = areaPicker(pickNamed);
  document.getElementById("bp-swap").addEventListener("click", function () { st.city = !st.city; go(); });

  // ---- Advanced: edit any line, in whichever view is open ------------------------------------------------------
  // the lines a view offers: those serving its neighborhoods
  function viewLines() {
    var hs = viewHoods(st.by, st.area, HD);
    return LINES.filter(function (l) { return hs.some(function (h) { return h in l.in; }); }).map(function (l) { return l.name; });
  }
  var lineBox = areaPicker(function (v) { st.line = v; drawAdv(); }, "line", function (v) { return viewLines().indexOf(v) >= 0; });
  function lineOf(name) { for (var i = 0; i < LINES.length; i++) if (LINES[i].name === name) return LINES[i]; return null; }
  function budgetBuses() { return allocate(plan(), st.m * 1e6).buses; }
  // whether an edit leaves a line as the budget has it
  function same(name, e) { return (e.b || 0) === (budgetBuses()[name] || 0) && !(e.k > 1); }
  // a line's setting: the reader's edit, else what the budget buys it
  function lineSet(name) {
    return st.edits[name] || { b: budgetBuses()[name] || 0, k: 1, p: 0, scope: hoodView() ? "area" : "line", stops: false };
  }
  function drawAdv() {
    var box = document.getElementById("bp-adv-body"), names = viewLines();
    // the line shown first: an edited one, so a shared link opens on its change, then the plan's first
    if (!st.line || names.indexOf(st.line) < 0) st.line = names.filter(function (x) { return st.edits[x]; })[0] || buy.rows.map(function (x) { return x.name; }).filter(function (x) { return names.indexOf(x) >= 0; })[0] || names[0];
    var name = st.line, s = lineSet(name), edited = Object.keys(st.edits).length;
    lineBox.show(name);
    // the slider stays the same element while the line does, so a drag on it goes on
    if (box.dataset.line !== name) {
      box.dataset.line = name;
      box.innerHTML = '<div class="bp-row"><label for="bp-b">Buses added</label><span class="bp-val" id="bp-b-v"></span></div><input type="range" id="bp-b" min="0" max="' + Math.floor(2 * PRICE[name].peak) + '" step="1"><p class="bp-adv-n" id="bp-adv-n" aria-hidden="true"></p><button class="bp-reset" type="button" id="bp-reseed"></button>';
      document.getElementById("bp-b").addEventListener("input", function (e) {
        var t = Date.now(); if (!held && !(edit.line === name && t - edit.at < 1000)) step = true;   // a drag, or a run of key presses, is one step back
        held = true; edit = { line: name, at: t };
        var x = Object.assign({}, lineSet(name), { b: +e.target.value, all: st.area == null });
        if (same(name, x)) delete st.edits[name]; else st.edits[name] = x;
        update();
      });
      document.getElementById("bp-reseed").addEventListener("click", function () { st.edits = {}; go(); });
      document.getElementById("bp-b").addEventListener("change", function () { held = false; });
    }
    var bar = document.getElementById("bp-b"), undo = document.getElementById("bp-reseed");
    if (+bar.value !== (s.b || 0)) bar.value = s.b || 0;
    document.getElementById("bp-b-v").textContent = "+" + (s.b || 0);
    document.getElementById("bp-adv-n").textContent = advSaid;
    undo.hidden = !edited; undo.textContent = "Undo " + edited + " line edit" + (edited > 1 ? "s" : "");
  }

  // ---- the address: ?m=50&by=district&area=5&adv=1&e=8.12.1.0.a.0,9R.0.1.30.l.0&line=8&lat=&lng=&z= (each edit
  // line.buses.service.faster.scope.stops, and .all for one made citywide; the map's view once moved, sfMap.viewTo and keepView) -----
  function query() {
    var q = [];
    if (st.trip !== "w") q.push("trip=" + st.trip);
    if (st.by !== "hood") q.push("by=" + st.by);
    if (st.area != null) q.push("area=" + encodeURIComponent(st.area));
    if (st.area != null && st.city) q.push("plan=city");
    if (st.adv) q.push("adv=1");
    if (hasEdits()) {
      var e = Object.keys(st.edits).sort().map(function (id) { var s = st.edits[id]; return [encodeURIComponent(id), s.b || 0, s.k, s.p, s.scope === "line" ? "l" : "a", s.stops ? 1 : 0].concat(st.area != null && s.all ? ["all"] : []).join("."); });
      q.push("e=" + e.join(","));
    }
    if (map) sfMap.viewTo(new URLSearchParams(), map).forEach(function (v, k) { q.push(k + "=" + v); });
    // the budget is always named, but for the page as it opens: older links left $0 out (readUrl)
    if (q.length || st.m !== ${OPEN}) q.unshift("m=" + st.m);
    return q.length ? "?" + q.join("&") : "";
  }
  // a change of trips, area or plan is a step the browser's Back undoes; the budget, line edits and the map's view aren't
  var advSaid = "", step = false, held = false, edit = { line: null, at: 0 };   // held: the line slider is being moved; edit: the last line edited, and when
  function go() { step = true; update(); }
  function saveUrl() {
    var q = query();
    if (q !== location.search) history[step ? "pushState" : "replaceState"](null, "", location.pathname + q);
    step = false;
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: q }));
  }
  // what Back and Forward change: the trips, the area and its plan
  function readView(q) {
    st.trip = q.get("trip") === "h" ? "h" : "w"; st.by = q.get("by") === "district" ? "district" : "hood"; st.area = badArea = null;
    var a = q.get("area"); if (a) { if (indexOf(st.by, a) >= 0) st.area = a; else badArea = a.slice(0, 40); }
    if (st.area != null) st.city = q.get("plan") === "city";
  }
  addEventListener("popstate", function () {
    var q = new URLSearchParams(location.search), a; readView(q); a = st.area; setTrip(st.trip); setBy(st.by); st.area = a;
    readEdits(q); held = false; edit = { line: null, at: 0 }; adv.open = st.adv; update();
  });
  (function readUrl() {
    var q = new URLSearchParams(location.search), m = parseFloat(q.get("m"));
    if (isFinite(m)) st.m = Math.max(0, Math.min(${MAX / 1e6}, Math.round(m * 2) / 2));
    // a link from before the page opened on $${OPEN} million: with no budget named it meant $0
    else if (["trip", "by", "area", "adv", "e", "line", "lat"].some(function (k) { return q.has(k); })) st.m = 0;
    readView(q);
    readEdits(q);
  })();
  function readEdits(q) {
    st.adv = q.get("adv") === "1"; st.edits = {};
    if (q.get("e")) q.get("e").split(",").forEach(function (x) {
      var p = x.split("."); if (p.length < 6) return;
      var name = decodeURIComponent(p[0]); if (!lineOf(name)) return;   // no line, or one with no price, such as a train, which an older link may still name
      var e = { b: +p[1] || 0, k: +p[2] || 1, p: 0, scope: p[4] === "l" ? "line" : "area", stops: false, all: st.area == null || p[6] === "all" };
      // an older link may carry a faster ride or fewer stops, which the page no longer offers: the rest of the edit stands, and one with nothing else is dropped
      if ((+p[3] > 0 || p[5] === "1") && (!e.b && !(e.k > 1) || same(name, e))) return;
      st.edits[name] = e;
    });
  }

  // ---- wiring --------------------------------------------------------------------------------------------------
  slider.addEventListener("input", function () { st.m = STOPS[+slider.value]; update(); });
  document.getElementById("bp-ticks").addEventListener("click", function (e) {
    // marks can sit closer than a finger is wide, so a click or tap takes the nearest one, and the last one's number takes what isn't right on another mark; a key takes the one it's on
    var b = e.target.closest("[data-m]"), off = function (x) { var r = x.getBoundingClientRect(); return x.className === "end" && e.clientX > r.left ? 3.5 : Math.abs(r.left + r.width / 2 - e.clientX); };
    if (e.detail) b = Array.prototype.slice.call(this.querySelectorAll("[data-m]")).sort(function (x, y) { return off(x) - off(y); }).filter(function (x) { return off(x) <= 22; })[0];
    if (!b) return;
    st.m = +b.dataset.m; update();
    var again = document.querySelector('#bp-ticks [data-m="' + st.m + '"]'); if (again) again.focus({ preventScroll: true });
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
      leave(); setBy(b.dataset.by); go();
    });
  });
  document.querySelectorAll("[data-trip]").forEach(function (b) {
    b.setAttribute("aria-pressed", String(b.dataset.trip === st.trip));
    b.addEventListener("click", function () {
      if (st.trip === b.dataset.trip) return;
      setTrip(b.dataset.trip); go();
    });
  });
  var adv = document.getElementById("bp-adv"); adv.open = st.adv;
  // Reset: the page as it opens, the budget, trips, area and line edits too
  function reset() {
    st = fresh(); badArea = null; hot = null; adv.open = false;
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
    map.addSource("plan-lines", { type: "geojson", data: lines() });
    var words = labels(); map.addSource("labels", { type: "geojson", data: words }); map.addSource("plan-badges", { type: "geojson", data: badges(words) });
    map.addLayer({ id: "areas", type: "fill", source: "areas", paint: { "fill-color": ["get", "fill"], "fill-opacity": 0.9 } });
    map.addImage("few", stripes(), { pixelRatio: 2 });
    map.addLayer({ id: "few", type: "fill", source: "areas", filter: ["==", ["get", "few"], 1], paint: { "fill-pattern": "few" } });
    map.addLayer({ id: "edges", type: "line", source: "areas", paint: { "line-color": "#ffffff", "line-width": 1 } });
    // an area we don't know about has the gray edge its key entry has, so it isn't a hole in the map
    map.addLayer({ id: "unsure", type: "line", source: "areas", filter: ["==", ["get", "unsure"], 1], paint: { "line-color": "#9aa5b1", "line-width": 1.5 } });
    map.addLayer({ id: "sel", type: "line", source: "areas", filter: ["==", ["get", "sel"], 1], paint: { "line-color": "#15181c", "line-width": 3 } });
    map.addLayer({ id: "plan-edge", type: "line", source: "plan-lines", layout: { "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": ["get", "e"], "line-opacity": ["get", "o"] } });
    muniRoutes.add(map, "plan-lines", undefined, { width: ["get", "w"], opacity: ["get", "o"] }); muniRoutes.badges(map, "plan-lines", undefined, { spacing: 160, opacity: ["get", "o"] });
    map.setLayerZoomRange("route-badges", 12, 24);
    map.addLayer({ id: "city-badges", type: "symbol", source: "plan-badges", maxzoom: 12, layout: { "icon-image": ["concat", "mb|", ["get", "r"], "|", ["get", "c"], "|", ["get", "t"], "|", ["to-string", ["get", "y"]]], "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-padding": 0 }, paint: { "icon-opacity": ["get", "o"] } });
    var text = { "text-field": ["get", "label"], "text-size": ["get", "size"], "text-padding": 0, "text-font": ["Noto Sans Bold"] };
    map.addLayer({ id: "labels", type: "symbol", source: "labels", filter: ["!=", ["get", "sel"], 1], layout: Object.assign({ "text-allow-overlap": true }, text),
      paint: { "text-color": ["get", "ink"], "text-halo-color": ["get", "halo"], "text-halo-width": 1.5 } });
    // the picked area's percent is placed before the others, never dropped for one, and has a halo
    map.addLayer({ id: "label-sel", type: "symbol", source: "labels", filter: ["==", ["get", "sel"], 1], layout: Object.assign({}, text, { "text-allow-overlap": true }),
      paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    map.on("click", "areas", function (e) { var f = e.features && e.features[0]; if (f) pick(f.properties.id === st.area ? null : f.properties.id); });
    map.on("click", function (e) { if (hot && !map.queryRenderedFeatures(e.point, { layers: ["areas"] }).length) light(null); });
    map.on("zoomend", paint); map.on("resize", function () { spots = {}; paint(); });
    map.on("mouseenter", "areas", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "areas", function () { map.getCanvas().style.cursor = ""; });
  });
})();
</script>`;
  return page({
    title: draftTitle("Estimated Faster Muni Trips by Budget"),
    description: "Choose how much to spend on Muni a year and see how many San Francisco commuters would have a faster Muni trip, by neighborhood or district.",
    path,
    body,
    dataUpdated,
    about: { href: `${path}/about/`, label: "About the data" },
  });
}

/** Each neighborhood's trip data as a .js file the page loads by script tag when Advanced opens on it, and what each area's own plan does for the
 * others, loaded when that area is picked. */
export function pages() {
  const plans = ["hood", "district"].flatMap((by) => Object.entries(SPLIT.later[by]).map(([id, parts]) => ({
    path: `${path}/plan-${by}-${id}.js`, file: `${path.slice(1)}/plan-${by}-${id}.js`, sitemap: false,
    html: `window.AP_PLAN = window.AP_PLAN || {}; window.AP_PLAN[${JSON.stringify(`${by}-${id}`)}] = ${JSON.stringify(parts)};\n`,
  })));
  return plans.concat(AREAS.map((a) => ({
    path: `${path}/${a.slug}.js`, file: `${path.slice(1)}/${a.slug}.js`, sitemap: false,
    html: `window.AP_DATA = window.AP_DATA || {}; window.AP_DATA[${JSON.stringify(a.slug)}] = ${readArea(a.slug)};\n`,
  })));
}
