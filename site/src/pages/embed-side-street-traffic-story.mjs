// The story frame for Rush-Hour Traffic on San Francisco Streets: /embed/side-street-traffic/story/?story=1&flow
//
// The map Part 1.7's <MapStory map="traffic"> frames, on the site (src/traffic-map/story.mjs MAP) and in the board doc
// (content/transportation/safer-streets-whitepaper/components/map-story.mjs). Bryan, 2026-12-13: "This was meant to be
// integrated into this article like all other sections" and "The traffic map is meant to be a standalone flexible tool
// for exploration -- please make sure it remains that way. And this article has the story." So the full map at
// /transportation/side-street-traffic/ keeps its controls and opening view, and the story runs here: the map
// (src/traffic-map/map.js) and its key filling the frame, no panel and no buttons.
//
// It takes each step's state by postMessage ("sfworks:tm-state", with the room the story's words take as `pad` and the
// step's `duration`), laid over the map's defaults, and answers "sfworks:tm-ready" once its data is in and
// "sfworks:tm-idle" once a step's view has drawn. A step's clicks (map.js "clicks") play with a pointer in the key; a
// step sent with duration 0 (reduced motion, a jump) lands on its end state at once. The key sits at the top right of a
// wide frame, below the flow story's Skip to End button, and across the top of a narrow one; the camera keeps clear
// of the key and of the words.

import { FONTS, CSS } from "../layout.mjs";
import { MAP_HEAD } from "../maplibre.mjs";
import { storyPicture } from "../story-picture.mjs";
import { HEAD, frameScripts, DATA_URL, FRAME_PATH, MESSAGES, trafficQuery } from "../traffic-map/story.mjs";

export const path = FRAME_PATH.replace(/\/$/, "");
export const file = `${FRAME_PATH.slice(1)}index.html`;
export const asset = true;
export const sitemap = false;

const FRAME_CSS = `<style>
html, body { margin: 0; height: 100%; overflow: hidden; background: #eef1f4; }
.tmf { position: absolute; inset: 0; }
.tmf .tm-map { position: absolute; inset: 0; height: auto; }
/* the map shows from the first step's camera on: before it, it was framed for the whole frame, and then shrank to the
   room the words leave (Bryan, 2026-12-14: "Why does the map initially flash at the right size, but then resize and get
   really small?") */
.tmf:not(.tm-on) .tm-map { visibility: hidden; }
.tmf .maplibregl-ctrl-top-right { display: none; }
/* The flow story's Skip to End button sits at the frame's top right (44px tall, 12px down on a wide screen, 8px on a
   phone), so the key starts below it. */
.tmf .tm-key { top: 66px; right: 12px; }
@media (max-width: 760px) {
  .tmf .tm-key { top: 58px; left: 6px; right: 6px; max-width: none; padding: 6px 8px; font-size: 11.5px; }
  .tmf .tm-key .tm-seq { min-width: 0; }
  .tmf .tm-key ul.tm-types { display: flex; flex-wrap: wrap; gap: 0 10px; }
}
</style>`;

export function render() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Rush-Hour Traffic, story frame — SF Works</title>
<link rel="stylesheet" href="${FONTS}">
<style>${CSS}</style>
${HEAD}
${FRAME_CSS}
${storyPicture([".maplibregl-canvas"])}
</head>
<body>
<div class="tmf" data-tmf><div class="tm-map"></div><div class="tm-key" aria-hidden="true"></div></div>
${MAP_HEAD}
${frameScripts()}
<script>
(function () {
  var root = document.querySelector("[data-tmf]"), keyEl = root.querySelector(".tm-key");
  var words = { top: 12, right: 12, bottom: 12, left: 12 }, seq = 0, ready = false, queued = null;
  var narrow = function () { return window.matchMedia("(max-width: 760px)").matches; };
  // The words' room, and the key's: the right side of a wide frame, the top of a narrow one. Some map always shows,
  // or the camera has nowhere to frame the city.
  function pad() {
    var p = Object.assign({}, words), W = root.clientWidth, H = root.clientHeight, k = keyEl.getBoundingClientRect(), b = root.getBoundingClientRect();
    if (k.height) {
      if (narrow()) p.top = Math.max(p.top, Math.round(k.bottom - b.top) + 8);
      else p.right = Math.max(p.right, Math.round(b.right - k.left) + 12);
    }
    p.top = Math.max(0, Math.min(p.top, H - p.bottom - 140));
    p.right = Math.max(0, Math.min(p.right, W - p.left - 140));
    return p;
  }
  var ctl = TrafficMap.create(root.querySelector(".tm-map"), { dataUrl: ${JSON.stringify(DATA_URL)}, initial: {}, key: keyEl, pad: pad, words: function () { return words; } });
  var post = function (m) { if (window.parent !== window) window.parent.postMessage(m, "*"); };
  // The full map's address for the step on screen, with the camera the map has drawn, for the story's Open Interactive
  // Map button (src/open-map-link.mjs, trafficQuery in src/traffic-map/story.mjs)
  ${trafficQuery}
  function view(st, map) { var c = map.getCenter(); return trafficQuery(st, { center: [c.lng, c.lat], zoom: map.getZoom() }); }
  function show(m) {
    var n = ++seq;
    words = m.pad || words;
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    var ms = reduce ? 0 : m.duration == null ? 1400 : m.duration;
    // the first step lands at once, where the words leave room, and only then does the map show
    var first = !root.classList.contains("tm-on");
    ctl.show(m.state || {}, { duration: first ? 0 : ms });
    var map = ctl.map();
    if (!map) return;
    requestAnimationFrame(function () {
      root.classList.add("tm-on");
      map.once("idle", function () { if (n === seq) post({ type: ${JSON.stringify(MESSAGES.idle)}, n: n, view: view(m.state || {}, map) }); });
      map.triggerRepaint();
    });
  }
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== window.parent || !m || m.type !== ${JSON.stringify(MESSAGES.state)}) return;
    if (ready) show(m); else queued = m;
  });
  window.__ctl = ctl;
  setTimeout(function () { root.classList.add("tm-on"); }, 8000);   // a frame no story drives still shows its map
  ctl.ready.then(function () {
    ready = true; window.__ready = 2;
    if (queued) show(queued);
    post({ type: ${JSON.stringify(MESSAGES.ready)} });
  }, function () { window.__ready = 2; });
})();
</script>
</body>
</html>
`;
}
