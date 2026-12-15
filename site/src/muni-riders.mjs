// Riders' Muni trips, one definition for every page that shows them: the Who Rides Crowded Buses map
// (src/muni-crowded-trips.mjs, which is also the white paper's crowding story's frame) and the Muni dashboard's
// district small multiples (src/muni-community.mjs). Bryan, 2026-12-08, on the small multiples: "have these charts be
// built on the same shared components and data as we use in the other standalone community dashboard and in the
// story in the whitepaper".
//
// Three things live here:
//   the figures   tripRow / greyReason / kpis: an area's riders, share on a crowded bus, crowded minutes, average
//                 wait (the timetable's wait plus the excess wait) and time on Muni, from site/data/muni-crowded-commutes.json, null where the map greys it. A
//                 district's number is this function's wherever it is printed.
//   the panel     the hover panel (Bryan, 2026-12-08, on the crowding map: "Hovering should also show key lines and
//                 bar charts that show the KPI for each metric"): the area's top lines by riders, counted out of the
//                 riders we route, and one bar per measure, the city's value marked on each. It docks under the map, so it covers none of it.
//   the flow      the click's flow map ("When I click on a particular place, I should get a Sankey like diagram that
//                 follows transit routes with width representing number of riders on board at each point of the
//                 transit line and color representing degree of crowding. With labels for key lines"): the area's
//                 riders on board each stop-to-stop stretch of the way there, from site/data/muni-rider-flows.json
//                 (tools/muni/crowded-commutes.py flows()). Width is riders, colour the stretch's share of 511
//                 readings at standing room or fuller in the trip's window, on the crowding map's ramp; lines that
//                 send no readings (the F, cable cars, BART, a few thin bus lines) are grey; Muni Metro sends them.
//
// The flows are about 600 kB in all, too much to put inside a page, so each area's is its own small .js file
// (flowFiles(), published under FLOW_DIR by src/pages/transportation-muni-crowded-trips.mjs) that the browser loads
// by script tag on the first click: the board's sandboxed frame refuses fetch() but loads scripts.

import fs from "node:fs";
import nodePath from "node:path";
import { crowdedCommutes, FEW, MIN_COVER, ROUTED_FLOOR } from "./muni-crowded-commutes.mjs";
import { CROWD_COLORS, CROWD_MAP_COLORS } from "./muni-peak-maps.mjs";
import { ROUTE_JS } from "./muni-routes.mjs";
import { dataPath } from "./muni-story-data.mjs";

export { crowdedCommutes };
const MUNI_MAP = nodePath.join(import.meta.dirname, "..", "data", "muni-map.json");
/** BART's and Caltrain's rides (tools/muni/crowded-commutes.py names them by operator): a calm grey badge, since they
 * send no occupancy readings and draw grey; GTFS route_type 1 (metro) and 2 (rail). */
const REGIONAL_BADGES = { BART: ["#5F6B7A", "#FFFFFF", 1], Caltrain: ["#5F6B7A", "#FFFFFF", 2] };
/** Each line's badge, from SFMTA's GTFS (site/data/muni-map.json): [route_color, route_text_color, route_type]; a line
 * the file lacks (the 1X and 30X expresses) takes the bus blue. */
export function routeBadges(routes) {
  const L = JSON.parse(fs.readFileSync(MUNI_MAP, "utf8")).lines;
  return Object.fromEntries(routes.map((r) => [r, L[r] ? [L[r].color || "#005B95", L[r].text || "#FFFFFF", L[r].type ?? 3] : REGIONAL_BADGES[r] || ["#005B95", "#FFFFFF", 3]]));
}
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
/** Where each area's flow file is published. */
export const FLOW_DIR = "/transportation/muni/crowded-trips/flows/";
/** The flows file, read per call so a dev server shows a rebuilt one on reload. */
export const riderFlows = () => JSON.parse(fs.readFileSync(dataPath("muni-rider-flows.json"), "utf8"));
/** Each SFUSD high school's students' figures and flow (tools/muni/crowded-commutes.py --schools), read per call; null
 * before that file is built. */
export const schoolFlows = () => (fs.existsSync(dataPath("muni-school-flows.json")) ? JSON.parse(fs.readFileSync(dataPath("muni-school-flows.json"), "utf8")) : null);
/** A school's name as the story says it: "Lincoln (Abraham) HS" -> "Lincoln High". */
export const schoolName = (n) => n.replace(/\s*\([^)]*\)/g, "").replace(/\s+HS$/, " High").replace(/\s+/g, " ").trim();

// four decimals: at three, 81.46% became 81.5% and then printed as 82%, against the story's 81%
const r4 = (v) => Math.round(1e4 * v) / 1e4;

/** The share of a group's rush-hour trips on a crowded bus: the way there's and the way home's chance, averaged, each on
 * the window the trip rides in (a commute's morning on the 7:55 to 9:30 window its 8 AM departure rides in, am_trip;
 * a school trip's at the bells). */
export const tripShare = (x, group) => {
  const [a, b, n] = group === "school" ? [x.bell_am, x.bell_pm, x.students] : [x.am_trip || x.am, x.pm, x.riders];
  return n ? (a[0] + b[0]) / (2 * n) : null;
};

/** Why an area's figure is grey on a measure, or null when it carries a figure. A row is tripRow()'s [riders, share,
 * crowded minutes, average wait, cover, bus minutes, ecover, routed, excess wait]: grey with under `few` riders, with
 * under `floor` of them routed (on every measure), on the crowding measures with under `cover` of their ride minutes on
 * a bus stretch with a reading (so an area riding mostly trains is grey there), and on average wait with under `cover`
 * of their boardings carrying a wait figure. "ewt", the measure's old name, reads as "wait" (Bryan, 2026-12-09:
 * "Replace the excess wait one"). The pages' scripts run this same function. */
export function greyReason(r, measure, few, cover, floor) {
  if (measure === "ewt") measure = "wait";
  var v = r[{ share: 1, crowd: 2, wait: 3 }[measure]];
  if (!(r[0] >= few)) return "few";
  if (!(r[7] >= floor)) return "routed";
  if (measure === "wait" ? !(r[6] >= cover) : !(r[4] >= cover)) return measure === "wait" ? "wait" : "cover";
  if (v == null) return "none";
  return null;
}

/** A neighborhood's, district's or the city's row for one group, as greyReason() reads it: [riders, share, crowded
 * minutes, average wait, cover, bus minutes, ecover, routed, excess wait], the minutes a rider's day there and back.
 * Average wait is each boarding's timetabled wait plus its excess wait (tools/muni/crowded-commutes.py, min[5]), and
 * the excess wait beside it is the part of it that is excess (min[6]). */
export function tripRow(x, g) {
  const m = g === "school" ? x.smin : x.min, s = tripShare(x, g);
  return [g === "school" ? x.students || 0 : x.riders, s == null ? null : r4(s), m ? m[0] : null, m && m[5] != null ? m[5] : null,
    (g === "school" ? x.scover : x.cover) ?? 0, m ? m[1] : null, (g === "school" ? x.secover : x.ecover) ?? 0,
    (g === "school" ? x.srouted : x.routed) ?? 0, m ? (m[6] ?? m[2]) : null];
}

/** The four measures the panel bars, in order. */
export const KPIS = [
  { id: "share", label: "On a standing-room bus" },
  { id: "crowd", label: "Standing-room minutes, a day" },
  { id: "wait", label: "Average wait, a day" },
  { id: "ride", label: "Time on Muni, a day" },
];

/** An area's figures for one group: { n, share, crowd, wait, ewt, ride, why }, each measure null where the maps grey
 * it (greyReason), its reason in why; ewt, the excess wait inside the average wait, goes with wait. Time on Muni needs
 * only enough riders, routed. */
export function kpis(x, group) {
  const r = tripRow(x, group);
  const why = (m) => greyReason(r, m, FEW, MIN_COVER, ROUTED_FLOOR);
  const rideWhy = why("ride");
  const w = { share: why("share"), crowd: why("crowd"), wait: why("wait"), ride: rideWhy === "few" || rideWhy === "routed" ? rideWhy : null };
  const m = group === "school" ? x.smin : x.min;
  return { n: r[0], share: w.share ? null : r[1], crowd: w.crowd ? null : r[2], wait: w.wait ? null : r[3], ewt: w.wait ? null : r[8],
    ride: w.ride || !m ? null : m[3], why: w };
}

/** "Outer Richmond" -> "hood-outer-richmond"; district 11 -> "district-11". */
export const areaKey = (level, id) => `${level}-${String(id).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

/** The panel's data for the areas of the given levels ("hood", "district"), cut to what it prints: per area its name,
 * and per group [riders, share, crowded minutes, average wait, time on Muni, excess wait] (excess wait the wait bar's
 * small second figure) and its top lines [[route, riders]]; the city's figures; and each bar's scale (its highest
 * value over every area shown). */
export function panelData(levels = ["hood", "district"], D = crowdedCommutes(), F = riderFlows()) {
  const row = (k) => [k.n, k.share, k.crowd, k.wait, k.ride, k.ewt];
  const areas = {}, max = { commute: [0, 0, 0, 0], school: [0, 0, 0, 0] };
  const add = (level, id, name, x) => {
    const a = { name };
    for (const g of ["commute", "school"]) {
      const k = kpis(x, g);
      a[g] = row(k);
      a[g].slice(1, 5).forEach((v, i) => { if (v != null && v > max[g][i]) max[g][i] = v; });
      const fl = (F.areas[level][String(id)] || {})[g];
      a[`${g}_lines`] = fl ? fl.lines.slice(0, 4) : [];
      a[`${g}_routed`] = fl ? fl.n : 0;
    }
    areas[areaKey(level, id)] = a;
  };
  if (levels.includes("hood")) for (const h of D.hoods) add("hood", h.name, h.name, h);
  if (levels.includes("district")) for (const d of D.districts) add("district", d.id, `District ${d.id}`, d);
  return { areas, max, city: { commute: row(kpis(D.city, "commute")), school: row(kpis(D.city, "school")) } };
}

/** Each area's flow as its own script, for FLOW_DIR: sets window.__riderFlows[key] to { name, badges, commute, school },
 * badges { route: [colour, text colour, GTFS route_type] }, each group { n: routed riders, lines: [[route, riders]],
 * f: [[route, geometry, crowded share or null, riders]], br: [[lon, lat, riders, percent, branch point]] (a label for each
 * way out of each branch point, a point's percents summing to 100) }. */
export function flowFiles(F = riderFlows(), D = crowdedCommutes()) {
  const badges = routeBadges(F.lines);
  const names = { hood: Object.fromEntries(D.hoods.map((h) => [h.name, h.name])), district: Object.fromEntries(D.districts.map((d) => [d.id, `District ${d.id}`])) };
  const out = [];
  for (const level of ["hood", "district"]) {
    for (const [id, groups] of Object.entries(F.areas[level]).sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (id === "?") continue;
      const key = areaKey(level, id), o = { name: names[level][id] || id, badges: {} };
      for (const [g, a] of Object.entries(groups)) {
        o[g] = { n: a.n, lines: a.lines, br: a.br || [], f: a.f.map(([i, r]) => { const s = F.st[i]; return [F.lines[s[0]], s[1], s[2], r]; }) };
        // a district's commuters, both ways: each stretch's standing-room minutes each way, beside f, and where they
        // get on (crowded-commutes.py's min and w)
        if (a.min) { o[g].min = a.min; o[g].w = a.w; }
        for (const [r] of o[g].f) o.badges[r] = badges[r];
      }
      const body = `(window.__riderFlows=window.__riderFlows||{})[${JSON.stringify(key)}]=${JSON.stringify(o)};\n`;
      out.push({ path: `${FLOW_DIR}${key}.js`, file: `${FLOW_DIR.slice(1)}${key}.js`, html: Buffer.from(body), sitemap: false });
    }
  }
  // and each high school's students on their way to it, as group "school" (the school trips story's first step)
  const SF = schoolFlows();
  if (SF) {
    const sb = routeBadges(SF.flow.lines);
    SF.schools.forEach((s, i) => {
      const a = SF.flow.areas[String(i)];
      if (!a) return;
      const key = areaKey("school", schoolName(s.name)), o = { name: schoolName(s.name), badges: {} };
      o.school = { n: a.n, lines: a.lines, br: a.br || [], f: a.f.map(([j, r]) => { const t = SF.flow.st[j]; return [SF.flow.lines[t[0]], t[1], t[2], r]; }) };
      for (const [r] of o.school.f) o.badges[r] = sb[r];
      const body = `(window.__riderFlows=window.__riderFlows||{})[${JSON.stringify(key)}]=${JSON.stringify(o)};\n`;
      out.push({ path: `${FLOW_DIR}${key}.js`, file: `${FLOW_DIR.slice(1)}${key}.js`, html: Buffer.from(body), sitemap: false });
    });
  }
  return out;
}

/** The flow's steps when a story step shows both commutes (Bryan, 2026-12-09, on the crowding story's step text: "color
 * representing average minutes per rider at standing room only"): a stretch's riders' standing-room minutes on that
 * line each way, half of the neighborhoods' steps a day (src/muni-crowded-trips.mjs MEASURES), on the same colours. */
export const BOTH_CUTS = [1.5, 3, 5, 7.5, 10];
/** The flow's crowding steps: the crowding map's (src/muni-peak-maps.mjs crowdScale's cuts), on its viridis ramp. */
export const FLOW_CUTS = [0.1, 0.2, 0.3, 0.4, 0.6, 0.8];
export const NO_READINGS = "#b8c0c9";
// what grey means on the flow and line maps: the F and cable cars (no working counter, EMPTY at nearly every read),
// BART (not in Muni's feed) and bus stretches with too few reads have no readings; Muni Metro's trains do, and count
export const NO_READINGS_LABEL = "No occupancy readings (F, cable cars, BART, some bus stretches)";

/** The panel's slot: put it right under the map. */
export const panelSlot = (cls = "") => `<div class="rp ${cls}" aria-live="polite"></div>`;

export const RIDERS_CSS = `<style>
.rp { margin: 8px 0 0; padding: 8px 10px; border: 1px solid var(--rule); border-radius: 6px; background: var(--paper); font-size: 0.84rem; line-height: 1.3; }
.rp:empty { display: none; }
.rp-h { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; margin: 0 0 4px; }
.rp-h b { font-size: 0.95rem; }
.rp-h span { color: var(--muted); }
.rp-lines { margin: 0 0 6px; }
.rp-lines b { font-weight: 700; }
.rp-lines small { color: var(--muted); margin: 0 8px 0 2px; }
.rp-bars { display: grid; grid-template-columns: minmax(118px, max-content) minmax(60px, 380px) minmax(86px, max-content); gap: 3px 8px; align-items: center; }
.rp-l { white-space: nowrap; }
.rp-t { position: relative; height: 12px; background: #eef1f4; border-radius: 2px; }
.rp-f { position: absolute; left: 0; top: 0; bottom: 0; background: #4269d0; border-radius: 2px; }
.rp-c { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; background: var(--ink); }
.rp-v { font-variant-numeric: tabular-nums; white-space: nowrap; }
.rp-v small, .rp-na { color: var(--muted); }
.rp-foot { margin: 6px 0 0; color: var(--muted); font-size: 0.8rem; }
.rp-key { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 10px; margin: 6px 0 0; font-size: 0.8rem; }
.rp-key span { display: inline-flex; align-items: center; gap: 4px; }
.rp-key i { display: inline-block; width: 16px; height: 5px; border-radius: 1px; }
.rp-key i.w { height: 2px; background: #6b7682; } .rp-key i.w2 { height: 8px; background: #6b7682; }
.rp-x { font: inherit; font-size: 0.8rem; margin-left: auto; padding: 2px 9px; border: 1px solid var(--rule); border-radius: 5px; background: var(--paper); color: var(--ink); cursor: pointer; }
@media (max-width: 760px) { .rp-bars { grid-template-columns: minmax(104px, max-content) minmax(40px, 1fr) minmax(78px, max-content); gap: 3px 6px; } .rp { font-size: 0.8rem; } }
</style>`;

/** The browser side, once per page: window.sfRiders with load(key) (an area's flow, by script tag), panel(el, P, key,
 * group, opts) (the hover panel; key null for the city), and addLayers / show / clear for the flow on a MapLibre map. */
export const RIDERS_JS = `${ROUTE_JS}<script>
window.sfRiders = window.sfRiders || (function () {
  var URL0 = ${JSON.stringify(BASE + FLOW_DIR)}, CUTS = ${JSON.stringify(FLOW_CUTS)}, COLORS = ${JSON.stringify(CROWD_MAP_COLORS)}, GREY = ${JSON.stringify(NO_READINGS)}, BCUTS = ${JSON.stringify(BOTH_CUTS)}, BCOLORS = ${JSON.stringify(CROWD_COLORS)}, GREY_LABEL = ${JSON.stringify(NO_READINGS_LABEL)};
  var KPIS = ${JSON.stringify(KPIS)}, WHO = { commute: "transit commuters", school: "high schoolers on Muni" };
  var cache = {}, empty = { type: "FeatureCollection", features: [] };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var fmt = function (n) { return Math.round(n).toLocaleString("en-US"); };
  function load(key) {
    var W = window.__riderFlows = window.__riderFlows || {};
    if (W[key]) return Promise.resolve(W[key]);
    if (cache[key]) return cache[key];
    return (cache[key] = new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = URL0 + key + ".js";
      s.onload = function () { if (W[key]) ok(W[key]); else { delete cache[key]; no(new Error("no flow for " + key)); } };
      s.onerror = function () { delete cache[key]; no(new Error("the flow didn't load")); };
      document.head.appendChild(s);
    }));
  }
  var colour = function (v) { if (v == null) return GREY; var k = 0; while (k < CUTS.length && v >= CUTS[k]) k++; return COLORS[k]; };
  var bothColour = function (v) { if (v == null) return GREY; var k = 0; while (k < BCUTS.length && v >= BCUTS[k]) k++; return BCOLORS[k]; };
  // the point halfway along a stretch, by length
  function midpoint(co) {
    var d = [0], i;
    for (i = 1; i < co.length; i++) d.push(d[i - 1] + Math.hypot((co[i][0] - co[i - 1][0]) * Math.cos(co[i][1] * Math.PI / 180), co[i][1] - co[i - 1][1]));
    var h = d[d.length - 1] / 2;
    for (i = 1; i < co.length; i++) if (d[i] >= h) { var t = d[i] > d[i - 1] ? (h - d[i - 1]) / (d[i] - d[i - 1]) : 0; return [co[i - 1][0] + t * (co[i][0] - co[i - 1][0]), co[i - 1][1] + t * (co[i][1] - co[i - 1][1])]; }
    return co[0];
  }
  function decode(f) { var co = [], x = 0, y = 0; for (var i = 0; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; co.push([x / 1e5, y / 1e5]); } return co; }
  // a figure as the panel prints it
  // the wait bar carries the excess wait inside it as a small second figure (e)
  function val(i, v, n, e) {
    if (v == null) return '<span class="rp-na">n/a</span>';
    if (i === 0) return "<b>" + fmt(v * n) + "</b> <small>" + Math.round(100 * v) + "%</small>";
    return "<b>" + (Math.round(10 * v) / 10).toFixed(1) + "</b> <small>min" + (KPIS[i].id === "wait" && e != null ? ", " + (Math.round(10 * e) / 10).toFixed(1) + " excess" : "") + "</small>";
  }
  var cityTxt = function (i, v) { return v == null ? "" : i === 0 ? Math.round(100 * v) + "%" : (Math.round(10 * v) / 10).toFixed(1) + " min"; };
  // the panel: the area's (or the city's) riders, top lines and a bar per measure with the city marked
  function panel(el, P, key, group, opts) {
    opts = opts || {};
    var a = key ? P.areas[key] : null, r = a ? a[group] : P.city[group], C = P.city[group], mx = P.max[group];
    if (!r) { el.innerHTML = ""; return; }
    // no area hovered or picked: just the hint, no all-of-SF chart (Bryan, 2026-12-09: "Drop the all SF chart")
    if (!a) { el.innerHTML = opts.hint ? '<p class="rp-foot rp-hint">' + esc(opts.hint) + "</p>" : ""; return; }
    var lines = a ? a[group + "_lines"] : [], routed = a ? a[group + "_routed"] : 0;
    var h = '<div class="rp-h"><b>' + esc(a ? a.name : "All of SF") + "</b><span>" + fmt(r[0]) + " " + WHO[group] + "</span>" +
      (opts.flow ? '<button type="button" class="rp-x" aria-label="Close the flow">Close</button>' : "") + "</div>";
    if (lines && lines.length) h += '<p class="rp-lines">Top lines, of the ' + fmt(routed) + " riders we route: " + lines.map(function (l) { return "<b>" + esc(l[0]) + "</b><small>" + fmt(l[1]) + "</small>"; }).join("") + "</p>";
    h += '<div class="rp-bars">' + KPIS.map(function (k, i) {
      var v = r[i + 1], c = C[i + 1], m = mx[i] || 1;
      return '<span class="rp-l">' + k.label + '</span><span class="rp-t" data-k="' + k.id + '">' + (v == null ? "" : '<i class="rp-f" style="width:' + (100 * Math.min(1, v / m)).toFixed(1) + '%"></i>') +
        (c == null ? "" : '<i class="rp-c" style="left:' + (100 * Math.min(1, c / m)).toFixed(1) + '%" title="All of SF: ' + cityTxt(i, c) + '"></i>') + '</span><span class="rp-v">' + val(i, v, r[0], r[5]) + "</span>";
    }).join("") + "</div>";
    h += '<p class="rp-foot">' + (a ? "The black tick on each bar is all of SF. " : "") + (opts.flow ? "" : opts.hint || "") + "</p>";
    if (opts.flow) {
      var sw = function (c, l) { return '<span><i style="background:' + c + '"></i>' + l + "</span>"; };
      h += '<div class="rp-key"><span><i class="w"></i><i class="w2"></i>Width: riders on board, ' + (group === "school" ? "the trip to school" : "the 8 AM trip to work") + "</span>" +
        "<span>Share of readings at standing room or fuller, 7:55 to 9:30 AM:</span>" +
        COLORS.map(function (c, i) { return sw(c, i === 0 ? "under " + Math.round(100 * CUTS[0]) + "%" : Math.round(100 * CUTS[i - 1]) + (i < CUTS.length ? "\\u2013" + Math.round(100 * CUTS[i]) : "+") + "%"); }).join("") +
        sw(GREY, GREY_LABEL) + "<span>" + (opts.inMap ? "Badges name the top lines." : "Badges name the top lines; where riders arriving together split, each way's riders.") + "</span></div>" +
        '<p class="rp-foot">The flow draws only the riders whose Muni trip we route' + (r[0] ? " (" + Math.round(100 * opts.flow.n / r[0]) + "% of them)" : "") + ".</p>";
    }
    el.innerHTML = h;
    var x = el.querySelector(".rp-x");
    if (x && opts.onClose) x.addEventListener("click", function (e) { e.stopPropagation(); opts.onClose(); });
  }
  // the flow's layers on a map: the stretches, widest underneath, and the top lines' names along them
  function addLayers(map, before) {
    if (map.getSource("rf")) return;
    map.addSource("rf", { type: "geojson", data: empty });
    map.addLayer({ id: "rf-case", type: "line", source: "rf", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["-", 0, ["get", "r"]] },
      paint: { "line-color": "#ffffff", "line-width": 1, "line-opacity": 0.9 } }, before);
    map.addLayer({ id: "rf-line", type: "line", source: "rf", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["-", 0, ["get", "r"]] },
      paint: { "line-color": ["get", "c"], "line-width": 1, "line-opacity": 0.95 } }, before);
    // the top lines' badges along them, in SFMTA's colours and shapes (src/muni-routes.mjs)
    if (window.muniRoutes) muniRoutes.images(map);
    // one badge per top line, a point at the middle of its busiest stretch, as the SVG maps place theirs: placed along
    // the line instead, MapLibre drops a badge wherever no single stretch is long enough on screen to hold it, which
    // left the 14R, drawn as short stop-to-stop stretches, unlabelled at the story's opening zoom (Bryan, 2026-12-09,
    //: "How come there's no 14R label on routes?")
    map.addSource("rf-lb", { type: "geojson", data: empty });
    map.addLayer({ id: "rf-label", type: "symbol", source: "rf-lb",
      layout: { "icon-image": ["concat", "mb|", ["get", "l"], "|", ["get", "bc"], "|", ["get", "bt"], "|", ["to-string", ["get", "by"]]],
        "icon-allow-overlap": false, "icon-padding": 2, "symbol-sort-key": ["-", 0, ["get", "r"]],
        // the line's riders just under its badge
        "text-field": ["get", "n"], "text-size": 11, "text-font": ["Noto Sans Bold"], "text-anchor": "top", "text-offset": [0, 0.85] },
      paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
    // at each branch point, each way's riders
    map.addSource("rf-br", { type: "geojson", data: empty });
    map.addLayer({ id: "rf-br", type: "symbol", source: "rf-br",
      layout: { "text-field": ["get", "t"], "text-size": 11.5, "text-font": ["Noto Sans Bold"], "text-allow-overlap": false, "text-padding": 1,
        "text-variable-anchor": ["left", "right", "top", "bottom"], "text-radial-offset": 0.6, "symbol-sort-key": ["-", 0, ["get", "r"]] },
      paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2.2 } });
  }
  // width: riders on board, one line-width expression scaled to the area's busiest stretch, a little wider zoomed in
  function width(max, extra) {
    var w = ["+", 1 + extra, ["*", 13, ["/", ["get", "r"], Math.max(1, max)]]];
    return ["interpolate", ["linear"], ["zoom"], 10, ["*", 0.55, w], 13, w, 16, ["*", 1.6, w]];
  }
  // the area's flow for one group as features, and its bounds. mode "both": both commutes, coloured by standing-room
  // minutes each way; "lines": the lines alone, in grey, for the stops to sit on
  function features(entry, group, mode) {
    var g = entry && entry[group];
    if (!g) return { fc: empty, br: empty, lb: empty, max: 0, bounds: null };
    var top = {}, lmax = {}, max = 0, b = [[180, 90], [-180, -90]];
    var tot = {};
    g.lines.slice(0, 4).forEach(function (l) { top[l[0]] = 1; tot[l[0]] = fmt(l[1]); });
    g.f.forEach(function (s) { max = Math.max(max, s[3]); lmax[s[0]] = Math.max(lmax[s[0]] || 0, s[3]); });
    var both = mode === "both" && g.min, plain = mode === "lines";
    var fs = g.f.map(function (s, si) {
      var mv = both ? g.min[si] : s[2];
      var co = decode(s[1]);
      co.forEach(function (p) { b[0][0] = Math.min(b[0][0], p[0]); b[0][1] = Math.min(b[0][1], p[1]); b[1][0] = Math.max(b[1][0], p[0]); b[1][1] = Math.max(b[1][1], p[1]); });
      var bd = (entry.badges || {})[s[0]] || ["#005B95", "#FFFFFF", 3];
      return { type: "Feature", geometry: { type: "LineString", coordinates: co },
        properties: { l: s[0], r: s[3], v: mv == null ? -1 : mv, c: plain ? GREY : both ? bothColour(mv) : colour(s[2]), bc: bd[0], bt: bd[1], by: bd[2], n: tot[s[0]] || "", top: top[s[0]] && s[3] >= 0.25 * lmax[s[0]] ? 1 : 0 } };
    });
    var br = (plain ? [] : g.br || []).map(function (x) { return { type: "Feature", geometry: { type: "Point", coordinates: [x[0], x[1]] }, properties: { r: x[2], t: fmt(x[2]) } }; });
    // each top line's badge on the stretch nearest the middle of its busy stretches (those carrying at least a quarter
    // of its most riders), so it sits mid-run rather than where the lines bunch at the area's edge
    var mids = {};
    g.f.forEach(function (s) { if (top[s[0]] && s[3] >= 0.25 * lmax[s[0]]) (mids[s[0]] = mids[s[0]] || []).push(midpoint(decode(s[1]))); });
    // Two top lines sharing a street (the 14R and the 49 on Mission) would put their badges on one spot, and MapLibre
    // drops the second where they collide, as on a phone (Bryan, 2026-12-09). So each later line takes the stretch
    // nearest its middle that sits at least a tenth of the area's span from the badges already placed, else the one
    // farthest from them: where it leaves the shared street.
    var gap = function (p, q) { return Math.hypot((p[0] - q[0]) * 0.79, p[1] - q[1]); };  // about equal-scale at SF's latitude
    var minGap = 0.1 * Math.max((b[1][0] - b[0][0]) * 0.79, b[1][1] - b[0][1]), placed = [];
    var lb = g.lines.slice(0, 4).filter(function (l) { return mids[l[0]]; }).map(function (l) {
      var m = mids[l[0]], cx = 0, cy = 0;
      m.forEach(function (p) { cx += p[0] / m.length; cy += p[1] / m.length; });
      var clear = function (p) { return placed.reduce(function (d, q) { return Math.min(d, gap(p, q)); }, Infinity); };
      var byMid = m.slice().sort(function (p, q) { return gap(p, [cx, cy]) - gap(q, [cx, cy]); });
      var at = byMid.filter(function (p) { return clear(p) >= minGap; })[0] ||
        byMid.reduce(function (a, p) { return clear(p) > clear(a) ? p : a; });
      placed.push(at);
      var bd = (entry.badges || {})[l[0]] || ["#005B95", "#FFFFFF", 3];
      return { type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { l: l[0], r: l[1], n: plain ? "" : tot[l[0]], bc: bd[0], bt: bd[1], by: bd[2] } };
    });
    return { fc: { type: "FeatureCollection", features: fs }, br: { type: "FeatureCollection", features: br }, lb: { type: "FeatureCollection", features: lb }, max: max, bounds: fs.length ? b : null };
  }
  function show(map, entry, group, mode) {
    var F = features(entry, group, mode);
    map.getSource("rf").setData(F.fc);
    map.getSource("rf-br").setData(F.br);
    map.getSource("rf-lb").setData(F.lb);
    map.setPaintProperty("rf-line", "line-width", width(F.max, 0));
    map.setPaintProperty("rf-case", "line-width", width(F.max, 2));
    return F;
  }
  function clear(map) { if (map && map.getSource("rf")) { map.getSource("rf").setData(empty); map.getSource("rf-br").setData(empty); map.getSource("rf-lb").setData(empty); } }
  // the flow drawn into one of the dashboard's SVG district maps, on that map's own projection, which the page writes
  // on the svg as data-proj "k tx ty" (x = tx + k\u00b7lon, y = ty \u2212 k\u00b7ln tan(\u03c0/4 + lat/2), in radians): the
  // stretches widest underneath, each with a white casing; the top lines' names in their SFMTA badge colours at each
  // line's busiest stretch; the area's outline on top. Returns the stretches drawn.
  function svgClear(svg) { var o = svg && svg.querySelector(".rf-svg"); if (o) o.parentNode.removeChild(o); }
  function svgShow(svg, entry, group, outline) {
    svgClear(svg);
    var p = String(svg.getAttribute("data-proj") || "").split(" ").map(Number), g = entry && entry[group];
    if (p.length !== 3 || !g) return 0;
    var NS = "http://www.w3.org/2000/svg", R = Math.PI / 180, k = p[0], tx = p[1], ty = p[2];
    var xy = function (q) { return [tx + k * q[0] * R, ty - k * Math.log(Math.tan(Math.PI / 4 + q[1] * R / 2))]; };
    var path = function (co) { return co.map(function (q, i) { var a = xy(q); return (i ? "L" : "M") + a[0].toFixed(1) + "," + a[1].toFixed(1); }).join(""); };
    var el = function (tag, at) { var e = document.createElementNS(NS, tag); for (var a in at) e.setAttribute(a, at[a]); return e; };
    var G = el("g", { "class": "rf-svg", "aria-hidden": "true", "pointer-events": "none" });
    var max = 0, best = {};
    g.f.forEach(function (s) { max = Math.max(max, s[3]); if (!best[s[0]] || s[3] > best[s[0]][3]) best[s[0]] = s; });
    g.f.slice().sort(function (a, b) { return b[3] - a[3]; }).forEach(function (s) {
      var d = path(decode(s[1])), w = 0.8 + 9 * s[3] / Math.max(1, max);
      G.appendChild(el("path", { d: d, fill: "none", stroke: "#ffffff", "stroke-width": (w + 1.6).toFixed(2), "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-opacity": 0.9 }));
      G.appendChild(el("path", { "class": "rf-s", d: d, fill: "none", stroke: colour(s[2]), "stroke-width": w.toFixed(2), "stroke-linecap": "round", "stroke-linejoin": "round", "data-r": s[3] }));
    });
    (outline || []).forEach(function (ring) { G.appendChild(el("path", { "class": "rf-area", d: path(ring) + "Z", fill: "none", stroke: "#15181c", "stroke-width": 1.8 })); });
    // the top lines' names, a small badge each, nudged down where two would sit on one another
    var placed = [];
    g.lines.slice(0, 4).forEach(function (l) {
      var s = best[l[0]]; if (!s) return;
      var co = decode(s[1]), a = xy(co[Math.floor(co.length / 2)]), bd = (entry.badges || {})[l[0]] || ["#005B95", "#FFFFFF", 3];
      var n = fmt(l[1]), w = 8 + 6 * l[0].length, tw = 4 + 6 * n.length, h = 13, x = a[0] - w / 2, y = a[1] - h / 2;
      for (var t = 0; t < 6 && placed.some(function (b) { return Math.abs(b[0] - x) < (b[2] + w + tw) / 2 && Math.abs(b[1] - y) < h + 1; }); t++) y += h + 2;
      placed.push([x, y, w + tw]);
      var B = el("g", { "class": "rf-badge" });
      B.appendChild(el("rect", { x: x.toFixed(1), y: y.toFixed(1), width: w, height: h, rx: bd[2] === 0 ? h / 2 : 3, fill: bd[0], stroke: "#ffffff", "stroke-width": 1.2 }));
      var T = el("text", { x: (x + w / 2).toFixed(1), y: (y + h / 2).toFixed(1), "text-anchor": "middle", "dominant-baseline": "central", fill: bd[1], "font-size": 9.5, "font-weight": 700 });
      T.textContent = l[0]; B.appendChild(T);
      // the line's riders beside its badge
      var N = el("text", { "class": "rf-n", x: (x + w + 3).toFixed(1), y: (y + h / 2).toFixed(1), "dominant-baseline": "central", fill: "#15181c", stroke: "#ffffff", "stroke-width": 2.6, "paint-order": "stroke", "stroke-linejoin": "round", "font-size": 10, "font-weight": 700 });
      N.textContent = n; B.appendChild(N); G.appendChild(B);
    });
    svg.appendChild(G);
    return g.f.length;
  }
  return { load: load, panel: panel, addLayers: addLayers, show: show, clear: clear, features: features, svgShow: svgShow, svgClear: svgClear };
})();
</script>`;
