// The Muni dashboard's two rush-hour overview maps: crowding by stretch at the top of its Crowding section, and excess
// wait by stretch at the top of its Wait Times section. Bryan, thread 5hdv3sui34ag (2026-12-06), at the Crowding
// heading: "I was expecting the crowding overview map here. And the excess wait overview map above in the excess wait
// section".
//
// They are the white paper's muni-key maps (data/embeds/muni-key.html, filled by the sf-works repo's
// scripts/muni-ewt/muni_peak_maps.py), drawn by the same code one map at a time: every stop to stop stretch of every
// line at SFMTA's weekday peak, in the same three colours and bins. The data is site/data/muni-peak.json, which the
// daily refresh rebuilds and the site publishes as /embed/muni/peak.js (src/pages/embed-muni.mjs). The figure's dates
// come from that same file at build time, so the words and the lines can't disagree. The file holds only the latest
// window (crowding: the last four weeks of readings; excess wait: the latest month), so the maps don't follow the
// dashboard's period switch, and their captions name their own dates.
//
// MapLibre, its stylesheet and peak.js load only when a map comes within a screen of view, so the page's first load
// and its speed budget (tests/page-budget-test.mjs) don't carry them.

import fs from "node:fs";
import nodePath from "node:path";
import { CDN, JS_SRI, CSS_SRI, MAP_CSS, BROWSER } from "./maplibre.mjs";

const PEAK = nodePath.join(import.meta.dirname, "..", "data", "muni-peak.json");
let cache = null;
export const peak = () => cache || (cache = JSON.parse(fs.readFileSync(PEAK, "utf8")));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const day = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
const pc = (v) => Math.round(100 * v);
const RUSH = '<a href="https://www.sfmta.com/media/43785/download">6 to 9am and 4 to 7pm</a>';

/** Whether the dashboard's crowding-by-hour figure (src/muni.mjs data.crowdByHour) reads the same weekdays as the map. */
export function sameCrowdDays(c) {
  const p = peak().crowd;
  return !!c?.hours?.length && c.n === p.days && c.days === `${day(p.first)} to ${day(p.last)} ${p.last.slice(0, 4)}`;
}

/** The swatches, low to high, in the site's sequential tokens. */
const key = (labels) => `<p class="mu-peak-key">${labels.map((l, i) => `<span><i style="background:var(--seq-${3 - i})"></i>${l}</span>`).join("")}</p>`;

/**
 * One map's figure. `days` is the crowding caption's day count and span as the dashboard writes it elsewhere
 * (src/muni.mjs crowdDays); it is used when it covers the same weekdays as the map, so the section says it once.
 */
export function peakMap(metric, { days } = {}) {
  const D = peak();
  let cap, labels;
  if (metric === "crowd") {
    const [a, b] = D.crowd.bins;
    const span = days || `on ${D.crowd.days} weekdays, ${day(D.crowd.first)} to ${day(D.crowd.last)} ${D.crowd.last.slice(0, 4)}`;
    cap = `Share of bus readings at standing room or fuller at rush hour (${RUSH}), ${span}.`;
    labels = [`Under ${pc(a)}%`, `${pc(a)} to ${pc(b)}%`, `${pc(b)}% or more`];
  } else if (metric === "ewt") {
    const [a, b] = D.ewt.bins;
    const month = `${MONTHS[+D.ewt.month.slice(5, 7) - 1]} ${D.ewt.month.slice(0, 4)}`;
    cap = `Excess wait at each stop at rush hour (${RUSH}) on frequent lines, weekdays in ${month}, the latest month.`;
    labels = [`Under ${a} min`, `${a} to ${b} min`, `${b} min or more`];
  } else throw new Error(`peakMap: no map "${metric}"`);
  return `<figure class="muni-fig mu-peak" data-peak="${metric}">
${key(labels)}
<div class="mu-peak-map glmap" role="img" aria-label="${metric === "crowd" ? "Map of rush-hour crowding on every Muni bus line" : "Map of rush-hour excess wait on every frequent Muni line"}"></div>
<figcaption class="key-line">${cap}</figcaption>
</figure>`;
}

/** Once per page, before the maps: the site's map styles and window.sfMap (MapLibre itself loads later). */
export const PEAK_HEAD = `${MAP_CSS}<style>
.mu-peak-key { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 0.82rem; color: var(--ink); margin: 2px 0 5px; }
.mu-peak-key span { display: inline-flex; align-items: center; gap: 5px; }
.mu-peak-key i { display: inline-block; width: 18px; height: 5px; border-radius: 1px; }
.mu-peak-map { height: 460px; border: 1px solid var(--rule); }
@media (max-width: 760px) { .mu-peak-map { height: 380px; } }
.mu-peak .maplibregl-popup-content { font-size: 13px; padding: 6px 9px; line-height: 1.35; }
</style>
<script>${BROWSER}</script>`;

/** Loads MapLibre and the data when a map nears the screen, then draws each map, as the muni-key embed does. */
export const PEAK_SCRIPT = `<script>
(function () {
  var figs = [].slice.call(document.querySelectorAll("figure.mu-peak"));
  if (!figs.length) return;
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var add = function (tag, attrs) { return new Promise(function (ok, no) { var e = document.createElement(tag); for (var k in attrs) e.setAttribute(k, attrs[k]); e.onload = ok; e.onerror = no; document.head.appendChild(e); }); };
  var loading = null;
  function load() {
    return loading || (loading = Promise.all([
      add("link", { rel: "stylesheet", href: "${CDN}/maplibre-gl.css", integrity: "${CSS_SRI}", crossorigin: "anonymous" }),
      add("script", { src: "${CDN}/maplibre-gl.js", integrity: "${JS_SRI}", crossorigin: "anonymous" }),
      add("script", { src: "/embed/muni/peak.js" }),
    ]));
  }
  var bin = function (v, b) { return v < b[0] ? 0 : v < b[1] ? 1 : 2; };
  var W = function (a, b) { return ["interpolate", ["linear"], ["zoom"], 11, a, 16, b]; };
  var FMT = {
    crowd: function (v) { return Math.round(v * 100) + "% of readings at standing room or fuller"; },
    ewt: function (v) { return v.toFixed(1) + " min excess wait"; },
  };
  function features(D, metric) {
    var out = [];
    D.seg.forEach(function (r) {
      var v = metric === "ewt" ? r[3] : r[4];
      if (v === null) return;
      var co = [], x = 0, y = 0, f = r[5];
      for (var i = 0; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; co.push([x / 1e5, y / 1e5]); }
      out.push({ type: "Feature", geometry: { type: "LineString", coordinates: co },
        properties: { l: D.lines[r[0]], t: D.names[r[1]], s: D.names[r[2]], v: v, k: bin(v, D[metric].bins) } });
    });
    return { type: "FeatureCollection", features: out };
  }
  function draw(fig) {
    var D = window.SFW_MUNI_PEAK, el = fig.querySelector(".mu-peak-map"), metric = fig.getAttribute("data-peak");
    if (!D || !window.sfMap) { el.textContent = "The map didn't load."; return; }
    var pad = function () { var p = el.clientWidth < 500 ? 14 : 28; return { top: p, bottom: p, left: p, right: p }; };
    var map = sfMap.create(el, { bounds: D.bounds, padding: pad });
    if (!map) return;
    var COL = [sfMap.token("--seq-3") || "#2f7d76", sfMap.token("--seq-2") || "#c8a25e", sfMap.token("--seq-1") || "#9c5f3c"];
    var pop = new maplibregl.Popup({ focusAfterOpen: false, maxWidth: "270px" });
    map.on("load", function () {
      map.addSource("s", { type: "geojson", data: features(D, metric) });
      map.addLayer({ id: "s", type: "line", source: "s", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "v"] },
        paint: { "line-color": ["match", ["get", "k"], 0, COL[0], 1, COL[1], COL[2]], "line-width": W(2, 6), "line-offset": W(1, 3.5) } }, sfMap.under(map));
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
  function go(fig) { load().then(function () { draw(fig); }, function () { fig.querySelector(".mu-peak-map").textContent = "The map didn't load."; }); }
  if (!("IntersectionObserver" in window)) { figs.forEach(go); return; }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); go(e.target); } });
  }, { rootMargin: "100% 0px" });
  figs.forEach(function (f) { io.observe(f); });
})();
</script>`;
