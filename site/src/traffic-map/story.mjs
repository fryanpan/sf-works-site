// Rush-Hour Traffic on San Francisco Streets in a scroll story: <MapStory map="traffic"> on a site markdown page
// (src/safety-map/story.mjs reads the block and lays out the steps). The map is map.js beside this file, drawing the
// full map's data (site/data/side-street-traffic/, written by tools/street-safety/side-street-traffic.py), so a step
// shows what the full map at /transportation/side-street-traffic shows, with no controls to touch.
//
// Bryan, on the Front Page board thread: "make all of these tools ready to use in scrolling articles like where people
// get hurt? ... Most people are here as viewers. And I want to give power users the full power of the tool."
//
// A step's text prints figures from the map's own data as {{ map.<key> }} (figures() below), so a rebuilt map moves the
// sentence with it.

import fs from "node:fs";
import path from "node:path";
import { WHOLE_BOX_JS } from "../story-whole-box.mjs";
import { transformSync } from "esbuild";
import { INJURY_LAYER_JS } from "../map-layers/index.mjs";
import { DATA } from "../travel-maps.mjs";
import { SEQ_KEY_CSS, SEQ_KEY_JS } from "../seq-key.mjs";
import { POINTER_CSS, POINTER_JS } from "../story-pointer.mjs";
import { CALLOUT_CSS, CALLOUT_JS } from "../map-callouts.mjs";
import { flowStoryGlue, FLOW_STORY_CSS } from "../safety-map/flow-story.mjs";

const HERE = import.meta.dirname;
const DATA_DIR = path.join(DATA, "side-street-traffic");
// The browser fetches this from JS, which the base-path rewrite never touches, so it carries the board frame's prefix.
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
export const DATA_URL = `${BASE}/transportation/side-street-traffic/data.json`;
export const DASHBOARD = "/transportation/side-street-traffic/";

const readJSON = (f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8"));

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

// meta.json's numbers as flat keys, "residential.over" as residential_over and an array's items by index.
function flatten(v, pre, out) {
  if (typeof v === "number") out[pre] = v;
  else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, `${pre}_${i}`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) flatten(x, pre ? `${pre}_${slug(k)}` : slug(k), out);
  return out;
}

let cache = null;
/**
 * The figures a step may print: every number in meta.json (side-street-traffic.py's summary, flattened), plus a few
 * counted here from data.json the way the full map counts its key:
 *   residential_over_4        residential blocks with a figure of their own at over 4 cars a minute (p[1] over 240 an hour)
 *   over_on_<street>          a street's residential blocks over 2 a minute ("over_on_laguna_st")
 *   champ_on_<street>         how many of those take their figure from SFCTA's SF-CHAMP model (p[2] 1)
 *   busiest_street_over       the most busy blocks on any one street
 *   residential_over_1_5      residential blocks with a figure of their own over 1.5 cars a minute (p[1] over 90 an hour)
 *   requests_total, requests_not_built   the speed hump requests on the map, and those accepted or not yet reviewed
 *   residential_no_figure     residential blocks with no figure of their own
 *   residential_{over,under}_{injury,request}_pct   the share of busy and of quieter blocks with a figure that had
 *                             someone hurt mid-block, or have a request
 *   injuries_corner_pct       the share of injuries placed on a block that sit at a corner
 * and checks that the blocks a step marks ("mark": "hurt" or "request", which map.js draws from p[3] and req) are the
 * ones meta.json counts.
 */
export function figures() {
  if (cache) return cache;
  const M = readJSON("meta.json"), D = readJSON("data.json");
  const f = flatten(M, "", {});
  // A block with a figure of its own: class 0 or more, and not our model's guess (p[2] 4), as the full map's key counts.
  const own = D.p.filter((p) => p[0] >= 0 && p[2] !== 4);
  // Busy is over 2 a minute (120 an hour) by the block's own figure p[1]; 2 and 4 a minute aren't class boundaries.
  f.residential_over_4 = own.filter((p) => p[1] > 240).length;
  // Over 1.5 a minute (90 an hour), about SFMTA's Slow Streets level: the blocks the story's "over15" step draws
  // (residential, a count, SF-CHAMP or a count along the street, by the block's own figure).
  f.residential_over_1_5 = own.filter((p) => p[1] > 90).length;
  // The speed hump requests the map draws (data.json req, status r[2]: 0 built, 1 accepted, 2 not yet reviewed).
  f.requests_total = D.req.length;
  f.requests_not_built = D.req.filter((r) => r[2] !== 0).length;
  const by = {};
  const champ = {};
  for (const p of own) if (p[1] > 120) {
    const k = slug(D.names[p[6][0]]);
    by[k] = (by[k] || 0) + 1;
    if (p[2] === 1) champ[k] = (champ[k] || 0) + 1;
  }
  for (const [k, n] of Object.entries(by)) { f[`over_on_${k}`] = n; f[`champ_on_${k}`] = champ[k] || 0; }
  f.busiest_street_over = Math.max(...Object.values(by));
  // Shares a step prints beside its counts, so a count reads against the blocks it's out of and against the quieter
  // residential blocks that have a figure.
  const R = M.residential, pc = (a, b) => Math.round((100 * a) / b);
  f.residential_no_figure = R.blocks - R.with_figure;
  f.residential_over_injury_pct = pc(R.over_with_injury, R.over);
  f.residential_under_injury_pct = pc(R.under_with_injury, R.under_with_figure);
  f.residential_over_request_pct = pc(R.over_with_request, R.over);
  f.residential_under_request_pct = pc(R.under_with_request, R.under_with_figure);
  f.injuries_corner_pct = pc(M.injuries.at_corners, M.injuries.placed_on_a_block);
  // The marks map.js draws must be the summary's counts, or the map and the sentence beside it disagree.
  const asked = new Set(D.req.map((r) => r[5]).filter((k) => k >= 0));
  const busyIdx = D.p.map((p, i) => [p, i]).filter(([p]) => p[0] >= 0 && p[1] > 120 && p[2] !== 4);
  if (busyIdx.filter(([p]) => p[3] > 0).length !== M.residential.over_with_injury) throw new Error("side-street-traffic: busy blocks hurt mid-block differ from meta.json's over_with_injury");
  if (busyIdx.filter(([, i]) => asked.has(i)).length !== M.residential.over_with_request) throw new Error("side-street-traffic: busy blocks with a request differ from meta.json's over_with_request");
  // The two the build checks against the totals: the key's count must be the summary's.
  if (own.filter((p) => p[1] > 120).length !== M.residential.over) throw new Error("side-street-traffic: data.json's busy blocks differ from meta.json's residential.over");
  cache = f;
  return f;
}

/** The date the map's data was read, the one the page's "Data updated" line gives. */
export const read = () => readJSON("meta.json").data_updated;

/** The stage of the first block: the map, and its key (on the map on a wide screen, in the step's card on a phone). */
export const STAGE = `<div class="sm-story-stage"><div class="sm-story-map"><div class="tm-map"></div></div><div class="tm-key" aria-hidden="true"></div></div>`;

export const CSS = `<style>
/* MapLibre makes its container position: relative, so the map goes in a child that fills the stage. */
/* The key moves from card to card on a phone; without this the browser shifts the page to keep its anchor still. */
.sm-story[data-story="traffic"] { overflow-anchor: none; }
.tm-map { height: 100%; background: var(--raised, #f4f6f8); }
.tm-key { position: absolute; top: 10px; right: 10px; z-index: 2; max-width: 250px; padding: 8px 10px; font-size: 12px; line-height: 1.35;
  background: rgba(255,255,255,0.94); border: 1px solid var(--rule); border-radius: 6px; box-shadow: 0 1px 6px rgba(20,30,40,0.12); }
.tm-key p { margin: 0 0 4px; }
.tm-key .tm-key-h { font-weight: 700; }
.tm-key .tm-key-sub { margin: 0 0 6px; padding: 0 0 5px; border-bottom: 1px solid var(--rule); color: var(--ink, #1f2933); }
.tm-key ul { list-style: none; margin: 0 0 4px; padding: 0; display: flex; flex-wrap: wrap; gap: 2px 10px; }
.tm-key li { display: flex; align-items: center; gap: 5px; }
.tm-seq { margin: 0 0 6px; min-width: 200px; }
.tm-dots i { width: 9px; height: 9px; border-radius: 50%; box-sizing: content-box; }
.tm-key-n { color: var(--muted); }
.tm-key-n i { display: inline-block; vertical-align: middle; margin: 0 4px 0 0; }
.tm-dash { width: 18px; height: 4px; background: repeating-linear-gradient(90deg, #6a51a3 0 5px, transparent 5px 8px); }
.tm-sw { width: 18px; height: 4px; }
.tm-halo { width: 18px; height: 8px; border-radius: 4px; background: #c5cce6; }
.tm-key p:last-child, .tm-key ul:last-child { margin-bottom: 0; }
/* the full map's Street type boxes, drawn (not live) for a step whose pointer clicks them */
.tm-key .tm-types-h { margin-top: 6px; }
.tm-key ul.tm-types { display: block; }
.tm-key .tm-types li { padding: 1px 0; }
.tm-box { width: 11px; height: 11px; box-sizing: border-box; border: 1.5px solid #5b6570; border-radius: 2px; background: #fff; position: relative; }
.tm-box.on { background: #2f7d76; border-color: #2f7d76; }
.tm-box.on::after { content: ""; position: absolute; left: 3px; top: 0px; width: 3px; height: 6px; border: solid #fff; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
@media (max-width: 760px) {
  /* On a phone the key rides in the step's card, under its words, so nothing sits on the map. */
  .sm-story .sm-step-card > .tm-key { position: relative; inset: auto; max-width: none; margin: 8px 0 0; padding: 6px 0 0; border: 0; border-top: 1px solid var(--rule);
    border-radius: 0; box-shadow: none; background: transparent; font-size: 11.5px; }
}
</style>`;

// The component, whitespace and comments taken out, as the Street Safety map's is.
const COMPONENT = transformSync(fs.readFileSync(path.join(HERE, "map.js"), "utf8"), { minifyWhitespace: true, legalComments: "none" }).code;

const GLUE = `${WHOLE_BOX_JS}<script>
(function () {
  // One map for every traffic block on the page; the stage moves into whichever block is being read, and the steps
  // of every block are one list.
  var boxes = [].slice.call(document.querySelectorAll('[data-story="traffic"]'));
  if (!boxes.length) return;
  var stage = boxes[0].querySelector(".sm-story-stage");
  if (!stage || !window.TrafficMap) return;
  var steps = [], boxOf = [];
  boxes.forEach(function (b, bi) { b.querySelectorAll(".sm-step").forEach(function (s) { steps.push(s); boxOf.push(bi); }); });
  var keyEl = stage.querySelector(".tm-key"), here = 0, active = 0;
  var stateOf = function (el) { return JSON.parse(el.getAttribute("data-state")); };
  var ctl = TrafficMap.create(stage.querySelector(".tm-map"), { dataUrl: boxes[0].getAttribute("data-data"), initial: stateOf(steps[0]), key: keyEl });
  function dock(i) {
    var host = window.matchMedia("(max-width: 760px)").matches ? steps[i].querySelector(".sm-step-card") : stage;
    if (keyEl.parentNode !== host) host.appendChild(keyEl);
  }
  function moveTo(bi) {
    if (bi === here) return;
    boxes[bi].querySelector(".sm-story-graphic").appendChild(stage);
    here = bi;
    var m = ctl.map();
    if (m) m.resize();
  }
  function enter(i) {
    moveTo(boxOf[i]);
    active = i;
    dock(i);
    steps.forEach(function (s, k) { s.classList.toggle("is-active", k === i); });
    stage.removeAttribute("data-clicked");
    ctl.show(stateOf(steps[i]), { duration: 1400 }).then(function () { if (active === i) stage.setAttribute("data-clicked", (stateOf(steps[i]).clicks || []).length); });
  }
  boxes.forEach(function (b) { b.sfStory = ctl; b.sfStep = function (i) { if (whole) whole.sync(i); enter(i); }; });
  ctl.ready.then(function () { window.__ready = 2; }, function () { window.__ready = 2; });
  // a step takes over once its whole words box is on screen (story-whole-box.mjs)
  enter(0);
  var whole = window.sfWholeStep ? window.sfWholeStep(steps, enter) : null;
  window.addEventListener("resize", function () { dock(active); });
})();
</script>`;

/** The board copy can't fetch, so its data rides inline; sf-works.org fetches data.json beside the full map. */
function inlineData() {
  if (!BASE) return "";
  return `<script>window.__tmInline=${fs.readFileSync(path.join(DATA_DIR, "data.json"), "utf8").replace(/<\/(script)/gi, "<\\/$1")};</script>`;
}

/** What a page with a traffic story carries once, besides the map library and Scrollama, which every story shares. */
export const HEAD = `${SEQ_KEY_CSS}\n${POINTER_CSS}\n${CALLOUT_CSS}\n${CSS}`;
/** What the story frame (src/pages/embed-side-street-traffic-story.mjs) carries: the map, its key, the pointer and labels. */
export const frameScripts = () => `${inlineData()}\n${INJURY_LAYER_JS}\n${SEQ_KEY_JS}\n${POINTER_JS}\n${CALLOUT_JS}\n<script>${COMPONENT.replace(/<\/(script)/gi, "<\\/$1")}</script>`;

// ---- The story as the white paper runs it -----------------------------------------------------------------------
//
// Part 1.7, Through-Traffic on Residential Streets, carries this map's story in its article (Bryan, 2026-12-13: "This
// was meant to be integrated into this article like all other sections"), in the scrolling flow format every Part 1
// story uses (2026-12-11: "get all stories into the new scrolling text box format"): the words scroll over the map,
// which is the story frame below, framed, taking each step's state by postMessage. The board's <MapStory
// map="traffic"> (content/transportation/safer-streets-whitepaper/components/map-story.mjs) frames the same page.
export const FRAME_PATH = "/embed/side-street-traffic/story/";
export const MESSAGES = { state: "sfworks:tm-state", ready: "sfworks:tm-ready", idle: "sfworks:tm-idle" };

/**
 * The full map's address for a story step's state (the Open Interactive Map button, src/open-map-link.mjs), in the
 * keys the full map reads from its address (side-street-traffic.py's page, writeUrl()): min (the lowest class shown:
 * a step's "over15" focus is its 1.5 a minute boundary), type (street types), show (Traffic Counts sources), district
 * or hood (the Region), req (the full map shows every request status unless told otherwise, a story none unless
 * `requests`), inj, and v (lng,lat,zoom). A step's state already holds what its clicks lead to. What the full map has
 * no control for stays out: the busy focus at 2 or 4 a minute (not a class boundary), and the story's marks (mark,
 * street, labels).
 */
export function trafficHref(st) {
  return DASHBOARD + trafficQuery(st, st.camera);
}

/**
 * trafficHref's query ("?..." or ""), with the camera `cam` ({ center: [lng, lat], zoom }): also run in the story's
 * frame (src/pages/embed-side-street-traffic-story.mjs), which sends it with the camera the map has drawn, so the
 * button opens the full map on exactly that view. Self-contained, as the frame takes its source.
 */
export function trafficQuery(st, cam) {
  // A sources step's blocks as the full map's Traffic Counts boxes (its ?show=, GKEY in side-street-traffic.py's
  // page): the three count sources, then SF-CHAMP, then our two estimates.
  const SHOW = { counts: "sfmta,slow,telraam", champ: "sfmta,slow,telraam,champ", ours: "sfmta,slow,telraam,champ,along,model" };
  const q = [];
  if (st.focus === "over15") q.push(["min", "1.5"]);
  if (Array.isArray(st.types) && st.types.length < 4) q.push(["type", st.types.join(",") || "none"]);
  if (SHOW[st.sources]) q.push(["show", SHOW[st.sources]]);
  const d = /^District (\d+)$/.exec(st.area || "");
  if (d) q.push(["district", d[1]]);
  else if (st.area) q.push(["hood", String(st.area).replace(/ /g, "_")]);
  if (!st.requests) q.push(["req", "none"]);
  if (st.injuries) q.push(["inj", "1"]);
  if (cam && cam.center) q.push(["v", (+cam.center[0]).toFixed(4) + "," + (+cam.center[1]).toFixed(4) + "," + (+cam.zoom).toFixed(2)]);
  const qs = q.map(([k, v]) => k + "=" + encodeURIComponent(v).replace(/%2C/g, ",")).join("&");
  return qs ? "?" + qs : "";
}

export const MAP = {
  attrs: ` data-tm-frame="${BASE}${FRAME_PATH}?story=1&flow"`, stage: `<div class="tm-story-framed"></div>`, eachBlock: true, flow: true,
  figures: () => figures(), read: () => read(),
  toolHref: trafficHref,
  head: `${FLOW_STORY_CSS}<style>
.tm-story-framed { position: absolute; inset: 0; }
.tm-story-framed iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
</style><noscript><style>.sm-step-card > * { opacity: 1; }</style></noscript>`,
  scripts: () => flowStoryGlue({ story: "traffic", stage: ".tm-story-framed", src: "data-tm-frame", title: "Map of rush-hour traffic, set by the step being read", ...MESSAGES }),
};

export const scripts = () => `${inlineData()}\n${INJURY_LAYER_JS}\n${SEQ_KEY_JS}\n${POINTER_JS}\n${CALLOUT_JS}\n<script>${COMPONENT.replace(/<\/(script)/gi, "<\\/$1")}</script>\n${GLUE}`;
