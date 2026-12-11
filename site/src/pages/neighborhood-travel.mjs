// How Residents Travel: One City, Many Neighborhoods. One column article in
// Bryan's order (2026-11-30): Safety (traffic stress for walking, biking,
// driving and Muni, then crime), then Convenience (how workers get to work,
// time to get downtown, Muni frequency near home). Each section is a heading,
// one to three sourced sentences, then its chart or map. No control changes
// what the page says. Pointing at a tract (tapping on a phone) gives its figure.
//
// Bryan, 2026-11-30, on the old 20-button picker: "too eclectic and hard to deal with", and the outline:
// "One column article, with headings and subheadings." The mode maps share one scale (Bryan, 2026-11-13, on
// the whitepaper's nhood-modes maps), so their colours compare directly; the four City Hall maps do too.
//
// Maps are drawn when they scroll near the screen, so the page doesn't open a dozen maps at once.

import fs from "node:fs";
import nodePath from "node:path";
import { page } from "../layout.mjs";
import { MAP_HEAD, inlineJson } from "../maplibre.mjs";
import { Plot, plotSVG } from "../plot.mjs";
import { D, R, MEASURES, UNITS, MODES, RANGE, CITY, RAMP, NONE, READ, SOURCES } from "../neighborhood-travel.mjs";

export const path = "/transportation/how-residents-travel";
export const file = "transportation/how-residents-travel/index.html";
export const listing = {
  title: "How Residents Travel",
  line: "How many San Franciscans live a short walk from daily places, how many would be comfortable biking there, how safe they feel, how they get to work and how long it takes to get downtown.",
  parent: "section",
  order: 3,
};
// The date the lists show beside this page, the same one its "Data updated" line gives (src/page-dates.mjs).
export const dataUpdated = READ;
const ABOUT = `${path}/about`;
const TITLE = "How Residents Travel: One City, Many Neighborhoods";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const a = (href, text) => `<a href="${href}">${text}</a>`;
// Counts of people to two figures: 611,848 reads 610,000.
const sig2 = (n) => {
  if (!n) return "0";
  const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(n))) - 1));
  return (Math.round(n / p) * p).toLocaleString("en-US");
};
const longDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const pct = (n, of) => `${Math.round((100 * n) / of)}%`;

// The city's extent, from the tract outlines.
function bounds() {
  let x = 0, y = 0, w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const d = D.outline.d;
  for (let k = 0; k < d.length; k += 2) {
    x += d[k]; y += d[k + 1];
    if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
  }
  return [[w / 1e5, s / 1e5], [e / 1e5, n / 1e5]];
}

const M = Object.fromEntries(MEASURES.map(([k, title, fmt, group, src, short]) => [k, { k, title, short, fmt, src, unit: UNITS[k] || "" }]));
const fmt = (k, v) => {
  if (v == null) return "no figure";
  switch (M[k].fmt) {
    case "pct": return `${Math.round(100 * v)}%`;
    case "pctw": return `${Math.round(v)}%`;
    case "min": return `${Math.round(v)} min`;
    case "min1": return `${v.toFixed(1)} min`;
    default: return String(v);
  }
};
// The resident-weighted median across tracts, for a minutes map's citywide figure.
const median = (k) => {
  const rows = D.metrics[k].map((v, i) => [v, D.pop[i]]).filter(([v]) => v != null).sort((x, y) => x[0] - y[0]);
  const half = rows.reduce((t, r) => t + r[1], 0) / 2;
  let run = 0;
  for (const [v, p] of rows) { run += p; if (run >= half) return v; }
  return null;
};

// ---- short walks and comfortable rides ------------------------------------------------------------------------------------------------

const KIND_LABEL = { work: "Work in SF", grocery: "Grocery store", library: "Library", park: "Park", commercial: "Commercial district", elementary: "Elementary school", high: "High school" };
const DARK = RAMP[RAMP.length - 1], MID = RAMP[3], LIGHT = RAMP[1];
// Biking leaves Work to its own 2x2 below the chart (workGrid), so the chart lists daily places only.
function calmRows(mode) {
  return R.kinds.filter(([k]) => !(mode === "bike" && k === "work")).map(([k]) => {
    const [short, comf] = R.comfort[mode][k];
    const of = k === "work" ? R.commuters : R.residents;
    return { k, label: KIND_LABEL[k], short, comf, of };
  });
}
// One row a kind of place: the label and its figure on a line, the bar under it. The light bar is everyone within
// the time on any street. Biking adds a dark bar, the residents expected to be comfortable making the trip. Walking
// counts by time alone (Bryan, 2026-12-08), so it shows only how many have a short walk. Bar length is the share of the row's people.
function calmChart(mode, W) {
  const rows = calmRows(mode), walk = mode === "walk";
  const H = 50 * rows.length + 8;
  const y = { domain: rows.map((r) => r.label), range: [8, H], axis: null, padding: 0 };
  return plotSVG({
    width: W, height: H, marginLeft: 0, marginRight: 0, marginTop: 8, marginBottom: 0,
    x: { domain: [0, 1], axis: null }, y,
    marks: [
      Plot.barX(rows, { x1: 0, x2: () => 1, y: "label", fill: "#f1f3f5", insetTop: 24, insetBottom: 8 }),
      Plot.barX(rows, { x1: 0, x2: (r) => r.short / r.of, y: "label", fill: walk ? MID : LIGHT, insetTop: 24, insetBottom: 8 }),
      ...(walk ? [] : [Plot.barX(rows, { x1: 0, x2: (r) => r.comf / r.of, y: "label", fill: DARK, insetTop: 24, insetBottom: 8 })]),
      Plot.text(rows, { x: 0, y: "label", text: "label", textAnchor: "start", dy: -10, fill: "var(--ink)", fontWeight: 600, fontSize: 13.5 }),
      Plot.text(rows, { x: 1, y: "label", text: (r) => (walk ? sig2(r.short) : `${sig2(r.comf)} of ${sig2(r.short)}`), textAnchor: "end", dy: -10, fill: "var(--ink)", fontSize: 13.5 }),
    ],
  }, { className: "nt-bars", label: walk ? `Walking: residents with a walk of ${R.params.short_min} minutes or less, by kind of place` : `Biking: residents expected to be comfortable on a ${R.params.short_min}-minute ride, by kind of place` });
}
// Work by bike: the commute within 15 and 30 minutes, by bike at 10 mph and e-bike at 15 mph (Bryan, 2026-11-30:
// "For work, let's score vs. 15 minute and 30 minute using bike or e-bike"). Each cell leads with the residents
// expected to be comfortable, out of those whose job is that close on any street, and repeats the chart's bar.
function workGrid() {
  const W = R.work_bike, mins = R.params.work_min.map(String);
  const cols = [["bike", `Bike, ${R.params.ride_mph} mph`], ["ebike", `E-bike, ${R.params.ebike_mph} mph`]];
  const cell = (key, m) => {
    const [short, comf] = W[key][m];
    const bar = (v, c) => `<span style="width:${(100 * v / R.commuters).toFixed(1)}%;background:${c}"></span>`;
    return `<td><b>${sig2(comf)}</b> <span class="of">of ${sig2(short)} (${pct(comf, short)})</span><span class="nt-wbar">${bar(short, LIGHT)}${bar(comf, DARK)}</span></td>`;
  };
  return `<table class="nt-work"><thead><tr><th></th>${cols.map(([, l]) => `<th scope="col">${l}</th>`).join("")}</tr></thead><tbody>${mins.map((m) => `<tr><th scope="row">${m} min</th>${cols.map(([k]) => cell(k, m)).join("")}</tr>`).join("")}</tbody></table>`;
}
const both = (fn) => `<div class="cw">${fn(640)}</div><div class="cn">${fn(350)}</div>`;
const calmKey = () => `<p class="nt-legend-line"><span><span class="sw" style="background:${DARK}"></span>Expected to be comfortable making it</span><span><span class="sw" style="background:${LIGHT}"></span>${R.params.short_min} minutes or less on any street</span></p>`;

const W_ = R.comfort.walk, B_ = R.comfort.bike;
const EMC = R.comfort_basis.emc_share;
const p100 = (x) => `${Math.round(100 * x)}%`;
const P = R.params;
const walkMph = Math.round((P.walk_fpm * 60) / 5280 * 10) / 10;

// ---- maps -------------------------------------------------------------------------------------------------------

const grad = `linear-gradient(to right,${RAMP.join(",")})`;
function key(k, { hi = RANGE[k], city = CITY[k], cityLabel = "SF" } = {}) {
  const x = city == null ? null : Math.max(0, Math.min(1, city / hi));
  const none = D.metrics[k].some((v) => v == null);
  const over = D.metrics[k].some((v) => v != null && v > hi);
  return `<div class="nt-key"><span>${fmt(k, 0)}</span><span class="nt-ramp" style="background:${grad}">${x == null ? "" : `<span class="tick" style="left:calc(${(100 * x).toFixed(1)}% - 1px)"></span>`}</span><span>${over ? fmt(k, hi).replace(/^([\d.]+%?)/, "$1+") : fmt(k, hi)}</span>${x == null ? "" : `<span>| ${cityLabel} ${fmt(k, city)}</span>`}${none ? `<span class="nd"><span class="none"></span>no figure</span>` : ""}</div>`;
}
const mapEl = (k, hi, label) => `<div class="glmap" data-ntmap="${k}" data-hi="${hi}" role="region" aria-label="${esc(label)}"></div>`;
// One map at the width of the text.
const oneMap = (k, src) => `<figure class="nt-one">${key(k)}${mapEl(k, RANGE[k], `Map of ${M[k].title.toLowerCase()} by tract`)}<figcaption class="nt-src">${src}</figcaption></figure>`;

// The five ways to work, on one scale, plus the shared key in the sixth cell.
const modeHi = RANGE[MODES[0]];
const modePanels = MODES.map((k) => `<div class="nt-panel"><h4>${esc(M[k].short)} <span class="u">SF ${fmt(k, CITY[k])}</span></h4>${mapEl(k, modeHi, `Map of the share who ${M[k].short.toLowerCase()}`)}</div>`).join("")
;

// City Hall by each way, on one scale: 0 to an hour, with an hour or more in the darkest band.
const CH = ["cityhall_muni", "cityhall_bike", "cityhall_car", "cityhall_walk"];
const CH_NAME = { cityhall_muni: "Muni", cityhall_bike: "Bike", cityhall_car: "Car", cityhall_walk: "Walk" };
const CH_HI = 60;   // Bryan, 2026-11-30: "Just make 60+ minutes a single band to get more detail on the lower levels"
const chPanels = CH.map((k) => `<div class="nt-panel"><h4>${CH_NAME[k]} <span class="u">${fmt(k, median(k))} for the typical resident</span></h4>${mapEl(k, CH_HI, `Map of ${M[k].title.toLowerCase()}`)}</div>`).join("");

const crime = R.crime;
// Muni near home in four ordered bands, darkest best, sampled from the page's one sequential ramp
// (Bryan, 2026-11-30: "Color this categorically by 5 minutes or better, 6-10 minutes, 10-15 minutes, longer").
const MB_LABEL = ["5 minutes or better", "6 to 10 minutes", "11 to 15 minutes", "Longer or no stop"];
const MB_COLOR = [RAMP[5], RAMP[3], RAMP[1], "#f3f5f8"];
// The night map's scale: 0 to the highest neighborhood, rounded up to a ten.
const NIGHT_HI = Math.ceil(Math.max(...R.night.night.filter((v) => v != null)) / 10) * 10;
const CRIME_HI = 10;

// Traffic Stress block map: residential blocks with a real rush-hour figure (counted, modelled, or a count carried
// along the same street), split at 100 cars, the rest gray (Bryan, 2026-11-30, "Counted blocks only").
// site/data/residential-traffic-map.json, by tools/travel/residential-traffic-map.py; the page fetches it.
const TRAFFIC_FILE = nodePath.join(import.meta.dirname, "..", "..", "data", "residential-traffic-map.json");
// Every populated census block's outline and Muni frequency (tools/travel/daily-trips-site.py).
const BLOCKS_PATH = `${path}/blocks.json`;
const BLOCKS_FILE = nodePath.join(import.meta.dirname, "..", "..", "data", "daily-trips.json");
const TRAFFIC_PATH = `${path}/residential-traffic.json`;
const TM = JSON.parse(fs.readFileSync(TRAFFIC_FILE, "utf8"));
const TM_COLOR = ["#4269d0", "#efb118", "#b4bac2"];   // observable10's two-way split, then gray for no real figure
const TM_LABEL = [`Over ${TM.over} cars an hour`, `${TM.over} or fewer`, "No real figure"];
const miles = (x) => `${Math.round(x)} miles`;

const CSS = `<style>
.nt-art h2 { margin-top: 2.2em; }
.nt-art h3 { margin-top: 1.6em; }
.nt-art h4 { margin: 1.4em 0 0.3em; font-size: 1rem; }
.nt-art .nt-toc { font-size: 0.92rem; margin: 10px 0 0; padding-left: 1.1em; }
.nt-legend-line { font-size: 0.84rem; color: var(--muted); margin: 6px 0 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.nt-legend-line > span { white-space: nowrap; margin-right: 10px; }
.nt-legend-line .sw { display: inline-block; width: 14px; height: 10px; border-radius: 2px; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.12); margin-right: 5px; vertical-align: -1px; }
.nt-art .plot-chart.nt-bars { margin: 4px 0 2px; }
.nt-work { border-collapse: collapse; margin: 8px 0 4px; width: 100%; max-width: 640px; table-layout: fixed; font-variant-numeric: tabular-nums; }
.nt-work th, .nt-work td { text-align: left; vertical-align: top; padding: 6px 12px 8px 0; font-size: 0.86rem; text-transform: none; letter-spacing: normal; }
.nt-work thead th { font-weight: 600; color: var(--ink); }
.nt-work tbody th { font-weight: 600; width: 64px; }
.nt-work td b { font-size: 1.25rem; font-weight: 600; color: var(--ink); }
.nt-work td .of { display: block; color: var(--muted); font-size: 0.8rem; }
.nt-wbar { position: relative; display: block; height: 10px; margin-top: 5px; background: #f1f3f5; border-radius: 2px; overflow: hidden; }
.nt-wbar span { position: absolute; left: 0; top: 0; bottom: 0; }
@media (max-width: 640px) { .nt-work tbody th { width: 52px; } }
.cn { display: none; }
@media (max-width: 640px) { .cw { display: none; } .cn { display: block; } }
.nt-src { margin: 4px 0 0; font-size: 0.78rem; color: var(--muted); line-height: 1.35; }
.nt-src a { color: inherit; }
.nt-one { margin: 10px 0 6px; }
.nt-one .glmap { height: min(520px, 90vw); }
.nt-one .nt-legend-line b { font-variant-numeric: tabular-nums; color: var(--ink); }
.nt-key { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; font-size: 0.78rem; color: var(--muted); margin: 0 0 5px; font-variant-numeric: tabular-nums; }
.nt-ramp { position: relative; flex: 0 1 200px; min-width: 120px; height: 10px; border-radius: 2px; }
.nt-ramp .tick { position: absolute; top: -3px; width: 2px; height: 16px; background: var(--ink); }
/* a swatch and its words stay on one line */
.nt-key .nd { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.nt-key .none { display: inline-block; width: 11px; height: 10px; background: ${NONE}; border-radius: 2px; margin-left: 4px; }
.nt-grid { display: grid; gap: 10px; margin: 10px 0 6px; }
.nt-grid.g3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.nt-grid.g4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.nt-panel { min-width: 0; }
.nt-panel h4 { margin: 0 0 4px; font-size: 0.9rem; font-weight: 600; line-height: 1.25; font-family: inherit; }
.nt-panel h4 .u { font-weight: 400; color: var(--muted); font-size: 0.8rem; }
.nt-panel .glmap { height: 300px; }
.nt-panel-key { display: flex; flex-direction: column; justify-content: center; }
.nt-grid .glmap .maplibregl-ctrl-top-right { display: none; }
.nt-grid .maplibregl-ctrl-attrib { font-size: 0.58rem; line-height: 1.2; }
.nt-one .glmap.nt-tm { height: min(600px, 110vw); }
.nt-pop { font-size: 0.82rem; line-height: 1.3; }
.nt-pop b { font-weight: 600; }
@media (max-width: 900px) { .nt-grid.g4 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) {
  .nt-grid.g3, .nt-grid.g4 { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .nt-panel .glmap { height: 190px; }
  .nt-panel h4 { font-size: 0.82rem; }
  .nt-panel h4 .u { display: block; font-size: 0.74rem; }
}
</style>`;

const CONFIG = {
  bounds: bounds(), ramp: RAMP, none: NONE,
  fmt: Object.fromEntries(Object.values(M).map((m) => [m.k, m.fmt])),
  title: Object.fromEntries(Object.values(M).map((m) => [m.k, m.title])),
  crimeHi: CRIME_HI, tmColor: TM_COLOR,
};
const KEYS = [...MODES, ...CH].filter((k) => D.metrics[k]);
// The tract data the maps colour, inlined: 241 tracts. The stops carry [lon, lat, reports a year], fewest first so
// the busiest draw on top.
const DATA = {
  hood: D.hood, hoods: D.hoods, geoid: D.geoid, outline: D.outline,
  metrics: Object.fromEntries(KEYS.map((k) => [k, D.metrics[k]])),
  muniBand: R.muni.band, mbColor: MB_COLOR, mbLabel: MB_LABEL,
  night: { name: R.night.name, v: R.night.night, moe: R.night.moe, outline: R.night.outline },
  stops: crime.stops.map(([lon, lat, n]) => [lon, lat, n]).sort((x, y) => x[2] - y[2] || x[0] - y[0] || x[1] - y[1]),
};

const SCRIPT = `<script type="application/json" id="nt-config">${inlineJson(CONFIG)}</script>
<script type="application/json" id="nt-data">${inlineJson(DATA)}</script>
<script>
(function () {
  var C = JSON.parse(document.getElementById("nt-config").textContent);
  var D = JSON.parse(document.getElementById("nt-data").textContent);
  function fmt(k, v) {
    if (v == null) return "no figure";
    switch (C.fmt[k]) {
      case "pct": return Math.round(100 * v) + "%";
      case "pctw": return Math.round(v) + "%";
      case "min": return Math.round(v) + " min";
      case "min1": return v.toFixed(1) + " min";
    }
    return String(v);
  }
  var escH = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
  var feats = null;
  function tracts() {
    if (feats) return feats;
    var runs = sfMap.decode({ n: D.outline.n, d: D.outline.d }), k = 0;
    feats = [];
    for (var i = 0; i < D.geoid.length; i++) {
      var polys = D.outline.shape[i].map(function (rings) { var p = runs.slice(k, k + rings); k += rings; return p; });
      var props = { i: i };
      Object.keys(D.metrics).forEach(function (m) { props[m] = D.metrics[m][i]; });
      feats.push({ type: "Feature", properties: props, geometry: { type: "MultiPolygon", coordinates: polys } });
    }
    return feats;
  }
  function ramp(hi, field) {
    var stops = [];
    C.ramp.forEach(function (c, j) { stops.push(hi * j / (C.ramp.length - 1), c); });
    return ["interpolate", ["linear"], ["get", field]].concat(stops);
  }
  function popup(m, lngLat, html) {
    if (!m.sfPop) m.sfPop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: "240px", offset: 8 });
    m.sfPop.setLngLat(lngLat).setHTML('<div class="nt-pop">' + html + "</div>").addTo(m);
  }
  function tractMap(el, k, hi) {
    var m = sfMap.create(el, { bounds: C.bounds, padding: function () { return { top: 6, bottom: 22, left: 6, right: 6 }; }, maxZoom: 16 });
    if (!m) return;
    m.on("load", function () {
      var before = sfMap.under(m);
      m.addSource("t", { type: "geojson", data: sfMap.collection(tracts()) });
      m.addLayer({ id: "t-fill", type: "fill", source: "t", paint: { "fill-color": ["case", ["==", ["get", k], null], C.none, ramp(hi, k)],
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.85, 15, 0.55] } }, before);
      m.addLayer({ id: "t-edge", type: "line", source: "t", paint: { "line-color": "#ffffff", "line-width": 0.5, "line-opacity": 0.9 } }, before);
      m.addLayer({ id: "t-sel", type: "line", source: "t", filter: ["==", ["get", "i"], -1], paint: { "line-color": sfMap.token("--ink"), "line-width": 2 } }, before);
      function show(e) {
        var f = e.features && e.features[0];
        if (!f) return;
        var i = f.properties.i;
        m.setFilter("t-sel", ["==", ["get", "i"], i]);
        popup(m, e.lngLat, "<b>" + escH(D.hoods[D.hood[i]]) + "</b><br>" + escH(C.title[k]) + ": " + fmt(k, D.metrics[k][i]));
      }
      m.on("mousemove", "t-fill", function (e) { m.getCanvas().style.cursor = "pointer"; show(e); });
      m.on("click", "t-fill", show);
      m.on("mouseleave", "t-fill", function () { m.getCanvas().style.cursor = ""; m.setFilter("t-sel", ["==", ["get", "i"], -1]); if (m.sfPop) m.sfPop.remove(); });
    });
  }
  function stopMap(el) {
    var m = sfMap.create(el, { bounds: C.bounds, padding: function () { return { top: 6, bottom: 22, left: 6, right: 6 }; }, maxZoom: 17 });
    if (!m) return;
    m.on("load", function () {
      var f = D.stops.map(function (s) { return { type: "Feature", properties: { n: s[2] }, geometry: { type: "Point", coordinates: [s[0], s[1]] } }; });
      m.addSource("s", { type: "geojson", data: sfMap.collection(f) });
      m.addLayer({ id: "s-dot", type: "circle", source: "s", paint: {
        "circle-color": ["case", ["==", ["get", "n"], 0], C.none, ramp(C.crimeHi, "n")],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, ["case", [">", ["get", "n"], 0], 2.6, 1.6], 15, ["case", [">", ["get", "n"], 0], 6, 4]],
        "circle-stroke-color": "#ffffff", "circle-stroke-width": ["case", [">", ["get", "n"], 0], 0.5, 0] } });
      function show(e) {
        var ft = sfMap.near(m, e.point, ["s-dot"]);
        if (!ft.length) { if (m.sfPop) m.sfPop.remove(); return; }
        var n = ft.reduce(function (b, x) { return x.properties.n > b.properties.n ? x : b; }, ft[0]).properties.n;
        popup(m, ft[0].geometry.coordinates, "<b>" + n + "</b> violent crime report" + (n === 1 ? "" : "s") + " within 200 feet of this stop in 12 months");
      }
      m.on("mousemove", show);
      m.on("click", show);
    });
  }
  function nightMap(el, hi) {
    var m = sfMap.create(el, { bounds: C.bounds, padding: function () { return { top: 6, bottom: 22, left: 6, right: 6 }; }, maxZoom: 16 });
    if (!m) return;
    m.on("load", function () {
      var N = D.night, runs = sfMap.decode({ n: N.outline.n, d: N.outline.d }), k = 0, f = [];
      for (var i = 0; i < N.name.length; i++) {
        var polys = N.outline.shape[i].map(function (rings) { var p = runs.slice(k, k + rings); k += rings; return p; });
        f.push({ type: "Feature", properties: { i: i, v: N.v[i], t: N.v[i] == null ? "" : Math.round(N.v[i]) + "%" }, geometry: { type: "MultiPolygon", coordinates: polys } });
      }
      var before = sfMap.under(m);
      m.addSource("h", { type: "geojson", data: sfMap.collection(f) });
      m.addLayer({ id: "h-fill", type: "fill", source: "h", paint: { "fill-color": ["case", ["==", ["get", "v"], null], C.none, ramp(hi, "v")],
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.85, 15, 0.55] } }, before);
      m.addLayer({ id: "h-edge", type: "line", source: "h", paint: { "line-color": "#ffffff", "line-width": 1 } }, before);
      m.addLayer({ id: "h-sel", type: "line", source: "h", filter: ["==", ["get", "i"], -1], paint: { "line-color": sfMap.token("--ink"), "line-width": 2 } });
      m.addLayer({ id: "h-label", type: "symbol", source: "h", layout: { "text-field": ["get", "t"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-padding": 1 },
        paint: { "text-color": sfMap.token("--ink"), "text-halo-color": "#ffffff", "text-halo-width": 1.4 } });
      function show(e) {
        var ft = e.features && e.features[0];
        if (!ft) return;
        var i = ft.properties.i;
        m.setFilter("h-sel", ["==", ["get", "i"], i]);
        popup(m, e.lngLat, "<b>" + escH(N.name[i]) + "</b><br>" + (N.v[i] == null ? "Too few answers to report" : Math.round(N.v[i]) + "% feel unsafe at night, give or take " + Math.round(N.moe[i]) + " points"));
      }
      m.on("mousemove", "h-fill", function (e) { m.getCanvas().style.cursor = "pointer"; show(e); });
      m.on("click", "h-fill", show);
      m.on("mouseleave", "h-fill", function () { m.getCanvas().style.cursor = ""; m.setFilter("h-sel", ["==", ["get", "i"], -1]); if (m.sfPop) m.sfPop.remove(); });
    });
  }
  function muniMap(el) {
    var m = sfMap.create(el, { bounds: C.bounds, padding: function () { return { top: 6, bottom: 22, left: 6, right: 6 }; }, maxZoom: 17 });
    if (!m) return;
    var dataP = fetch(el.getAttribute("data-src")).then(function (r) { if (!r.ok) throw new Error("blocks.json " + r.status); return r.json(); });
    m.on("load", function () {
      dataP.then(function (B) {
        var runs = sfMap.decode({ n: B.outline.n, d: B.outline.d }), k = 0, f = [];
        for (var i = 0; i < B.pop.length; i++) {
          var polys = B.outline.shape[i].map(function (rings) { var p = runs.slice(k, k + rings); k += rings; return p; });
          f.push({ type: "Feature", properties: { b: D.muniBand[i] }, geometry: { type: "MultiPolygon", coordinates: polys } });
        }
        var before = sfMap.under(m);
        m.addSource("mb", { type: "geojson", data: sfMap.collection(f) });
        m.addLayer({ id: "mb-fill", type: "fill", source: "mb", paint: { "fill-color": ["match", ["get", "b"], 0, D.mbColor[0], 1, D.mbColor[1], 2, D.mbColor[2], D.mbColor[3]],
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.9, 15, 0.6] } }, before);
        function show(e) { var ft = e.features && e.features[0]; if (ft) popup(m, e.lngLat, "Muni nearby: <b>" + escH(D.mbLabel[ft.properties.b]) + "</b>"); }
        m.on("mousemove", "mb-fill", function (e) { m.getCanvas().style.cursor = "pointer"; show(e); });
        m.on("click", "mb-fill", show);
        m.on("mouseleave", "mb-fill", function () { m.getCanvas().style.cursor = ""; if (m.sfPop) m.sfPop.remove(); });
      }).catch(function (e) { if (window.console) console.warn("muni map:", e && e.message); });
    });
  }
  function draw(el) {
    if (el.sfDrawn) return;
    el.sfDrawn = true;
    var k = el.getAttribute("data-ntmap");
    if (k === "stops") stopMap(el); else if (k === "res-traffic") trafficMap(el); else if (k === "muni-bands") muniMap(el); else if (k === "night-areas") nightMap(el, Number(el.getAttribute("data-hi"))); else tractMap(el, k, Number(el.getAttribute("data-hi")));
  }
  function trafficMap(el) {
    var m = sfMap.create(el, { bounds: C.bounds, padding: function () { return { top: 6, bottom: 22, left: 6, right: 6 }; }, maxZoom: 18 });
    if (!m) return;
    var dataP = fetch(document.querySelector('link[rel="nt-traffic"]').href).then(function (r) { if (!r.ok) throw new Error("residential-traffic.json " + r.status); return r.json(); });
    m.on("load", function () {
      dataP.then(function (T) {
        var runs = sfMap.decode(T.lines), f = [];
        for (var i = 0; i < T.cnn.length; i++) {
          var p = T.peak[i], c = p == null ? 2 : (p > T.over ? 0 : 1);
          f.push({ type: "Feature", properties: { i: i, c: c }, geometry: { type: "LineString", coordinates: runs[i] } });
        }
        var before = sfMap.under(m);
        m.addSource("tm", { type: "geojson", data: sfMap.collection(f) });
        var w = function (a, b) { return ["interpolate", ["linear"], ["zoom"], 11, a, 16, b]; };
        m.addLayer({ id: "tm-none", type: "line", source: "tm", filter: ["==", ["get", "c"], 2], layout: { "line-cap": "round" },
          paint: { "line-color": C.tmColor[2], "line-width": w(0.7, 3) } }, before);
        m.addLayer({ id: "tm-real", type: "line", source: "tm", filter: ["!=", ["get", "c"], 2], layout: { "line-cap": "round" },
          paint: { "line-color": ["match", ["get", "c"], 0, C.tmColor[0], C.tmColor[1]], "line-width": w(1.6, 6) } }, before);
        m.addLayer({ id: "tm-sel", type: "line", source: "tm", filter: ["==", ["get", "i"], -1], layout: { "line-cap": "round" },
          paint: { "line-color": sfMap.token("--ink"), "line-width": w(3, 9), "line-gap-width": 0, "line-opacity": 0.85 } }, "tm-real");
        function show(e) {
          var ft = sfMap.near(m, e.point, ["tm-real", "tm-none"]);
          if (!ft.length) { m.setFilter("tm-sel", ["==", ["get", "i"], -1]); if (m.sfPop) m.sfPop.remove(); m.getCanvas().style.cursor = ""; return; }
          var r = ft.filter(function (x) { return x.properties.c !== 2; })[0] || ft[0], i = r.properties.i, p = T.peak[i];
          m.getCanvas().style.cursor = "pointer";
          m.setFilter("tm-sel", ["==", ["get", "i"], i]);
          popup(m, e.lngLat, "<b>" + escH(T.names[T.name[i]]) + "</b><br>" + (p == null ? "No real figure: unknown, not calm"
            : "<b>" + p.toLocaleString("en-US") + "</b> cars in the busiest rush hour, both ways<br>" + escH(T.src[i])));
        }
        m.on("mousemove", show);
        m.on("click", show);
        m.on("mouseout", function () { m.setFilter("tm-sel", ["==", ["get", "i"], -1]); if (m.sfPop) m.sfPop.remove(); });
      }).catch(function (e) { if (window.console) console.warn("traffic map:", e && e.message); });
    });
  }
  var els = Array.prototype.slice.call(document.querySelectorAll("[data-ntmap]"));
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); draw(e.target); } }); }, { rootMargin: "300px 0px" });
    els.forEach(function (el) { io.observe(el); });
  } else els.forEach(draw);
})();
</script>`;

const toc = `<ul class="nt-toc">
<li><a href="#safety">Safety</a>: <a href="#traffic-stress">traffic stress</a>, <a href="#crime">crime</a></li>
<li><a href="#convenience">Convenience</a>: <a href="#how-workers-get-to-work">getting to work</a>, <a href="#time-to-get-downtown">time downtown</a>, <a href="#muni-frequency-near-home">Muni frequency</a></li>
</ul>`;

// The block maps' data, fetched by the page so it draws before they arrive.
export function pages() {
  return [[TRAFFIC_PATH, TRAFFIC_FILE], [BLOCKS_PATH, BLOCKS_FILE]].map(([p, f]) => ({ path: p, file: p.slice(1), html: fs.readFileSync(f), sitemap: false }));
}

export function render() {
  const body = `${CSS}
<div class="nt-art">
<h1>${esc(TITLE)}</h1>
<p class="lede">Of ${sig2(R.residents)} San Franciscans, ${sig2(W_.grocery[0])} (${pct(W_.grocery[0], R.residents)}) live within a ${P.short_min}-minute walk of a grocery store, ${sig2(B_.grocery[1])} (${pct(B_.grocery[1], R.residents)}) would be comfortable biking to one within ${P.short_min} minutes, and ${sig2(R.muni.residents[0])} (${pct(R.muni.residents[0], R.residents)}) live near a Muni route that comes every 5 minutes. ${a(ABOUT, "How we measured")}.</p>
${toc}

<h2 id="safety">Safety</h2>
<h3 id="traffic-stress">Traffic Stress</h3>
<p>Each bike trip scores as its least comfortable block: the share of people who'd be comfortable on it, set to San Franciscans' answers in ${a("https://www.sfmta.com/media/36093/download?inline", "SFMTA's 2023 survey")}. Walks count by time alone.</p>

<h4 id="cars-on-residential-streets">Cars on Residential Streets</h4>
<p>Of ${miles(TM.miles)} of residential street, ${miles(TM.real_miles)} (${pct(TM.real_miles, TM.miles)}) have a real rush-hour figure: an ${a("https://www.sfmta.com/media/40635", "SFMTA count")} or ${a("https://telraam.net/", "resident's Telraam counter")}, the ${a("https://www.sfcta.org/tools-data/tools/sf-champ", "SF-CHAMP model")}, or an estimate from a count further along the same street. On ${pct(TM.over_miles, TM.real_miles)} of those miles, more than ${TM.over} cars pass in the busiest hour, both ways together. SFMTA counts where it suspects traffic, so counted blocks lean busy, and gray streets are unknown, not calm.</p>
<figure class="nt-one">
<p class="nt-legend-line">${[[TM_LABEL[0], TM.over_miles], [TM_LABEL[1], TM.real_miles - TM.over_miles], [TM_LABEL[2], TM.miles - TM.real_miles]].map(([l, mi], c) => `<span><span class="sw" style="background:${TM_COLOR[c]}"></span>${l}: <b>${miles(mi)}</b></span>`).join("")}</p>
<link rel="nt-traffic" href="${TRAFFIC_PATH}"><div class="glmap nt-tm" data-ntmap="res-traffic" role="region" aria-label="Map of San Francisco residential blocks by rush-hour car count, gray where there is no real figure"></div>
<figcaption class="nt-src">Counts ${TM.count_years[0]} to ${TM.count_years[1]}. Residential means the city's ${a("https://data.sfgov.org/d/3psu-pn9h", "residential street class")}. ${a(ABOUT, "How we measured")}.</figcaption>
</figure>

<h4 id="walking">Walking</h4>
<p>How many residents have a walk of ${P.short_min} minutes or less, at ${walkMph} mph.</p>
${both((w) => calmChart("walk", w))}
<p class="nt-src">Bars are out of all ${sig2(R.residents)} residents. Work is out of the ${sig2(R.commuters)} jobs in SF held by residents (${a("https://lehd.ces.census.gov/data/", "Census LODES 2023")}). Places from ${a("/daily-trips/about", "the Daily Trips map")}. A commercial district stands in for shops and restaurants.</p>

<h4 id="biking">Biking</h4>
<p>How many residents would be comfortable on a ride of ${P.short_min} minutes or less at ${P.ride_mph} mph, of those with one that short on any street.</p>
${calmKey()}
${both((w) => calmChart("bike", w))}
<p>Work is the hard trip, so we also count each resident's own commute at 30 minutes and on an e-bike at ${P.ebike_mph} mph.</p>
${workGrid()}
<p class="nt-src">Residents expected to be comfortable riding to their job, of those whose job is that close on any street. Bars are out of the ${sig2(R.commuters)} jobs in SF held by residents (${a("https://lehd.ces.census.gov/data/", "Census LODES 2023")}).</p>

<h3 id="crime">Crime</h3>
<h4 id="feel-unsafe-walking-at-night">Feel Unsafe Walking at Night</h4>
<p>${Math.round(R.night.city)}% of residents feel unsafe walking alone in their neighborhood at night.</p>
<figure class="nt-one">
<div class="nt-key"><span>0%</span><span class="nt-ramp" style="background:${grad}"><span class="tick" style="left:calc(${(100 * R.night.city / NIGHT_HI).toFixed(1)}% - 1px)"></span></span><span>${NIGHT_HI}%</span><span>| SF ${Math.round(R.night.city)}%</span><span class="nd"><span class="none"></span>too few answers</span></div>
${mapEl("night-areas", NIGHT_HI, "Map of San Francisco neighborhoods by the share who feel unsafe walking alone at night")}
<figcaption class="nt-src">${a("https://data.sfgov.org/d/nufj-bfbw", "City Survey")} 2023, rating it 1 or 2 of 5. Each figure is within about 10 points.</figcaption>
</figure>

<h4 id="crime-near-muni-stops">Crime Near Muni Stops</h4>
<p>About half of last year's violent crime reports (${crime.at_any_stop.toLocaleString("en-US")} of ${crime.incidents.toLocaleString("en-US")}) were within ${P.stop_ft} feet of a frequent Muni stop. Those stops are on the busiest streets, so this doesn't show that stops draw crime.</p>
<figure class="nt-one">
<div class="nt-key"><span>0</span><span class="nt-ramp" style="background:${grad}"></span><span>${CRIME_HI}+ reports within ${P.stop_ft} feet of the stop</span></div>
${mapEl("stops", CRIME_HI, "Map of Muni stops by violent crime reports within 200 feet")}
<figcaption class="nt-src">${a("https://data.sfgov.org/d/wg3w-h783", "SFPD incident reports")} for assault, robbery, rape and weapons, ${longDate(crime.from)} to ${longDate(crime.to)}.</figcaption>
</figure>

<h2 id="convenience">Convenience</h2>
<h3 id="how-workers-get-to-work">How Workers Get to Work</h3>
<p>How each tract's workers usually get to work, from the ${a("https://data.census.gov/table?q=B08301&g=050XX00US06075$1400000", "Census Bureau's 2020 to 2024 survey")}. The maps share one scale.</p>
<div class="fig wide"><p class="nt-src" style="margin:0 0 3px">Share of working residents</p>${key(MODES[0], { hi: modeHi, city: null })}<div class="nt-grid g3">${modePanels}</div><p class="nt-src">${M[MODES[0]].src}</p></div>
<p class="nt-src">The five years include 2021's work-from-home peak. In ${a("https://data.census.gov/table/ACSDT1Y2024.B08301?g=050XX00US06075", "2024 alone")}, 21% worked from home and 25% took transit.</p>

<h3 id="time-to-get-downtown">Time to Get Downtown</h3>
<p>Minutes to City Hall at 8 AM: Muni with the walk and wait (${a("https://www.sfmta.com/reports/gtfs-transit-data", "SFMTA's schedule")}), biking at ${P.ride_mph} mph, driving at ${a("https://api.sfcta.org/api/inrix_rt_hourly_exp?date=eq.2026-09&period=eq.8", "SFCTA's morning speed")} plus 3 minutes to park, and walking at 2 mph.</p>
<div class="fig wide">${key("cityhall_muni", { hi: CH_HI, city: null })}<div class="nt-grid g4">${chPanels}</div></div>

<h3 id="muni-frequency-near-home">Estimated Muni Frequency Near Home</h3>
<p>How often the most frequent route comes within a quarter mile of home, 7 to 9 AM (${a("https://www.sfmta.com/reports/gtfs-transit-data", "SFMTA's schedule")}).</p>
<figure class="nt-one">
<p class="nt-legend-line">${MB_LABEL.map((l, b) => `<span><span class="sw" style="background:${MB_COLOR[b]}"></span>${l}: <b>${sig2(R.muni.residents[b])}</b> (${pct(R.muni.residents[b], R.residents)})</span>`).join("")}</p>
<div class="glmap" data-ntmap="muni-bands" data-src="${BLOCKS_PATH}" role="region" aria-label="Map of San Francisco blocks by how often Muni comes nearby"></div>
<figcaption class="nt-src">Residents from the ${a("https://data.sfgov.org/d/p2fw-hsrv", "2020 Census")}. Routes aren't combined.</figcaption>
</figure>
</div>
${MAP_HEAD}
${SCRIPT}`;
  return page({
    title: TITLE,
    description: "How many San Franciscans live a short walk from daily places and would be comfortable biking there, who feels unsafe at night, crime at Muni stops, how workers get to work, how long it takes to get downtown, and how often Muni comes near home.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
