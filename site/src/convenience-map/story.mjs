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
// buttons, lays its key over the map, and takes each step's state by postMessage (STORY_HOOK below, which
// pages/transportation-convenience-map.mjs puts into the page). The frame takes no pointer events, so the page
// scrolls over it and a viewer touches nothing; the last step links to the full map for anyone who wants the
// controls. The frame is made by script as the block nears the screen, so a reader without JavaScript reads every
// step over a plain grey stage and never loads the map's data.
//
// A step's state, each key optional and laid over the defaults (so scrolling back up lands on the same map):
//   kind      a trip type (data.json's kinds: "work", "grocery", "caltrain", ...); default "all", the count of trip types
//   mode      "best" (default), "transit", "walk_c" or "bike_c": the mode a trip type's shading reads
//   modes     the Available Modes boxes as the map's own link writes them: "muni", "bike", "walk", or a comma list
//   car       true for the "Resident has easy access to a car" switch
//   district  a supervisor district, 1 to 11: the map greys the rest and frames it
//   block     a home block, its geoid less "06075", and `route`, a mode whose route the map draws from it
//   bounds    [[west, south], [east, north]] to frame, in place of the district's or the city's extent
//
// Figures: {{ map.<key> }} where the key is <trip type>[_<variant>]_<stat>. The stat is `n` (people free to not
// drive), `of` (the people counted) or `pc` (the share, a whole percent). The variant is `car` (the switch on), a mode
// set from muni, bike and walk joined in that order ("muni", "munibike"), or `d<district>`. Each is the figure the
// full map prints for that view (CMCore's figure()), computed here at build time by the map's own core over the data
// the page serves, so a refresh that moves the data moves the sentence with it.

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

/** The date the map's data was read (the day Muni's schedule was read), for the page's "Data updated" line. */
export const read = () => load().D.updated.transit_read;

// The story's frame and its glue. The glue lays each step's state on the frame's map, with the room the cards take
// as camera padding: a column on the left on a wide screen, the bottom of the screen on a phone.
const GLUE = `<script>
(function () {
  var phone = function () { return window.matchMedia("(max-width: 760px)").matches; };
  document.querySelectorAll(".sm-story[data-frame]").forEach(function (box) {
    var slot = box.querySelector(".cm-story-stage"), steps = [].slice.call(box.querySelectorAll(".sm-step"));
    var frame = null, ready = false, active = 0;
    function pad() {
      var W = window.innerWidth, H = window.innerHeight;
      return phone() ? { top: 90, right: 10, bottom: Math.round(H * 0.4), left: 10 }
        : { top: 40, right: 280, bottom: 40, left: Math.max(16, W / 2 - 640) + 360 };
    }
    function send(i, duration) {
      if (!ready) return;
      frame.contentWindow.postMessage({ type: "sfworks:cm-state", state: JSON.parse(steps[i].getAttribute("data-state")), pad: pad(), duration: duration }, location.origin);
    }
    function make() {
      if (frame) return;
      frame = document.createElement("iframe");
      frame.src = box.getAttribute("data-frame");
      frame.title = "Map of who is free to not drive, set by the step being read";
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
      slot.appendChild(frame);
    }
    window.addEventListener("message", function (e) {
      if (!frame || e.source !== frame.contentWindow || !e.data || e.data.type !== "sfworks:cm-ready") return;
      ready = true; send(active, 0);
    });
    function enter(i) {
      active = i;
      steps.forEach(function (s, k) { s.classList.toggle("is-active", k === i); });
      send(i, 1400);
    }
    box.sfStep = enter;
    steps[0].classList.add("is-active");   // the first card reads at full strength before the reader reaches its line
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) make(); }, { rootMargin: "100% 0px" }).observe(box);
    else make();
    if (!window.scrollama) { enter(0); return; }
    // On a phone each card sits at the bottom of its full-screen box, so a box takes over as its top reaches the top of
    // the screen, which is when its card comes up from the bottom; a lower line would run the map a step ahead of the
    // words. On a wider screen the card is in the middle of its box, and the box takes over a little past halfway.
    var scroller = scrollama();
    scroller.setup({ step: steps, offset: phone() ? 0.05 : 0.55 }).onStepEnter(function (r) { enter(r.index); });
    var rz = null;
    window.addEventListener("resize", function () { scroller.resize(); clearTimeout(rz); rz = setTimeout(function () { send(active, 0); }, 200); });
  });
})();
</script>`;

const CSS = `<style>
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
   cards say what each step shows, and the last one links to the full map). */
html.cm-story .app { display: block; height: 100vh; height: 100dvh; }
html.cm-story .side { display: contents; }
html.cm-story .head, html.cm-story .panel, html.cm-story .share, html.cm-story #cbar, html.cm-story .maphint,
html.cm-story .maplibregl-ctrl, html.cm-story .keys .note, html.cm-story .key li .n { display: none !important; }
html.cm-story .stage { position: absolute; inset: 0; height: auto; min-height: 0; }
html.cm-story .keys { position: absolute; z-index: 4; top: 12px; right: 12px; width: 250px; box-sizing: border-box; padding: 8px 10px;
  background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 2px 14px rgba(20,30,40,0.16); }
html.cm-story .keys h2 { margin: 0 0 4px; font-size: 13px; }
@media (max-width: 760px) {
  html.cm-story .keys { top: 8px; left: 8px; right: 8px; width: auto; padding: 5px 8px; }
  html.cm-story .keys h2 { font-size: 12px; margin: 0 0 2px; }
  html.cm-story .key { font-size: 11.5px; gap: 0 10px; }
  html.cm-story .key li { margin: 0; }
}
</style>`;

/**
 * In the map's script, inside its closure just before the first render(): in story mode, take each step's state from
 * the story page that frames this one, and say when ready. Reads the closure's S, C, D, map, render, setIN, loadRoute.
 */
export const STORY_HOOK = `  if (document.documentElement.classList.contains("cm-story")) {
    S.overview = "count";   // one map, never the grid of small maps
    window.addEventListener("message", function (e) {
      var m = e.data;
      if (e.source !== window.parent || e.origin !== location.origin || !m || m.type !== "sfworks:cm-state") return;
      var st = m.state || {};
      S.kind = st.kind && LABEL[st.kind] ? st.kind : "all";
      S.overview = "count";   // one map, never the grid of small maps
      S.mode = st.mode || "best";
      S.district = C.parseDistrict(String(st.district || ""));
      C.setModes(C.parseModes(st.modes)); C.setCar(!!st.car); setIN();
      S.sel = null; S.spSel = null; S.rm = null;
      if (st.block) { var bi = D.geoid.indexOf("06075" + st.block); if (bi >= 0) S.sel = bi; }
      if (S.sel != null && ROUTE_MODES.indexOf(st.route) >= 0) S.rm = st.route;
      render(); if (S.sel != null) loadRoute(S.sel);
      if (!map) return;
      var db = S.district && C.DBOX[S.district], b = st.bounds || (db ? [[db[0], db[1]], [db[2], db[3]]] : C.BOUNDS);
      map.fitBounds(b, { padding: m.pad || 12, duration: m.duration == null ? 1400 : m.duration, maxZoom: 16 });
    });
    if (window.parent !== window) window.parent.postMessage({ type: "sfworks:cm-ready" }, location.origin);
  }
`;
