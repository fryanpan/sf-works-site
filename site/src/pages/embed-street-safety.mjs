// The Street Safety map as standalone figures for a board doc, one per named state: /embed/street-safety/<block>/,
// also at /embed/bike/<block>/ because the board maps its one `sfworks` directive to /embed/bike/{block}/ (see
// src/pages/embed-injuries.mjs). Each is the map with its key and corner chart and no filter panel, so it reads with
// no control touched; a reader can still click the chart's bars, and a link opens the full map in the same state.
//
// Bryan, 2026-11-19, on Part 1.2: the HIN in 10-mile groups worst
// to best, stepping through the worst four groups of 2022 to 2024 with the group chart, and each year's worst 10 miles
// from 2020 to 2025. Kept out of the sitemap and marked noindex.

import { codeLink } from "../tool-code.mjs";
import { FONTS, CSS } from "../layout.mjs";
import { MAP_HEAD } from "../maplibre.mjs";
import { SCRIPT, CSS as MAP_CSS, KIT_HEAD, DATA_URL, CRASHES_URL, CHART_SCRIPT, inlineData, STATE } from "../safety-map/index.mjs";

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
.es .sm-legend .es-open, .es .sm-legend .code-link { display: inline-block; margin: 4px 10px 0 0; font-size: 0.75rem; }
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
  <div class="sm-ov sm-legend"><p class="sm-head" data-headline aria-live="polite"></p><div class="sm-key" data-key></div><a class="es-open" target="_blank" rel="noopener" data-open href="${DASHBOARD}">Open the full map</a>${codeLink(DASHBOARD, { newTab: true })}</div>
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
export const STORY_PATH = "/embed/street-safety/story/";
const STORY_CSS = `<style>
html, body { margin: 0; height: 100%; overflow: hidden; background: #eef1f4; }
.sst { position: absolute; inset: 0; }
.sst .sst-map { position: absolute; inset: 0; }
.sst .sst-map .sm-canvas { height: 100%; border-radius: 0; }
.sst .sm-legend { left: auto; right: 10px; top: 10px; bottom: auto; width: 300px; max-width: 300px; }
.sst .sm-chart { right: 10px; top: auto; bottom: 26px; width: 300px; max-height: calc(100% - 190px); }
.sst .maplibregl-ctrl-top-right { display: none; }
/* Narrow: the words box is at the foot, so the key and the chart share the top. */
html.sst-narrow .sst .sm-legend { left: 6px; right: auto; top: 6px; width: auto; max-width: calc(56% - 8px); padding: 4px 6px; }
html.sst-narrow .sst .sm-legend .sm-key { font-size: 0.7rem; gap: 0 8px; }
html.sst-narrow .sst .sm-legend .sm-key img { width: 14px; height: 14px; }
html.sst-narrow .sst .sm-head { font-size: 0.74rem; }
html.sst-narrow .sst .sm-chart { left: auto; right: 6px; top: 6px; bottom: auto; width: calc(44% - 4px); max-height: 38%; padding: 4px 6px 2px; }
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
${STORY_CSS}
</head>
<body>
<div class="sst sm-stage" data-sst>
  <div class="sst-map"></div>
  <div class="sm-ov sm-legend"><p class="sm-head" data-headline aria-live="polite"></p><div class="sm-key" data-key></div></div>
  <div class="sm-ov sm-chart" data-chart hidden><div class="sm-chart-slot"></div></div>
</div>
${MAP_HEAD}
${inlineData()}
${SCRIPT}
${CHART_SCRIPT}
<script>
(function () {
  var root = document.querySelector("[data-sst]"), html = document.documentElement;
  var pad = { top: 12, right: 12, bottom: 12, left: 12 }, seq = 0, ready = false, queued = null;
  var narrow = function () { return html.classList.contains("sst-narrow"); };
  // The room the key and the chart take, added to the words box's: the right side of a wide frame, the top of a narrow one.
  function room() {
    var p = Object.assign({}, pad), W = root.clientWidth;
    var lg = root.querySelector(".sm-legend").getBoundingClientRect(), ch = root.querySelector("[data-chart]");
    var chartOn = !ch.hidden && ch.getBoundingClientRect().height > 0, cr = ch.getBoundingClientRect();
    if (narrow()) p.top = Math.max(p.top, Math.round(Math.max(lg.bottom, chartOn ? cr.bottom : 0)) + 8);
    else p.right = Math.max(p.right, Math.round(W - Math.min(lg.left, chartOn ? cr.left : W)) + 12);
    return p;
  }
  var ctl = SafetyMap.create(root.querySelector(".sst-map"), { lib: maplibregl, basemap: sfMap, cards: CrashCards, state: SafetyMapState, routes: window.muniRoutes,
    dataUrl: ${JSON.stringify(DATA_URL)}, crashesUrl: ${JSON.stringify(CRASHES_URL)}, story: true, interactive: false,
    fitPadding: function () { return 8; } });
  SafetyOverlay.attach(ctl, { key: root.querySelector("[data-key]"), headline: root.querySelector("[data-headline]"), chart: root.querySelector("[data-chart]") });
  var post = function (m) { if (window.parent !== window) window.parent.postMessage(m, "*"); };
  function show(m) {
    var n = ++seq, map = ctl.map();
    // A parent that sends the box's place (m.cover) has laid its story out wide, whatever this frame's own width.
    html.classList.toggle("sst-narrow", !m.cover);
    pad = m.pad || pad;
    var st = Object.assign({}, m.state || {});
    delete st.box;
    delete st.crash;   // a crash card would open over the words
    var ms = m.duration == null ? 1400 : m.duration;
    // The layers and the chart first, at the camera already showing and with no area, so the key and the chart take
    // their size; then the camera, clear of them and of the words.
    var was = ctl.getState(), keep = Object.assign({}, st, { camera: was.camera });
    if (st.filter && st.filter.area) keep.filter = Object.assign({}, st.filter, { area: was.filter.area });
    ctl.setState(keep, { duration: 0, replace: true, fit: false });
    requestAnimationFrame(function () {
      if (n !== seq) return;
      map.setPadding(room());
      ctl.setState(st, { duration: ms, replace: true });
      // A step with no camera and no area shows the whole city, framed again for this step's padding.
      if (!st.camera && !(st.filter && st.filter.area)) map.fitBounds(ctl.data().bounds, { padding: 4, duration: ms, bearing: 0 });
      map.once("idle", function () { if (n === seq) post({ type: "sfworks:sm-idle", n: n }); });
      map.triggerRepaint();
    });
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
