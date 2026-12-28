// The Street Safety map as standalone figures for a board doc, one per named state: /embed/street-safety/<block>/,
// also at /embed/bike/<block>/ because the board maps its one `sfworks` directive to /embed/bike/{block}/ (see
// src/pages/embed-injuries.mjs). Each is the map with its key and corner chart and no filter panel, so it reads with
// no control touched; a reader can still click the chart's bars, and a link opens the full map in the same state.
//
// Bryan, 2026-11-19, on Part 1.2: the HIN in 10-mile groups worst
// to best, stepping through the worst four groups of 2022 to 2024 with the group chart, and each year's worst 10 miles
// from 2020 to 2025. Kept out of the sitemap and marked noindex.

import { codeLink } from "../tool-code.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FONTS, CSS } from "../layout.mjs";
import { MAP_HEAD } from "../maplibre.mjs";
import { storyPicture } from "../story-picture.mjs";
import { LABEL, LABEL_HALO, CALLOUT_CSS, CALLOUT_JS } from "../map-callouts.mjs";
import { areaControl, AREA_CSS, AREA_JS } from "../area-select.mjs";
import { SCRIPT, CSS as MAP_CSS, KIT_HEAD, DATA_URL, CRASHES_URL, CHART_SCRIPT, inlineData, STATE, districtsData } from "../safety-map/index.mjs";

export const path = "/embed/street-safety";
export const file = "embed/street-safety/index.html";
export const asset = true;
export const sitemap = false;

const groups = { hin: ["groups"], rank: "2022-2024", chart: { id: "by-hin-group" }, filter: { years: [2022, 2024] } };
/** Each block's state (src/safety-map/state.js), laid over the defaults. */
export const BLOCKS = {
  "street-safety-hin-groups": { ...groups },
  ...Object.fromEntries([1, 2, 3, 4].map((g) => [`street-safety-hin-group-${g}`, { ...groups, filter: { years: [2022, 2024], hinGroup: [g] } }])),
  ...Object.fromEntries(STATE.WORST_YEARS.map((y) => [`street-safety-worst-${y}`, { hin: [], worst: y, chart: { id: "worst-overlap" } }])),
};
const DASHBOARD = "/transportation/street-safety/";

const PAGE_CSS = `<style>
html, body { margin: 0; background: #fff; }
.es { position: relative; height: 560px; }
.es .es-map { position: absolute; inset: 0; }
.es .es-map .sm-canvas { height: 100%; border-radius: 0; }
.es .sm-legend .es-open { display: inline-block; margin: 4px 10px 0 0; font-size: 0.75rem; }
.es .sm-legend .gh-link { margin: 4px 10px 0 0; font-size: 0.75rem; }
/* On a phone nothing covers the map: the headline and key, then the chart, sit below it. */
@media (max-width: 760px) {
  .es { height: auto; display: flex; flex-direction: column; }
  .es .es-map { position: relative; height: 420px; }
  .es .sm-ov.sm-legend, .es .sm-ov.sm-chart { position: static; width: auto; max-width: none; max-height: none; margin: 6px 6px 0; box-shadow: none; }
  .es .sm-ov.sm-chart { order: 2; margin-bottom: 6px; }
  .es .sm-chart .plot-chart-note { display: block; }
}
</style>`;

function heightScript(name) {
  return `<script>
(function () {
  function send() { try { parent.postMessage({ type: "sfworks:height", block: ${JSON.stringify(name)}, height: document.documentElement.scrollHeight }, "*"); } catch (e) {} }
  send(); window.addEventListener("load", send);
})();
</script>`;
}

function embedPage(name) {
  const state = BLOCKS[name];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Street Safety Map — SF Works</title>
<link rel="stylesheet" href="${FONTS}">
<style>${CSS}</style>
${KIT_HEAD}
${MAP_CSS}
${PAGE_CSS}
</head>
<body>
<div class="es sm-stage" data-es>
  <div class="es-map"></div>
  <div class="sm-ov sm-legend"><p class="sm-head" data-headline aria-live="polite"></p><div class="sm-key" data-key></div><a class="es-open" target="_blank" rel="noopener" data-open href="${DASHBOARD}">Open the full map</a>${codeLink(DASHBOARD)}</div>
  <div class="sm-ov sm-chart" data-chart hidden><div class="sm-chart-slot"></div></div>
  <div class="sm-ov sm-cardslot" data-card></div>
</div>
${MAP_HEAD}
${inlineData()}
${SCRIPT}
${CHART_SCRIPT}
<script>
(function () {
  var root = document.querySelector("[data-es]");
  var ctl = SafetyMap.create(root.querySelector(".es-map"), { lib: maplibregl, basemap: sfMap, cards: CrashCards, state: SafetyMapState, routes: window.muniRoutes,
    dataUrl: ${JSON.stringify(DATA_URL)}, crashesUrl: ${JSON.stringify(CRASHES_URL)}, initial: ${JSON.stringify(state)}, cooperative: true, cardHost: root.querySelector("[data-card]") });
  SafetyOverlay.attach(ctl, { key: root.querySelector("[data-key]"), headline: root.querySelector("[data-headline]"), chart: root.querySelector("[data-chart]") });
  var open = root.querySelector("[data-open]");
  ctl.on(function (s) { open.href = ${JSON.stringify(DASHBOARD)} + SafetyMapState.toHash(s); });
  open.href = ${JSON.stringify(DASHBOARD)} + SafetyMapState.toHash(SafetyMapState.merge(SafetyMapState.DEFAULTS, ${JSON.stringify(state)}));
  window.__ctl = ctl;
  ctl.ready.then(function () { window.__ready = 2; }, function () { window.__ready = 2; });
})();
</script>
${heightScript(name)}
</body>
</html>
`;
}

export function render() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Street Safety figures for embedding — SF Works</title></head>
<body><h1>Street Safety figures for embedding</h1><ul>
${Object.keys(BLOCKS).map((b) => `<li><a href="/embed/street-safety/${b}/">${b}</a></li>`).join("\n")}
</ul></body></html>
`;
}

// ---- The story frame: /embed/street-safety/story/?story=1 ----------------------------------------------------------
//
// The map a board doc's <MapStory map="street-safety"> frames (content/transportation/safer-streets-whitepaper/
// components/map-story.mjs), for Part 1.8's injury story (Bryan, 2026-12-09: "Add a story for
// this map please based on existing stories and discoveries"). The site draws the same tag with the map inline
// (src/safety-map/story.mjs); a board doc can only frame a page, so this is the map, its key with the headline figure,
// and its corner chart, filling the frame, with no panel and no buttons. It takes each step's state by postMessage
// ("sfworks:sm-state", with the room the story's words box takes as `pad`), laid over the defaults (replace), and
// answers "sfworks:sm-ready" once its data is in and "sfworks:sm-idle" once a step's view has drawn. The words box
// takes the left of a wide story and the foot of a narrow one, so the key and chart sit on the right of a wide frame
// and across the top of a narrow one, and the camera keeps clear of all three (MapLibre's own padding).
//
// Beyond the map's own state (src/safety-map/state.js), a step may carry, for this frame alone:
//   controls  ["area"] and/or ["severity"]: that filter, as the full map labels it, at the head of the key. The area
//             is the full map's own Area control (src/area-select.mjs: every district and neighborhood, in its Web
//             Awesome popover), showing the step's area (Bryan, 2026-12-15: "please use the actual dropdown and label
//             where possible"); the reader can't pick from it here, since nothing in the frame takes a click
//   click     a pointer acts the step out before the map changes: "area", "severity", "chart" (the Summary Chart's
//             menu), "bar:<key>" (a bar of it) or "crash" (the step's crash on the map). Bryan, 2026-12-10: "Show mouse
//             clicking". The story leaves it out on the way back, and reduced motion does too.
//   hover     a bar of the chart, as a reader's pointer on it: only its people on the map
//   mark      "factor": the open crash card's primary factor line, marked
//   callout   { bar, text, after }: a label reading `text` (else the bar's own name) beside the chart's bar `bar`, with
//             a line to it, `after` seconds (default 1) after the step's map has drawn; it holds while the step is sent
//             again
//   cameras   true: an icon at each of the city's fixed speed cameras, one of them named. "red-light": the same at each
//             intersection on SFMTA's red light camera list, the one that catches illegal right turns named apart. The
//             names are the map stories' callouts (src/map-callouts.mjs sfCallouts, in its highlight colour), laid out
//             clear of the words box, the key, the chart and the other cameras, with a leader line to their camera
//             (Bryan, 2026-12-15: "Move the speed camera label somewhere where it's not under the text boxes and use
//             highlight color for callouts")
// and a step's `crash` opens that crash's card in the key and chart's place.
const cameraRows = (f) => JSON.stringify(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "data/street-safety", `${f}.json`), "utf8")).cameras);
export const STORY_PATH = "/embed/street-safety/story/";
const STORY_CSS = `<style>
html, body { margin: 0; height: 100%; overflow: hidden; background: #eef1f4; }
.sst { position: absolute; inset: 0; }
.sst .sst-map { position: absolute; inset: 0; }
.sst .sst-map .sm-canvas { height: 100%; border-radius: 0; }
.sst .sm-legend { left: auto; right: 10px; top: 10px; bottom: auto; width: 300px; max-width: 300px; }
.sst .sm-chart { right: 10px; top: auto; bottom: 26px; width: 300px; max-height: calc(100% - 190px); }
.sst .maplibregl-ctrl-top-right { display: none; }
.sst .sm-chart-hint { display: none; }   /* nothing here takes a click */
.sst-ctl { margin: 0 0 6px; }
.sst-ctl[hidden] { display: none; }
.sst-ctl label { display: block; margin: 0 0 2px; font-size: 0.75rem; color: var(--sm-muted, #59626f); }
.sst-ctl .sst-pick { display: flex; justify-content: space-between; gap: 8px; padding: 4px 8px; border: 1px solid #b9c2cc; border-radius: 6px; background: #fff; font-size: 0.82rem; }
.sst-ctl .sst-pick::after { content: "\\25BE"; }
.sst-menu { margin: 2px 0 0; padding: 3px 0; list-style: none; border: 1px solid #b9c2cc; border-radius: 6px; background: #fff; box-shadow: 0 2px 10px rgba(20,30,40,.18); font-size: 0.82rem; }
.sst-menu[hidden] { display: none; }
.sst-menu li { padding: 3px 8px; }
.sst-menu li.on { background: #e6f2f0; font-weight: 600; }
/* The Area control (src/area-select.mjs) shows the step's area; the story acts the clicks out, the reader makes none. */
.sst-ctl[data-ctl="area"] { pointer-events: none; }
.sst-ctl[data-ctl="area"] .ss-lab { margin: 0 0 2px; font-size: 0.75rem; font-weight: 400; color: var(--sm-muted, #59626f); }
.sst-ctl[data-ctl="area"] .ss-field-open { min-height: 28px; font-size: 0.82rem; }
.sst-only { margin: 2px 0 6px; font-weight: 600; font-size: 0.8rem; }
.sst-only[hidden] { display: none; }
.sst .sm-cardslot { top: 10px; right: 10px; width: 340px; max-height: calc(100% - 36px); }
.sst.has-card .sm-legend { visibility: hidden; }
.sst-cam { width: 22px; height: 22px; border-radius: 50%; background: #1d2733; border: 2px solid #fff; box-shadow: 0 1px 4px rgba(20,30,40,.45); box-sizing: border-box; z-index: 2; }
.sst-cam svg { display: block; width: 18px; height: 18px; }
html.sst-narrow .sst-cam { width: 16px; height: 16px; border-width: 1.5px; }
html.sst-narrow .sst-cam svg { width: 13px; height: 13px; }
/* The room the story's words box takes (the step's pad), which a callout keeps clear of. */
.sst-words { position: absolute; pointer-events: none; visibility: hidden; }
.sst .sf-callout { z-index: 4; }
.sst .sst-mark { background: #fdf0c8; box-shadow: 0 0 0 3px #efb118; border-radius: 3px; }
.sst-callout { position: absolute; z-index: 4; padding: 3px 9px; border-radius: 6px; background: ${LABEL.ink}; color: ${LABEL.on}; border: 1px solid ${LABEL.halo}; font: 700 13px/18px system-ui, sans-serif; box-shadow: 0 1px 5px rgba(20,30,40,.18); pointer-events: none; animation: sst-in .3s ease-out; }
.sst-callout[hidden] { display: none; }
.sst-callout-line { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 4; pointer-events: none; overflow: visible; }
.sst-callout-line line { stroke: ${LABEL.ink}; stroke-width: 1.5; }
.sst-callout-line { filter: ${LABEL_HALO}; }
@keyframes sst-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .sst-callout { animation: none; } }
.sst .sm-hit.sst-hot { background: rgba(47,125,118,.16); outline: 2px solid #2f7d76; outline-offset: -1px; }
.sst-mouse { position: absolute; z-index: 9; left: 0; top: 0; width: 26px; height: 26px; opacity: 0; pointer-events: none; transition: transform 700ms ease-in-out, opacity 200ms; }
.sst-mouse.on { opacity: 1; }
.sst-mouse.down::before { content: ""; position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%; border: 3px solid #2f7d76; animation: sst-tap 350ms ease-out; }
@keyframes sst-tap { from { transform: scale(.3); } to { transform: scale(1.3); opacity: 0; } }
html:not(.sst-narrow) .sst:has(.sst-ctl:not([hidden])) .sm-chart { max-height: calc(100% - 270px); }
/* Narrow: the words box is at the foot, so the key and the chart share the top. */
html.sst-narrow .sst .sm-legend { left: 6px; right: auto; top: 6px; width: auto; max-width: calc(56% - 8px); padding: 4px 6px; }
html.sst-narrow .sst .sm-legend .sm-key { font-size: 0.7rem; gap: 0 8px; }
html.sst-narrow .sst .sm-legend .sm-key img { width: 14px; height: 14px; }
html.sst-narrow .sst .sm-head { font-size: 0.74rem; }
html.sst-narrow .sst .sm-cardslot { left: 6px; right: 6px; top: 6px; bottom: auto; width: auto; max-height: 48%; }
html.sst-narrow .sst .sm-chart { left: auto; right: 6px; top: 6px; bottom: auto; width: calc(44% - 4px); max-height: 38%; padding: 4px 6px 2px; }
/* The flow story (?flow) has a fixed Skip to End button at the frame's top right (44px tall, 12px down on a wide
   screen, 8px on a phone), so what sits there starts below it. */
html.sst-flow:not(.sst-narrow) .sst .sm-legend, html.sst-flow:not(.sst-narrow) .sst .sm-cardslot { top: 66px; }
html.sst-flow:not(.sst-narrow) .sst .sm-cardslot { max-height: calc(100% - 92px); }
html.sst-flow.sst-narrow .sst .sm-chart, html.sst-flow.sst-narrow .sst .sm-cardslot { top: 58px; }
/* and the key starts below the story's Open Interactive Map button, top left (src/open-map-link.mjs) */
html.sst-flow.sst-narrow .sst .sm-legend { top: 58px; }
</style>`;

function storyFrame() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Street Safety Map, story frame — SF Works</title>
<link rel="stylesheet" href="${FONTS}">
<style>${CSS}</style>
${KIT_HEAD}
${MAP_CSS}
<style>${AREA_CSS}</style>
${CALLOUT_CSS}
${STORY_CSS}
${storyPicture([".maplibregl-canvas"])}
</head>
<body>
<div class="sst sm-stage" data-sst>
  <div class="sst-map"></div>
  <div class="sm-ov sm-legend">
    <div class="sst-ctl" data-ctl="area" hidden>${areaControl().replace('<button type="button"', '<button type="button" tabindex="-1"')}</div>
    <div class="sst-ctl" data-ctl="severity" hidden><label>Least severe injury shown</label><div class="sst-pick"><span></span></div><ul class="sst-menu" hidden>${STATE.SEVERITIES.slice().reverse().map((x) => `<li data-v="${x[0]}">${x[1]}</li>`).join("")}</ul></div>
    <p class="sst-only" data-only hidden></p>
    <p class="sm-head" data-headline aria-live="polite"></p><div class="sm-key" data-key></div></div>
  <div class="sm-ov sm-chart" data-chart hidden><div class="sm-chart-slot"></div></div>
  <div class="sm-ov sm-cardslot" data-card></div>
  <div class="sst-words" data-words="left"></div><div class="sst-words" data-words="bottom"></div><div class="sst-words" data-words="top"></div>
  <div class="sst-mouse" data-mouse aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11.5-6.6.9 3.8 7-2.8 1.4-3.7-7.1L4 20z" fill="#15181c" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg></div>
</div>
${MAP_HEAD}
${inlineData()}
${SCRIPT}
${CHART_SCRIPT}
<script>${AREA_JS}</script>
${CALLOUT_JS}
<script>
(function () {
  var root = document.querySelector("[data-sst]"), html = document.documentElement;
  if (/[?&]flow(&|$)/.test(location.search)) html.classList.add("sst-flow");
  var pad = { top: 12, right: 12, bottom: 12, left: 12 }, seq = 0, ready = false, queued = null, cur = null;
  var narrow = function () { return html.classList.contains("sst-narrow"); };
  // The room the key and the chart take, added to the words box's: the right side of a wide frame, the top of a narrow one.
  function room() {
    var p = Object.assign({}, pad), W = root.clientWidth;
    var lg = root.querySelector(".sm-legend").getBoundingClientRect(), ch = root.querySelector("[data-chart]");
    var chartOn = !ch.hidden && ch.getBoundingClientRect().height > 0, cr = ch.getBoundingClientRect();
    var W2 = cur && cur.crash;   // a crash card takes the key and chart's place
    if (W2) { if (narrow()) p.top = Math.round(root.clientHeight * 0.48) + 12; else p.right = Math.max(p.right, 362); return fits(p); }
    if (narrow()) p.top = Math.max(p.top, Math.round(Math.max(lg.bottom, chartOn ? cr.bottom : 0)) + 8);
    else p.right = Math.max(p.right, Math.round(W - Math.min(lg.left, chartOn ? cr.left : W)) + 12);
    return fits(p);
  }
  // Some map always shows, or the camera has nowhere to frame the city (an invalid point, which stops the step).
  function fits(p) {
    var H = root.clientHeight, W = root.clientWidth;
    p.top = Math.max(0, Math.min(p.top, H - p.bottom - 140));
    p.right = Math.max(0, Math.min(p.right, W - p.left - 140));
    return p;
  }
  var ctl = SafetyMap.create(root.querySelector(".sst-map"), { lib: maplibregl, basemap: sfMap, cards: CrashCards, state: SafetyMapState, routes: window.muniRoutes, districts: ${JSON.stringify(districtsData())}, cardHost: root.querySelector("[data-card]"),
    dataUrl: ${JSON.stringify(DATA_URL)}, crashesUrl: ${JSON.stringify(CRASHES_URL)}, story: true, interactive: false,
    fitPadding: function () { return 8; } });
  SafetyOverlay.attach(ctl, { key: root.querySelector("[data-key]"), headline: root.querySelector("[data-headline]"), chart: root.querySelector("[data-chart]"), picker: true, chartLabel: "Summary Chart", noAreaShare: true });
  // What the controls a step shows say: the state the map is in. The Area control's value is the full map's: "all",
  // "district:<n>" or the neighborhood's name with spaces as "_".
  var areaPick = areaPicker(function () {}), areaPop = root.querySelector(".ss-area-pop");
  // The full map puts the cursor in the search box as the popover opens; the story's pointer clicks a name instead.
  areaPop.addEventListener("wa-after-show", function () { var f = document.getElementById("ss-area-find"); if (document.activeElement === f) f.blur(); });
  function areaValue(a) { return a && a.district ? "district:" + a.district : a && a.hood ? String(a.hood).replace(/ /g, "_") : "all"; }
  function controls(s, want) {
    var areaEl = root.querySelector('[data-ctl="area"]');
    areaEl.hidden = (want || []).indexOf("area") < 0;
    areaPick.show(areaValue(s.filter.area));
    areaPop.open = false;
    [["severity", s.filter.severity]].forEach(function (c) {
      var el = root.querySelector('[data-ctl="' + c[0] + '"]');
      el.hidden = (want || []).indexOf(c[0]) < 0;
      [].forEach.call(el.querySelectorAll("li"), function (li) { li.classList.toggle("on", li.dataset.v === c[1]); if (li.dataset.v === c[1]) el.querySelector(".sst-pick span").textContent = li.textContent; });
      el.querySelector("ul").hidden = true;
    });
    var only = root.querySelector("[data-only]"), a = s.filter.area;
    // Bryan, 2026-12-14: the story needs no "Only showing District N" note.
    only.hidden = true; only.textContent = "";
  }
  // The bar a step points at, marked again each time the chart is redrawn.
  // A phone's chart can be taller than its box, so it scrolls to the bar.
  function hot() {
    [].forEach.call(root.querySelectorAll(".sm-hit"), function (b) {
      var on = !!(cur && cur.hover) && b.dataset.key === cur.hover, box = on && b.closest(".sm-chart");
      b.classList.toggle("sst-hot", on);
      if (!box) return;
      var r = b.getBoundingClientRect(), v = box.getBoundingClientRect();
      if (r.bottom > v.bottom - 4) box.scrollTop += r.bottom - v.bottom + 4; else if (r.top < v.top) box.scrollTop += r.top - v.top;
    });
  }
  // A step's callout: a label beside one bar of the chart with a line to it, coming in a set time after the step's map
  // has drawn (Bryan, 2026-12-12: "Add a callout on Pedestrian violation just slightly after the text appears"). Timed
  // from the drawn map, not from the words, so it never lands on the chart the step before left and then moves when
  // the bars re-sort. It stays put while the step is sent again, and goes the moment a step without it arrives.
  var call = { key: "", el: null, line: null, timer: 0, on: false, armed: false };
  function callout(spec) {
    var key = spec && spec.bar ? JSON.stringify(spec) : "";
    if (key === call.key) return;   // the same callout, shown or on its way: leave it
    clearTimeout(call.timer);
    call.key = key; call.on = call.armed = false;
    if (call.el) { call.el.remove(); call.line.remove(); call.el = call.line = null; }
  }
  function armCallout() {
    if (!call.key || call.armed) return;
    call.armed = true;
    var key = call.key, after = JSON.parse(key).after;
    call.timer = setTimeout(function () {
      if (call.key !== key) return;
      var el = document.createElement("div"), line = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      el.className = "sst-callout"; el.setAttribute("data-callout", JSON.parse(key).bar);
      line.setAttribute("class", "sst-callout-line"); line.setAttribute("aria-hidden", "true");
      line.innerHTML = "<line/>";
      root.appendChild(line); root.appendChild(el);
      call.el = el; call.line = line; call.on = true;
      placeCallout();
    }, Math.max(0, +(after == null ? 1 : after)) * 1000);
  }
  function placeCallout() {
    if (!call.on) return;
    var spec = JSON.parse(call.key), chart = root.querySelector("[data-chart]"), hit = root.querySelector('.sm-hit[data-key="' + spec.bar + '"]');
    var hits = [].slice.call(root.querySelectorAll(".sm-chart-hits .sm-hit")), rects = root.querySelectorAll('.sm-chart-slot g[aria-label="bar"] rect');
    var rect = hit && rects[hits.indexOf(hit)];
    var gone = !rect || chart.hidden || !chart.getBoundingClientRect().height;
    if (!gone) { var cr = chart.getBoundingClientRect(), rr = rect.getBoundingClientRect(); gone = rr.bottom < cr.top || rr.top > cr.bottom; }
    call.el.hidden = gone; call.line.style.display = gone ? "none" : "";
    if (gone) return;
    var b = root.getBoundingClientRect(), lg = root.querySelector(".sm-legend").getBoundingClientRect();
    call.el.textContent = spec.text || (hit.getAttribute("aria-label") || "").split(":")[0];
    call.el.style.maxWidth = Math.max(120, cr.left - b.left - 40) + "px";
    var w = call.el.offsetWidth, h = call.el.offsetHeight, y = (rr.top + rr.bottom) / 2 - b.top;
    var x = cr.left - b.left - 28 - w, top = y - h / 2;
    // On a phone the key sits to the chart's left: the label goes under it, its line angled up to the bar.
    if (x < lg.right - b.left + 4 && top < lg.bottom - b.top + 6 && top + h > lg.top - b.top) top = lg.bottom - b.top + 8;
    call.el.style.left = Math.round(Math.max(6, x)) + "px"; call.el.style.top = Math.round(top) + "px";
    var l = call.line.firstChild;
    l.setAttribute("x1", Math.round(Math.max(6, x) + w)); l.setAttribute("y1", Math.round(top + h / 2));
    l.setAttribute("x2", Math.round(rr.left - b.left - 3)); l.setAttribute("y2", Math.round(y));
  }
  ctl.on(function () { requestAnimationFrame(function () { hot(); placeCallout(); }); });
  window.addEventListener("resize", function () { requestAnimationFrame(placeCallout); });
  function mark(n, tries) {
    if (n !== seq) return;
    var k = [].filter.call(root.querySelectorAll("[data-card] .cc-k, [data-card] dt"), function (e) { return /^Primary factor/.test(e.textContent); })[0];
    if (!k) { if (tries) setTimeout(function () { mark(n, tries - 1); }, 100); return; }
    var line = k.closest("p") || k, slot = root.querySelector("[data-card]");
    line.classList.add("sst-mark");
    if (k.tagName === "DT" && k.nextElementSibling) k.nextElementSibling.classList.add("sst-mark");
    slot.scrollTop += line.getBoundingClientRect().top - slot.getBoundingClientRect().top - slot.clientHeight / 3;
  }
  // The room the story's words box takes, from the step's pad: the column on the left of a wide story, the band at the
  // foot of a narrow one, and the strip along the top (the flow story's Skip to End button).
  function words() {
    var W = root.clientWidth, H = root.clientHeight, at = function (k, l, t, w, h) { var e = root.querySelector('[data-words="' + k + '"]'); e.style.left = l + "px"; e.style.top = t + "px"; e.style.width = Math.max(0, w) + "px"; e.style.height = Math.max(0, h) + "px"; };
    at("left", 0, 0, pad.left > 24 ? pad.left : 0, H);
    at("bottom", 0, H - (pad.bottom > 24 ? pad.bottom : 0), W, pad.bottom > 24 ? pad.bottom : 0);
    at("top", 0, 0, W, pad.top > 24 ? pad.top : 0);
  }
  // The city's fixed speed cameras, or its red light cameras, one out of the crowd named by a callout.
  var CAMS = { speed: ${cameraRows("speed-cameras")}, "red-light": ${cameraRows("red-light-cameras")} }, camMarks = [], camSet = null, camCalls = null;
  function cameras(on) {
    var set = on === true ? "speed" : on || null;
    if (!camCalls) camCalls = sfCallouts(ctl.map(), { avoid: function () {
      return [].slice.call(root.querySelectorAll(".sst-words, .sm-legend, [data-chart]:not([hidden]), .sm-cardslot, .sst-cam"));
    } });
    if (set === camSet) return;
    camMarks.forEach(function (k) { k.remove(); });
    camSet = set;
    // One callout names the kind of camera, from whichever camera has room for it clear of the words box: the one the
    // story first named (Sloat Blvd, 19th Ave) if it fits, else the next that does (Bryan, 2026-12-15: "put the red
    // light camera callout on a camera that's not under the text box"). The red light list's camera that catches
    // illegal right turns gets no callout of its own: the step is about running red lights (Bryan, same day: "Running
    // red lights shouldn't have a callout labeling illegal right turns?").
    var first = set === "speed" ? /^Sloat/ : /^19th Ave/, pts = [];
    camMarks = (CAMS[set] || []).map(function (c) {
      var el = document.createElement("div");
      el.className = "sst-cam";
      el.innerHTML = '<svg viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="6" width="8.5" height="6.5" rx="1.4" fill="#fff"/><path d="M12 8.6 15 6.8v5L12 10z" fill="#fff"/></svg>';
      if (!c[3]) pts[first.test(c[0]) ? "unshift" : "push"]([c[1], c[2]]);
      return new maplibregl.Marker({ element: el }).setLngLat([c[1], c[2]]).addTo(ctl.map());
    });
    camCalls.set(set && pts.length ? [{ at: pts[0], ats: pts.slice(1), text: set === "speed" ? "Speed camera" : "Red light camera" }] : []);
  }
  // The pointer: each place is found when its turn comes, so a menu that has just opened can be pointed at.
  var mouse = root.querySelector("[data-mouse]");
  function act(m, n, done) {
    var click = m.state.click, st = m.state, q = function (x) { return root.querySelector(x); }, stops = [], clicked = [];
    var wait = function (ms, f) { setTimeout(function () { if (n === seq) f(); else mouse.classList.remove("on"); }, ms); };
    if (click === "area") {
      // The field, then (its popover opened by that click) the step's area in the list.
      q('[data-ctl="area"]').hidden = false;
      var av = areaValue(st.filter && st.filter.area);
      stops = [function () { return q("#ss-area-btn"); }, function () { var o = q('.ss-opt[data-value="' + av + '"]'); if (o) o.scrollIntoView({ block: "nearest" }); return o; }];
      clicked = [function () { areaPop.open = true; }];
    } else if (click === "severity") {
      var v = (st.filter && st.filter.severity) || "severe", ctlEl = q('[data-ctl="severity"]');
      ctlEl.hidden = false;
      stops = [function () { return ctlEl.querySelector(".sst-pick"); }, function () { ctlEl.querySelector("ul").hidden = false; return ctlEl.querySelector('li[data-v="' + v + '"]'); }];
    } else if (click === "chart") stops = [function () { return q(".sm-chart-pickwrap"); }];
    else if (/^bar:/.test(click)) stops = [function () { return q('.sm-hit[data-key="' + click.slice(4) + '"]'); }];
    else if (click === "crash") stops = [function () { var p = ctl.figures().rows.filter(function (x) { return x.cs === String(st.crash); })[0]; return p && p.c ? ctl.map().project(p.c) : null; }];
    if (!mouse.classList.contains("on")) { mouse.style.transition = "none"; mouse.style.transform = "translate(" + root.clientWidth / 2 + "px," + root.clientHeight / 2 + "px)"; mouse.offsetWidth; mouse.style.transition = ""; mouse.classList.add("on"); }
    (function next(i) {
      if (i >= stops.length) { mouse.classList.remove("on"); return done(); }
      var t = stops[i]();
      if (!t) return next(i + 1);
      var b = root.getBoundingClientRect(), r = t.getBoundingClientRect ? t.getBoundingClientRect() : null;
      var x = r ? r.left - b.left + Math.min(r.width / 2, 90) : t.x, y = r ? r.top - b.top + r.height / 2 : t.y;
      mouse.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
      wait(800, function () { mouse.classList.add("down"); if (clicked[i]) clicked[i](); wait(380, function () { mouse.classList.remove("down"); next(i + 1); }); });
    })(0);
  }
  var post = function (m) { if (window.parent !== window) window.parent.postMessage(m, "*"); };
  function show(m) {
    var n = ++seq;
    // A parent that sends the box's place (m.cover) has laid its story out wide, whatever this frame's own width; the
    // flow story (?flow) sends none, so its frame goes by its own width.
    html.classList.toggle("sst-narrow", !m.cover && !(html.classList.contains("sst-flow") && !matchMedia("(max-width: 760px)").matches));
    pad = m.pad || pad;
    words();
    callout(m.state && m.state.callout);
    if (m.state && m.state.click && m.duration && !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return act(m, n, function () { draw(m, n); });
    mouse.classList.remove("on", "down");
    draw(m, n);
  }
  function draw(m, n) {
    var map = ctl.map(), st = Object.assign({}, m.state || {});
    cur = { hover: st.hover || null, crash: st.crash || null };
    var want = st.controls, marked = st.mark;
    cameras(st.cameras);
    ["box", "controls", "click", "hover", "mark", "cameras", "callout"].forEach(function (k) { delete st[k]; });
    var ms = m.duration == null ? 1400 : m.duration;
    root.classList.toggle("has-card", !!st.crash);
    // The step's data first, all of it at once (its filters and its area together, so no frame shows one without the
    // other), at the camera already showing, so the key and the chart take their size; then the camera, clear of them
    // and of the words.
    var was = ctl.getState(), keep = Object.assign({}, st, { camera: was.camera });
    if (was.crash !== st.crash) delete keep.crash;   // a card opens with the camera, and one already open stays
    ctl.setState(keep, { duration: 0, replace: true, fit: false });
    // The hovered bar goes from one cause straight to the next, in the same frame as the state: clearing it first drew
    // the whole map for a frame between two causes, a blink that hides what changed (Bryan, 2026-12-12: "all of the
    // data blinks in between switching to the next filtered item ... Built all transition in a way where there's no
    // intermediate step").
    ctl.chartHover(cur.hover);
    controls(SafetyMapState.normalize(st), want);
    requestAnimationFrame(function () {
      if (n !== seq) return;
      // A step with no camera and no area shows the whole city; one with an area, that area. Either fills the whole
      // frame under the words, key and chart (sfMap's story fit; Bryan, 2026-12-14: "it's okay to be behind the text
      // boxes"). A step's own camera, a close-up, keeps the room clear of them.
      var city = !st.camera && !(st.filter && st.filter.area);
      map.setPadding(st.camera ? room() : { top: 0, right: 0, bottom: 0, left: 0 });
      ctl.setState(st, { duration: ms, replace: true, refit: true });
      ctl.chartHover(cur.hover);
      hot(); placeCallout();
      // the step's chart has drawn by the frame after this one: its callout's time starts then
      requestAnimationFrame(function () { requestAnimationFrame(function () { if (n === seq) armCallout(); }); });
      [].forEach.call(root.querySelectorAll(".sst-mark"), function (e) { e.classList.remove("sst-mark"); });
      if (marked === "factor") mark(n, 40);
      if (city) map.fitBounds(sfMap.CITY, { padding: 4, duration: ms, bearing: 0 });
      map.once("idle", function () { if (n === seq) post({ type: "sfworks:sm-idle", n: n, view: view() }); });
      map.triggerRepaint();
    });
  }
  // The full Street Safety map's address for the step on screen (its state as the map writes its own fragment, with the
  // camera the map has drawn), for the story's Open Interactive Map button (src/open-map-link.mjs)
  function view() {
    var map = ctl.map(), s = ctl.getState(), c = map.getCenter();
    s.camera = { center: [+c.lng.toFixed(5), +c.lat.toFixed(5)], zoom: +map.getZoom().toFixed(2), bearing: Math.round(map.getBearing()) };
    return SafetyMapState.toHash(s);
  }
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== window.parent || !m || m.type !== "sfworks:sm-state") return;
    if (ready) show(m); else queued = m;
  });
  window.__ctl = ctl;
  ctl.ready.then(function () {
    ready = true; window.__ready = 2;
    if (queued) show(queued);
    post({ type: "sfworks:sm-ready" });
  }, function () { window.__ready = 2; });
})();
</script>
</body>
</html>
`;
}

export function pages() {
  return [
    ...Object.keys(BLOCKS).flatMap((b) => {
      const html = embedPage(b);
      return ["street-safety", "bike"].map((dir) => ({ path: `/embed/${dir}/${b}`, file: `embed/${dir}/${b}/index.html`, html, sitemap: false }));
    }),
    { path: STORY_PATH.replace(/\/$/, ""), file: `${STORY_PATH.slice(1)}index.html`, html: storyFrame(), sitemap: false },
  ];
}
