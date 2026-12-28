// The map story block for a site markdown page: the Street Safety map pinned beside the text, stepping from one
// state to the next as the reader scrolls (Bryan, 2026-11-19: "the same map component in the draft dashboard can be
// embedded in an article in a way where all of the settings in the map can transition from one configuration to
// another to tell a story").
//
//   <MapStory map="street-safety">
//   <MapStep state={{"view": "injuries", "hin": ["2024"]}}>
//
//   One or two sentences of markdown for this step.
//
//   </MapStep>
//   ...
//   </MapStory>
//
// A step's text may print a figure the map's own data computes as {{ map.<key> }}, or a difference of two as
// {{ map.<a> - map.<b> }}, from map.json's meta.figures (another map's from its own data, MAPS below), so a refresh that moves the data moves the sentence with it
// rather than leaving a typed number behind (the refresh of 2026-11-30 failed on one). A key map.json lacks stops the
// build, naming the page.
//
// Each step is markdown plus a state object (src/safety-map/state.js); a step's state is laid over the defaults, not
// over the step before, so scrolling back up lands on exactly the same map. Scrollama fires each step as it crosses
// the middle of the screen, and the map's setState does the camera flight and the layer fades. A reader without
// JavaScript or WebGL still reads every step.
//
// The map fills the screen, pinned, and the steps scroll over it in narrow cards (Bryan, 2026-11-19: "Both the story
// and the dashboard have the map take up more of the overall space"): a column on the left on a wide screen, the
// bottom of the screen on a phone, with a full screen of map between one card and the next. The key and its headline
// sit bottom-left on a wide screen, the corner chart bottom-right, and a step may set the chart with `chart: {id}`.
//
// Each map is an entry in MAPS: the Street Safety map here, the Muni map from src/muni-story.mjs, and the Walking and
// Biking Comfort Map (src/comfort-map/story.mjs) and the Safe and Convenient Trips map (src/convenience-map/story.mjs),
// each of which frames the full map and sets its state per step. An entry gives its figures,
// its stage, the attributes its block carries, and the head and scripts a page with it needs once (storyAssets()).
//
// A page with several blocks of one map builds that map once. The first block holds the stage and the later blocks
// an empty frame; as the reader scrolls, the stage moves into the block on screen and shows its step. Five maps on
// the HIN story held 242 MB in headless Chrome against 61 MB for one (the Street Safety map review, 2026-11-19).

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { marked } from "marked";
import { esc } from "../html.mjs";
import { codeLine, STORY_TOOLS } from "../tool-code.mjs";
import { BOXES, markBeats, splitThen, beatStops } from "./frame-story.mjs";
import { flowStoryGlue, FLOW_STORY_CSS } from "./flow-story.mjs";
import { stripDescriptions } from "../story-descriptions.mjs";
import { WHOLE_BOX_JS } from "../story-whole-box.mjs";
import { openMapLink, stepHrefs, OPEN_MAP_CSS, OPEN_MAP_JS } from "../open-map-link.mjs";
import { MAP_HEAD } from "../maplibre.mjs";
import { SCRIPT, CSS as MAP_CSS, KIT_HEAD, SCROLLAMA, DATA_URL, CRASHES_URL, CHART_SCRIPT, inlineData, dataMeta } from "./index.mjs";
import { STORY as MUNI } from "../muni-story.mjs";
import { MAP as COMFORT } from "../comfort-map/story.mjs";
import { MAP as CONVENIENCE } from "../convenience-map/story.mjs";
import { MAP as CROWDING } from "../muni-crowded-trips.mjs";
import { MAP as WAIT_SIM } from "../wait-sim.mjs";
import * as traffic from "../traffic-map/story.mjs";

const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
// The maps a story may name. Each gives the figures its steps may print, the date its data was read, its stage (the
// map and whatever sits on it, drawn once a page), the attributes its block carries, and what a page with it carries
// once: its head and its scripts. Every map shares the step cards (STORY_CSS), MapLibre with sfMap, and Scrollama.
const SAFETY_STAGE = `<div class="sm-story-stage"><div class="sm-story-map"></div>` +
  `<div class="sm-ov sm-legend"><div class="sm-key sm-story-key"></div></div>` +
  `<div class="sm-ov sm-chart" data-chart hidden><div class="sm-chart-slot"></div></div><div class="sm-ov sm-cardslot sm-story-card"></div></div>`;
// The Street Safety map in a frame, as the board draws it, for a story whose cards have beats: the inline stage's
// scrolling cards have no beats.
// The full Street Safety map's address for a story step's state (the Open Interactive Map button,
// src/open-map-link.mjs): /transportation/street-safety/ with the state as the map writes it in its address
// (state.js toHash, which the page reads on load). The story frame's own keys stay out: its controls, pointer (click,
// hover), marks (mark, callout), speed and red light cameras, and its words box.
const SAFETY_STATE = (() => { const ctx = {}; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(import.meta.dirname, "state.js"), "utf8"), ctx); return ctx.SafetyMapState; })();
const STORY_ONLY = ["box", "controls", "click", "hover", "mark", "callout", "cameras"];
export function safetyHref(st) {
  const s = Object.assign({}, st);
  STORY_ONLY.forEach((k) => delete s[k]);
  return "/transportation/street-safety/" + SAFETY_STATE.toHash(s);
}
const SAFETY_FRAME = {
  attrs: ` data-sm-frame="${BASE}/embed/street-safety/story/?story=1&flow"`, stage: `<div class="sm-story-framed"></div>`, eachBlock: true, flow: true,
  figures: () => dataMeta().figures, read: () => dataMeta().read, toolHref: safetyHref,
  head: `${FLOW_STORY_CSS}<style>
.sm-story-framed { position: absolute; inset: 0; }
.sm-story-framed iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
</style><noscript><style>.sm-step-card > * { opacity: 1; }</style></noscript>`,
  scripts: () => flowStoryGlue({ story: "street-safety-frame", stage: ".sm-story-framed", src: "data-sm-frame", title: "Map of street injuries, set by the step being read",
    state: "sfworks:sm-state", ready: "sfworks:sm-ready", idle: "sfworks:sm-idle" }),
};
const MAPS = {
  "street-safety-frame": SAFETY_FRAME,
  "street-safety": {
    figures: () => dataMeta().figures, read: () => dataMeta().read, stage: SAFETY_STAGE, toolHref: safetyHref,
    attrs: ` data-data="${DATA_URL}" data-crashes="${CRASHES_URL}"`,
    head: `${KIT_HEAD}\n${MAP_CSS}`, scripts: () => `${inlineData()}\n${SCRIPT}\n${CHART_SCRIPT}\n${STORY_SCRIPT}`,
  },
  muni: MUNI,
  comfort: COMFORT,
  convenience: CONVENIENCE,
  // Who Rides Crowded Buses (src/muni-crowded-trips.mjs), the white paper's crowding story.
  crowding: CROWDING,
  // How We Measure Wait Time: a simulated bus stop in place of a map (src/wait-sim.mjs).
  "wait-sim": WAIT_SIM,
  // Rush-Hour Traffic on San Francisco Streets (src/traffic-map/), framed in the scrolling flow format: Part 1.7's story.
  traffic: traffic.MAP,
};

// The index just past the "{...}" or "[...]" that opens at i, skipping brackets inside JSON strings, or -1.
function balanced(s, i) {
  let depth = 0, inStr = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (inStr) { if (c === "\\") j++; else if (c === '"') inStr = false; }
    else if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") { depth--; if (depth === 0) return j + 1; }
  }
  return -1;
}

/** A step's words with each line its own paragraph: a single line break becomes a blank line. */
export const ownLines = (md) => String(md).replace(/([^\n])[ \t]*\n(?=[ \t]*\S)/g, "$1\n\n");

/** The steps of one story's inner text, as [{state, html}]. Throws, naming the page, on a step it cannot read. */
export function parseSteps(inner, owner) {
  inner = stripDescriptions(inner, owner);
  const steps = [];
  let i = 0;
  for (;;) {
    const at = inner.indexOf("<MapStep", i);
    if (at < 0) break;
    const open = inner.indexOf("state={", at);
    if (open < 0 || open > inner.indexOf(">", at)) throw new Error(`${owner}: a <MapStep> has no state={{...}}`);
    const end = balanced(inner, open + "state=".length);
    if (end < 0) throw new Error(`${owner}: a <MapStep> state never closes`);
    let state;
    try {
      state = JSON.parse(inner.slice(open + "state={".length, end - 1));
    } catch (e) {
      throw new Error(`${owner}: a <MapStep> state is not JSON: ${e.message}`);
    }
    if (state.box !== undefined && !BOXES.includes(state.box)) throw new Error(`${owner}: a <MapStep> box "${state.box}" is not one of ${BOXES.join(", ")}`);
    // states={{"2": {...}}}: the map at each of the card's later beats (frame-story.mjs, "Beats").
    let states = null, tagEnd = end;
    const more = /^\s*states=\{/.exec(inner.slice(end));
    if (more) {
      const from = end + more[0].length;
      tagEnd = balanced(inner, from - 1);
      if (tagEnd < 0) throw new Error(`${owner}: a <MapStep> states={...} never closes`);
      try {
        states = JSON.parse(inner.slice(from, tagEnd - 1));
      } catch (e) {
        throw new Error(`${owner}: a <MapStep> states={...} is not JSON: ${e.message}`);
      }
      const bad = Array.isArray(states) ? ["a list"] : Object.keys(states).filter((k) => !/^[1-9]\d?(\.[1-9]\d?)?$/.test(k) || k === "1");
      if (bad.length) throw new Error(`${owner}: a <MapStep> states={...} must name beats from 2 up, or their parts ("1.1") (has ${bad.join(", ")})`);
    }
    const bodyStart = inner.indexOf(">", tagEnd) + 1;
    const close = inner.indexOf("</MapStep>", bodyStart);
    if (close < 0) throw new Error(`${owner}: a <MapStep> never closes`);
    const words = splitThen(inner.slice(bodyStart, close).trim());
    // Every line of a step's words is its own paragraph, as the step doc shows it, not only those a blank line parts:
    // markdown would run a single line break into the paragraph before (Bryan, 2026-12-12: "please keep the paragraphs
    // separate in the textbox instead of jumbling them together. Formatting is important for clarity").
    const step = { state, md: ownLines(words.text) };
    if (states) step.states = states;
    // openMap={false}: this step leaves out the Open Interactive Map button (src/open-map-link.mjs), which every map step
    // has (a stop that covers the map with a slide has none either).
    if (/\sopenMap=\{\s*false\s*\}/.test(inner.slice(at, open) + " " + inner.slice(tagEnd, bodyStart))) step.openMap = false;
    if (words.then !== "fly") step.then = words.then;
    steps.push(step);
    i = close + "</MapStep>".length;
  }
  if (!steps.length) throw new Error(`${owner}: a <MapStory> has no <MapStep>`);
  return steps;
}

/** A card's beats as its words name them, { max, after: { beat: seconds } }, as frame-story.mjs's wrapBeats reads them in the page. */
export function beatMarks(html) {
  const marks = { max: 1, after: {} };
  for (const m of markBeats(html).matchAll(/<i class="beat-mark" data-beat="(\d+)"(?: data-after="([\d.]+)")?/g)) {
    marks.max = Math.max(marks.max, Number(m[1]));
    if (m[2]) marks.after[m[1]] = Number(m[2]);
  }
  return marks;
}

/** One parsed step's stops, [{ state, after }]: the card, then each beat. */
export const stopsOf = (step) => beatStops(step.state, step.states, beatMarks(marked.parse(step.md)));

/** A step's links open in a new tab, so a reader checking a source keeps their place in the story. */
export const newTab = (html) => html.replace(/<a href="([^"]*)"(?![^>]*\btarget=)/g, '<a href="$1" target="_blank" rel="noopener"');

const FIGURE = /\{\{\s*map\.(\w+)(?:\s*-\s*map\.(\w+))?\s*\}\}/g;

/** `md` with each {{ map.<key> }} (or {{ map.<a> - map.<b> }}) replaced by that figure from `figures`, en-US grouped. */
export function fillFigures(md, figures, owner) {
  return md.replace(FIGURE, (_, a, b) => {
    for (const k of [a, b]) {
      if (k !== undefined && typeof figures[k] !== "number") throw new Error(`${owner}: {{ map.${k} }} names no figure the map's data gives`);
    }
    return (b === undefined ? figures[a] : figures[a] - figures[b]).toLocaleString("en-US");
  });
}

const STORY = /^<MapStory\s+map="([\w-]+)"([^\n]*?)\s*>[ \t]*\n([\s\S]*?)^<\/MapStory>[ \t]*$/gm;

/**
 * Replace every <MapStory> in `text` with its block, one line of HTML so markdown leaves it alone. Returns the text,
 * how many stories it drew, and the maps they name (the page then carries each map's scripts once, storyAssets).
 */
export function mapStories(text, owner) {
  text = stripDescriptions(text, owner);
  let n = 0;
  const staged = new Set();
  const out = text.replace(STORY, (_, named, _attrs, inner) => {
    const name = named === "street-safety" && parseSteps(inner, owner).some((s) => stopsOf(s).length > 1) ? "street-safety-frame" : named;
    const m = MAPS[name];
    if (!m) throw new Error(`${owner}: <MapStory map="${name}"> names no map (known: ${Object.keys(MAPS).join(", ")})`);
    n++;
    const figures = m.figures();
    const links = [];
    const steps = parseSteps(inner, owner).map((s, k) => {
      if (!m.flow && Object.keys(s.states || {}).some((key) => key.includes("."))) throw new Error(`${owner}: a <MapStep> states={...} has a timed part ("1.1"), which only a story whose words scroll over its map runs`);
      if (m.check) stopsOf(s).forEach((b) => m.check(b.state, owner));
      const rows = m.toolHref ? stepHrefs(stopsOf(s), s.openMap === false ? null : (st) => (st.slide ? null : m.toolHref(st, owner)), m.compactOpenMap) : null;
      if (rows) links.push(...rows);
      const hrefs = rows ? ` data-map-hrefs="${esc(JSON.stringify(rows))}"` : "";
      return `<div class="sm-step" data-step="${k}" data-state="${esc(JSON.stringify(s.state))}"${s.states ? ` data-states="${esc(JSON.stringify(s.states))}"` : ""}${s.then ? ` data-then="${s.then}"` : ""}${hrefs}><div class="sm-step-card">${newTab(markBeats(marked.parse(fillFigures(s.md, figures, owner))))}</div></div>`;
    });
    // The first block of each map carries the stage; later blocks an empty frame. A map that frames its own page
    // (eachBlock) gives every block its own stage, since moving a frame reloads it.
    const stage = staged.has(name) && !m.eachBlock ? "" : m.stage;
    // The map's code, once a page, under its first block.
    const code = staged.has(name) ? "" : codeLine(STORY_TOOLS[name]);
    staged.add(name);
    // The Open Interactive Map button (src/open-map-link.mjs), on the first stop that has an address.
    const first = links.find((r) => r[1]);
    const button = m.toolHref ? openMapLink(first ? first[1] : null, first && first[2]) : "";
    return `<div class="sm-story" data-story="${name}"${m.attrs}><div class="sm-story-graphic sm-stage">${stage}${button}</div>` +
      `<div class="sm-story-steps">${steps.join("")}</div><button type="button" class="sm-replay" hidden>Replay the analysis</button></div>${code}`.replace(/\n+/g, " ");
  });
  // The page's own prose may print the same figures outside the blocks (a finding above the first one), when every
  // block on the page reads one map, so the figure is unambiguous. Anything left unfilled stops the build.
  let filled = out;
  if (staged.size === 1) filled = fillFigures(filled, MAPS[[...staged][0]].figures(), owner);
  if (n && FIGURE.test(filled)) throw new Error(`${owner}: a {{ map.<key> }} outside a <MapStory> on a page with more than one map`);
  FIGURE.lastIndex = 0;
  return { text: filled, stories: n, maps: [...staged] };
}

const STORY_CSS = `<style>
html:has(.sm-story) { overflow-x: clip; }
.sm-story { position: relative; width: 100vw; margin: 24px 0 24px calc(50% - 50vw); }
.sm-story-graphic { position: sticky; top: 0; height: 100vh; height: 100dvh; z-index: 0; }
/* A block's frame waits in a calm grey until the page's one map moves into it. */
.sm-story-graphic { background: var(--raised, #f4f6f8); }
.sm-story-stage, .sm-story-map { position: absolute; inset: 0; }
.sm-story-map .sm-canvas { height: 100%; border-radius: 0; }
.sm-story-steps { position: relative; z-index: 5; margin-top: -100vh; margin-top: -100dvh; padding: 20vh 0 60vh; pointer-events: none; }
.sm-step { min-height: 100vh; display: flex; align-items: center; padding: 0 0 0 max(16px, calc(50vw - 640px)); }
.sm-step:first-child { min-height: 70vh; }
.sm-step-card { pointer-events: auto; width: 340px; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 14px 16px; border: 1px solid var(--rule); border-radius: 8px; background: #fff; box-shadow: 0 2px 14px rgba(20,30,40,0.16); }
/* A step that isn't active fades its text, never its box, so the map and key never show through behind the words. */
.sm-step-card > * { opacity: 0.55; transition: opacity 300ms; }
.sm-step.is-active .sm-step-card { border-color: var(--seq-3); }
.sm-step.is-active .sm-step-card > * { opacity: 1; }
.sm-step-card p { margin: 0 0 8px; }
.sm-step-card p:last-child { margin: 0; }
.sm-story .sm-legend { left: auto; right: 10px; bottom: auto; top: 10px; margin-right: 84px; max-width: 300px; }
.sm-story-graphic:has(.sm-cardslot:not(:empty)) .sm-legend { display: none; }
@media (max-width: 760px) {
  .sm-story-steps { padding: 30vh 0 40vh; }
  .sm-step { min-height: 100vh; align-items: flex-end; padding: 0 12px 16px; }
  .sm-step-card { width: 100%; max-width: none; font-size: 0.92rem; padding: 10px 12px; }
  .sm-story .sm-legend { left: 6px; right: auto; top: 6px; bottom: auto; margin-right: 0; max-width: calc(56% - 8px); }
  .sm-story .sm-legend { padding: 4px 6px; }
  .sm-story .sm-legend .sm-key { font-size: 0.7rem; gap: 0 8px; }
  .sm-story .sm-legend .sm-key img { width: 14px; height: 14px; }
  .sm-story .sm-chart { top: 44px; bottom: auto; right: 6px; width: calc(44% - 4px); }
  .sm-story .sm-cardslot { max-height: 45%; }
  /* On a phone the key and the chart ride in the step's card, under its words, so nothing sits on the map. */
  .sm-story .sm-step-card > .sm-ov { position: relative; inset: auto; width: auto; max-width: none; margin: 8px 0 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; }
  .sm-story .sm-step-card > .sm-chart { max-height: 120px; overflow-y: auto; }
}
@media (prefers-reduced-motion: reduce) { .sm-step-card > * { transition: none; } }
/* A story that collapses (frame-story.mjs) leaves a small still of its map and a button to open it again. */
.sm-replay { display: none; font: 600 1rem/1 "Public Sans", system-ui, sans-serif; min-height: 44px; padding: 0 22px; border-radius: 10px; border: 0; background: var(--btn, #2f7d76); color: #fff; cursor: pointer; }
.sm-replay:hover { background: var(--btn-dark, #256660); }
.sm-story.fs-collapsed { display: flex; align-items: center; gap: 16px; width: auto; margin: 24px 0; }
.sm-story.fs-collapsed > .sm-story-steps, .sm-story.fs-collapsed .fs-words { display: none; }
.sm-story.fs-collapsed > .sm-story-graphic { position: relative; flex: none; overflow: hidden; border: 1px solid #b9c2cc; border-radius: 8px; cursor: pointer; }
.sm-story.fs-collapsed > .sm-replay { display: block; }
</style>
<noscript><style>
/* Without scripts there is no map to scroll over: drop the empty stage and read the cards as text at full contrast. */
.sm-story { width: auto; margin: 16px 0; }
.sm-story-graphic { display: none; }
.sm-story-steps { margin-top: 0; padding: 0; pointer-events: auto; }
.sm-step, .sm-step:first-child { min-height: 0; display: block; padding: 0 0 12px; }
.sm-step-card { width: auto; max-width: none; box-shadow: none; }
.sm-step-card > * { opacity: 1; }
</style></noscript>`;

const STORY_SCRIPT = `${WHOLE_BOX_JS}<script>
(function () {
  // One map per page for each map name: every block of that map shares it, and its stage (the map, key, chart and
  // card) moves into whichever block's frame fills more of the screen. The steps of all the blocks are one list, so
  // sfStep(i) and the scroll steps count across the whole page.
  var groups = {};
  document.querySelectorAll('[data-story="street-safety"]').forEach(function (box) { (groups[box.getAttribute("data-story")] = groups[box.getAttribute("data-story")] || []).push(box); });
  Object.keys(groups).forEach(function (name) {
    var boxes = groups[name], stage = boxes[0].querySelector(".sm-story-stage"), steps = [], boxOf = [];
    if (!stage) return;
    boxes.forEach(function (b, bi) { b.querySelectorAll(".sm-step").forEach(function (s) { steps.push(s); boxOf.push(bi); }); });
    // On a phone a step's crash card would open under the step cards and hide its own buttons, so a phone leaves the
    // card for the reader to open by tapping a person.
    var phone = window.matchMedia("(max-width: 760px)").matches;
    var stateOf = function (el) { var st = JSON.parse(el.getAttribute("data-state")); delete st.box; if (phone) delete st.crash; return st; };
    var ctl = SafetyMap.create(stage.querySelector(".sm-story-map"), { lib: maplibregl, basemap: sfMap, cards: CrashCards, state: SafetyMapState, routes: window.muniRoutes,
      dataUrl: boxes[0].getAttribute("data-data"), crashesUrl: boxes[0].getAttribute("data-crashes"), initial: stateOf(steps[0]), story: true, cooperative: true,
      cardHost: stage.querySelector(".sm-story-card") });
    SafetyOverlay.attach(ctl, { key: stage.querySelector(".sm-story-key"), chart: stage.querySelector("[data-chart]") });
    // On a phone the key and the corner chart leave the map for the active step's card (the map review's rank 3: the
    // chart covered the city's densest blocks); on a wider screen they stay on the map.
    var legend = stage.querySelector(".sm-legend"), chartBox = stage.querySelector("[data-chart]"), active = 0;
    function dock(i) {
      var host = window.matchMedia("(max-width: 760px)").matches ? steps[i].querySelector(".sm-step-card") : stage;
      if (legend.parentNode === host) return;
      var relay = legend.parentNode === stage || host === stage;
      host.appendChild(legend); host.appendChild(chartBox);
      if (relay) window.dispatchEvent(new Event("resize"));   // the chart lays itself out again at its new width
    }
    var here = 0;
    function moveTo(bi) {
      if (bi === here) return;
      boxes[bi].querySelector(".sm-story-graphic").appendChild(stage);
      here = bi;
      var m = ctl.map && ctl.map();
      if (m) m.resize();
    }
    function enter(i) { moveTo(boxOf[i]); show(i); }
    function show(i) {
      active = i;
      dock(i);
      steps.forEach(function (s, k) { s.classList.toggle("is-active", k === i); });
      ctl.setState(stateOf(steps[i]), { duration: 1400, replace: true });
      if (window.sfOpenMap) {
        window.sfOpenMap(boxes[boxOf[i]], steps[i].getAttribute("data-state"));
        // once the map has drawn the step, the full map's address for exactly what it shows: its state and its camera
        var m = ctl.map(), at = i;
        if (m) m.once("idle", function () {
          if (active !== at) return;
          var s = ctl.getState(), c = m.getCenter();
          s.camera = { center: [+c.lng.toFixed(5), +c.lat.toFixed(5)], zoom: +m.getZoom().toFixed(2), bearing: Math.round(m.getBearing()) };
          window.sfOpenMap(boxes[boxOf[at]], null, SafetyMapState.toHash(s));
        });
      }
      // In a card the chart is short and scrolls, so it opens on the bar the step picked.
      if (chartBox.parentNode !== stage) setTimeout(function () {
        var on = chartBox.querySelector(".sm-hit.on");
        chartBox.scrollTop = on ? Math.max(0, on.getBoundingClientRect().top - chartBox.getBoundingClientRect().top + chartBox.scrollTop - 24) : 0;
      }, 300);
    }
    // Between two blocks both frames can be on screen; the stage goes to the one showing more of itself, so the reader
    // never scrolls into an empty frame. Which step it shows is the whole-box rule's (story-whole-box.mjs): the last
    // step whose words are wholly on screen, so a block's first step takes over once its box is all in.
    function place() {
      var best = here, most = -1, H = window.innerHeight;
      boxes.forEach(function (b, bi) {
        var r = b.querySelector(".sm-story-graphic").getBoundingClientRect(), v = Math.min(r.bottom, H) - Math.max(r.top, 0);
        if (v > most) { most = v; best = bi; }
      });
      if (best !== here && most > 0) moveTo(best);
    }
    var whole = window.sfWholeStep ? window.sfWholeStep(steps, function (i) { place(); show(i); }) : null, raf = 0;
    boxes.forEach(function (b) { b.sfStory = ctl; b.sfStep = function (i) { if (whole) whole.sync(i); enter(i); }; });
    if (boxes.length > 1) window.addEventListener("scroll", function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; place(); }); }, { passive: true });
    window.addEventListener("resize", function () { dock(active); });
    ctl.ready.then(function () { window.__ready = 2; }, function () { window.__ready = 2; });
  });
})();
</script>`;

/** What a page with a Street Safety story carries once: the map library, the kit, Scrollama, the component, and the story's glue. */
export const STORY_HEAD = `${MAPS["street-safety"].head}\n${STORY_CSS}\n${OPEN_MAP_CSS}`;
export const STORY_SCRIPTS = `${MAP_HEAD}\n${SCROLLAMA}\n${OPEN_MAP_JS}\n${MAPS["street-safety"].scripts()}`;

/** What a page with stories of the named maps carries once, and the dates their data was read. */
export function storyAssets(names) {
  const ms = names.map((n) => MAPS[n]);
  return {
    head: `${ms.map((m) => m.head).join("\n")}\n${STORY_CSS}\n${OPEN_MAP_CSS}`,
    // the Open Interactive Map button's script reads each step's addresses before a flow story takes the steps out
    scripts: `${MAP_HEAD}\n${SCROLLAMA}\n${OPEN_MAP_JS}\n${ms.map((m) => m.scripts()).join("\n")}`,
    dates: ms.map((m) => m.read()),
  };
}
