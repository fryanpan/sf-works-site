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
import { data } from "./muni.mjs";
import { ringCenter } from "./muni-crowded-trips.mjs";
import { crowdedCommutes, kpis, panelData, panelSlot, areaKey, RIDERS_JS, RIDERS_CSS } from "./muni-riders.mjs";
import { hoodShapes } from "./muni-crowded-commutes.mjs";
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
 * that map would grey it: under FEW riders or ROUTED_FLOOR routed on every measure, under MIN_COVER of ride minutes on
 * read buses for crowding, under MIN_COVER of boardings for the wait.
 */
export function riders(group, D = crowdedCommutes(), level = "district") {
  // one definition with the crowding map and its hover panel (src/muni-riders.mjs kpis)
  const one = (label, x, bold, id = null) => {
    const k = kpis(x, group);
    return {
      label, bold, id, n: k.n,
      crowded: k.share == null ? null : Math.round(k.n * k.share), share: k.share, crowdedWhy: k.why.share,
      wait: k.wait, ewt: k.ewt, waitWhy: k.why.wait,
      ride: k.ride,
      // the share of their ride minutes on rail and cable car, which 511 sends no crowding readings for (railStar)
      rail: (group === "school" ? x.srail : x.rail) ?? null,
    };
  };
  // by level: the 11 supervisor districts, or the 41 Analysis Neighborhoods (id: the slug in their panel and flow keys)
  const units = level === "hood"
    ? D.hoods.map((x) => one(x.name, x, false, areaKey("hood", x.name).slice(5)))
    : D.districts.map((x) => one(`District ${x.id}`, x, false, String(x.id)));
  return [one("All of SF", D.city, true), ...units];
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
/** Each map its own single-hue sequential ramp, pale to dark, so lightness carries the order under every colour-vision
 * type and the three measures don't read as one scale (Bryan, 2026-12-08: "Please use different color scales for each
 * small multiples map to avoid confusion"): blues for crowding, teals (--seq-3's hue) for average wait, sand to brown
 * (--seq-2, --seq-1) for time on Muni. Every measure here is worse when higher. */
export const RAMPS = [
  ["#e8eef9", "#a9bfe6", "#5f86cf", "#2a4f99"],
  ["#e3f1ef", "#9fd0c8", "#4e9e93", "#1f5f57"],
  ["#f3e7d3", "#c8a25e", "#9c5f3c", "#5a3322"],
];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const ramp = (t, stops = RAMPS[0]) => {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const a = hex(stops[i]), b = hex(stops[i + 1]);
  return `#${a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, "0")).join("")}`;
};
const MAP_W = 400, R_MAX = 22;
/** A district with at least this share of its riders' ride minutes on rail with no readings gets an asterisk beside its
 * crowding figure: the F, cable cars and BART send no crowding readings, so the figure runs low there. Muni Metro's
 * trains do send them, and count (crowded-commutes.py METRO).
 * Bryan, 2026-12-08: "for districts that are high train ridership, put an asterisk beside their crowding %". */
export const RAIL_HIGH = 0.25;
export const RAIL_NOTE = "* A quarter or more of this district's ride minutes are on the F, cable cars or BART, which send no occupancy readings, so its standing-room figure runs low.";
/** Whether a district row's crowding figure gets the asterisk (the city row never does). */
export const railStar = (r) => !r.bold && r.rail != null && r.rail >= RAIL_HIGH;

const SHAPES = {};
/** The map's areas as GeoJSON, { d: the id riders() gives the row, center, feature }. Districts without District 4's
 * Farallon Islands ring and District 6's two specks of rock in the bay (each would stretch the frame and shrink the
 * city); Treasure and Yerba Buena Islands stay. Neighborhoods are the outlines Who Rides Crowded Buses counts in. */
export function areaShapes(level = "district") {
  if (SHAPES[level]) return SHAPES[level];
  const one = (d, polys) => ({ d, center: ringCenter(polys.map((p) => p[0])), feature: { type: "Feature", properties: { d }, geometry: { type: "MultiPolygon", coordinates: polys } } });
  if (level === "hood") {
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
  district: { one: "district", many: "districts", button: "Districts", rMax: 22, font: 11 },
  hood: { one: "neighborhood", many: "neighborhoods", button: "Neighborhoods", rMax: 17, font: 10 },
};

/**
 * The riders figure as three linked maps. `rows` are riders() rows (the city first), `cols` are the bar chart's
 * columns ({ title, value, main, small, none, railStar }), `who` names the riders ("transit commuters"). Each map's aria-label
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
      if (m) { e.setAttribute("data-d", m[1]); e.removeAttribute("aria-label"); }
    }
    el.setAttribute("data-proj", mapProjection(el, centers));
  };
  const star = (c, r) => (c.railStar && c.value(r) != null && railStar(r) ? "*" : "");
  const short = (c, r) => (c.small(r) || c.main(r).replace(/ min$/, "")) + star(c, r);
  const figText = (c, r) => `${c.main(r)}${c.small(r) ? ` (${c.small(r)})` : ""}${star(c, r)}`;
  // neighborhoods' bubbles are small and close: white text only where the bubble holds it, and dark text gets a pale
  // halo so it reads across a neighbor's edge
  const fits = (n, txt) => R_MAX * Math.sqrt(n / nMax) >= txt.length * L.font * 0.32;
  const halo = (on) => (level === "hood" ? { stroke: (p) => (on(p) ? "var(--paper)" : "none"), strokeWidth: 2.5, paintOrder: "stroke" } : {});
  const one = (c, ci) => {
    const stops = RAMPS[ci % RAMPS.length];
    const vals = [...byD.values()].map(c.value).filter((v) => v != null);
    const lo = Math.min(...vals), hi = Math.max(...vals), t = (v) => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
    const pts = S.map((s) => { const r = byD.get(s.d); const v = r ? c.value(r) : null; return { d: s.d, lon: s.center[0], lat: s.center[1], n: r ? r.n : 0, v, fill: v == null ? null : ramp(t(v), stops), txt: v == null ? "" : short(c, r), dark: v != null && t(v) > 0.5 && (level === "district" || fits(r ? r.n : 0, short(c, r))) }; });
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
    // the map's own key: the ramp from its lowest district to its highest
    const fmtV = (v) => (c.small(city) ? `${Math.round(100 * v)}%` : v.toFixed(1));
    const cells = Array.from({ length: 40 }, (_, i) => ({ x1: lo + ((hi - lo) * i) / 40, x2: lo + ((hi - lo) * (i + 1)) / 40, f: ramp((i + 0.5) / 40, stops) }));
    const key = plotSVG({
      width: 200, height: 30, marginLeft: 12, marginRight: 22, marginTop: 2, marginBottom: 16, style: { fontSize: 11 },
      x: { domain: [lo, hi], axis: null }, y: { domain: [0, 1], axis: null },
      marks: [
        Plot.rect(cells, { x1: "x1", x2: "x2", y1: 0, y2: 1, fill: (d) => d.f }),
        Plot.axisX([lo, hi], { tickSize: 0, tickPadding: 3, tickFormat: (v) => `${fmtV(v)}${c.small(city) ? "" : " min"}`, label: null, fill: "var(--muted)" }),
      ],
    }, { className: "mc-key-svg", label: `${c.title}: ${L.many} run from ${fmtV(lo)} to ${fmtV(hi)}` });
    return `<div class="mc-map"><p class="mc-h">${esc(c.title)}</p>${svg}<div class="mc-key">${key}</div></div>`;
  };
  // the size key, once for the row: two reference bubbles on the maps' own sqrt scale
  const ref = [1000, Math.round(nMax / 1000) * 1000 || nMax].filter((v, i, a) => a.indexOf(v) === i && v <= nMax * 1.05);
  const rr = (v) => R_MAX * Math.sqrt(v / nMax);
  let x = 2;
  const circles = ref.map((v) => { const cx = x + rr(v); x += 2 * rr(v) + 44; return `<circle cx="${cx.toFixed(1)}" cy="${(2 * R_MAX + 2 - rr(v)).toFixed(1)}" r="${rr(v).toFixed(1)}" fill="none" stroke="var(--muted)"/><text x="${(cx + rr(v) + 3).toFixed(1)}" y="${2 * R_MAX + 1}" font-size="11" fill="var(--muted)">${fmt(v)}</text>`; }).join("");
  const sizeKey = `<span class="mc-size"><svg width="${Math.ceil(x)}" height="${R_MAX * 2 + 4}" viewBox="0 0 ${Math.ceil(x)} ${R_MAX * 2 + 4}" aria-hidden="true">${circles}</svg><span>Bubble size: ${esc(who)}<br>n/a: no reliable figure</span></span>`;
  const starred = cols.some((c) => c.railStar) && rows.some((r) => railStar(r));
  const note = starred ? `<p class="mc-note">${esc(RAIL_NOTE.replace("district", L.one))}</p>` : "";
  return `<figure class="mc-maps-fig" data-level="${level}"><div class="mc-maps">${cols.map(one).join("")}</div>${sizeKey}${note}</figure>
<div class="mc-rider" data-group="${group}">${panelSlot()}</div>`;
}

/**
 * Bryan, 2026-12-09, asked to map the riders by districts or neighborhoods: "Toggle both". One switch on the page
 * (AREA_SWITCH, under the Key Trips heading) drives every row of rider maps. Districts open; ?area=hood in the address
 * opens neighborhoods, and the switch writes it, so a link carries the choice (AREA_JS).
 */
const LEVEL_IDS = Object.keys(LEVELS);
export const AREA_SWITCH = `<div class="seg mc-area-seg" role="group" aria-label="Map riders by">${LEVEL_IDS.map((l, i) => `<button type="button" data-area="${l}" aria-pressed="${i === 0}">${LEVELS[l].button}</button>`).join("")}</div>`;
/** One row of rider maps at both levels, the neighborhoods hidden until picked. `byLevel` is { district: riders()
 * rows, hood: riders(..., "hood") rows }. */
export function areaMaps(byLevel, cols, opts = {}) {
  return `<div class="mc-area" data-area="${LEVEL_IDS[0]}">
${LEVEL_IDS.map((l, i) => `<div class="mc-unit" data-level="${l}"${i ? " hidden" : ""}>${districtMaps(byLevel[l], cols, { ...opts, level: l })}</div>`).join("\n")}
</div>`;
}
/** Text that names areas, at both levels, the one not picked hidden: { district: text, hood: text }. */
export const areaText = (byLevel) => LEVEL_IDS.map((l, i) => `<span class="mc-unit" data-level="${l}"${i ? " hidden" : ""}>${esc(byLevel[l])}</span>`).join("");

/** The level ?area= asks for: "hood" or the default, "district". */
export const areaFromSearch = (search) => (new URLSearchParams(search).get("area") === "hood" ? "hood" : "district");
/** The address's query with the level written in: ?area=hood for neighborhoods, nothing for the default. */
export function searchWithArea(search, area) {
  const q = new URLSearchParams(search);
  if (area === "hood") q.set("area", "hood"); else q.delete("area");
  const t = q.toString();
  return t ? `?${t}` : "";
}
/** The switch, once per page: reads ?area= on load, and a click shows that level in every row and heading and writes
 * the address. */
export const AREA_JS = `<script>(function(){var A=${areaFromSearch},W=${searchWithArea};
function set(a){document.querySelectorAll(".mc-area").forEach(function(b){b.setAttribute("data-area",a)});
document.querySelectorAll(".mc-unit").forEach(function(u){u.hidden=u.getAttribute("data-level")!==a});
document.querySelectorAll(".mc-area-seg button").forEach(function(x){x.setAttribute("aria-pressed",String(x.getAttribute("data-area")===a))});}
set(A(location.search));
document.querySelectorAll(".mc-area-seg button").forEach(function(x){x.addEventListener("click",function(){var a=x.getAttribute("data-area");set(a);
try{history.replaceState(history.state,"",location.pathname+W(location.search,a)+location.hash)}catch(e){}})});
})();</script>`;

/** The linked highlight, once per page: hovering, tapping or focusing a district in one map lights it in all three and
 * dims the rest; leaving the row clears it. No text changes (Bryan, 2026-12-08: no "text that comes up and changes as
 * you hover"): each bubble prints its own figure. */
export const DISTRICT_MAPS_JS = `<script>(function(){document.querySelectorAll(".mc-maps-fig").forEach(function(f){
var row=f.querySelector(".mc-maps"),cur=null;
function set(d){if(d===cur)return;cur=d;f.querySelectorAll(".hl").forEach(function(e){e.classList.remove("hl")});
row.classList.toggle("has-hl",!!d);if(!d)return;
f.querySelectorAll('[data-d="'+d+'"]').forEach(function(e){e.classList.add("hl");if(e.tagName.toLowerCase()==="path")e.parentNode.appendChild(e)});}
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
  return `<script type="application/json" id="mc-panel-data">${inlineJson({ ...panelData(["district", "hood"], D), outlines })}</script>
${RIDERS_JS}<script>
(function () {
  var PD = JSON.parse(document.getElementById("mc-panel-data").textContent);
  document.querySelectorAll(".mc-rider").forEach(function (box) {
    var fig = box.previousElementSibling, row = fig.querySelector(".mc-maps"), g = box.getAttribute("data-group");
    var lv = fig.getAttribute("data-level") || "district", word = lv === "hood" ? "neighborhood" : "district";
    var panelEl = box.querySelector(".rp");
    var hover = null, sel = null, flow = null, on = null;
    // the picked area in the address, ?pick=commute:district-3:0 (the row, the area, which of its maps), so a link
    // reopens it
    var ID = g + ":" + lv + "-", maps = [].slice.call(row.querySelectorAll(".mc-map"));
    function keep(v) {
      var q = new URLSearchParams(location.search);
      if (v) q.set("pick", v); else if ((q.get("pick") || "").indexOf(ID) === 0) q.delete("pick"); else return;
      var s = q.toString() ? "?" + q.toString().replace(/%3A/g, ":") : "";
      try { history.replaceState(history.state, "", location.pathname + s + location.hash); } catch (e) {}
    }
    function render() {
      var k = hover || sel;
      sfRiders.panel(panelEl, PD, k ? lv + "-" + k : null, g, { flow: (!hover || hover === sel) && sel && flow ? flow[g] : null, onClose: close, inMap: true,
        hint: "Hover a " + word + " for its figures; click it to see its riders' trips along the lines." });
    }
    function wipe() {
      if (on) { sfRiders.svgClear(on.querySelector("svg.mc-map-svg")); on.classList.remove("has-flow"); on = null; }
      box.removeAttribute("data-flow");
    }
    function open(d, mapEl) {
      if (sel === d && on === mapEl) { close(); return; }
      wipe();
      sel = d; hover = null; flow = null; fig.dataset.sel = d; on = mapEl; render(); keep(ID + d + ":" + maps.indexOf(mapEl));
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
    row.addEventListener("pointerover", function (e) { var t = e.target.closest && e.target.closest("[data-d]"); if (t && t.getAttribute("data-d") !== hover) { hover = t.getAttribute("data-d"); render(); } });
    row.addEventListener("pointerleave", function () { if (hover) { hover = null; render(); } });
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

export const COMMUNITY_CSS = `${RIDERS_CSS}<style>
.mc-rider { margin: 4px 0 10px; }
.mc-maps-fig { margin: 6px 0 4px; }
.mc-area-seg { margin: 4px 0 2px; }
.mc-unit[hidden] { display: none; }
.mc-maps { display: grid; grid-template-columns: 1fr; gap: 14px; }
.mc-map { min-width: 0; max-width: 440px; }
.mc-map .plot-chart { margin: 0; }
.mc-map-svg path[data-d] { transition: fill 0.12s; }
.mc-map-svg path.hl { fill: #d5dce3; stroke: var(--ink); stroke-width: 2; }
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
.mc-note { font-size: 0.8rem; color: var(--muted); margin: 4px 0 0; }
@media (min-width: 900px) {
  .mc-maps-fig { width: min(1200px, 100vw - 48px); margin-left: calc(50% - min(600px, 50vw - 24px)); }
  .mc-maps { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 20px; }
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
</style>`;
