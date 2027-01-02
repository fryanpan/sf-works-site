// Walking and Biking Comfort Map: every block coloured by the share of people comfortable riding it, every corner by
// its walking grade, A (calmest) to F, and every block on the walking map by its own, with context layers and a panel of every input and its source. The walking grade
// is a display layer only: the convenience map counts walking by time (Bryan, 2026-12-08).
//
// Bryan, 2026-12-03: "release ... both the comfort score map and also ... the safety and convenience map as drafts
// onto the public site? I think they're good enough to go out." The map and its data are written by
// tools/travel/comfort-map.py --site into site/data/comfort-map/; src/travel-maps.mjs turns its page.html into this
// page. A listed draft (src/directory.mjs): marked Draft on the page and "(Draft)" in its title, and listed like a
// published page (Bryan, 2026-12-03: "I meant to start publishing them as listed drafts. But mark them as draft in
// the title.").
//
// The map's method lives on its own page, /transportation/comfort-map/about (transportation-comfort-map-about.mjs),
// so the About dialog the generator writes is taken out here and its link goes to that page.

import { CALLOUTS } from "../comfort-map/callouts.mjs";
import { LABEL, LABEL_HALO } from "../map-callouts.mjs";
import { AREA_FILTER_JS } from "../area-select.mjs";
import { mapPage, dataFiles, readJSON, dropDialog } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";
import { EARLY_PREVIEW, licenseLine } from "../layout.mjs";
import { SEQ_KEY_HEAD } from "../seq-key.mjs";
import { INJURY_LAYER_JS } from "../map-layers/index.mjs";
import { CDN } from "../maplibre.mjs";
import { storyPicture } from "../story-picture.mjs";
import { PLAN_PLACES_CSS, PLAN_PLACES_JS, PLAN_PLACES_LOOK } from "../plan-places.mjs";

export const path = "/transportation/comfort-map";
export const file = "transportation/comfort-map/index.html";
export const listing = { draft: true, listed: true, title: "Walking and Biking Comfort Map", line: "How comfortable each block is to ride and each corner is to cross on foot, and why.", parent: "section", order: 5, crumb: "Comfort Map" };

const META = readJSON("comfort-map", "meta.json");
// The date the lists show beside this page, the one its "Data updated" line gives: the newest of the comfort inputs'
// read dates and the Telraam counts' last day (comfort-map.py meta.data_updated).
export const dataUpdated = META.data_updated;

// The map's data starts loading as the page's head is read, beside MapLibre rather than after it, and in a story the
// context layers and the districts its first step waits on too, all at once rather than one after another. get() takes
// each from window.sfEarly once. Bryan, 2026-12-14, on the comfort story's map: "Loading time was really slow on the
// map? It was blank for a while". tests/story-first-paint-test.mjs
export const EARLY_DATA = ["blocks.json", "corners.json", "strings.json", "meta.json"], EARLY_STORY = ["context.json", "districts.json"],
  EARLY_FULL = ["sidewalks.json", "block-grades.json"];   // the walking map's blocks, which a story doesn't draw
const EARLY = `<script>window.sfEarly = {};
${JSON.stringify(EARLY_DATA)}.concat(new URLSearchParams(location.search).has("story") ? ${JSON.stringify(EARLY_STORY)} : ${JSON.stringify(EARLY_FULL)}).forEach(function (u) {
  sfEarly[u] = fetch(u).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
  sfEarly[u].catch(function () {});
});</script>
`;

export function render() {
  return dropDialog("comfort-map", mapPage("comfort-map", {
    // the comfort scale is the site's sequential key with its slider (src/seq-key.mjs)
    fill: { __SEQ_KEY__: SEQ_KEY_HEAD, __INJURY_LAYER__: INJURY_LAYER_JS, __AREA_FILTER__: `<script>${AREA_FILTER_JS}</script>` },
    edits: [
      [`<script src="${CDN}/maplibre-gl.js"`, `${EARLY}<script src="${CDN}/maplibre-gl.js"`],
      ["function get(u) { return fetch(u)", "function get(u) { var e = window.sfEarly && sfEarly[u]; if (e) { delete sfEarly[u]; return e; } return fetch(u)"],
      // ?bounds=w,s,e,n: a view framed by its bounds, as a story step frames one, so a story's Open Interactive Map
      // button (src/open-map-link.mjs, src/comfort-map/story.mjs comfortHref) opens the view on screen. Once the map
      // has fitted them, its own z/lat/lng take their place in the address.
      ['zoom: +q.get("z") };\n', `zoom: +q.get("z") };
    else { var bb = (q.get("bounds") || "").split(",").map(Number); if (bb.length === 4 && bb.every(isFinite)) st.camera = { bounds: [[bb[0], bb[1]], [bb[2], bb[3]]] }; }\n`],
      ['"z", "lat", "lng"], urlT = null;', '"z", "lat", "lng", "bounds"], urlT = null;'],
      // ?plan=: a street plan's corners and blocks outlined (src/plan-places.js), framed when the link also gives bounds=.
      ["</head>", `${PLAN_PLACES_CSS}\n<script>${PLAN_PLACES_JS}</script>\n</head>`],
      ["    restored = true; fullLink();\n", `    restored = true; fullLink();
    if (q.get("plan") && !STORY && PlanPlaces.places(q.get("plan")) !== q.get("plan")) {   // an old link's name, or a bad value, leaves the address
      var pu = new URL(location.href), pp = PlanPlaces.places(q.get("plan")); if (pp) pu.searchParams.set("plan", pp); else pu.searchParams.delete("plan");
      history.replaceState(history.state, "", pu.pathname + pu.search.replace(/%2C/g, ",") + pu.hash);
    }
    if (q.get("plan") && !STORY) PlanPlaces.attach(map, { basemap: sfMap, url: "../street-safety/data/plan-places.json", color: "${PLAN_PLACES_LOOK.color}", halo: "${PLAN_PLACES_LOOK.halo}",
      avoid: function () { return document.querySelectorAll(OVER); },
      onClear: function () {
        var u = new URL(location.href); u.searchParams.delete("plan");
        history.replaceState(history.state, "", u.pathname + u.search.replace(/%2C/g, ",") + u.hash); fullLink();
      } }).set(q.get("plan"), { fit: !!q.get("bounds") && !q.get("z") });
`],
      // A story whose panels scroll (src/safety-map/flow-story.mjs, ?story&flow) has its Exit button at the top right: the
      // key and a corner's details leave it room.
      ["</head>", `<style>
html.story.flow .skey { top: 66px; }
html.story.flow.spanel .skey { top: 12px; }
/* A corner's details in a flow story: its score, why it was rated that way, and the street picture, nothing more. */
html.story.flow.spanel .panel { height: auto !important; bottom: auto; padding: 14px 92px 14px 16px; overflow: hidden; border-bottom: 1px solid var(--rule); -webkit-mask-image: none; mask-image: none; }
html.story.flow.spanel .panel .dv-head { display: block; padding: 0 54px 0 0; }   /* the name wraps short of Skip to End, about 126 px wide */
html.story.flow.spanel .panel .dv-head > :not(h3):not(.big), html.story.flow.spanel .panel .dv-rows > h2, html.story.flow.spanel .panel details.xing:not([open]), html.story.flow.spanel .panel details.xing dl,
html.story.flow.spanel .panel .dv-rows p.meta, html.story.flow.spanel .panel .dv-img > h2, html.story.flow.spanel .panel .dv-img .mly-bs, html.story.flow.spanel .panel .dv-img > .meta { display: none; }
html.story.flow.spanel .panel .big { margin: 4px 0 8px; }
html.story.flow.spanel .panel .dv-rows { padding: 0; margin-right: -76px; }
html.story.flow.spanel .panel .dv-img { padding: 0; border: 0; margin: 10px -76px 0 0; }
html.story.flow.spanel .panel .dv-img .mly-f { margin: 0; aspect-ratio: 4 / 3; height: auto; }
html.story.flow.spanel .panel details.xing { border: 0; }
html.story.flow.spanel .panel details.xing > summary { padding: 4px 0; }
html.story.flow.spanel .panel details.xing > summary::before { display: none; }
html.story.flow.spanel .panel .pts { margin: 0; }
/* A factor's row, its label in clear room and a line between them, the label fading in with its words. */
.pts .fx { color: ${LABEL.ink} !important; font-weight: 700; }
@keyframes fx-in { from { opacity: 0; } to { opacity: 1; } }
.fx-card { position: fixed; z-index: 6; box-sizing: border-box; max-width: 240px; padding: 5px 10px; border-radius: 6px; background: ${LABEL.ink}; color: ${LABEL.on}; border: 1px solid ${LABEL.halo}; box-shadow: 0 1px 8px rgba(10,15,20,.28); font: 700 14px/1.3 "Public Sans", system-ui, sans-serif; animation: fx-in .5s; }
.fx-lines { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 6; pointer-events: none; fill: none; stroke: ${LABEL.ink}; stroke-width: 2; filter: ${LABEL_HALO}; animation: fx-in .5s; }
@media (prefers-reduced-motion: reduce) { .fx-card, .fx-lines { animation: none; } }
.callout { position: relative; width: 0; height: 0; pointer-events: none; }
.callout-photo { display: block; height: 108px; margin: -1px -5px 6px; border-radius: 5px; background: #d5dae0; }
.callout svg { position: absolute; left: 0; top: 0; overflow: visible; filter: ${LABEL_HALO}; }
.callout svg line, .callout svg circle { stroke: ${LABEL.ink}; }   /* the shared story label colour (src/map-callouts.mjs LABEL) */
.callout span { position: absolute; left: 0; top: 0; padding: 5px 9px; border-radius: 8px; background: ${LABEL.ink}; color: ${LABEL.on}; border: 1px solid ${LABEL.halo}; box-shadow: 0 2px 10px rgba(10,15,20,.3); font: 600 14px/1.25 "Public Sans", system-ui, sans-serif; width: 200px; box-sizing: border-box; text-align: center; transform: translate(-50%, -50%); }
@media (max-width: 760px) {
  html.story.flow .skey { top: 60px; right: 12px; }
  /* Across the top third: the name and grade on a row, then the picture beside the reasons. */
  html.story.flow.spanel .panel { padding: 8px 12px 10px; }
  html.story.flow.spanel .panel .dv { display: grid; grid-template-columns: 112px minmax(0, 1fr); column-gap: 10px; }
  html.story.flow.spanel .panel .dv-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; padding-right: 82px; min-height: 44px; margin: 0 0 4px; }
  /* the grade and name start right of the story's Open Interactive Map button, an icon on a corner step (src/open-map-link.mjs) */
  html.story.flow.spanel .panel .dv-head { padding-left: 50px; }
  html.story.flow.spanel .panel .big { margin: 0; order: -1; }
  html.story.flow.spanel .panel .big div { display: flex; align-items: center; border-top: 0; border-left: 4px solid; padding: 0 0 0 6px; }
  html.story.flow.spanel .panel .big span { display: none; }
  html.story.flow.spanel .panel .dv-img { margin: 0; order: 2; }
  html.story.flow.spanel .panel .dv-img .mly-f { height: 100%; min-height: 120px; aspect-ratio: auto; }
  html.story.flow.spanel .panel .mly-f iframe { position: absolute; width: 250%; height: 250%; transform: scale(.4); transform-origin: 0 0; }
  html.story.flow.spanel .panel .mly-d { left: 3px; bottom: 3px; padding: 1px 4px; font-size: 10px; }
  html.story.flow.spanel .panel .dv-rows { margin: 0; order: 3; }
  html.story.flow.spanel .panel details.xing > summary { padding: 0 0 2px; font-size: 13px; }
  html.story.flow.spanel .panel .pts { line-height: 1.3; row-gap: 0; }
  .callout span { font-size: 13px; padding: 4px 8px; width: 160px; }
  .callout-photo { height: 80px; }
  html.story.flow.spanel .panel .pts .tot { white-space: nowrap; font-size: 11.5px; }
}
</style><script>if (/[?&]flow/.test(location.search)) document.documentElement.classList.add("flow");</script>
${storyPicture([".maplibregl-canvas"])}
</head>`],
      ["if (d0) d0.open = true;", `if (d0) d0.open = true;
          // in a flow story a reason is its first phrase: what follows a ";" is the full map's detail
          if (FLOW) document.querySelectorAll("#panel .pts .pv").forEach(function (v) { v.textContent = v.textContent.split(";")[0].replace(/^Grade /, ""); });`],
      // A flow story's phone sheet is as tall as its content, about the top third, whatever room the step's words take.
      ["    var spanel = STORY && !!st.panel", `    if (FLOW && phone) sheet = Math.max(220, Math.round(window.innerHeight / 3));
    var spanel = STORY && !!st.panel`],
      ['  var STORY = new URLSearchParams(location.search).has("story")', '  var FLOW = /[?&]flow/.test(location.search), STORY = new URLSearchParams(location.search).has("story")'],
      // A step's callouts (src/comfort-map/callouts.mjs): the named streets' blocks outlined, and a card for each. One a
      // step shares with the step before it stays as it is.
      ["  // A step is a view state, set as the full map sets any view,", `  var storyKeyWas = null, storyWas = null;
  // A corner's stress factors, pointed out in its panel: a label in clear room beside the panel with a line to the
  // factor's row, no numbers and nothing else on the label (Bryan, 2026-12-12: "Stop using callouts using numbers. Lay
  // out a label somewhere on the page that doesn't cover important content, near the thing you're labeling and draw a
  // line to it", "Don't use redundant visual symbology and keep it minimal but clear"). want is [[row, label], ...], the
  // panel's row names and the words for each, or n, the n rows that add the most, named by their rows. A label that
  // stays from one step to the next stays put; a new one fades in with its words.
  var fxOn = {};
  function factors(want) {
    var cells = [].slice.call(document.querySelectorAll("#panel details.xing[open] .pts > span")), rows = [];
    for (var i = 0; i + 2 < cells.length; i += 3) {
      var name = cells[i].textContent, pts = parseFloat(cells[i + 2].textContent);
      if (!cells[i].classList.contains("tot") && name !== "Base") rows.push({ cells: cells.slice(i, i + 3), name: name, val: cells[i + 1].textContent, pts: pts });
    }
    var pick = [];
    if (Array.isArray(want)) want.forEach(function (w) { var r = rows.filter(function (x) { return x.name === w[0]; })[0]; if (r) pick.push({ row: r, label: w[1] }); });
    else if (want) rows.filter(function (r) { return r.pts > 0; }).sort(function (a, b) { return b.pts - a.pts; }).slice(0, want).forEach(function (r) {
      pick.push({ row: r, label: r.name === "Lanes" ? r.val + " lanes to cross" : r.name === "Traffic" ? r.val.replace("/min, ", " cars a minute at ") : r.name + (r.val ? ": " + r.val : "") });
    });
    if (!document.documentElement.classList.contains("spanel")) pick = [];
    document.querySelectorAll("#panel .pts .fx").forEach(function (e) { e.classList.remove("fx"); });
    var keep = {};
    pick.forEach(function (p) { keep[p.label] = 1; });
    Object.keys(fxOn).forEach(function (k) { if (!keep[k]) { fxOn[k].card.remove(); fxOn[k].line.remove(); delete fxOn[k]; } });
    if (!pick.length) return;
    pick.forEach(function (p) {
      p.row.cells.forEach(function (c) { c.classList.add("fx"); });
      if (fxOn[p.label]) return;
      var el = document.createElement("div"), ln = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      el.className = "fx-card"; el.textContent = p.label;
      ln.setAttribute("class", "fx-lines"); ln.innerHTML = "<polyline/>";
      document.body.appendChild(ln); document.body.appendChild(el);
      fxOn[p.label] = { card: el, line: ln };
    });
    var panel = document.getElementById("panel").getBoundingClientRect(), phone = window.innerWidth <= 760, under = 0;
    var byRow = pick.slice().sort(function (a, b) { return a.row.cells[0].getBoundingClientRect().top - b.row.cells[0].getBoundingClientRect().top; });
    var rowsLeft = Math.min.apply(null, byRow.map(function (p) { return p.row.cells[0].getBoundingClientRect().left; }));
    byRow.forEach(function (p, k) {
      var o = fxOn[p.label], el = o.card, box = p.row.cells[0].getBoundingClientRect(), y = box.top + box.height / 2, pts;
      if (phone) {
        // under the panel, the lowest row's label first, each line up the gap left of the rows and into its row, the
        // lines nested so none crosses another
        var x = rowsLeft - 3 - 3 * (byRow.length - 1 - k);
        el.style.left = rowsLeft + 6 + "px"; el.style.maxWidth = window.innerWidth - rowsLeft - 18 + "px";
        p.y = y; p.x = x; return;
      }
      var t = Math.max(y - el.offsetHeight / 2, 96, under);
      under = t + el.offsetHeight + 10;
      el.style.top = t + "px";
      el.style.left = panel.left - 44 - el.offsetWidth + "px";
      pts = [panel.left - 44, t + el.offsetHeight / 2, box.left - 4, y];
      o.line.querySelector("polyline").setAttribute("points", pts.join(" "));
    });
    if (phone) {
      var at = panel.bottom + 10;
      byRow.slice().reverse().forEach(function (p) {
        var o = fxOn[p.label], el = o.card, mid = at + el.offsetHeight / 2;
        el.style.top = at + "px";
        o.line.querySelector("polyline").setAttribute("points", [rowsLeft - 1, p.y, p.x, p.y, p.x, mid, rowsLeft + 6, mid].join(" "));
        at += el.offsetHeight + 8;
      });
    }
  }
  var CALLOUTS = ${JSON.stringify(CALLOUTS)};
  var calloutMarks = {}, calloutN = 0;
  // Every photo a step may show, to the story's page as it starts, which loads them out of sight ahead of their steps.
  if (window.parent !== window) window.parent.postMessage({ type: "sfworks:story-preload", photos: Object.keys(CALLOUTS).filter(function (k) { return CALLOUTS[k].photo; }).map(function (k) { return Object.assign({ label: k }, CALLOUTS[k].photo); }) }, "*");
  // { at, text, lines }: the middle of the street's blocks of its lane type, its card's words, and those blocks
  function calloutOf(label, c) {
    if (c.corner) return { at: c.corner, text: label, lines: [] };
    var b = D.b, ty = b.types.indexOf(c.lane), w = 0, t = 0, pts = [], lines = [];
    b.bike.forEach(function (parts, i) {
      if (!parts || b.names[b.nm[i]] !== c.street) return;
      var run = D.runs[i], len = 0, bw = 0, bt = 0;
      if (c.west && run[0][0] < c.west) return;
      if (c.north && run[0][1] > c.north) return;
      for (var k = 1; k < run.length; k++) len += Math.hypot((run[k][0] - run[k - 1][0]) * 0.79, run[k][1] - run[k - 1][1]);
      parts.forEach(function (p) { if (p[1] === ty) { bw += p[0]; bt += p[0] * p[2]; } });
      if (!bw) return;
      w += len * bw; t += len * bt; pts = pts.concat(run);
      lines.push({ type: "Feature", properties: { color: shareColor(bt / bw, "bike") }, geometry: { type: "LineString", coordinates: run } });
    });
    if (!w) return null;
    var mx = pts.reduce(function (a, p) { return a + p[0]; }, 0) / pts.length, my = pts.reduce(function (a, p) { return a + p[1]; }, 0) / pts.length;
    pts.sort(function (p, q) { return Math.hypot((p[0] - mx) * 0.79, p[1] - my) - Math.hypot((q[0] - mx) * 0.79, q[1] - my); });
    return { at: pts[0], text: label + " (" + Math.round(t / w / 10) + "% comfortable)", lines: lines };
  }
  function callouts(list, keep) {
    var want = (list || []).map(function (c) { return c.label || c; });
    Object.keys(calloutMarks).forEach(function (k) { if (want.indexOf(k) < 0) { calloutMarks[k].mark.remove(); delete calloutMarks[k]; } });
    if (!keep) want.forEach(function (k) {
      var c = CALLOUTS[k], o = c && !calloutMarks[k] && calloutOf(k, c);
      if (!o) return;
      var el = document.createElement("div");
      el.className = "callout";
      el.innerHTML = '<svg width="1" height="1"><line x1="0" y1="0" stroke="#22262c" stroke-width="2"/>' + (c.corner ? '<circle r="11" fill="none" stroke="#22262c" stroke-width="3"/>' : '<circle r="5" fill="#fff" stroke="#22262c" stroke-width="2.5"/>') + '</svg><span>' + (c.photo ? '<i class="callout-photo"></i>' : "") + esc(o.text) + "</span>";
      calloutMarks[k] = { mark: new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(o.at).addTo(map), el: el, at: o.at, c: c, lines: o.lines };
    });
    if (!map.getSource("callouts")) {
      ["movestart", "moveend"].forEach(function (k) { map.on(k, calloutPlace); });
      map.addSource("callouts", { type: "geojson", data: sfMap.collection([]) });
      map.addLayer({ id: "callouts-edge", type: "line", source: "callouts", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#16191d", "line-width": 9 } });
      map.addLayer({ id: "callouts-line", type: "line", source: "callouts", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": 5 } });
    }
    var lines = [];
    Object.keys(calloutMarks).forEach(function (k) { lines = lines.concat(calloutMarks[k].lines); });
    map.getSource("callouts").setData(sfMap.collection(lines));
    calloutPlace();
  }
  // Each card's middle goes its own way from its street, held inside the room the story leaves, and the story is told
  // where each photo goes: it draws them, since a photo's own page won't run in the board's sandboxed frame.
  function calloutPlace() {
    var W = map.getCanvas().clientWidth, H = map.getCanvas().clientHeight, phone = W <= 760, p = storyPad || {}, photos = [];
    var edge = { left: phone ? 6 : p.left || 6, right: phone ? 6 : 20, top: phone ? 66 : 12, bottom: phone ? (p.bottom || 26) : 30 };
    var sk = document.getElementById ? document.getElementById("skey") : null;   // under the key on a phone, where it sits below Exit
    if (phone && sk && getComputedStyle(sk).display !== "none") edge.top = Math.max(edge.top, sk.getBoundingClientRect().bottom + 8);
    if (window.origin === "null") edge.bottom = 110;   // in the board's frame, whose own buttons sit at the foot
    // A card is placed for where the map stands, so it waits out a move: mid-flight its line points at nothing.
    var moving = map.isMoving();
    Object.keys(calloutMarks).forEach(function (k) {
      var m = calloutMarks[k];
      m.el.style.visibility = moving ? "hidden" : "";
      var to = phone ? m.c.phone : m.c.to, q = map.project(m.at), card = m.el.querySelector("span"), hw = card.offsetWidth / 2, hh = card.offsetHeight / 2;
      var x = Math.max(edge.left + hw, Math.min(W - edge.right - hw, q.x + to[0])) - q.x, y = Math.max(edge.top + hh, Math.min(H - edge.bottom - hh, q.y + to[1])) - q.y;
      card.style.left = x + "px"; card.style.top = y + "px";
      var ln = m.el.querySelector("line"); ln.setAttribute("x2", x); ln.setAttribute("y2", y);
      var slot = m.el.querySelector(".callout-photo");
      if (slot) photos.push(storyPhoto(k, m.c.photo, slot));
    });
    var pic = document.documentElement.classList.contains("spanel") && window.origin === "null" && curIms && curIms.length && document.querySelector("#panel .mly-f");
    if (pic) photos.push(storyPhoto("This corner", { mapillary: curIms[0][0], by: "", license: "CC BY-SA 4.0", href: "https://www.mapillary.com/app/?pKey=" + curIms[0][0] + "&focus=photo" }, pic));
    if (window.parent !== window) window.parent.postMessage({ type: "sfworks:story-photos", photos: map.isMoving() ? [] : photos }, "*");
  }
  function storyPhoto(label, photo, el) { var r = el.getBoundingClientRect(); return Object.assign({ label: label, box: [r.left, r.top, r.width, r.height] }, photo); }
  // A step is a view state, set as the full map sets any view,`],
      // A step that changes only its callouts or factors leaves the rest as it stands.
      ["    var set = setViewState(st || {}, {", `    var rest = Object.assign({}, st || {});
    delete rest.callouts; delete rest.factors;
    var key = JSON.stringify([rest, storyPad, window.innerWidth, window.innerHeight]), same = key === storyKeyWas && storyWas;
    storyKeyWas = key;
    if (!same) factors(0);
    var set = storyWas = same || setViewState(rest, {`],
      ["    cityPaint();\n    return set.then(storyIdle);", `    if (!same) cityPaint();
    var cn = ++calloutN;
    callouts((st || {}).callouts, true);
    return set.then(function () { if (cn === calloutN) { callouts((st || {}).callouts); factors((st || {}).factors); } return storyIdle(); }).then(function () { if (cn === calloutN) calloutPlace(); });`],
      ["<title>Walking and Biking Comfort Review Map</title>", `<title>${draftTitle("Walking and Biking Comfort Map")} — SF Works</title>`],
      // the map names the mode it shows (keys() sets mt-mode); it opens on biking
      ["<h1>Walking and Biking Comfort Review Map</h1>", `<h1>Estimated <span id="mt-mode">Biking</span> Comfort Map ${EARLY_PREVIEW}</h1>`],
      ['". Private review page."', '"."'],
      // The About dialog's link goes to the About page instead, in a new tab when the map is framed in another page.
      ['<a href="#about" id="about-open">About this data</a>', '<a href="about/" id="about-open">About the data</a>'],
      ['id="about-open">About the data</a></p>', `id="about-open">About the data</a></p>\n      ${licenseLine()}`],
      ['    document.getElementById("full-p").hidden = false;\n', '    document.getElementById("full-p").hidden = false;\n    document.getElementById("about-open").target = "_blank";\n'],
      // The script that filled and opened the dialog; the About page prints these figures at build time.
      ['    if (T.counters_used) document.getElementById("ab-tel").textContent = T.counters_used.length + " Telraam";\n', ""],
      ['    if (cov.counted) document.getElementById("ab-shaped").textContent = fmt(cov.counted_shaped) + " of the " + fmt(cov.counted) + " counted blocks found one.";\n', ""],
      [`  document.getElementById("about-open").addEventListener("click", function (e) {
    e.preventDefault();
    document.getElementById("about-commit").textContent = "Scores from lib/comfort.py, " + ((D.meta || {}).commit || "") + ". Bike Comfort Index read " + ((D.meta || {}).bci_read || "") + ".";
    document.getElementById("about").showModal();
  });
  document.getElementById("about-close").addEventListener("click", function () { document.getElementById("about").close(); });
`, ""],
    ],
  }));
}

/** The map's data files, published beside the page, which fetches them by relative path. */
export function pages() {
  return dataFiles("comfort-map", path);
}
