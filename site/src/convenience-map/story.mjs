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
// mode, modes, car, district, block, dest, route, camera), laid over the defaults, so scrolling back up lands on
// the same map. "overview": "multiples" with no kind is the grid of small maps, and a district frames every tile to
// it, zooming from the last frame. Two keys are the story's own: tour: true shows the block's panel, and
// block: "auto" is the most populous block in the step's district (STORY_HOOK below).
//
// Figures: {{ map.<key> }} where the key is <trip type>[_<variant>]_<stat>. The stat is `n` (people free to not
// drive), `of` (the people counted) or `pc` (the share, a whole percent). The variant is `car` (the switch on), a mode
// set from muni, bike and walk joined in that order ("muni", "munibike"), or `d<district>`. Each is the figure the
// full map prints for that view (CMCore's figure()), computed here at build time by the map's own core over the data
// the page serves, so a refresh that moves the data moves the sentence with it.

import { flowStoryGlue, FLOW_STORY_CSS } from "../safety-map/flow-story.mjs";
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

// The story's frame and its glue (src/safety-map/flow-story.mjs, shared with the comfort map's story).
const GLUE = flowStoryGlue({ story: "convenience", stage: ".cm-story-stage", src: "data-frame", title: "Map of who has a competitive option, set by the step being read",
  state: "sfworks:cm-state", ready: "sfworks:cm-ready", idle: "sfworks:cm-idle" });

const CSS = FLOW_STORY_CSS + `<style>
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

/**
 * The full map's address for a story step's state (the Open Interactive Map button, src/open-map-link.mjs), in the
 * keys and order the map writes its own (queryFromState() in tools/travel/convenience-map.html): the camera as
 * lat/lng/z, district, car, modes, overview, kind, mode, block, dest, route. The story's own keys stay out: its
 * highlight of the blocks under or over a share (under, over), its pointer (clicks, controls) and its panel (tour); a
 * block: "auto" (the district's most populous block, picked in the page) and a camera framed by bounds have no key in
 * the map's address.
 */
export function convenienceHref(st) {
  const q = [], cam = st.camera;
  if (cam && cam.center) q.push(["lat", (+cam.center[1]).toFixed(5)], ["lng", (+cam.center[0]).toFixed(5)], ["z", (+cam.zoom).toFixed(2)]);
  if (st.district) q.push(["district", st.district]);
  if (st.car) q.push(["car", st.car]);
  if (st.modes) q.push(["modes", st.modes]);
  if (st.overview && st.overview !== "multiples") q.push(["overview", st.overview]);
  if (st.kind && st.kind !== "all") q.push(["kind", st.kind]);
  if (st.mode && st.mode !== "best") q.push(["mode", st.mode]);
  const block = st.block != null && st.block !== "auto" ? st.block : null;
  if (block != null) q.push(["block", block]);
  if (block != null && st.dest != null) q.push(["dest", st.dest]);
  if (block != null && st.route) q.push(["route", st.route]);
  const qs = q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ",")}`).join("&");
  return TOOL_PATH + (qs ? "?" + qs : "");
}

/** The registry entry src/safety-map/story.mjs reads. */
export const MAP = {
  attrs: ` data-frame="${BASE}${TOOL_PATH}?story=1&flow"`,
  stage: `<div class="cm-story-stage"></div>`,
  eachBlock: true, flow: true,
  figures,
  read,
  toolHref: convenienceHref,
  head: CSS,
  scripts: () => GLUE,
};

// ---- What the map's page carries for story mode (pages/transportation-convenience-map.mjs) ----------------------

/** In the map's <head>: the story-mode class, set before the page draws, and its layout. */
export const STORY_HEAD = `<script>if (/[?&]story=1(&|$)/.test(location.search)) document.documentElement.classList.add("cm-story");
if (/[?&]flow(&|$)/.test(location.search)) document.documentElement.classList.add("cm-flow");</script>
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
/* the title keeps clear of the key and the commute step's panel, both pinned top right, and wraps rather than run under them */
html.cm-story .stage-head { padding-left: calc(var(--cm-pad-l, 0px) + 4px); padding-right: 324px; }
html.cm-story .stage-head h1 { white-space: normal; height: auto; }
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
html.cm-story .app.multi #multi { padding-top: max(4px, calc(var(--cm-key-h, 0px) + 20px - var(--cm-head-h, 0px))); }   /* #multi starts below the title */
/* The flow story (?flow) has a fixed Skip to End button at the frame's top right: the small maps start below it, and on
   a phone the title ends before it. */
html.cm-story.cm-flow .app.multi #multi { padding-top: max(62px, calc(var(--cm-key-h, 0px) + 20px - var(--cm-head-h, 0px))); }
/* the one map's commute step: the block's panel over the map's right side, with the clicks that opened it */
html.cm-story.cm-demo .panel { display: block !important; position: absolute; z-index: 5; top: 12px; right: 12px; width: 300px; max-height: calc(100% - 24px);
  overflow-y: auto; box-sizing: border-box; padding: 10px 12px !important; background: var(--paper); border: 1px solid var(--rule); border-radius: 8px;
  box-shadow: 0 2px 14px rgba(20,30,40,0.16); animation: cm-in 300ms ease; }
html.cm-story.cm-demo .keys { display: none; }
/* a step that shows the Available Modes and Car Ownership controls (Bryan, 2026-12-09: "Have the mouse click Bike off"):
   they sit under the key, and nothing else of the controls shows */
html.cm-story.cm-ctl .head { display: block !important; position: absolute; z-index: 4; left: 16px; top: calc(var(--cm-head-h, 60px) + var(--cm-key-h, 0px) + 40px); width: 320px; box-sizing: border-box;
  padding: 4px 10px 10px; background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; }
html.cm-story.cm-ctl .head > :not(#ctl), html.cm-story.cm-ctl #ctl > :not(.row2), html.cm-story.cm-ctl .row2 > :not(#modes-w):not(#car-w) { display: none !important; }
html.cm-story.cm-ctl #ctl { display: block !important; }
/* the two controls without their small labels, so a phone keeps its map in view and a laptop's stay clear of a tall words box */
html.cm-story.cm-ctl .head .pick { display: none; }
html.cm-story.cm-ctl .head { padding-bottom: 4px; }
html.cm-story.cm-ctl .head .row2 { display: block; }
html.cm-story.cm-ctl .head .row2 label { min-height: 0 !important; margin: 0 !important; padding: 0 !important; line-height: 25px; }
html.cm-story.cm-ctl .head .modes { margin: 0; gap: 0 14px; }
html.cm-story .cm-ptr { position: fixed; z-index: 9; left: 0; top: 0; width: 24px; height: 24px; opacity: 0; pointer-events: none; transition: transform 800ms cubic-bezier(.4,0,.2,1), opacity 250ms; }
html.cm-story .cm-ptr.on { opacity: 1; }
html.cm-story .cm-ptr::after { content: ""; position: absolute; left: -14px; top: -14px; width: 32px; height: 32px; border-radius: 50%; border: 2px solid #1f5f59; opacity: 0; }
html.cm-story .cm-ptr.hit::after { animation: cm-hit 450ms ease-out; }
@keyframes cm-hit { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.1); opacity: 0; } }
@keyframes cm-in { from { opacity: 0; } to { opacity: 1; } }
@media (max-width: 760px) {
  html.cm-story .keys { top: calc(var(--cm-head-h, 100px) + 6px); left: 8px;   /* under the title, over the map's top */
    right: 8px; width: auto; padding: 5px 8px; }
  html.cm-story .keys h2 { font-size: 12px; margin: 0 0 2px; }
  html.cm-story .key { font-size: 11.5px; gap: 0 10px; }
  html.cm-story .key li { margin: 0; }
  html.cm-story .stage-head { padding-left: 10px; padding-right: 10px; }
  html.cm-story.cm-flow .stage-head { padding-right: 146px; }
  /* the title starts below the story's Open Interactive Map button, top left (src/open-map-link.mjs) */
  html.cm-story.cm-flow .stage-head { padding-top: 56px; }
  html.cm-story .app #multi, html.cm-story .app.multi #multi { position: absolute; inset: 0; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding-left: 6px; padding-right: 6px; }
  /* each small map's name whole on its own line, its share below; the three rows share the room above the text card */
  html.cm-story #multi .sm h3 { display: block; font-size: 10px !important; line-height: 1.15; }
  html.cm-story #multi .sm h3 span { display: block; overflow: visible; }
  html.cm-story #multi { grid-template-rows: repeat(3, minmax(0, 1fr)); align-content: stretch; }
  html.cm-story #multi .sm { min-height: 0; padding: 4px; }
  html.cm-story #multi .sm .cw { flex: 1 1 0; min-height: 0; aspect-ratio: auto; }
  html.cm-story .app.multi .keys { display: none; }
  html.cm-story .app.multi #multi { padding-top: 4px; }
  html.cm-story.cm-flow .app.multi #multi { padding-top: 4px; }
  html.cm-story.cm-ctl .head { left: 8px; right: 8px; width: auto; top: calc(var(--cm-head-h, 100px) + var(--cm-key-h, 0px) + 10px); padding: 5px 8px; }
  html.cm-story.cm-demo .panel { top: 8px; left: 8px; right: 8px; width: auto; max-height: 42%; }
}
/* A wide screen: the title and key head a left panel, whose foot is the story's card, and the maps fill the rest (Bryan,
   2026-12-09: "put the title, and the legend, and then space, and then cards on the left panel and then do a grid that takes up all of the right side") */
@media (min-width: 761px) {
  html.cm-story .stage-head { position: absolute; z-index: 5; left: 16px; top: 14px; width: 320px; padding: 0; }
  html.cm-story .stage-head .sub { white-space: normal; height: auto; line-height: 1.35; }
  html.cm-story .keys { top: calc(var(--cm-head-h, 60px) + 28px); left: 16px; right: auto; width: 320px; box-shadow: none; }
  html.cm-story .stage-body, html.cm-story .app.multi .stage-body { position: absolute; inset: 0 0 0 var(--cm-side, 340px); }
  /* the title and key start below the story's Open Interactive Map button, top left (src/open-map-link.mjs) */
  html.cm-story.cm-flow .stage-head { top: 66px; }
  html.cm-story.cm-flow .keys { top: calc(var(--cm-head-h, 60px) + 80px); }
  html.cm-story .app #multi, html.cm-story .app.multi #multi { padding: 8px 12px; }
}
@media (prefers-reduced-motion: reduce) { html.cm-story .app #multi, html.cm-story .app.multi #multi { transition: none; } }
</style>
<script>if (document.documentElement.classList.contains("cm-story")) addEventListener("DOMContentLoaded", function () {
  var k = document.querySelector(".keys"); if (!k || !window.ResizeObserver) return;
  new ResizeObserver(function () { document.documentElement.style.setProperty("--cm-key-h", k.offsetHeight + "px"); }).observe(k);
  var h = document.querySelector(".stage-head");   // the title's height, so a phone's key starts below it
  if (h) new ResizeObserver(function () { document.documentElement.style.setProperty("--cm-head-h", h.offsetHeight + "px"); }).observe(h);
});</script>`;

/**
 * In the map's script, inside its closure just before the link's view is set: in story mode, take each step's state
 * from the story page that frames this one, set it through the map's own setViewState(), and say when it's ready and
 * when each step has drawn. The parent may be the site (same origin) or a board doc (a sandboxed frame with an opaque
 * origin), so messages from the parent window are taken whatever their origin and answered to "*"; a state only
 * moves the view, which a link can do too.
 *
 * A step's extra keys: tour: true shows the block's panel; block: "auto" is the most populous block
 * in the step's district; under: 50 fades the grid's blocks at or over that percent; over: 75 fades those under it; controls: true shows the mode and
 * car controls; clicks: ["bike", "car"] starts from the step's state with those controls the other way, then moves a
 * pointer to each and clicks it. Reads the closure's S, C, D, map, setViewState, STORY_MODE, $.
 */
export const STORY_HOOK = `  if (STORY_MODE) (function () {
    var root = document.documentElement, seq = 0;
    var post = function (m) { if (window.parent !== window) window.parent.postMessage(m, "*"); };
    function idle(n) {
      var done = function () { if (n === seq) post({ type: "sfworks:cm-idle", n: n, view: view() }); };
      if (map && !$("app").classList.contains("multi")) { map.once("idle", done); map.triggerRepaint(); } else requestAnimationFrame(function () { requestAnimationFrame(done); });
    }
    // The full map's address for the view on screen, for the story's Open Interactive Map button (src/open-map-link.mjs):
    // the map's own keys for its state, as its address bar writes them, with the camera as it is now.
    function view() {
      var st = getViewState();
      if (map) { var c = map.getCenter(); st.camera = { center: [+c.lng.toFixed(5), +c.lat.toFixed(5)], zoom: +map.getZoom().toFixed(2) }; }
      var s = queryFromState(st, new URLSearchParams()).toString().replace(/%2C/g, ",");
      return s ? "?" + s : "";
    }
    function autoBlock(d) {
      var best = -1; D.pop.forEach(function (p, i) { if ((!d || C.DIST[i] === d) && (best < 0 || p > D.pop[best])) best = i; });
      return best < 0 ? null : D.geoid[best].slice(5);
    }
    // a step's clicks: which input each name is, and the state before it was clicked
    var CLICK = { muni: "#modes-w input[value='1']", bike: "#modes-w input[value='2']", walk: "#modes-w input[value='4']", car: "#car" };
    function before(st, clicks) {
      var s = Object.assign({}, st), on = s.modes ? s.modes.split(",") : ["muni", "bike", "walk"];
      clicks.forEach(function (c) {
        if (c === "car") s.car = s.car ? null : "1";   // the driving selector, between typical and easy car access
        else on = on.indexOf(c) >= 0 ? on.filter(function (x) { return x !== c; }) : on.concat(c);
      });
      s.modes = on.length === 3 ? null : on.join(",");
      return s;
    }
    function press(el) { if (el.tagName !== "SELECT") { el.click(); return; } el.value = el.value ? "" : "1"; el.dispatchEvent(new Event("change", { bubbles: true })); }
    var ptr = null, wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    function act(clicks, n) {
      if (!ptr) {
        ptr = document.createElement("div"); ptr.className = "cm-ptr"; ptr.setAttribute("aria-hidden", "true");
        ptr.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 2l15 12-7 1 4 7-3 1.5-4-7-5 5z" fill="#222" stroke="#fff" stroke-width="1.5"/></svg>';
        document.body.appendChild(ptr);
      }
      var go = function (el) { var r = el.getBoundingClientRect(); ptr.style.transform = "translate(" + (r.left + Math.min(r.width, 24) / 2) + "px," + (r.top + r.height / 2) + "px)"; };
      var mine = function () { return n === seq; };
      ptr.style.transform = "translate(" + Math.round(window.innerWidth / 2) + "px," + Math.round(window.innerHeight / 2) + "px)";
      var p = wait(700);
      clicks.forEach(function (c) {
        p = p.then(function () { if (!mine()) return; ptr.classList.add("on"); go($("app").querySelector(CLICK[c])); return wait(900); })
          .then(function () { if (!mine()) return; ptr.classList.remove("hit"); void ptr.offsetWidth; ptr.classList.add("hit"); press($("app").querySelector(CLICK[c])); return wait(900); });
      });
      p.then(function () { if (mine()) ptr.classList.remove("on"); });
    }
    window.addEventListener("message", function (e) {
      var m = e.data;
      if (e.source !== window.parent || !m || m.type !== "sfworks:cm-state") return;
      var st = Object.assign({}, m.state || {}), pad = m.pad || { top: 12, right: 12, bottom: 12, left: 12 }, dur = m.duration == null ? 1400 : m.duration, n = ++seq;
      var tour = !!st.tour; delete st.tour;
      var clicks = dur ? (st.clicks || []).filter(function (c) { return CLICK[c]; }) : [], ctl = !!(st.controls || st.clicks);
      C.under = st.under ? st.under / 100 : 0; C.over = st.over ? st.over / 100 : 0;
      delete st.clicks; delete st.controls; delete st.under; delete st.over;
      if (ptr) ptr.classList.remove("on", "hit");
      root.classList.toggle("cm-ctl", ctl);
      if (st.block === "auto") st.block = autoBlock(st.district);
      var phone = window.matchMedia("(max-width: 760px)").matches;
      root.style.setProperty("--cm-pad-l", "0px");
      // the maps take what the words leave: right of the frame's own 340 px panel, or of the story's words box where
      // that reaches further (the flow story's box is 400 px wide, so it covered the first column of small maps)
      root.style.setProperty("--cm-side", (phone ? 340 : Math.max(340, Math.round(pad.left) - 12)) + "px");
      root.style.setProperty("--cm-pad-b", phone ? pad.bottom + "px" : "10px");
      // the block's panel takes the map's right side (its top on a phone), so the camera keeps clear of it too
      var mpad = Object.assign({}, pad);
      if (!phone) mpad = { top: 16, right: 16, bottom: 16, left: 16 };   // the card is in the left panel, off the map
      if (phone && !tour) mpad.top = Math.max(mpad.top, 76);   // the key, over the map's top
      if (tour) { if (phone) mpad.top = Math.max(mpad.top, Math.round(window.innerHeight * 0.45)); else mpad.right = Math.max(mpad.right, 330); }
      // a step with tour: true goes straight to the block with its panel open, with no pointer acting out the clicks
      // (Bryan, 2026-12-09: "unnecessary mouse motion on this one")
      root.classList.toggle("cm-demo", tour && st.block != null);
      if (phone && ctl) mpad.top = Math.max(mpad.top, Math.round(document.querySelector(".head").getBoundingClientRect().bottom) + 6);   // the key and the controls under it
      // whatever the story and the panel ask for, the camera keeps 120 px of the map's own canvas each way, or
      // MapLibre has no room to fit the view and throws "Invalid LngLat object: (NaN, -90)" (a phone's tour step asks
      // for 45% of the height on top of the story's own room under its words)
      var fitIn = function (a, b, room) { a = isFinite(a) ? Math.max(0, a) : 0; b = isFinite(b) ? Math.max(0, b) : 0; var f = a + b > room ? Math.max(0, room) / (a + b) : 1; return [Math.floor(a * f), Math.floor(b * f)]; };
      var mapEl = document.getElementById("map"), mh = mapEl && mapEl.clientHeight || window.innerHeight, mw = mapEl && mapEl.clientWidth || window.innerWidth;
      var fv = fitIn(mpad.top, mpad.bottom, mh - 120), fh = fitIn(mpad.left, mpad.right, mw - 120);
      mpad = { top: fv[0], right: fh[1], bottom: fv[1], left: fh[0] };
      setViewState(clicks.length ? before(st, clicks) : st, { padding: mpad, duration: dur, fit: true }).then(function () { idle(n); if (clicks.length) wait(dur).then(function () { if (n === seq) act(clicks, n); }); });
    });
    // for tests: the share under which the grid's blocks keep their colour, and whether any block is drawn faded
    window.CMStory = { under: function () { return C.under; }, over: function () { return C.over; }, faded: function () { return D.geoid.some(function (g, i) { return C.tileFill(i, "work") !== C.colorFor(i, "work", "best"); }); } };
    post({ type: "sfworks:cm-ready" });
  })();
`;
