// The Muni rush-hour map as a scroll story: the map behind the white paper's muni-key embed (crowding and excess wait
// on every stop to stop stretch of every line, at SFMTA's weekday peak), registered with the story block in
// src/safety-map/story.mjs so a markdown page can write
//
//   <MapStory map="muni">
//   <MapStep state={{"metric": "crowd", "lines": ["38R Geary Rapid"]}}>
//
//   One or two sentences, with figures as {{ map.<key> }}.
//
//   </MapStep>
//   </MapStory>
//
// Bryan, on the Front Page thread: "make all of these tools ready to use in scrolling articles like where people get
// hurt? ... Most people are here as viewers. And I want to give power users the full power of the tool."
//
// A step's state, laid over DEFAULT_STATE:
//   metric   "crowd"   share of peak readings at standing room or fuller (the embed's top map, its three colours)
//            "ewt"     excess wait at the stop on frequent lines (the embed's second map, its three colours)
//            "split"   the stretches in the top colour of each, side by side, in Observable 10's first two colours and
//                     its seventh (#a463f2) for a stretch that is both
//   lines    line names as muni-peak.json writes them ("38R Geary Rapid"); every other line fades to a thin grey
//   toward   with lines, only the direction heading to this end stop, as muni-peak.json names it
//   camera   {center, zoom}; without it the map fits the lines named, or the whole city
//
// The data is site/data/muni-peak.json (tools/muni/muni-ewt/muni_peak_data.py), which the site publishes as
// /embed/muni/peak.js; the page loads that script, so the story draws what the embed draws. The figures a step prints
// come from the same file, computed here at build time, so a refresh that moves the data moves the sentence.

import fs from "node:fs";
import path from "node:path";
import { ATTR_511 } from "./attribution-511.mjs";
import { WHOLE_BOX_JS } from "./story-whole-box.mjs";

const PEAK = path.join(import.meta.dirname, "..", "data", "muni-peak.json");

export const DEFAULT_STATE = { metric: "crowd", lines: [] };
const METRICS = ["crowd", "ewt", "split"];

let cache = null;
function peak() {
  if (!cache) cache = JSON.parse(fs.readFileSync(PEAK, "utf8"));
  return cache;
}

// A stretch's length in miles, from its coordinates (degrees times 1e5, each point after the first as a difference).
function miles(f) {
  let x = 0, y = 0, prev = null, m = 0;
  for (let i = 0; i < f.length; i += 2) {
    x += f[i]; y += f[i + 1];
    const p = [x / 1e5, y / 1e5];
    if (prev) m += Math.hypot((p[0] - prev[0]) * Math.cos((37.77 * Math.PI) / 180) * 69.17, (p[1] - prev[1]) * 69.0);
    prev = p;
  }
  return m;
}

const pct = (a, b) => Math.round((100 * a) / b);
const one = (v) => Math.round(10 * v) / 10;
const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
// A Rapid or an Express line: the number, any letter, then R or X ("38R", "8AX"), or Express by name
// ("15 Bayview Hunters Point Express").
const FAST = /^\d+[A-Z]*[RX]\s|\sExpress$/;
// The 29 Sunset's Presidio end, the direction the story follows.
export const SUNSET_TOWARD = "Bowley St & Lincoln Blvd";

/**
 * The figures a story step may print as {{ map.<key> }}. A route mile counts each line and direction on its own, as
 * the map draws them. "Crowded" is the map's top crowding colour (a quarter or more of readings at standing room or
 * fuller), a "long wait" its top excess wait colour (2 minutes or more).
 */
export function figures() {
  const D = peak();
  const [, cTop] = D.crowd.bins, [, eTop] = D.ewt.bins;
  const segs = D.seg.map(([li, ti, , e, c, f]) => ({ line: D.lines[li], toward: D.names[ti], e, c, mi: miles(f) }));
  const sum = (pick) => segs.reduce((s, x) => s + (pick(x) ? x.mi : 0), 0);
  const crowdMiles = sum((s) => s.c !== null), crowded = sum((s) => s.c !== null && s.c >= cTop);
  const ewtMiles = sum((s) => s.e !== null), longWait = sum((s) => s.e !== null && s.e >= eTop);
  const both = sum((s) => s.c !== null && s.e !== null && s.c >= cTop && s.e >= eTop);
  // The overlap can only be measured where both are: long-wait stretches on buses, which report crowding.
  const longWaitBus = sum((s) => s.c !== null && s.e !== null && s.e >= eTop);
  const geary = segs.filter((s) => s.line === "38R Geary Rapid" && s.c !== null);
  if (!geary.length) throw new Error("muni-story: muni-peak.json has no crowding on the 38R Geary Rapid");
  // The 29 Sunset's excess wait heading to the Presidio, near its start and near its end: the mean over the first and
  // the last tenth of the direction's stretches, in stop order.
  const e29 = segs.filter((s) => s.line === "29 Sunset" && s.toward === SUNSET_TOWARD && s.e !== null).map((s) => s.e);
  if (e29.length < 10) throw new Error(`muni-story: muni-peak.json has no excess wait on the 29 Sunset toward ${SUNSET_TOWARD}`);
  const k = Math.round(e29.length / 10), sunset = { from: mean(e29.slice(0, k)), to: mean(e29.slice(-k)) };
  // The words each step uses about these figures, checked so a refresh that turns one round stops the build.
  const fastCrowded = sum((s) => FAST.test(s.line) && s.c !== null && s.c >= cTop), fastMiles = sum((s) => FAST.test(s.line) && s.c !== null);
  if (fastCrowded / crowded <= fastMiles / crowdMiles) throw new Error("muni-story: Rapid and Express lines no longer carry more than their share of crowded miles");
  if (sunset.to <= sunset.from || sunset.to < eTop) throw new Error("muni-story: the 29 Sunset's excess wait no longer climbs past the long-wait line toward the Presidio");
  if (both > 0.25 * longWaitBus) throw new Error("muni-story: more than a quarter of long-wait bus miles are crowded, so they no longer \"rarely\" coincide");
  return {
    busLines: new Set(segs.filter((s) => s.c !== null).map((s) => s.line)).size,
    crowdedPct: pct(crowded, crowdMiles),
    crowdedMiles: Math.round(crowded),
    fastCrowdedPct: pct(fastCrowded, crowded),
    fastMilesPct: pct(fastMiles, crowdMiles),
    gearyPeak: Math.round(100 * Math.max(...geary.map((s) => s.c))),
    longWaitPct: pct(longWait, ewtMiles),
    sunsetFrom: one(sunset.from),
    sunsetTo: one(sunset.to),
    bothMiles: one(both),
    longWaitBusMiles: Math.round(longWaitBus),
  };
}

/** The date the map's data was read, for the page's "Data updated" line. */
export const read = () => peak().read;

/** The stage: the map and its key. The key's words are filled by the script, from the step's metric. */
// The map draws 511's occupancy readings and stop records, so the stage carries the 511 line (src/attribution-511.mjs).
export const stage = `<div class="sm-story-stage"><div class="sm-story-map"><div class="mu-canvas"></div></div>` +
  `<div class="mu-key" aria-live="polite"></div>${ATTR_511}</div>`;

const CSS = `<style>
.sm-story-map .mu-canvas { position: absolute; inset: 0; }
.mu-key { position: absolute; top: 10px; right: 10px; z-index: 4; max-width: 300px; padding: 8px 10px; background: rgba(255,255,255,0.94);
  border: 1px solid var(--rule); border-radius: 6px; font-size: 0.82rem; line-height: 1.3; color: var(--ink); }
.mu-key:empty { display: none; }
/* The script moves the 511 line into the map's credit line, so it covers no label, key or text box. */
.sm-story-stage .sf-gattrib .attr-511 { display: inline; margin: 0 !important; font-size: inherit !important; color: inherit !important; }
.sm-story-stage .sf-gattrib .attr-511::after { content: " \\00b7 "; }
.sm-story-stage .sf-gattrib .maplibregl-ctrl-attrib-inner { display: inline; }
.sm-story-stage .sf-gattrib { line-height: 11px; }   /* one short row, under the step boxes' 12 px foot */
.sm-story-stage > .attr-511 { display: none; }
.mu-key b { display: block; font-size: 0.86rem; margin-bottom: 2px; }
.mu-key .mu-when { display: block; color: var(--muted); font-size: 0.76rem; margin-bottom: 4px; }
.mu-key .mu-sw { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.mu-key .mu-sw span { display: inline-flex; align-items: center; gap: 5px; }
.mu-key i { display: inline-block; width: 18px; height: 5px; border-radius: 1px; }
@media (max-width: 760px) {
  .mu-key { left: 6px; right: 6px; top: 6px; max-width: none; padding: 5px 8px; font-size: 0.74rem; }
  .mu-key b { font-size: 0.78rem; display: inline; margin-right: 6px; }
  .mu-key .mu-when { display: inline; font-size: 0.72rem; }
  .mu-key .mu-sw { margin-top: 3px; }
}
</style>`;

const SCRIPT = `${WHOLE_BOX_JS}<script>
(function () {
  var boxes = [].slice.call(document.querySelectorAll('[data-story="muni"]'));
  if (!boxes.length) return;
  var stage = boxes[0].querySelector(".sm-story-stage"), D = window.SFW_MUNI_PEAK;
  if (!stage) return;
  var steps = [], boxOf = [];
  boxes.forEach(function (b, bi) { b.querySelectorAll(".sm-step").forEach(function (s) { steps.push(s); boxOf.push(bi); }); });
  var DEF = ${JSON.stringify(DEFAULT_STATE)}, METRIC = ${JSON.stringify(METRICS)};
  var phone = function () { return window.matchMedia("(max-width: 760px)").matches; };
  var stateOf = function (el) { var s = JSON.parse(el.getAttribute("data-state")), o = {}; for (var k in DEF) o[k] = DEF[k]; for (k in s) o[k] = s[k]; return o; };
  var keyEl = stage.querySelector(".mu-key");
  var MON = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var day = function (iso) { return MON[+iso.slice(5, 7) - 1].slice(0, 3) + " " + (+iso.slice(8, 10)); };
  var tok = function (n, d) { return (window.sfMap && sfMap.token(n)) || d; };
  var SEQ = [tok("--seq-3", "#2f7d76"), tok("--seq-2", "#a8892f"), tok("--seq-1", "#9c5f3c")];
  // Observable 10: crowded, long wait, and both.
  var SPLIT = ["#4269d0", "#b28201", "#a463f2"];
  var KEYS = !D ? {} : {
    crowd: { t: "Buses standing room or fuller", w: day(D.crowd.first) + " to " + day(D.crowd.last),
      c: SEQ, l: ["Under " + Math.round(100 * D.crowd.bins[0]) + "%", Math.round(100 * D.crowd.bins[0]) + " to " + Math.round(100 * D.crowd.bins[1]) + "%", Math.round(100 * D.crowd.bins[1]) + "% or more"] },
    ewt: { t: "Extra wait over the schedule", w: "Weekdays, " + MON[+D.ewt.month.slice(5, 7) - 1] + " " + D.ewt.month.slice(0, 4),
      c: SEQ, l: ["Under " + D.ewt.bins[0] + " min", D.ewt.bins[0] + " to " + D.ewt.bins[1] + " min", D.ewt.bins[1] + " min or more"] },
    split: { t: "Standing room or long wait", w: "Weekday rush hour",
      c: SPLIT, l: [Math.round(100 * D.crowd.bins[1]) + "% or more standing room", D.ewt.bins[1] + " min or more extra wait", "Both"] },
  };
  function key(metric) {
    var k = KEYS[metric];
    if (!k) { keyEl.innerHTML = ""; return; }
    keyEl.innerHTML = "<b>" + k.t + "</b><span class=\\"mu-when\\">" + k.w + "</span><span class=\\"mu-sw\\">" +
      k.l.map(function (l, i) { return "<span><i style=\\"background:" + k.c[i] + "\\"></i>" + l + "</span>"; }).join("") + "</span>";
  }
  var bin = function (v, b) { return v < b[0] ? 0 : v < b[1] ? 1 : 2; };
  // One feature a stretch, with its bin on each map and its place in the split (-1: neither).
  var feats = [], extent = {};
  if (D) D.seg.forEach(function (r) {
    var co = [], x = 0, y = 0, f = r[5];
    for (var i = 0; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; co.push([x / 1e5, y / 1e5]); }
    var line = D.lines[r[0]], e = r[3], c = r[4];
    var hiC = c !== null && c >= D.crowd.bins[1], hiE = e !== null && e >= D.ewt.bins[1];
    feats.push({ type: "Feature", geometry: { type: "LineString", coordinates: co },
      properties: { l: line, t: D.names[r[1]], kc: c === null ? -1 : bin(c, D.crowd.bins), ke: e === null ? -1 : bin(e, D.ewt.bins), ks: hiC && hiE ? 2 : hiE ? 1 : hiC ? 0 : -1, v: c === null ? 0 : c, w: e === null ? 0 : e } });
    var b = extent[line] || (extent[line] = [[180, 90], [-180, -90]]);
    co.forEach(function (p) { b[0][0] = Math.min(b[0][0], p[0]); b[0][1] = Math.min(b[0][1], p[1]); b[1][0] = Math.max(b[1][0], p[0]); b[1][1] = Math.max(b[1][1], p[1]); });
  });
  // Room for the step cards: a column on the left of a wide screen, the bottom of a phone's, and the key on top.
  function pad() {
    var w = window.innerWidth, h = window.innerHeight;
    return phone() ? { top: 70, bottom: Math.round(h * 0.38), left: 12, right: 12 } : { top: 40, bottom: 30, left: Math.min(w * 0.45, Math.max(16, w / 2 - 640) + 360), right: 40 };
  }
  var map = D && window.sfMap ? sfMap.create(stage.querySelector(".mu-canvas"), { bounds: D.bounds, padding: pad, interactive: false }) : null;
  var a511 = stage.querySelector(".attr-511"), att = map && map.getContainer().querySelector(".sf-gattrib");
  if (a511 && att) att.insertBefore(a511, att.firstChild);   // the 511 line on the map's credit line
  if (!D) stage.querySelector(".mu-canvas").textContent = "The map's data didn't load. Every figure is in the text.";
  var W = function (a, b) { return ["interpolate", ["linear"], ["zoom"], 11, a, 15, b]; };
  function colour(m) {
    if (m === "split") return ["match", ["get", "ks"], 0, SPLIT[0], 1, SPLIT[1], SPLIT[2]];
    return ["match", ["get", m === "ewt" ? "ke" : "kc"], 0, SEQ[0], 1, SEQ[1], SEQ[2]];
  }
  function filter(m) { return [">=", ["get", m === "split" ? "ks" : m === "ewt" ? "ke" : "kc"], 0]; }
  var loaded = false, want = null;
  function apply(s, dur) {
    if (!map || !loaded) { want = s; return; }
    var m = METRIC.indexOf(s.metric) >= 0 ? s.metric : "crowd", on = s.lines || [];
    var lit = on.length ? ["in", ["get", "l"], ["literal", on]] : true;
    if (on.length && s.toward) lit = ["all", lit, ["==", ["get", "t"], s.toward]];
    map.setFilter("mu", filter(m));
    map.setPaintProperty("mu", "line-color", colour(m));
    map.setLayoutProperty("mu", "line-sort-key", m === "ewt" ? ["get", "w"] : m === "split" ? ["get", "ks"] : ["get", "v"]);
    map.setPaintProperty("mu", "line-opacity", on.length ? ["case", lit, 1, 0] : 1);
    map.setPaintProperty("mu-base", "line-opacity", on.length ? 0.7 : 0);
    var o = { duration: dur, padding: pad(), essential: false };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) o.duration = 0;
    if (s.camera) map.flyTo(Object.assign({ center: s.camera.center, zoom: s.camera.zoom }, o));
    else {
      var b = null;
      on.forEach(function (l) { var e = extent[l]; if (!e) return; b = b ? [[Math.min(b[0][0], e[0][0]), Math.min(b[0][1], e[0][1])], [Math.max(b[1][0], e[1][0]), Math.max(b[1][1], e[1][1])]] : [e[0].slice(), e[1].slice()]; });
      map.fitBounds(b || D.bounds, o);
    }
  }
  if (map) map.on("load", function () {
    map.addSource("mu", { type: "geojson", data: { type: "FeatureCollection", features: feats } });
    var under = sfMap.under(map);
    // The faded context when a step names lines: every stretch in a thin grey.
    map.addLayer({ id: "mu-base", type: "line", source: "mu", layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#5f6b78", "line-width": W(1, 2.4), "line-dasharray": [2, 1.5], "line-opacity": 0 } }, under);
    map.addLayer({ id: "mu", type: "line", source: "mu", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "v"] },
      paint: { "line-color": colour("crowd"), "line-width": W(2, 6), "line-offset": W(1, 3.5), "line-opacity-transition": { duration: 500 } } }, under);
    loaded = true;
    if (want) apply(want, 0);
    map.once("idle", function () { window.__ready = 2; });
  });
  else window.__ready = 2;
  var active = -1, here = 0;
  function moveTo(bi) {
    if (bi === here) return;
    boxes[bi].querySelector(".sm-story-graphic").appendChild(stage);
    here = bi;
    if (map) map.resize();
  }
  function enter(i) {
    moveTo(boxOf[i]);
    var first = active < 0;
    active = i;
    steps.forEach(function (s, k) { s.classList.toggle("is-active", k === i); });
    var s = stateOf(steps[i]);
    key(s.metric);
    apply(s, first ? 0 : 1400);
  }
  boxes.forEach(function (b) { b.sfStep = function (i) { if (whole) whole.sync(i); enter(i); }; });
  // a step takes over once its whole words box is on screen (story-whole-box.mjs)
  enter(0);
  var whole = window.sfWholeStep ? window.sfWholeStep(steps, enter) : null;
  window.addEventListener("resize", function () { if (active >= 0) apply(stateOf(steps[active]), 0); });
})();
</script>`;

/** The story block's entry for this map (src/safety-map/story.mjs MAPS). */
export const STORY = {
  figures,
  read,
  stage,
  attrs: "",
  head: CSS,
  // The data as a script, the same file the muni-key embed loads, then the glue.
  scripts: () => `<script src="/embed/muni/peak.js"></script>\n${SCRIPT}`,
  check(state, owner) {
    if (state.metric !== undefined && !METRICS.includes(state.metric)) throw new Error(`${owner}: <MapStory map="muni"> metric "${state.metric}" is none of ${METRICS.join(", ")}`);
    const lines = new Set(peak().lines);
    for (const l of state.lines || []) if (!lines.has(l)) throw new Error(`${owner}: <MapStory map="muni"> names line "${l}", which muni-peak.json doesn't draw`);
    if (state.toward !== undefined && !peak().names.includes(state.toward)) throw new Error(`${owner}: <MapStory map="muni"> toward "${state.toward}" is no stop in muni-peak.json`);
  },
};
