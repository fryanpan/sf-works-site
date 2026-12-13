#!/usr/bin/env node
// Bryan's revised step text and map notes for Part 1's transit stories (board doc "Crowding Map Story: Step Text",
// 2026-12-12), held to transit.mdx and to the data the story's map draws:
//
//   Crowded Commutes, "2. Crowding on the Commutes": his [1], [1.5] and [2] word for word, each its own paragraph; at
//   [1.5] two labels, "1,560 riders pass through here" on the 14R and "?? riders pass through here" on the M, the M's
//   figure counted the same way as the 14R's (its most riders on board); at [2] the 14R label gone and
//   "60% buses are standing room only here" and "17% are standing room only here", each in its stretch's key colour.
//   "3. Crowding by Community": his text, on the neighborhoods' standing-room minutes, the measure District 11's
//   24 minutes is.
//   The wait-time story: his step 7 deleted, so the summary comes at [7]; his edited words; and "Average Wait Time by
//   Community".
//   School trips, "1. School Trips: Crowding on Key Routes", two steps: [1] Lincoln High's students' flow with no numbers
//   on it, [2] two labels on the 48, "x% of students on a standing-room only bus", x from the data.
//
//   node tests/crowding-story-step-text-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
import { storyBlocks, panelsOf } from "./board-flow-story.mjs";
import { flowCallouts } from "../src/muni-crowded-trips.mjs";
import { flowFiles, FLOW_CUTS } from "../src/muni-riders.mjs";
import { CROWD_MAP_COLORS } from "../src/muni-peak-maps.mjs";
import { withStoryData } from "../src/muni-story-data.mjs";

const FILE = "content/transportation/safer-streets-whitepaper/part-1/transit.mdx";
const src = fs.readFileSync(path.join(SITE, FILE), "utf8");
// a step's paragraphs as typed, after its tag
const paras = (title) => {
  const step = src.split(/\n(?=<MapStep )/).find((b) => b.includes(`**${title}**`));
  assert.ok(step, `transit.mdx has the "${title}" step`);
  return step.slice(step.indexOf("}}>") + 3, step.indexOf("</MapStep>")).split(/\n[ \t]*\n/).map((t) => t.trim()).filter((t) => t && !t.startsWith("**") && !t.startsWith("!["));
};

// --- the words, word for word, a paragraph each -------------------------------------------------------------------
assert.deepEqual(paras("Crowding on the Commutes"), [
  "[1] Here are the lines residents ride to work.",
  "[1.5] The width of each line shows how many riders are on board on that part of the bus line.  Roughly two in three District 11 riders use the 14R Mission Rapid to get to work.",
  "[2] We use color to show the fraction of buses at each point that are standing-room-only. Each day, the average District 11 resident riding transit spends about 24 minutes on a standing-room-only bus.",
], "Crowding on the Commutes: Bryan's [1], [1.5] and [2], each its own paragraph");
assert.deepEqual(paras("Crowding by Community"), [
  "[1] This map shows average minutes a day on a standing-room-only bus for commuters from different neighborhoods.",
  "Some neighborhoods experience more time on standing-room only buses than other neighborhoods.",
], "Crowding by Community: Bryan's two paragraphs");
assert.deepEqual(paras("Measuring Wait Time"), [
  "[1] Let's show how we measure wait time, using the metric Transport for London uses, and show why it better matches what riders feel than SFMTA's metric.  Here's a simulated bus stop with buses arriving on schedule every 6 minutes.  Passengers arrive at random.",
  "[2] Let's time each rider's wait and average them as they board.",
  "[3] If all buses follow the 6-minute schedule exactly, then the average wait is 3.0 minutes.",
  "[4] Now let’s say the buses keep the 6-minute schedule on average, but arrive with uneven gaps, from 1 to 10 minutes.",
  "[5] Now the average wait is 4.2 minutes.  3.0 minutes based on the schedule, plus 1.2 minutes beyond the schedule.",
  "[6] SFMTA's rule is that a bus is OK if its gap is no more than 5 minutes longer than the scheduled gap.  Let's run the simulation with the same uneven gaps and see how this plays out.",
  "[7] By SFMTA's rule, all 5 buses are OK. By Transport for London's metric, riders waited 1.2 minutes longer than the schedule promised, 40% more.",
], "Measuring Wait Time: Bryan's seven steps, step 7 deleted");
assert.deepEqual(paras("Average Wait Time by Community"), [
  "[1] Here's the average total wait time each day for transit commuters by neighborhood. This captures both transit frequency and excess wait time from uneven gaps.",
], "Average Wait Time by Community: Bryan's text");
assert.deepEqual(paras("SFMTA's Reliability Measures"), [
  "[1] For comparison, this is what SFMTA reported in their 2026-27 Equity Strategy Update",
  "[2] SFMTA said \"Muni Equity Route performance is better or similar to non-equity routes in the same service category\"",
], "SFMTA's Reliability Measures: Bryan's text");
assert.deepEqual(paras("School Trips: Crowding on Key Routes"), [
  "[1] There are two ways to think about the communities involved in school trips.",
  "One is by school, like this map that shows how students get Lincoln High.  Color shows how crowded the line is at that point, and the width shows how many students are on board.",
  "[2] Supervisor Joel Engardio [asked for more room on the overcrowded 48](https://engardio.com/blog/school-visit).  The average student going to school transit on the 48 spends 12.4 minutes a day on a standing-room only bus.",
], "School Trips: Crowding on Key Routes: Bryan's [1] and [2]");
assert.deepEqual(paras("School Trips: Crowding by Home Community"), [
  "[1] The other way is to ask how each neighborhood's students get safer, more convenient routes to school.  This map shows",
  "[2] Let’s look at District 9 (Supervisor Fielder) and where high school students living in D9 go by transit.  These students spend more time on standing-room-only buses than students in other districts.",
  "[3] If we look at which high schools they're going to and the lines, we can also see where crowding happens.",
], "School Trips: Crowding by Home Community: Bryan's [1], [2] and [3]");
assert.deepEqual(paras("Most Crowding"), [
  "Zooming back out to citywide, we can see that whether we focus on each high school as a community or each district, students experience different amounts of crowding on buses on the way to school.",
], "Most Crowding: Bryan's text");
assert.ok(!/headway adherence" standard/.test(src), "the deleted step 7 is gone");

// --- which map each panel brings ---------------------------------------------------------------------------------
const [commutes] = storyBlocks(FILE, "crowding");
const cp = panelsOf(commutes);
const at = (re) => { const p = cp.find((x) => re.test(x.text)); assert.ok(p, `a panel reads ${re}`); return p.state; };
assert.equal(at(/^Here are the lines residents ride to work\.$/).callout ?? null, null, "[1]: no labels");
assert.deepEqual([at(/^The width of each line/).callout, at(/^The width of each line/).compare], ["riders", "M"], "[1.5]: the riders labels, the 14R's and the M's");
assert.equal(at(/^We use color/).callout, "crowd", "[2]: the crowding labels, the 14R's riders label gone");
assert.deepEqual([at(/^This map shows average minutes/).layer, at(/^This map shows average minutes/).measure], ["areas", "crowd"], "Crowding by Community: the neighborhoods' standing-room minutes");
const sp = panelsOf(storyBlocks(FILE, "crowding")[1]);
const s1 = sp.find((p) => /^There are two ways/.test(p.text)).state, s2 = sp.find((p) => /^Supervisor Joel Engardio/.test(p.text)).state;
assert.deepEqual([s1.layer, s1.school, s1.callout ?? null], ["flow", "Lincoln High", null], "school [1]: Lincoln High's flow, no labels");
assert.deepEqual([s2.layer, s2.school, s2.callout, s2.calloutLine], ["flow", "Lincoln High", "students", "48"], "school [2]: the labels on the 48");
const h1 = sp.find((p) => /^The other way is to ask/.test(p.text)).state, h2 = sp.find((p) => /^Let’s look at District 9/.test(p.text)).state, h3 = sp.find((p) => /^If we look at which high schools/.test(p.text)).state;
assert.deepEqual([h1.layer, h1.group, h1.measure, h1.district ?? null], ["areas", "school", "crowd", null], "home community [1]: the neighborhoods' high school standing-room minutes");
assert.deepEqual([h2.layer, h2.group, h2.measure, h2.district], ["areas", "school", "crowd", 9], "home community [2]: the same map, District 9 outlined and named");
// District 9's routed high schoolers' schools with at least 5% of them (tools/muni/crowded-commutes.py's school spread over
// the 2026-12 convenience map routing: Lincoln 277 of 1,352, Lowell 250, Galileo 223, Mission 125, Balboa 95, SOTA 83, O'Connell 81)
assert.deepEqual([h3.layer, h3.group, h3.district, h3.schools], ["flow", "school", 9, ["Lincoln High", "Lowell High", "Galileo High", "Mission High", "Balboa High", "Asawa SOTA High", "O'Connell High"]],
  "home community [3]: District 9's high schoolers' flow, their schools marked");
assert.equal(sp.find((p) => /^Zooming back out to citywide/.test(p.text)).state.layer, "pair", "Most Crowding: the two small maps");
const [wait] = storyBlocks(FILE, "wait-sim");
const wp = panelsOf(wait);
assert.equal(wp.find((p) => /^By SFMTA's rule, all 5 buses/.test(p.text)).state.scene, "summary", "[7] brings the summary");
assert.equal(wp.find((p) => /^SFMTA's rule is that a bus is OK/.test(p.text)).state.scene, "adherence", "[6] runs SFMTA's check");
assert.equal(wp.find((p) => /^Here's the average total wait time/.test(p.text)).state.map.measure, "wait", "Average Wait Time by Community: the neighborhoods' average wait");

// --- the labels' figures, from the story's own copy of the data ---------------------------------------------------
const flow = withStoryData(() => flowFiles()).find((f) => f.path.endsWith("/district-11.js"));
const W = {};
new Function("window", flow.html.toString())(W);
const g = W.__riderFlows["district-11"].commute;
const bin = (v) => { let k = 0; while (k < FLOW_CUTS.length && v >= FLOW_CUTS[k]) k++; return k; };
const st = g.f.map(([l, , v, r], i) => ({ l, r, v: v == null ? -1 : v, c: v == null ? "#b8c0c9" : CROWD_MAP_COLORS[bin(v)], co: [[i, 0], [i, 1], [i, 2]] }));
const top = g.lines[0][0];
assert.equal(top, "14R", "District 11's busiest line is the 14R");
const riders = flowCallouts(st, "riders", top, "M");
const most = (l) => Math.round(Math.max(...st.filter((s) => s.l === l).map((s) => s.r))).toLocaleString("en-US");
assert.deepEqual(riders.map((c) => [c.k, c.text]), [["riders", "1,560 riders pass through here"], ["compare", `${most("M")} riders pass through here`]],
  "[1.5]: Bryan's 1,560 on the 14R, and the M's most riders on board, by the same rule");
assert.equal(most("14R"), "1,560", "the 14R's 1,560 is the data's");
const crowd = flowCallouts(st, "crowd", top, "M");
assert.deepEqual(crowd.map((c) => [c.k, c.text]), [["crowded", "60% buses are standing room only here"], ["uncrowded", "17% are standing room only here"]], "[2]: Bryan's 60% and 17%, the data's");
for (const c of crowd) {
  const v = Number(c.text.match(/^(\d+)%/)[1]) / 100;
  assert.equal(c.color, CROWD_MAP_COLORS[bin(v)], `"${c.text}" is in its key colour`);
}
// school [2]: two points on the 48, each its stretch's share at standing room or fuller, in its colour
const lf = withStoryData(() => flowFiles()).find((f) => f.path.endsWith("/school-lincoln-high.js"));
const LW = {};
new Function("window", lf.html.toString())(LW);
const lg = LW.__riderFlows["school-lincoln-high"].school;
const lst = lg.f.map(([l, , v, r], i) => ({ l, r, v: v == null ? -1 : v, c: `c${i}`, co: [[i, 0], [i, 1], [i, 2]] }));
const on48 = lst.filter((s) => s.l === "48" && s.v >= 0), m48 = Math.max(...on48.map((s) => s.r));
const widest = on48.reduce((a, s) => (s.r > a.r ? s : a)), peak = on48.filter((s) => s.r >= 0.25 * m48).reduce((a, s) => (s.v > a.v ? s : a));
const lab48 = flowCallouts(lst, "students", "48");
assert.deepEqual(lab48.map((c) => [c.k, c.text, c.color]), [
  ["peak", `${Math.round(100 * peak.v)}% of students on a standing-room only bus`, peak.c],
  ["most", `${Math.round(100 * widest.v)}% of students on a standing-room only bus`, widest.c],
], "school [2]: the 48's most crowded busy stretch and its widest, from the data");
// the words' other figures
const D = JSON.parse(fs.readFileSync(path.join(SITE, "data/stories/crowding/muni-crowded-commutes.json"), "utf8"));
const d11 = D.districts.find((d) => String(d.id) === "11");
assert.equal(Math.round(d11.min[0]), 24, "about 24 standing-room minutes a day for District 11's transit riders");
const share = g.lines[0][1] / g.n;
assert.ok(Math.abs(share - 2 / 3) < 0.05, `roughly two in three District 11 riders ride the 14R (${(100 * share).toFixed(0)}%)`);

console.log(`crowding story step text: ok (M ${most("M")} riders, 14R ${(100 * share).toFixed(0)}% of riders; 48: ${lab48.map((c) => c.text.split(" ")[0]).join(" and ")})`);
