// The Muni dashboard's two rush-hour overview maps: crowding by stretch in its Crowding section, after the
// crowding-by-hour chart, and excess wait by stretch in its Wait Times section, after the charts that introduce extra
// wait. Bryan, 2026-12-06: "Put this extra wait time map further below, after introducing the concept. And please make
// each line slightly wider so when there's multiple lines or directions it's easier to read", and of the
// crowding-by-hour chart, "Put this one first in the section". Lines are 3 to 9px wide (zoom 11 to 16), each direction
// offset by half its width so the two directions of a street sit side by side without covering each other.
//
// They are the white paper's muni-key maps (data/embeds/muni-key.html, filled by the sf-works repo's
// scripts/muni-ewt/muni_peak_maps.py), drawn by the same code one map at a time: every stop to stop stretch of every
// line at SFMTA's weekday peak, in the same three colours and bins. The data is site/data/muni-peak.json, which the
// daily refresh rebuilds and the site publishes as /embed/muni/peak.js (src/pages/embed-muni.mjs). The figure's dates
// come from that same file at build time, so the words and the lines can't disagree. The file holds only the latest
// window (crowding: the last four weeks of readings; excess wait: the latest month), so the maps don't follow the
// dashboard's period switch, and their captions name their own dates.
//
// MapLibre, its stylesheet and peak.js load only when a map comes within 200px of view, so the page's first load
// and its speed budget (tests/page-budget-test.mjs) don't carry them. Under a SITE_BASE_PATH (the board's app door)
// the data goes inside the page instead (peakInline): the board's frame serves the site under that prefix, so a
// root /embed/muni/peak.js is not there, and the frame can't fetch the page's own files anyway.
//
// The crowding map has its own finer scale (crowdScale), whose top step reaches the highest stretch in the file:
// Bryan, 2026-12-06, "we should have more granular scale that goes higher than 25% if some busses are more than 25%
// crowded". Its six colours take viridis's hues, green for the emptiest to deep purple for the fullest, darkened so
// each has 3:1 contrast or more on the grey basemap (tests/map-contrast-test.mjs); lightness carries the order and no
// step is red. The excess wait map keeps the white paper's three bins.

import fs from "node:fs";
import { CDN, JS_SRI, CSS_SRI, MAP_CSS, BROWSER } from "./maplibre.mjs";
import { seqKeyHtml, seqKeyAttrs, SEQ_KEY_HEAD } from "./seq-key.mjs";
import { dataPath } from "./muni-story-data.mjs";

// Read per call, so a dev server shows the daily refresh's file on reload.
export const peak = () => JSON.parse(fs.readFileSync(dataPath("muni-peak.json"), "utf8"));
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");

/**
 * The crowding map's colours, emptiest to fullest: viridis's hues, darkened so every step has 3:1 contrast or more on
 * the basemap's land (Bryan, 2026-12-13: "make sure any ramp you chose stands out against background";
 * tests/map-contrast-test.mjs).
 */
export const CROWD_COLORS = ["#2e9e3b", "#038365", "#00676f", "#024d80", "#36246e", "#3b0049"];
/** The crowding map's own seven steps: a calm yellow-green, 2:1 on land, then the six above (Bryan, 2026-12-07: "Give me one more at 80%"). */
export const CROWD_MAP_COLORS = ["#97b501", ...CROWD_COLORS];
/**
 * The crowding map's steps: `cuts` are the lower edges of steps 2 to 7 (shares, 0 to 1), and `top` is the highest
 * stretch's share rounded up to the next 10 points, so the top step's label covers every stretch on the map.
 */
export function crowdScale(D = peak()) {
  const cuts = [0.1, 0.2, 0.3, 0.4, 0.6, 0.8];
  let max = 0;
  // the combined peak and each peak alone (AM, PM: the map's peak picker), so every view's top stretch is covered
  for (const r of D.seg) for (const v of [r[4], r[8], r[9]]) if (v != null && v > max) max = v;
  const top = Math.max(Math.ceil(Math.round(max * 1000) / 100) / 10, cuts[cuts.length - 1] + 0.1);
  return { cuts, top, max };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const day = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
const pc = (v) => Math.round(100 * v);
const RUSH_SRC = "https://www.sfmta.com/media/43785/download";
/**
 * The peak picker (Bryan, 2026-12-06: an AM/PM peak picker on each map): SFMTA's two weekday peak periods, "AM
 * (6am-9am) and PM (4pm-7pm)". Each map shows one at a time, the evening peak first. `col` is each peak's figure in a
 * muni-peak.json stretch row (muni_peak_data.py): [AM excess wait, PM excess wait, AM crowded share, PM crowded share]
 * at 6 to 9.
 */
export const PEAKS = [
  { id: "am", label: "AM peak", hours: "6 to 9am", col: { ewt: 6, crowd: 8 } },
  { id: "pm", label: "PM peak", hours: "4 to 7pm", col: { ewt: 7, crowd: 9 } },
];
export const PEAK_DEFAULT = "pm";
/** The picker's buttons, one per peak, the default pressed. */
const picker = (metric) => `<div class="seg mu-peak-pick" role="group" aria-label="Rush hour">${PEAKS.map((p) =>
  `<button type="button" data-pk="${p.id}" aria-pressed="${p.id === PEAK_DEFAULT}">${p.label}</button>`).join("")}</div>`;
/** The caption's hours, one span per peak, only the picked one shown. */
const hours = () => PEAKS.map((p) => `<span class="pk" data-pk="${p.id}"${p.id === PEAK_DEFAULT ? "" : " hidden"}>${p.hours}</span>`).join("");
const RUSH = `<a href="${RUSH_SRC}">${hours()}</a>`;

/** Whether the dashboard's crowding-by-hour figure (src/muni.mjs data.crowdByHour) reads the same weekdays as the map. */
export function sameCrowdDays(c) {
  const p = peak().crowd;
  return !!c?.hours?.length && c.n === p.days && c.days === `${day(p.first)} to ${day(p.last)} ${p.last.slice(0, 4)}`;
}

/** The swatches, low to high, in the site's sequential tokens. */
const key = (labels, colors) => `<p class="mu-peak-key">${labels.map((l, i) => `<span><i style="background:${colors[i]}"></i>${l}</span>`).join("")}</p>`;
const SEQ = ["var(--seq-3)", "var(--seq-2)", "var(--seq-1)"];

/**
 * One map's figure. `days` is the crowding caption's day count and span as the dashboard writes it elsewhere
 * (src/muni.mjs crowdDays); it is used when it covers the same weekdays as the map, so the section says it once.
 */
export function peakMap(metric, { days } = {}) {
  const D = peak();
  let cap, labels, colors = SEQ, cuts, keyHtml;
  if (metric === "crowd") {
    const sc = crowdScale(D);
    cuts = sc.cuts;
    colors = CROWD_MAP_COLORS;
    const span = days || `on ${D.crowd.days} weekdays, ${day(D.crowd.first)} to ${day(D.crowd.last)} ${D.crowd.last.slice(0, 4)}`;
    cap = `Share of bus readings at standing room or fuller at rush hour (${RUSH}), ${span}.`;
    labels = [`Under ${pc(cuts[0])}%`, ...cuts.map((c, i) => `${pc(c)} to ${pc(cuts[i + 1] ?? sc.top)}%`)];
    // The site's sequential key with its slider (src/seq-key.mjs; Bryan, 2026-12-06: "add a slider to let me filter
    // and just show the worst crowding"): a number at every boundary over the bar, each step's full range on hover.
    const edges = [0, ...cuts, sc.top].map((c) => `${pc(c)}%`);
    keyHtml = `<div ${seqKeyAttrs(labels.length)} data-sk>${seqKeyHtml({ id: "crowd-min", colors, labels: edges, titles: labels, level: 0, aria: "Lowest % at standing room shown" })}</div>`;
  } else if (metric === "ewt") {
    const [a, b] = D.ewt.bins;
    const month = `${MONTHS[+D.ewt.month.slice(5, 7) - 1]} ${D.ewt.month.slice(0, 4)}`;
    cap = `Excess wait at each stop at rush hour (${RUSH}) on frequent lines, weekdays in ${month}, the latest month.`;
    labels = [`Under ${a} min`, `${a} to ${b} min`, `${b} min or more`];
    cuts = D.ewt.bins;
  } else throw new Error(`peakMap: no map "${metric}"`);
  return `<figure class="muni-fig mu-peak" data-peak="${metric}" data-pk="${PEAK_DEFAULT}" data-cols="${PEAKS.map((p) => `${p.id}:${p.col[metric]}`).join(",")}" data-cuts="${cuts.join(",")}" data-colors="${colors.map((c) => (c.startsWith("var(") ? c.slice(4, -1) : c)).join(",")}">
<div class="mu-peak-top">${picker(metric)}${keyHtml || key(labels, colors)}</div>
<div class="mu-peak-map glmap" role="img" aria-label="${metric === "crowd" ? "Map of rush-hour standing room on every Muni bus line" : "Map of rush-hour excess wait on every frequent Muni line"}"></div>
<figcaption class="key-line">${cap}</figcaption>
</figure>`;
}

/** The data inside the page, for a SITE_BASE_PATH build (the board's copy); empty on sf-works.org. */
export function peakInline() {
  if (!BASE) return "";
  return `<script type="application/json" id="mu-peak-data">${JSON.stringify(peak()).replace(/<\/(script)/gi, "<\\/$1")}</script>`;
}

/** Once per page, before the maps: the site's map styles and window.sfMap (MapLibre itself loads later). */
export const PEAK_HEAD = `${MAP_CSS}<style>
.mu-peak-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin: 2px 0 6px; }
.mu-peak-key { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 0.82rem; color: var(--ink); margin: 0; }
.mu-peak-key span { display: inline-flex; align-items: center; gap: 5px; }
.mu-peak-key i { display: inline-block; width: 18px; height: 5px; border-radius: 1px; }
.mu-peak-top .seq-key { flex: 1 1 320px; max-width: 460px; }
.mu-peak-map { height: 460px; border: 1px solid var(--rule); }
@media (max-width: 760px) { .mu-peak-map { height: 380px; } }
.mu-peak .maplibregl-popup-content { font-size: 13px; padding: 6px 9px; line-height: 1.35; }
</style>
<script>${BROWSER}</script>
${SEQ_KEY_HEAD}`;

/** Loads MapLibre and the data when a map nears the screen, then draws each map, as the muni-key embed does. */
export const PEAK_SCRIPT = `<script>
(function () {
  var figs = [].slice.call(document.querySelectorAll("figure.mu-peak"));
  if (!figs.length) return;
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var add = function (tag, attrs) { return new Promise(function (ok, no) { var e = document.createElement(tag); for (var k in attrs) e.setAttribute(k, attrs[k]); e.onload = ok; e.onerror = no; document.head.appendChild(e); }); };
  var loading = null, inline = document.getElementById("mu-peak-data");
  function load() {
    if (inline && !window.SFW_MUNI_PEAK) window.SFW_MUNI_PEAK = JSON.parse(inline.textContent);
    return loading || (loading = Promise.all([
      add("link", { rel: "stylesheet", href: "${CDN}/maplibre-gl.css", integrity: "${CSS_SRI}", crossorigin: "anonymous" }),
      add("script", { src: "${CDN}/maplibre-gl.js", integrity: "${JS_SRI}", crossorigin: "anonymous" }),
    ].concat(window.SFW_MUNI_PEAK ? [] : [add("script", { src: "/embed/muni/peak.js" })])));
  }
  // The step a value falls in: 0 under the first cut, n at or over the nth.
  var bin = function (v, b) { var k = 0; while (k < b.length && v >= b[k]) k++; return k; };
  var W = function (a, b) { return ["interpolate", ["linear"], ["zoom"], 11, a, 16, b]; };
  var FMT = {
    crowd: function (v) { return Math.round(v * 100) + "% of readings at standing room or fuller"; },
    ewt: function (v) { return v.toFixed(1) + " min excess wait"; },
  };
  function features(D, col, cuts) {
    var out = [];
    D.seg.forEach(function (r) {
      var v = r[col];
      if (v === null) return;
      var co = [], x = 0, y = 0, f = r[5];
      for (var i = 0; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; co.push([x / 1e5, y / 1e5]); }
      out.push({ type: "Feature", geometry: { type: "LineString", coordinates: co },
        properties: { l: D.lines[r[0]], t: D.names[r[1]], s: D.names[r[2]], v: v, k: bin(v, cuts) } });
    });
    return { type: "FeatureCollection", features: out };
  }
  function draw(fig) {
    var D = window.SFW_MUNI_PEAK, el = fig.querySelector(".mu-peak-map"), metric = fig.getAttribute("data-peak");
    if (!D || !window.sfMap) { el.textContent = "The map didn't load."; return; }
    var pad = function () { var p = el.clientWidth < 500 ? 14 : 28; return { top: p, bottom: p, left: p, right: p }; };
    var map = sfMap.create(el, { bounds: D.bounds, padding: pad });
    if (!map) return;
    var cuts = fig.getAttribute("data-cuts").split(",").map(Number);
    var COL = fig.getAttribute("data-colors").split(",").map(function (c) { return c.charAt(0) === "#" ? c : sfMap.token(c); });
    var color = ["match", ["get", "k"]];
    COL.slice(0, -1).forEach(function (c, i) { color.push(i, c); });
    color.push(COL[COL.length - 1]);
    var pop = new maplibregl.Popup({ focusAfterOpen: false, maxWidth: "270px" });
    // The peak picker: each peak's figure sits in its own column of a stretch row (data-cols, "am:6,pm:7").
    var cols = {};
    fig.getAttribute("data-cols").split(",").forEach(function (x) { var p = x.split(":"); cols[p[0]] = +p[1]; });
    var col = function () { return cols[fig.getAttribute("data-pk")]; };
    // the key's slider: hide the stretches under the chosen step
    fig.addEventListener("mu-level", function () {
      if (!map.getLayer("s")) return;
      pop.remove();
      map.setFilter("s", seqKey.filter("v", cuts, +fig.getAttribute("data-level") || 0));
      map.once("idle", function () { fig.setAttribute("data-drawn", map.queryRenderedFeatures({ layers: ["s"] }).length); });
    });
    fig.addEventListener("mu-peak", function () {
      pop.remove();
      var src = map.getSource("s");
      if (src) { src.setData(features(D, col(), cuts)); map.once("idle", function () { fig.setAttribute("data-drawn", map.queryRenderedFeatures({ layers: ["s"] }).length); }); }
    });
    map.on("load", function () {
      map.addSource("s", { type: "geojson", data: features(D, col(), cuts) });
      map.addLayer({ id: "s", type: "line", source: "s", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "v"] },
        paint: { "line-color": color, "line-width": W(3, 9), "line-offset": W(1.5, 5.25) } }, sfMap.under(map));
      map.setFilter("s", seqKey.filter("v", cuts, +fig.getAttribute("data-level") || 0));
      // How many stretches the map drew, for tests/muni-overview-maps-browser-test.mjs.
      map.once("idle", function () { fig.setAttribute("data-drawn", map.queryRenderedFeatures({ layers: ["s"] }).length); });
      map.on("mousemove", function (e) { map.getCanvas().style.cursor = sfMap.near(map, e.point, ["s"]).length ? "pointer" : ""; });
      map.on("click", function (e) {
        var fs = sfMap.near(map, e.point, ["s"]);
        if (!fs.length) { pop.remove(); return; }
        var seen = {}, rows = [];
        fs.sort(function (a, b) { return b.properties.v - a.properties.v; }).forEach(function (f) {
          var p = f.properties, k = p.l + "|" + p.t;
          if (seen[k] || rows.length >= 4) return;
          seen[k] = 1;
          rows.push("<b>" + esc(p.l) + "</b> toward " + esc(p.t) + "<br>" + FMT[metric](p.v) + " from " + esc(p.s));
        });
        pop.setLngLat(e.lngLat).setHTML(rows.join("<br>")).addTo(map);
      });
    });
  }
  // The peak picker works before the map has loaded: it sets the figure's data-pk and the caption's hours, and a
  // drawn map redraws on the "mu-peak" event.
  // The picked peak is in the address (the tool guide's URL-state rule): ?crowd=am, ?ewt=am; PM, the default, is left out.
  function pick(fig, pk, push) {
    if (!fig.querySelector('.mu-peak-pick button[data-pk="' + pk + '"]')) pk = "${PEAK_DEFAULT}";
    fig.setAttribute("data-pk", pk);
    fig.querySelectorAll(".mu-peak-pick button").forEach(function (x) { x.setAttribute("aria-pressed", x.getAttribute("data-pk") === pk ? "true" : "false"); });
    fig.querySelectorAll("span.pk").forEach(function (s) { s.hidden = s.getAttribute("data-pk") !== pk; });
    fig.dispatchEvent(new Event("mu-peak"));
    if (!push) return;
    var q = new URLSearchParams(location.search), key = fig.getAttribute("data-peak");
    if (pk === "${PEAK_DEFAULT}") q.delete(key); else q.set(key, pk);
    var s = q.toString() ? "?" + q.toString() : "";
    history.replaceState(null, "", location.pathname + s + location.hash);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: s }));
  }
  // The key's slider (a map with a sequential key): the lowest step shown, in the address as the step's lower edge in
  // percent, ?crowdmin=30, like the comfort map's ?min=70.
  function level(fig, k, push) {
    var cuts = fig.getAttribute("data-cuts").split(",").map(Number), el = fig.querySelector("[data-sk]");
    k = Math.max(0, Math.min(cuts.length, k | 0));
    fig.setAttribute("data-level", k);
    var inp = el.querySelector(".sk-r");
    if (+inp.value !== k) { inp.value = k; inp.dispatchEvent(new Event("input")); return; }
    fig.dispatchEvent(new Event("mu-level"));
    if (!push) return;
    var q = new URLSearchParams(location.search), key = fig.getAttribute("data-peak") + "min";
    if (k) q.set(key, Math.round(100 * cuts[k - 1])); else q.delete(key);
    var s = q.toString() ? "?" + q.toString() : "";
    history.replaceState(null, "", location.pathname + s + location.hash);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: s }));
  }
  var q0 = new URLSearchParams(location.search);
  figs.forEach(function (fig) {
    var m = fig.getAttribute("data-peak"), v = m === "crowd" ? q0.get("crowd") : q0.get("ewt");
    if (v) pick(fig, v, false);
    var el = fig.querySelector("[data-sk]");
    if (el) {
      var cuts = fig.getAttribute("data-cuts").split(",").map(Number);
      var titles = [].map.call(el.querySelectorAll(".sk-c"), function (c) { return c.getAttribute("title"); });
      seqKey.bind(el, { labels: titles, titles: titles }, function (k) { level(fig, k, true); });
      var mq = m === "crowd" ? q0.get("crowdmin") : null, at = cuts.map(function (c) { return Math.round(100 * c); }).indexOf(+mq);
      if (mq && at >= 0) level(fig, at + 1, false);
    }
    fig.querySelectorAll(".mu-peak-pick button").forEach(function (b) {
      b.addEventListener("click", function () { pick(fig, b.getAttribute("data-pk"), true); });
    });
  });
  function go(fig) { load().then(function () { draw(fig); }, function () { fig.querySelector(".mu-peak-map").textContent = "The map didn't load."; }); }
  if (!("IntersectionObserver" in window)) { figs.forEach(go); return; }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); go(e.target); } });
  }, { rootMargin: "200px 0px" });
  figs.forEach(function (f) { io.observe(f); });
})();
</script>`;
