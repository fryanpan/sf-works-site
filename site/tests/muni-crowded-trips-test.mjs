// Who Rides Crowded Buses (src/muni-crowded-trips.mjs) and the crowding story Part 1 carries
// (tests/fixtures/crowding-part-1-story.mdx). Bryan, by voice, 2026-12-07: one map "to be able to show either commutes
// or school trips, and be able to show either percent of people that experience crowded ride and the average number
// of minutes that they're on a crowded ride", then "another map that shows excess wait", "and then create a story
// around it".
//
//   - the map has exactly two controls: Commutes or School trips, and the three measures, crowded minutes first pressed;
//   - every neighborhood row carries both groups' riders, share, crowded minutes, excess wait and cover, the share is
//     the morning and evening chances averaged, crowded minutes never exceed bus minutes;
//   - each district names its key lines, and the page carries their stretches; District 11's lead line is the 14R;
//   - the story registers as map="crowding" on the site and on the board, and its frame page is published;
//   - every story step's state is one the map reads, the steps run in Bryan's order (a district's destinations, its
//     lines by crowding, by delay, then the neighborhoods' share, crowded minutes and excess wait, then school trips);
//   - every figure a step prints is the data's (a typed number left behind by a refresh fails here).
//
// Run: node tests/muni-crowded-trips-test.mjs

import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";
import * as ct from "../src/muni-crowded-trips.mjs";
import { crowdedCommutes } from "../src/muni-crowded-commutes.mjs";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

const D = crowdedCommutes();
const T = ct.tripsData(D);
const html = ct.crowdedTripsFigure(D);

// the controls
const groups = [...html.matchAll(/<div class="seg ([\w-]+)"/g)].map((m) => m[1]);
check(groups.join() === "cct-group,cct-measure", `two controls, group and measure (got ${groups})`);
check(/data-v="commute" aria-pressed="true">Commutes/.test(html) && /data-v="crowd" aria-pressed="true">Crowded minutes<span class="lg"> a day/.test(html), "the map opens on Commutes and crowded minutes");
check(ct.MEASURES.map((m) => m.id).join() === "share,crowd,ewt", "the measures are share, crowded minutes and excess wait");
check(/Train, F and cable car minutes count as uncrowded/.test(html), "the caption says rail minutes count as uncrowded");

// the rows
const bad = [];
for (const h of T.hoods) for (const r of [h[2], h[3]]) {
  if (r.length !== 6) bad.push(`${h[0]}: ${r.length} fields`);
  if (r[1] != null && !(r[1] >= 0 && r[1] <= 1)) bad.push(`${h[0]}: share ${r[1]}`);
  if (r[2] != null && r[2] > r[5] + 0.1) bad.push(`${h[0]}: crowded ${r[2]} over bus ${r[5]}`);
}
check(!bad.length, `every neighborhood row is whole and in range (${bad.slice(0, 3).join("; ")})`);
const or = D.hoods.find((h) => h.name === "Outer Richmond");
check(Math.abs(ct.tripShare(or, "commute") - (or.am[0] + or.pm[0]) / (2 * or.riders)) < 1e-9, "the share is the morning and evening chances averaged");
check(T.city.commute[2] === D.city.min[0] && T.city.school[2] === D.city.smin[0], "the citywide row carries the file's crowded minutes");

// the lines
const d11 = T.districts["11"];
check(d11 && d11.lines[0] === "14R" && d11.lines.length <= ct.KEY_MAX, `District 11's key lines lead with the 14R (${d11 && d11.lines})`);
check(Object.values(T.districts).every((d) => d.lines.length && d.dest.length && d.outline.length), "every district has key lines, destinations and an outline");
const ix = T.lines.names.indexOf("14R");
check(ix >= 0 && T.lines.seg.filter((s) => s[0] === ix).length > 20, "the page carries the 14R's stretches");

// registration
const board = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/components/map-story.mjs"), "utf8");
check(board.includes(`crowding: { path: '${ct.TOOL_PATH}?story=1', state: 'sfworks:cc-state'`), "the board's MapStory knows map=\"crowding\"");
const story = fs.readFileSync(path.join(SITE, "src/safety-map/story.mjs"), "utf8");
check(/crowding: CROWDING/.test(story), "the site's MapStory knows map=\"crowding\"");
const page = await import("../src/pages/transportation-muni-crowded-trips.mjs");
check(page.path + "/" === ct.TOOL_PATH && /figure class="cct"/.test(page.render()), "the frame page is published at the tool's address");

// the story
const mdx = fs.readFileSync(path.join(SITE, "tests/fixtures/crowding-part-1-story.mdx"), "utf8");
const block = /^<MapStory map="crowding">\n([\s\S]*?)^<\/MapStory>/m.exec(mdx);
check(!!block, "the fixture has a crowding story");
const steps = parseSteps(block[1], "crowding-part-1-story.mdx");
const LAYERS = ["areas", "dest", "lines"], KEYS = new Set(["layer", "group", "measure", "metric", "district", "camera"]);
const okState = (s) => Object.keys(s).every((k) => KEYS.has(k)) && LAYERS.includes(s.layer || "areas") &&
  (!s.measure || ct.MEASURES.some((m) => m.id === s.measure)) && (!s.group || ct.GROUPS.some((g) => g.id === s.group)) &&
  (!s.metric || ["crowd", "ewt"].includes(s.metric)) && (s.layer === "areas" || T.districts[String(s.district)]);
check(steps.every((s) => okState(s.state)), "every step's state is one the map reads");
const order = steps.map((s) => `${s.state.layer}${s.state.layer === "lines" ? ":" + s.state.metric : ""}${s.state.layer === "areas" ? ":" + (s.state.group || "commute") + ":" + s.state.measure : ""}`);
const want = ["dest", "lines:crowd", "lines:ewt", "areas:commute:share", "areas:commute:share", "areas:commute:crowd", "areas:commute:ewt", "areas:school:share", "areas:school:crowd"];
check(order.join() === want.join(), `the steps run in Bryan's order (${order.join(" > ")})`);
check(steps.every((s) => s.md && !/[—–;]/.test(s.md)), "every step has words, with no dashes or semicolons");
const sentences = (md) => md.replace(/\*\*.+?\*\*/, "").trim().split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean).length;
check(steps.every((s) => sentences(s.md) >= 1 && sentences(s.md) <= 3), `every step is one to three sentences (${steps.map((s) => sentences(s.md))})`);

// every figure in the words, from the data
const F = ct.figures(D);
const n = (k) => F[k].toLocaleString("en-US");
const fx = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
const shown = D.hoods.filter((h) => h.min && h.riders >= 100 && (h.cover ?? 0) >= 0.5);
const worstEwt = shown.reduce((a, b) => (b.min[2] > a.min[2] ? b : a));
const sch = D.hoods.filter((h) => h.smin && h.students >= 100 && (h.scover ?? 0) >= 0.5).reduce((a, b) => (b.smin[0] > a.smin[0] ? b : a));
const words = [
  [0, n("d11_n")], [0, n("d11_dest1_n")], [0, n("d11_dest2_n")], [0, n("d11_dest3_n")],
  [1, `${F.d11_line1_pc}%`], [1, `about ${F.line_14R_am_crowded_trips} of its ${F.line_14R_am_trips}`],
  [2, `${F.line_14R_am_ewt} minutes`], [2, `${F.line_K_am_ewt} minutes`],
  [4, `${F.city_commute_share_pc}%`], [4, `Outer Richmond it's ${F.outer_richmond_share_pc}%`], [4, `Castro it's ${F.castro_upper_market_share_pc}%`],
  [5, `${F.city_commute_crowd_min} minutes`], [5, `${["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven"][F.hoods_over_20_crowd_min]} neighborhoods top 20`],
  [5, `Outer Richmond at ${F.outer_richmond_crowd_min}`],
  [6, `${F.city_commute_ewt_min} minutes`], [6, `${worstEwt.name}, at ${fx(worstEwt.min[2])} minutes`],
  [7, n("city_school_n")], [7, `${F.city_school_share_pc}%`],
  [8, `${F.city_school_crowd_min} minutes`], [8, `${F.city_school_ewt_min} minutes`], [8, `${sch.name} is worst, at ${sch.smin[0]}`],
];
for (const [i, w] of words) check(steps[i].md.includes(w), `step ${i + 1} prints "${w}" from the data`);
check(F.d11_dest1 === "Financial District/South Beach" && F.d11_dest2 === "Tenderloin" && F.d11_dest3 === "South of Market", "District 11's top three work neighborhoods are the ones step 1 names, in order");
check(F.castro_upper_market_crowd_min < 2 && F.financial_district_south_beach_crowd_min < 2, "the Castro and the Financial District are under 2 crowded minutes a day");
check(F.d1_line1 === "38R" && F.d11_line1 === "14R", "the 38R and 14R are Districts 1 and 11's lead lines, as step 4 says");
// every number in the words is one this test checked
// names, not figures: District 11, the 14R and the 38R, and the thresholds the words state (20 and 2 minutes)
const NAMES = new Set(["11", "14", "38", "20", "2"]);
const loose = steps.flatMap((s, i) => (s.md.match(/\d[\d,.]*\d|\d/g) || [])
  .filter((x) => !NAMES.has(x) && !words.some(([j, w]) => j === i && w.includes(x))).map((x) => `step ${i + 1}: ${x}`));
check(!loose.length, `no number in the words goes unchecked (${loose.join(", ")})`);

if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
