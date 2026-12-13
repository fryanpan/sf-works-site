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
import { SEQ_KEY_CSS, SEQ_KEY_JS } from "../seq-key.mjs";
import { DATA } from "../travel-maps.mjs";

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
 *   residential_over_4        residential blocks with a figure of their own at over 4 cars a minute (the two darkest classes)
 *   over_on_<street>          a street's residential blocks over 2 a minute ("over_on_laguna_st")
 *   champ_on_<street>         how many of those take their figure from SFCTA's SF-CHAMP model (p[2] 1)
 *   busiest_street_over       the most busy blocks on any one street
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
  f.residential_over_4 = own.filter((p) => p[0] >= 3).length;
  const by = {};
  const champ = {};
  for (const p of own) if (p[0] >= 2) {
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
  const busyIdx = D.p.map((p, i) => [p, i]).filter(([p]) => p[0] >= 2 && p[2] !== 4);
  if (busyIdx.filter(([p]) => p[3] > 0).length !== M.residential.over_with_injury) throw new Error("side-street-traffic: busy blocks hurt mid-block differ from meta.json's over_with_injury");
  if (busyIdx.filter(([, i]) => asked.has(i)).length !== M.residential.over_with_request) throw new Error("side-street-traffic: busy blocks with a request differ from meta.json's over_with_request");
  // The two the build checks against the totals: the key's count must be the summary's.
  if (own.filter((p) => p[0] >= 2).length !== M.residential.over) throw new Error("side-street-traffic: data.json's busy blocks differ from meta.json's residential.over");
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
.tm-key ul { list-style: none; margin: 0 0 4px; padding: 0; display: flex; flex-wrap: wrap; gap: 2px 10px; }
.tm-key li { display: flex; align-items: center; gap: 5px; }
.tm-key .seq-key { width: 220px; margin: 2px 0 6px; }
.tm-dots i { width: 9px; height: 9px; border-radius: 50%; box-sizing: content-box; }
.tm-key-n { color: var(--muted); }
.tm-key-n i { display: inline-block; vertical-align: middle; margin: 0 4px 0 0; }
.tm-dash { width: 18px; height: 4px; background: repeating-linear-gradient(90deg, #6a51a3 0 5px, transparent 5px 8px); }
.tm-sw { width: 18px; height: 4px; }
.tm-halo { width: 18px; height: 8px; border-radius: 4px; background: #9fd3c7; }
.tm-key p:last-child, .tm-key ul:last-child { margin-bottom: 0; }
@media (max-width: 760px) {
  /* On a phone the key rides in the step's card, under its words, so nothing sits on the map. */
  .sm-story .sm-step-card > .tm-key { position: relative; inset: auto; max-width: none; margin: 8px 0 0; padding: 6px 0 0; border: 0; border-top: 1px solid var(--rule);
    border-radius: 0; box-shadow: none; background: transparent; font-size: 11.5px; }
  .sm-story .sm-step-card > .tm-key .seq-key { width: auto; }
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
    ctl.setState(stateOf(steps[i]), { duration: 1400 });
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
export const HEAD = `${CSS}\n${SEQ_KEY_CSS}`;
export const scripts = () => `${inlineData()}\n${INJURY_LAYER_JS}\n${SEQ_KEY_JS}\n<script>${COMPONENT.replace(/<\/(script)/gi, "<\\/$1")}</script>\n${GLUE}`;
