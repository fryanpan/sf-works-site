// Muni Changes for a Neighborhood: pick a neighborhood, change the Muni lines that serve it (more often, faster, fewer
// stops, a new route) and see how many more of its residents get a Muni trip convenient enough compared with driving,
// for their commute and for high school.
//
// Bryan, 2026-12-05: "turn transit planning from a corridor based activity to a community one ... an area based
// scenario planner that tries to increase the number of people with a convenient trip vs driving using Muni changes.
// This is a key tool for part 2. And the methods can feed into our stack ranking."
//
// The data is tools/muni/area-scenarios/area-scenario-build.py's (site/data/muni-area-planner/): per neighborhood,
// every trip with its people, car and Muni minutes, and each lever's R5 minutes, routed on a VM by
// area-scenario-library.py. The browser adds the levers up (scenario() below, the rule the build script's docstring
// states). Each neighborhood's data is its own .js file, loaded by script tag on a pick, since a board frame can't
// fetch. Method and caveats are on the About page. Built to docs/product/tool-ux-guidelines.md: one map, controls
// left, figures right at 1366, the map first on a phone with the figures under it.

import fs from "node:fs";
import nodePath from "node:path";
import { page, EARLY_PREVIEW } from "../layout.mjs";
import { esc } from "../html.mjs";
import { MAP_HEAD, inlineJson } from "../maplibre.mjs";
import { DATA } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";

export const path = "/transportation/muni/area-planner";
export const file = "transportation/muni/area-planner/index.html";
export const sitemap = false;
export const listing = { draft: true, title: "Muni Changes for a Neighborhood", line: "How many more residents get a convenient Muni trip when the lines serving them change.", order: 4 };

const DIR = nodePath.join(DATA, "muni-area-planner");
const INDEX = JSON.parse(fs.readFileSync(nodePath.join(DIR, "index.json"), "utf8"));
const AREAS = INDEX.areas;
const FIRST = AREAS[0];
export const dataUpdated = INDEX.updated.transit_read;
const readArea = (slug) => fs.readFileSync(nodePath.join(DIR, `${slug}.json`), "utf8").trim();

// ---- the scenario: pure functions, used in the browser (by their source) and by the tests -------------------------

/** Each lever's moved pairs as a Map pair -> minutes, built once per area. */
export function leverMaps(D) {
  const M = {};
  for (const [id, rows] of Object.entries(D.levers)) M[id] = new Map(rows.map(([k, m]) => [k, m]));
  return M;
}

/** One lever's change in a pair's minutes from the base R5 run (0 when it doesn't move it); for a pair with no base
 * R5 trip, null (handled as newly reached). */
function delta(M, id, k, r0) {
  const m = M[id] ? M[id].get(k) : undefined;
  if (m === undefined) return 0;
  if (r0 == null) return null;
  return m == null ? Infinity : m - r0;
}

/** The share of a trip that counts as convenient, as the convenience map's tier_share(): a tenth for each of ten
 * bands (any street, then each comfort tier from 10% to 90%) whose route is within lim minutes. m: the trip's
 * any-street Muni minutes; ex: its walk legs' extra minutes per tier (null where a leg has no route at that tier),
 * or 0 when they add nothing. Bryan, 2026-12-04: "a route counts by its share comfortable". */
export function share(m, ex, lim) {
  if (m == null) return 0;
  if (ex === 0) return m <= lim + 1e-9 ? 1 : 0;
  let s = m <= lim + 1e-9 ? 1 : 0;
  for (const e of ex) if (e != null && m + e <= 60 && m + e <= lim + 1e-9) s++;
  return s / 10;
}

/** [lever id, weight] pairs that make up a line's setting, interpolated between library levels: frequency in the share
 * of headway removed (1 - 1/k), speed in percent. */
export function lineParts(line, s, levels) {
  const parts = [];
  if (s.k > 1) {
    const [a, b] = levels.freq, x = 1 - 1 / s.k, xa = 1 - 1 / a, xb = 1 - 1 / b;
    if (s.k <= a) parts.push([[`${line}:f${a}`, x / xa]]);
    else { const t = Math.min(1, (x - xa) / (xb - xa)); parts.push([[`${line}:f${a}`, 1 - t], [`${line}:f${b}`, t]]); }
  }
  if (s.p > 0) {
    const [a, b] = levels.speed, sc = s.scope === "line" ? "sl" : "sa";
    if (s.p <= a) parts.push([[`${line}:${sc}${a}`, s.p / a]]);
    else parts.push([[`${line}:${sc}${a}`, 1 - (s.p - a) / (b - a)], [`${line}:${sc}${b}`, (s.p - a) / (b - a)]]);
  }
  if (s.stops) parts.push([[`${line}:st`, 1]]);
  return parts;
}

/** Each pair's Muni minutes with the scenario's levers (null: no Muni trip within an hour). S: {lines: {id: {k, p,
 * scope, stops}}, newRoute: bool}. */
export function scenario(D, M, S) {
  const n = D.pairs.length, out = new Array(n);
  const groups = [];
  for (const [line, s] of Object.entries(S.lines || {})) for (const g of lineParts(line, s, D.levels)) groups.push(g);
  if (S.newRoute && M["NEW:new"]) groups.push([["NEW:new", 1]]);
  // a pair no lever moves keeps today's minutes
  for (let k = 0; k < n; k++) {
    const [, , , muni, r0raw] = D.pairs[k];
    // today's map minutes on any street (the walks' comfort is counted per band in share()). A pair with no Muni trip
    // within the hour today, on the map or in R5, takes a lever's own minutes plus the area's gap.
    const anchor = muni, r0 = muni == null ? null : r0raw;
    let d = 0, reach = Infinity;
    for (const g of groups) {
      let gd = 0;
      for (const [id, w] of g) {
        const x = delta(M, id, k, r0);
        if (x === null) { // no base R5 trip: the lever's own minutes, at the levels it reaches
          const m = M[id].get(k);
          // reached at the lower of two levels: reached at every setting between them too
          if (m != null && (w > 0.999 || (g.length === 2 && id === g[0][0]))) reach = Math.min(reach, m + D.adj);
        } else gd += x === Infinity ? 0 : w * x;
      }
      d += gd;
    }
    let v = anchor == null ? null : Math.max(0, anchor + d);
    if (reach < Infinity && (v == null || reach < v)) v = reach;
    out[k] = v != null && v > 60 ? null : v;
  }
  return out;
}

/** People with a convenient Muni trip by trip type ("w" commute, "h" high school), split by car at home. */
export function tally(D, mins) {
  const T = { w: { all: 0, yes: 0, carless: 0, carlessYes: 0 }, h: { all: 0, yes: 0, carless: 0, carlessYes: 0 } };
  D.pairs.forEach(([t, n, car, , , cl, , ex], k) => {
    const f = car > 0 ? share(mins[k], ex, D.cuts[t] * car) : 0;
    const x = T[t];
    x.all += n; x.carless += n * cl;
    x.yes += n * f; x.carlessYes += n * cl * f;
  });
  return T;
}

/** Car trips a weekday replaced by new Muni riders, low, middle and high, from the measured elasticities (the build
 * script's docstring, RIDERS AND CAR TRIPS). Lines with no rider figures, stop changes and a new route add none. */
export function carTrips(D, S) {
  const E = D.elasticity, out = [0, 0, 0];
  for (const [id, s] of Object.entries(S.lines || {})) {
    const L = D.lines.find((l) => l.id === id);
    if (!L || L.weekday == null) continue;
    const share = s.scope === "line" ? 1 : L.stops ? Math.min(1, L.stopsIn / L.stops) : 0;
    for (let c = 0; c < 3; c++) {
      let rides = 0;
      if (s.k > 1) rides += L.weekday * (Math.pow(s.k, E.freq[c]) - 1);
      if (s.p > 0) rides += L.weekday * E.ivt[c] * (s.p / 100) * share;
      out[c] += rides * Math.min(1, E.diversion[c] * (L.carWeight ?? 1)); // as the stack ranking: min(1, diversion x weight)
    }
  }
  return out.map((x) => Math.round(x));
}

const SCEN_JS = [share, delta, lineParts, scenario, tally, carTrips, leverMaps].map((f) => f.toString().replace(/^export /, "")).join("\n");

// ---- page --------------------------------------------------------------------------------------------------------

const CSS = `<style>
.ap { display: grid; grid-template-columns: 260px minmax(0, 1fr) 290px; gap: 16px; align-items: start;
  width: min(1320px, 100vw - 32px); margin-left: calc(50% - min(660px, 50vw - 16px)); }
.ap-ctl, .ap-res { font-size: 0.92rem; }
.ap-ctl label.ap-l, .ap-res .ap-l { display: block; font-size: 0.78rem; font-weight: 600; color: var(--muted); margin: 10px 0 4px; text-transform: uppercase; letter-spacing: 0.03em; }
.ap select { width: 100%; font: inherit; padding: 5px 6px; }
.ap-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.ap-chip { font: inherit; font-size: 0.85rem; border: 1px solid #c9ced6; background: #fff; border-radius: 14px; padding: 3px 9px; cursor: pointer; min-width: 34px; }
.ap-chip[aria-pressed="true"] { background: var(--ink); color: #fff; border-color: var(--ink); }
.ap-chip.on:not([aria-pressed="true"]) { border-color: #4269d0; box-shadow: inset 0 0 0 1px #4269d0; }
.ap-row { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 6px; margin: 6px 0; }
.ap-ctl input[type=range] { width: 100%; }
.ap-val { font-variant-numeric: tabular-nums; min-width: 3.2em; text-align: right; font-weight: 600; }
.ap-map { height: 600px; }
.ap-main { font-size: 2.2rem; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.ap-main small { font-size: 1rem; font-weight: 400; color: var(--muted); }
.ap-sub { color: var(--muted); font-size: 0.85rem; }
.ap-key { display: flex; gap: 10px; align-items: center; font-size: 0.8rem; color: var(--muted); margin-top: 6px; flex-wrap: wrap; }
.ap-key i { display: inline-block; width: 12px; height: 12px; border-radius: 50%; margin-right: 3px; vertical-align: -1px; }
.ap-more { margin-top: 8px; } .ap-more summary { cursor: pointer; font-size: 0.88rem; color: var(--muted); margin-bottom: 6px; }
.ap-tbl { width: 100%; border-collapse: collapse; font-size: 0.88rem; font-variant-numeric: tabular-nums; }
.ap-tbl th, .ap-tbl td { white-space: nowrap; padding: 3px 4px; text-align: right; border-bottom: 1px solid var(--rule); }
.ap-tbl th:first-child, .ap-tbl td:first-child { text-align: left; }
.ap-tbl td.up { color: #4269d0; font-weight: 600; }
.ap-rule { border: 0; border-top: 1px solid var(--rule); margin: 14px 0 4px; }
.ap-ct { font-size: 1.4rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.ap-reset { margin-top: 12px; font: inherit; font-size: 0.85rem; background: none; border: 0; text-decoration: underline; cursor: pointer; padding: 0; color: var(--ink); }
@media (max-width: 900px) {
  .ap { grid-template-columns: 1fr; width: auto; margin-left: 0; }
  .ap-map { height: 52vh; order: 0; }
  .ap-res { order: 1; }
  .ap-ctl { order: 2; }
  .ap-mapwrap { order: 0; }
}
</style>`;

export function render() {
  const areaOpts = AREAS.map((a) => `<option value="${esc(a.slug)}">${esc(a.area)}</option>`).join("");
  const body = `${CSS}${MAP_HEAD}
<h1 class="title">Muni Changes for a Neighborhood ${EARLY_PREVIEW}</h1>
<div class="ap">
  <div class="ap-ctl">
    <label class="ap-l" for="ap-area">Neighborhood</label>
    <select id="ap-area">${areaOpts}</select>
    <span class="ap-l">Trip</span>
    <div class="ap-chips" role="group" aria-label="Trip">
      <button class="ap-chip" data-trip="w" aria-pressed="true">Commute</button>
      <button class="ap-chip" data-trip="h" aria-pressed="false">High school</button>
    </div>
    <span class="ap-l">Line to change</span>
    <div class="ap-chips" id="ap-lines" role="group" aria-label="Line to change"></div>
    <div id="ap-line-ctl">
      <div class="ap-row"><label for="ap-k">Buses per hour</label><span class="ap-val" id="ap-kv"></span></div>
      <input type="range" id="ap-k" min="1" max="3" step="0.25" value="1">
      <div class="ap-row"><label for="ap-p">Faster riding</label><span class="ap-val" id="ap-pv"></span></div>
      <input type="range" id="ap-p" min="0" max="30" step="5" value="0">
      <details class="ap-more"><summary>More changes</summary>
        <div class="ap-chips" role="group" aria-label="Where faster">
          <button class="ap-chip" data-scope="area" aria-pressed="true">Faster in neighborhood</button>
          <button class="ap-chip" data-scope="line" aria-pressed="false">Whole line</button>
        </div>
        <div class="ap-row" id="ap-st-row"><label for="ap-st">Fewer stops here</label><input type="checkbox" id="ap-st"></div>
        <div class="ap-row"><label for="ap-new" id="ap-new-l">New direct route</label><input type="checkbox" id="ap-new"></div>
      </details>
    </div>
    <button class="ap-reset" id="ap-reset" type="button">Clear all changes</button>
  </div>
  <div class="ap-mapwrap"><div class="glmap ap-map" id="ap-map" role="img" aria-label="Map of the neighborhood's homes, shaded by the share with a convenient Muni trip"></div>
    <div class="ap-key"><span><i style="background:var(--seq-1)"></i>Few convenient</span><span><i style="background:var(--seq-2)"></i>Some</span><span><i style="background:var(--seq-3)"></i>Most</span><span><i style="background:#fff;box-shadow:inset 0 0 0 2.5px #4269d0"></i>More convenient</span><span><i style="background:#4269d0;border-radius:0;height:4px"></i>Changed line</span></div>
  </div>
  <div class="ap-res" aria-live="polite">
    <span class="ap-l" id="ap-main-l">More with a convenient trip</span>
    <div class="ap-main" id="ap-main"></div>
    <span class="ap-l">Convenient by Muni, by car at home</span>
    <table class="ap-tbl" id="ap-tbl"></table>
    <hr class="ap-rule">
    <span class="ap-l">Car trips replaced a day</span>
    <div class="ap-ct" id="ap-cartrips"></div>
    <div class="ap-sub">New riders anywhere on the changed lines, from measured studies</div>
  </div>
</div>
<script>window.AP_DATA = {}; window.AP_DATA[${inlineJson(FIRST.slug)}] = ${readArea(FIRST.slug).replace(/</g, "\\u003c")};</script>
<script>
${SCEN_JS}
(function () {
  var BASE = ${inlineJson(path)};
  var FIRST = ${inlineJson(FIRST.slug)};
  var st = { area: FIRST, trip: "w", line: null, S: { lines: {}, newRoute: false } };
  var D, M, map, base, baseMins;
  // The view in the address (tool UX rule 18): area, trip, the selected line, each changed line as
  // id~buses per hour~faster %~a(rea) or l(ine)~fewer stops, the new route, and the map's view (sfMap.viewTo).
  var Q0 = new URLSearchParams(location.search);
  if (Q0.get("area") && document.querySelector('#ap-area option[value="' + Q0.get("area").replace(/[^a-z0-9-]/g, "") + '"]')) st.area = Q0.get("area");
  if (Q0.get("trip") === "h") st.trip = "h";
  function fromUrl() {
    var ids = D.lines.map(function (l) { return l.id; });
    if (ids.indexOf(Q0.get("line")) >= 0) st.line = Q0.get("line");
    (Q0.get("chg") || "").split(",").forEach(function (c) {
      var f = c.split("~"), id = decodeURIComponent(f[0] || "");
      if (ids.indexOf(id) < 0) return;
      st.S.lines[id] = { k: Math.min(3, Math.max(1, +f[1] || 1)), p: Math.min(30, Math.max(0, +f[2] || 0)), scope: f[3] === "l" ? "line" : "area", stops: f[4] === "1" };
    });
    st.S.newRoute = Q0.get("new") === "1" && !!D.newRoute;
  }
  function writeUrl() {
    var q = new URLSearchParams(location.search);
    ["area", "trip", "line", "chg", "new"].forEach(function (k) { q.delete(k); });
    if (st.area !== FIRST) q.set("area", st.area);
    if (st.trip !== "w") q.set("trip", st.trip);
    if (D && D.lines.length && st.line !== D.lines[0].id) q.set("line", st.line);
    var chg = Object.keys(st.S.lines).map(function (id) { var x = st.S.lines[id]; return [encodeURIComponent(id), x.k, x.p, x.scope === "line" ? "l" : "a", x.stops ? 1 : 0].join("~"); });
    if (chg.length) q.set("chg", chg.join(","));
    if (st.S.newRoute) q.set("new", "1");
    if (map) sfMap.viewTo(q, map);
    var s = q.toString() ? "?" + q : "";
    if (s !== location.search) history.replaceState(null, "", location.pathname + s + location.hash);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: s + location.hash }));
  }
  var fmt = function (x) { return Math.round(x).toLocaleString("en-US"); };
  var pct = function (a, b) { return b ? Math.round(100 * a / b) + "%" : "0%"; };
  function load(slug, then) {
    if (window.AP_DATA[slug]) return then(window.AP_DATA[slug]);
    var s = document.createElement("script"); s.src = BASE + "/" + slug + ".js"; s.onload = function () { then(window.AP_DATA[slug]); }; document.head.appendChild(s);
  }
  function lineSet(id) { return st.S.lines[id] || { k: 1, p: 0, scope: "area", stops: false }; }
  function changed(s) { return s.k > 1 || s.p > 0 || s.stops; }
  function drawLines() {
    var box = document.getElementById("ap-lines");
    box.innerHTML = D.lines.map(function (l) {
      return '<button class="ap-chip' + (changed(lineSet(l.id)) ? " on" : "") + '" data-line="' + l.id + '" aria-pressed="' + (l.id === st.line) + '" title="' + (l.long || "") + '">' + l.name + "</button>";
    }).join("");
    var s = lineSet(st.line), L = D.lines.find(function (l) { return l.id === st.line; });
    document.getElementById("ap-k").value = s.k;
    document.getElementById("ap-p").value = s.p;
    var hw = L && L.headway ? Math.min.apply(null, Object.values(L.headway)) : null;
    document.getElementById("ap-kv").textContent = (s.k === 1 ? "Today" : s.k + "\u00d7") + (hw ? " (" + Math.round(60 / hw * s.k) + "/hr)" : "");
    document.getElementById("ap-pv").textContent = s.p + "%";
    document.querySelectorAll("[data-scope]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.scope === s.scope)); });
    document.getElementById("ap-st").checked = !!s.stops;
    document.getElementById("ap-st-row").style.visibility = L && L.stopsDropped ? "visible" : "hidden";
    document.getElementById("ap-new").checked = st.S.newRoute;
    document.getElementById("ap-new").disabled = !D.newRoute;
    writeUrl();
  }
  function update() {
    var mins = scenario(D, M, st.S), T = tally(D, mins)[st.trip], T0 = base[st.trip];
    var gain = T.yes - T0.yes;
    document.getElementById("ap-main").innerHTML = (gain >= 0 ? "+" : "") + fmt(gain) + " <small>of " + fmt(T.all) + "</small>";
    document.getElementById("ap-main-l").textContent = st.trip === "w" ? "More commuters convenient" : "More students convenient";
    var c0 = T0.carless, c1 = T0.all - T0.carless;
    function row(label, a, b, of) {
      return "<tr><td>" + label + "</td><td>" + fmt(a) + "</td><td" + (Math.round(b) > Math.round(a) ? ' class="up"' : "") + ">" + fmt(b) + "</td><td>" + pct(b, of) + "</td></tr>";
    }
    document.getElementById("ap-tbl").innerHTML = "<thead><tr><th></th><th>Today</th><th>With changes</th><th>Share</th></tr></thead><tbody>" +
      row("No car", T0.carlessYes, T.carlessYes, c0) + row("Has a car", T0.yes - T0.carlessYes, T.yes - T.carlessYes, c1) +
      row("All", T0.yes, T.yes, T.all) + "</tbody>";
    var ct = carTrips(D, st.S);
    document.getElementById("ap-cartrips").textContent = fmt(ct[1]);
    paint(mins);
    drawLines();
  }
  function paint(mins) {
    if (!map || !map.getSource("homes")) return;
    var agg = D.origins.map(function () { return [0, 0, 0]; });
    D.pairs.forEach(function (p, k) {
      if (p[0] !== st.trip) return;
      var a = agg[p[6]], m = mins[k], m0 = baseMins[k]; a[1] += p[1];
      if (p[2] > 0) { a[2] += p[1] * share(m0, p[7], D.cuts[p[0]] * p[2]); a[0] += p[1] * share(m, p[7], D.cuts[p[0]] * p[2]); }
    });
    var f = D.origins.map(function (o, i) { return { type: "Feature", properties: { n: agg[i][1], s: agg[i][1] ? agg[i][0] / agg[i][1] : -1, g: agg[i][0] - agg[i][2] >= 0.5 ? 1 : 0 }, geometry: { type: "Point", coordinates: o } }; })
      .filter(function (x) { return x.properties.n > 0; });
    map.getSource("homes").setData(sfMap.collection(f));
    var ch = D.lines.filter(function (l) { return changed(lineSet(l.id)) && l.shape; }).map(function (l) {
      return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: l.shape } };
    });
    if (st.S.newRoute && D.newRoute) ch.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: D.newRoute.coords } });
    map.getSource("changed").setData(sfMap.collection(ch));
  }
  function bounds() {
    var xs = [], ys = [];
    D.outline.forEach(function (r) { r.forEach(function (c) { xs.push(c[0]); ys.push(c[1]); }); });
    return [[Math.min.apply(null, xs), Math.min.apply(null, ys)], [Math.max.apply(null, xs), Math.max.apply(null, ys)]];
  }
  function setArea(data, opening) {
    D = data; M = leverMaps(D); baseMins = scenario(D, M, { lines: {} }); base = tally(D, baseMins);
    st.S = { lines: {}, newRoute: false }; st.line = D.lines.length ? D.lines[0].id : null;
    if (opening) fromUrl();
    document.getElementById("ap-new-l").textContent = D.newRoute ? "New direct route, " + D.newRoute.miles.toFixed(1) + " mi" : "New direct route";
    if (map && map.sfLoaded) {
      map.getSource("area").setData({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: D.outline } });
      map.getSource("lines").setData(sfMap.collection(D.lines.filter(function (l) { return l.shape; }).map(function (l) {
        return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: l.shape } }; })));
      map.fitBounds(bounds(), { padding: 30, duration: 0 });
    }
    update();
  }
  function setLine(patch) {
    var s = Object.assign({}, lineSet(st.line), patch);
    if (changed(s) || s.scope !== "area") st.S.lines[st.line] = s; else delete st.S.lines[st.line];
    update();
  }
  document.getElementById("ap-area").addEventListener("change", function (e) { st.area = e.target.value; load(st.area, setArea); });
  document.querySelectorAll("[data-trip]").forEach(function (b) { b.addEventListener("click", function () {
    st.trip = b.dataset.trip; document.querySelectorAll("[data-trip]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); update(); }); });
  document.getElementById("ap-lines").addEventListener("click", function (e) { var b = e.target.closest("[data-line]"); if (b) { st.line = b.dataset.line; drawLines(); } });
  document.getElementById("ap-k").addEventListener("input", function (e) { setLine({ k: +e.target.value }); });
  document.getElementById("ap-p").addEventListener("input", function (e) { setLine({ p: +e.target.value }); });
  document.querySelectorAll("[data-scope]").forEach(function (b) { b.addEventListener("click", function () { setLine({ scope: b.dataset.scope }); }); });
  document.getElementById("ap-st").addEventListener("change", function (e) { setLine({ stops: e.target.checked }); });
  document.getElementById("ap-new").addEventListener("change", function (e) { st.S.newRoute = e.target.checked; update(); });
  document.getElementById("ap-reset").addEventListener("click", function () { st.S = { lines: {}, newRoute: false }; update(); });
  document.getElementById("ap-area").value = st.area;
  document.querySelectorAll("[data-trip]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.trip === st.trip)); });
  load(st.area, function (data) {
  setArea(data, true);
  map = sfMap.create(document.getElementById("ap-map"), { bounds: bounds(), padding: function () { return 30; } });
  sfMap.keepView(map, writeUrl);
  if (map) map.on("load", function () {
    map.addSource("area", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: D.outline } } });
    map.addSource("lines", { type: "geojson", data: sfMap.collection([]) });
    map.addSource("changed", { type: "geojson", data: sfMap.collection([]) });
    map.addSource("homes", { type: "geojson", data: sfMap.collection([]) });
    map.addLayer({ id: "area", type: "line", source: "area", paint: { "line-color": "#15181c", "line-width": 1.5, "line-dasharray": [2, 2] } });
    map.addLayer({ id: "lines", type: "line", source: "lines", paint: { "line-color": "#9498a0", "line-width": 1.5, "line-opacity": 0.7 } });
    map.addLayer({ id: "changed", type: "line", source: "changed", paint: { "line-color": "#4269d0", "line-width": 4 } });
    map.addLayer({ id: "homes", type: "circle", source: "homes", paint: {
      "circle-radius": ["interpolate", ["linear"], ["sqrt", ["get", "n"]], 1, 2.5, 30, 9],
      "circle-color": ["step", ["get", "s"], sfMap.token("--seq-1"), 0.34, sfMap.token("--seq-2"), 0.67, sfMap.token("--seq-3")],
      "circle-stroke-color": ["case", ["==", ["get", "g"], 1], "#4269d0", "#fff"],
      "circle-stroke-width": ["case", ["==", ["get", "g"], 1], 2.5, 0.5], "circle-opacity": 0.9 } });
    map.getSource("lines").setData(sfMap.collection(D.lines.filter(function (l) { return l.shape; }).map(function (l) {
      return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: l.shape } }; })));
    update();
  });
  });
})();
</script>`;
  return page({
    mapTool: true,
    title: draftTitle("Muni Changes for a Neighborhood"),
    description: "Change the Muni lines that serve a San Francisco neighborhood and see how many more residents get a Muni trip convenient compared with driving.",
    path,
    body,
    dataUpdated,
    about: { href: `${path}/about`, label: "About the data" },
  });
}

/** Each other neighborhood's data as a .js file the page loads by script tag on a pick. */
export function pages() {
  return AREAS.filter((a) => a.slug !== FIRST.slug).map((a) => ({
    path: `${path}/${a.slug}.js`, file: `${path.slice(1)}/${a.slug}.js`, sitemap: false,
    html: `window.AP_DATA = window.AP_DATA || {}; window.AP_DATA[${JSON.stringify(a.slug)}] = ${readArea(a.slug)};\n`,
  }));
}
