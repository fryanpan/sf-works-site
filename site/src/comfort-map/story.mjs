// The Walking and Biking Comfort Map as a map story block, for src/safety-map/story.mjs's <MapStory map="comfort">.
// Bryan, 2026-12-06, on the Front Page: "make all of these tools ready to use in scrolling articles like where people
// get hurt? ... Most people are here as viewers. And I want to give power users the full power of the tool."
//
//   <MapStory map="comfort">
//   <MapStep state={{"ctx": ["fac"]}}>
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
//   mode     "bike" (default) or "walk": walking draws each corner's grade, A (calmest) to F
//   t        a time of day from meta.json's periods ("am", "nt", ...); default the map's default, the AM peak
//   d        a supervisor district, 1 to 11: the map dims the rest and frames it
//   min      biking only: the lowest % comfortable shown in colour (70 shows 70% and up)
//   streets  street names to highlight, as the data writes them ("17th St")
//   ctx      layers by id: "hin", "inj" (injuries to people walking or biking, by mode), "fac" (the all-ages bike network), "bci", and "vph"
//            (traffic and speed in place of the comfort scores); the comfort scores are on otherwise
//   top      "traffic" or "bci" in place of the comfort scores
//   camera   {"bounds": [[west, south], [east, north]]} or {"center": [lng, lat], "zoom": z}, in place of the city's
//            or the district's extent
//   corner   [lng, lat], walking only: the corner nearest it is picked, its crossings drawn as a click draws them
//   callouts ["JFK Promenade", "Slow Sanchez"]: streets to point out, by their names in callouts.mjs, each with its blocks
//            outlined, its average % comfortable and a photo
//   factors  [["Lanes", "Many traffic lanes"], ...], with panel: rows of that corner's panel, each pointed out by a label
//            with a line to its row (no numbers); or 2, the two rows that add the most, labelled by their rows
//   panel    true with corner: the corner's panel beside the map, wider than a phone only
// Walking draws corners alone and biking blocks alone (drawn()); an older step's lay key is ignored.
//
// Figures: {{ map.<key> }} from comfortFigures() below, computed at build time from the data files the map serves
// (site/data/comfort-map/), so a refresh that moves the data moves the sentence with it.

import { CALLOUTS } from "./callouts.mjs";
import { flowStoryGlue, FLOW_STORY_CSS } from "../safety-map/flow-story.mjs";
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

let figures = null;

/**
 * The figures a comfort story prints, from the map's data: biking block miles by lane type, at the map's default time
 * (blocks.json carries it), and the same count late at night (periods/nt.json).
 */
export function comfortFigures() {
  if (figures) return figures;
  const b = json("blocks.json");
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
  // Each block's ridden parts, each a share of the block, a lane type and a score per direction.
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
  figures = {
    ok_pct: OK / 10,
    bike_miles: Math.round(all),
    bike_ok_miles: Math.round(ok),
    bike_ok_miles_night: Math.round(okNight),
    ok_separated_pct: pct(sep.ok / ok),
    painted_ok_pct: pct(paint.ok / paint.mi),
  };
  return figures;
}

/** A callout's % comfortable and how many blocks, as the map's calloutOf() works them out: the street's blocks of that lane type, by length. */
export function calloutShare(label) {
  const c = CALLOUTS[label], b = json("blocks.json"), runs = decode(b.lines), ty = b.types.indexOf(c.lane);
  let w = 0, t = 0, blocks = 0;
  b.bike.forEach((parts, i) => {
    if (!parts || b.names[b.nm[i]] !== c.street || (c.west && runs[i][0][0] < c.west) || (c.north && runs[i][0][1] > c.north)) return;
    for (const p of parts) if (p[1] === ty) { const l = miles(runs[i]) * p[0]; w += l; t += l * p[2]; blocks++; }
  });
  return { pct: w ? t / w / 10 : null, blocks };
}

/** A corner callout's walking grade in the data, and how far the nearest graded corner is from its point, in feet. */
export function cornerGrade(label) {
  const [x0, y0] = CALLOUTS[label].corner, c = json("corners.json");
  let x = 0, y = 0, best = null;
  for (let i = 0, k = 0; i < c.pts.length; i += 2, k++) {
    x += c.pts[i]; y += c.pts[i + 1];
    const ft = Math.hypot((x / 1e5 - x0) * 0.79, y / 1e5 - y0) * 364000;
    if (c.walk[k] != null && (!best || ft < best.ft)) best = { grade: "ABCDEF"[c.walk[k]], ft };
  }
  return best;
}

/** The date the page's "Data updated" line gives for this map. */
export function comfortRead() {
  const m = json("meta.json");
  return m.data_updated || m.data_read;
}

// The story's frame and its glue: panels of text that scroll up over the map (src/safety-map/flow-story.mjs).
const GLUE = flowStoryGlue({ story: "comfort", stage: ".cf-story-stage", src: "data-comfort", title: "Map of how comfortable streets feel, set by the step being read",
  state: "sfworks:comfort-state", ready: "sfworks:comfort-ready", idle: "sfworks:comfort-idle",
  // every callout's photo, loaded in the background as the page loads, ahead of its step
  photos: Object.keys(CALLOUTS).filter((k) => CALLOUTS[k].photo).map((k) => ({ label: k, ...CALLOUTS[k].photo })) });

const CSS = FLOW_STORY_CSS + `<style>
.cf-story-stage { position: absolute; inset: 0; }
.cf-story-stage iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
</style>
<noscript><style>.sm-step-card > * { opacity: 1; }</style></noscript>`;

/** The registry entry src/safety-map/story.mjs reads. */
// The corner the full map picks for a point: the nearest of every corner (corners.json pts), as its setViewState()
// picks a story step's [lng, lat], so the link opens that corner's panel by its index (?corner=).
let cornerPts = null;
function nearestCorner([x0, y0]) {
  if (!cornerPts) {
    const c = json("corners.json");
    cornerPts = [];
    for (let i = 0, x = 0, y = 0; i < c.pts.length; i += 2) { x += c.pts[i]; y += c.pts[i + 1]; cornerPts.push([x / STEP, y / STEP]); }
  }
  let best = 0, bd = Infinity;
  cornerPts.forEach((p, k) => { const d = Math.hypot((p[0] - x0) * 0.79, p[1] - y0); if (d < bd) { bd = d; best = k; } });
  return best;
}

/**
 * The full map's address for a story step's state (the Open Interactive Map button, src/open-map-link.mjs), in the
 * keys and order the map writes its own (queryFromState() in tools/travel/comfort-map.html): mode, t, d, min, wmin,
 * bcimin, ctx, top, streets, corner, and the camera as z/lat/lng, or as bounds=w,s,e,n for a step framed by its
 * bounds (read by the page, src/pages/transportation-comfort-map.mjs). A corner named by a point becomes the index of
 * the corner the map would pick for it, so the link opens its panel as a click does. The story's own marks (callouts,
 * factors) and its layout keys (panel, box, lay) have no place in the full map.
 */
export function comfortHref(st) {
  const q = [];
  const ctx = (st.ctx || []).filter((id) => id !== "vph" && id !== "bci");
  const top = st.top || ((st.ctx || []).includes("vph") ? "traffic" : (st.ctx || []).includes("bci") ? "bci" : null);
  if (st.mode === "walk") q.push(["mode", "walk"]);
  if (st.t && st.t !== json("meta.json").period_default) q.push(["t", st.t]);
  if (st.d) q.push(["d", typeof st.d === "number" ? st.d : String(st.d).replace(/ /g, "_")]);
  if (st.min) q.push(["min", st.min]);
  if (st.wmin && st.wmin !== "A") q.push(["wmin", st.wmin]);
  if (st.bcimin) q.push(["bcimin", st.bcimin]);
  if (ctx.length) q.push(["ctx", ctx.join(",")]);
  if (top && top !== "comfort") q.push(["top", top]);
  if (st.streets && st.streets.length) q.push(["streets", st.streets.join(",")]);
  if (Array.isArray(st.corner)) q.push(["corner", nearestCorner(st.corner)]);
  else if (st.corner != null) q.push(["corner", st.corner]);
  const cam = st.camera;
  if (cam && cam.center) q.push(["z", (+(cam.zoom || 16)).toFixed(2)], ["lat", (+cam.center[1]).toFixed(5)], ["lng", (+cam.center[0]).toFixed(5)]);
  else if (cam && cam.bounds) q.push(["bounds", cam.bounds.flat().map((v) => (+v).toFixed(5)).join(",")]);
  const qs = q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ",")}`).join("&");
  return TOOL_PATH + (qs ? "?" + qs : "");
}

export const MAP = {
  attrs: ` data-comfort="${BASE}${TOOL_PATH}?story&flow"`,
  stage: `<div class="cf-story-stage"></div>`,
  eachBlock: true, flow: true,
  figures: comfortFigures,
  read: comfortRead,
  toolHref: comfortHref,
  // a step on a corner opens its panel across the top of a phone's screen, so the button there is its icon alone
  compactOpenMap: (st) => st.corner != null,
  head: CSS,
  scripts: () => GLUE,
};
