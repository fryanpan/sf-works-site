// "Who rides crowded buses": one neighborhood map of transit commuters' and SFUSD high schoolers' Muni trips, with two
// controls, Commutes or School trips, and a measure: the share of their rush-hour trips on a crowded bus, the minutes a
// day they spend on crowded buses, or the minutes a day they wait for Muni (the timetable's wait plus the excess wait;
// Bryan, 2026-12-09, by voice: "plot in the story and dashboard average wait time per rider (expected wait plus excess
// wait)", then "Replace the excess wait one"). Bryan, by voice,
// 2026-12-07: "update our chart that shows percentage of people that experience a crowded ride on commutes ... to be
// able to show either commutes or school trips, and be able to show either percent of people that experience crowded
// ride and the average number of minutes that they're on a crowded ride", and then "another map that shows excess
// wait for members of that community. The average excess wait per day."
//
// The same page is the white paper's scroll story over a framed map (<MapStory map="crowding">), so it has three
// layers a story step can pick, besides the neighborhoods:
//   dest    where one district's transit commuters work: a bubble per work neighborhood, sized and labelled by riders
//           with a light curved arrow from the district's middle to each of the biggest (flowArrows)
//   lines   that district's key lines (the lines carrying most of its riders' morning ride minutes), each stop to stop
//           stretch coloured by its AM average wait (timetabled plus excess) or its excess wait; on "crowd" and "wait"
//           its commuters' flow, both commutes, alone or under the stops where they get on (Bryan, 2026-12-10: "Update
//           the story and data to refer only to Commutes and for both morning and evening")
//   areas   the neighborhoods, the explorable map's only layer
//
// A step's state, each key optional and laid over DEFAULT_STATE (so scrolling back up lands on the same map):
//   layer "areas" | "dest" | "lines";  group "commute" | "school";  measure "share" | "crowd" | "wait" ("ewt", the
//   measure's old name, shows "wait");
//   metric "crowd" | "wait" | "wait_am" | "ewt" (what the lines show: "crowd" the district's commuters on board, both
//   commutes, coloured by their standing-room minutes each way; "wait" the stops where they get on, morning and
//   evening, by average wait; "wait_am" the stretches' weekday AM average wait, "ewt" its excess part);  district 1 to 11;  camera {"bounds": [[w, s], [e, n]]}
//
// The data is site/data/muni-crowded-commutes.json (tools/muni/crowded-commutes.py says how each figure is made) and,
// for the lines, site/data/muni-peak.json, the dashboard's stretch file. Both go inside the page, cut to what it
// draws, because a board frame can't fetch. Story mode (?story=1) hides the controls, lays the key over the map and
// takes each step's state by postMessage ("sfworks:cc-state"), answering "sfworks:cc-ready" and "sfworks:cc-idle".

import fs from "node:fs";
import nodePath from "node:path";
import { CDN, JS_SRI, CSS_SRI, MAP_CSS, BROWSER, inlineJson } from "./maplibre.mjs";
import { storyPicture } from "./story-picture.mjs";
import { CSS as SITE_CSS, FONTS } from "./layout.mjs";
import { CROWD_COLORS, CROWD_MAP_COLORS, crowdScale, peak } from "./muni-peak-maps.mjs";
import { crowdedCommutes, hoodOutlines, hoodOutline, tractShapes, FEW, MIN_COVER, ROUTED_FLOOR, routedFloor } from "./muni-crowded-commutes.mjs";
import { flowStoryGlue, FLOW_STORY_CSS } from "./safety-map/flow-story.mjs";
import { tripShare, greyReason, tripRow, panelData, panelSlot, areaKey, tractName, RIDERS_JS, RIDERS_CSS, NO_READINGS_LABEL } from "./muni-riders.mjs";
import { schoolFlows, schoolName, riderFlows, BOTH_CUTS, FLOW_CUTS, NO_READINGS } from "./muni-riders.mjs";
import { seqKeyHtml, SEQ_KEY_CSS } from "./seq-key.mjs";
import { ATTR_511 } from "./attribution-511.mjs";
import { mapCreditScript } from "./data-credits.mjs";
// used only inside tripsData (muni-community.mjs imports this file back, so nothing of it may run at load)
import { riders as communityRows, mapScale, areaShapes, TOO_FEW } from "./muni-community.mjs";

const DATA = nodePath.join(import.meta.dirname, "..", "data");
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
/** The page's address: the explorable map, and with ?story=1 the story's frame. */
export const TOOL_PATH = "/transportation/muni/crowded-trips/";
// the white paper story's copy of it, on the data its words were written from (src/muni-story-data.mjs)
export const STORY_PATH = `${TOOL_PATH}story/`;

export const GROUPS = [
  { id: "commute", label: "Commutes", who: "transit commuters" },
  { id: "school", label: "School trips", who: "SFUSD high schoolers riding Muni" },
];
/** The measures, each with its shade steps' lower edges. Lightness carries the order on one viridis ramp. */
export const MEASURES = [
  { id: "share", label: "Share on a standing-room bus", short: "Share", cuts: [0.2, 0.3, 0.4, 0.5, 0.6], unit: "%" },
  { id: "crowd", label: "Standing-room minutes a day", short: "Standing-room minutes", cuts: [3, 6, 10, 15, 20], unit: "min" },
  { id: "wait", label: "Average wait time per day", short: "Average wait", cuts: [12, 15, 18, 21, 24], unit: "min" },
];
/** A measure name a story step or an address may carry, as the page reads it: the old "ewt" is the average wait. */
export const measureId = (m) => (m === "ewt" ? "wait" : m);
// The school trips story adds a fourth layer:
//   flow    a riders' flow alone: with "school" (a high school's short name, "Lincoln High") its students on their way
//           there, the school ringed; with a district, that district's riders of the step's group (Bryan, 2026-12-09,
//           on the school trips story: "Highlight school Lincoln High and show sankey network of students to that school")
//   pair    two small maps side by side: each public high school, and each supervisor district, a bubble sized by its
//           students riding Muni and shaded by their standing-room minutes a day (Bryan, on the same story: "Show
//           small multiples, two maps")
// callout "students" with calloutLine: on a school's flow, two labels on that line, "About N of M students here ride a
// standing-room bus" (Bryan, 2026-12-12, on "School Trips: Crowding on Key Routes": 'Add an overlay that highlights at two
// points on the 48'; 2026-12-13, on relabelling them as a share of buses: "No, we want to focus on students"). M is the
// modelled students on that stretch; N assumes they spread over its buses as the readings do, since the flow model
// puts no student on a particular bus.
// callout "note" with calloutLine and calloutText: on a school's flow, one label on that line's widest stretch reading the
// step's own words, the figure the step's text gives (Bryan, 2026-12-14, on Key Routes [2]: "Callouts need to be
// shorter. 'average of 12 min. per student daily on standing-room bus' pointing at 48. And that's it"). The flow data
// carries no standing minutes by line, so the figure comes with the step.
// schools: on a flow, the high schools to ring and name besides the step's own (Bryan, 2026-12-12, on District 9's
// high schoolers: "Mark and show labels for destination high schools on the map"); a district on the areas or flow
// layer is outlined and named, as on the dest layer ("Highlight D9 and add a label for 'District 9'", "Keep same
// District 9 label")
// compare: on the lines layer's "riders" callouts, the second line labelled with its riders (Bryan, 2026-12-12: "Label on
// the narrow part on M")
// by: on the areas layer, "hood" (the default) a bubble per neighborhood, or "district" a bubble per supervisor district,
// eleven, each with its figure inside it (Bryan, 2026-12-14, on "Crowding by Community" and "Average Wait Time by
// Community": "this bubble chart is unreadable", "You can also do it by district", "make sure that the numbers are inside
// each bubble"). A district's figures are the same rider-weighted rows as a neighborhood's (tripRow over
// muni-crowded-commutes.json's districts). Its bubble is at least wide enough to hold "D11" over "24 min", and the rest
// scale up from that by the square root of riders, so bigger still means more riders. The whole set then shrinks with the
// map's pixel size until no two bubbles touch (a phone's D9 sat on D8 and D10), the figures down to 9px before that, and
// a small collision pass nudges apart any that still would. With a district, its bubble takes a dark ring and its own
// "D9" carries the name, so no "District 9" sits over the bubbles (Bryan, 2026-12-14, on Story 3).
// pane: on the pair layer, "school" or "district" shows that small map alone, full size (Bryan, 2026-12-14, on Key Routes
// [3]: "a bubble for each high school")
// hilite: on the dest layer, the work neighborhoods a step points at, by name. Those bubbles stay strong with a dark ring and
// the rest fade (Bryan, 2026-12-11, on the story's first card: "Highlight downtown bubbles")
// callouts: on the areas layer, at any measure and any "by", [{ tract, text }]: a label with the step's own words for each
// census tract, a leader back into it and a thin outline round it (Bryan, 2026-12-15, on the wait overview: "Use
// callouts (and please lay them out to avoid hiding things). Highlight 2 equity priority tracts in distinct
// neighborhoods that are quite bad. Highlight where things are also better"). The words carry the figures; the map
// computes none.
export const DEFAULT_STATE = { layer: "areas", group: "commute", measure: "crowd", metric: "crowd", district: null, hood: null, tract: null, flow: null, school: null, hilite: null, callout: null, compare: null, calloutLine: null, calloutText: null, callouts: null, schools: null, by: "hood", pane: null };

/** The story's callouts on a district's commuter flow (state key callout, Bryan's map notes for "Crowding on the
 * Commutes", revised 2026-12-12): "riders", a label on the busiest line's widest stretch, "N riders pass through here",
 * and the same on the line the state's `compare` names ("Label on the narrow part on M and say '?? riders pass through
 * here'"), each its line's most riders on board, the one counting rule for both; "crowd", the busiest line's most
 * crowded busy stretch, "NN% buses are standing room only here", and the flow's least crowded busy stretch, "NN% are
 * standing room only here", each in its stretch's colour, the key's ("Colors for these two callouts should match the
 * legend for % standing"). Every figure comes from the stretches the map draws: `st` [{ l: line, r: riders on board,
 * v: share of readings at standing room or fuller, -1 for none, c: colour, co: [[lon, lat]] }], `top` the busiest line,
 * `other` the line to compare it with. Returns [{ k, at, text, color }]. A busy stretch carries at least half the line's
 * most riders (a fifth of the flow's, for the uncrowded one), so a callout never lands on a thin tail. Printed into the
 * page, so it uses nothing outside itself. */
export function flowCallouts(st, kind, top, other, text) {
  if (!kind || !st || !st.length) return [];
  var mid = function (s) { return s.co[Math.floor(s.co.length / 2)]; };
  var widest = function (line) { var own = st.filter(function (s) { return s.l === line; }); return own.length ? own.reduce(function (a, s) { return s.r > a.r ? s : a; }) : null; };
  if (kind === "note") {
    // one label, the step's words, on the widest stretch of the line `top` names
    var at = text ? widest(top) : null;
    return at ? [{ k: "note", at: mid(at), text: String(text), color: "#15181c" }] : [];
  }
  var own = st.filter(function (s) { return s.l === top; });
  if (!own.length) return [];
  var lmax = Math.max.apply(null, own.map(function (s) { return s.r; })), all = Math.max.apply(null, st.map(function (s) { return s.r; }));
  var busy = own.filter(function (s) { return s.r >= 0.5 * lmax; });
  if (kind === "riders") {
    var out = [];
    [["riders", top], ["compare", other]].forEach(function (x) {
      var w = x[1] ? widest(x[1]) : null;
      if (w) out.push({ k: x[0], at: mid(w), text: Math.round(w.r).toLocaleString("en-US") + " riders pass through here", color: "#15181c" });
    });
    return out;
  }
  if (kind === "students") {
    // a school's flow: on the line `top` names, its widest stretch and its most crowded stretch among those carrying at
    // least a quarter of its most students, each stretch's share of readings at standing room or fuller
    var seen = own.filter(function (s) { return s.v >= 0 && s.r >= 0.25 * lmax; });
    if (!seen.length) return [];
    var most = seen.reduce(function (a, s) { return s.r > a.r ? s : a; }), peak = seen.reduce(function (a, s) { return s.v > a.v ? s : a; });
    var lab = function (k, s) { return { k: k, at: mid(s), text: "About " + Math.round(s.r * s.v) + " of " + Math.round(s.r) + " students here ride a standing-room bus", color: s.c }; };
    return peak === most ? [lab("most", most)] : [lab("peak", peak), lab("most", most)];
  }
  if (kind === "crowd") {
    var read = busy.filter(function (s) { return s.v >= 0; });
    var calm = st.filter(function (s) { return s.v >= 0 && s.r >= 0.2 * all; });
    if (!read.length || !calm.length) return [];
    var hot = read.reduce(function (a, s) { return s.v > a.v ? s : a; }), low = calm.reduce(function (a, s) { return s.v < a.v ? s : a; });
    return [{ k: "crowded", at: mid(hot), text: Math.round(100 * hot.v) + "% buses are standing room only here", color: hot.c },
      { k: "uncrowded", at: mid(low), text: Math.round(100 * low.v) + "% are standing room only here", color: low.c }];
  }
  return [];
}
/** A district's key lines on the map: those carrying at least this share of its riders' morning ride minutes, at most KEY_MAX. */
export const KEY_SHARE = 0.03;
export const KEY_MAX = 6;
/** The lines layer's colours a step may name. */
export const METRICS = ["crowd", "wait", "wait_am", "ewt"];
/** The stops' wait steps, in minutes (metric "wait"): under 5, 5 to 7, 7 and over. */
export const STOP_CUTS = [5, 7];
/** The stops drawn: those where at least this many of the district's routed commuters get on in a day, both commutes. */
export const STOP_MIN = 20;
/** The wait steps' colours: three from the crowding scale's viridis ramp, so lightness carries the order (the
 * dashboard's teal, tan and brown were three verdict colours with no order in their lightness). Bryan, 2026-12-12:
 * "use standard sequential grid legend". */
export const EWT_COLORS = [CROWD_COLORS[0], CROWD_COLORS[2], CROWD_COLORS[5]];

const r1 = (v) => Math.round(10 * v) / 10;
// the figures' one definition, shared with the Muni dashboard's small multiples (src/muni-riders.mjs)
export { tripShare, greyReason };

/** The dest layer's flow arrows (Bryan, 2026-12-07, on the story's first step: "Show light curved arrows from middle of
 * D11 to different directions"): one light curve from the middle of the district to each neighborhood outside it where
 * at least `min` of its transit commuters work, the `max` biggest, each bowing to its right and stopping short of the
 * destination's bubble so the bubble and its label stay clear. `center` is [lon, lat]; `outline` the district's rings;
 * `dests` [[hood index, riders]] biggest first; `hoods` tripsData()'s hoods ([name, [lon, lat], ...]). Returns a
 * FeatureCollection: a LineString shaft and a Polygon head per arrow, each with `n` (riders) and `w` (its line width in
 * pixels, 1 to 4.5 by the square root of riders against the biggest flow), the head flagged `head: 1`. `zoom` is the
 * camera's, so the arrows stop at the bubbles' edge as drawn (12.8, a district and its destinations, when left out). The page's
 * script runs this same function, so it is written without outside names. */
export function flowArrows(center, outline, dests, hoods, min, max, zoom, o) {
  // `o`, for a tract's or a neighborhood's map (left out, a district's arrows as above): `s` the bubbles' scale against
  // the district map's (each bubble's radius is s times the root of its riders), `floor` their least radius in pixels,
  // `edge` to start each arrow just outside the area's outline rather than at its middle, so none covers the outline,
  // and `avoid` what the arrows keep off, in pixels at `zoom` from `center` (x east, y south): [[x, y, r]] circles (the
  // other bubbles and their figures) and [[x0, y0, x1, y1]] boxes (the area's name), and `frame`, the box [x0, y0, x1,
  // y1] the camera leaves clear, which they keep inside. Each arrow then bows whichever
  // way, and by however much, crosses the least of them and of the arrows already drawn. A destination too near for
  // an arrow longer than about two heads is passed over for the next one, so `max` arrows are still drawn.
  o = o || {};
  var M = 111320, k = Math.cos(center[1] * Math.PI / 180), z = zoom == null ? 12.8 : zoom, sc = o.s || 1, fl = o.floor || 0;
  // metres a pixel at that zoom (MapLibre's 512 px tiles), and the bubbles' radius in pixels a root rider (the cc-dest layer's R)
  var mpp = 78271.52 * k / Math.pow(2, z), rpx = Math.min(1.3, Math.max(0.3, 0.3 + 0.25 * (z - 10)));
  var xy = function (p) { return [(p[0] - center[0]) * M * k, (p[1] - center[1]) * M]; };
  var ll = function (q) { return [center[0] + q[0] / (M * k), center[1] + q[1] / M]; };
  var inside = function (p) {
    var c = false;
    (outline || []).forEach(function (ring) {
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var a = ring[i], b = ring[j];
        if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
      }
    });
    return c;
  };
  var far = function (x) { var e = xy(hoods[x[0]][1]); return Math.hypot(e[0], e[1]) >= 400; };
  var pick = (dests || []).filter(function (x) { return x[1] >= min && hoods[x[0]] && !inside(hoods[x[0]][1]) && far(x); });
  if (!o.edge) pick = pick.slice(0, max);
  var top = pick.length ? pick[0][1] : 1, out = [], drawn = [], made = 0;
  // the obstacles in metres, y north
  var circ = (o.avoid || []).filter(function (a) { return a.length === 3; }).map(function (a) { return [a[0] * mpp, -a[1] * mpp, a[2] * mpp]; });
  var rect = (o.avoid || []).filter(function (a) { return a.length === 4; }).map(function (a) { return [a[0] * mpp, -a[3] * mpp, a[2] * mpp, -a[1] * mpp]; });
  var frame = o.frame ? [o.frame[0] * mpp, -o.frame[3] * mpp, o.frame[2] * mpp, -o.frame[1] * mpp] : null;
  var curve = function (e, bow) {
    var c = [e[0] / 2 + e[1] * bow, e[1] / 2 - e[0] * bow], pts = [];
    for (var i = 0; i <= 32; i++) {
      var t = i / 32, u = 1 - t;
      pts.push([2 * u * t * c[0] + t * t * e[0], 2 * u * t * c[1] + t * t * e[1]]);
    }
    return pts;
  };
  var lengths = function (pts) { var total = 0, cum = [0]; for (var a = 1; a < pts.length; a++) { total += Math.hypot(pts[a][0] - pts[a - 1][0], pts[a][1] - pts[a - 1][1]); cum.push(total); } return cum; };
  pick.forEach(function (x) {
    if (o.edge && made >= max) return;
    var n = x[1], w = Math.round(10 * (1 + 3.5 * Math.sqrt(n / top))) / 10, e = xy(hoods[x[0]][1]);
    // cut at the bubble's edge at the camera's zoom, with 3 px of air; the head, 6 px and more for a wider line, takes
    // the last stretch
    var gap = (Math.max(fl, rpx * sc * Math.sqrt(n)) + 3) * mpp, head = (6 + 0.67 * w * w) * mpp;
    var best = null;
    // a quadratic curve bowing a sixth of its length to the right of the straight line, or with `o.avoid` whichever
    // bow keeps clearest
    (o.edge ? [1 / 6, -1 / 6, 0.3, -0.3, 0.08, -0.08, 0.45, -0.45, 0.6, -0.6] : [1 / 6]).forEach(function (bow, bi) {
      var pts = curve(e, bow), cum = lengths(pts), total = cum[cum.length - 1];
      // where the arrow starts: the area's middle, or 4 px past where the curve leaves its outline
      var startD = 0;
      // (or past a bubble sitting on the outline, so the arrow comes out from under it rather than across it)
      if (o.edge) {
        var under = function (p) { return inside(ll(p)) || circ.some(function (c) { return Math.hypot(p[0] - c[0], p[1] - c[1]) < c[2] + 3 * mpp && Math.hypot(c[0], c[1]) < Math.hypot(e[0], e[1]) / 2; }); };
        for (var q = 0; q < pts.length && under(pts[q]); q++) startD = cum[Math.min(q + 1, pts.length - 1)];
        startD += 4 * mpp;
      }
      var cost = 0.01 * bi;
      if (o.edge) pts.forEach(function (p, i) {
        if (cum[i] < startD || cum[i] > total - gap) return;
        if (circ.some(function (c) { return Math.hypot(p[0] - c[0], p[1] - c[1]) < c[2] + 0.5 * w * mpp; })) cost += 1;
        if (rect.some(function (r) { return p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3]; })) cost += 1;
        if (drawn.some(function (d) { return Math.hypot(p[0] - d[0], p[1] - d[1]) < 8 * mpp; })) cost += 0.5;
        if (frame && (p[0] < frame[0] || p[0] > frame[2] || p[1] < frame[1] || p[1] > frame[3])) cost += 2;
      });
      if (!best || cost < best.cost) best = { cost: cost, pts: pts, cum: cum, total: total, startD: startD };
    });
    var pts = best.pts, cum = best.cum, total = best.total, startD = best.startD;
    if (o.edge && total - gap - startD < 2 * head) return;
    var at = function (d) {
      for (var b = 1; b < pts.length; b++) if (cum[b] >= d) {
        var f = (d - cum[b - 1]) / (cum[b] - cum[b - 1] || 1);
        return { p: [pts[b - 1][0] + f * (pts[b][0] - pts[b - 1][0]), pts[b - 1][1] + f * (pts[b][1] - pts[b - 1][1])], b: b };
      }
      return { p: pts[pts.length - 1], b: pts.length - 1 };
    };
    var tipD = Math.max(total * 0.45, total - gap), baseD = Math.max(total * 0.3, tipD - head);
    if (o.edge) { tipD = total - gap; baseD = tipD - head; }
    var tip = at(tipD), base = at(baseD), s0 = at(startD), shaft = [s0.p].concat(pts.slice(s0.b, base.b)).concat([base.p]);
    if (!o.edge) shaft = pts.slice(0, base.b).concat([base.p]);
    var dx = tip.p[0] - base.p[0], dy = tip.p[1] - base.p[1], dl = Math.hypot(dx, dy) || 1, hw = 0.55 * head;
    var px = -dy / dl * hw, py = dx / dl * hw;
    shaft.forEach(function (p) { drawn.push(p); });
    made++;
    out.push({ type: "Feature", properties: { n: n, w: w, to: hoods[x[0]][0] }, geometry: { type: "LineString", coordinates: shaft.map(ll) } });
    out.push({ type: "Feature", properties: { n: n, w: w, to: hoods[x[0]][0], head: 1 }, geometry: { type: "Polygon", coordinates: [[
      ll(tip.p), ll([base.p[0] + px, base.p[1] + py]), ll([base.p[0] - px, base.p[1] - py]), ll(tip.p)]] } });
  });
  return { type: "FeatureCollection", features: out };
}

/** A district's middle, for its flow arrows: the area centroid of its ring holding the most of `pts` (the
 * neighborhoods' points), so District 4's Farallon Islands ring is passed over, then of its largest ring. */
export function ringCenter(rings, pts = []) {
  const inRing = (r, p) => {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
    }
    return c;
  };
  let best = null, bestK = [-1, 0];
  for (const r of rings || []) {
    let a = 0, x = 0, y = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
      a += f; x += (r[j][0] + r[i][0]) * f; y += (r[j][1] + r[i][1]) * f;
    }
    const k = [pts.filter((p) => inRing(r, p)).length, Math.abs(a)];
    if (k[0] > bestK[0] || (k[0] === bestK[0] && k[1] > bestK[1])) { bestK = k; best = [x / (3 * a), y / (3 * a)]; }
  }
  return best && best.map((v) => Math.round(1e5 * v) / 1e5);
}
/** The dest layer's arrows go to work neighborhoods with at least this many of the district's riders, the biggest
 * FLOW_MAX of them (the bubbles print their figure from the same floor). */
export const FLOW_MIN = 150;
/** "The downtown area" the dest step names: the three work neighborhoods its state highlights. */
export const DOWNTOWN = ["Financial District/South Beach", "Tenderloin", "South of Market"];
export const FLOW_MAX = 8;
/** A tract's or a neighborhood's dest step: arrows to its biggest AREA_ARROWS work neighborhoods, whatever their riders
 * (Bryan, 2026-12-15: "draw a few arrows to indicate where people go"). */
export const AREA_ARROWS = 4;
/** The dest step's bubbles: each one's area in proportion to its riders (Bryan, 2026-12-15: "please make bubble size
 * proportional to number of people going there"), scaled so the biggest is at least DEST_BIG px in radius at the zoom
 * the step lands on, and none drawn under DEST_FLOOR px, only so the smallest stays visible. A count too wide for its
 * bubble prints beside it. */
export const DEST_BIG = 26;
export const DEST_FLOOR = 3;

/** The lines' short names from muni-peak.json ("14R Mission Rapid" -> "14R"). */
const shortName = (l) => l.split(" ")[0];

/** A district's key lines, as GTFS short names, from its riders' morning ride minutes. */
export const keyLines = (d) => d.lines.filter(([, s]) => s >= KEY_SHARE).slice(0, KEY_MAX).map(([r]) => r);
/** A neighborhood's key lines, from its routed commuters' flow (muni-rider-flows.json areas.hood): the lines at least
 * KEY_SHARE of them ride, at most KEY_MAX (crowded-commutes.json keeps ride-minute shares for districts only). */
export const hoodKeyLines = (fl) => (fl && fl.n ? fl.lines.filter(([, n]) => n / fl.n >= KEY_SHARE).slice(0, KEY_MAX).map(([r]) => r) : []);

export { tripRow };

/** The tract maps' columns, the Muni dashboard's own (src/pages/transportation-muni.mjs): standing-room minutes and
 * average wait, a day, for commuters. */
const TRACT_COLS = [
  { k: "crowd", title: "Time on a standing-room bus, a day", value: (r) => r.crowd, small: () => "" },
  { k: "wait", title: "Average wait, a day", value: (r) => r.wait, small: () => "" },
];
export const TRACT_MISSING = "Missing data (too few riders or missing line data)";
function tractMap(D) {
  const rows = communityRows("commute", D, "tract"), byId = new Map(rows.slice(1).map((r) => [r.id, r]));
  const shapes = areaShapes("tract");
  const out = { shapes: shapes.map((s) => [s.d, s.feature.geometry.coordinates]), few: TOO_FEW, missing: TRACT_MISSING };
  for (const c of TRACT_COLS) {
    const sc = mapScale(c, rows);
    out[c.k] = { title: c.title, key: sc.key, sf: c.value(rows[0]),
      fill: shapes.map((s) => { const r = byId.get(s.d), v = r ? c.value(r) : null; return v == null ? null : sc.fill(v); }),
      v: shapes.map((s) => { const r = byId.get(s.d), v = r ? c.value(r) : null; return v == null ? null : +v.toFixed(1); }) };
  }
  return out;
}

/** Everything the map draws, cut to what it needs. */
export function tripsData(D = crowdedCommutes(), P = peak()) {
  const hoods = D.hoods.filter((h) => h.at && (h.riders > 0 || h.students > 0));
  const idx = new Map(hoods.map((h, i) => [h.name, i]));
  const SD = JSON.parse(fs.readFileSync(nodePath.join(DATA, "supervisor-districts.json"), "utf8")).districts;
  const RF = riderFlows(), hoodFlow = (name) => ((RF.areas.hood || {})[name] || {}).commute;
  const tractFlow = (id) => ((RF.areas.tract || {})[id] || {}).commute;
  const focusTracts = (D.tracts || []).filter((t) => t.dest && t.dest.length);
  const want = new Set([...D.districts.flatMap(keyLines), ...D.hoods.filter((h) => h.dest).flatMap((h) => hoodKeyLines(hoodFlow(h.name))),
    ...focusTracts.flatMap((t) => hoodKeyLines(tractFlow(t.id)))]);
  const names = P.lines.map(shortName);
  const lineIx = [...want].filter((r) => names.includes(r)).sort();
  const segs = P.seg.filter((r) => want.has(names[r[0]])).map((r) => [lineIx.indexOf(names[r[0]]), r[5], r[10] ?? null, r[6], r[12] ?? null]);
  const sc = crowdScale(P);
  const row = tripRow;
  const outlineOf = (id) => (SD.find((s) => String(s.district) === id) || { coords: [] }).coords.map((poly) => poly[0]);
  const pairRow = (name, label, at, r, level) => [name, label, at, r[0], greyReason(r, "crowd", FEW, MIN_COVER, routedFloor(level)) ? null : r[2]];
  return {
    measures: MEASURES.map((m) => ({ id: m.id, cuts: m.cuts })), colors: CROWD_COLORS, few: FEW, cover: MIN_COVER,
    routed: ROUTED_FLOOR, districtRouted: routedFloor("district"), cuts: D.cuts,
    // school trips' bubbles scaled so the busiest neighborhood is as wide as the commute map's, labelled down to the
    // same width (src/muni-crowded-commutes.mjs does the same for its school view)
    scale: { commute: 1, school: +(Math.max(...hoods.map((h) => h.riders)) / Math.max(...hoods.map((h) => h.students || 0))).toFixed(3) },
    hoods: hoods.map((h) => [h.name, h.at, row(h, "commute"), row(h, "school"), areaKey("hood", h.name)]),
    // the same rows for each supervisor district, at its middle (the "by": "district" areas layer)
    dhoods: D.districts.map((d) => [`District ${d.id}`, ringCenter(outlineOf(d.id), hoods.map((h) => h.at)), row(d, "commute"), row(d, "school"), areaKey("district", d.id), `D${d.id}`]),
    city: { commute: row(D.city, "commute"), school: row(D.city, "school") },
    outlines: hoodOutlines(),
    // each high school with a flow: [short name, [lon, lat], students riding Muni there, flow file key]
    schools: ((schoolFlows() || { schools: [] }).schools).map((s, i) => [schoolName(s.name), s.at, s.students, areaKey("school", schoolName(s.name)), i]),
    // the pair layer's two maps: [name, label, at, students riding Muni, their standing-room minutes a day or null where
    // the school trips map would grey it]
    pair: {
      school: ((schoolFlows() || { schools: [] }).schools).map((s) => pairRow(schoolName(s.name), schoolName(s.name), s.at, row(s, "school"), "school")),
      district: D.districts.map((d) => pairRow(`District ${d.id}`, `D${d.id}`, ringCenter(outlineOf(d.id), hoods.map((h) => h.at)), row(d, "school"), "district")),
    },
    flow: { min: FLOW_MIN, max: FLOW_MAX, few: AREA_ARROWS }, destScale: { big: DEST_BIG, floor: DEST_FLOOR },
    districts: Object.fromEntries(D.districts.map((d) => {
      const outline = outlineOf(d.id);
      return [d.id, {
        riders: d.riders, dest: d.dest.filter(([h]) => idx.has(h)).map(([h, n]) => [idx.get(h), n]),
        lines: keyLines(d).filter((r) => lineIx.includes(r)),
        outline, center: ringCenter(outline, hoods.map((h) => h.at)),
      }];
    })),
    // the same for each neighborhood, so a story step can name one ("hood": "Portola"; Bryan, 2026-12-15, on 1.4's
    // crowding example: "Portola ... let's use them"): its riders, work neighborhoods, key lines (from its flow), outline,
    // its residents' middle, and its flow file's key
    hoodAreas: Object.fromEntries(hoods.filter((h) => h.dest && h.dest.length).map((h) => [h.name, {
      riders: h.riders, dest: h.dest.filter(([x]) => idx.has(x)).map(([x, n]) => [idx.get(x), n]),
      lines: hoodKeyLines(hoodFlow(h.name)).filter((r) => lineIx.includes(r)),
      outline: hoodOutline(h.name), center: h.at, key: areaKey("hood", h.name),
    }])),
    // the areas layer by census tract ("by": "tract"; Bryan, 2026-12-15, on 1.4: "in both the commute standing room
    // and wait time sections, change the overview map to tract-level displays. And use the same good/bad scale as the
    // main dashboard that shows SF average"): the dashboard's tract shapes, and per measure its own scale (mapScale:
    // the diverging steps around all of SF's figure, the key with "SF avg" marked) and each tract's fill, TOO_FEW where
    // the dashboard has no figure
    tractMap: tractMap(D),
    // and each tract a story step focuses on ("tract": "06075023400"; Bryan, 2026-12-15: Bayview tract 234, an MTC Equity
    // Priority Community, is 1.4's example), the ones crowded-commutes.py's FOCUS_TRACTS gives a dest and a flow; its
    // outline the dashboard's tract shapes (tractShapes), its name "Tract 234, Bayview Hunters Point"
    tractAreas: Object.fromEntries(focusTracts.map((t) => {
      const shape = tractShapes().find((x) => x.id === t.id), outline = shape ? shape.polys.map((poly) => poly[0]) : [];
      return [t.id, {
        // the map labels it by its number alone, which fits beside it on a phone
        name: `${tractName(t.id)}${t.hood ? `, ${t.hood}` : ""}`, label: tractName(t.id), riders: t.riders,
        dest: t.dest.filter(([x]) => idx.has(x)).map(([x, n]) => [idx.get(x), n]),
        lines: hoodKeyLines(tractFlow(t.id)).filter((r) => lineIx.includes(r)),
        outline, center: ringCenter(outline, []), key: areaKey("tract", t.id),
      }];
    })),
    lines: { names: lineIx, full: lineIx.map((r) => P.lines[names.indexOf(r)]), seg: segs,
      crowd: { cuts: sc.cuts, top: sc.top, colors: CROWD_MAP_COLORS }, ewt: { cuts: P.ewt.bins, colors: EWT_COLORS },
      wait_am: { cuts: P.ewt.wait_bins, colors: EWT_COLORS } },
    both: { cuts: BOTH_CUTS, colors: CROWD_COLORS }, share: { cuts: FLOW_CUTS, colors: CROWD_MAP_COLORS }, stops: { cuts: STOP_CUTS, colors: EWT_COLORS, min: STOP_MIN },
  };
}

/** The figures the story's steps print, from the same data, so a test can hold the words to the data. */
export function figures(D = crowdedCommutes(), P = peak()) {
  const out = {};
  const pc = (v) => Math.round(100 * v);
  for (const g of ["commute", "school"]) {
    const c = D.city, m = g === "school" ? c.smin : c.min;
    out[`city_${g}_n`] = g === "school" ? c.students : c.riders;
    out[`city_${g}_share_pc`] = pc(tripShare(c, g));
    out[`city_${g}_crowd_min`] = m[0];
    out[`city_${g}_bus_min`] = m[1];
    out[`city_${g}_ewt_min`] = m[2];
    out[`city_${g}_wait_min`] = m[5];
    out[`city_${g}_sched_wait_min`] = m[4];
  }
  for (const d of D.districts) {
    const k = `d${d.id}`;
    out[`${k}_n`] = d.riders;
    out[`${k}_share_pc`] = pc(tripShare(d, "commute"));
    out[`${k}_crowd_min`] = d.min[0];
    out[`${k}_ewt_min`] = d.min[2];
    out[`${k}_wait_min`] = d.min[5];
    out[`${k}_downtown_n`] = d.dest.filter(([x]) => DOWNTOWN.includes(x)).reduce((a, [, n]) => a + n, 0);
    d.dest.slice(0, 3).forEach(([h, n], i) => { out[`${k}_dest${i + 1}`] = h; out[`${k}_dest${i + 1}_n`] = n; });
    out[`${k}_line1`] = d.lines[0][0];
    out[`${k}_line1_pc`] = pc(d.lines[0][1]);
    out[`${k}_bus_min`] = d.min[1];
    // its high schoolers riding Muni: how many, how many and what share get a standing-room bus on the morning bell
    // trip, and their standing-room minutes a day
    if (d.students) {
      out[`${k}_school_n`] = d.students;
      out[`${k}_school_bell_n`] = d.bell_am[0];
      out[`${k}_school_bell_pc`] = pc(d.bell_am[1]);
      out[`${k}_school_crowd_min`] = d.smin[0];
    }
  }
  out.city_school_bell_pc = pc(D.city.bell_am[1]);
  // the riders' flows (muni-rider-flows.json): each district's routed riders and their top lines' riders
  const RF = riderFlows();
  for (const [id, gs] of Object.entries(RF.areas.district)) {
    for (const [g, a] of Object.entries(gs)) {
      out[`d${id}_${g}_routed`] = a.n;
      out[`d${id}_${g}_lines`] = a.lines.map(([r]) => r);
      for (const [r, n] of a.lines) out[`d${id}_${g}_line_${r}_n`] = n;
    }
  }
  // and each neighborhood's, keyed as its other figures are ("portola_commute_routed")
  for (const [name, gs] of Object.entries(RF.areas.hood || {})) {
    const k = name.toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
    for (const [g, a] of Object.entries(gs)) {
      out[`${k}_${g}_routed`] = a.n;
      out[`${k}_${g}_lines`] = a.lines.map(([r]) => r);
      for (const [r, n] of a.lines) out[`${k}_${g}_line_${r}_n`] = n;
    }
  }
  // each high school's students riding Muni there (muni-school-flows.json), by short name
  for (const s of (schoolFlows() || { schools: [] }).schools) {
    const k = schoolName(s.name).toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
    out[`school_${k}_n`] = s.students;
    out[`school_${k}_bell_pc`] = s.bell_am[1] == null ? null : pc(s.bell_am[1]);
    out[`school_${k}_crowd_min`] = s.smin ? s.smin[0] : null;
  }
  for (const h of D.hoods) {
    if (!h.min) continue;
    const k = h.name.toLowerCase().replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
    out[`${k}_crowd_min`] = h.min[0];
    out[`${k}_ewt_min`] = h.min[2];
    out[`${k}_wait_min`] = h.min[5];
    out[`${k}_share_pc`] = pc(tripShare(h, "commute"));
    out[`${k}_riders`] = h.riders;
    if (h.dest) out[`${k}_downtown_n`] = h.dest.filter(([x]) => DOWNTOWN.includes(x)).reduce((a, [, n]) => a + n, 0);
    (h.dest || []).slice(0, 3).forEach(([x, n], i) => { out[`${k}_dest${i + 1}`] = x; out[`${k}_dest${i + 1}_n`] = n; });
    out[`${k}_share_n`] = Math.round(tripShare(h, "commute") * h.riders);
    if (h.smin) out[`${k}_school_crowd_min`] = h.smin[0];
  }
  out.city_commute_share_n = Math.round(tripShare(D.city, "commute") * D.city.riders);
  // per line: crowded morning rush trips a day and trips a day (muni-peak.json routes), and the mean morning excess
  // wait over its stops
  for (const [ln, r] of Object.entries(P.routes)) {
    out[`line_${ln}_am_crowded_trips`] = Math.round(r.am[0] / r.am[2]);
    out[`line_${ln}_am_trips`] = Math.round(r.am[1] / r.am[2]);
    if (r.bell_am) {
      out[`line_${ln}_bell_crowded_trips`] = Math.round(r.bell_am[0] / r.bell_am[2]);
      out[`line_${ln}_bell_trips`] = Math.round(r.bell_am[1] / r.bell_am[2]);
    }
  }
  const names = P.lines.map(shortName), e = {};
  for (const r of P.seg) if (r[6] != null) (e[names[r[0]]] ||= []).push(r[6]);
  for (const [ln, xs] of Object.entries(e)) out[`line_${ln}_am_ewt`] = r1(xs.reduce((s, v) => s + v, 0) / xs.length);
  // what the map shows: the neighborhoods each measure leaves in colour (greyReason), as the page greys them
  const T = tripsData(D, P);
  const shownOn = (g, m) => T.hoods.filter((h) => !greyReason(h[g === "school" ? 3 : 2], m, FEW, MIN_COVER, ROUTED_FLOOR));
  out.hoods_over_20_crowd_min = shownOn("commute", "crowd").filter((h) => h[2][2] > 20).length;
  out.hoods_shown = shownOn("commute", "crowd").length;
  out.ewt_top = shownOn("commute", "wait").sort((a, b) => b[2][8] - a[2][8]).map((h) => [h[0], h[2][8]]);
  out.wait_top = shownOn("commute", "wait").sort((a, b) => b[2][3] - a[2][3]).map((h) => [h[0], h[2][3]]);
  out.school_wait_top = shownOn("school", "wait").sort((a, b) => b[3][3] - a[3][3]).map((h) => [h[0], h[3][3]]);
  out.school_crowd_top = shownOn("school", "crowd").sort((a, b) => b[3][2] - a[3][2]).map((h) => [h[0], h[3][2]]);
  out.share_shown = shownOn("commute", "share").map((h) => h[0]);
  // who the figures cover: commutes routed where Muni is within this many times the drive, high school trips within
  // that many (the convenience map's cuts), and the share of riders and students with a trip of their own
  out.commute_cut = D.cuts.commute;
  out.school_cut = D.cuts.school;
  out.city_commute_routed_pc = pc(D.city.routed);
  out.city_school_routed_pc = pc(D.city.srouted);
  // a key line's readings at standing room or fuller in its busier direction, 8 to 10 AM weekdays, as "one in N"
  for (const [ln, v] of Object.entries(D.busier || {})) {
    out[`line_${ln}_busier_pc`] = pc(v);
    out[`line_${ln}_busier_one_in`] = v > 0 ? Math.round(1 / v) : null;
  }
  return out;
}

/** The date the data was read, for the page's "Data updated" line: the crowding readings' read date. */
export const read = () => crowdedCommutes().read;

const seg = (cls, label, items, def) => `<div class="seg ${cls}" role="group" aria-label="${label}">${items.map((x) =>
  `<button type="button" data-v="${x.id}" aria-pressed="${x.id === def}">${x.short ? `${x.short}<span class="lg">${x.label.slice(x.short.length)}</span>` : x.label}</button>`).join("")}</div>`;

/** The figure: two controls, the key, the map with the citywide figure on it, and the caption. */
export function crowdedTripsFigure(D = crowdedCommutes()) {
  const data = tripsData(D);
  const days = `${D.crowd.first} to ${D.crowd.last}`;
  return `<figure class="cct" data-group="${DEFAULT_STATE.group}" data-measure="${DEFAULT_STATE.measure}">
<div class="cct-top">${seg("cct-group", "Commutes or school trips", GROUPS, DEFAULT_STATE.group)}${seg("cct-measure", "What the map shows", MEASURES, DEFAULT_STATE.measure)}</div>
<div class="cct-key" aria-live="polite"></div>
<div class="cct-wrap">
<div class="map-title cct-title"><p class="cct-city"></p></div>
<div class="cct-map glmap" role="img" aria-label="Map of San Francisco's neighborhoods: a bubble for each, sized by its transit riders and shaded by how much of their Muni riding is at standing room or how late it is. Hover a bubble for its riders' figures; click it for their trips along the lines."></div>
<div class="cct-pair" hidden>${[["school", "By high school"], ["district", "By home district"]].map(([k, t]) => `<div class="cct-pane"><p>${t}</p><div class="glmap" data-pair="${k}" role="img" aria-label="Map: students' standing-room minutes a day, ${t.toLowerCase()}"></div></div>`).join("")}</div>
</div>
${panelSlot("cct-panel")}
<figcaption class="key-line cct-cap">We route each trip on Muni, BART and Caltrain (<a href="https://www.sfmta.com/reports/gtfs-transit-data">SFMTA's</a>, <a href="https://www.bart.gov/schedules/developers/gtfs">BART's</a> and <a href="https://www.caltrain.com/developer-resources">Caltrain's</a> schedules, Conveyal R5), leaving at 8 AM, and take the trip home on the same lines. A bus or Muni Metro train counts as standing room when it reads standing room only or fuller in <a href="https://511.org/open-data/transit">511 readings</a> from ${days}: 7:55 to 9:30 AM on school days on the way there, and 4 to 7 PM on weekdays (commutes) or the afternoon bell (school trips) on the way home. F, cable car, BART and Caltrain minutes don't count toward standing room, since they send no occupancy readings. Average wait is the timetable's wait at each Muni boarding, by line and hour (2 minutes on a line that runs less often than every 12 minutes, since riders time their trip to it), plus how much longer riders waited than that, ${D.ewt.months.replace("..", " to ")}; cable cars have none, and BART and Caltrain boardings aren't in it. Commuters are <a href="https://lehd.ces.census.gov/data/">Census LODES</a> SF-to-SF commutes times each tract's <a href="https://censusreporter.org/tables/B08301/">ACS transit share</a>, routed where transit takes under ${D.cuts.commute} times the drive; students are SFUSD high schoolers by home ZIP whose transit trip takes under ${D.cuts.school === 2 ? "twice" : D.cuts.school + " times"} the drive. Grey bubbles have too few riders, routed trips or readings for a figure (<a href="${BASE}/transportation/muni/about/#crowded-trips">About the data</a>).</figcaption>
${ATTR_511}
<script type="application/json" id="cct-data">${inlineJson(data)}</script>
<script type="application/json" id="cct-panel-data">${inlineJson(panelData(["hood", "district"], D))}</script>
</figure>`;
}

export const CROWDED_TRIPS_CSS = `${RIDERS_CSS}${SEQ_KEY_CSS}<style>
.cct { margin: 0; }
.cct-top { display: flex; flex-wrap: wrap; gap: 6px 10px; margin: 2px 0 6px; }
.cct .seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--rule); border-radius: 6px; overflow: hidden; }
.cct .seg button { font: inherit; font-size: 0.88rem; padding: 5px 11px; border: 0; background: var(--paper); color: var(--ink); cursor: pointer; }
.cct .seg button + button { border-left: 1px solid var(--rule); }
.cct .seg button[aria-pressed="true"] { background: var(--btn, #2f7d76); color: #fff; font-weight: 600; }
.cct-key { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; font-size: 0.82rem; margin: 0 0 6px; }
.cct-key b { font-weight: 600; margin-right: 2px; }
.cct-key span { display: inline-flex; align-items: center; gap: 5px; }
.cct-key i { display: inline-block; width: 11px; height: 11px; border-radius: 50%; }
.cct-key i.ln { width: 18px; height: 5px; border-radius: 1px; }
.cct-wrap { position: relative; }
.cct-map { height: 620px; border: 1px solid var(--rule); }
.cct .map-title { right: 52px; }
.cct-pair { position: absolute; inset: 0; z-index: 2; display: flex; gap: 10px; background: var(--paper); box-sizing: border-box; padding: 12px; }
.cct-pair[hidden] { display: none; }
.cct-pane { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
.cct-pane[hidden] { display: none; }
.cct-pane p { margin: 0 0 4px; font-weight: 700; font-size: 0.95rem; }
.cct-pane .glmap { flex: 1 1 0; min-height: 0; border: 1px solid var(--rule); }
/* each small map fills its pane: side by side where the room is wider than tall, one above the other on a phone (Bryan,
   2026-12-12, on "Most Crowding") */
.cct-pair.cct-pair-col { flex-direction: column; }
.cct-pair-alone .cct-pane { position: relative; }
.cct-pair-alone .cct-pane p { position: absolute; z-index: 3; top: 10px; left: 50%; transform: translateX(-50%); margin: 0; white-space: nowrap; text-shadow: 0 0 2px #fff, 0 0 4px #fff, 0 0 8px #fff; }
.cct-pair-alone .cct-pane .glmap { border: 0; border-radius: 0; }
.cct-pane .maplibregl-ctrl-top-right, .cct-pane .maplibregl-ctrl-bottom-right { display: none; }   /* the map below carries the credit */
.cct .map-title p b { font-weight: 700; }
.cct-cap { font-size: 0.82rem; color: var(--muted); margin: 6px 0 0; }
.cct .maplibregl-popup-content { font-size: 13px; padding: 6px 9px; line-height: 1.35; }
@media (max-width: 760px) { .cct .seg .lg { display: none; } .cct-map { height: 460px; } .cct .map-title { right: 8px; } .cct .seg button { padding: 5px 8px; font-size: 0.84rem; }
  .cct .maplibregl-ctrl-top-right { top: auto; bottom: 26px; } }
/* Story mode: the map fills the frame, the key sits over it, the controls and caption go. */
html.cc-story, html.cc-story body { margin: 0; height: 100%; overflow: hidden; }
html.cc-story #wrap { padding: 0; height: 100%; }
html.cc-story .cc-h, html.cc-story .cc-sub, html.cc-story .src, html.cc-story .cct-top, html.cc-story .cct-cap, html.cc-story .cct-panel, html.cc-story .maplibregl-ctrl-top-right { display: none !important; }
html.cc-story .cct, html.cc-story .cct-wrap { position: absolute; inset: 0; }
/* In a story the caption is hidden, so the script moves the 511 line into the map's attribution control, on the
   credit line's one row, where it covers no label, key or text box (src/attribution-511.mjs). */
html.cc-story .sf-gattrib .attr-511 { display: inline; margin: 0 !important; font-size: inherit !important; color: inherit !important; }
html.cc-story .sf-gattrib .attr-511::after { content: " \\00b7 "; }
html.cc-story .sf-gattrib .maplibregl-ctrl-attrib-inner { display: inline; }
html.cc-story .sf-gattrib { line-height: 11px; }   /* one short row, under the step boxes' 12 px foot */
html.cc-story .cct-map { height: 100%; border: 0; border-radius: 0; }
html.cc-story .cct .map-title { z-index: 3; left: calc(var(--cc-title-l, var(--cc-pad-l, 0px)) + 12px); right: var(--cc-title-r, 280px); }
html.cc-story.cc-key-low .cct-key { top: auto; bottom: 12px; }
html.cc-story .cct-key { position: absolute; z-index: 4; top: 12px; right: 12px; width: 250px; box-sizing: border-box; padding: 8px 10px; margin: 0;
  background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 2px 14px rgba(20,30,40,0.16); }
@media (max-width: 760px) {
  html.cc-story:not(.cc-wide) .cct-key { top: 8px; left: 8px; right: 8px; width: auto; padding: 5px 8px; font-size: 11.5px; }
  html.cc-story:not(.cc-wide) .cct .map-title { display: none; }
  html.cc-story.cc-flow:not(.cc-wide) .cct-key { top: 58px; }
}
/* A title line with nothing to say (the story's work-neighborhoods step) takes no box. */
.cct-title:has(.cct-city:empty) { display: none; }
/* Every colour key is the site's sequential key without its slider (src/seq-key.mjs): a number at each boundary over one
   bar of adjoining steps, on its own row under the key's title. */
.cct-key .seq-key { display: grid; flex: 0 0 100%; width: 100%; margin: 2px 0 4px; }
.cct-key .seq-key span { display: block; }
.cct-key .seq-key span.sk-l { position: absolute; }
/* a callout: its words on white, set where they cover least of what the step is about (placeCallouts), and a leader
   from them to the point they name */
.cct-callout { pointer-events: none; position: absolute; width: 0; height: 0; font: 700 13px/1.25 var(--sans, system-ui), sans-serif; }
.cct-callout span { position: absolute; left: 0; top: 0; width: max-content; max-width: 190px; padding: 4px 7px; background: #ffffff; border: 1px solid #c3cad2; border-radius: 4px; box-shadow: 0 1px 5px rgba(20,30,40,0.18); }
.cct-callout svg { position: absolute; left: 0; top: 0; overflow: visible; }
@media (max-width: 500px) { .cct-callout span { max-width: 150px; } }
/* The flow story (?flow) has a fixed Skip to End button at the frame's top right, so the key starts below it. */
html.cc-story.cc-flow:not(.cc-key-low) .cct-key { top: 66px; }
</style>`;

/** Draws the map, runs the two controls (?group=school&measure=share in the address; the defaults are left out), and in
 * story mode takes each step's state from the page framing it. */
export const CROWDED_TRIPS_SCRIPT = `${RIDERS_JS}<script>
(function () {
  var fig = document.querySelector("figure.cct");
  if (!fig) return;
  var D = JSON.parse(document.getElementById("cct-data").textContent);
  var GREY_LABEL = ${JSON.stringify(NO_READINGS_LABEL)};
  var PD = JSON.parse(document.getElementById("cct-panel-data").textContent), panelEl = fig.querySelector(".cct-panel");
  var KEY = {}; D.hoods.forEach(function (h) { KEY[h[0]] = h[4]; });
  var STORY = /[?&]story=1(&|$)/.test(location.search), root = document.documentElement;
  if (STORY) root.classList.add("cc-story");
  var DEF = ${JSON.stringify(DEFAULT_STATE)}, S = Object.assign({}, DEF);
  var MS = ${JSON.stringify(Object.fromEntries(MEASURES.map((m) => [m.id, m])))}, GS = ${JSON.stringify(Object.fromEntries(GROUPS.map((g) => [g.id, g])))};
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var fmt = function (n) { return Math.round(n).toLocaleString("en-US"); };
  var bin = function (v, cuts) { var k = 0; while (k < cuts.length && v >= cuts[k]) k++; return k; };
  var COL = { share: 1, crowd: 2, wait: 3 };
  // the colour keys: the site's sequential key with no slider (src/seq-key.mjs), a number at each boundary, ends included
  ${seqKeyHtml.toString()}
  function rangeKey(colors, labels) { return '<div class="seq-key" style="--n:' + colors.length + '" data-range-key>' + seqKeyHtml({ id: "", colors: colors, labels: labels, slider: false }) + "</div>"; }
  // a scale's boundary numbers: 0, its cuts, and its top (the highest figure drawn, else one more step). The unit goes in
  // the key's title, not on the last number, where a "100%" or "33 min" runs into its neighbour in a 250px key.
  function edges(cuts, vals, pct, top) {
    var last = cuts[cuts.length - 1], step = cuts.length > 1 ? last - cuts[cuts.length - 2] : last, m = -Infinity;
    (vals || []).forEach(function (v) { if (v != null && v >= 0 && v > m) m = v; });
    var hi = top != null ? top : m > last ? (pct ? Math.min(1, Math.ceil(10 * m) / 10) : Math.ceil(m)) : last + step;
    var out = [0].concat(cuts, [hi]).map(function (v) { return pct ? String(Math.round(100 * v)) : String(Math.round(10 * v) / 10); });
    return out;
  }
  // a grey bubble's popup says why (greyReason)
  var WHY = {
    few: function () { return "Too few riders for a figure."; },
    routed: function (p) { return "Only " + Math.round(100 * p.routed) + "% of them have a Muni trip within " + (S.group === "school" ? "twice" : D.cuts.commute + " times") + " the drive's time, the trips we route, so no figure."; },
    cover: function () { return "Most of their riding is on the F, cable cars, BART or lines with too few occupancy readings, so no standing room figure."; },
    wait: function () { return "Too few of their boardings have a wait figure."; },
    none: function () { return "No figure."; },
  };
  ${greyReason.toString()}
  ${flowArrows.toString()}
  // a figure as the map prints it: a share in whole percent, average wait in whole minutes, other minutes to one decimal
  var show = function (m, v) { return m === "share" ? Math.round(100 * v) + "%" : m === "wait" ? String(Math.round(v)) : (Math.round(10 * v) / 10).toFixed(1); };
  var said = function (m, v, who) {
    return m === "share" ? Math.round(100 * v) + "% of " + who + "' " + (S.group === "school" ? "rush-hour trips" : "commutes") + " ride a bus at standing room or fuller"
      : m === "crowd" ? who.charAt(0).toUpperCase() + who.slice(1) + " spend " + show(m, v) + " minutes a day on standing-room buses"
      : who.charAt(0).toUpperCase() + who.slice(1) + " wait " + show(m, v) + " minutes a day for Muni" + (S.group === "school" ? ", there and back" : " over both commutes");
  };
  // a neighborhood bubble's figure: average wait in whole minutes, "13 min"; in the story, standing-room minutes the same
  // way (Bryan, 2026-12-12, on "Crowding by Community": 'Each bubble contains a number like "31 min"')
  var areaLabel = function (m, v) { return m === "wait" || (m === "crowd" && inStory()) ? Math.round(v) + " min" : show(m, v); };
  // Every bubble prints its figure (Bryan, 2026-12-12: "Can't see the numbers here?"): inside where it fits at the zoom
  // drawn, else beside the bubble in dark ink on a white halo. A bubble's radius in pixels is the cc layer's (RS), and a
  // figure's width about 0.62 of its font size a character.
  var bubbleR = function (s, z) { var t = Math.max(0, Math.min(1, (z - 10) / 4)), a = Math.max(9, 0.3 * Math.sqrt(s)), b = Math.max(13, 1.3 * Math.sqrt(s)); return a + t * (b - a); };
  var fitsIn = function (text, size, r) { return text.length * size * 0.62 <= 2 * r - 3; };
  // a district bubble (by "district"): every figure inside its own bubble. The smallest district's radius is what the
  // widest figure needs, its box ("D11" over "24 min") fitted inside the circle with 2px to spare; the rest grow by the
  // square root of riders from there.
  // a district's name and figure, 2 px up (Bryan, 2026-12-14, on 1.4's wait map: "font size bigger per district by a bit")
  var DFONT = function () { return el.clientWidth < 500 ? 12 : 13; };
  // the figure's ink: white or near-black, whichever has the higher WCAG contrast against the bubble's fill
  function inkOn(hex) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    var L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.0594 ? "#ffffff" : "#15181c";
  }
  // Web Mercator at a zoom, in CSS pixels (MapLibre's 512px world), and back: the layout is worked out at the zoom the
  // camera is about to land on, so bubbles never touch mid-flight or on arrival
  var merc = function (ll, z) { var k = 512 * Math.pow(2, z), y = Math.log(Math.tan(Math.PI / 4 + ll[1] * Math.PI / 360)); return [k * (ll[0] + 180) / 360, k * (0.5 - y / (2 * Math.PI))]; };
  var unmerc = function (p, z) { var k = 512 * Math.pow(2, z); return [360 * p[0] / k - 180, 360 / Math.PI * Math.atan(Math.exp(2 * Math.PI * (0.5 - p[1] / k))) - 90]; };
  // the gap kept between two bubbles' edges: both strokes (the ringed one's is 3px) and 2px of paper
  var DGAP = 7, laidAt = -1;
  function districtLayout(gi, z) {
    var rows = D.dhoods.map(function (h) { return h[gi]; }), wide = 0, nmin = Infinity;
    D.dhoods.forEach(function (h) { var r = h[gi], v = r[COL[S.measure]]; if (v != null) wide = Math.max(wide, areaLabel(S.measure, v).length, h[5].length); if (r[0] > 0) nmin = Math.min(nmin, r[0]); });
    var pts = D.dhoods.map(function (h) { return merc(h[1], z); }), n = pts.length;
    var dist = function (i, j) { return Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]); };
    var lay = null;
    for (var ts = DFONT(); ts >= 11; ts--) {
      var w = wide * ts * 0.62, ht = 2.3 * ts, rmin = Math.sqrt(w * w / 4 + ht * ht / 4) + 2;
      var base = rows.map(function (r) { return rmin * Math.sqrt(Math.max(r[0], nmin) / nmin); }), s = 1;
      for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) s = Math.min(s, (dist(i, j) - DGAP) / (base[i] + base[j]));
      var rad = base.map(function (b) { return Math.round(10 * Math.max(rmin, b * s)) / 10; }), ok = true;
      for (i = 0; i < n && ok; i++) for (j = i + 1; j < n; j++) if (dist(i, j) < rad[i] + rad[j] + DGAP) { ok = false; break; }
      lay = { rad: rad, ts: ts, at: D.dhoods.map(function (h) { return h[1]; }) };
      if (ok) return lay;
    }
    // still touching at 11px: push the touching pairs apart, a little at a time, until none touch
    var p = pts.map(function (q) { return q.slice(); }), rd = lay.rad;
    for (var it = 0; it < 200; it++) {
      var moved = false;
      for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) {
        var dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1], d = Math.hypot(dx, dy) || 0.01, need = rd[i] + rd[j] + DGAP + 0.5;
        if (d < need) { var m = (need - d) / 2; p[i][0] -= dx / d * m; p[i][1] -= dy / d * m; p[j][0] += dx / d * m; p[j][1] += dy / d * m; moved = true; }
      }
      if (!moved) break;
    }
    lay.at = p.map(function (q) { return unmerc(q, z); });
    return lay;
  }
  function areaFeatures(zoom) {
    var gi = S.group === "school" ? 3 : 2, cuts = MS[S.measure].cuts, z = zoom != null ? zoom : map ? map.getZoom() : 12;
    if (S.layer === "areas" && S.by === "district") {
      var lay = districtLayout(gi, z);
      return { type: "FeatureCollection", features: D.dhoods.map(function (h, i) {
        // a district has no routed floor (routedFloor): D10's commuters, 25% routed, still have some 900 trips of their own
        var r = h[gi], v = r[COL[S.measure]], why = greyReason(r, S.measure, D.few, D.cover, D.districtRouted), few = !!why, k = few ? -1 : bin(v, cuts);
        return { type: "Feature", geometry: { type: "Point", coordinates: lay.at[i] },
          properties: { name: h[0], key: h[4], dn: h[5], r: lay.rad[i], ts: lay.ts, hi: S.district != null && h[5] === "D" + S.district ? 1 : 0, n: r[0], s: r[0], v: v == null ? -1 : v, few: few ? 1 : 0, why: why || "", routed: r[7],
            fill: few ? "#d6dde4" : D.colors[k], ink: inkOn(few ? "#d6dde4" : D.colors[k]), label: few ? "" : areaLabel(S.measure, v), fits: 1, off: 0 } };
      }) };
    }
    return { type: "FeatureCollection", features: D.hoods.map(function (h) {
      var r = h[gi], n = r[0], v = r[COL[S.measure]], why = greyReason(r, S.measure, D.few, D.cover, D.routed);
      var few = !!why, k = few ? -1 : bin(v, cuts);
      return { type: "Feature", geometry: { type: "Point", coordinates: h[1] },
        properties: { name: h[0], key: h[4], n: n, s: n * D.scale[S.group], v: v == null ? -1 : v, few: few ? 1 : 0, why: why || "", routed: r[7], fill: few ? "#d6dde4" : D.colors[k],
          ink: k >= 3 ? "#ffffff" : "#15181c", label: few ? "" : areaLabel(S.measure, v) } };
    }).map(function (f) {
      var p = f.properties, size = p.s < 400 ? 9 : 11, r = bubbleR(p.s, z);
      p.fits = p.label && fitsIn(p.label, size, r) ? 1 : 0;
      p.off = (r + 2) / 10;
      return f;
    }) };
  }
  // the dest step's bubbles at the zoom it lands on (DEST_BIG): s scales every bubble alike, so each one's area stays
  // in proportion to its riders; fits whether its count fits inside, off how far beside it the count goes if not
  var destRpx = function (z) { return Math.min(1.3, Math.max(0.3, 0.3 + 0.25 * (z - 10))); };
  function destScale(z) {
    var d = home(), m = d && d.dest.length ? Math.max.apply(null, d.dest.map(function (x) { return x[1]; })) : 1;
    // the biggest bubble's least radius, smaller on a narrow frame: a twentieth of its width, 16 px at least
    var big = Math.min(D.destScale.big, Math.max(16, el.clientWidth / 20));
    return Math.max(1, big / (destRpx(z) * Math.sqrt(m)));
  }
  function destFeatures(zoom) {
    var d = home(), z = zoom != null ? zoom : map.getZoom(), s = destScale(z);
    return { type: "FeatureCollection", features: d ? d.dest.map(function (x) {
      var h = D.hoods[x[0]], label = fmt(x[1]), size = x[1] >= 150 ? 11 : 9, r = Math.max(D.destScale.floor, destRpx(z) * s * Math.sqrt(x[1]));
      // q, the root of its riders the radius is drawn from: the floor raises only a bubble under DEST_FLOOR px
      return { type: "Feature", geometry: { type: "Point", coordinates: h[1] }, properties: { name: h[0], n: x[1], label: label, s: s, q: r / (destRpx(z) * s),
        fits: fitsIn(label, size, r) ? 1 : 0, off: (r + 2) / size, hi: !Array.isArray(S.hilite) || S.hilite.indexOf(h[0]) >= 0 ? 1 : 0 } };
    }) : [] };
  }
  // the light arrows from the district's middle to where its riders work, under the bubbles (flowArrows); a tract's or a
  // neighborhood's go to its AREA_ARROWS biggest work neighborhoods, from just outside its outline, bowed to keep off
  // the other bubbles, their counts and the area's name
  function flowFeatures(zoom, cam, pad) {
    var d = home();
    if (!d || !d.center) return { type: "FeatureCollection", features: [] };
    if (S.tract == null && S.hood == null) return flowArrows(d.center, d.outline, d.dest, D.hoods, D.flow.min, D.flow.max, zoom);
    var s = destScale(zoom), c0 = merc(d.center, zoom), avoid = destFeatures(zoom).features.map(function (f) {
      var q = merc(f.geometry.coordinates, zoom), p = f.properties, r = Math.max(D.destScale.floor, destRpx(zoom) * s * Math.sqrt(p.n));
      return [q[0] - c0[0], q[1] - c0[1], p.fits ? r + 2 : r + 4 + 6 * String(p.label).length];
    });
    // the area's name, 15 px, 1.3 em under its middle (the cc-dname layer)
    var nw = 0.62 * 15 * String(d.label || homeName()).length + 8;
    avoid.push([-nw / 2, 17, nw / 2, 40]);
    // the room the camera leaves once it lands, less 6 px
    var frame = null;
    if (cam && cam.center) {
      var cc = merc(cam.center.lng != null ? [cam.center.lng, cam.center.lat] : cam.center, zoom), W = el.clientWidth, H = el.clientHeight, pd = pad || { top: 0, right: 0, bottom: 0, left: 0 };
      frame = [cc[0] - W / 2 + pd.left + 6 - c0[0], cc[1] - H / 2 + pd.top + 6 - c0[1], cc[0] + W / 2 - pd.right - 6 - c0[0], cc[1] + H / 2 - pd.bottom - 6 - c0[1]];
    }
    return flowArrows(d.center, d.outline, d.dest, D.hoods, 1, D.flow.few, zoom, { s: s, floor: D.destScale.floor, edge: true, avoid: avoid, frame: frame });
  }
  function lineFeatures() {
    var d = home(), L = D.lines, want = {}, sc = L[S.metric] || L.crowd, col = S.metric === "wait_am" ? 4 : S.metric === "ewt" ? 3 : 2, out = [];
    (d ? d.lines : []).forEach(function (r) { want[L.names.indexOf(r)] = 1; });
    L.seg.forEach(function (s) {
      if (!want[s[0]]) return;
      var co = [], x = 0, y = 0, f = s[1], v = s[col];
      for (var i = 0; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; co.push([x / 1e5, y / 1e5]); }
      out.push({ type: "Feature", geometry: { type: "LineString", coordinates: co },
        properties: { l: L.full[s[0]], v: v == null ? -1 : v, c: v == null ? "#b8c0c9" : sc.colors[bin(v, sc.cuts)] } });
    });
    return { type: "FeatureCollection", features: out };
  }
  // the riders' flow on the map: the clicked neighborhood's (S.flow), or in the story the district's on its crowding step
  // the school a step names (D.schools' row), or null
  // the step's home area: a census tract (state "tract": "06075023400"), a neighborhood ("hood": "Portola") or else a
  // supervisor district ("district": 11), its data (D.tractAreas, D.hoodAreas or D.districts: riders, dest, lines,
  // outline, center), its name and its flow file's key
  var home = function () { return S.tract != null ? D.tractAreas[S.tract] : S.hood != null ? D.hoodAreas[S.hood] : D.districts[S.district]; };
  var homeName = function () { return S.tract != null ? (home() || { name: S.tract }).name : S.hood != null ? S.hood : "District " + S.district; };
  var homeKey = function () { var h = home(); return S.tract != null || S.hood != null ? (h ? h.key : null) : S.district != null ? "district-" + S.district : null; };
  var schoolOf = function () { if (S.school == null) return null; for (var i = 0; i < D.schools.length; i++) if (D.schools[i][0] === S.school) return D.schools[i]; return null; };
  function flowKey() {
    if (S.flow) return S.flow;
    if (S.layer === "flow" && S.school != null) { var sc = schoolOf(); return sc ? sc[3] : null; }
    if (S.layer === "flow" || (S.layer === "lines" && (S.metric === "crowd" || S.metric === "wait"))) return homeKey();
    return null;
  }
  var storyFlow = function () { return !S.flow && !!flowKey(); };
  // which riders the flow draws: a clicked area's in the map's group; a school's students; else the step's group on the
  // flow layer, commuters on the lines
  var flowGroup = function () { return S.flow ? S.group : S.layer === "flow" ? (S.school != null ? "school" : S.group) : "commute"; };
  // how a story step draws its flow: a district's commuters both ways, or their lines in grey under the stops where
  // they get on; a school trips flow keeps its morning bell view
  // In the story (?flow) the commuters' flow is coloured by its stretches' share of readings at standing room or fuller,
  // as the story's words say (Bryan's map notes, 2026-12-11: "Color representing % of time crowded at standing room only")
  var flowMode = function () { return !storyFlow() || flowGroup() !== "commute" ? null : S.layer === "lines" && S.metric === "wait" ? "lines" : inStory() ? "share" : "both"; };
  // the stops where the district's commuters get on, morning and evening (crowded-commutes.py's w)
  function stopFeatures() {
    var w = flowMode() === "lines" && flowData && flowData.commute && flowData.commute.w || [], K = D.stops;
    return { type: "FeatureCollection", features: w.filter(function (x) { return x[3] >= K.min; }).map(function (x) {
      return { type: "Feature", geometry: { type: "Point", coordinates: [x[0], x[1]] },
        properties: { stop: x[2] || "", n: x[3], v: x[4] == null ? -1 : x[4], am: x[5], pm: x[6], c: x[4] == null ? ${JSON.stringify(NO_READINGS)} : K.colors[bin(x[4], K.cuts)], label: x[4] == null ? "" : x[4].toFixed(1) } };
    }) };
  }
  // run inside a scrolling story (?flow), whose words carry what the map's own lines would say
  function inStory() { return /[?&]flow(&|$)/.test(location.search); }
  function flowTitle() {
    var sc = schoolOf();
    if (S.layer === "flow" && sc) return "Students on board on their way to " + esc(sc[0]) + ", morning bell";
    if (flowGroup() === "school") return esc(homeName()) + "'s high schoolers on board, morning bell trip to school";
    return esc(homeName()) + "'s commuters on board, both commutes";
  }
  // the areas layer by census tract: commuters' standing-room minutes or average wait, the dashboard's tract map
  var tractMode = function () { return S.layer === "areas" && S.by === "tract" && S.group === "commute" && !!D.tractMap[S.measure]; };
  function tractFeatures() {
    var TM = tractMode() ? D.tractMap[S.measure] : null;
    return { type: "FeatureCollection", features: TM ? D.tractMap.shapes.map(function (s, i) {
      return { type: "Feature", properties: { id: s[0], c: TM.fill[i] || D.tractMap.few, few: TM.fill[i] ? 0 : 1, v: TM.v[i] == null ? -1 : TM.v[i] }, geometry: { type: "MultiPolygon", coordinates: s[1] } };
    }) : [] };
  }
  function keyHtml() {
    var sw = function (c, l, ln) { return '<span><i class="' + (ln ? "ln" : "") + '" style="background:' + c + '"></i>' + l + "</span>"; };
    // in the story the words say what the bubbles are, so no size key (Bryan, 2026-12-11: "drop the bubble size legend. We explain it in text")
    if (S.layer === "dest") return "<b>Where " + esc(homeName()) + "'s transit commuters work</b>" + (inStory() ? "" : sw("#4269d0", "Bubble size: riders"));
    if (flowMode() === "lines") {
      var K = D.stops, kc = K.cuts;
      return "<b>Average wait at each stop, both commutes (minutes)</b>" + rangeKey(K.colors, edges(kc, stopFeatures().features.map(function (f) { return f.properties.v; }))) +
        (stopFeatures().features.some(function (f) { return f.properties.v < 0; }) ? sw(${JSON.stringify(NO_READINGS)}, "No wait figure") : "") + sw("#8a929c", "Dot size: " + esc(homeName()) + " commuters getting on") + sw(${JSON.stringify(NO_READINGS)}, "Lines they ride", 1);
    }
    // the story's flow: the sequential key (Bryan, 2026-12-11: "Show legend using standard sequential categorical grid
    // representation (not one line of text per range)")
    if (flowMode() === "share") {
      var SH = D.share;
      return "<b>% of buses at standing room or fuller</b>" + rangeKey(SH.colors, edges(SH.cuts, null, true, 1)) + sw("#b8c0c9", "No readings", 1);
    }
    if (flowMode() === "both") {
      var B = D.both, bc = B.cuts;
      return "<b>" + flowTitle() + "</b>" + sw("#6b7682", "Width: riders", 1) +
        rangeKey(B.colors, edges(bc)) +
        sw("#b8c0c9", "No readings", 1) + "<span>Color: minutes at standing room per rider on that line, each way</span>";
    }
    if (storyFlow()) {
      var FL = D.lines.crowd, fk = rangeKey(FL.colors, edges(FL.cuts, null, true, FL.top));
      // the school trips story's key is its title and the scale, nothing else (Bryan, 2026-12-12, on the Lincoln High
      // card: "please vastly simplify, use standard sequential grid legend, and should just say "% of students on
      // standing-room only bus"")
      if (inStory() && flowGroup() === "school") return "<b>% of students on standing-room only bus</b>" + fk;
      return "<b>" + flowTitle() + "</b>" + sw("#6b7682", "Width: riders", 1) + fk +
        sw("#b8c0c9", GREY_LABEL, 1) + "<span>Color: % of readings 7:55 to 9:30 AM at standing room or fuller. Labels: where riders arriving together split, each way's riders.</span>";
    }
    if (S.layer === "lines") {
      var L = D.lines[S.metric] || D.lines.crowd, e = [0].concat(L.cuts).concat(S.metric === "crowd" ? [L.top] : []);
      var lab = S.metric === "crowd" ? rangeKey(L.colors, edges(L.cuts, null, true, L.top)) + sw("#b8c0c9", GREY_LABEL, 1)
        : rangeKey(L.colors, edges(L.cuts, lineFeatures().features.map(function (f) { return f.properties.v; }))) + (S.metric === "wait_am" && lineFeatures().features.some(function (f) { return f.properties.v < 0; }) ? sw("#b8c0c9", "No wait figure", 1) : "");
      return "<b>" + (S.metric === "crowd" ? "% of readings 7:55 to 9:30 AM at standing room or fuller" : S.metric === "wait_am" ? "Average wait, weekday mornings (6 to 9 AM), minutes" : "Morning rush excess wait at each stop, minutes") + "</b>" + lab;
    }
    // by tract, the Muni dashboard's own key: its diverging steps around all of SF's figure, "SF avg" marked (tractMap)
    if (tractMode()) { var TM = D.tractMap[S.measure]; return "<b>" + esc(TM.title) + "</b>" + TM.key + '<span><i style="background:' + D.tractMap.few + ';border:1px solid #c3cad2;border-radius:2px;box-sizing:border-box"></i>' + esc(D.tractMap.missing) + "</span>"; }
    // the neighborhoods' (and the pair's) scale: the sequential key, its top the highest figure on the map
    var m = MS[S.measure], vals = S.layer === "pair" ? (S.pane === "school" ? D.pair.school : S.pane === "district" ? D.pair.district : D.pair.school.concat(D.pair.district)).map(function (r) { return r[4]; })
      : areaFeatures().features.filter(function (x) { return !x.properties.few; }).map(function (x) { return x.properties.v; });
    return "<b>" + esc(m.label) + (m.id === "share" ? " (%)" : m.id === "wait" ? " (minutes)" : "") + "</b>" + rangeKey(D.colors, edges(m.cuts, vals, m.id === "share")) + (S.layer === "pair" ? sw("#8a929c", "Bubble size: students riding Muni") : "") + sw("#d6dde4", "Too few riders or readings");
  }
  function cityHtml() {
    // and no riders line at the top in the story (Bryan, 2026-12-11: "Drop the text at the top that says 5454 transit riders")
    if (S.layer === "dest") { var d = home(); return d && !inStory() ? "<b>" + fmt(d.riders) + "</b> transit commuters live in " + esc(homeName()) : ""; }
    if (S.layer === "pair") return "";
    if (flowMode() === "share") return "";
    if (flowMode() === "lines") return "Where " + esc(homeName()) + "'s commuters get on Muni, morning and evening";
    if (S.layer === "lines") return esc(homeName()) + "'s key lines: " + esc((home() || { lines: [] }).lines.join(", "));
    if (S.layer === "flow") {
      var sc = schoolOf(), pa = PD.areas[homeKey()];
      // the story's words carry the school's count, so its map has no line up top (Bryan, 2026-12-14: "Drop the 1,149 SFUSD
      // high schoolers up top from subtitle and add it to the story", then "drop the whole subtitle ... Not useful!")
      if (sc) return inStory() ? "" : "<b>" + fmt(sc[2]) + "</b> SFUSD high schoolers ride Muni to " + esc(sc[0]);
      if (pa && pa[flowGroup()]) return "<b>" + fmt(pa[flowGroup()][0]) + "</b> " + (flowGroup() === "school" ? esc(homeName()) + " high schoolers ride Muni to school" : "transit commuters live in " + esc(homeName()));
      return "";
    }
    // the story's words carry the city's figure, so its map has no "Citywide" line up top (Bryan, 2026-12-12, on Part
    // 1.5's wait map: "Drop the "Citywide" subtitle up top")
    if (inStory()) return "";
    var r = D.city[S.group], v = r[COL[S.measure]];
    return v == null ? "" : "Citywide: " + said(S.measure, v, GS[S.group].who);
  }
  // the hover panel under the map: the hovered neighborhood, else the clicked one, else the city
  var hoverKey = null, flowData = null;
  function renderPanel() {
    if (STORY || !panelEl) return;
    var k = hoverKey || S.flow;
    sfRiders.panel(panelEl, PD, k, S.group, { flow: hoverKey && hoverKey !== S.flow ? null : (S.flow && flowData ? flowData[S.group] : null),
      onClose: function () { S.flow = null; push(); apply({ fit: false }).then(function () { map.fitBounds(CITY, { padding: defPad(), duration: 500 }); }); },
      hint: "Hover a neighborhood for its figures; click it to see its riders' trips along the lines." });
  }
  function lib() {
    if (window.maplibregl) return Promise.resolve();
    return new Promise(function (ok, no) {
      var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "${CDN}/maplibre-gl.css"; l.integrity = "${CSS_SRI}"; l.crossOrigin = "anonymous"; document.head.appendChild(l);
      var s = document.createElement("script"); s.src = "${CDN}/maplibre-gl.js"; s.integrity = "${JS_SRI}"; s.crossOrigin = "anonymous";
      s.onload = function () { ok(); }; s.onerror = no; document.head.appendChild(s);
    });
  }
  var map = null, pop = null, loaded = null, pad = null, el = fig.querySelector(".cct-map");
  var lons = D.hoods.map(function (h) { return h[1][0]; }), lats = D.hoods.map(function (h) { return h[1][1]; });
  var CITY = [[Math.min.apply(null, lons) - 0.01, Math.min.apply(null, lats) - 0.01], [Math.max.apply(null, lons) + 0.01, Math.max.apply(null, lats) + 0.01]];
  // the dest step pads by its biggest bubble's radius too, since a bubble's centre in frame can leave half of it out
  var destPad = function () { var d = S.layer === "dest" && home(), m = d && d.dest.length ? d.dest[0][1] : 0; return m ? Math.ceil(Math.max(D.destScale.big, 0.9 * Math.sqrt(m))) : 0; };
  var defPad = function () { var p = (el.clientWidth < 500 ? 10 : 18) + destPad(); return { top: p + (el.clientWidth < 500 ? 40 : 24), bottom: p, left: p, right: p }; };
  function extend(b, pts) { pts.forEach(function (p) { b[0][0] = Math.min(b[0][0], p[0]); b[0][1] = Math.min(b[0][1], p[1]); b[1][0] = Math.max(b[1][0], p[0]); b[1][1] = Math.max(b[1][1], p[1]); }); return b; }
  function boundsFor(F) {
    if (S.camera && S.camera.bounds) return S.camera.bounds;
    if (F && F.bounds && storyFlow()) {
      var fb = [[F.bounds[0][0], F.bounds[0][1]], [F.bounds[1][0], F.bounds[1][1]]], sc = S.layer === "flow" ? schoolOf() : null;
      if (sc) extend(fb, [sc[1]]); else (home() || { outline: [] }).outline.forEach(function (r) { extend(fb, r); });
      return fb;
    }
    if (S.flow) return CITY;
    var d = home();
    // a step with "zoom": "district" frames its district's outline, not the city (Bryan, 2026-12-14, on 1.4's school
    // trips by home community: "I thought I changed this story so we start zoomed in and don't do the overview until
    // the end")
    if (d && S.zoom === "district") { var bz = [[180, 90], [-180, -90]]; d.outline.forEach(function (ring) { extend(bz, ring); }); return bz; }
    if (!d || S.layer === "areas" || S.layer === "pair") return CITY;
    var b = [[180, 90], [-180, -90]];
    d.outline.forEach(function (ring) { extend(b, ring); });
    // every bubble inside the frame, not only the biggest six (a phone cut the 886 bubble at its right edge)
    if (S.layer === "dest") extend(b, d.dest.map(function (x) { return D.hoods[x[0]][1]; }));
    if (S.layer === "lines") lineFeatures().features.forEach(function (f) { extend(b, f.geometry.coordinates); });
    return b;
  }
  function apply(opts) {
    opts = opts || {};
    fig.setAttribute("data-group", S.group); fig.setAttribute("data-measure", S.measure); fig.setAttribute("data-layer", S.layer);
    fig.querySelectorAll(".cct-group button").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-v") === S.group ? "true" : "false"); });
    fig.querySelectorAll(".cct-measure button").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-v") === S.measure ? "true" : "false"); });
    fig.querySelector(".cct-key").innerHTML = keyHtml();
    fig.querySelector(".cct-city").innerHTML = cityHtml();
    if (pop) pop.remove();
    renderPanel();
    if (!map || !map.sfReady) return Promise.resolve();
    var fk = flowKey();
    // a flow going out stays on screen until the next step has drawn; draw2 clears it then
    if (!fk) { flowData = null; fig.removeAttribute("data-flow"); }
    else return sfRiders.load(fk).then(function (e) { if (flowKey() === fk) { flowData = e; renderPanel(); fig.querySelector(".cct-key").innerHTML = keyHtml(); } return draw2(opts); }, function () { flowData = null; return draw2(opts); });
    return draw2(opts);
  }
  // the pair layer: two small maps in the room the words and the key leave, made the first time a step asks
  var pairMaps = null;
  // Kept to the mainland, so a small map's width goes to the streets. A bubble with room prints its figure inside; a
  // smaller one's goes below it.
  // San Francisco with Treasure Island, sfMap.CITY's bounds (the north edge at 37.814 cut the island off)
  var PAIR = [[-122.515, 37.705], [-122.355, 37.835]], pairK = function (z) { return 0.3 + 0.15 * (z - 9); };
  // The pair maps' bubbles (Bryan, 2026-12-15, on the all-high-schools step: "each school has a label and lay out the
  // labels so that they don't overlap. And please put all of the minutes inside the bubbles, instead of flying
  // outside"): each bubble's radius goes with the root of its students, at least PAIR_RMIN px so its minutes fit inside,
  // on one line ("18 min") where they fit, else on two ("18" over "min"); the figure in white or dark ink by its fill.
  // Each one's name is set by placePairLabels.
  var PAIR_RMIN = 16, PAIR_FONT = 10.5;
  function pairFeatures(k, z) {
    var cuts = MS.crowd.cuts, kz = pairK(z);
    return { type: "FeatureCollection", features: D.pair[k].slice().sort(function (a, b) { return b[3] - a[3]; }).map(function (r) {
      var b = r[4] == null ? -1 : bin(r[4], cuts), rad = Math.max(PAIR_RMIN, kz * Math.sqrt(r[3])), fig = b >= 0 ? areaLabel("crowd", r[4]) : "";
      if (fig && !fitsIn(fig, PAIR_FONT, rad)) fig = fig.replace(" ", "\\n");
      var fill = b < 0 ? "#d6dde4" : D.colors[b];
      return { type: "Feature", geometry: { type: "Point", coordinates: r[2] }, properties: { name: r[1], n: r[3], fill: fill, ink: inkOn(fill), rad: rad,
        label: fig, tag: r[1].replace(/ High$/, ""), to: [0, 0] } };
    }) };
  }
  // Bubbles that would overlap are eased apart (Bryan, 2026-12-15, on the all-high-schools step: no overlap), so no
  // bubble hides another's minutes: each pair closer than its two radii and a 2 px gap is pushed apart along the line
  // between them, the smaller one moving most, and kept inside the map. A bubble that moved over 2 px keeps a dot at
  // its school and a leader from it to the bubble's edge. Sets each feature's drawn point; returns the dots and leaders.
  function spreadPair(m, fc) {
    var W = m.getContainer().clientWidth, H = m.getContainer().clientHeight, GAP = 2;
    var P = fc.features.map(function (f) { var q = m.project(f.geometry.coordinates); return { x: q.x, y: q.y, x0: q.x, y0: q.y, r: f.properties.rad }; });
    for (var it = 0; it < 400; it++) {
      var moved = false;
      for (var i = 0; i < P.length; i++) for (var j = i + 1; j < P.length; j++) {
        var a = P[i], b = P[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), need = a.r + b.r + GAP;
        if (d >= need - 0.01) continue;
        if (d < 0.01) { dx = j % 2 ? 1 : -1; dy = 0.3; d = Math.hypot(dx, dy); }
        var push = need - d + 0.05, wa = b.r * b.r / (a.r * a.r + b.r * b.r);
        a.x -= dx / d * push * wa; a.y -= dy / d * push * wa;
        b.x += dx / d * push * (1 - wa); b.y += dy / d * push * (1 - wa);
        moved = true;
      }
      P.forEach(function (q) { q.x = Math.max(q.r + 1, Math.min(W - q.r - 1, q.x)); q.y = Math.max(q.r + 1, Math.min(H - q.r - 1, q.y)); });
      if (!moved) break;
    }
    var marks = []; m.__pairSpread = [];
    fc.features.forEach(function (f, i) {
      var q = P[i], dd = Math.hypot(q.x - q.x0, q.y - q.y0);
      if (dd <= 0.5) return;
      var at = m.unproject([q.x, q.y]); f.geometry = { type: "Point", coordinates: [at.lng, at.lat] };
      if (dd <= 2) return;
      var true0 = m.unproject([q.x0, q.y0]), e = m.unproject([q.x + (q.x0 - q.x) / dd * q.r, q.y + (q.y0 - q.y) / dd * q.r]);
      marks.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [true0.lng, true0.lat] } });
      if (dd > q.r) {
        marks.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[true0.lng, true0.lat], [e.lng, e.lat]] } });
        m.__pairSpread.push([q.x0, q.y0, q.x + (q.x0 - q.x) / dd * q.r, q.y + (q.y0 - q.y) / dd * q.r]);
      }
    });
    return marks;
  }
  // Each bubble's name beside it, wherever it covers no other name, no bubble, the key, the pane's title or the story's
  // words, and stays on the map; failing that, a little further off with a leader to its bubble. Biggest bubbles
  // first. Sets each feature's name offset (to, [x, y] in ems) and returns the leaders; m.__pairLabels keeps the boxes, for tests.
  function placePairLabels(m, fc) {
    var W = m.getContainer().clientWidth, H = m.getContainer().clientHeight, mr = m.getContainer().getBoundingClientRect();
    var ctx = document.createElement("canvas").getContext("2d"); ctx.font = "bold 11px 'Noto Sans', sans-serif";
    var blocks = [], circles = fc.features.map(function (f) { var q = m.project(f.geometry.coordinates); return [q.x, q.y, f.properties.rad + 1.5]; });
    [fig.querySelector(".cct-key"), m.getContainer().parentNode.querySelector("p")].forEach(function (e) {
      if (!e || !e.offsetParent || !e.textContent.trim()) return;
      var r = e.getBoundingClientRect(); blocks.push([r.left - mr.left - 3, r.top - mr.top - 3, r.right - mr.left + 3, r.bottom - mr.top + 3]);
    });
    if (cover) blocks.push([cover.left - mr.left, cover.top - mr.top, cover.right - mr.left, cover.bottom - mr.top]);
    else if (wordsPad) {
      if (wordsPad.left > 150) blocks.push([0, 0, wordsPad.left - 20 - mr.left, H]);
      if (wordsPad.bottom > 150) blocks.push([0, H - wordsPad.bottom + 20, W, H]);
    }
    var ov = function (a, b) { return Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + 2) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + 2); };
    var ovc = function (a, c) { var nx = Math.max(a[0], Math.min(c[0], a[2])), ny = Math.max(a[1], Math.min(c[1], a[3])), d = Math.hypot(nx - c[0], ny - c[1]); return d < c[2] + 1 ? (c[2] + 1 - d) * 40 : 0; };
    var off = function (a) { return Math.max(0, 3 - a[0]) + Math.max(0, a[2] - W + 3) + Math.max(0, 3 - a[1]) + Math.max(0, a[3] - H + 3); };
    // the leaders from eased bubbles back to their schools (spreadPair) count as leaders a name's may not cross
    var leads = [], out = [], segs = (m.__pairSpread || []).slice();
    // a name's leader (from its bubble's edge to the nearest point of its box), and whether two segments cross: a
    // leader that crosses another one, or runs through another name, costs heavily (as the step callouts' leaders do)
    var leadOf = function (c, b) {
      var nx = Math.max(b[0], Math.min(c[0], b[2])), ny = Math.max(b[1], Math.min(c[1], b[3])), dl = Math.hypot(nx - c[0], ny - c[1]) || 1;
      return [c[0] + (nx - c[0]) / dl * c[2], c[1] + (ny - c[1]) / dl * c[2], nx, ny];
    };
    var side = function (ax, ay, bx, by, px, py) { return (bx - ax) * (py - ay) - (by - ay) * (px - ax); };
    var cross = function (p, q) {
      return side(p[0], p[1], p[2], p[3], q[0], q[1]) * side(p[0], p[1], p[2], p[3], q[2], q[3]) < 0 && side(q[0], q[1], q[2], q[3], p[0], p[1]) * side(q[0], q[1], q[2], q[3], p[2], p[3]) < 0;
    };
    var through = function (g, o) {
      for (var k = 1; k < 10; k++) { var x = g[0] + (g[2] - g[0]) * k / 10, y = g[1] + (g[3] - g[1]) * k / 10; if (x > o[0] && x < o[2] && y > o[1] && y < o[3]) return true; }
      return false;
    };
    // each bubble's minutes, which no name may cover (the names are drawn on one line, as measured here)
    var figs = fc.features.map(function (f, i) { var c = circles[i], t = String(f.properties.label || "").split("\\n"), w = 0; ctx.font = "bold " + PAIR_FONT + "px 'Noto Sans', sans-serif";
      t.forEach(function (x) { w = Math.max(w, ctx.measureText(x).width); }); ctx.font = "bold 11px 'Noto Sans', sans-serif";
      return f.properties.label ? [c[0] - w / 2 - 2, c[1] - PAIR_FONT * t.length / 2 - 2, c[0] + w / 2 + 2, c[1] + PAIR_FONT * t.length / 2 + 2] : null; }).filter(Boolean);
    // Names go biggest bubble first, then three passes take each name up again and put it back where it costs least
    // with all the others in place, so a small bubble placed last isn't left with only bad spots.
    var spread = segs.slice(), got = [], gotLead = [];
    var place = function (i) {
      var f = fc.features[i], c = circles[i], w = ctx.measureText(f.properties.tag).width + 6, h = 15, best = null;
      var others = got.filter(function (x, j) { return x && j !== i; }), ls = spread.concat(gotLead.filter(function (x, j) { return x && j !== i; }));
      [3, 10, 20, 34, 52, 76, 104, 136].some(function (d) {
        for (var t = 0; t < 32; t++) {
          var u = Math.cos(t * Math.PI / 16), v = Math.sin(t * Math.PI / 16);
          var cx = c[0] + u * (c[2] + d + w / 2), cy = c[1] + v * (c[2] + d + h / 2), b = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
          var cost = 1e5 * off(b) + d;
          others.forEach(function (o) { cost += 200 * ov(b, o); });
          figs.forEach(function (o) { cost += 400 * ov(b, o); });
          blocks.forEach(function (o) { cost += 50 * ov(b, o); });
          circles.forEach(function (o) { cost += 20 * ovc(b, o); });
          if (d > 10) {
            var g = leadOf(c, b);
            ls.forEach(function (o) { if (cross(g, o)) cost += 5000; });
            others.forEach(function (o) { if (through(g, o)) cost += 2000; });
            // or runs across another bubble
            circles.forEach(function (o, j) {
              if (j === i) return;
              var vx = g[2] - g[0], vy = g[3] - g[1], L2 = vx * vx + vy * vy || 1, tt = Math.max(0, Math.min(1, ((o[0] - g[0]) * vx + (o[1] - g[1]) * vy) / L2));
              if (Math.hypot(g[0] + vx * tt - o[0], g[1] + vy * tt - o[1]) < o[2] - 2.5) cost += 6000;
            });
          }
          if (!best || cost < best.cost) best = { cost: cost, b: b, d: d };
        }
        return best.cost < 30;
      });
      got[i] = best.b; gotLead[i] = best.d > 10 ? leadOf(c, best.b) : null;
    };
    fc.features.forEach(function (f, i) { place(i); });
    for (var pass = 0; pass < 3; pass++) fc.features.forEach(function (f, i) { place(i); });
    fc.features.forEach(function (f, i) {
      var c = circles[i], bb = got[i], g = gotLead[i], bx = (bb[0] + bb[2]) / 2, by = (bb[1] + bb[3]) / 2;
      f.properties.to = [(bx - c[0]) / 11, (by - c[1]) / 11];
      out.push({ name: f.properties.name, box: bb, lead: g });
      if (g) {
        var a0 = m.unproject([g[0], g[1]]), a1 = m.unproject([g[2], g[3]]);
        leads.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[a0.lng, a0.lat], [a1.lng, a1.lat]] } });
      }
    });
    m.__pairLabels = { labels: out, spread: m.__pairSpread || [], bubbles: fc.features.map(function (f, i) { return { name: f.properties.name, x: circles[i][0], y: circles[i][1], r: f.properties.rad, label: f.properties.label }; }) };
    return { type: "FeatureCollection", features: leads };
  }
  function drawPair(opts) {
    var box = fig.querySelector(".cct-pair"), p = opts.padding || defPad();
    box.hidden = false;
    // a step may ask for one of the two maps alone (S.pane)
    var panes = [].map.call(box.querySelectorAll("[data-pair]"), function (d) { return d.getAttribute("data-pair"); });
    var shown = function (k) { return !S.pane || S.pane === k; };
    [].forEach.call(box.querySelectorAll(".cct-pane"), function (pe, i) { pe.hidden = !shown(panes[i]); });
    fig.setAttribute("data-pane", S.pane || "both");
    // the key sits over the top (across it on a phone, at the right on a laptop), so the two maps start below it
    var keyEl = fig.querySelector(".cct-key"), kr = keyEl && keyEl.offsetParent ? keyEl.getBoundingClientRect() : null, kb = kr ? kr.bottom - box.getBoundingClientRect().top : 0;
    // A map shown alone (S.pane) in a story takes the whole frame, its title over the map, and the story fit frames the
    // city in it at 90% like every other story map, the words and key over it (Bryan, 2026-12-14, on 1.4's "If we zoom
    // out to all high schools": "This map is still way too small", and "it's okay to be behind the text boxes").
    var alone = !!S.pane && !!opts.words;
    box.classList.toggle("cct-pair-alone", alone);
    // on a phone a map shown alone has its title under the key, clear of the flow story's two buttons over the frame's top
    // (Skip to End and Open Interactive Map, src/open-map-link.mjs)
    [].forEach.call(box.querySelectorAll(".cct-pane p"), function (t) { t.style.top = alone && kb > 0 && window.innerWidth <= 760 && root.classList.contains("cc-flow") ? Math.round(kb + 6) + "px" : ""; });
    box.style.padding = alone ? "0" : (p.top + 4) + "px " + (p.right + 4) + "px " + (p.bottom + 4) + "px " + (p.left + 4) + "px";
    if (!alone && kb > p.top - 4) box.style.paddingTop = kb + 8 + "px";
    // the room left for the two maps: side by side if it's wider than tall, else stacked
    var cs = getComputedStyle(box), rw = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), rh = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    box.classList.toggle("cct-pair-col", rw < rh);
    var fit = function (m, k) {
      m.resize(); m.fitBounds(PAIR, { padding: 2, duration: 0 });
      var fc = pairFeatures(k, m.getZoom()), marks = spreadPair(m, fc), leads = placePairLabels(m, fc);
      leads.features = leads.features.concat(marks);
      m.getSource("p").setData(fc); m.getSource("pt-lead").setData(leads);
    };
    if (!pairMaps) pairMaps = [].map.call(box.querySelectorAll("[data-pair]"), function (d) {
      var k = d.getAttribute("data-pair"), m = sfMap.create(d, { bounds: PAIR, padding: function () { return 6; }, interactive: false });
      return new Promise(function (ok) { if (!m) return ok(null); m.on("load", function () {
        m.addSource("p", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addSource("pt-lead", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addSource("o", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: [].concat.apply([], Object.keys(D.districts).map(function (id) { return D.districts[id].outline; })) } } });
        m.addLayer({ id: "o", type: "line", source: "o", paint: { "line-color": "#8a929c", "line-width": 1, "line-opacity": k === "school" ? 0 : 0.8 } });
        m.addLayer({ id: "p", type: "circle", source: "p", layout: { "circle-sort-key": ["-", 0, ["get", "n"]] },
          paint: { "circle-radius": ["get", "rad"], "circle-color": ["get", "fill"], "circle-opacity": 0.9, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } });
        // each bubble's name where placePairLabels set it, every one drawn, with a leader where it sits off its bubble
        m.addLayer({ id: "pt-lead", type: "line", source: "pt-lead", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#15181c", "line-width": 1 } });
        // a dot at a school whose bubble was eased off it
        m.addLayer({ id: "pt-dot", type: "circle", source: "pt-lead", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 2, "circle-color": "#15181c" } });
        m.addLayer({ id: "pt", type: "symbol", source: "p", layout: { "text-field": ["get", "tag"], "text-size": 11, "text-font": ["Noto Sans Bold"], "text-max-width": 40, "text-anchor": "center", "text-offset": ["array", "number", 2, ["get", "to"]], "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
        m.addLayer({ id: "pl", type: "symbol", source: "p", layout: { "text-field": ["get", "label"], "text-size": PAIR_FONT, "text-line-height": 1, "text-font": ["Noto Sans Bold"], "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": ["get", "ink"] } });
        m.once("idle", function () { ok(m); }); m.triggerRepaint();
      }); });
    });
    return Promise.all(pairMaps).then(function (ms) {
      return Promise.all(ms.map(function (m, i) { if (!m || !shown(panes[i])) return 0; fit(m, panes[i]); return new Promise(function (ok) { m.once("idle", ok); m.triggerRepaint(); }).then(function () { return m.queryRenderedFeatures({ layers: ["p"] }).length; }); }));
    }).then(function (ns) { fig.setAttribute("data-drawn", ns.join("+")); });
  }
  // The story's flow draws only what its words ask for: the line badges without their riders, no branch-point riders,
  // and the step's callouts (S.callout, flowCallouts). The explorable map keeps its figures.
  var FLOW_CALLOUTS = ${flowCallouts.toString()}, callouts = [], calloutSet = [], calloutHooked = false;
  // Where a callout or a label may go (Bryan, 2026-12-15: "Any time you add callouts, please do layout to try and avoid
  // covering key areas (i.e. don't overlap the routes you're trying to talk about, or labels for the key routes, or the
  // tract we're focusing on)"): what to keep off, in the map's pixels at the camera it has now. rects are
  // [x0, y0, x1, y1, weight a covered pixel]: the story's words, the key, the title, the step's area's outline and its
  // name, the key lines' badges and the schools' names; pts are [x, y, weight] points every 4 px along the flow's
  // lines, heavy on the key lines (those with a badge) and light on the rest.
  var lastFlow = null, wordsPad = null, schoolBoxes = [];
  // a census tract's shape (D.tractMap.shapes: [id, MultiPolygon coordinates]) and the point its callout points at: the
  // area centroid of its biggest polygon, or where that falls outside the shape, the middle of the widest stretch of
  // the shape across its middle
  var tractShape = function (id) { var sh = D.tractMap.shapes; for (var i = 0; i < sh.length; i++) if (sh[i][0] === id) return sh[i][1]; return null; };
  var inRings = function (rings, p) {
    var c = false;
    rings.forEach(function (r) { for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } });
    return c;
  };
  function tractPoint(mp) {
    var best = null, bestA = -1;
    mp.forEach(function (poly) {
      var r = poly[0], a = 0, x = 0, y = 0;
      for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var f = r[j][0] * r[i][1] - r[i][0] * r[j][1]; a += f; x += (r[j][0] + r[i][0]) * f; y += (r[j][1] + r[i][1]) * f; }
      if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = { poly: poly, c: a ? [x / (3 * a), y / (3 * a)] : r[0] }; }
    });
    if (!best) return null;
    if (inRings(best.poly, best.c)) return best.c;
    var ys = best.poly[0].map(function (p) { return p[1]; }), my = (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2, xs = [];
    best.poly.forEach(function (r) { for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var a = r[i], b = r[j]; if ((a[1] > my) !== (b[1] > my)) xs.push(a[0] + (my - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); } });
    xs.sort(function (a, b) { return a - b; });
    var w = -1, at = best.c;
    for (var k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > w) { w = xs[k + 1] - xs[k]; at = [(xs[k] + xs[k + 1]) / 2, my]; }
    return at;
  }
  // the step's tract callouts, as placeCallouts takes them
  function areaCallouts() {
    if (S.layer !== "areas" || !S.callouts || !S.callouts.length) return [];
    return S.callouts.map(function (c) {
      var mp = tractShape(String(c.tract)), at = mp && tractPoint(mp);
      return at ? { k: "tract-" + c.tract, at: at, text: String(c.text || ""), color: "#15181c", shape: mp } : null;
    }).filter(Boolean);
  }
  function layoutObstacles() {
    var W = el.clientWidth, H = el.clientHeight, mr = el.getBoundingClientRect(), rects = [], pts = [];
    var P = function (c) { var q = map.project(c); return [q.x, q.y]; };
    [fig.querySelector(".cct-key"), fig.querySelector(".cct-title")].forEach(function (e) {
      if (!e || !e.offsetParent || !e.innerHTML) return;
      var r = e.getBoundingClientRect(); if (r.height) rects.push([r.left - mr.left - 4, r.top - mr.top - 4, r.right - mr.left + 4, r.bottom - mr.top + 4, 400]);
    });
    if (cover) rects.push([cover.left - 6, cover.top - 6, cover.right + 6, cover.bottom + 6, 400]);
    // the room the camera leaves for the story's words (a laptop's box at the left, a phone's across the foot)
    var wp = wordsPad;
    if (wp && !cover) {
      if (wp.left > 150) rects.push([0, 0, wp.left - 20, H, 400]);
      if (wp.right > 150) rects.push([W - wp.right + 20, 0, W, H, 400]);
      if (wp.bottom > 150) rects.push([0, H - wp.bottom + 20, W, H, 400]);
      if (wp.top > 150) rects.push([0, 0, W, wp.top - 20, 400]);
    }
    // the flow story's Skip to End button, over the frame's top right
    if (STORY && document.documentElement.classList.contains("cc-flow")) rects.push([W - 150, 0, W, 60, 60]);
    // and its Open Interactive Map button, over the frame's top left (src/open-map-link.mjs)
    if (STORY && document.documentElement.classList.contains("cc-flow")) rects.push([0, 0, 230, 60, 60]);
    // the step's area: its outline's box, and its name under its middle (the cc-dname layer: 15 px, 1.3 em down)
    var d = home();
    if (d && d.outline && d.outline.length) {
      var xs = [], ys = [];
      d.outline.forEach(function (ring) { ring.forEach(function (c) { var q = P(c); xs.push(q[0]); ys.push(q[1]); }); });
      rects.push([Math.min.apply(null, xs) - 4, Math.min.apply(null, ys) - 4, Math.max.apply(null, xs) + 4, Math.max.apply(null, ys) + 4, 40]);
    }
    var dn = map.getSource("cc-dname") && map.getSource("cc-dname")._data, dnf = dn && dn.features && dn.features[0];
    if (dnf) { var q0 = P(dnf.geometry.coordinates), nw = 0.62 * 15 * String(dnf.properties.name).length + 8; rects.push([q0[0] - nw / 2, q0[1] + 17, q0[0] + nw / 2, q0[1] + 40, 40]); }
    // the key lines' badges (src/muni-routes.mjs draws each 17 px high and 8 + 7 px a character wide)
    var keys = {};
    if (lastFlow && map.getLayoutProperty("rf-label", "visibility") !== "none") lastFlow.lb.features.forEach(function (f) {
      var q = P(f.geometry.coordinates), l = String(f.properties.l), w = f.properties.by === 0 ? 17 : Math.max(17, 8 + 7 * l.length);
      keys[l] = 1;
      rects.push([q[0] - w / 2 - 3, q[1] - 11.5, q[0] + w / 2 + 3, q[1] + 11.5, 400]);
    });
    schoolBoxes.forEach(function (b) { rects.push([b[0], b[1], b[2], b[3], 40]); });
    // the tracts the step's callouts name: no callout covers any of them, its own included
    calloutSet.forEach(function (c) {
      if (!c.shape) return;
      var xs = [], ys = [];
      c.shape.forEach(function (poly) { poly[0].forEach(function (ll) { var q = P(ll); xs.push(q[0]); ys.push(q[1]); }); });
      rects.push([Math.min.apply(null, xs) - 5, Math.min.apply(null, ys) - 5, Math.max.apply(null, xs) + 5, Math.max.apply(null, ys) + 5, 400]);
    });
    if (lastFlow) lastFlow.fc.features.forEach(function (f) {
      var c = f.geometry.coordinates.map(P), wt = keys[String(f.properties.l)] ? 400 : 8;
      for (var i = 1; i < c.length; i++) {
        var n = Math.max(1, Math.ceil(Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]) / 4));
        for (var j = 0; j < n; j++) pts.push([c[i - 1][0] + (c[i][0] - c[i - 1][0]) * j / n, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * j / n, wt]);
      }
    });
    return { W: W, H: H, rects: rects, pts: pts };
  }
  // the box of size w by h, around the point a, that covers least: tried at 48 headings and growing distances, each
  // place's cost what it covers (a covered pixel or point at its weight), anything off the frame, and its distance.
  // Legibility comes first (Bryan, 2026-12-15: "Please make sure callouts are laid out more legibly"): a box touching
  // another callout, or within 4 px of one, or a leader crossing another callout's leader or box, costs more than any
  // other place could.
  var near = function (b, r, g) { return Math.max(0, Math.min(b[2], r[2] + g) - Math.max(b[0], r[0] - g)) * Math.max(0, Math.min(b[3], r[3] + g) - Math.max(b[1], r[1] - g)); };
  var segCross = function (p, q, a, b) { var d = function (u, v, w) { return (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]); }; return d(p, q, a) * d(p, q, b) < 0 && d(a, b, p) * d(a, b, q) < 0; };
  var segBox = function (p, q, b) {
    if (p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]) return true;
    var c = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
    return c.some(function (u, k) { return segCross(p, q, u, c[(k + 1) % 4]); });
  };
  var tip = function (a, b) { return [Math.max(b[0], Math.min(a[0], b[2])), Math.max(b[1], Math.min(a[1], b[3]))]; };
  function placeBox(a, w, h, ob, taken, leads) {
    var best = null;
    [10, 22, 38, 60, 88, 124, 168, 220, 280].forEach(function (d) {
      for (var t = 0; t < 48; t++) {
        var u = Math.cos(t * Math.PI / 24), v = Math.sin(t * Math.PI / 24);
        var cx = a[0] + u * (d + w / 2), cy = a[1] + v * (d + h / 2), b = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], e = tip(a, b);
        var cost = 1e4 * (Math.max(0, 4 - b[0]) + Math.max(0, b[2] - ob.W + 4) + Math.max(0, 4 - b[1]) + Math.max(0, b[3] - ob.H + 4)) + 1.5 * d;
        ob.rects.forEach(function (r) { cost += r[4] * near(b, r, 0); });
        taken.forEach(function (r) { cost += 1e4 * near(b, r, 4); if (segBox(a, e, r)) cost += 5e4; });
        leads.forEach(function (l) { if (segCross(a, e, l[0], l[1])) cost += 5e4; if (segBox(l[0], l[1], b)) cost += 5e4; });
        ob.pts.forEach(function (p) { if (p[0] > b[0] - 2 && p[0] < b[2] + 2 && p[1] > b[1] - 2 && p[1] < b[3] + 2) cost += p[2]; });
        if (!best || cost < best.cost) best = { cost: cost, b: b };
      }
    });
    placeBox.cost = best.cost;
    return best.b;
  }
  // each callout set by placeBox, with a leader from its box to its point; laid out again whenever the camera stops
  // or the frame changes size. A callout on a line's badge (c.badge, the badge's [width, height]) starts its leader at
  // the badge's edge, with no dot. Its words keep the step's line breaks.
  function placeCallouts() {
    callouts.forEach(function (m) { m.remove(); });
    callouts = [];
    if (!calloutSet.length) return;
    var ob = layoutObstacles();
    // every callout made and measured first, then laid out in whichever order costs least in all (up to 4 callouts,
    // every order; a callout placed first could otherwise take the only clear place another's leader needs)
    var items = calloutSet.map(function (c) {
      var el2 = document.createElement("div");
      el2.className = "cct-callout";
      el2.setAttribute("data-k", c.k);
      el2.innerHTML = '<svg width="1" height="1" aria-hidden="true"><line stroke="#15181c" stroke-width="1.3"></line>' + (c.badge ? "" : '<circle r="2.6" fill="#15181c" stroke="#ffffff" stroke-width="1"></circle>') +
        '</svg><span style="color:' + c.color + '">' + String(c.text).split("\\n").map(esc).join("<br>") + "</span>";
      var m = new maplibregl.Marker({ element: el2, anchor: "top-left" }).setLngLat(c.at).addTo(map);
      var sp = el2.querySelector("span"), q = map.project(c.at);
      callouts.push(m);
      return { c: c, el: el2, sp: sp, a: [q.x, q.y], w: sp.offsetWidth, h: sp.offsetHeight };
    });
    var orders = [[]];
    items.forEach(function (x, k) { var next = []; orders.forEach(function (o) { for (var p = 0; p <= o.length; p++) next.push(o.slice(0, p).concat([k], o.slice(p))); }); orders = next; });
    if (items.length > 4) orders = [items.map(function (x, k) { return k; })];
    var best = null;
    orders.forEach(function (o) {
      var taken = [], leads = [], boxes = [], total = 0;
      o.forEach(function (k) { var it = items[k], b = placeBox(it.a, it.w, it.h, ob, taken, leads); total += placeBox.cost; boxes[k] = b; taken.push(b); leads.push([it.a, tip(it.a, b)]); });
      if (!best || total < best.total) best = { total: total, boxes: boxes };
    });
    items.forEach(function (it, k) {
      var c = it.c, a = it.a, b = best.boxes[k], e = tip(a, b), s0 = [0, 0];
      if (c.badge) {
        // where the leader leaves the badge's box, on its way to the words
        var dx = e[0] - a[0], dy = e[1] - a[1], kk = Math.min(dx ? c.badge[0] / 2 / Math.abs(dx) : Infinity, dy ? c.badge[1] / 2 / Math.abs(dy) : Infinity, 1);
        s0 = [dx * kk, dy * kk];
      }
      it.sp.style.left = (b[0] - a[0]).toFixed(1) + "px"; it.sp.style.top = (b[1] - a[1]).toFixed(1) + "px";
      var ln = it.el.querySelector("line");
      ln.setAttribute("x1", s0[0].toFixed(1)); ln.setAttribute("y1", s0[1].toFixed(1));
      ln.setAttribute("x2", (e[0] - a[0]).toFixed(1)); ln.setAttribute("y2", (e[1] - a[1]).toFixed(1));
    });
    fig.setAttribute("data-callout-cost", Math.round(best.total));
    // what the layout weighed, for tests and debugging
    window.__ccLayout = { ob: ob, items: items.map(function (it) { return { k: it.c.k, a: it.a, w: it.w, h: it.h }; }), boxes: best.boxes, total: best.total };
  }
  // the flow line a step picks out: "hilite" as a line's name (Bryan, 2026-12-15: "hilite": "48"), or the line a
  // note's callout names, since the words are about it
  function lineHilite() {
    if (typeof S.hilite === "string" && S.hilite) return S.hilite;
    if (S.layer === "flow" && S.callout === "note" && S.calloutLine) return String(S.calloutLine);
    return null;
  }
  function hookCallouts() {
    if (calloutHooked) return;
    calloutHooked = true;
    map.on("moveend", function () { if (calloutSet.length) placeCallouts(); });
    map.on("resize", function () { if (calloutSet.length) placeCallouts(); });
  }
  function drawCallouts(F) {
    // a school's flow in the story carries no figures either (Bryan, 2026-12-12: "Don't put numbers on the sankey -- too confusing")
    var school = inStory() && S.layer === "flow" && flowGroup() === "school", story = flowMode() === "share" || school;
    if (map.getLayer("rf-label")) map.setLayoutProperty("rf-label", "text-field", story ? "" : ["get", "n"]);
    if (map.getLayer("rf-br")) map.setLayoutProperty("rf-br", "visibility", story ? "none" : "visible");
    calloutSet = [];
    lastFlow = F || null;
    hookCallouts();
    var ac = areaCallouts();
    // their tracts outlined, thin, so a reader finds each (the step's own tract keeps its heavier outline)
    if (map.getSource("cc-co")) map.getSource("cc-co").setData({ type: "FeatureCollection", features: ac.filter(function (c) { return c.k !== "tract-" + S.tract; }).map(function (c) {
      return { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: c.shape } }; }) });
    if (ac.length) { calloutSet = ac; placeCallouts(); return; }
    var g = flowData && flowData[school ? "school" : "commute"];
    if (!story || !F || !g || !g.lines.length) { placeCallouts(); return; }
    var top = school ? S.calloutLine : g.lines[0][0];
    var st = F.fc.features.map(function (f) { return { l: f.properties.l, r: f.properties.r, v: f.properties.v, c: f.properties.c, co: f.geometry.coordinates }; });
    calloutSet = FLOW_CALLOUTS(st, S.callout, top, S.compare, S.calloutText);
    // a note on a line points at the line's badge, the label the reader finds it by (Bryan, 2026-12-15, on the 48)
    calloutSet.forEach(function (c) {
      if (c.k !== "note") return;
      var lb = F.lb.features.filter(function (f) { return String(f.properties.l) === String(top); })[0];
      if (!lb) return;
      var l = String(lb.properties.l), k = lineHilite() === l ? sfRiders.HILITE_LABEL : 1;
      c.at = lb.geometry.coordinates;
      c.badge = [k * (lb.properties.by === 0 ? 17 : Math.max(17, 8 + 7 * l.length)) + 4, k * 17 + 4];
    });
    placeCallouts();
  }
  // The schools' names: each beside its ring on whichever side keeps it on screen and clear of the other names, the
  // other rings, the key and the story's words box; failing every side, a little further off with a leader line to its
  // ring (Bryan, 2026-12-14, on Story 3: "O'Connell High" sat on "Mission High" and ran off a phone's right edge). Worked
  // out at the camera the step lands on.
  var cover = null, SFONT = 13, SRING = 12;
  function placeSchools(ring, cam, F) {
    var W = el.clientWidth, H = el.clientHeight, c = cam.center, cz = merc(c.lng != null ? [c.lng, c.lat] : c, cam.zoom), z = cam.zoom;
    var proj = function (ll) { var q = merc(ll, z); return [q[0] - cz[0] + W / 2, q[1] - cz[1] + H / 2]; };
    var unproj = function (q) { return unmerc([q[0] + cz[0] - W / 2, q[1] + cz[1] - H / 2], z); };
    var ctx = document.createElement("canvas").getContext("2d"); ctx.font = "bold " + SFONT + "px 'Noto Sans', sans-serif";
    var mr = el.getBoundingClientRect(), blocks = [];
    var keyEl = fig.querySelector(".cct-key");
    if (keyEl && keyEl.offsetParent && keyEl.innerHTML) { var kr = keyEl.getBoundingClientRect(); blocks.push([kr.left - mr.left, kr.top - mr.top, kr.right - mr.left, kr.bottom - mr.top]); }
    if (cover) blocks.push([cover.left, cover.top, cover.right, cover.bottom]);
    // with no box sent, the room the camera leaves for the story's words (layoutObstacles does the same)
    var wp = wordsPad;
    if (wp && !cover) {
      if (wp.left > 150) blocks.push([0, 0, wp.left - 20, H]);
      if (wp.bottom > 150) blocks.push([0, H - wp.bottom + 20, W, H]);
    }
    // the flow's line badges (src/muni-routes.mjs: 17 px high, 8 + 7 px a character wide)
    if (F) F.lb.features.forEach(function (f) {
      var q = proj(f.geometry.coordinates), l = String(f.properties.l), w = f.properties.by === 0 ? 17 : Math.max(17, 8 + 7 * l.length);
      blocks.push([q[0] - w / 2 - 2, q[1] - 10.5, q[0] + w / 2 + 2, q[1] + 10.5]);
    });
    var at = ring.map(function (x) { return proj(x[1]); }), ringBase = blocks.length;
    // the flow's lines, a point every 4 px, so a name sits off the lines it is drawn with too
    var lp = [];
    if (F) F.fc.features.forEach(function (f) {
      var c = f.geometry.coordinates.map(proj);
      for (var i = 1; i < c.length; i++) {
        var n = Math.max(1, Math.ceil(Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]) / 4));
        for (var j = 0; j < n; j++) lp.push([c[i - 1][0] + (c[i][0] - c[i - 1][0]) * j / n, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * j / n]);
      }
    });
    at.forEach(function (q) { blocks.push([q[0] - SRING, q[1] - SRING, q[0] + SRING, q[1] + SRING]); });
    var over = function (a, b) { return Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + 3) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + 3); };
    var off = function (a) { return Math.max(0, -a[0] + 2) + Math.max(0, a[2] - W + 2) + Math.max(0, -a[1] + 2) + Math.max(0, a[3] - H + 2); };
    // each side as MapLibre names the label's anchor: the name to the ring's right is anchored at its left, and so on
    var DIRS = [[1, 0, "left"], [-1, 0, "right"], [0, 1, "top"], [0, -1, "bottom"], [1, -1, "bottom-left"], [-1, -1, "bottom-right"], [1, 1, "top-left"], [-1, 1, "top-right"]], points = [], leads = [];
    ring.forEach(function (x, i) {
      var q = at[i], w = 1.1 * ctx.measureText(x[0]).width + 4, h = 1.2 * SFONT + 4, best = null;
      [SRING + 3, 2.4 * (SRING + 3), 4 * (SRING + 3)].some(function (d) {
        DIRS.forEach(function (v) {
          // the box's side nearest the ring sits d from its centre
          var cx = q[0] + v[0] * (d + w / 2), cy = q[1] + v[1] * (d + h / 2);
          if (v[0] && v[1]) { cx = q[0] + v[0] * (d / Math.SQRT2 + w / 2); cy = q[1] + v[1] * (d / Math.SQRT2 + h / 2); }
          var b = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], cost = 1e4 * off(b);
          // every other ring, name, the key and the words box (its own ring only beside it, so not counted)
          blocks.forEach(function (o, k) { if (k !== ringBase + i) cost += over(b, o); });
          lp.forEach(function (p) { if (p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]) cost += 20; });
          if (!best || cost < best.cost) best = { cost: cost, b: b, d: d, anc: v[2] };
        });
        return best.cost === 0;
      });
      blocks.push(best.b);
      points.push({ type: "Feature", geometry: { type: "Point", coordinates: x[1] }, properties: { name: x[0], anc: best.anc, rad: best.d / SFONT } });
      if (best.d > SRING + 3) {
        // the leader: from the ring's edge to the box's nearest point
        var nx = Math.max(best.b[0], Math.min(q[0], best.b[2])), ny = Math.max(best.b[1], Math.min(q[1], best.b[3])), dl = Math.hypot(nx - q[0], ny - q[1]) || 1;
        leads.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [unproj([q[0] + (nx - q[0]) / dl * SRING, q[1] + (ny - q[1]) / dl * SRING]), unproj([nx, ny])] } });
      }
    });
    schoolBoxes = blocks.slice(ringBase);
    return { points: points, leads: leads };
  }
  // A step's layers change over with no blank frame between (Bryan, 2026-12-12: "Built all transition in a way where
  // there's no intermediate step"). MapLibre builds a layer's marks only from data its worker read while the layer was
  // visible, so a layer shown at once is empty for a few frames, and one whose data was sent while it was hidden can
  // stay empty. So the layers coming in are made visible at no opacity before their data is sent, and once each of them
  // has marks on the map they take their opacity and the layers going out are hidden, in one frame; until then the
  // step before stays on screen. Data the same as before is not sent again, since every send re-reads the source.
  var OPAC = { cc: ["circle-opacity", "circle-stroke-opacity"], "cc-label": ["text-opacity"], "cc-label-out": ["text-opacity"], "cc-tract": ["fill-opacity"], "cc-tract-line": ["line-opacity"],
    "cc-flow": ["line-opacity"], "cc-flow-head": ["fill-opacity"], "cc-dest": ["circle-opacity", "circle-stroke-opacity"], "cc-dest-label": ["text-opacity"], "cc-dest-out": ["text-opacity"], "cc-lines": ["line-opacity"] };
  var SRC = { cc: "cc", "cc-label": "cc", "cc-label-out": "cc", "cc-tract": "cc-tract", "cc-tract-line": "cc-tract", "cc-flow": "cc-flow", "cc-flow-head": "cc-flow", "cc-dest": "cc-dest", "cc-dest-label": "cc-dest", "cc-dest-out": "cc-dest", "cc-lines": "cc-lines" };
  var MARKS = ["cc", "cc-tract", "cc-dest", "cc-lines", "cc-flow"];   // the layers whose marks are the step; labels may place none
  var sent = {}, pending = null;
  function put(id, data) {
    var j = JSON.stringify(data);
    if (sent[id] === j) return;
    sent[id] = j;
    map.getSource(id).setData(data);
  }
  // how many marks a layer has on the map, read from what its tiles draw. MapLibre's queryRenderedFeatures can't be the
  // measure: after data is sent twice in quick succession a tile's feature index can lose its raw data, and the query
  // then answers 0 (or throws) for a layer that is plainly drawn, until the next send. Falls back to the query if the
  // map's tiles can't be read.
  function marksOf(id) {
    var L = map.getLayer(id), tm = L && map.style && map.style.tileManagers && map.style.tileManagers[L.source];
    if (!tm || !tm._inViewTiles) { try { return map.queryRenderedFeatures({ layers: [id] }).length; } catch (e) { return 0; } }
    return tm._inViewTiles.getAllTiles().reduce(function (n, t) { var b = t.buckets && t.buckets[id]; return n + (b && b.layoutVertexArray ? b.layoutVertexArray.length : 0); }, 0);
  }
  function count(src) { var d = map.getSource(src).serialize().data; return d && d.features ? d.features.length : 1; }
  // begins the change: the layers coming in turn visible at no opacity; returns a function that, given what to do
  // next, waits for their marks and then finishes the change
  function changeOver(want, flowIn, clearFlow) {
    if (pending) pending();   // a change still waiting finishes first, so no layer is left at no opacity
    var on = [], off = [], saved = {};
    Object.keys(want).forEach(function (id) {
      var shown = map.getLayoutProperty(id, "visibility") !== "none";
      if (want[id] && !shown) on.push(id); else if (!want[id] && shown) off.push(id);
    });
    on.forEach(function (id) {
      saved[id] = OPAC[id].map(function (k) { var v = map.getPaintProperty(id, k); return v === undefined ? 1 : v; });
      OPAC[id].forEach(function (k) { map.setPaintProperty(id, k, 0); });
      map.setLayoutProperty(id, "visibility", "visible");
    });
    var finished = false, timer = 0, done = null, misses = 0, resent = false;
    function finish() {
      if (finished) return;
      finished = true; pending = null; clearTimeout(timer);
      map.off("render", check); map.off("sourcedata", check);
      on.forEach(function (id) { OPAC[id].forEach(function (k, i) { map.setPaintProperty(id, k, saved[id][i]); }); });
      off.forEach(function (id) { map.setLayoutProperty(id, "visibility", "none"); });
      if (clearFlow) sfRiders.clear(map);
      if (done) done();
    }
    var marks = on.filter(function (id) { return MARKS.indexOf(id) >= 0; });
    var srcs = on.map(function (id) { return SRC[id]; }).concat(flowIn && off.length ? ["rf"] : []);
    function check() {
      if (finished) return;
      if (!srcs.every(function (sId) { return !map.getSource(sId) || map.isSourceLoaded(sId); })) return;
      var empty = marks.filter(function (id) { return count(SRC[id]) > 0 && !marksOf(id); });
      if (!empty.length) return finish();
      // loaded and still no marks: the worker read the data while the layer was hidden, so it reads it once more
      if (++misses > 2 && !resent) {
        resent = true;
        empty.forEach(function (id) { var s = map.getSource(SRC[id]); s.setData(s.serialize().data); });
      }
      map.triggerRepaint();
    }
    pending = finish;
    return function (next) {
      done = next;
      if (finished) return next();
      if (!srcs.length) return finish();
      timer = setTimeout(finish, 4000);   // a layer that never draws doesn't hold the step
      // from the next frame on, once the map has asked the sources for the new marks
      map.once("render", function () { if (finished) return; map.on("render", check); map.on("sourcedata", check); check(); });
      map.triggerRepaint();
    };
  }
  function draw2(opts) {
    if (pending) pending();
    if (S.layer === "pair") { sfRiders.clear(map); return drawPair(opts); }
    fig.querySelector(".cct-pair").hidden = true;
    var F = flowData ? sfRiders.show(map, flowData, flowGroup(), flowMode()) : null;
    // the step's line picked out on the flow, eased in place (sfRiders.hilite)
    if (sfRiders.setHilite) sfRiders.setHilite(map, F ? lineHilite() : null);
    // the school a flow step names, ringed and labelled
    var sc = S.layer === "flow" ? schoolOf() : null;
    var ring = (sc ? [sc] : []).concat(S.layer === "flow" && S.schools ? D.schools.filter(function (x) { return S.schools.indexOf(x[0]) >= 0 && (!sc || x[0] !== sc[0]); }) : []);
    // The step's camera, worked out once: the schools' labels and the district bubbles are laid out for the zoom it
    // lands at, and the one flight goes there, so nothing resizes or refits once it has landed (Bryan, 2026-12-14:
    // "when I move from D11 to the all districts map for crowding, it zooms in a bit and bubbles resize while I'm
    // trying to read them. Really disruptive!"). A story's citywide view frames San Francisco and Treasure Island to
    // fill the room its words leave (sfMap.cityPad).
    var fb = boundsFor(F), city = fb === CITY && opts.words && opts.padding;
    // any other view of a story fills 90% of its room the same way (sfMap.fillPad)
    var fitB = city ? sfMap.CITY : fb, fitP = city ? sfMap.cityPad(map, opts.words, opts.padding) : opts.words && sfMap.fillPad ? sfMap.fillPad(map, opts.padding || defPad()) : opts.padding || defPad();
    var scam = opts.fit !== false ? map.cameraForBounds(fitB, { padding: fitP }) : null;
    if (opts.words) wordsPad = opts.words;
    var sl = placeSchools(ring, scam && scam.zoom != null ? scam : { center: map.getCenter(), zoom: map.getZoom() }, F);
    map.getSource("cc-school").setData({ type: "FeatureCollection", features: sl.points });
    map.getSource("cc-school-lead").setData({ type: "FeatureCollection", features: sl.leads });
    drawCallouts(F);
    // under an open flow the bubbles fade, so the lines read; the clicked one keeps its colour
    var fl = !!(F && S.flow);
    map.setPaintProperty("cc", "circle-opacity", fl ? ["case", ["==", ["get", "key"], S.flow], 0.85, 0.18] : 0.9);
    map.setPaintProperty("cc", "circle-stroke-opacity", fl ? 0.3 : 1);
    // both of the bubbles' figure layers, inside and beside, go with the bubbles (their visibility is set with the other
    // layers' below, through changeOver): a lines step showed the neighborhoods' "18 min" beside bubbles it doesn't draw
    // (Bryan, 2026-12-14: "why are we showing minutes in step 1 along with counts?")
    var dmode = S.layer === "areas" && S.by === "district", dcam = dmode ? scam : null;
    var puts = [["cc", areaFeatures(dcam && dcam.zoom != null ? dcam.zoom : null)]];
    laidAt = dcam && dcam.zoom != null ? dcam.zoom : map.getZoom();
    // a step's district, by district: its own bubble takes a dark ring
    map.setPaintProperty("cc", "circle-stroke-color", dmode ? ["case", ["==", ["get", "hi"], 1], "#15181c", "#ffffff"] : "#ffffff");
    map.setPaintProperty("cc", "circle-stroke-width", dmode ? ["case", ["==", ["get", "hi"], 1], 3, 1.2] : 1.2);
    // the arrows stop at the bubbles' edge, and the bubbles take their scale, at the zoom the camera is about to fly to
    var cam = S.layer === "dest" ? scam : null;
    var camZ = cam && cam.zoom != null ? cam.zoom : map.getZoom();
    puts.push(["cc-dest", destFeatures(camZ)]);
    // a step's highlighted work neighborhoods stay strong with a dark ring; the others fade, and so do their arrows
    var hl = Array.isArray(S.hilite) && S.hilite.length > 0;
    map.setPaintProperty("cc-dest", "circle-opacity", hl ? ["case", ["==", ["get", "hi"], 1], 0.9, 0.2] : 0.75);
    map.setPaintProperty("cc-dest", "circle-stroke-color", hl ? ["case", ["==", ["get", "hi"], 1], "#15181c", "#ffffff"] : "#ffffff");
    map.setPaintProperty("cc-dest", "circle-stroke-width", hl ? ["case", ["==", ["get", "hi"], 1], 2.5, 1] : 1.2);
    map.setPaintProperty("cc-dest-label", "text-opacity", hl ? ["case", ["==", ["get", "hi"], 1], 1, 0.75] : 1);
    // a faded bubble's figure turns dark grey, since white on a faded bubble can't be read
    map.setPaintProperty("cc-dest-label", "text-color", hl ? ["case", ["==", ["get", "hi"], 1], "#ffffff", "#4a5563"] : "#ffffff");
    map.setPaintProperty("cc-flow", "line-opacity", hl ? 0.25 : 0.6);
    map.setPaintProperty("cc-flow-head", "fill-opacity", hl ? 0.25 : 0.6);
    map.getSource("cc-stops").setData(stopFeatures());
    puts.push(["cc-flow", S.layer === "dest" ? flowFeatures(camZ, cam, opts.words || opts.padding) : { type: "FeatureCollection", features: [] }]);
    puts.push(["cc-lines", lineFeatures()]);
    var d = home();
    map.getSource("cc-district").setData({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: d ? d.outline : [] } });
    // the dest step names its district on the map (Bryan, 2026-12-11: "also label District 11 on the map")
    // a step whose callouts name its own tract labels it there, not twice
    var named = S.layer === "areas" && S.callouts && S.tract != null && S.callouts.some(function (c) { return String(c.tract) === S.tract; });
    map.getSource("cc-dname").setData({ type: "FeatureCollection", features: !named && d && d.center && (S.layer === "dest" || (S.layer === "areas" && (S.by !== "district" || S.zoom === "district")) || S.layer === "flow") ? [{ type: "Feature", geometry: { type: "Point", coordinates: d.center }, properties: { name: (d && d.label) || homeName() } }] : [] });
    puts.push(["cc-tract", tractFeatures()]);
    var vis = { cc: "areas", "cc-label": "areas", "cc-label-out": "areas", "cc-tract": "areas", "cc-tract-line": "areas", "cc-flow": "dest", "cc-flow-head": "dest", "cc-dest": "dest", "cc-dest-label": "dest", "cc-dest-out": "dest", "cc-lines": "lines" }, want = {};
    // by tract, the tracts' fills take the bubbles' place; under an open flow the bubbles' figures go
    var tm = tractMode();
    for (var id in vis) want[id] = vis[id] === S.layer && !(id === "cc-lines" && storyFlow()) &&
      !((id === "cc-label" || id === "cc-label-out") && fl) && !(tm && (id === "cc" || id === "cc-label" || id === "cc-label-out"));
    // the layers coming in turn visible before their data goes, so the worker builds their marks
    var settle = changeOver(want, !!F, !F);
    puts.forEach(function (p) { put(p[0], p[1]); });
    if (opts.fit !== false) map.fitBounds(fitB, { padding: fitP, duration: opts.duration == null ? 0 : opts.duration });
    return new Promise(function (ok) { settle(function () { map.once("idle", function () {
      var ids = tractMode() ? ["cc-tract"] : S.layer === "areas" ? ["cc"] : S.layer === "dest" ? ["cc-dest"] : ["cc-lines"];
      fig.setAttribute("data-drawn", storyFlow() ? (F ? F.fc.features.length : 0) : marksOf(ids[0]));
      if (F) fig.setAttribute("data-flow", F.fc.features.length);
      // which work neighborhoods a dest step highlights, for the story's tests
      fig.setAttribute("data-hilite", S.layer === "dest" && S.hilite ? destFeatures().features.filter(function (f) { return f.properties.hi; }).map(function (f) { return f.properties.name; }).join("|") : "");
      ok();
    }); map.triggerRepaint(); }); });
  }
  function draw() {
    if (!window.sfMap) { el.textContent = "The map didn't load."; return Promise.resolve(); }
    map = sfMap.create(el, { bounds: CITY, padding: defPad, interactive: !STORY });
    // in a story the caption is hidden: the 511 line joins the map's credit line (src/attribution-511.mjs)
    var a511 = STORY && document.querySelector(".attr-511"), att = a511 && map.getContainer().querySelector(".sf-gattrib");
    if (att) att.insertBefore(a511, att.firstChild);
    if (!map) return Promise.resolve();
    pop = new maplibregl.Popup({ focusAfterOpen: false, maxWidth: "260px" });
    return new Promise(function (ok) { map.on("load", function () {
      var under = sfMap.under(map), empty = { type: "FeatureCollection", features: [] };
      // the tract map (tractMode) under the neighborhoods' outlines, which give it its places
      map.addSource("cc-tract", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-tract", type: "fill", source: "cc-tract", paint: { "fill-color": ["get", "c"], "fill-opacity": 1 } }, under);
      map.addLayer({ id: "cc-tract-line", type: "line", source: "cc-tract", paint: { "line-color": ["case", ["==", ["get", "few"], 1], "#c3cad2", "#ffffff"], "line-width": 0.6 } }, under);
      map.addSource("cc-hood", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: D.outlines } } });
      map.addLayer({ id: "cc-hood", type: "line", source: "cc-hood", paint: { "line-color": "#8a929c", "line-width": 1, "line-opacity": 0.6 } }, under);
      map.addSource("cc-co", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-co", type: "line", source: "cc-co", paint: { "line-color": "#15181c", "line-width": 1.3 } }, under);
      map.addSource("cc-district", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-district", type: "line", source: "cc-district", paint: { "line-color": "#15181c", "line-width": 2.5 } }, under);
      map.addSource("cc-lines", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-lines", type: "line", source: "cc-lines", layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "v"] },
        paint: { "line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 11, 3, 16, 9], "line-offset": ["interpolate", ["linear"], ["zoom"], 11, 1.5, 16, 5.25] } }, under);
      // every destination bubble prints its rider count too (Bryan, 2026-12-11: "Make sure each bubble has text in it
      // and we don't leave any out"): a small one is drawn at least big enough for its figure
      var R = ["interpolate", ["linear"], ["zoom"], 10, ["*", 0.3, ["get", "s"], ["get", "q"]], 14, ["*", 1.3, ["get", "s"], ["get", "q"]]];
      // calm and low-contrast, so the arrows show the direction without fighting the bubbles' blue
      map.addSource("cc-flow", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-flow", type: "line", source: "cc-flow", filter: ["!", ["has", "head"]], layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#7d8ea3", "line-opacity": 0.6, "line-width": ["get", "w"] } });
      map.addLayer({ id: "cc-flow-head", type: "fill", source: "cc-flow", filter: ["has", "head"], paint: { "fill-color": "#7d8ea3", "fill-opacity": 0.6 } });
      map.addSource("cc-dest", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-dest", type: "circle", source: "cc-dest", layout: { "circle-sort-key": ["-", 0, ["get", "n"]] },
        paint: { "circle-radius": R, "circle-color": "#4269d0", "circle-opacity": 0.75, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } });
      map.addLayer({ id: "cc-dest-label", type: "symbol", source: "cc-dest",
        layout: { "text-field": ["case", ["==", ["get", "fits"], 1], ["get", "label"], ""], "text-size": ["case", [">=", ["get", "n"], 150], 11, 9], "text-font": ["Noto Sans Bold"], "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#ffffff" } });
      // a count too wide for its bubble, beside it
      map.addLayer({ id: "cc-dest-out", type: "symbol", source: "cc-dest",
        layout: { "text-field": ["case", ["==", ["get", "fits"], 1], "", ["get", "label"]], "text-size": ["case", [">=", ["get", "n"], 150], 11, 9], "text-font": ["Noto Sans Bold"], "text-variable-anchor": ["left"], "text-radial-offset": ["get", "off"], "text-allow-overlap": true, "text-ignore-placement": true },
        paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
      // the step's area's outline over its work neighborhoods' bubbles, so a bubble beside it never hides it
      map.moveLayer("cc-district", "cc-dest-label");
      // every coloured bubble prints its figure inside it, none dropped (Bryan, 2026-12-11: "Make sure each bubble has
      // text in it and we don't leave any out"): a small neighborhood's bubble is drawn at least big enough for its
      // figure, and its figure a little smaller
      var RS = ["interpolate", ["linear"], ["zoom"], 10, ["coalesce", ["get", "r"], ["max", 9, ["*", 0.3, ["sqrt", ["get", "s"]]]]], 14, ["coalesce", ["get", "r"], ["max", 13, ["*", 1.3, ["sqrt", ["get", "s"]]]]]];
      map.addSource("cc", { type: "geojson", data: empty });
      map.addLayer({ id: "cc", type: "circle", source: "cc", layout: { "circle-sort-key": ["-", 0, ["get", "s"]] },
        paint: { "circle-radius": RS, "circle-color": ["get", "fill"], "circle-opacity": 0.9, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } });
      // a figure too wide for its bubble goes beside it, over the names and never dropped
      // the figures go inside or beside each bubble for the zoom it's drawn at
      // (not when the zoom is the one the step laid them out for: a step's landing would redraw them otherwise)
      map.on("zoomend", function () { if (S.layer === "areas" && Math.abs(map.getZoom() - laidAt) > 0.01) { put("cc", areaFeatures()); laidAt = map.getZoom(); } });
      map.addLayer({ id: "cc-label-out", type: "symbol", source: "cc",
        layout: { "text-field": ["case", ["==", ["get", "fits"], 1], "", ["get", "label"]], "text-size": 10.5, "text-font": ["Noto Sans Bold"], "text-variable-anchor": ["right", "left", "top", "bottom"], "text-radial-offset": ["get", "off"], "text-allow-overlap": true, "symbol-sort-key": ["get", "s"] },
        paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
      map.addLayer({ id: "cc-label", type: "symbol", source: "cc",
        layout: { "text-field": ["case", ["!=", ["get", "fits"], 1], "", ["has", "dn"], ["format", ["get", "dn"], { "font-scale": 0.85 }, "\\n", {}, ["get", "label"], {}], ["get", "label"]],
          "text-size": ["case", ["has", "ts"], ["get", "ts"], ["<", ["get", "s"], 400], 9, 11], "text-line-height": 1.15, "text-font": ["Noto Sans Bold"], "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": ["get", "ink"] } });
      // the riders' flow over everything (src/muni-riders.mjs)
      sfRiders.addLayers(map);
      // the stops where a district's commuters get on, over its lines and under their badges, each with its wait
      map.addSource("cc-stops", { type: "geojson", data: empty });
      var RW = ["interpolate", ["linear"], ["zoom"], 10, ["+", 2, ["*", 0.3, ["sqrt", ["get", "n"]]]], 14, ["+", 3, ["*", 0.8, ["sqrt", ["get", "n"]]]]];
      map.addLayer({ id: "cc-stops", type: "circle", source: "cc-stops", layout: { "circle-sort-key": ["-", 0, ["get", "n"]] },
        paint: { "circle-radius": RW, "circle-color": ["get", "c"], "circle-opacity": 0.95, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.2 } }, "rf-label");
      map.addLayer({ id: "cc-stops-label", type: "symbol", source: "cc-stops", layout: { "text-field": ["get", "label"], "text-size": 11.5, "text-font": ["Noto Sans Bold"],
        "text-variable-anchor": ["right", "left", "top", "bottom"], "text-radial-offset": ["interpolate", ["linear"], ["sqrt", ["get", "n"]], 4, 0.6, 27, 1.5], "symbol-sort-key": ["-", 0, ["get", "n"]], "text-padding": 1 },
        paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
      // the dest step's district name, just under its middle, clear of the arrows that start there
      map.addSource("cc-dname", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-dname", type: "symbol", source: "cc-dname",
        layout: { "text-field": ["get", "name"], "text-size": 15, "text-font": ["Noto Sans Bold"], "text-anchor": "top", "text-offset": [0, 1.3], "text-allow-overlap": true, "text-ignore-placement": true },
        paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2.5 } });
      // a flow step's school on top: a dark ring and its name
      map.addSource("cc-school", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-school", type: "circle", source: "cc-school",
        paint: { "circle-radius": 9, "circle-color": "#ffffff", "circle-stroke-color": "#15181c", "circle-stroke-width": 3 } });
      map.addSource("cc-school-lead", { type: "geojson", data: empty });
      map.addLayer({ id: "cc-school-lead", type: "line", source: "cc-school-lead", paint: { "line-color": "#15181c", "line-width": 1.2 } }, "cc-school");
      map.addLayer({ id: "cc-school-label", type: "symbol", source: "cc-school",
        layout: { "text-field": ["get", "name"], "text-size": SFONT, "text-font": ["Noto Sans Bold"], "text-anchor": ["get", "anc"], "text-radial-offset": ["get", "rad"], "text-allow-overlap": true, "text-ignore-placement": true },
        paint: { "text-color": "#15181c", "text-halo-color": "#ffffff", "text-halo-width": 2 } });
      var onArea = function (e) { var fs = S.layer === "areas" ? sfMap.near(map, e.point, ["cc"]) : []; return fs.length ? fs.sort(function (a, b) { return a.properties.n - b.properties.n; })[0].properties : null; };
      map.on("mousemove", function (e) {
        var a = onArea(e);
        map.getCanvas().style.cursor = a || sfMap.near(map, e.point, ["cc-dest", "cc-lines"]).length ? "pointer" : "";
        var k = a ? a.key : null;
        if (k !== hoverKey) { hoverKey = k; renderPanel(); }
      });
      map.getCanvas().addEventListener("mouseleave", function () { if (hoverKey) { hoverKey = null; renderPanel(); } });
      map.on("click", function (e) {
        // a neighborhood: its panel and its riders' flow (on touch the first tap does both); elsewhere: closes the flow
        var a = onArea(e);
        if (S.layer === "areas" && !STORY) {
          hoverKey = null;
          if (a) { S.flow = a.key; push(); apply({ fit: false }).then(flowFit); }
          else if (S.flow) { S.flow = null; push(); apply({ fit: false }).then(function () { map.fitBounds(CITY, { padding: defPad(), duration: 500 }); }); }
          return;
        }
        var fs = sfMap.near(map, e.point, ["cc", "cc-dest", "cc-lines", "cc-stops"]);
        if (!fs.length) { pop.remove(); return; }
        var p = fs.sort(function (a, b) { return (a.properties.n || 0) - (b.properties.n || 0); })[0].properties, who = GS[S.group].who, html;
        if (S.layer === "dest") html = "<b>" + esc(p.name) + "</b><br>" + fmt(p.n) + " of " + esc(homeName()) + "'s transit commuters work here";
        else if (p.am != null) html = "<b>" + esc(p.stop) + "</b><br>" + fmt(p.n) + " of " + esc(homeName()) + "'s commuters get on here a day (" + fmt(p.am) + " in the morning, " + fmt(p.pm) + " in the evening). " + (p.v < 0 ? "No wait figure" : (+p.v).toFixed(1) + " min average wait");
        else if (S.layer === "lines") html = "<b>" + esc(p.l) + "</b><br>" + (p.v < 0 ? (S.metric === "crowd" ? "No occupancy readings" : "No wait figure") : S.metric === "crowd" ? Math.round(100 * p.v) + "% of readings 7:55 to 9:30 AM at standing room or fuller" : (+p.v).toFixed(1) + (S.metric === "wait_am" ? " min average wait, weekdays 6 to 9 AM" : " min morning rush excess wait"));
        else html = "<b>" + esc(p.name) + "</b><br>" + (p.few ? fmt(p.n) + " " + who + ". " + (WHY[p.why] ? WHY[p.why](p) : "Too few for a figure") : fmt(p.n) + " " + who + ". " + said(S.measure, p.v, "they").replace(/^They/, "They"));
        pop.setLngLat(e.lngLat).setHTML(html).addTo(map);
      });
      map.sfReady = true;
      ok();
    }); });
  }
  function go() { return loaded || (loaded = lib().then(draw, function () { el.textContent = "The map didn't load."; })); }
  var MID = ${measureId.toString()};
  function setState(st, opts) {
    S = Object.assign({}, DEF, st || {});
    S.measure = MID(S.measure);
    if (S.flow && !PD.areas[S.flow]) S.flow = null;
    if (!MS[S.measure]) S.measure = DEF.measure;
    if (!GS[S.group]) S.group = DEF.group;
    if (S.district != null) S.district = String(S.district);
    if (S.hood != null && !D.hoodAreas[S.hood]) S.hood = null;
    // a tract map has commuters' standing-room minutes and average wait; any other measure or group shows neighborhoods
    if (S.by === "tract" && !(S.group === "commute" && D.tractMap[S.measure])) S.by = "hood";
    if (S.tract != null) S.tract = D.tractAreas[String(S.tract)] ? String(S.tract) : null;
    return go().then(function () { return apply(opts); });
  }
  window.ccSetState = setState;   // for tests
  // The explorable map's keys for the state S, each left out at its default: group, measure, pick (a neighborhood's
  // flow), then the layer and what it is about, which the explorable map reads back (below, "A story step's view").
  // The address bar writes them, and a story's frame sends them with its camera for the Open Interactive Map button
  // (src/open-map-link.mjs), so the explorable map opens on exactly the step's map.
  var VIEW_KEYS = ["layer", "metric", "district", "hood", "tract", "school", "by", "zoom", "pane"];
  function viewQuery(u) {
    u = u || new URLSearchParams();
    ["group", "measure"].forEach(function (k) { if (S[k] === DEF[k]) u.delete(k); else u.set(k, S[k]); });
    if (S.flow) u.set("pick", S.flow); else u.delete("pick");
    VIEW_KEYS.forEach(function (k) { if (S[k] != null && S[k] !== DEF[k]) u.set(k, S[k]); else u.delete(k); });
    if (Array.isArray(S.schools) && S.schools.length) u.set("schools", S.schools.join("|")); else u.delete("schools");
    return u;
  }
  function storyView() {
    var u = viewQuery();
    if (map) { var c = map.getCenter(); u.set("lat", c.lat.toFixed(5)); u.set("lng", c.lng.toFixed(5)); u.set("z", map.getZoom().toFixed(2)); }
    var s = u.toString().replace(/%7C/g, "|");
    return s ? "?" + s : "";
  }
  if (STORY) {
    var seq = 0;
    var post = function (m) { if (window.parent !== window) window.parent.postMessage(m, "*"); };
    window.addEventListener("message", function (e) {
      var m = e.data;
      if (e.source !== window.parent || !m || m.type !== "sfworks:cc-state") return;
      // a parent that sends the box's place (m.cover) has laid its story out wide, whatever this frame's own width, so
      // the frame lays its key out wide too (cc-wide), not across the top as on a phone
      var n = ++seq, pd = m.pad || { top: 12, right: 12, bottom: 12, left: 12 }, phone = !m.cover && window.matchMedia("(max-width: 760px)").matches;
      root.classList.toggle("cc-wide", !!m.cover);
      cover = m.cover || null;
      root.style.setProperty("--cc-pad-l", phone ? "0px" : pd.left + "px");
      // the story's words box (m.cover, its place on this frame in pixels) may sit in a top corner: the title starts
      // past a box at the top left and ends before one at the top right, and the key drops to the bottom right
      // rather than sit under a box at the top right
      var cv = phone ? null : m.cover, W = root.clientWidth, top = cv && cv.top < 120;
      var keyLow = !!(top && cv.right > W - 280);
      root.classList.toggle("cc-key-low", keyLow);
      root.style.setProperty("--cc-title-l", (top && cv.left < W / 2 ? Math.max(pd.left, cv.right + 8) : pd.left) + "px");
      root.style.setProperty("--cc-title-r", (top && cv.right > W / 2 ? Math.max(keyLow ? 12 : 280, W - cv.left + 8) : 280) + "px");
      // the key's box takes the map's top right (its top on a phone), so the camera keeps clear of it
      var p2 = Object.assign({}, pd); if (phone) p2.top = Math.max(p2.top, (m.state && m.state.layer === "lines" ? 125 : 70) + (root.classList.contains("cc-flow") ? 50 : 0)); else p2.right = Math.max(p2.right, 280);
      setState(m.state, { padding: p2, words: pd, duration: m.duration == null ? 1400 : m.duration }).then(function () { if (n === seq) post({ type: "sfworks:cc-idle", n: n, view: storyView() }); });
    });
    // the frame draws nothing over the basemap until the story sends its step: drawing the default state first flashed
    // the neighborhoods' bubbles for a moment before a tract's step replaced them (Bryan, 2026-12-15: "How come the
    // neighborhood level bubble chart appeared for a split second? That should be gone")
    go().then(function () { post({ type: "sfworks:cc-ready" }); });
    return;
  }
  // the explorable map: its two controls, the choice kept in the address
  var q = new URLSearchParams(location.search);
  S.group = GS[q.get("group")] ? q.get("group") : DEF.group;
  S.measure = MS[MID(q.get("measure"))] ? MID(q.get("measure")) : DEF.measure;
  if (PD.areas[q.get("pick")]) S.flow = q.get("pick");   // the neighborhood a link picks
  // A story step's view, from its Open Interactive Map button (src/open-map-link.mjs, crowdingHref): the layer and
  // what it is about, checked as setState checks a step's
  var view = {};
  VIEW_KEYS.forEach(function (k) { if (q.get(k)) view[k] = q.get(k); });
  if (q.get("schools")) view.schools = q.get("schools").split("|");
  if (Object.keys(view).length) {
    S = Object.assign({}, DEF, { group: S.group, measure: S.measure, flow: S.flow }, view);
    if (S.hood != null && !D.hoodAreas[S.hood]) S.hood = null;
    if (S.by === "tract" && !(S.group === "commute" && D.tractMap[S.measure])) S.by = "hood";
    if (S.tract != null) S.tract = D.tractAreas[String(S.tract)] ? String(S.tract) : null;
  }
  apply({});
  function push() {
    if (STORY) return;
    var u = viewQuery(new URLSearchParams(location.search));
    sfMap.viewTo(u, map);
    var s = u.toString() ? "?" + u.toString().replace(/%7C/g, "|") : "";
    try { history.replaceState(null, "", location.pathname + s + location.hash); } catch (e) {}
  }
  fig.querySelectorAll(".cct-group button").forEach(function (b) { b.addEventListener("click", function () { S.group = b.getAttribute("data-v"); push(); apply({ fit: false }); }); });
  renderPanel();
  fig.querySelectorAll(".cct-measure button").forEach(function (b) { b.addEventListener("click", function () { S.measure = b.getAttribute("data-v"); push(); apply({ fit: false }); }); });
  var flowFit = function () { var F = map && flowData && sfRiders.features(flowData, S.group); if (F && F.bounds) map.fitBounds(F.bounds, { padding: defPad(), duration: 600, maxZoom: 14 }); };
  function first() {
    go().then(function () {
      var v = map && sfMap.keepView(map, push);   // the map's view in the address, and back from it
      apply({ fit: !v && !S.flow }).then(function () { if (!v && S.flow) flowFit(); });
    });
  }
  // Share, on the page itself: a frame's host has its own address
  var share = document.getElementById("share");
  try { if (share && window.top === window.self) share.hidden = false; } catch (e) {}
  if (share) share.addEventListener("click", function () {
    var url = location.href, done = function (t) { share.textContent = t; setTimeout(function () { share.textContent = "Share"; }, 1800); };
    if (navigator.share && window.matchMedia("(max-width: 760px)").matches) { navigator.share({ title: document.title, url: url }).catch(function () {}); return; }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(function () { done("Link copied"); }, function () { window.prompt("Copy this link", url); });
    else window.prompt("Copy this link", url);
  });
  if (!("IntersectionObserver" in window)) { first(); return; }
  var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); first(); } }, { rootMargin: "200px 0px" });
  io.observe(fig);
})();
</script>`;

/** The page: the explorable map alone, or with ?story=1 a story's frame (the white paper's is STORY_PATH). The board's ::scratch embed of the same
 * map is this page too (the sf-works repo's scripts/muni-ewt/crowded_commutes_embed.mjs --view trips writes it). */
export function crowdedTripsPage(D = crowdedCommutes(), { block = "muni-crowded-trips" } = {}) {
  const ROOT = SITE_CSS.match(/:root \{[\s\S]*?\n\}/)[0].replace(/\/\*[\s\S]*?\*\//g, "");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Who Rides Standing-Room Buses — SF Works</title>
<script>if (/[?&]story=1(&|$)/.test(location.search)) document.documentElement.classList.add("cc-story");
if (/[?&]flow(&|$)/.test(location.search)) document.documentElement.classList.add("cc-flow");</script>
${storyPicture([".maplibregl-canvas"])}
<link rel="stylesheet" href="${FONTS}">
<style>
${ROOT}
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.45 "Public Sans", system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: var(--paper); }
#wrap { padding: 6px 10px 10px; }
h2.cc-h { font: 700 21px/1.15 Archivo, system-ui, sans-serif; margin: 4px 0 2px; }
p.cc-sub { font-size: 0.92rem; color: var(--muted); margin: 0 0 8px; }
.src { font-size: 0.8rem; color: var(--muted); margin: 6px 0 0; }
.cc-share { float: right; margin: 4px 0 0 10px; padding: 3px 10px; font: inherit; font-size: 0.85rem; font-weight: 600; color: var(--ink); background: var(--raised, #f4f6f8); border: 1px solid var(--rule, #dfe3e9); border-radius: 4px; cursor: pointer; }
html.cc-story .cc-share { display: none; }
.src a, .cct-cap a { color: inherit; }
</style>
${MAP_CSS}
${CROWDED_TRIPS_CSS}
<script>${BROWSER}</script>
${mapCreditScript("crowded-trips")}
</head><body><div id="wrap">
<button type="button" id="share" class="cc-share" hidden aria-live="polite">Share</button>
<h2 class="cc-h">Estimated: Who Rides Standing-Room Buses</h2>
<p class="cc-sub">Data updated ${read()}. Each bubble is a neighborhood, sized by its riders.</p>
${crowdedTripsFigure(D)}
<p class="src">Source: <a href="https://sf-works.org/transportation/muni/" target="_blank" rel="noopener">SF Works, Muni dashboard</a>.</p>
</div>
${CROWDED_TRIPS_SCRIPT}
<script>
var lastH = 0;
function height() {
  if (document.documentElement.classList.contains("cc-story")) return;
  var h = Math.ceil(document.getElementById("wrap").getBoundingClientRect().height) + 10;
  if (Math.abs(h - lastH) < 2) return; lastH = h;
  try { parent.postMessage({ type: "sfworks:height", block: new URLSearchParams(location.search).get("block") || "${block}", height: h }, "*"); } catch (e) {}
}
height(); addEventListener("load", height); new ResizeObserver(height).observe(document.getElementById("wrap"));
</script>
</body></html>
`;
}

// ---- The site's story block (src/safety-map/story.mjs <MapStory map="crowding">) --------------------------------

const GLUE = flowStoryGlue({ story: "crowding", stage: ".cc-story-stage", src: "data-frame", title: "Map of who rides standing-room buses, set by the step being read",
  state: "sfworks:cc-state", ready: "sfworks:cc-ready", idle: "sfworks:cc-idle" });

/**
 * The explorable map's address for a story step's state (the Open Interactive Map button, src/open-map-link.mjs):
 * its own keys, group, measure and pick (a neighborhood's flow), then the layer and what it is about (layer, metric,
 * district, hood, tract, school, schools, by, zoom, pane), which the explorable map reads as a story step's (the
 * script above, "A story step's view"). Each is left out at its default (DEFAULT_STATE). The story's marks stay out:
 * hilite, callout, callouts, calloutLine, calloutText, compare, and its words box and slide.
 */
export function crowdingHref(st) {
  const s = { ...DEFAULT_STATE, ...st, measure: measureId(st.measure || DEFAULT_STATE.measure) }, q = [];
  if (s.group !== DEFAULT_STATE.group) q.push(["group", s.group]);
  if (s.measure !== DEFAULT_STATE.measure) q.push(["measure", s.measure]);
  if (s.flow != null) q.push(["pick", s.flow]);
  for (const k of ["layer", "metric", "district", "hood", "tract", "school", "by", "zoom", "pane"]) if (s[k] != null && s[k] !== DEFAULT_STATE[k]) q.push([k, s[k]]);
  if (Array.isArray(s.schools) && s.schools.length) q.push(["schools", s.schools.join("|")]);
  const qs = q.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%7C/g, "|")}`).join("&");
  return TOOL_PATH + (qs ? "?" + qs : "");
}

export const MAP = {
  attrs: ` data-frame="${BASE}${TOOL_PATH}?story=1&flow"`,
  stage: `<div class="cc-story-stage"></div>`,
  eachBlock: true, flow: true,
  toolHref: crowdingHref,
  figures: () => figures(),
  read,
  head: FLOW_STORY_CSS + `<style>
.cc-story-stage { position: absolute; inset: 0; }
.cc-story-stage iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
</style>`,
  scripts: () => GLUE,
};
