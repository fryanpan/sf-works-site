// The Muni dashboard's community front page (src/pages/transportation-muni.mjs): its figures and its one chart form.
//
// Bryan, 2026-12-07: "On the main Muni Dashboard, can we start instead with a community-oriented front page. Based on
// all of our other analyses? Focus on citywide or community-wide results ... 1) Ridership, 2) Satisfaction 3) Key
// Trips 3.1) Commute ... assuming you can't bike, who has access to a competitive commute without driving. For existing
// riders, which communities are experiencing unexpected delays, crowding, long rides 3.2) School ... assuming you can't
// bike, who has access to a safe and convenient route to public elementary, middle, and high schools without driving.
// For existing riders, which communities are experiencing unexpected delays, crowding, and long rides".
//
// Nothing is computed here that another page doesn't already show:
//   ridership and satisfaction   site/data/muni.json, the dashboard's own (tools/muni/muni-ewt/site_data.py)
//   who can go without a car     the Safe and Convenient Trips map with Muni and Walk picked, by its own core
//     or a bike                  (src/convenience-map/story.mjs withoutBike()), per supervisor district
//   riders' crowding, extra      Who Rides Crowded Buses (src/muni-crowded-trips.mjs), per supervisor district, with
//     wait and time on Muni      that map's rule for when a figure is left out (greyReason)
// Every figure about people prints its count first and its percent smaller (Bryan, 2026-10-08).

import fs from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { Plot, plotSVG } from "./plot.mjs";
import { esc } from "./html.mjs";
import { seqKeyHtml, SEQ_KEY_CSS, SEQ_KEY_JS } from "./seq-key.mjs";
import { data } from "./muni.mjs";
import { ringCenter } from "./muni-crowded-trips.mjs";
import { crowdedCommutes, kpis, panelData, panelSlot, areaKey, tractName, RIDERS_JS, RIDERS_CSS } from "./muni-riders.mjs";
import { hoodShapes, tractShapes, TRACT_FLOOR } from "./muni-crowded-commutes.mjs";
import { inlineJson } from "./maplibre.mjs";
import { withoutBike } from "./convenience-map/story.mjs";

const pc = (n, of) => (of ? Math.round((100 * n) / of) : 0);
export const fmt = (n) => Math.round(n).toLocaleString("en-US");
/** 122,387 -> "122,000": a rounded count for a heading. */
export const roundK = (n) => (n >= 10000 ? `${fmt(Math.round(n / 1000) * 1000)}` : fmt(n));

// ---- Ridership and satisfaction ---------------------------------------------------------------------------------

/** Weekday riders over the latest 12 months, against 2019's weekday average, the pre-pandemic base the dashboard uses. */
export function ridership(D = data) {
  const r = D.ridership.windows["365"];
  const y19 = D.ridership.trend.filter((t) => t.month.startsWith("2019")).map((t) => t.weekday);
  const base = y19.reduce((a, b) => a + b, 0) / y19.length;
  return { now: r.now, months: r.months, base2019: Math.round(base), pct2019: pc(r.now, base) };
}

/** The satisfaction headline: whether the newest survey year is the series' high, low, or neither (Bryan's wording,
 * page edit, 2026-11-10; "all-time" is the survey series). */
export function satHead(s = data.satisfaction) {
  const last = s.at(-1), hi = Math.max(...s.map((x) => x.pct)), lo = Math.min(...s.map((x) => x.pct));
  if (last.pct === hi) return `Rider satisfaction hit an all-time high in ${last.year} at ${Math.round(last.pct)}%`;
  if (last.pct === lo) return `Rider satisfaction hit a low in ${last.year}`;
  return `${Math.round(last.pct)}% of riders rate Muni good or excellent`;
}

// ---- Who can go without a car or a bike ---------------------------------------------------------------------------

export const SCHOOL_KINDS = [["elementary", "Elementary", "residents"], ["middle", "Middle", "residents"], ["high", "High", "students"]];

/** Commuters and school trips with a Muni or walking trip that competes with driving, citywide and by district. */
export function access(W = withoutBike()) {
  const row = (label, x, bold) => ({ label, bold, ...Object.fromEntries(Object.entries(x).filter(([k]) => k !== "d")) });
  return [row("All of SF", W.city, true), ...W.districts.map((x) => row(`District ${x.d}`, x, false))];
}

/** "Middle school": the school trip the fewest can make without a car or bike, by share. */
export function hardestSchool(rows = access()) {
  const c = rows[0];
  return SCHOOL_KINDS.reduce((a, b) => (pc(...c[b[0]]) < pc(...c[a[0]]) ? b : a));
}

// ---- Riders' crowding, average wait and time on Muni ----------------------------------------------------------------

/**
 * Per group ("commute" or "school"), the city and each district: riders, those on a crowded bus (the share there and
 * back, as Who Rides Crowded Buses prints it, times riders), average wait (the timetable's wait plus the excess wait,
 * with the excess wait beside it) and Muni ride minutes a day there and back. A figure is null, with its reason, where
 * that map would grey it: under FEW riders or ROUTED_FLOOR routed (neighborhoods only) on every measure, under MIN_COVER of ride minutes on
 * read buses for crowding, under MIN_COVER of boardings for the wait.
 */
export function riders(group, D = crowdedCommutes(), level = "district") {
  // one definition with the crowding map and its hover panel (src/muni-riders.mjs kpis)
  const one = (label, x, bold, id = null) => {
    const k = kpis(x, group, id == null ? "city" : level);
    return {
      label, bold, id, n: k.n,
      crowded: k.share == null ? null : Math.round(k.n * k.share), share: k.share, crowdedWhy: k.why.share,
      // standing-room minutes a day, there and back (the hover panel's figure), and why there's none
      crowd: k.crowd, crowdWhy: k.why.crowd,
      wait: k.wait, ewt: k.ewt, waitWhy: k.why.wait,
      ride: k.ride,
      // commuters with a competitive Muni-or-walking trip to work, their share, and why there's none (commuters only)
      access: k.access, accessN: k.accessN, accessWhy: k.why.access,
      // the share of their ride minutes on rail and cable car, which 511 sends no crowding readings for (the panel's RAIL_LINE)
      rail: (group === "school" ? x.srail : x.rail) ?? null,
    };
  };
  // by level: the 11 supervisor districts, the 41 Analysis Neighborhoods (id: the slug in their panel and flow keys),
  // or the 241 census tracts (id: the GEOID)
  const units = level === "tract"
    ? (D.tracts || []).map((x) => one(`${tractName(x.id)}${x.hood ? `, ${x.hood}` : ""}`, x, false, x.id))
    : level === "hood"
    ? D.hoods.map((x) => one(x.name, x, false, areaKey("hood", x.name).slice(5)))
    : D.districts.map((x) => one(`District ${x.id}`, x, false, String(x.id)));
  return [one("All of SF", D.city, true), ...units];
}

/** The census tracts' heading: how many tracts with enough riders ride a standing-room bus more often than all of SF
 * (a tract against the citywide baseline, as Bryan's 2026-12-14 ruling allows). */
export function tractsHead(rows, who) {
  const city = rows[0], ts = rows.slice(1).filter((r) => r.share != null);
  const over = ts.filter((r) => r.share > city.share).length;
  return `In ${over} of ${ts.length} census tracts, ${who} ride a standing-room bus more often than all of SF's ${Math.round(100 * city.share)}%`;
}

/** The heading's claim: the district whose riders most often ride a standing-room bus, and the one that waits longest
 * (average wait, the timetable's plus the excess). */
export function ridersHead(rows, who) {
  const ds = rows.slice(1);
  const top = (k) => ds.filter((r) => r[k] != null).reduce((a, b) => (b[k] / (k === "crowded" ? b.n : 1) > a[k] / (k === "crowded" ? a.n : 1) ? b : a));
  const a = top("crowded"), b = top("wait");
  return a === b ? `${a.label} ${who} most often ride a standing-room bus and wait longest`
    : `${a.label} ${who} most often ride a standing-room bus; ${b.label}${/s$/.test(b.label) ? "'" : "'s"} wait longest`;
}

// ---- The chart: one bar column per measure, a row per district ----------------------------------------------------

const BAR = "#4269d0"; // one quantity per column, so one colour (Observable 10's first)
const LABEL_W = 78, ROW = 21;

/**
 * A row per district (and the city on top, in bold), a bar column per measure. Each column is
 * { title, value: (row) => number | null, main: (row) => text, small: (row) => text | "", none: (row) => text }.
 * At 660 wide the columns sit side by side and only the first carries the row names; at 350 they stack, each named.
 */
export function columns(rows, cols, W, { label = "" } = {}) {
  const narrow = W < 500;
  const colW = narrow ? W : Math.floor((W - LABEL_W) / cols.length);
  const charW = 6.9;
  const one = (c, i) => {
    const withNames = narrow || i === 0;
    const width = colW + (withNames && !narrow ? LABEL_W : 0);
    const vals = rows.map(c.value).filter((v) => v != null);
    const max = Math.max(...vals, 0) || 1;
    const marginRight = Math.max(...rows.map((r) => (c.main(r).length + (c.small(r) ? c.small(r).length + 1 : 0)) * charW)) + 8;
    const d = rows.map((r) => ({ ...r, v: c.value(r), m: c.main(r), s: c.small(r) }));
    const svg = plotSVG({
      width, height: rows.length * ROW + 6, marginLeft: withNames ? LABEL_W : 4, marginRight: Math.min(marginRight, width * 0.55), marginTop: 2, marginBottom: 4,
      style: { fontSize: 12 },
      x: { axis: null, domain: [0, max] },
      y: { axis: withNames ? "left" : null, domain: rows.map((r) => r.label), tickSize: 0, label: null, paddingInner: 0.28, paddingOuter: 0.1,
        tickFormat: (t) => t },
      marks: [
        Plot.barX(d.filter((r) => r.v != null), { x: "v", y: "label", fill: BAR, fillOpacity: (r) => (r.bold ? 1 : 0.78) }),
        Plot.text(d.filter((r) => r.v != null), { x: "v", y: "label", text: "m", dx: 4, textAnchor: "start", fontWeight: (r) => (r.bold ? 700 : 600), fill: "var(--ink)" }),
        ...d.filter((r) => r.v != null && r.s).map((r) => Plot.text([r], { x: "v", y: "label", text: "s", dx: 8 + charW * r.m.length, textAnchor: "start", fontSize: 11, fill: "var(--muted)" })),
        Plot.text(d.filter((r) => r.v == null), { x: 0, y: "label", text: (r) => c.none(r), dx: 2, textAnchor: "start", fontSize: 11, fill: "var(--muted)" }),
      ],
    }, { label: `${label}${label ? ": " : ""}${c.title}, ${d.map((r) => `${r.label} ${r.v == null ? c.none(r) : `${r.m}${r.s ? ` (${r.s})` : ""}`}`).join("; ")}.` });
    return `<div class="mc-col"><p class="mc-h"${withNames && !narrow ? ` style="padding-left:${LABEL_W}px"` : ""}>${esc(c.title)}</p>${svg}</div>`;
  };
  // the bold city row stands apart from the districts: Plot draws the band labels, so the bold goes on by CSS
  return `<div class="mc-grid" style="--mc-cols:${narrow ? 1 : cols.length}">${cols.map(one).join("")}</div>`;
}

// ---- The riders figures: a row of three district maps, linked ------------------------------------------------------
//
// Bryan, 2026-12-08, on the commuters' figure: "Change this instead to a small multiple map where if you highlight a
// district, you get the same district highlighted in other maps. One row of three charts, full width (bigger than the
// default column on big screens). Show ridership in bubble size, and the KPI using colors." A light Plot SVG rather
// than three MapLibre maps: eleven districts need no basemap, the page stays static, and board frames refuse
// Google's tiles. Districts are DataSF cqbw-m5m3 (site/data/supervisor-districts.json); a bubble sits at each
// district's middle (ringCenter), sized by its riders and coloured by the map's measure, and prints its figure.

const DATA_DIR = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), "..", "data");
/** Every rider map's one palette, better than SF to worse, three classes each side and no middle class (Bryan,
 * 2026-12-15: "use the same color scale for all and use a diverging categorical scale (with no middle) with the SF
 * average in the middle and marked on each legend"). Blues are better than SF on every map, Observable's #4269d0 at
 * their middle; amber to brown (--seq-1's #9c5f3c at its middle) worse. Lightness carries the distance from SF under
 * every colour-vision type, and each step is 3:1 or more on the basemap grey (tests/map-contrast-test.mjs). */
export const DIVERGING = ["#1f3a85", "#4269d0", "#6688d2", "#b0803a", "#9c5f3c", "#5a3322"];
/** A map's colours in the order of its values: as DIVERGING where lower is better (minutes), reversed where higher is. */
export const divColours = (higherBetter) => (higherBetter ? DIVERGING.slice().reverse() : DIVERGING.slice());
/** A value's class on a map's bounds [lo, b1, b2, SF, b4, b5, hi]: 0 to 5. The page's script repeats this rule. */
export const classOf = (v, b) => { let k = 0; const x = +v.toFixed(4); while (k < b.length - 2 && x >= b[k + 1]) k++; return k; };
/** A map's bounds: [lo, b1, b2, SF, b4, b5, hi]. SF's figure is the middle boundary; on each side the two inner
 * breaks are the tertiles of the areas on that side, so each class holds about a sixth of the areas (Bryan,
 * 2026-12-15: "divide up the categorical chunks to round numbers, but also try to split it up into hextiles roughly
 * evenly"). Every break but SF's is a clean number: whole minutes, or 2 or 5 where the minutes span over 30 or 60;
 * 5 points for a share. A break that rounds onto its neighbour or SF moves out to the next clean number; the ends are
 * the data's range, widened to clean numbers past the outer breaks. */
export function sfBreaks(vals, sf, pct) {
  const lo = Math.min(sf, ...vals), hi = Math.max(sf, ...vals);
  const span = hi - lo, step = pct ? 0.05 : span > 60 ? 5 : span > 30 ? 2 : 1;
  const fix = (x) => +x.toFixed(4), round = (x) => fix(Math.round(x / step) * step);
  const below = vals.filter((v) => v < sf).sort((a, b) => a - b), above = vals.filter((v) => v > sf).sort((a, b) => a - b);
  const q = (v, p, d) => (v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))] : d);
  let b2 = round(q(below, 2 / 3, sf - step)), b1 = round(q(below, 1 / 3, sf - 2 * step));
  let b4 = round(q(above, 1 / 3, sf + step)), b5 = round(q(above, 2 / 3, sf + 2 * step));
  if (b2 >= sf) b2 = fix(Math.ceil(sf / step - 1) * step);
  if (b1 >= b2) b1 = fix(b2 - step);
  if (b4 <= sf) b4 = fix(Math.floor(sf / step + 1) * step);
  if (b5 <= b4) b5 = fix(b4 + step);
  const unit = pct ? 0.01 : 1;
  const e0 = fix(Math.min(Math.floor(lo / unit) * unit, b1 - step)), e1 = fix(Math.max(Math.ceil(hi / unit) * unit, b5 + step));
  return [Math.min(e0, lo) === lo && lo < b1 ? fix(Math.floor(lo / unit) * unit) : e0, b1, b2, sf, b4, b5, hi > b5 ? fix(Math.ceil(hi / unit) * unit) : e1];
}

/** A tract with too few riders: the basemap's land grey, outlined, with no figure. */
export const TOO_FEW = "#f4f4f4";
export const TOO_FEW_LABEL = "Too few riders";
/** The rule the access map counts by, said once on it (docs/decisions/site.md, 2026-12-13, "Smooth 1.5x curve"). */
export const ACCESS_RULE = "Each commute counts on the convenience map's curve: half at 1.5× the drive time, more if quicker, less if slower. Out of all commuters living there.";
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lumOf = (h) => hex(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const MAP_W = 400, R_MAX = 22;
/** The share of rail with no readings over which an area's standing-room figure runs low; the panel says so, not the
 * maps (src/muni-riders.mjs RAIL_LINE). */
export { RAIL_HIGH } from "./muni-riders.mjs";

const SHAPES = {};
/** The map's areas as GeoJSON, { d: the id riders() gives the row, center, feature }. Districts without District 4's
 * Farallon Islands ring and District 6's two specks of rock in the bay (each would stretch the frame and shrink the
 * city); Treasure and Yerba Buena Islands stay. Neighborhoods are the outlines Who Rides Crowded Buses counts in. */
export function areaShapes(level = "district") {
  if (SHAPES[level]) return SHAPES[level];
  const one = (d, polys) => ({ d, center: ringCenter(polys.map((p) => p[0])), feature: { type: "Feature", properties: { d }, geometry: { type: "MultiPolygon", coordinates: polys } } });
  if (level === "tract") {
    SHAPES.tract = tractShapes().filter((t) => t.polys.length).map((t) => one(t.id, t.polys));
  } else if (level === "hood") {
    // thinned to about 200 ft: a 400-pixel map of the city draws about 90 ft a pixel
    SHAPES.hood = hoodShapes(0.0006).map((h) => one(areaKey("hood", h.name).slice(5), h.rings.filter((r) => r.every(([lon]) => lon > -122.6)).map((r) => [r])));
  } else {
    const raw = JSON.parse(fs.readFileSync(nodePath.join(DATA_DIR, "supervisor-districts.json"), "utf8")).districts;
    SHAPES.district = raw.map((x) => one(String(x.district), x.coords.filter((poly) => poly[0].length >= 10 && poly[0].every(([lon]) => lon > -122.6))))
      .sort((a, b) => a.d - b.d);
  }
  return SHAPES[level];
}
/** The map's Mercator projection as the page's script draws a flow on it (sfRiders.svgShow): "k tx ty", with x = tx +
 * k·lon and y = ty − k·ln tan(π/4 + lat/2), lon and lat in radians. Read back from where Plot put each area's bubble
 * (its center's lon and lat known), a least-squares fit, so the flow sits on Plot's own projection. */
export function mapProjection(el, centers) {
  const R = Math.PI / 180, P = [];
  for (const c of el.querySelectorAll("circle[data-d]")) {
    const ll = centers.get(c.getAttribute("data-d")), x = +c.getAttribute("cx"), y = +c.getAttribute("cy");
    if (ll && Number.isFinite(x) && Number.isFinite(y)) P.push([ll[0] * R, Math.log(Math.tan(Math.PI / 4 + (ll[1] * R) / 2)), x, y]);
  }
  if (P.length < 2) return "";
  const mean = (i) => P.reduce((a, p) => a + p[i], 0) / P.length, m = [0, 1, 2, 3].map(mean);
  const cov = (i, j) => P.reduce((a, p) => a + (p[i] - m[i]) * (p[j] - m[j]), 0);
  // one scale for both axes, fit on both at once (y runs down the screen as latitude runs up)
  const k = (cov(0, 2) - cov(1, 3)) / (cov(0, 0) + cov(1, 1));
  return [k, m[2] - k * m[0], m[3] + k * m[1]].map((v) => +v.toFixed(3)).join(" ");
}

/** Per level, the words its maps use. */
export const LEVELS = {
  tract: { one: "tract", many: "tracts", button: "Census Tracts" },
  hood: { one: "neighborhood", many: "neighborhoods", button: "Neighborhoods", rMax: 17, font: 10 },
  district: { one: "district", many: "districts", button: "Districts", rMax: 22, font: 11 },
};

/** The areas on an equity list, by level (Bryan, 2026-12-15: "add another toggle beside it for census tract to filter
 * on MTC Equity Priority only (but still compare vs. SF wide averages). And if I choose neighborhoods, toggle to SFMTA
 * Equity Priority"). Tracts: MTC's Equity Priority Communities (Plan Bay Area 2050 Plus, 2020 tracts); neighborhoods:
 * SFMTA's nine Muni Service Equity Strategy neighborhoods, matched to Analysis Neighborhoods. Both from
 * data/muni-equity-areas.json (scripts/muni-equity-areas.py, which quotes the sources). Districts have no list. */
const EQ_DATA = JSON.parse(fs.readFileSync(nodePath.join(DATA_DIR, "muni-equity-areas.json"), "utf8"));
export const EQUITY = {
  tract: new Set(Object.entries(EQ_DATA.mtc_epc.tracts).filter(([, v]) => v).map(([g]) => g)),
  hood: new Set(EQ_DATA.sfmta_equity.hoods.map((n) => areaKey("hood", n).slice(5))),
};
/** The filter's label at each level it applies to. */
export const EQ_LABEL = { tract: "MTC Equity Priority only", hood: "SFMTA Equity Priority only" };

/**
 * The riders figure as three linked maps. `rows` are riders() rows (the city first), `cols` are the bar chart's
 * columns ({ title, value, main, small, none, k: the panel's measure id, higher: true where a higher figure is better }), `who` names the riders ("transit commuters"). Each map's aria-label
 * lists every district's figure as the bar chart did, so the page reads with no drawing.
 */
export function districtMaps(rows, cols, { label = "", who = "riders", group = "commute", level = "district" } = {}) {
  const S = areaShapes(level), L = LEVELS[level], R_MAX = L.rMax;
  const city = rows[0], byD = new Map(rows.slice(1).map((r) => [r.id ?? r.label.replace("District ", ""), r]));
  const nMax = Math.max(...[...byD.values()].map((r) => r.n));
  // the frame is the districts' for both levels, so the city sits the same size whichever is shown
  const domain = { type: "FeatureCollection", features: areaShapes("district").map((s) => s.feature) };
  const centers = new Map(S.map((s) => [s.d, s.center]));
  const tag = (el) => {
    for (const e of el.querySelectorAll("[aria-label]")) {
      const m = /^@area (\S+)$/.exec(e.getAttribute("aria-label"));
      if (m) { e.setAttribute("data-d", m[1]); e.removeAttribute("aria-label"); if (EQUITY[level]?.has(m[1])) e.setAttribute("data-eq", ""); }
    }
    el.setAttribute("data-proj", mapProjection(el, centers));
  };
  const short = (c, r) => c.small(r) || c.main(r).replace(/ min$/, "");
  const figText = (c, r) => `${c.main(r)}${c.small(r) ? ` (${c.small(r)})` : ""}`;
  // neighborhoods' bubbles are small and close: white text only where the bubble holds it, and dark text gets a pale
  // halo so it reads across a neighbor's edge
  const fits = (n, txt) => R_MAX * Math.sqrt(n / nMax) >= txt.length * L.font * 0.32;
  const halo = (on) => (level === "hood" ? { stroke: (p) => (on(p) ? "var(--paper)" : "none"), strokeWidth: 2.5, paintOrder: "stroke" } : {});
  const one = (c, ci) => {
    const sc = mapScale(c, rows);
    const fillOf = sc.fill, darkOf = (v) => lumOf(sc.fill(v)) < 0.2;
    const pts = S.map((s) => { const r = byD.get(s.d); const v = r ? c.value(r) : null; return { d: s.d, lon: s.center[0], lat: s.center[1], n: r ? r.n : 0, v, fill: v == null ? null : fillOf(v), txt: v == null ? "" : short(c, r), dark: v != null && darkOf(v) && (level === "district" || fits(r ? r.n : 0, short(c, r))) }; });
    const al = (p) => `@area ${p.d}`;
    const svg = plotSVG({
      width: MAP_W, margin: 0, style: { fontSize: L.font, overflow: "visible" },
      projection: { type: "mercator", domain, inset: 14 },
      r: { type: "sqrt", domain: [0, nMax], range: [0, R_MAX] },
      marks: [
        Plot.geo(S, { geometry: (s) => s.feature, fill: "#e8ecf0", stroke: "var(--paper)", strokeWidth: level === "hood" ? 1 : 1.5, ariaLabel: (s) => `@area ${s.d}` }),
        Plot.dot(pts.filter((p) => p.v != null), { x: "lon", y: "lat", r: "n", fill: (p) => p.fill, stroke: "#6f5d4b", strokeWidth: 0.8, ariaLabel: al }),
        Plot.dot(pts.filter((p) => p.v == null), { x: "lon", y: "lat", r: "n", fill: "var(--paper)", fillOpacity: 0.6, stroke: "var(--muted)", strokeDasharray: "2 2", ariaLabel: al }),
        Plot.text(pts.filter((p) => p.v != null), { x: "lon", y: "lat", text: "txt", fontWeight: 600, fill: (p) => (p.dark ? "#ffffff" : "var(--ink)"), ...halo((p) => !p.dark), ariaLabel: al }),
        Plot.text(pts.filter((p) => p.v == null), { x: "lon", y: "lat", text: () => "n/a", fill: "var(--muted)", ...halo(() => true), ariaLabel: al }),
      ],
    }, {
      className: "mc-map-svg", decorate: tag,
      label: `${label}${label ? ": " : ""}${c.title}, ${rows.map((r) => `${r.label} ${c.value(r) == null ? c.none(r) : figText(c, r)}`).join("; ")}.`,
    });
    return `<div class="mc-map"><p class="mc-h">${esc(c.title)}</p>${svg}<div class="mc-key">${sc.key}</div>${c.note ? `<p class="mc-rule">${esc(c.note)}</p>` : ""}</div>`;
  };
  // the size key, once for the row: two reference bubbles on the maps' own sqrt scale
  const ref = [1000, Math.round(nMax / 1000) * 1000 || nMax].filter((v, i, a) => a.indexOf(v) === i && v <= nMax * 1.05);
  const rr = (v) => R_MAX * Math.sqrt(v / nMax);
  let x = 2;
  const circles = ref.map((v) => { const cx = x + rr(v); x += 2 * rr(v) + 44; return `<circle cx="${cx.toFixed(1)}" cy="${(2 * R_MAX + 2 - rr(v)).toFixed(1)}" r="${rr(v).toFixed(1)}" fill="none" stroke="var(--muted)"/><text x="${(cx + rr(v) + 3).toFixed(1)}" y="${2 * R_MAX + 1}" font-size="11" fill="var(--muted)">${fmt(v)}</text>`; }).join("");
  const sizeKey = `<span class="mc-size"><svg width="${Math.ceil(x)}" height="${R_MAX * 2 + 4}" viewBox="0 0 ${Math.ceil(x)} ${R_MAX * 2 + 4}" aria-hidden="true">${circles}</svg><span>Bubble size: ${esc(who)}<br>n/a: no reliable figure</span></span>`;
  return `<figure class="mc-maps-fig" data-level="${level}"><div class="mc-maps" style="--mc-n:${cols.length}">${cols.map(one).join("")}</div>${sizeKey}</figure>
<div class="mc-rider" data-group="${group}">${panelSlot()}</div>`;
}

/** A map's scale on the one diverging palette: its bounds (sfBreaks over its areas, SF's figure the middle), its
 * colours in value order, the fill of a value, and its key. */
export function mapScale(c, rows) {
  const pct = !!c.small(rows[0]), sf = c.value(rows[0]);
  const vals = rows.slice(1).map(c.value).filter((v) => v != null);
  const bounds = sfBreaks(vals, sf, pct), colors = divColours(!!c.higher);
  const fill = (v) => colors[classOf(v, bounds)];
  const num = (v) => { const r = Math.round(v); return Math.abs(v - r) < 1e-9 ? String(r) : v.toFixed(1); };
  const n = colors.length;
  // the numbers bare, the unit once, in SF's label (Bryan, 2026-12-15: the "38 52 min" on the old key "looks like it's
  // all jumbled together")
  const labels = bounds.map((b, i) => (pct ? String(Math.round(100 * b)) : i === 0 || i === n ? String(Math.round(b)) : num(b)));
  const sfTxt = pct ? `${Math.round(100 * sf)}%` : `${(Math.round(10 * sf) / 10).toFixed(1).replace(/\.0$/, "")} min`;
  return { bounds, colors, fill, key: riderKey({ title: c.title, k: c.k, colors, bounds, labels, sfTxt, unit: pct ? "%" : " min" }) };
}

/** A rider map's key: the site's stepped key (src/seq-key.mjs, docs/product/ui-components.md) with no slider, its
 * six steps on the diverging palette and all of SF's figure marked on the middle boundary (Bryan, 2026-12-15: "with
 * the SF average in the middle and marked on each legend"). The key carries its bounds and colours (data-b, data-c),
 * which the page's panel reads to colour its bars as the map colours the area. */
function riderKey({ title, k, colors, bounds, labels, sfTxt, unit }) {
  const n = colors.length, mid = n / 2;
  const label = `${title}: six steps from ${labels[0]}${unit} to ${labels[n]}${unit}, SF avg ${sfTxt} at the middle; blues better than SF, browns worse`;
  const inner = seqKeyHtml({ colors: colors, labels, slider: false, mark: { at: mid, label: `SF avg ${sfTxt}` } });
  return `<div class="seq-key mc-scale" style="--n:${n}" role="img" aria-label="${esc(label)}" data-k="${esc(k || "")}" data-b="${esc(JSON.stringify(bounds.map((v) => +v.toFixed(4))))}" data-c="${esc(JSON.stringify(colors))}">${inner}</div>`;
}

/**
 * The riders figure by census tract (Bryan, 2026-12-14: "use census tract for the commute analyses"): a row of linked
 * maps, each tract filled by its figure on its measure's steps (a fifth of the tracts with a figure in each, or the
 * access column's fixed steps), a tract under TRACT_FLOOR riders in TOO_FEW with no figure. 241 tracts are too many to
 * print a figure on at this size, so the figures are in each map's aria-label and in the hover panel, which sets each
 * against all of SF. Same frame, same linked highlight and same panel as the district maps.
 */
export function tractMaps(rows, cols, { label = "", group = "commute" } = {}) {
  const S = areaShapes("tract");
  const byD = new Map(rows.slice(1).map((r) => [r.id, r]));
  const domain = { type: "FeatureCollection", features: areaShapes("district").map((s) => s.feature) };
  const tag = (el) => {
    for (const e of el.querySelectorAll("[aria-label]")) {
      const m = /^@area (\S+)$/.exec(e.getAttribute("aria-label"));
      if (m) { e.setAttribute("data-d", m[1]); e.removeAttribute("aria-label"); if (EQUITY.tract.has(m[1])) e.setAttribute("data-eq", ""); }
    }
  };
  const one = (c, ci) => {
    const sc = mapScale(c, rows);
    const fill = (v) => (v == null ? TOO_FEW : sc.fill(v));
    const fig = (r) => { const v = c.value(r); return v == null ? c.none(r) : `${c.main(r)}${c.small(r) ? ` (${c.small(r)})` : ""}`; };
    const svg = plotSVG({
      width: MAP_W, margin: 0, style: { overflow: "visible" },
      projection: { type: "mercator", domain, inset: 14 },
      marks: [
        Plot.geo(S, { geometry: (s) => s.feature, fill: (s) => { const r = byD.get(s.d); return fill(r ? c.value(r) : null); },
          stroke: (s) => { const r = byD.get(s.d); return r && c.value(r) != null ? "var(--paper)" : "#c3cad2"; }, strokeWidth: 0.6,
          ariaLabel: (s) => `@area ${s.d}` }),
      ],
    }, {
      className: "mc-map-svg mc-tract-svg", decorate: tag,
      label: `${label}${label ? ", " : ""}by census tract: ${c.title}. ${rows.map((r) => `${r.label} ${fig(r)}`).join("; ")}.`,
    });
    const key = sc.key;
    return `<div class="mc-map"><p class="mc-h">${esc(c.title)}</p>${svg}<div class="mc-key">${key}</div>${c.note ? `<p class="mc-rule">${esc(c.note)}</p>` : ""}</div>`;
  };
  const fewKey = `<span class="mc-size"><svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><rect x="0.5" y="0.5" width="17" height="11" fill="${TOO_FEW}" stroke="#c3cad2"/></svg><span>Missing data (too few riders or missing line data)</span></span>`;
  return `<figure class="mc-maps-fig" data-level="tract"><div class="mc-maps" style="--mc-n:${cols.length}">${cols.map(one).join("")}</div>${fewKey}</figure>
<div class="mc-rider" data-group="${group}">${panelSlot()}</div>`;
}

/**
 * Bryan, 2026-12-09, asked to map the riders by districts or neighborhoods: "Toggle both"; and 2026-12-14: "do all
 * equity analyses by the smallest geographic area reasonable and compare across this unit ... use census tract for the
 * commute analyses". One switch (areaSwitch, above each section's maps, one shared level) drives every row of rider maps:
 * Tracts | Neighborhoods | Districts, Tracts open. A row with no tract figures (high schoolers: SFUSD counts come by ZIP,
 * and 119 of 241 tracts have under 30 students) shows its neighborhoods under Tracts, its smallest reasonable unit.
 * ?area=hood or ?area=district in the address opens that level, and the switch writes it, so a link carries the
 * choice (AREA_JS).
 */
const LEVEL_IDS = Object.keys(LEVELS);
/** The switch, in its section right above the maps it drives (Bryan, 2026-12-15: "associate this under commutes
 * instead of floating it above ... put it right above the charts, and give it a label 'Region Size'"), with the equity
 * filter beside it. `levels` are the section's levels; a section with no tracts (high schoolers) presses Neighborhoods
 * under Tracts too, as its maps show neighborhoods there. The filter's label follows the level; districts hide it. */
export function areaSwitch(group, levels = LEVEL_IDS) {
  const noTract = !levels.includes("tract");
  const also = (l) => (noTract && l === "hood" ? ' data-also="tract"' : "");
  const id = `mc-area-lbl-${group}`;
  return `<div class="mc-area-bar" data-for="${group}" data-area="${LEVEL_IDS[0]}"><span class="mc-area-lbl" id="${id}">Region Size</span><div class="seg mc-area-seg" role="group" aria-labelledby="${id}">${levels.map((l) => `<button type="button" data-area="${l}"${also(l)} aria-pressed="${l === LEVEL_IDS[0] || also(l) !== ""}">${LEVELS[l].button}</button>`).join("")}</div><label class="mc-eq"><input type="checkbox" class="mc-eq-box"><span class="mc-eq-txt">${levels.filter((l) => EQ_LABEL[l]).map((l) => `<span class="mc-unit" data-level="${l}"${also(l)}${l === LEVEL_IDS[0] || also(l) ? "" : " hidden"}>${EQ_LABEL[l]}</span>`).join("")}</span></label></div>`;
}
/** One row of rider maps at every level, all but the first hidden until picked. `byLevel` is { tract: riders(...,
 * "tract") rows, hood: riders(..., "hood") rows, district: riders() rows }; a row with no tract rows shows its
 * neighborhoods under Tracts (one unit marked data-also="tract"). */
export function areaMaps(byLevel, cols, opts = {}) {
  const ls = LEVEL_IDS.filter((l) => byLevel[l] != null);
  const also = (l) => (l === "hood" && byLevel.tract == null ? ' data-also="tract"' : "");
  const shown = (l) => l === LEVEL_IDS[0] || also(l) !== "";
  return `<div class="mc-area" data-area="${LEVEL_IDS[0]}">
${ls.map((l) => `<div class="mc-unit" data-level="${l}"${also(l)}${shown(l) ? "" : " hidden"}>${l === "tract" ? tractMaps(byLevel[l], cols, opts) : districtMaps(byLevel[l], cols, { ...opts, level: l })}</div>`).join("\n")}
</div>`;
}
/** Text that names areas, at every level, the one not picked hidden: { tract: text, hood: text, district: text }; with
 * no tract text, the neighborhoods' shows under Tracts too. */
export const areaText = (byLevel) => LEVEL_IDS.filter((l) => byLevel[l] != null).map((l) => {
  const also = l === "hood" && byLevel.tract == null;
  return `<span class="mc-unit" data-level="${l}"${also ? ' data-also="tract"' : ""}${l === LEVEL_IDS[0] || also ? "" : " hidden"}>${esc(byLevel[l])}</span>`;
}).join("");

/** The level ?area= asks for: "hood", "district" or the default, "tract". */
export const areaFromSearch = (search) => { const a = new URLSearchParams(search).get("area"); return a === "hood" || a === "district" ? a : "tract"; };
/** The address's query with the level written in: ?area=hood or ?area=district, nothing for the default (tracts). */
export function searchWithArea(search, area) {
  const q = new URLSearchParams(search);
  if (area === "hood" || area === "district") q.set("area", area); else q.delete("area");
  const t = q.toString();
  return t ? `?${t}` : "";
}
/** The switch, once per page: reads ?area= on load, and a click shows that level in every row and heading and writes
 * the address. A unit marked data-also shows under that level too. */
// The equity filter (?eq=1) greys the areas off the level's list and leaves the breaks, keys and SF figures as they
// are: those stay citywide. It is one setting for the page, kept in the address so it survives a level switch and a
// reload.
export const AREA_JS = `<script>(function(){var A=${areaFromSearch},W=${searchWithArea},cur;
function set(a){cur=a;document.querySelectorAll(".mc-area,.mc-area-bar").forEach(function(b){b.setAttribute("data-area",a)});
document.querySelectorAll(".mc-unit").forEach(function(u){u.hidden=u.getAttribute("data-level")!==a&&u.getAttribute("data-also")!==a});
document.querySelectorAll(".mc-area-seg button").forEach(function(x){x.setAttribute("aria-pressed",String(x.getAttribute("data-area")===a||x.getAttribute("data-also")===a))});}
function eq(on){document.querySelectorAll(".mc-area").forEach(function(b){if(on)b.setAttribute("data-eq-on","");else b.removeAttribute("data-eq-on")});
document.querySelectorAll(".mc-eq-box").forEach(function(x){x.checked=on});}
set(A(location.search));eq(new URLSearchParams(location.search).get("eq")==="1");
document.querySelectorAll(".mc-area-seg button").forEach(function(x){x.addEventListener("click",function(){var a=x.getAttribute("data-also")===cur?cur:x.getAttribute("data-area");set(a);
try{history.replaceState(history.state,"",location.pathname+W(location.search,a)+location.hash)}catch(e){}})});
document.querySelectorAll(".mc-eq-box").forEach(function(x){x.addEventListener("change",function(){eq(x.checked);
var q=new URLSearchParams(location.search);if(x.checked)q.set("eq","1");else q.delete("eq");var s=q.toString();
try{history.replaceState(history.state,"",location.pathname+(s?"?"+s.replace(/%3A/g,":"):"")+location.hash)}catch(e){}})});
})();</script>`;

/** The linked highlight, once per page: hovering, tapping or focusing a district in one map lights it in all three and
 * dims the rest; leaving the row clears it. No text changes (Bryan, 2026-12-08: no "text that comes up and changes as
 * you hover"): each bubble prints its own figure. */
export const DISTRICT_MAPS_JS = `<script>(function(){document.querySelectorAll(".mc-maps-fig").forEach(function(f){
var row=f.querySelector(".mc-maps"),cur=null;
var tract=f.getAttribute("data-level")==="tract",hls=[];
function set(d){if(d===cur)return;cur=d;hls.forEach(function(e){e.classList.remove("hl")});hls=[];
row.classList.toggle("has-hl",!!d);
if(tract){f.querySelectorAll(".mc-hlg").forEach(function(g){g.textContent=""});}
if(!d)return;
f.querySelectorAll('[data-d="'+d+'"]').forEach(function(e){e.classList.add("hl");hls.push(e);if(e.tagName.toLowerCase()!=="path")return;
if(!tract){e.parentNode.appendChild(e);return;}
var sv=e.ownerSVGElement,g=sv.__hlg;if(!g){var o=document.createElementNS("http://www.w3.org/2000/svg","svg");o.setAttribute("class","mc-hlo");o.setAttribute("aria-hidden","true");
o.setAttribute("viewBox",sv.getAttribute("viewBox")||("0 0 "+sv.getAttribute("width")+" "+sv.getAttribute("height")));sv.parentNode.insertBefore(o,sv.nextSibling);
g=sv.__hlg=document.createElementNS("http://www.w3.org/2000/svg","g");g.setAttribute("class","mc-hlg");o.appendChild(g);}
var o2=g.parentNode,par=sv.parentNode;if(getComputedStyle(par).position==="static")par.style.position="relative";
var pr=par.getBoundingClientRect(),sr=sv.getBoundingClientRect();o2.style.left=(sr.left-pr.left)+"px";o2.style.top=(sr.top-pr.top)+"px";o2.style.width=sr.width+"px";o2.style.height=sr.height+"px";
var c=e.cloneNode(false);c.removeAttribute("data-d");var t=e.parentNode.getAttribute("transform");if(t)c.setAttribute("transform",t);g.appendChild(c);});}
function pick(ev){var e=ev.target.closest&&ev.target.closest("[data-d]");if(e)set(e.getAttribute("data-d"));}
row.addEventListener("pointerover",pick);row.addEventListener("click",pick);
row.addEventListener("pointerleave",function(ev){if(ev.pointerType==="mouse")set(f.dataset.sel||null)});
document.addEventListener("click",function(ev){if(!row.contains(ev.target))set(f.dataset.sel||null)});
f.__hl=function(d){cur=undefined;set(d)};
f.querySelectorAll("circle[data-d]").forEach(function(c){c.setAttribute("tabindex","0");c.addEventListener("focus",function(){set(c.getAttribute("data-d"))})});
row.addEventListener("focusout",function(ev){if(!row.contains(ev.relatedTarget))set(f.dataset.sel||null)});
});})();</script>`;

/** The riders' panel under each row of maps and their flow drawn in the map (src/muni-riders.mjs), once per page after
 * the figures: hovering a district shows its riders' top lines and a bar per measure, the city marked, in the panel
 * under the row; clicking it (or a first tap) also draws its riders' trips along the lines inside the map clicked,
 * on that map's own projection, its bubbles faded under the flow. Clicking it again, Close, or a click elsewhere clears
 * it. The one exception to the no-text-on-hover rule, at Bryan's request (2026-12-08). Bryan, 2026-12-09, thread
 * oe4btey1c8sc: "Can you show key lines sankey in the same maps instead of a separate map". The flow goes on the one
 * map clicked, not all three: three copies of the same flow would say one thing three times, and the other two maps
 * keep their bubbles and figures readable beside it. */
export function riderFlowScript(D = crowdedCommutes()) {
  const SD = JSON.parse(fs.readFileSync(nodePath.join(DATA_DIR, "supervisor-districts.json"), "utf8")).districts;
  // each area's outline, keyed as the panel keys it ("district-3", "hood-mission")
  const outlines = Object.fromEntries([
    ...SD.map((x) => [areaKey("district", x.district), x.coords.filter((poly) => poly[0].every(([lon]) => lon > -122.6))
      .map((poly) => poly[0].filter((_, i, a) => i % 2 === 0 || i === a.length - 1).map(([a, b]) => [+a.toFixed(4), +b.toFixed(4)]))]),
    ...hoodShapes().map((h) => [areaKey("hood", h.name), h.rings]),
  ]);
  return `<script type="application/json" id="mc-panel-data">${inlineJson({ ...panelData(["district", "hood", "tract"], D), outlines })}</script>
${RIDERS_JS}${SEQ_KEY_JS}<script>
// the rider maps' keys (src/seq-key.mjs, no slider): fit their numbers to the width they get
document.querySelectorAll(".mc-key .seq-key").forEach(function (el) { window.seqKey.bind(el, {}); });
(function () {
  var PD = JSON.parse(document.getElementById("mc-panel-data").textContent);
  document.querySelectorAll(".mc-rider").forEach(function (box) {
    var fig = box.previousElementSibling, row = fig.querySelector(".mc-maps"), g = box.getAttribute("data-group");
    var lv = fig.getAttribute("data-level") || "district", word = lv === "hood" ? "neighborhood" : lv === "tract" ? "tract" : "district";
    var panelEl = box.querySelector(".rp");
    var hover = null, sel = null, flow = null, on = null;
    // the picked area in the address, ?pick=commute:district-3:0 (the row, the area, which of its maps), so a link
    // reopens it
    var ID = g + ":" + lv + "-", maps = [].slice.call(row.querySelectorAll(".mc-map"));
    // each map's classes, read off its key, so a panel bar takes the colour its area has on that map
    var scales = {};
    maps.forEach(function (m) { var kk = m.querySelector(".mc-key .mc-scale"); if (kk && kk.getAttribute("data-k")) scales[kk.getAttribute("data-k")] = { b: JSON.parse(kk.getAttribute("data-b")), c: JSON.parse(kk.getAttribute("data-c")) }; });
    function keep(v) {
      var q = new URLSearchParams(location.search);
      if (v) q.set("pick", v); else if ((q.get("pick") || "").indexOf(ID) === 0) q.delete("pick"); else return;
      var s = q.toString() ? "?" + q.toString().replace(/%3A/g, ":") : "";
      try { history.replaceState(history.state, "", location.pathname + s + location.hash); } catch (e) {}
    }
    function render() {
      var k = hover || sel;
      sfRiders.panel(panelEl, PD, k ? lv + "-" + k : null, g, { scales: scales, flow: (!hover || hover === sel) && sel && flow ? flow[g] : null, onClose: close, inMap: true,
        simple: true, access: g === "commute",
        hint: "Click or tap on a " + word + " to see details." });
    }
    function wipe() {
      if (on) { sfRiders.svgClear(on.querySelector("svg.mc-map-svg")); on.classList.remove("has-flow"); on = null; }
      box.removeAttribute("data-flow");
    }
    function open(d, mapEl) {
      if (sel === d && on === mapEl) { close(); return; }
      wipe();
      sel = d; hover = null; flow = null; fig.dataset.sel = d; on = mapEl; render(); keep(ID + d + ":" + maps.indexOf(mapEl));
      // a tract has no flow file (the flows are by neighborhood and district): the click holds its figures in the panel
      if (lv === "tract") { if (fig.__hl) fig.__hl(d); return; }
      sfRiders.load(lv + "-" + d).then(function (f) {
        if (sel !== d || on !== mapEl) return;
        flow = f; render();
        mapEl.classList.add("has-flow");
        box.setAttribute("data-flow", sfRiders.svgShow(mapEl.querySelector("svg.mc-map-svg"), f, g, PD.outlines[lv + "-" + d]));
      }, function () { panelEl.insertAdjacentHTML("beforeend", '<p class="rp-foot">The flow didn\u2019t load.</p>'); });
    }
    function close() {
      sel = null; flow = null; delete fig.dataset.sel; wipe(); keep(null);
      if (fig.__hl) fig.__hl(null);
      render();
    }
    // the panel opens on a click or tap, not on hover (Bryan, 2026-12-15: "Click or tap on a tract to see details"); a
    // hover only highlights the area (DISTRICT_MAPS_JS)
    row.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-d]"); if (t) open(t.getAttribute("data-d"), t.closest(".mc-map")); });
    document.addEventListener("click", function (e) { if (sel && !fig.contains(e.target) && !box.contains(e.target) && !(e.target.closest && e.target.closest(".share-wrap"))) close(); });
    render();
    var was = (new URLSearchParams(location.search).get("pick") || "");
    if (was.indexOf(ID) === 0) {
      var at = was.lastIndexOf(":"), d0 = was.slice(ID.length, at), m0 = maps[+was.slice(at + 1)];
      if (m0 && [].some.call(m0.querySelectorAll("[data-d]"), function (e) { return e.getAttribute("data-d") === d0; })) { open(d0, m0); if (fig.__hl) fig.__hl(d0); fig.scrollIntoView({ block: "center" }); }
    }
  });
})();
</script>`;
}

/** Bar columns for counts of people: the count, then its percent smaller. `of` gives the denominator; with one, the
 * bar is the share, so the city and each district read on one scale, and the count leads the label. */
export const peopleCol = (title, n, of, none = () => "No figure") => ({
  title, value: (r) => (n(r) == null ? null : of(r) ? n(r) / of(r) : n(r)), main: (r) => (n(r) == null ? "" : fmt(n(r))), small: (r) => (n(r) == null || of(r) == null ? "" : `${pc(n(r), of(r))}%`), none,
});
/** Bar columns for minutes a day. */
export const minutesCol = (title, v, none = () => "No figure", digits = 1) => ({
  title, value: v, main: (r) => (v(r) == null ? "" : `${v(r).toFixed(digits)} min`), small: () => "", none,
});

/** Why a district's riders figure is missing, in five words or fewer. */
export const whyNone = (why) => ({ few: "Too few riders", routed: "Too few routed trips", cover: "Mostly on unread lines", wait: "Too few wait records", ewt: "Too few wait records" }[why] || "No figure");

export const COMMUNITY_CSS = `${RIDERS_CSS}${SEQ_KEY_CSS}<style>
.mc-rider { margin: 4px 0 10px; }
.mc-maps-fig { margin: 6px 0 4px; }
.mc-area-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin: 4px 0 6px; }
.mc-area-lbl { font-size: 0.85rem; font-weight: 600; color: var(--ink); }
.mc-area-seg { margin: 0; }
.mc-eq { display: inline-flex; align-items: center; gap: 6px; font-size: 0.85rem; color: var(--ink); cursor: pointer; }
.mc-eq input { margin: 0; accent-color: var(--btn, #2f7d76); }
.mc-area-bar[data-area="district"] .mc-eq { display: none; }
/* the equity filter: areas off the list go grey and can't be picked; the listed ones keep their colours */
.mc-area[data-eq-on] .mc-unit:not([data-level="district"]) .mc-map-svg path[data-d]:not([data-eq]) { fill: ${TOO_FEW}; stroke: #dde1e5; pointer-events: none; }
.mc-area[data-eq-on] .mc-unit:not([data-level="district"]) .mc-map-svg circle[data-d]:not([data-eq]) { fill: #e3e6ea; stroke: #c3cad2; stroke-dasharray: none; pointer-events: none; }
.mc-area[data-eq-on] .mc-unit:not([data-level="district"]) .mc-map-svg text[data-d]:not([data-eq]) { opacity: 0; }
.mc-unit[hidden] { display: none; }
.mc-maps { display: grid; grid-template-columns: 1fr; gap: 14px; }
.mc-map { min-width: 0; max-width: 440px; }
.mc-map .plot-chart { margin: 0; }
.mc-map-svg path[data-d] { transition: fill 0.12s; }
.mc-maps-fig:not([data-level="tract"]) .mc-map-svg path.hl { fill: #d5dce3; stroke: var(--ink); stroke-width: 2; }
/* tracts keep their fill: the picked tract is outlined in all four maps and the others fade */
.mc-tract-svg path.hl { stroke: var(--ink); stroke-width: 2; }
.mc-tract-svg { will-change: opacity; }
.mc-maps.has-hl .mc-tract-svg { opacity: 0.45; }
.mc-hlo { position: absolute; pointer-events: none; overflow: visible; }
.mc-hlo path { stroke: var(--ink); stroke-width: 2; }
.mc-rule { font-size: 0.76rem; color: var(--muted); margin: 2px 0 0; line-height: 1.25; max-width: 300px; }
.mc-key .mc-scale { max-width: 320px; margin-top: 2px; }
.rp-sf { color: var(--muted); }
.mc-maps.has-hl .mc-map-svg circle[data-d]:not(.hl) { opacity: 0.35; }
.mc-maps.has-hl .mc-map-svg text[data-d]:not(.hl) { opacity: 0.35; }
.mc-map-svg circle.hl { stroke: var(--ink); stroke-width: 2.5; }
/* the map carrying a clicked area's flow fades its bubbles and their figures under it (the panel prints the area's) */
.mc-maps .mc-map.has-flow .mc-map-svg circle[data-d] { opacity: 0.12; }
.mc-maps .mc-map.has-flow .mc-map-svg text[data-d] { opacity: 0; }
.mc-maps .mc-map.has-flow .mc-key { opacity: 0.3; }
.mc-map-svg circle[data-d]:focus { outline: none; stroke: var(--ink); stroke-width: 2.5; }
.mc-map-svg [data-d] { cursor: pointer; }
.mc-map-svg text { pointer-events: none; }
.mc-key .plot-chart { width: 200px; margin: 0; }
.mc-size { display: flex; align-items: center; gap: 10px; font-size: 0.8rem; color: var(--muted); margin-top: 4px; }
.mc-size svg { flex: none; }
@media (min-width: 900px) {
  .mc-maps-fig { width: min(1200px, 100vw - 48px); margin-left: calc(50% - min(600px, 50vw - 24px)); }
  .mc-maps { grid-template-columns: repeat(var(--mc-n, 3), minmax(0, 1fr)); gap: 0 20px; }
  .mc-map { max-width: none; }
}
.mc-grid { display: grid; grid-template-columns: auto repeat(calc(var(--mc-cols) - 1), minmax(0, 1fr)); gap: 0 6px; align-items: start; }
.mc-grid[style*="--mc-cols:1"] { grid-template-columns: 1fr; gap: 8px 0; }
.mc-col { min-width: 0; }
.mc-h { font-size: 0.82rem; font-weight: 600; color: var(--ink); margin: 0 0 2px; line-height: 1.25; }
.mc-col svg [aria-label="y-axis tick label"] text:first-child, .mc-col svg g[aria-label="y-axis tick label"] text:first-of-type { font-weight: 700; }
.muni-links { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 24px; margin: 0 0 8px; }
.muni-links li { margin: 0; }
.muni-links .tag { font-size: 0.75rem; vertical-align: 1px; color: var(--muted); background: var(--raised); }
@media (max-width: 760px) { .muni-links { grid-template-columns: 1fr; } }
.dek { font-size: 1.05rem; margin: 2px 0 10px; }
h2[id], h3.sec, h4.sub { scroll-margin-top: 56px; }
h3.sec { font-size: 1.3rem; margin: 34px 0 6px; padding-top: 10px; border-top: 1px solid var(--rule); }
h2 + h3.sec { margin-top: 12px; border-top: 0; padding-top: 0; }
h4.sub { font-family: Archivo, "Public Sans", sans-serif; font-size: 1.05rem; line-height: 1.25; margin: 22px 0 6px; }
h4.sub.dek { font-family: inherit; font-size: 1rem; font-weight: 400; line-height: 1.45; color: var(--muted); margin: 4px 0 10px; }
</style>`;
