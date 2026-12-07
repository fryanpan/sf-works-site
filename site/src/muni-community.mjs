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

import { Plot, plotSVG } from "./plot.mjs";
import { esc } from "./html.mjs";
import { data } from "./muni.mjs";
import { crowdedCommutes, FEW, MIN_COVER, ROUTED_FLOOR } from "./muni-crowded-commutes.mjs";
import { tripRow, greyReason } from "./muni-crowded-trips.mjs";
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

// ---- Riders' crowding, extra wait and time on Muni ----------------------------------------------------------------

/**
 * Per group ("commute" or "school"), the city and each district: riders, those on a crowded bus (the share there and
 * back, as Who Rides Crowded Buses prints it, times riders), excess wait and Muni ride minutes a day there and back.
 * A figure is null, with its reason, where that map would grey it: under FEW riders or ROUTED_FLOOR routed on every
 * measure, under MIN_COVER of ride minutes on read buses for crowding, under MIN_COVER of boardings for excess wait.
 */
export function riders(group, D = crowdedCommutes()) {
  const one = (label, x, bold) => {
    const r = tripRow(x, group);
    const why = (m) => greyReason(r, m, FEW, MIN_COVER, ROUTED_FLOOR);
    const base = why("ride");
    return {
      label, bold, n: r[0],
      crowded: why("share") ? null : Math.round(r[0] * r[1]), share: r[1], crowdedWhy: why("share"),
      ewt: why("ewt") ? null : r[3], ewtWhy: why("ewt"),
      ride: base && base !== "none" && base !== "cover" ? null : (group === "school" ? x.smin : x.min)[3],
    };
  };
  return [one("All of SF", D.city, true), ...D.districts.map((x) => one(`District ${x.id}`, x, false))];
}

/** The heading's claim: the district whose riders most often ride a crowded bus, and the one that waits longest. */
export function ridersHead(rows, who) {
  const ds = rows.slice(1);
  const top = (k) => ds.filter((r) => r[k] != null).reduce((a, b) => (b[k] / (k === "crowded" ? b.n : 1) > a[k] / (k === "crowded" ? a.n : 1) ? b : a));
  const a = top("crowded"), b = top("ewt");
  return a === b ? `${a.label} ${who} most often ride a crowded bus and wait longest`
    : `${a.label} ${who} most often ride a crowded bus; ${b.label}'s wait longest`;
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

/** Bar columns for counts of people: the count, then its percent smaller. `of` gives the denominator; with one, the
 * bar is the share, so the city and each district read on one scale, and the count leads the label. */
export const peopleCol = (title, n, of, none = () => "No figure") => ({
  title, value: (r) => (n(r) == null ? null : of(r) ? n(r) / of(r) : n(r)), main: (r) => (n(r) == null ? "" : fmt(n(r))), small: (r) => (n(r) == null || of(r) == null ? "" : `${pc(n(r), of(r))}%`), none,
});
/** Bar columns for minutes a day. */
export const minutesCol = (title, v, none = () => "No figure") => ({
  title, value: v, main: (r) => (v(r) == null ? "" : `${v(r).toFixed(1)} min`), small: () => "", none,
});

/** Why a district's riders figure is missing, in five words or fewer. */
export const whyNone = (why) => ({ few: "Too few riders", routed: "Too few routed trips", cover: "Mostly on trains", ewt: "Too few wait records" }[why] || "No figure");

export const COMMUNITY_CSS = `<style>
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
