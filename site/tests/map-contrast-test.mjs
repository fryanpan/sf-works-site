#!/usr/bin/env node
// Every map's data colours stand out against the basemap. Bryan, 2026-12-13, after a traffic ramp faded into the grey
// basemap: "In the future, please make sure any ramp you chose stands out against background. Please audit all other
// maps also for issues."
//
// The basemap (src/maplibre.mjs): land #f4f4f4 on both Google's monochrome style (GOOGLE_FAR geometry) and the
// Positron fallback (SET.background), roads white on Google and #e0e0e0 on Positron's minor roads, the basemap a board
// frame draws. Each palette below is read from its map's own source, and each colour must have a WCAG contrast ratio
// of 3:1 or more on land, or 2:1 for a deliberately calm class (the "good" or "quiet" end of a scale, the middle of a
// diverging one), and be darker than the road grey. A fill drawn with an opacity is judged as it lands on land.
// Ordered scales must still run in order of lightness. A palette marked `distinct` keeps neighbouring classes a set CIE76 delta E apart,
// so darkening a ramp for contrast can't merge two classes most of the map sits in.
//
// Not judged here, by design: a heatmap's ramp (its low end fades to transparent on purpose), greys that mean "no
// figure" or context (outlines, base networks, halos), SFMTA's own route colours (GTFS route_color), and the
// side-street traffic map, which tests/side-street-traffic-test.mjs checks on its own.
//
//   node site/tests/map-contrast-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

export const LAND = "#f4f4f4", ROAD = "#e0e0e0";
const s2l = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function rgb(h) { h = h.replace("#", ""); if (h.length === 3) h = [...h].map((x) => x + x).join(""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); }
const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
export const lum = (h) => { const [r, g, b] = rgb(h).map(s2l); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b = LAND) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** CIELAB (D65) of a hex colour, and the CIE76 difference between two: about 2 is just noticeable, 10 or more reads
 * as a different class on a thin map line. */
const lab = (h) => {
  const [r, g, b] = rgb(h).map(s2l), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
};
export const deltaE = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
const over = (h, a) => { const c = rgb(h), d = rgb(LAND); return hex(c.map((v, i) => a * v + (1 - a) * d[i])); };

const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const hexes = (s) => [...s.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());
/** The hex colours in the captures of `re` in file `f`. */
function grab(f, re) { const m = read(f).match(re); assert.ok(m, `${f}: no match for ${re}`); return hexes(m.slice(1).join(" ")); }
/** A CSS custom property's value in file `f`. */
function prop(f, name) { const m = read(f).match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\b`)); assert.ok(m, `${f}: no ${name}`); return m[1].toLowerCase(); }
/** A "--name": "#hex" entry of a JS object in file `f`. */
function key(f, name) { const m = read(f).match(new RegExp(`"${name}":\\s*"(#[0-9a-fA-F]{6})"`)); assert.ok(m, `${f}: no ${name}`); return m[1].toLowerCase(); }

const LAYOUT = "site/src/layout.mjs";
const seq = () => ["--seq-3", "--seq-2", "--seq-1"].map((t) => prop(LAYOUT, t));
const DEFS = "site/src/map-layers/definitions.js", SAFETY = "site/src/safety-map/map.js", INJ = "site/src/injury-page.mjs";
const COMFORT = "tools/travel/comfort-map.html", CONV = "tools/travel/convenience-map-core.js";
const CONV_OP = ["tools/travel/convenience-map.html", /id: "b-fill"[^\n]*\["zoom"\], 11, ([0-9.]+)/];

// Each map's palette: `get` reads it from source; `calm` lists the indices allowed 2:1; `ordered` says lightness must
// run one way (light to dark in the order given, or "dark-first"); `op` reads a fill's opacity at the opening view from
// its source ([file, regex]).
export const PALETTES = [
  { map: "Site scale tokens (--seq-3, --seq-2, --seq-1), every map that uses them", get: seq },
  { map: "Muni crowding map, line ramp", get: () => grab("site/src/muni-peak-maps.mjs", /CROWD_MAP_COLORS = \[("#[0-9a-f]{6}")/).concat(grab("site/src/muni-peak-maps.mjs", /CROWD_COLORS = (\[[^\]]*\])/)), calm: [0], ordered: true },
  { map: "Muni crowded commutes and school trips, bubble ramp", get: () => grab("site/src/muni-peak-maps.mjs", /CROWD_COLORS = (\[[^\]]*\])/), calm: [0], ordered: true },
  { map: "Muni line and overview maps, stop dots (--map-1..3)", get: () => ["--map-1", "--map-2", "--map-3"].map((t) => prop("site/src/muni.mjs", t)), calm: [0], ordered: true },
  { map: "Muni area dashboard (--map-1..3)", get: () => ["--map-1", "--map-2", "--map-3"].map((t) => prop("tools/travel/muni-area-dashboard.html", t)), calm: [0], ordered: true },
  // the Muni dashboard's rider maps, every one on one diverging palette (src/muni-community.mjs DIVERGING), three
  // classes better than SF and three worse, no middle class; the tract maps draw it beside the pale "too few riders"
  // fill, which is the land grey (TOO_FEW). Each arm runs in lightness order away from SF.
  { map: "Muni dashboard rider maps, diverging palette (better arm)", get: () => grab("site/src/muni-community.mjs", /export const DIVERGING = (\[[^\]]*\])/).slice(0, 3), ordered: "dark-first", distinct: { from: 0, to: 2, min: 12 } },
  { map: "Muni dashboard rider maps, diverging palette (worse arm)", get: () => grab("site/src/muni-community.mjs", /export const DIVERGING = (\[[^\]]*\])/).slice(3), ordered: true, distinct: { from: 0, to: 2, min: 12 } },
  { map: "Muni story, split colours", get: () => grab("site/src/muni-story.mjs", /var SPLIT = (\[[^\]]*\])/) },
  { map: "Map layer: seniors per tract (fill)", get: () => grab(DEFS, /old: \{[\s\S]*?colors: (\[[^\]]*\])/), calm: [0], ordered: true, op: [DEFS, /old: \{[\s\S]*?"fill-opacity": ([0-9.]+)/] },
  { map: "Map layer: senior housing, Bay Wheels, garages", get: () => [/snr: \{[\s\S]*?color: ("#[0-9a-f]{6}")/, /bw: \{[\s\S]*?color: ("#[0-9a-f]{6}")/, /gar: \{[\s\S]*?color: ("#[0-9a-f]{6}")/].flatMap((re) => grab(DEFS, re)) },
  { map: "Map layer: parking, metered and not (unmetered at 0.55)", get: () => grab(DEFS, /pk: \{[\s\S]*?params: \{ color: ("#[0-9a-f]{6}")/).concat(grab(DEFS, /pk: \{[\s\S]*?off: ("#[0-9a-f]{6}")/).map((c) => over(c, 0.55))), calm: [1] },
  { map: "Map layer: rush hour traffic", get: () => grab(DEFS, /trf: \{[\s\S]*?colors: (\[[^\]]*\])/), calm: [0], ordered: true },
  { map: "Map layer: use of capacity", get: () => grab(DEFS, /cap: \{[\s\S]*?colors: (\[[^\]]*\])/), calm: [0], ordered: true },
  { map: "Map layer: 311 reports per hexagon (fill)", get: () => grab(DEFS, /hex: \{[\s\S]*?colors: (\[[^\]]*\])/), calm: [0], ordered: true, op: [DEFS, /hex: \{[\s\S]*?"fill-opacity": ([0-9.]+)/] },
  { map: "Map layer: report spots (blocked bike lane, double parking)", get: () => grab(DEFS, /blocked: \{[\s\S]*?ramp: (\[[^\]]*\])/).slice(-1).concat(grab(DEFS, /dbl: \{[\s\S]*?ramp: (\[[^\]]*\])/).slice(-1)) },
  { map: "Injuries page map: planned projects", get: () => grab(INJ, /var PCOL = (\{[^}]*\})/) },
  { map: "Injuries page map: quick-builds, Slow Streets, safety zones", get: () => [/lineL\("qb", "qb", ("#[0-9a-f]{6}")\)/, /lineL\("slow", "slow", ("#[0-9a-f]{6}")/, /id: "psz", type: "circle"[^\n]*"circle-color": ("#[0-9a-f]{6}")/].flatMap((re) => grab(INJ, re)) },
  { map: "Injuries page detail map: the rest of the site's blocks", get: () => grab(INJ, /id: "near", type: "line"[^\n]*"line-color": ("#[0-9a-f]{6}")/), calm: [0] },
  { map: "Injuries page map: school ring outline", get: () => grab(INJ, /"fill-outline-color": ("#[0-9a-f]{6}")/) },
  { map: "Street Safety map: injury levels (killed, severe; visible and pain calm)", get: () => ["--sm-killed", "--sm-severe", "--sm-visible", "--sm-pain"].map((k) => key(SAFETY, k)), calm: [2, 3] },
  { map: "Street Safety map: injury levels, page theme", get: () => ["--sm-killed", "--sm-severe"].map((k) => prop("site/src/safety-map/theme.css", k)) },
  { map: "Street Safety map: High Injury Network lines", get: () => ["--sm-hin", "--sm-hin-2022", "--sm-hin-2017", "--sm-highlight"].map((k) => key(SAFETY, k)) },
  { map: "Street Safety map: low-stress network LTS 3 and 4", get: () => ["--sm-lts3", "--sm-lts4"].map((k) => prop("site/src/safety-map/theme.css", k)), ordered: true },
  { map: "Street Safety map: ring on the tapped crash", get: () => [key(SAFETY, "--sm-ring")] },
  { map: "Street Safety map: crime groups", get: () => grab(SAFETY, /var CG = (\[[^\]]*\])/) },
  { map: "Street Safety map: cars an hour (grey first = quiet)", get: () => grab(SAFETY, /var RT = (\[[^\]]*\])/), calm: [0], ordered: true },
  { map: "Street Safety map: on and off the HIN", get: () => grab(SAFETY, /var HINC = (\[\[[\s\S]*?\]\])/) },
  { map: "Street Safety map: Bike Comfort Index (diverging, middle calm)", get: () => grab(SAFETY, /var BCI = (\[[^\]]*\])/), calm: [2, 3] },
  { map: "Street Safety map: through traffic", get: () => grab(SAFETY, /var TT = (\[[^\]]*\])/), calm: [0], ordered: true },
  { map: "Street Safety map: HIN 10-mile groups (light end calm)", get: () => grab(SAFETY, /var GROUP_STOPS = (\[[^\]]*\])/), calm: [3], ordered: "dark-first" },
  { map: "Street Safety map: where traffic comes from, bubble outline and own ring", get: () => grab(SAFETY, /WF_LINE = ("#[0-9a-f]{6}"), WF_OWN = ("#[0-9a-f]{6}")/) },
  { map: "School injury maps: travel modes", get: () => grab("site/src/school-hurt-blocks.mjs", /export const MODES = (\[[\s\S]*?\]);/) },
  { map: "Transportation progress map: already built (quiet)", get: () => grab("site/src/transportation-map.mjs", /"already", D\.keepColour \? ("#[0-9a-f]{6}")/), calm: [0] },
  { map: "Community plans map: plan hues", get: () => grab("site/src/pages/transportation-community-plans.mjs", /const HUES = (\[[^\]]*\])/) },
  { map: "School trips map: draft and route modes", get: () => grab("site/src/pages/transportation-school-trips.mjs", /const DRAFT_C = (\[[^\]]*\])/).concat(grab("site/src/pages/transportation-school-trips.mjs", /const MODE_C = (\{[^}]*\})/)) },
  { map: "Street roles map: role colours", get: () => grab("site/src/street-roles.mjs", /export const ROLE_COLOURS = (\{[^}]*\})/) },
  { map: "Street roles map: an official map on its own", get: () => grab("site/src/street-roles.mjs", /export const OFFICIAL_COLOURS = (\[[^\]]*\])/) },
  { map: "Street roles map: an official map compared with ours", get: () => grab("site/src/street-roles.mjs", /export const COMPARE_COLOURS = (\[[^\]]*\])/) },
  { map: "Muni area planner: ramp (fill)", get: () => grab("site/src/pages/transportation-muni-area-planner.mjs", /export const RAMP = (\[[^\]]*\])/), calm: [0], ordered: true, op: ["site/src/pages/transportation-muni-area-planner.mjs", /id: "areas"[^\n]*"fill-opacity": ([0-9.]+)/] },
  { map: "How residents travel: tract ramp (fill)", get: () => grab("site/src/neighborhood-travel.mjs", /export const RAMP = (\[[^\]]*\])/), calm: [0], ordered: true, op: ["site/src/pages/neighborhood-travel.mjs", /id: "t-fill"[\s\S]*?\["zoom"\], 11, ([0-9.]+)/] },
  { map: "How residents travel: Muni near home (fill, last calm)", get: () => { const r = grab("site/src/neighborhood-travel.mjs", /export const RAMP = (\[[^\]]*\])/); return [r[5], r[3], r[1], ...grab("site/src/pages/neighborhood-travel.mjs", /const MB_COLOR = \[RAMP\[5\], RAMP\[3\], RAMP\[1\], ("#[0-9a-f]{6}")\]/)]; }, calm: [3], ordered: "dark-first", op: ["site/src/pages/neighborhood-travel.mjs", /id: "mb-fill"[\s\S]*?\["zoom"\], 11, ([0-9.]+)/] },
  { map: "Daily trips map: bands (fill, site tokens)", get: seq, op: ["site/src/pages/daily-trips.mjs", /\["zoom"\], 11, ([0-9.]+), 15/] },
  { map: "Bike explorer map: blocks within reach (--seq-2 dots)", get: () => seq().slice(1, 2), op: ["site/src/bike-explorer.mjs", /\["get", "on"\], ([0-9.]+), 0\.2\]/] },
  { map: "Neighborhood travel: traffic stress split", get: () => grab("site/src/pages/neighborhood-travel.mjs", /const TM_COLOR = (\[[^\]]*\])/).slice(0, 2) },
  { map: "Muni optimizer map: built and added stops", get: () => grab("site/src/pages/transportation-muni-optimizer.mjs", /const COL = \{ built: ("#[0-9a-f]{6}"), added: ("#[0-9a-f]{6}")/) },
  { map: "Comfort map: biking, PuOr (diverging, middle calm)", get: () => grab(COMFORT, /bike: \{[\s\S]*?COLORS: (\[[^\]]*\])/), calm: [5, 6],
    // most blocks sit in 30 to 40% and 40 to 50%; darkened PuOr oranges put them 11 apart and the map read as one brown
    distinct: { from: 0, to: 5, min: 15 } },
  { map: "Comfort map: walking grades (B calm)", get: () => grab(COMFORT, /walk: \{[\s\S]*?COLORS: (\[[^\]]*\])/), calm: [1] },
  { map: "Comfort map: traffic", get: () => grab(COMFORT, /var TRAFFIC_COLORS = (\[[^\]]*\])/), calm: [0], ordered: true },
  { map: "Comfort map: Bike Comfort Index (diverging, middle calm)", get: () => grab(COMFORT, /BCI_COLORS = (\[[^\]]*\])/), calm: [2, 3] },
  { map: "Comfort map: High Injury Network", get: () => grab(COMFORT, /HIN_C = ("#[0-9a-f]{6}")/) },
  { map: "Convenience map: trips reached (YlGnBu, block fill)", get: () => grab(CONV, /var YLGNBU7 = (\[[^\]]*\])/), calm: [0], ordered: true, op: CONV_OP },
  { map: "Convenience map: time against driving (block fill, worst calm)", get: () => grab(CONV, /var RBANDS = C\.RBANDS = (\[[\s\S]*?\]\]);/), calm: [4], ordered: "dark-first", op: CONV_OP },
  { map: "Convenience map: share ramp (PuOr, diverging at 50%, middle calm)", get: () => grab(CONV, /var SRAMP = C\.SRAMP = (\[[^\]]*\])/), calm: [3, 4], op: CONV_OP,
    distinct: { from: 0, to: 7, min: 12 } },
  { map: "Convenience map: worst stretch of a route", get: () => grab("tools/travel/convenience-map.html", /id: "rt-worst-l"[^\n]*"line-color": ("#[0-9a-f]{6}")/) },
  { map: "Speed camera rotation map: fixed cameras, public and private schools", get: () => [prop("tools/street-safety/speed-camera-rotation.py", "--fixed"), prop("tools/street-safety/speed-camera-rotation.py", "--pub"), prop("tools/street-safety/speed-camera-rotation.py", "--priv")] },
];

const fails = [], rows = [];
for (const p of PALETTES) {
  const cols = p.get(), calm = p.calm || [];
  if (p.op) { const m = read(p.op[0]).match(p.op[1]); assert.ok(m, `${p.map}: no opacity in ${p.op[0]}`); p.opacity = +m[1]; }
  assert.ok(cols.length, `${p.map}: no colours read`);
  const drawn = cols.map((c) => (p.opacity ? over(c, p.opacity) : c));
  drawn.forEach((c, i) => {
    const need = calm.includes(i) ? 2 : 3, cr = contrast(c);
    rows.push(`${cr >= need ? "pass" : "FAIL"}  ${cr.toFixed(2)}:1 (needs ${need})  ${cols[i]}${p.opacity ? ` at ${p.opacity}` : ""}  ${p.map} [${i}]`);
    if (cr < need) fails.push(`${p.map} [${i}] ${cols[i]}: ${cr.toFixed(2)}:1 on land, needs ${need}:1`);
    if (lum(c) >= lum(ROAD)) fails.push(`${p.map} [${i}] ${cols[i]}: lighter than the road grey ${ROAD}`);
  });
  if (p.distinct) {   // neighbouring classes on the same arm must still look like different classes once darkened
    const { from, to, min } = p.distinct;
    for (let i = from + 1; i <= to; i++) {
      const d = deltaE(drawn[i - 1], drawn[i]);
      if (d < min) fails.push(`${p.map}: steps ${i - 1} and ${i} (${cols[i - 1]}, ${cols[i]}) only ${d.toFixed(1)} delta E apart, needs ${min}`);
    }
  }
  if (p.ordered) {
    const L = drawn.map(lum), dir = p.ordered === "dark-first" ? 1 : -1;
    for (let i = 1; i < L.length; i++) if (dir * (L[i] - L[i - 1]) <= 0) fails.push(`${p.map}: steps ${i - 1} and ${i} out of lightness order`);
  }
}

// A street plan's outline (src/plan-places.js) lies over the injury heat map, on any step of it. No one colour stands out on
// both ends, so it is a dark line with a white edge: on every step, one of the two is 3:1 or more, they are 3:1 or more on
// each other, and each is wide enough to see on a phone.
{
  const { PLAN_PLACES_LOOK: LOOK } = await import("../src/plan-places.mjs"), vm = await import("node:vm"), ctx = vm.createContext({});
  vm.runInContext(read("site/src/plan-places.js"), ctx);
  const src = read(SAFETY), heat = JSON.parse(src.match(/var HEAT = (\[[^\n]*\]);/)[1]), op = +src.match(/"heatmap-color": HEAT, "heatmap-opacity": ([0-9.]+)/)[1];
  const stops = []; for (let i = 3; i < heat.length; i += 2) { const c = heat[i + 1], m = c.match(/^rgba\((\d+),(\d+),(\d+),([0-9.]+)\)$/); stops.push(m ? [...m.slice(1, 4).map((v) => v / 255), +m[4]] : [...rgb(c), 1]); }
  let worst = Infinity, seen = 0;
  for (let i = 1; i < stops.length; i++) for (let t = 0; t <= 1; t += 0.05) {
    const c = stops[i].map((v, k) => stops[i - 1][k] * (1 - t) + v * t), on = over(hex(c.slice(0, 3)), c[3] * op), cr = Math.max(contrast(LOOK.color, on), contrast(LOOK.halo, on));
    worst = Math.min(worst, cr); seen++; if (cr < 3) fails.push(`Plan outline on the injury heat map's ${on}: ${cr.toFixed(2)}:1, needs 3:1`);
  }
  const L = ctx.PlanPlaces.layers(LOOK.color, LOOK.halo).filter((l) => l.type === "line"), width = (id) => L.find((l) => l.id === id).paint["line-width"], line = width("plan-places-blocks"), edge = (width("plan-places-halo-blocks") - line) / 2;
  if (contrast(LOOK.color, LOOK.halo) < 3) fails.push("Plan outline: its line and its edge are too close"); if (line < 3 || edge < 2) fails.push(`Plan outline: a ${line} px line with a ${edge} px edge, needs 3 and 2`);
  rows.push(`pass  ${worst.toFixed(2)}:1 at worst (needs 3)  plan outline on the injury heat map, ${seen} steps`);
}
if (process.argv.includes("-v")) console.log(rows.join("\n"));
assert.deepEqual(fails, [], `map colours that don't stand out on the basemap:\n  ${fails.join("\n  ")}`);
console.log(`map-contrast-test: ok (${rows.length} colours in ${PALETTES.length} palettes)`);
