// The Walking and Biking Comfort Map as a map story block, for src/safety-map/story.mjs's <MapStory map="comfort">.
// Bryan, 2026-12-06, on the Front Page: "make all of these tools ready to use in scrolling articles like where people
// get hurt? ... Most people are here as viewers. And I want to give power users the full power of the tool."
//
//   <MapStory map="comfort">
//   <MapStep state={{"mode": "bike", "ctx": ["fac"]}}>
//
//   One to three sentences, with figures from the map's own data: {{ map.bike_ok_miles }}.
//
//   </MapStep>
//   </MapStory>
//
// The stage frames the full map itself (/transportation/comfort-map/?story) rather than a second copy of its drawing
// code, so a story shows exactly what the tool shows. In story mode (tools/travel/comfort-map.html, the story mode
// section) the map hides its controls, panels and buttons, lays a small key over the map, and takes each step's state
// by postMessage. The frame takes no pointer events, so the page scrolls over it and a viewer touches nothing; the
// last step links to the full map for anyone who wants the controls. The frame is made by script as the block nears
// the screen, so a reader without JavaScript reads every step over a plain grey stage and never loads the map's data.
//
// A step's state, each key optional and laid over the defaults (so scrolling back up lands on the same map):
//   mode     "walk" (default) or "bike"
//   t        a time of day from meta.json's periods ("am", "nt", ...); default the map's default, the AM peak
//   d        a supervisor district, 1 to 11: the map dims the rest and frames it
//   lay      "both" (default), "streets" or "corners": what the map draws
//   ctx      layers by id: "hin", "inj" (the mode's injuries), "fac" (the all-ages bike network), "bci", and "vph" (traffic
//            and speed in place of the comfort scores); the comfort scores are on otherwise
//   top      "none" to show the HIN and injuries with no comfort scores or traffic
//   camera   {"bounds": [[west, south], [east, north]]} or {"center": [lng, lat], "zoom": z}, in place of the city's
//            or the district's extent
//   corner   [lng, lat]: the corner nearest it is picked, its moves drawn as a click draws them
//
// Figures: {{ map.<key> }} from comfortFigures() below, computed at build time from the data files the map serves
// (site/data/comfort-map/), so a refresh that moves the data moves the sentence with it.

import fs from "node:fs";
import nodePath from "node:path";
import { DATA } from "../travel-maps.mjs";

const DIR = nodePath.join(DATA, "comfort-map");
const json = (...p) => JSON.parse(fs.readFileSync(nodePath.join(DIR, ...p), "utf8"));
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
/** The full map's address: the frame's source and the story's last link. */
export const TOOL_PATH = "/transportation/comfort-map/";

// sfMap.encodeRuns / decode (src/maplibre.mjs): delta-coded coordinates at 1e5 steps.
const STEP = 1e5;
function decode(enc) {
  const out = [];
  let x = 0, y = 0, k = 0;
  for (const n of enc.n) {
    const run = [];
    for (let i = 0; i < n; i++, k += 2) { x += enc.d[k]; y += enc.d[k + 1]; run.push([x / STEP, y / STEP]); }
    out.push(run);
  }
  return out;
}
// A run's length in miles, as the page's lengthFt() measures it.
function miles(run) {
  const kx = Math.cos((37.76 * Math.PI) / 180) * 364000;
  let ft = 0;
  for (let i = 1; i < run.length; i++) ft += Math.hypot((run[i][0] - run[i - 1][0]) * kx, (run[i][1] - run[i - 1][1]) * 364000);
  return ft / 5280;
}

// Per mille: a place is comfortable at 70% or more, the bike threshold Bryan set on 2026-12-03 ("Our threshold", set
// against SFMTA's 2023 survey) and the edge of the full map's "70 to 80%" class (comfort-map.html BREAKS), so the
// story's line falls on a colour edge the reader can see. The test checks BREAKS still has it.
export const OK = 700;
const pct = (x) => Math.round(x * 100);

let figures = null, hardestSignals = null;

// corners.json pts: delta-coded [lng, lat] pairs at 1e5 steps, one per corner (sfMap.points).
function cornerPoints(c) {
  const out = [];
  let x = 0, y = 0;
  for (let i = 0; i < c.pts.length; i += 2) { x += c.pts[i]; y += c.pts[i + 1]; out.push([x / STEP, y / STEP]); }
  return out;
}

/** The ten signalled corners hardest to walk across, hardest first: where each is and whether it's on 19th Avenue. */
export function comfortHardestSignals() {
  comfortFigures();
  return hardestSignals;
}

/**
 * The figures a comfort story prints, from the map's data: block miles by lane type and corners, at the map's default
 * time (blocks.json and corners.json carry it), and the same counts late at night (periods/nt.json).
 */
export function comfortFigures() {
  if (figures) return figures;
  const b = json("blocks.json"), c = json("corners.json"), S = json("strings.json");
  const night = json("periods", "nt.json");
  // The story's words say "at the morning peak" for these figures; a new default time stops the build until they change.
  const meta = json("meta.json");
  if (meta.period_default !== "am") throw new Error(`comfort-map/meta.json: the default time is ${meta.period_default}, and the comfort story's figures are worded for the morning peak`);
  const runs = decode(b.lines), mi = runs.map((r) => (r.length > 1 ? miles(r) : 0));
  const type = (name) => {
    const i = b.types.indexOf(name);
    if (i < 0) throw new Error(`comfort-map/blocks.json: no lane type "${name}" (has ${b.types.join(", ")})`);
    return i;
  };
  const SEP = [type("Separated lane (flex posts)"), type("Path or hard barrier")];
  const PAINT = [type("Painted lane"), type("Painted lane on an arterial")];
  // Biking: each block's ridden parts, each a share of the block, a lane type and a score per direction.
  let all = 0, ok = 0, okNight = 0;
  const by = (ts) => ({ ts, mi: 0, ok: 0 });
  const sep = by(SEP), paint = by(PAINT);
  b.bike.forEach((parts, i) => {
    if (!parts || !mi[i]) return;
    parts.forEach((p, k) => {
      const w = (mi[i] * p[0]) / 100;
      all += w;
      if (p[2] >= OK) ok += w;
      if (night.bike[i][k] >= OK) okNight += w;
      for (const g of [sep, paint]) if (g.ts.includes(p[1])) { g.mi += w; if (p[2] >= OK) g.ok += w; }
    });
  });
  // Walking: blocks to walk along, and corners, each scored by the worst crossing a walk is charged there.
  let walkMin = Infinity;
  b.walk.forEach((v, i) => { if (mi[i] && v != null) walkMin = Math.min(walkMin, v); });
  const scored = c.walk.map((v, k) => k).filter((k) => c.walk[k] != null);
  const SIGNAL = c.states.indexOf("signal");
  if (SIGNAL < 0) throw new Error("comfort-map/corners.json: no signal state");
  const signals = scored.filter((k) => c.state[k] === SIGNAL);
  // The ten signalled corners hardest to walk across, and how many of them are on 19th Avenue (the corner's tile names
  // the streets of every crossing there).
  const tiles = {};
  const streets = (k) => {
    const key = b.tiles[c.ct[k]];
    const t = (tiles[key] ??= json("tiles", `${key}.json`));
    const cd = t.c[String(c.node[k])];
    return new Set(cd.r.flatMap((r) => [S.s[r[0]], S.s[r[1]]]));
  };
  const hardest = [...signals].sort((x, y) => c.walk[x] - c.walk[y] || x - y).slice(0, 10);
  const pts = cornerPoints(c);
  hardestSignals = hardest.map((k) => ({ at: pts[k], on19th: streets(k).has("19TH AVE") }));
  figures = {
    ok_pct: OK / 10,
    bike_miles: Math.round(all),
    bike_ok_miles: Math.round(ok),
    bike_ok_miles_night: Math.round(okNight),
    ok_separated_pct: pct(sep.ok / ok),
    painted_ok_pct: pct(paint.ok / paint.mi),
    walk_block_min_pct: Math.floor(walkMin / 10),
    walk_corners: scored.length,
    walk_corners_hard: scored.filter((k) => c.walk[k] < OK).length,
    walk_corners_hard_night: scored.filter((k) => night.cw[k] != null && night.cw[k] < OK).length,
    signals: signals.length,
    signals_hard: signals.filter((k) => c.walk[k] < OK).length,
    signals_hard_night: signals.filter((k) => night.cw[k] != null && night.cw[k] < OK).length,
    hardest_signals_19th: hardest.filter((k) => streets(k).has("19TH AVE")).length,
  };
  return figures;
}

/** The date the page's "Data updated" line gives for this map. */
export function comfortRead() {
  const m = json("meta.json");
  return m.data_updated || m.data_read;
}

// The story's frame and its glue. The glue sends each step's state to the frame's map, with the room the words take
// as camera padding: a column on the left on a wide screen, the bottom of the screen on a phone, and the key on top.
// The steps' cards don't scroll past the map: one box of words sits in a fixed place on it and cross-fades from one
// step's words to the next as the map flies to that step's view (Bryan, 2026-12-07: "Scrolling boxes are weird. Have
// them cross fade while map transitions"). Each step is still a stretch of scroll, and Scrollama says which is read.
// The board draws the same story in a doc with content/transportation/safer-streets-whitepaper/components/map-story.mjs.
const GLUE = `<script>
(function () {
  var phone = function () { return window.matchMedia("(max-width: 760px)").matches; };
  document.querySelectorAll('.sm-story[data-story="comfort"]').forEach(function (box) {
    var slot = box.querySelector(".cf-story-stage"), steps = [].slice.call(box.querySelectorAll(".sm-step"));
    var frame = null, ready = false, active = 0;
    // The words box: each step's words stacked in one grid cell, so the box keeps the tallest step's height.
    var words = document.createElement("div"), textBox = document.createElement("div");
    words.className = "cf-words";
    textBox.className = "cf-texts";
    textBox.setAttribute("aria-live", "polite");
    words.appendChild(textBox);
    var texts = steps.map(function (s) {
      var t = document.createElement("div");
      t.className = "cf-text";
      t.setAttribute("aria-hidden", "true");
      t.innerHTML = s.querySelector(".sm-step-card").innerHTML;
      textBox.appendChild(t);
      return t;
    });
    // Previous, next and Exit, for readers who'd rather click than scroll (Bryan, 2026-12-07: "So people that prefer
    // to navigate by clicking can do that too? Exit takes you to right after the story").
    var nav = document.createElement("div");
    nav.className = "cf-nav";
    nav.innerHTML = '<button type="button" class="cf-prev" aria-label="Previous step">\u2190</button><button type="button" class="cf-next" aria-label="Next step">\u2192</button><span class="cf-count"></span><a href="#" class="cf-exit" aria-label="Exit the story, to the text after it">Exit</a>';
    words.appendChild(nav);
    var prevB = nav.querySelector(".cf-prev"), nextB = nav.querySelector(".cf-next"), countE = nav.querySelector(".cf-count"), want = -1;
    var smooth = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"; };
    function go(i) { if (i < 0 || i >= steps.length) return; want = i; rest = i; window.scrollBy({ top: steps[i].getBoundingClientRect().top, behavior: smooth() }); }
    prevB.addEventListener("click", function () { go((want >= 0 ? want : active) - 1); });
    nextB.addEventListener("click", function () { go((want >= 0 ? want : active) + 1); });
    nav.querySelector(".cf-exit").addEventListener("click", function (e) {
      e.preventDefault();
      var after = box.nextElementSibling;
      while (after && !after.getClientRects().length) after = after.nextElementSibling;
      window.scrollBy({ top: after ? after.getBoundingClientRect().top : box.getBoundingClientRect().bottom, behavior: smooth() });
    });
    var rest = -1;
    function navAt(i) { want = -1; prevB.hidden = i === 0; nextB.hidden = i === steps.length - 1; countE.textContent = (i + 1) + " of " + steps.length; }
    navAt(0);
    slot.parentNode.appendChild(words);
    box.classList.add("cf-fade");
    // On a phone the words sit at the foot of the screen, so the map keeps everything above them: their height plus
    // the 16px under them and a little air, rather than a fixed share that leaves a short step's map small.
    function pad(i) {
      var W = window.innerWidth, H = window.innerHeight, ch = words.getBoundingClientRect().height || H * 0.3;
      return phone() ? { top: 76, right: 12, bottom: Math.round(Math.min(H * 0.5, ch + 28)), left: 12 }
        : { top: 80, right: 24, bottom: 30, left: Math.max(16, W / 2 - 640) + 370 };
    }
    function send(i, duration) {
      if (!ready) return;
      var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      frame.contentWindow.postMessage({ type: "sfworks:comfort-state", state: JSON.parse(steps[i].getAttribute("data-state")), pad: pad(i), duration: still ? 0 : duration }, location.origin);
    }
    function make() {
      if (frame) return;
      frame = document.createElement("iframe");
      frame.src = box.getAttribute("data-comfort");
      frame.title = "Map of how comfortable streets feel, set by the step being read";
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
      slot.appendChild(frame);
    }
    window.addEventListener("message", function (e) {
      if (!frame || e.source !== frame.contentWindow || !e.data) return;
      if (e.data.type === "sfworks:comfort-ready") { ready = true; send(active, 0); }
      // Once a step's map has drawn (for a screenshot to wait on).
      if (e.data.type === "sfworks:comfort-idle") { box.sfShown = e.data.n; window.__ready = 2; }
    });
    function enter(i) {
      active = i;
      navAt(i);
      steps.forEach(function (s, k) { s.classList.toggle("is-active", k === i); });
      texts.forEach(function (t, k) { t.classList.toggle("is-on", k === i); t.setAttribute("aria-hidden", k === i ? "false" : "true"); });
      send(i, 1400);
    }
    box.sfStep = enter;
    steps[0].classList.add("is-active");
    texts[0].classList.add("is-on");   // the first step's words show before the reader reaches its line
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) make(); }, { rootMargin: "100% 0px" }).observe(box);
    else make();
    if (!window.scrollama) { enter(0); return; }
    // A step takes over as it crosses the middle of the screen, once the scroll has rested on it (Bryan, 2026-12-07:
    // "Scrolling past a section is too easy"). The page snaps to each step's start, and a reader's fling moves one
    // step: a scroll that rests more than one step from the last rest goes back to the next step's start.
    var scroller = scrollama(), settle = 0, flung = false, endT = 0;
    scroller.setup({ step: steps, offset: 0.5 }).onStepEnter(function (r) { clearTimeout(settle); settle = setTimeout(function () { enter(r.index); }, 180); });
    document.documentElement.classList.add("cf-snap");
    var under = function () { var y = window.innerHeight / 2; for (var k = 0; k < steps.length; k++) { var r = steps[k].getBoundingClientRect(); if (r.top <= y && r.bottom > y) return k; } return -1; };
    var onRest = function () {
      var at = under(), mine = flung;
      flung = false;
      if (mine && at >= 0 && rest >= 0 && Math.abs(at - rest) > 1) {
        var to = rest + (at > rest ? 1 : -1);
        window.scrollBy({ top: steps[to].getBoundingClientRect().top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        rest = to;
        return;
      }
      rest = at;
    };
    ["wheel", "touchmove", "keydown"].forEach(function (k) { window.addEventListener(k, function () { flung = true; }, { passive: true }); });
    if ("onscrollend" in window) window.addEventListener("scrollend", onRest);
    else window.addEventListener("scroll", function () { clearTimeout(endT); endT = setTimeout(onRest, 150); }, { passive: true });
    rest = under();
    var rz = null;
    window.addEventListener("resize", function () { scroller.resize(); clearTimeout(rz); rz = setTimeout(function () { send(active, 0); }, 200); });
  });
})();
</script>`;

const CSS = `<style>
.cf-story-stage { position: absolute; inset: 0; }
.cf-story-stage iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
.cf-fade .sm-step-card { visibility: hidden; }
html.cf-snap { scroll-snap-type: y proximity; }
.cf-fade .sm-step, .cf-fade .sm-step:first-child { min-height: 175vh; min-height: 175dvh; scroll-snap-align: start; scroll-snap-stop: always; }
.cf-words { position: absolute; z-index: 2; left: max(16px, calc(50vw - 640px)); top: 50%; transform: translateY(-50%); width: 340px; max-width: calc(100vw - 32px); box-sizing: border-box; display: grid; padding: 14px 16px; border: 1px solid var(--seq-3, #4b6584); border-radius: 8px; background: #fff; box-shadow: 0 2px 14px rgba(20,30,40,0.16); }
.cf-words { display: block; }
.cf-texts { display: grid; }
.cf-nav { display: flex; align-items: center; gap: 6px; margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--rule, #e3e7ec); font-size: 0.85rem; }
.cf-nav button { font: inherit; line-height: 1; padding: 5px 10px; border: 1px solid var(--seq-3, #4b6584); border-radius: 6px; background: #fff; color: inherit; cursor: pointer; }
.cf-nav button:hover { background: #eef1f4; }
.cf-nav button[hidden] { display: inline-block; visibility: hidden; }
.cf-nav .cf-count { color: #5b6b7c; }
.cf-nav a { margin-left: auto; }
.cf-text { grid-area: 1 / 1; opacity: 0; visibility: hidden; transition: opacity 350ms ease, visibility 0s linear 350ms; }
.cf-text.is-on { opacity: 1; visibility: visible; transition: opacity 350ms ease, visibility 0s; }
.cf-text p { margin: 0 0 8px; }
.cf-text p:last-child { margin: 0; }
@media (max-width: 760px) { .cf-words { left: 12px; right: 12px; top: auto; bottom: 16px; transform: none; width: auto; max-width: none; font-size: 0.92rem; padding: 10px 12px; } }
@media (prefers-reduced-motion: reduce) { .cf-text, .cf-text.is-on { transition: none; } }
</style>
<noscript><style>.sm-step-card > * { opacity: 1; }</style></noscript>`;

/** The registry entry src/safety-map/story.mjs reads. */
export const MAP = {
  attrs: ` data-comfort="${BASE}${TOOL_PATH}?story"`,
  stage: `<div class="cf-story-stage"></div>`,
  eachBlock: true,
  figures: comfortFigures,
  read: comfortRead,
  head: CSS,
  scripts: () => GLUE,
};
