// The Safe and Convenient Trips map ("Who's Free to Choose") as a map story block, for src/safety-map/story.mjs's
// <MapStory map="convenience">. Bryan, 2026-12-06, on the Front Page: "make all of these tools ready to use in
// scrolling articles like where people get hurt? ... Most people are here as viewers. And I want to give power users
// the full power of the tool."
//
//   <MapStory map="convenience">
//   <MapStep state={{"kind": "work", "modes": "muni"}}>
//
//   One or two sentences, with figures from the map's own data: {{ map.work_pc }}%.
//
//   </MapStep>
//   </MapStory>
//
// The stage frames the full map itself (/transportation/convenience-map/?story=1) rather than a second copy of its
// drawing code, so a story shows exactly what the tool shows. In story mode the map hides its controls, panel and
// buttons, lays its key over the map, and takes each step's state by postMessage, setting it through the map's own
// setViewState() (STORY_HOOK below, which pages/transportation-convenience-map.mjs puts into the page). The board
// frames the same page in Part 1's doc (content/transportation/safer-streets-whitepaper/components/map-story.mjs). The frame takes no pointer events, so the page
// scrolls over it and a viewer touches nothing; the last step links to the full map for anyone who wants the
// controls. The frame is made by script as the block nears the screen, so a reader without JavaScript reads every
// step over a plain grey stage and never loads the map's data.
//
// A step's state is the map's own view state (setViewState() in tools/travel/convenience-map.html: kind, overview,
// mode, modes, car, district, block, dest, route, time, camera), laid over the defaults, so scrolling back up lands on
// the same map. "overview": "multiples" with no kind is the grid of small maps, and a district frames every tile to
// it, zooming from the last frame. Two keys are the story's own: tour: true plays the clicks that open a block, and
// block: "auto" is the most populous block in the step's district (STORY_HOOK below).
//
// Figures: {{ map.<key> }} where the key is <trip type>[_<variant>]_<stat>. The stat is `n` (people free to not
// drive), `of` (the people counted) or `pc` (the share, a whole percent). The variant is `car` (the switch on), a mode
// set from muni, bike and walk joined in that order ("muni", "munibike"), or `d<district>`. Each is the figure the
// full map prints for that view (CMCore's figure()), computed here at build time by the map's own core over the data
// the page serves, so a refresh that moves the data moves the sentence with it.

import { frameStoryGlue, FRAME_STORY_CSS } from "../safety-map/frame-story.mjs";
import fs from "node:fs";
import nodePath from "node:path";
import vm from "node:vm";
import { liteData } from "../convenience-lite.mjs";

const DIR = nodePath.join(import.meta.dirname, "..", "..", "data", "convenience-map");
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
/** The full map's address: the frame's source and the story's last link. */
export const TOOL_PATH = "/transportation/convenience-map/";

let cache = null;
function load() {
  if (cache) return cache;
  const html = fs.readFileSync(nodePath.join(DIR, "page.html"), "utf8");
  const a = html.indexOf("window.CMCore = function");
  const start = html.lastIndexOf("<script>", a), end = html.indexOf("</script>", a);
  if (a < 0 || start < 0 || end < 0) throw new Error("convenience story: page.html has no CMCore script");
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start + "<script>".length, end), ctx);
  const D = liteData(JSON.parse(fs.readFileSync(nodePath.join(DIR, "data.json"), "utf8")), { chunked: false }).data;
  cache = { C: ctx.window.CMCore(D), D };
  return cache;
}

const MODE_BITS = [["muni", 1], ["bike", 2], ["walk", 4]];

/** Every figure a step may print, as {key: number}. */
let figCache = null;
export function figures() {
  if (figCache) return figCache;
  const { C } = load();
  const out = {};
  const take = (suffix) => {
    for (const k of C.ORDER) {
      const pk = k === "work" ? [C.WS * C.WC, C.WC] : C.perKind[k];
      out[`${k}${suffix}_n`] = Math.round(pk[0]);
      out[`${k}${suffix}_of`] = Math.round(pk[1]);
      out[`${k}${suffix}_pc`] = pk[1] ? Math.round((100 * pk[0]) / pk[1]) : 0;
    }
  };
  take("");
  C.setCar(true); take("_car"); C.setCar(false);
  for (let m = 1; m < 7; m++) {
    C.setModes(m);
    take("_" + MODE_BITS.filter(([, b]) => m & b).map(([n]) => n).join(""));
  }
  C.setModes(7);
  for (let d = 1; d <= 11; d++) { C.setDistrict(d); take(`_d${d}`); }
  C.setDistrict(0);
  return (figCache = out);
}

/**
 * Without a bike: for each trip type in `kinds`, the people with a trip on Muni or on foot that competes with driving,
 * citywide and in each supervisor district, as the full map prints them with Muni and Walk picked (CMCore's perKind,
 * modes 1 + 4). { city: {kind: [n, of]}, districts: [{d, kind: [n, of]}] }, n and of whole people. Work counts each
 * block group once in each district it reaches, as the map's district view does, so districts sum past the city.
 */
let noBikeCache = null;
export function withoutBike(kinds = ["work", "elementary", "middle", "high"]) {
  if (noBikeCache) return noBikeCache;
  const { C } = load();
  const take = () => Object.fromEntries(kinds.map((k) => {
    const pk = k === "work" ? [C.WS * C.WC, C.WC] : C.perKind[k];
    return [k, [Math.round(pk[0]), Math.round(pk[1])]];
  }));
  C.setModes(1 | 4);
  const city = take(), districts = [];
  for (let d = 1; d <= 11; d++) { C.setDistrict(d); districts.push({ d, ...take() }); }
  C.setDistrict(0); C.setModes(7);
  return (noBikeCache = { city, districts });
}

/** The date the map's data was read (the day Muni's schedule was read), for the page's "Data updated" line. */
export const read = () => load().D.updated.transit_read;

// The story's frame and its glue (src/safety-map/frame-story.mjs, shared with the comfort map's story).
const GLUE = frameStoryGlue({ story: "convenience", stage: ".cm-story-stage", src: "data-frame", title: "Map of who is free to not drive, set by the step being read",
  state: "sfworks:cm-state", ready: "sfworks:cm-ready", idle: "sfworks:cm-idle" });

const CSS = FRAME_STORY_CSS + `<style>
.cm-story-stage { position: absolute; inset: 0; }
.cm-story-stage iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
</style>
<noscript><style>
/* Without JavaScript there's no map to scroll over, so the cards read as a plain list at full strength. */
.sm-story[data-frame] .sm-step .sm-step-card > * { opacity: 1; }
.sm-story[data-frame] .sm-story-graphic { display: none; }
.sm-story[data-frame] .sm-story-steps { margin-top: 0; padding: 0; }
.sm-story[data-frame] .sm-step, .sm-story[data-frame] .sm-step:first-child { min-height: 0; padding-top: 6px; padding-bottom: 6px; }
</style></noscript>`;

/** The registry entry src/safety-map/story.mjs reads. */
export const MAP = {
  attrs: ` data-frame="${BASE}${TOOL_PATH}?story=1"`,
  stage: `<div class="cm-story-stage"></div>`,
  eachBlock: true,
  figures,
  read,
  head: CSS,
  scripts: () => GLUE,
};

// ---- What the map's page carries for story mode (pages/transportation-convenience-map.mjs) ----------------------

/** In the map's <head>: the story-mode class, set before the page draws, and its layout. */
export const STORY_HEAD = `<script>if (/[?&]story=1(&|$)/.test(location.search)) document.documentElement.classList.add("cm-story");</script>
<style>
/* Story mode: the map fills the frame, the key sits over it, and the controls, panel and buttons go (the story's
   cards say what each step shows, and the last one links to the full map). The grid of small maps and the one map
   are both drawn, one over the other, and cross-fade as a step changes between them, so neither is ever blank. The
   story's text card takes the room the parent names (--cm-pad-l on a wide screen, --cm-pad-b on a phone). */
html.cm-story .app { display: block; height: 100vh; height: 100dvh; }
html.cm-story .side { display: contents; }
html.cm-story .head, html.cm-story .panel, html.cm-story .share, html.cm-story #cbar, html.cm-story .maphint,
html.cm-story .maplibregl-ctrl, html.cm-story .keys .note, html.cm-story .key li .n { display: none !important; }
html.cm-story .stage { position: absolute; inset: 0; height: auto; min-height: 0; }
html.cm-story .stage-head { padding-left: calc(var(--cm-pad-l, 0px) + 4px); }
html.cm-story .stage-body, html.cm-story .app.multi .stage-body { flex: 1 1 auto; height: auto; min-height: 0; }
html.cm-story .keys { position: absolute; z-index: 4; top: 12px; right: 12px; width: 250px; box-sizing: border-box; padding: 8px 10px;
  background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 2px 14px rgba(20,30,40,0.16); }
html.cm-story .keys h2 { margin: 0 0 4px; font-size: 13px; }
html.cm-story #map, html.cm-story .app.multi #map { display: block; visibility: visible; }
html.cm-story .app #multi { position: absolute; inset: 0; display: grid; opacity: 0; visibility: hidden; transition: opacity 450ms ease, visibility 0s linear 450ms; overflow: hidden;
  padding: 4px 10px var(--cm-pad-b, 10px) calc(var(--cm-pad-l, 0px) + 10px); grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 6px; }
html.cm-story .app.multi #multi { opacity: 1; visibility: visible; transition: opacity 450ms ease, visibility 0s; }
/* the grid: the key stays top right, and the small maps start below it (Bryan, 2026-12-08: "Move the legend to the top
   right, above the maps on desktop"); --cm-key-h is the key's height, kept by the script below */
html.cm-story .app.multi #multi { padding-top: calc(var(--cm-key-h, 0px) + 20px); }
/* the one map's commute step: the block's panel over the map's right side, with the clicks that opened it */
html.cm-story.cm-demo .panel { display: block !important; position: absolute; z-index: 5; top: 12px; right: 12px; width: 300px; max-height: calc(100% - 24px);
  overflow-y: auto; box-sizing: border-box; padding: 10px 12px !important; background: var(--paper); border: 1px solid var(--rule); border-radius: 8px;
  box-shadow: 0 2px 14px rgba(20,30,40,0.16); animation: cm-in 300ms ease; }
html.cm-story.cm-demo .keys { display: none; }
@keyframes cm-in { from { opacity: 0; } to { opacity: 1; } }
#cm-cursor { position: fixed; z-index: 9; left: 0; top: 0; width: 22px; height: 22px; pointer-events: none; opacity: 0;
  transition: transform 700ms cubic-bezier(.4,0,.2,1), opacity 250ms ease; filter: drop-shadow(0 1px 2px rgba(0,0,0,.35)); }
#cm-cursor.on { opacity: 1; }
#cm-cursor i { position: absolute; left: -14px; top: -14px; width: 28px; height: 28px; border-radius: 50%; border: 2px solid #4269d0; opacity: 0; }
#cm-cursor.click i { animation: cm-click 450ms ease-out; }
@keyframes cm-click { from { opacity: 1; transform: scale(.3); } to { opacity: 0; transform: scale(1.4); } }
@media (max-width: 760px) {
  html.cm-story .keys { top: 8px; left: 8px; right: 8px; width: auto; padding: 5px 8px; }
  html.cm-story .keys h2 { font-size: 12px; margin: 0 0 2px; }
  html.cm-story .key { font-size: 11.5px; gap: 0 10px; }
  html.cm-story .key li { margin: 0; }
  html.cm-story .stage-head { padding-left: 10px; }
  html.cm-story .app #multi, html.cm-story .app.multi #multi { position: absolute; inset: 0; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; padding-left: 6px; padding-right: 6px; }
  html.cm-story #multi .sm h3 { font-size: 10px !important; }
  html.cm-story .app.multi .keys { display: none; }
  html.cm-story .app.multi #multi { padding-top: 4px; }
  html.cm-story.cm-demo .panel { top: 8px; left: 8px; right: 8px; width: auto; max-height: 42%; }
}
@media (prefers-reduced-motion: reduce) { html.cm-story .app #multi, html.cm-story .app.multi #multi, #cm-cursor { transition: none; } }
</style>
<script>if (document.documentElement.classList.contains("cm-story")) addEventListener("DOMContentLoaded", function () {
  var k = document.querySelector(".keys"); if (!k || !window.ResizeObserver) return;
  new ResizeObserver(function () { document.documentElement.style.setProperty("--cm-key-h", k.offsetHeight + "px"); }).observe(k);
});</script>`;

/**
 * In the map's script, inside its closure just before the link's view is set: in story mode, take each step's state
 * from the story page that frames this one, set it through the map's own setViewState(), and say when it's ready and
 * when each step has drawn. The parent may be the site (same origin) or a board doc (a sandboxed frame with an opaque
 * origin), so messages from the parent window are taken whatever their origin and answered to "*"; a state only
 * moves the view, which a link can do too.
 *
 * A step's extra keys: tour: true plays the clicks that open a block (the cursor moves to the trip's small map and
 * clicks it, then to the block and clicks it, and the block's panel opens); block: "auto" is the most populous block
 * in the step's district. Reads the closure's S, C, D, map, setViewState, STORY_MODE, $.
 */
export const STORY_HOOK = `  if (STORY_MODE) (function () {
    var root = document.documentElement, seq = 0, timers = [], CLICK_WAIT = 540;   // ms from the block's click to the map's move: 500, plus the frame or two before the click's ring starts
    var cursor = document.createElement("div"); cursor.id = "cm-cursor"; cursor.setAttribute("aria-hidden", "true");
    cursor.innerHTML = '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2 L3 18 L7.5 14 L10.5 20.5 L13.5 19 L10.5 12.8 L16.5 12.8 Z" fill="#fff" stroke="#1d2733" stroke-width="1.4" stroke-linejoin="round"/></svg><i></i>';
    document.body.appendChild(cursor);
    var post = function (m) { if (window.parent !== window) window.parent.postMessage(m, "*"); };
    var later = function (ms, f) { timers.push(setTimeout(f, ms)); };
    function idle(n) {
      var done = function () { if (n === seq) post({ type: "sfworks:cm-idle", n: n }); };
      if (map && !$("app").classList.contains("multi")) { map.once("idle", done); map.triggerRepaint(); } else requestAnimationFrame(function () { requestAnimationFrame(done); });
    }
    function autoBlock(d) {
      var best = -1; D.pop.forEach(function (p, i) { if ((!d || C.DIST[i] === d) && (best < 0 || p > D.pop[best])) best = i; });
      return best < 0 ? null : D.geoid[best].slice(5);
    }
    function moveTo(x, y) { cursor.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)"; }
    function click() { cursor.classList.remove("click"); void cursor.offsetWidth; cursor.classList.add("click"); }
    function centre(el) { var r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
    function stop() { timers.forEach(clearTimeout); timers = []; cursor.classList.remove("on", "click"); }
    window.addEventListener("message", function (e) {
      var m = e.data;
      if (e.source !== window.parent || !m || m.type !== "sfworks:cm-state") return;
      var st = Object.assign({}, m.state || {}), pad = m.pad || { top: 12, right: 12, bottom: 12, left: 12 }, dur = m.duration == null ? 1400 : m.duration, n = ++seq;
      var tour = !!st.tour; delete st.tour;
      if (st.block === "auto") st.block = autoBlock(st.district);
      var phone = window.matchMedia("(max-width: 760px)").matches;
      root.style.setProperty("--cm-pad-l", phone ? "0px" : pad.left + "px");
      root.style.setProperty("--cm-pad-b", phone ? pad.bottom + "px" : "10px");
      stop();
      // the block's panel takes the map's right side (its top on a phone), so the camera keeps clear of it too
      var mpad = Object.assign({}, pad);
      if (tour) { if (phone) mpad.top = Math.max(mpad.top, Math.round(window.innerHeight * 0.45)); else mpad.right = Math.max(mpad.right, 330); }
      if (!tour || !dur) {
        root.classList.toggle("cm-demo", tour && st.block != null);
        setViewState(st, { padding: mpad, duration: dur, fit: true }).then(function () { idle(n); });
        return;
      }
      // The clicks: the trip's small map in the grid (unless the step before already shows that trip's map for the same
      // district), then the block on the one map, then half a second before the map moves to the block, so a reader
      // sees what was clicked before anything moves (Bryan, 2026-12-07: "Transition should go one step at a time. ...
      // Give a 500ms delay between the click and animation, so people aren't lost").
      root.classList.remove("cm-demo");
      var one = Object.assign({}, st); delete one.block; delete one.dest; delete one.route;
      var there = !$("app").classList.contains("multi") && S.kind === st.kind && (C.district || 0) === (st.district || 0), t = 0;
      moveTo(window.innerWidth * 0.62, window.innerHeight * 0.85);
      if (!there) {
        var grid = Object.assign({}, st, { kind: "all", overview: "multiples" }); delete grid.block; delete grid.dest; delete grid.route;
        setViewState(grid, { padding: mpad, duration: 0, fit: true });
        var tile = document.querySelector('#multi .sm[data-k="' + st.kind + '"]');
        later(80, function () {
          cursor.classList.add("on");
          if (tile) moveTo.apply(null, centre(tile));
        });
        later(900, click);
        later(1050, function () { setViewState(one, { padding: mpad, duration: 900, fit: true }); });
        t = 2150;
      } else {
        setViewState(one, { padding: mpad, duration: 0, fit: false });
        later(80, function () { cursor.classList.add("on"); });
        t = 300;
      }
      later(t, function () {
        var bi = st.block != null ? D.geoid.indexOf("06075" + st.block) : -1;
        if (bi < 0 || !map) return;
        var x = 0, y = 0, k = 0; C.polys[bi].forEach(function (poly) { poly[0].forEach(function (p) { x += p[0]; y += p[1]; k++; }); });
        var pt = map.project([x / k, y / k]), r = $("map").getBoundingClientRect();
        moveTo(r.left + pt.x, r.top + pt.y);
      });
      later(t + 850, function () { click(); window.__cmClickAt = performance.now(); });
      later(t + 850 + CLICK_WAIT, function () {
        root.classList.add("cm-demo");
        setViewState(st, { padding: mpad, duration: 600, fit: false }).then(function () { idle(n); });
      });
      later(t + 850 + CLICK_WAIT + 950, function () { cursor.classList.remove("on"); });
    });
    post({ type: "sfworks:cm-ready" });
  })();
`;
