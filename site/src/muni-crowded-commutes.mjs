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

import fs from "node:fs";
import nodePath from "node:path";
import { CDN, JS_SRI, CSS_SRI, inlineJson } from "./maplibre.mjs";
import { CROWD_COLORS, PEAKS, PEAK_DEFAULT, peak } from "./muni-peak-maps.mjs";

const FILE = nodePath.join(import.meta.dirname, "..", "data", "muni-crowded-commutes.json");
const AREAS = nodePath.join(import.meta.dirname, "..", "data", "muni-area-planner");
/** The file, read per call so a dev server shows a rebuilt one on reload. */
export const crowdedCommutes = () => JSON.parse(fs.readFileSync(FILE, "utf8"));
/** The shade steps' lower edges (shares): under 20%, then every ten points to 60% and over. */
export const CUTS = [0.2, 0.3, 0.4, 0.5, 0.6];
/** A neighborhood with fewer transit commuters than this is grey: its share rests on a handful of people. */
export const FEW = 100;
/** A neighborhood whose transit commuters' bus minutes are under this share joined to a crowding figure is grey too:
 * its lines send too few readings (Treasure Island's 25) for a share to mean anything. */
export const MIN_COVER = 0.5;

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
export function hoodOutlines() {
  const B = JSON.parse(fs.readFileSync(nodePath.join(AREAS, "budget.json"), "utf8"));
  return B.hoods.flatMap((h) => JSON.parse(fs.readFileSync(nodePath.join(AREAS, `${h.slug}.json`), "utf8")).outline
    .map((r) => thin(r, 0.0002).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)])));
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

/** One peak's citywide line, the count first and the share smaller (Bryan, 2026-10-08: counts of people first). */
const cityLine = (C, p) => `<span class="pk" data-pk="${p.id}"${p.id === PEAK_DEFAULT ? "" : " hidden"}><b>${fmt(C[p.id][0])}</b> of ${fmt(C.riders)} transit commuters citywide ride a crowded bus <small>${pc(C[p.id][1])}%</small></span>`;

/** The figure's sources, for the dashboard's cite list under it. */
export const SOURCES = [
  '<a href="https://lehd.ces.census.gov/data/">Census LODES 2023, SF-to-SF commuters by home block group</a>',
  '<a href="https://censusreporter.org/tables/B08301/">ACS 2020-24, B08301 means of transportation to work, by tract</a>',
  '<a href="https://511.org/open-data/transit">511 SF Bay historic stop observations</a>',
  '<a href="https://www.sfmta.com/reports/gtfs-transit-data">SFMTA GTFS schedule</a>, routed with Conveyal R5',
];

/** The figure: picker and key above, the map with the citywide figure on it, a caption under it. The page puts the
 * section heading above it (Bryan, 2026-12-07: "Make sure there's a title before this chart"). */
export function crowdedCommutesMap(D = crowdedCommutes()) {
  const labels = [`Under ${pc(CUTS[0])}%`, ...CUTS.map((c, i) => (i + 1 < CUTS.length ? `${pc(c)} to ${pc(CUTS[i + 1])}%` : `${pc(c)}%+`))];
  const key = `<p class="mu-peak-key">${labels.map((l, i) => `<span><i class="dot" style="background:${CROWD_COLORS[i]}"></i>${l}</span>`).join("")}</p>`;
  const picker = `<div class="seg mu-peak-pick" role="group" aria-label="Rush hour">${PEAKS.map((p) =>
    `<button type="button" data-pk="${p.id}" aria-pressed="${p.id === PEAK_DEFAULT}">${p.label}</button>`).join("")}</div>`;
  const hours = PEAKS.map((p) => `<span class="pk" data-pk="${p.id}"${p.id === PEAK_DEFAULT ? "" : " hidden"}>${p.hours}</span>`).join("");
  const data = { cuts: CUTS, colors: CROWD_COLORS, few: FEW, cover: MIN_COVER, hoods: D.hoods.filter((h) => h.at && h.riders > 0).map((h) => [h.name, h.at, h.riders, h.am, h.pm, h.cover]), outlines: hoodOutlines() };
  return `<figure class="muni-fig mu-cc" data-pk="${PEAK_DEFAULT}">
<div class="mu-peak-top">${picker}${key}</div>
<div class="mu-cc-wrap">
<div class="map-title mu-cc-title"><p>${PEAKS.map((p) => cityLine(D.city, p)).join("")}</p></div>
<div class="mu-cc-map glmap" role="img" aria-label="Map of San Francisco's neighborhoods: a bubble for each, sized by its residents who commute by transit and shaded by the share whose rush-hour commute has a bus at standing room or fuller"></div>
</div>
<figcaption class="key-line">Each bubble is a neighborhood, sized by its residents who commute by transit and shaded by the share whose commute rides a bus at standing room or fuller at rush hour (<a href="${RUSH_SRC}">${hours}</a>), ${readings(D)}. We route each commute on Muni and take the trip home on the same lines.</figcaption>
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
@media (max-width: 760px) { .mu-cc-map { height: 440px; } .mu-cc .map-title { right: 8px; } .mu-cc .map-title h4 { font-size: 17px; }
  /* on a phone the map's buttons go to its bottom right, clear of the title, as on the comfort map */
  .mu-cc .maplibregl-ctrl-top-right { top: auto; bottom: 26px; } }
</style>`;

/** Draws the map when it nears the screen, and runs its peak picker (?commute=am in the address; PM, the default, is left out). */
export const CROWDED_COMMUTES_SCRIPT = `<script>
(function () {
  var fig = document.querySelector("figure.mu-cc");
  if (!fig) return;
  var D = JSON.parse(document.getElementById("mu-cc-data").textContent);
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var fmt = function (n) { return Math.round(n).toLocaleString("en-US"); };
  var HOURS = ${JSON.stringify(Object.fromEntries(PEAKS.map((p) => [p.id, p.hours])))};
  var bin = function (v) { var k = 0; while (k < D.cuts.length && v >= D.cuts[k]) k++; return k; };
  function features(pk) {
    return { type: "FeatureCollection", features: D.hoods.map(function (h) {
      var f = pk === "am" ? h[3] : h[4], thin = !(h[5] >= D.cover), few = h[2] < D.few || f[1] == null || thin, k = few ? -1 : bin(f[1]);
      return { type: "Feature", geometry: { type: "Point", coordinates: h[1] },
        properties: { name: h[0], n: h[2], c: f[0], s: f[1] == null ? -1 : f[1], few: few ? 1 : 0, thin: thin ? 1 : 0,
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
    var R = ["interpolate", ["linear"], ["zoom"], 10, ["*", 0.3, ["sqrt", ["get", "n"]]], 14, ["*", 1.3, ["sqrt", ["get", "n"]]]];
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
      map.addLayer({ id: "cc-label", type: "symbol", source: "cc", filter: [">=", ["get", "n"], 400],
        layout: { "text-field": ["get", "label"], "text-size": 11, "text-font": ["Noto Sans Bold"], "text-allow-overlap": true },
        paint: { "text-color": ["get", "ink"] } });
      // How many bubbles the map drew, for tests/muni-overview-maps-browser-test.mjs.
      map.once("idle", function () { fig.setAttribute("data-drawn", map.queryRenderedFeatures({ layers: ["cc"] }).length); });
      map.on("mousemove", function (e) { map.getCanvas().style.cursor = sfMap.near(map, e.point, ["cc"]).length ? "pointer" : ""; });
      map.on("click", function (e) {
        var fs = sfMap.near(map, e.point, ["cc"]);
        if (!fs.length) { pop.remove(); return; }
        var p = fs.sort(function (a, b) { return a.properties.n - b.properties.n; })[0].properties, pk = fig.getAttribute("data-pk");
        pop.setLngLat(e.lngLat).setHTML("<b>" + esc(p.name) + "</b><br>" + (p.thin ? fmt(p.n) + " transit commuters; their bus lines send too few crowding readings for a share" : p.few ? fmt(p.n) + " transit commuters, too few for a share" :
          fmt(p.c) + " of " + fmt(p.n) + " transit commuters (" + Math.round(100 * p.s) + "%) ride a bus at standing room or fuller, " + HOURS[pk])).addTo(map);
      });
    });
  }
  function pick(pk, push) {
    if (!fig.querySelector('.mu-peak-pick button[data-pk="' + pk + '"]')) pk = "${PEAK_DEFAULT}";
    fig.setAttribute("data-pk", pk);
    fig.querySelectorAll(".mu-peak-pick button").forEach(function (x) { x.setAttribute("aria-pressed", x.getAttribute("data-pk") === pk ? "true" : "false"); });
    fig.querySelectorAll("span.pk").forEach(function (s) { s.hidden = s.getAttribute("data-pk") !== pk; });
    if (pop) pop.remove();
    var src = map && map.getSource("cc");
    if (src) src.setData(features(pk));
    if (!push) return;
    var q = new URLSearchParams(location.search);
    if (pk === "${PEAK_DEFAULT}") q.delete("commute"); else q.set("commute", pk);
    var s = q.toString() ? "?" + q.toString() : "";
    history.replaceState(null, "", location.pathname + s + location.hash);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: s }));
  }
  var v = new URLSearchParams(location.search).get("commute");
  if (v) pick(v, false);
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
