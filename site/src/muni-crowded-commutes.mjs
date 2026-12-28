// "Who has crowded commutes": the Muni dashboard's neighborhood bubble map in its Crowding section, after "Crowded
// routes during rush hours", and the Muni planner's crowded-commute figure. Bryan, 2026-12-06: a map with one bubble
// per neighborhood, sized by the people who rely on transit for their commute today and shaded by the share of their
// commute trips that are crowded (standing room or fuller on any leg), with an AM/PM peak picker, that "uses our
// routing that's weighted by where people live and mode share they choose".
//
// The data is site/data/muni-crowded-commutes.json, built by tools/muni/crowded-commutes.py (its docstring says how):
// the convenience map's routed Muni itineraries for LODES SF-to-SF commutes, weighted by each home tract's ACS transit
// commute share, each bus leg joined to the crowding map's stretches (site/data/muni-peak.json) by line, direction and
// peak. Small enough (about 6 kB) to go inside the page, so the board's frame, which can't fetch, draws it too.
//
// The bubbles take the crowding map's ramp (src/muni-peak-maps.mjs CROWD_COLORS, viridis sampled at six steps), so
// one shade means one level of crowding across the section; lightness carries the order and no step is red. Each
// bubble prints its own share. The title sits on the map (src/maplibre.mjs .map-title), as the site's maps do.
//
// School bell views (Bryan approved, from a supervisor's review of the white paper's Part 1: "Add school trips at bell
// times to the crowding analysis and name the 29 and 14R as routes to report on"). Two more picker choices, morning
// and afternoon bell, count SFUSD high schoolers' Muni trips to school instead of commutes, with crowding read in
// SFUSD's bell windows on school days (tools/muni/muni-ewt/school_bells.py). Under the map, a readout gives the 29 and
// the 14R's crowded trips a day at the bells against the weekday peaks (site/data/muni-peak.json "routes"), counts
// first. The readings count everyone on board, and one line under the readout says so.

import fs from "node:fs";
import nodePath from "node:path";
import { CDN, JS_SRI, CSS_SRI, inlineJson } from "./maplibre.mjs";
import { CROWD_COLORS, PEAKS, PEAK_DEFAULT, peak } from "./muni-peak-maps.mjs";
import { dataPath } from "./muni-story-data.mjs";

const AREAS = nodePath.join(import.meta.dirname, "..", "data", "muni-area-planner");
/** The file, read per call so a dev server shows a rebuilt one on reload. */
export const crowdedCommutes = () => JSON.parse(fs.readFileSync(dataPath("muni-crowded-commutes.json"), "utf8"));
/** The shade steps' lower edges (shares): under 20%, then every ten points to 60% and over. */
export const CUTS = [0.2, 0.3, 0.4, 0.5, 0.6];
/** A neighborhood with fewer transit commuters than this is grey: its share rests on a handful of people. */
export const FEW = 100;
/** A neighborhood whose riders' ride minutes, every mode, are under this share on a bus stretch with a crowding figure
 * is grey too: it mostly rides the F, cable cars or BART, which send no readings, or its lines send too few (Treasure Island's 25) for a
 * share to mean anything. */
export const MIN_COVER = 0.5;
/** A neighborhood where under this share of its riders (or high schoolers) have a Muni trip of their own routed, Muni
 * being too slow against the drive for the rest, is grey on every measure: the rest take their tract's average, so its
 * figure rests on too few of its own trips (tools/muni/crowded-commutes.py ROUTED_FLOOR, the same number). */
export const ROUTED_FLOOR = 0.3;
/** A supervisor district has no routed floor: even the lowest, District 10's commuters at 25% routed, has some 900 trips of
 * its own, enough for a figure (Bryan, 2026-12-14, approving "Show D10's figure" on the district bubble maps). The floor
 * stays on neighborhoods and schools, where a quarter of a few hundred riders is too few. */
export const routedFloor = (level) => (level === "district" ? 0 : ROUTED_FLOOR);
/** A census tract with fewer routed riders than this shows "too few riders" on every commute measure, and one with fewer
 * commuters on the Muni-and-walking measure (tools/muni/crowded-commutes.py TRACT_FLOOR, the same number). Bryan,
 * 2026-12-14: "do all equity analyses by the smallest geographic area reasonable and compare across this unit". A
 * tract's figures are its own routed commutes', so it has no routed-share floor: the count is the floor. */
export const TRACT_FLOOR = 30;

/** Douglas-Peucker on one ring, as the Muni planner thins the same outlines (src/pages/transportation-muni-area-planner.mjs). */
function thin(ring, tol) {
  const keep = new Uint8Array(ring.length); keep[0] = keep[ring.length - 1] = 1;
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
/** The 41 Analysis Neighborhoods' outlines the bubbles count in: the Muni planner's own area files (the same areas
 * tools/muni/crowded-commutes.py assigns each block group to), thinned to about 60 ft so they go inside the page. */
// The planner's neighborhoods, [{ name, slug, ... }], parsed once for as long as budget.json is the same file: the crowded
// trips map asks for all 41 outlines by name, and parsing the file for each took seconds of every build. The dev server
// keeps this module loaded, so a newer budget.json is read again.
let hoodsRead = null;
function hoodList() {
  const f = nodePath.join(AREAS, "budget.json"), at = fs.statSync(f).mtimeMs;
  if (hoodsRead?.at !== at) hoodsRead = { at, hoods: JSON.parse(fs.readFileSync(f, "utf8")).hoods };
  return hoodsRead.hoods;
}
// Each area file's outline, read and thinned once for as long as the file is the same (most are 100 KB to 1 MB, and the
// crowded trips figures ask for all 41 several times a build). Callers get their own copy.
const outlinesRead = new Map();
function outlineOf(slug) {
  const f = nodePath.join(AREAS, `${slug}.json`), at = fs.statSync(f).mtimeMs;
  if (outlinesRead.get(slug)?.at !== at) {
    outlinesRead.set(slug, { at, rings: JSON.parse(fs.readFileSync(f, "utf8")).outline
      .map((r) => thin(r, 0.0002).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)])) });
  }
  return structuredClone(outlinesRead.get(slug).rings);
}
/** One neighborhood's outline rings by its name, thinned as hoodOutlines() thins them; [] for a name the planner lacks. */
export function hoodOutline(name) {
  const h = hoodList().find((x) => x.name === name);
  return h ? outlineOf(h.slug) : [];
}

export const hoodOutlines = () => hoodList().flatMap((h) => outlineOf(h.slug));

const TRACTS = {};
/** The 241 census tracts (2020) as [{ id: GEOID, polys }], polys a MultiPolygon's coordinates, from the How Residents
 * Travel page's own tract outlines (site/data/neighborhood-travel.json outline, src/maplibre.mjs encodeRuns at 1e-5
 * degrees), thinned to `tol` degrees, outer rings wound clockwise and holes counter-clockwise (as d3-geo draws them),
 * and the Farallones left out (west of -122.6). */
export function tractShapes(tol = 0.0003) {
  if (TRACTS[tol]) return TRACTS[tol];
  const D = JSON.parse(fs.readFileSync(nodePath.join(import.meta.dirname, "..", "data", "neighborhood-travel.json"), "utf8"));
  const O = D.outline, runs = [];
  let x = 0, y = 0, k = 0;
  for (const n of O.n) { const run = []; for (let i = 0; i < n; i++, k += 2) { x += O.d[k]; y += O.d[k + 1]; run.push([x / 1e5, y / 1e5]); } runs.push(run); }
  const area = (r) => r.reduce((s, p, i) => (i ? s + r[i - 1][0] * p[1] - p[0] * r[i - 1][1] : 0), 0) / 2;
  const wind = (r, cw) => ((area(r) > 0) === cw ? r.slice().reverse() : r);
  const ring = (r) => thin(r, tol).map(([a, b]) => [+a.toFixed(4), +b.toFixed(4)]);
  let at = 0;
  return (TRACTS[tol] = D.geoid.map((id, i) => {
    const polys = [];
    for (const nr of O.shape[i]) {
      const rs = runs.slice(at, at + nr); at += nr;
      if (!rs[0].every(([lon]) => lon > -122.6)) continue;
      const out = ring(rs[0]);
      if (out.length < 4 || Math.abs(area(out)) < 1e-8) continue;
      polys.push([wind(out, true), ...rs.slice(1).map(ring).filter((r) => r.length >= 4 && Math.abs(area(r)) > 1e-8).map((r) => wind(r, false))]);
    }
    return { id, polys };
  }));
}

const HOODS = {};
/** The same 41 outlines one neighborhood at a time, [{ name, rings }], thinned to `tol` degrees (hoodOutlines()'s
 * 0.0002, about 60 ft, by default), each ring wound clockwise (as d3-geo draws a polygon's inside) and degenerate
 * slivers dropped, for the overview's small maps and their flow map. */
export function hoodShapes(tol = 0.0002) {
  if (HOODS[tol]) return HOODS[tol];
  const B = JSON.parse(fs.readFileSync(nodePath.join(AREAS, "budget.json"), "utf8"));
  const area = (r) => r.reduce((s, p, i) => (i ? s + r[i - 1][0] * p[1] - p[0] * r[i - 1][1] : 0), 0) / 2;
  return (HOODS[tol] = B.hoods.map((h) => ({
    name: h.name,
    rings: JSON.parse(fs.readFileSync(nodePath.join(AREAS, `${h.slug}.json`), "utf8")).outline
      .map((r) => thin(r, tol).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]))
      .filter((r) => r.length >= 4 && Math.abs(area(r)) > 1e-7)
      .map((r) => (area(r) > 0 ? r.slice().reverse() : r)),
  })));
}

const fmt = (n) => Math.round(n).toLocaleString("en-US");
const pc = (v) => Math.round(100 * v);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const day = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
/** The readings' weekdays: "the same readings as the map above" when the crowding map reads the same window (one place
 * per fact), else this file's own span, since the daily refresh moves the crowding map's window and not this file's. */
function readings(D) {
  const P = peak().crowd;
  if (P.first === D.crowd.first && P.last === D.crowd.last) return "from the same readings as the map above";
  return `from readings on ${D.crowd.days} weekdays, ${day(D.crowd.first)} to ${day(D.crowd.last)} ${D.crowd.last.slice(0, 4)}`;
}
const RUSH_SRC = "https://www.sfmta.com/media/43785/download";
const HHMM = (s) => { const h = +s.slice(0, 2), m = s.slice(3); return `${h > 12 ? h - 12 : h}${m === "00" ? "" : ":" + m}`; };
const ampm = (s) => (+s.slice(0, 2) < 12 ? "am" : "pm");
/** A bell window as words, "7:55 to 9:30am", from muni-peak.json's bell windows (Monday's, and Wednesday's if it differs). */
function bellHours(w) {
  const span = ([a, b]) => `${HHMM(a)}${ampm(a) === ampm(b) ? "" : ampm(a)} to ${HHMM(b)}${ampm(b)}`;
  return span(w.Monday) + (w.Wednesday.join() === w.Monday.join() ? "" : ` (Wednesdays ${span(w.Wednesday)})`);
}
/** The picker's choices: SFMTA's two weekday peaks, then SFUSD's two school bell windows. */
export const TIMES = () => {
  const B = peak().bell;
  return [...PEAKS, { id: "bell_am", label: "School AM", hours: bellHours(B.windows.bell_am), bell: true },
    { id: "bell_pm", label: "School PM", hours: bellHours(B.windows.bell_pm), bell: true }];
};
/** The lines the readout names, from a supervisor's note that the 29 "is often extremely packed" with students and
 * the 14R passes District 11 stops full. */
export const NAMED = [["29", "29 Sunset"], ["14R", "14R Mission Rapid"]];

/** One peak's citywide line, the count first and the share smaller (Bryan, 2026-10-08: counts of people first). */
const cityLine = (C, p, def = PEAK_DEFAULT) => `<span class="pk" data-pk="${p.id}"${p.id === def ? "" : " hidden"}>${p.bell
  ? `<b>${fmt(C[p.id][0])}</b> of ${fmt(C.students)} high schoolers with a Muni trip to school would ride a standing-room bus`
  : `<b>${fmt(C[p.id][0])}</b> of ${fmt(C.riders)} transit commuters citywide ride a standing-room bus`} <small>${pc(C[p.id][1])}%</small></span>`;

/** One cell of the readout: crowded trips a day of trips a day, the share smaller. */
const cell = (v) => `<span class="n"><b>${fmt(v[0] / v[2])}</b> of ${fmt(v[1] / v[2])}</span> <small>${pc(v[0] / v[1])}%</small>`;
/** The readout under the map: the named lines' crowded trips a day at the school bells and at the weekday peaks. */
export function namedLines(P = peak()) {
  const T = TIMES(), order = ["bell_am", "bell_pm", "am", "pm"], by = Object.fromEntries(T.map((t) => [t.id, t]));
  // the header gives each window's usual hours; the Wednesday early release is in the note under the table
  const head = order.map((k) => `<th scope="col">${by[k].label}<small>${by[k].hours.replace(/ \(Wednesdays .*\)$/, "")}</small></th>`).join("");
  const rows = NAMED.map(([ln, name]) => {
    const r = P.routes[ln];
    return r ? `<tr data-line="${ln}"><th scope="row">${name}</th>${order.map((k) => `<td data-pk="${k}">${cell(r[k])}</td>`).join("")}</tr>` : "";
  }).join("");
  const B = P.bell;
  return `<div class="mu-cc-lines"><table>
<caption>Standing-room trips a day on the 29 and 14R</caption>
<thead><tr><th scope="col">Line</th>${head}</tr></thead>
<tbody>${rows}</tbody></table>
<p class="key-line">A trip counts as standing room when the bus is at standing room or fuller in at least 1 in 10 of its readings in that window. The morning bell window runs from 45 minutes before the first <a href="${B.source}">SFUSD middle or high school</a> start bell to the last, and the afternoon one from the first end bell to 45 minutes after the last (${by.bell_pm.hours.includes("Wednesdays") ? by.bell_pm.hours.replace(/^.*\(Wednesdays (.*)\)$/, "$1 on Wednesdays") : "the same every day"}). Every column counts the same ${B.days} <a href="${B.calendar}">school days</a>. The readings count everyone on board, so they can't tell students from other riders.</p>
</div>`;
}

/** The figure's sources, for the dashboard's cite list under it. */
export const SOURCES = [
  '<a href="https://lehd.ces.census.gov/data/">Census LODES 2023, SF-to-SF commuters by home block group</a>',
  '<a href="https://censusreporter.org/tables/B08301/">ACS 2020-24, B08301 means of transportation to work, by tract</a>',
  '<a href="https://511.org/open-data/transit">511 SF Bay historic stop observations</a>',
  '<a href="https://www.sfmta.com/reports/gtfs-transit-data">SFMTA GTFS schedule</a>, routed with Conveyal R5',
];

/** The figure's views, one component, since an embedded map runs the full map's code (Bryan, 2026-12-07).
 * "all", the Muni page's: both rush hours and both school bells, PM first, with the 29 and 14R readout under it.
 * "school", the school trips map a doc embeds (Bryan, at the commute map's heading: "Can we add a similar map for
 * school trips?"): the two bell windows only, the morning bell first; the readout stays with the commute map. */
export const VIEWS = { all: { times: null, def: PEAK_DEFAULT, lines: true }, school: { times: ["bell_am", "bell_pm"], def: "bell_am", lines: false } };

/** The figure: picker and key above, the map with the citywide figure on it, a caption under it. The page puts the
 * section heading above it (Bryan, 2026-12-07: "Make sure there's a title before this chart"). */
export function crowdedCommutesMap(D = crowdedCommutes(), { view = "all" } = {}) {
  const V = VIEWS[view];
  if (!V) throw new Error(`no crowded commutes view "${view}"`);
  const PEAK_DEFAULT = V.def;
  const TM = TIMES().filter((p) => !V.times || V.times.includes(p.id));
  const labels = [`Under ${pc(CUTS[0])}%`, ...CUTS.map((c, i) => (i + 1 < CUTS.length ? `${pc(c)} to ${pc(CUTS[i + 1])}%` : `${pc(c)}%+`))];
  const key = `<p class="mu-peak-key">${labels.map((l, i) => `<span><i class="dot" style="background:${CROWD_COLORS[i]}"></i>${l}</span>`).join("")}</p>`;
  const picker = `<div class="seg mu-peak-pick" role="group" aria-label="${V.times ? "Morning or afternoon school bell" : "Rush hour or school bell"}">${TM.map((p) =>
    `<button type="button" data-pk="${p.id}" aria-pressed="${p.id === PEAK_DEFAULT}">${p.label}</button>`).join("")}</div>`;
  const vis = (p) => `class="pk" data-pk="${p.id}"${p.id === PEAK_DEFAULT ? "" : " hidden"}`;
  const sch = D.school;
  if (!sch) throw new Error("muni-crowded-commutes.json has no school trips: run tools/muni/crowded-commutes.py with --high-schools");
  const B = sch.bell;   // the bubbles' own school days, not the daily-refreshed readout's
  // the caption: the peaks share one, with only its hours switching, so its readings' weekdays are written once (the
  // daily refresh can move the crowding map's window past this file's); the bells' name who they count
  const rush = TM.filter((p) => !p.bell), on = rush.some((p) => p.id === PEAK_DEFAULT);
  const cap = (rush.length ? `<span class="pk" data-pk="${rush.map((p) => p.id).join(" ")}"${on ? "" : " hidden"}>Each bubble is a neighborhood, sized by its residents who commute by transit and shaded by the share whose commute rides a bus at standing room or fuller at rush hour (<a href="${RUSH_SRC}">${rush.map((p) => `<span ${vis(p)}>${p.hours}</span>`).join("")}</a>), ${readings(D)}. We route each commute on Muni, BART and Caltrain timetables and take the trip home on the same lines.</span>` : "")
    + TM.filter((p) => p.bell).map((p) => `<span ${vis(p)}>Each bubble is a neighborhood, sized by its SFUSD high schoolers with a Muni trip to school within twice the drive (${fmt(D.city.students)} of ${fmt(sch.placed)} citywide) and shaded by the share whose trip rides a bus at standing room or fuller, ${p.hours} on ${B.days} school days, ${day(B.first)} to ${day(B.last)}. We route each student to their own school by home ZIP (<a href="https://www.sfusd.edu/">SFUSD</a> 2025-26) and take the trip home on the same lines.</span>`).join("");
  // bubble sizes: the school view scales its students' bubbles so its busiest neighborhood is as wide as the commute
  // map's, and prints the share on bubbles down to the same width (400 commuters there)
  const most = (k) => Math.max(...D.hoods.map((h) => h[k] || 0));
  const rk = view === "school" ? +Math.sqrt(most("riders") / most("students")).toFixed(3) : 1;
  const data = { cuts: CUTS, colors: CROWD_COLORS, few: FEW, cover: MIN_COVER, routed: ROUTED_FLOOR, rk, lab: Math.round(400 / (rk * rk)),
    hoods: D.hoods.filter((h) => h.at && (h.riders > 0 || h.students > 0)).map((h) => [h.name, h.at, h.riders, h.am, h.pm, h.cover, h.students || 0, h.bell_am || [0, null], h.bell_pm || [0, null], h.scover, h.routed, h.srouted]), outlines: hoodOutlines() };

  return `<figure class="muni-fig mu-cc" data-pk="${PEAK_DEFAULT}" data-default="${PEAK_DEFAULT}">
<div class="mu-peak-top">${picker}${key}</div>
<div class="mu-cc-wrap">
<div class="map-title mu-cc-title"><p>${TM.map((p) => cityLine(D.city, p, PEAK_DEFAULT)).join("")}</p></div>
<div class="mu-cc-map glmap" role="img" aria-label="Map of San Francisco's neighborhoods: a bubble for each, sized by ${V.times ? "its SFUSD high schoolers with a Muni trip to school" : "its residents who commute by transit, or its high schoolers at the school bell,"} and shaded by the share whose trip has a bus at standing room or fuller"></div>
</div>
<figcaption class="key-line">${cap}</figcaption>
${V.lines ? namedLines() : ""}
<script type="application/json" id="mu-cc-data">${inlineJson(data)}</script>
</figure>`;
}

export const CROWDED_COMMUTES_CSS = `<style>
.mu-cc-wrap { position: relative; }
.mu-cc-map { height: 620px; border: 1px solid var(--rule); }
.mu-cc .mu-peak-key i.dot { width: 11px; height: 11px; border-radius: 50%; }
.mu-cc .map-title { right: 52px; }
.mu-cc .map-title h4 { font: 700 21px/1.15 Archivo, system-ui, sans-serif; margin: 0; text-shadow: 0 0 2px #fff, 0 0 3px #fff, 0 0 5px #fff, 0 0 8px #fff, 0 0 12px rgba(255,255,255,0.9); scroll-margin-top: 56px; }
.mu-cc .map-title p b { font-weight: 700; }
.mu-cc .map-title p small { font-size: 12px; color: var(--muted); margin-left: 3px; }
.mu-cc-lines { margin: 10px 0 0; }
.mu-cc-lines table { border-collapse: collapse; width: 100%; font-size: 0.88rem; font-variant-numeric: tabular-nums; }
.mu-cc-lines caption { text-align: left; font-weight: 700; margin: 0 0 4px; }
.mu-cc-lines th, .mu-cc-lines td { text-align: right; padding: 4px 6px; border-bottom: 1px solid var(--rule); vertical-align: bottom; }
.mu-cc-lines th:first-child { text-align: left; }
.mu-cc-lines thead th { font-weight: 600; font-size: 0.8rem; }
.mu-cc-lines thead th small { display: block; font-weight: 400; color: var(--muted); }
.mu-cc-lines td small { display: block; color: var(--muted); margin: 0; }
.mu-cc-lines td .n { white-space: nowrap; }
.mu-cc[data-pk] .mu-cc-lines td.on { background: rgba(66, 105, 208, 0.08); }
.mu-cc .seg { flex-wrap: wrap; }
@media (max-width: 760px) { .mu-cc-map { height: 440px; } .mu-cc .map-title { right: 8px; } .mu-cc .map-title h4 { font-size: 17px; } .mu-cc-lines th, .mu-cc-lines td { padding: 4px 2px; } .mu-cc-lines table { font-size: 0.8rem; } .mu-cc-lines td small { display: block; margin: 0; }
  .mu-cc-lines thead th small { display: none; } .mu-cc .map-title { right: 8px; } .mu-cc .map-title h4 { font-size: 17px; }
  /* on a phone the map's buttons go to its bottom right, clear of the title, as on the comfort map */
  .mu-cc .maplibregl-ctrl-top-right { top: auto; bottom: 26px; } }
</style>`;

/** Draws the map when it nears the screen, and runs its peak picker (?commute=am in the address; PM, the default, is left out). */
export const CROWDED_COMMUTES_SCRIPT = `<script>
(function () {
  var fig = document.querySelector("figure.mu-cc");
  if (!fig) return;
  var D = JSON.parse(document.getElementById("mu-cc-data").textContent);
  // the view's own default window (src/muni-crowded-commutes.mjs VIEWS): PM on the Muni page, the morning bell on the school map
  var DEF = fig.getAttribute("data-default") || "${PEAK_DEFAULT}", RK = D.rk || 1, LAB = D.lab || 400;
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var fmt = function (n) { return Math.round(n).toLocaleString("en-US"); };
  var HOURS = ${JSON.stringify(Object.fromEntries(TIMES().map((p) => [p.id, p.hours])))};
  var bin = function (v) { var k = 0; while (k < D.cuts.length && v >= D.cuts[k]) k++; return k; };
  function features(pk) {
    return { type: "FeatureCollection", features: D.hoods.map(function (h) {
      var bell = pk.indexOf("bell") === 0, n = bell ? h[6] : h[2], f = { am: h[3], pm: h[4], bell_am: h[7], bell_pm: h[8] }[pk];
      var unrouted = !((bell ? h[11] : h[10]) >= D.routed), thin = unrouted || !((bell ? h[9] : h[5]) >= D.cover), few = n < D.few || f[1] == null || thin, k = few ? -1 : bin(f[1]);
      return { type: "Feature", geometry: { type: "Point", coordinates: h[1] },
        properties: { name: h[0], n: n, c: f[0], s: f[1] == null ? -1 : f[1], few: few ? 1 : 0, thin: thin ? 1 : 0, unrouted: unrouted ? 1 : 0,
          fill: few ? "#d6dde4" : D.colors[k], ink: k >= 3 ? "#ffffff" : "#15181c", label: few ? "" : Math.round(100 * f[1]) + "%" } };
    }) };
  }
  function lib() {
    if (window.maplibregl) return Promise.resolve();
    return new Promise(function (ok, no) {
      if (!document.querySelector('link[href$="maplibre-gl.css"]')) {
        var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "${CDN}/maplibre-gl.css"; l.integrity = "${CSS_SRI}"; l.crossOrigin = "anonymous"; document.head.appendChild(l);
      }
      var s = document.querySelector('script[src$="maplibre-gl.js"]');
      if (!s) { s = document.createElement("script"); s.src = "${CDN}/maplibre-gl.js"; s.integrity = "${JS_SRI}"; s.crossOrigin = "anonymous"; document.head.appendChild(s); }
      s.addEventListener("load", function () { ok(); });
      s.addEventListener("error", no);
      var t = setInterval(function () { if (window.maplibregl) { clearInterval(t); ok(); } }, 200);
    });
  }
  var map = null, pop = null;
  function draw() {
    var el = fig.querySelector(".mu-cc-map");
    if (!window.sfMap) { el.textContent = "The map didn't load."; return; }
    var lons = D.hoods.map(function (h) { return h[1][0]; }), lats = D.hoods.map(function (h) { return h[1][1]; });
    var bounds = [[Math.min.apply(null, lons) - 0.01, Math.min.apply(null, lats) - 0.01], [Math.max.apply(null, lons) + 0.01, Math.max.apply(null, lats) + 0.01]];
    // a thin margin, and room on top for the one-line citywide figure, so the city fills the frame (Bryan, 2026-12-07:
    // "Map should zoom in more by default")
    var pad = function () { var p = el.clientWidth < 500 ? 10 : 18; return { top: p + (el.clientWidth < 500 ? 40 : 24), bottom: p, left: p, right: p }; };
    map = sfMap.create(el, { bounds: bounds, padding: pad });
    if (!map) return;
    pop = new maplibregl.Popup({ focusAfterOpen: false, maxWidth: "260px" });
    var R = ["interpolate", ["linear"], ["zoom"], 10, ["*", 0.3 * RK, ["sqrt", ["get", "n"]]], 14, ["*", 1.3 * RK, ["sqrt", ["get", "n"]]]];
    map.on("load", function () {
      // each neighborhood's outline, thin and grey under the bubbles (Bryan, 2026-12-07: "outline the neighborhood
      // boundaries around each bubble")
      map.addSource("cc-hood", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: D.outlines } } });
      map.addLayer({ id: "cc-hood", type: "line", source: "cc-hood", paint: { "line-color": "#8a929c", "line-width": 1, "line-opacity": 0.7 } }, sfMap.under(map));
      map.addSource("cc", { type: "geojson", data: features(fig.getAttribute("data-pk")) });
      map.addLayer({ id: "cc", type: "circle", source: "cc", layout: { "circle-sort-key": ["-", 0, ["get", "n"]] },
        paint: { "circle-radius": R, "circle-color": ["get", "fill"], "circle-opacity": 0.9, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } }, sfMap.under(map));
      // the share printed on each bubble wide enough to hold it (about 400 transit commuters at the city's zoom); a
      // smaller one gives its figure on a tap
      map.addLayer({ id: "cc-label", type: "symbol", source: "cc", filter: [">=", ["get", "n"], LAB],
        layout: { "text-field": ["get", "label"], "text-size": 11, "text-font": ["Noto Sans Bold"], "text-allow-overlap": true },
        paint: { "text-color": ["get", "ink"] } });
      // How many bubbles the map drew, for tests/muni-overview-maps-browser-test.mjs.
      map.once("idle", function () { fig.setAttribute("data-drawn", map.queryRenderedFeatures({ layers: ["cc"] }).length); });
      map.on("mousemove", function (e) { map.getCanvas().style.cursor = sfMap.near(map, e.point, ["cc"]).length ? "pointer" : ""; });
      map.on("click", function (e) {
        var fs = sfMap.near(map, e.point, ["cc"]);
        if (!fs.length) { pop.remove(); return; }
        var p = fs.sort(function (a, b) { return a.properties.n - b.properties.n; })[0].properties, pk = fig.getAttribute("data-pk");
        var who = pk.indexOf("bell") === 0 ? " high schoolers with a Muni trip to school" : " transit commuters";
        var does = pk.indexOf("bell") === 0 ? ") would ride a bus at standing room or fuller, " + HOURS[pk] + " on school days" : ") ride a bus at standing room or fuller, " + HOURS[pk];
        pop.setLngLat(e.lngLat).setHTML("<b>" + esc(p.name) + "</b><br>" + (p.unrouted ? fmt(p.n) + who + "; too few of them have a Muni trip close enough to the drive's time for us to route, so no share" : p.thin ? fmt(p.n) + who + "; their bus lines send too few occupancy readings for a share" : p.few ? fmt(p.n) + who + ", too few for a share" :
          fmt(p.c) + " of " + fmt(p.n) + who + " (" + Math.round(100 * p.s) + does)).addTo(map);
      });
    });
  }
  function pick(pk, push) {
    if (!fig.querySelector('.mu-peak-pick button[data-pk="' + pk + '"]')) pk = DEF;
    fig.setAttribute("data-pk", pk);
    fig.querySelectorAll(".mu-peak-pick button").forEach(function (x) { x.setAttribute("aria-pressed", x.getAttribute("data-pk") === pk ? "true" : "false"); });
    fig.querySelectorAll("span.pk").forEach(function (s) { s.hidden = s.getAttribute("data-pk").split(" ").indexOf(pk) < 0; });
    fig.querySelectorAll(".mu-cc-lines td").forEach(function (c) { c.classList.toggle("on", c.getAttribute("data-pk") === pk); });
    if (pop) pop.remove();
    var src = map && map.getSource("cc");
    if (src) src.setData(features(pk));
    if (!push) return;
    var q = new URLSearchParams(location.search);
    if (pk === DEF) q.delete("commute"); else q.set("commute", pk);
    var s = q.toString() ? "?" + q.toString() : "";
    history.replaceState(null, "", location.pathname + s + location.hash);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: s }));
  }
  var v = new URLSearchParams(location.search).get("commute");
  pick(v || DEF, false);
  fig.querySelectorAll(".mu-peak-pick button").forEach(function (b) {
    b.addEventListener("click", function () { pick(b.getAttribute("data-pk"), true); });
  });
  function go() { lib().then(draw, function () { fig.querySelector(".mu-cc-map").textContent = "The map didn't load."; }); }
  if (!("IntersectionObserver" in window)) { go(); return; }
  var io = new IntersectionObserver(function (es) {
    if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); go(); }
  }, { rootMargin: "200px 0px" });
  io.observe(fig);
})();
</script>`;

/**
 * The Muni planner's figure: for each neighborhood and district, and citywide, [transit commuters, crowded at the
 * evening rush, share], the evening (PM) peak, the map's default. Areas keyed as the planner keys them: neighborhoods
 * by name, districts by number.
 */
export function plannerCrowd(D = crowdedCommutes()) {
  const row = (x) => [x.riders, x.pm[0], x.pm[1]];
  return {
    hours: PEAKS.find((p) => p.id === PEAK_DEFAULT).hours,
    city: row(D.city),
    hood: Object.fromEntries(D.hoods.map((h) => [h.name, row(h)])),
    district: Object.fromEntries(D.districts.map((d) => [d.id, row(d)])),
  };
}
