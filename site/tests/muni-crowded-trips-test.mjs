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
//   - the dest layer draws a light curved arrow from the district's middle to each of its biggest work neighborhoods
//     outside it, weighted by riders, stopping short of the bubble, under the bubbles and on that layer only (Bryan,
//     2026-12-07: "Show light curved arrows from middle of D11 to different directions");
//   - the story registers as map="crowding" on the site and on the board, and its frame page is published;
//   - every story step's state is one the map reads, each puts its words box in a corner, the steps run in Bryan's order (a district's destinations, its
//     lines by crowding, by delay, then the neighborhoods' share, crowded minutes and excess wait, then school trips);
//   - every figure a step prints is its map's data's, the copy in site/data/stories/crowding.
//
// Run: node tests/muni-crowded-trips-test.mjs

import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";
import * as ct from "../src/muni-crowded-trips.mjs";
import { crowdedCommutes } from "../src/muni-crowded-commutes.mjs";
import { withStoryData } from "../src/muni-story-data.mjs";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

const D = crowdedCommutes();
const T = ct.tripsData(D);
const html = ct.crowdedTripsFigure(D);

// the controls
const groups = [...html.matchAll(/<div class="seg ([\w-]+)"/g)].map((m) => m[1]);
check(groups.join() === "cct-group,cct-measure", `two controls, group and measure (got ${groups})`);
check(/data-v="commute" aria-pressed="true">Commutes/.test(html) && /data-v="crowd" aria-pressed="true">Standing-room minutes<span class="lg"> a day/.test(html), "the map opens on Commutes and crowded minutes");
check(ct.MEASURES.map((m) => m.id).join() === "share,crowd,wait", "the measures are share, standing-room minutes and average wait");
// Bryan, 2026-12-09: average wait per rider replaces excess wait on the measure switch, no new control
check(/class="seg cct-measure"[^]*?data-v="wait" aria-pressed="false">Average wait<span class="lg"> a day/.test(html) && !/data-v="ewt"/.test(html), "the measure switch offers Average wait in place of Excess wait");
check(ct.measureId("ewt") === "wait" && ct.measureId("crowd") === "crowd" && ct.CROWDED_TRIPS_SCRIPT.includes("S.measure = MID(S.measure)"), "a story step's old measure \"ewt\" shows the average wait");
check(!ct.MEASURES.some((m) => /crowd(ed|ing)/i.test(m.label)), "no measure label says crowded or crowding");
check(/F, cable car and BART minutes don't count toward standing room/.test(html) && !/Train, F and cable car minutes/.test(html) && /bus or Muni Metro train counts as standing room/.test(html),
  "the caption says Metro trains count and only the F, cable cars and BART don't (Bryan, 2026-12-09)");
check(/cable cars have none/.test(html), "the caption says cable cars carry no excess wait figure");
check(/7:55 to 9:30 AM on school days on the way there/.test(html), "the caption names the morning window both groups read");

// the rows
const bad = [];
for (const h of T.hoods) for (const r of [h[2], h[3]]) {
  if (r.length !== 9) bad.push(`${h[0]}: ${r.length} fields`);
  if (r[3] != null && r[8] != null && r[3] < r[8]) bad.push(`${h[0]}: average wait ${r[3]} under excess ${r[8]}`);
  if (r[0] > 0 && !(r[7] >= 0 && r[7] <= 1)) bad.push(`${h[0]}: routed ${r[7]}`);
  if (r[1] != null && !(r[1] >= 0 && r[1] <= 1)) bad.push(`${h[0]}: share ${r[1]}`);
  if (r[2] != null && r[2] > r[5] + 0.1) bad.push(`${h[0]}: crowded ${r[2]} over bus ${r[5]}`);
}
check(!bad.length, `every neighborhood row is whole and in range (${bad.slice(0, 3).join("; ")})`);
const or = D.hoods.find((h) => h.name === "Outer Richmond");
check(Math.abs(ct.tripShare(or, "commute") - (or.am_trip[0] + or.pm[0]) / (2 * or.riders)) < 1e-9, "the share is the way there's chance (the 7:55 to 9:30 window an 8 AM departure rides in) and the way home's, averaged");
check(D.windows.commute.there === D.windows.school.there, "commutes and school trips read the same morning window");

// the grey rule (greyReason), the one the page's script runs
const G = (r, m) => ct.greyReason(r, m, T.few, T.cover, T.routed);
//            riders share crowd wait cover bus ecover routed ewt
const base = [500, 0.4, 8, 16, 0.9, 20, 0.9, 0.7, 3];
const withAt = (i, v) => base.map((x, j) => (j === i ? v : x));
check(["share", "crowd", "wait"].every((m) => G(base, m) === null), "a well-covered neighborhood carries every measure");
check(["share", "crowd", "wait"].every((m) => G(withAt(7, 0.2), m) === "routed"), "a neighborhood with under 30% routed is grey on every measure");
check(G(withAt(4, 0.3), "share") && G(withAt(4, 0.3), "crowd") && G(withAt(4, 0.3), "wait") === null, "low crowding cover greys the crowding measures only");
check(G(withAt(6, 0.3), "wait") === "wait" && G(withAt(6, 0.3), "share") === null && G(withAt(6, 0.3), "crowd") === null, "average wait is greyed on its own cover (ecover)");
check(G(withAt(6, 0.3), "ewt") === "wait" && G(base, "ewt") === null, "the old measure name greys as the average wait does");
check(ct.CROWDED_TRIPS_SCRIPT.includes(ct.greyReason.toString()), "the page's script greys bubbles with the same function");
const railHeavy = D.hoods.filter((h) => h.riders >= 100 && h.rail > 0.5);
const T2 = new Map(T.hoods.map((h) => [h[0], h]));
check(railHeavy.every((h) => G(T2.get(h.name)[2], "share") && G(T2.get(h.name)[2], "crowd")), `neighborhoods riding mostly rail with no readings (the F, cable cars, BART) are grey on share and crowded minutes (${railHeavy.map((h) => h.name).join(", ") || "none"})`);
// Muni Metro sends occupancy readings and counts (Bryan, 2026-12-09: "Does nobody take BART? or
// Muni train lines?"), so a neighborhood riding mostly Metro isn't grey for want of readings: the Sunset and Twin Peaks
// carry a share, and the city's ride minutes with a reading are nearly all of them
const metroHoods = ["Sunset/Parkside", "Inner Sunset", "West of Twin Peaks"].map((n) => D.hoods.find((h) => h.name === n));
check(metroHoods.every((h) => h && G(T2.get(h.name)[2], "share") === null) && D.city.cover >= 0.9, `neighborhoods riding Muni Metro carry a standing-room share, and ${D.city.cover} of the city's ride minutes have a reading`);
const unrouted = D.hoods.filter((h) => h.riders >= 100 && h.routed < T.routed);
check(unrouted.length > 0 && unrouted.every((h) => ["share", "crowd", "wait"].every((m) => G(T2.get(h.name)[2], m) === "routed")), `neighborhoods under the routed floor are grey everywhere (${unrouted.map((h) => h.name).join(", ")})`);
const ccm = await import("../src/muni-crowded-commutes.mjs");
check(/"routed":0\.3/.test(ccm.crowdedCommutesMap(D)) && /D\.routed/.test(ccm.CROWDED_COMMUTES_SCRIPT), "the dashboard's crowded commutes map greys on the routed floor too");

// the About page says what the map can't (finding 9) and how it greys
const about = (await import("../src/pages/transportation-muni-about.mjs")).render();
const aboutTxt = typeof about === "string" ? about : JSON.stringify(about);
check(/id="crowded-trips"/.test(aboutTxt) && /the 36, the F and the 1X/.test(aboutTxt) && /Cable cars have none/.test(aboutTxt), "the About page's crowded trips section notes the low-frequency lines and cable cars");
check(T.city.commute[2] === D.city.min[0] && T.city.school[2] === D.city.smin[0], "the citywide row carries the file's crowded minutes");

// the lines
const d11 = T.districts["11"];
check(d11 && d11.lines[0] === "14R" && d11.lines.length <= ct.KEY_MAX, `District 11's key lines lead with the 14R (${d11 && d11.lines})`);
check(Object.values(T.districts).every((d) => d.lines.length && d.dest.length && d.outline.length), "every district has key lines, destinations and an outline");
// the dest layer's flow arrows (Bryan, 2026-12-07: "Show light curved arrows from middle of D11 to different directions")
{
  const d = T.districts["11"], F = ct.flowArrows(d.center, d.outline, d.dest, T.hoods, T.flow.min, T.flow.max);
  const shafts = F.features.filter((f) => !f.properties.head), heads = F.features.filter((f) => f.properties.head);
  const name = (n) => T.hoods[d.dest.find((x) => x[1] === n)[0]][0];
  const to = shafts.map((f) => name(f.properties.n));
  check(shafts.length === heads.length && shafts.length >= 5 && shafts.length <= ct.FLOW_MAX, `District 11 gets one arrow and head per big destination (${shafts.length})`);
  check(to.slice(0, 3).join() === "Financial District/South Beach,Tenderloin,South of Market", `its arrows lead with the three step 1 names (${to.slice(0, 3)})`);
  check(!to.includes("Excelsior") && !to.includes("Outer Mission"), "no arrow to a neighborhood inside District 11");
  check(shafts.every((f) => f.properties.n >= ct.FLOW_MIN), `every arrow carries at least ${ct.FLOW_MIN} riders`);
  check(shafts.every((f, i) => f.properties.w >= 1 && f.properties.w <= 4.5 && (i === 0 || f.properties.w <= shafts[i - 1].properties.w)) && shafts[0].properties.w === 4.5,
    `arrow weight goes with riders (${shafts.map((f) => f.properties.w)})`);
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  check(shafts.every((f) => near(f.geometry.coordinates[0], d.center)), "every arrow starts at the district's middle");
  // curved: the shaft's middle point sits off the straight line from the middle to its destination
  const off = shafts.map((f) => {
    const c = f.geometry.coordinates, m = c[Math.floor(c.length / 2)], e = T.hoods[d.dest.find((x) => x[1] === f.properties.n)[0]][1];
    const [ax, ay] = [e[0] - d.center[0], e[1] - d.center[1]], [bx, by] = [m[0] - d.center[0], m[1] - d.center[1]];
    return Math.abs(ax * by - ay * bx) / Math.hypot(ax, ay) / Math.hypot(ax, ay);
  });
  check(off.every((x) => x > 0.04), `every arrow is curved (${off.map((x) => x.toFixed(2))})`);
  // it stops short of the destination's bubble
  // it stops at its bubble's edge at the camera's zoom: about 3 px off the bubble's radius, at a district's 12.8 and a phone's 11.5
  for (const z of [12.8, 11.5]) {
    const mpp = 78271.52 * Math.cos(d.center[1] * Math.PI / 180) / 2 ** z, rpx = 0.3 + 0.25 * (z - 10);
    const G = ct.flowArrows(d.center, d.outline, d.dest, T.hoods, T.flow.min, T.flow.max, z).features.filter((f) => f.properties.head);
    const gaps = G.map((f) => { const e = T.hoods[d.dest.find((x) => x[1] === f.properties.n)[0]][1], tip = f.geometry.coordinates[0][0];
      const m = Math.hypot((tip[0] - e[0]) * 111320 * Math.cos(e[1] * Math.PI / 180), (tip[1] - e[1]) * 111320);
      return m / mpp - rpx * Math.sqrt(f.properties.n); });
    check(G.length === heads.length && gaps.every((g) => g > 1 && g < 6), `at zoom ${z} every arrow stops just short of its bubble (${gaps.map((g) => g.toFixed(1))} px)`);
  }
  // different directions: the arrows span more than a quarter turn
  const ang = shafts.map((f) => { const c = f.geometry.coordinates.at(-1); return Math.atan2(c[1] - d.center[1], c[0] - d.center[0]); });
  check(Math.max(...ang) - Math.min(...ang) > Math.PI / 2, "the arrows point in different directions");
  check(Object.values(T.districts).every((x) => x.center && ct.flowArrows(x.center, x.outline, x.dest, T.hoods, T.flow.min, T.flow.max).features.length >= 2),
    "every district has a middle in the city and at least one arrow");
  check(T.districts["4"].center[0] > -122.52, `District 4's middle is in the Sunset, not the Farallones (${T.districts["4"].center})`);
  const S = ct.CROWDED_TRIPS_SCRIPT;
  check(S.includes(ct.flowArrows.toString()) && /"cc-flow": "dest", "cc-flow-head": "dest"/.test(S) && /setData\(S\.layer === "dest" \? flowFeatures\(/.test(S),
    "the page draws the arrows from the same function, on the dest layer only");
  check(S.indexOf('id: "cc-flow"') < S.indexOf('id: "cc-dest"') && /"line-color": "#7d8ea3", "line-opacity": 0\.6/.test(S), "the arrows are a calm grey under the bubbles");
}
const ix = T.lines.names.indexOf("14R");
check(ix >= 0 && T.lines.seg.filter((s) => s[0] === ix).length > 20, "the page carries the 14R's stretches");

// registration
const board = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/components/map-story.mjs"), "utf8");
check(board.includes(`crowding: { path: '${ct.STORY_PATH}?story=1', state: 'sfworks:cc-state'`), "the board's MapStory knows map=\"crowding\"");
const story = fs.readFileSync(path.join(SITE, "src/safety-map/story.mjs"), "utf8");
check(/crowding: CROWDING/.test(story), "the site's MapStory knows map=\"crowding\"");
const page = await import("../src/pages/transportation-muni-crowded-trips.mjs");
check(page.path + "/" === ct.TOOL_PATH && /figure class="cct"/.test(page.render()), "the frame page is published at the tool's address");

// the stories: the morning commute, then school trips (Bryan, 2026-12-09, on the step text doc: "Please edit and fill in
// parts of the story and then implement draft")
const mdx = fs.readFileSync(path.join(SITE, "tests/fixtures/crowding-part-1-story.mdx"), "utf8");
const blocks = [...mdx.matchAll(/^<MapStory map="crowding">\n([\s\S]*?)^<\/MapStory>/gm)];
check(blocks.length === 2, `the fixture has the two crowding stories (${blocks.length})`);
const steps = blocks.flatMap((b) => parseSteps(b[1], "crowding-part-1-story.mdx"));
const LAYERS = ["areas", "dest", "lines", "flow"], KEYS = new Set(["layer", "group", "measure", "metric", "district", "camera", "box", "school"]);
const okState = (s) => Object.keys(s).every((k) => KEYS.has(k)) && LAYERS.includes(s.layer || "areas") &&
  (!s.measure || ct.MEASURES.some((m) => m.id === ct.measureId(s.measure))) && (!s.group || ct.GROUPS.some((g) => g.id === s.group)) &&
  (!s.metric || ["crowd", "ewt"].includes(s.metric)) &&
  (s.layer === "areas" || (s.layer === "flow" && s.school ? T.schools.some((x) => x[0] === s.school) : T.districts[String(s.district)]));
check(steps.every((s) => okState(s.state)), "every step's state is one the map reads, its school one with a flow");
check(steps.every((s) => s.state.box && s.state.box !== "middle-left"), "every step puts its words box in a corner (Bryan: \"put these boxes up top, or move them around\")");
const order = steps.map((s) => `${s.state.layer}${s.state.layer === "lines" ? ":" + s.state.metric : ""}${s.state.layer === "areas" ? ":" + (s.state.group || "commute") + ":" + s.state.measure : ""}${s.state.layer === "flow" ? ":" + (s.state.school || "district " + s.state.district) : ""}`);
const want = ["dest", "lines:crowd", "lines:crowd", "lines:ewt", "areas:commute:wait", "areas:commute:share", "flow:Lincoln High", "areas:school:crowd", "flow:district 1"];
check(order.join() === want.join(), `the steps run in the step text doc's order (${order.join(" > ")})`);
check(steps.every((s) => s.md && !/[—–;]/.test(s.md)), "every step has words, with no dashes or semicolons");
const sentences = (md) => md.replace(/\*\*.+?\*\*/, "").trim().split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean).length;
check(steps.every((s) => sentences(s.md) >= 1 && sentences(s.md) <= 3), `every step is one to three sentences (${steps.map((s) => sentences(s.md))})`);

// every figure in the words, from the data the story's map draws: its own copy (src/muni-story-data.mjs), which the
// daily refresh leaves alone, so a refresh can't put the words out of step with the map or stop on them
const storyPage = await import("../src/pages/transportation-muni-crowded-trips-story.mjs");
{
  const SD = withStoryData(() => crowdedCommutes()), inPage = (html, id) => JSON.parse(new RegExp(`id="${id}">([^<]*)<`).exec(html)[1]);
  check(storyPage.path + "/" === ct.STORY_PATH && ct.MAP.attrs.includes(`${ct.STORY_PATH}?story=1`), "the site's story frames its own page");
  check(inPage(storyPage.render(), "cct-data").city.commute[2] === SD.city.min[0] && storyPage.render().includes(`Data updated ${SD.read}`), "the story's page draws its own copy of the data and prints that copy's date");
  check(inPage(page.render(), "cct-data").city.commute[2] === D.city.min[0] && page.render().includes(`Data updated ${D.read}`), "the explorable map draws the live data");
  const flows = storyPage.pages();
  check(flows.length > 40 && flows.every((f) => f.path.startsWith(`${ct.STORY_PATH}flows/`) && f.file === f.path.slice(1)) && storyPage.render().includes(`${ct.STORY_PATH}flows/`) && !storyPage.render().includes(`${ct.TOOL_PATH}flows/`), "the story's page loads its own riders' flows");
  check(crowdedCommutes().read === D.read, "reading the story's copy leaves the live data in place");
}
const F = ct.MAP.figures();
const n = (k) => F[k].toLocaleString("en-US");
const hundreds = (v) => (Math.round(v / 100) * 100).toLocaleString("en-US");
const words = [
  // Bryan, 2026-12-09: "some transit map steps had too much information on them", so each step keeps the figures it needs
  [0, `About ${hundreds(F.d11_n)} residents`],
  [2, `about ${Math.round(F.d11_crowd_min / 2)} of their ${Math.round(F.d11_bus_min / 2)} minutes`],
  [3, `${F.d11_wait_min} minutes a day`],
  [4, `${F.twin_peaks_wait_min} minutes a day`], [4, `against ${F.city_commute_wait_min} citywide`], [4, "under 13"],
  [5, `${F.outer_richmond_share_pc}% of the Outer Richmond's transit commuters`],
  [5, `${F.financial_district_south_beach_share_pc}% in the Financial District`], [5, `Citywide it's ${F.city_commute_share_pc}%`],
  [6, `${F.line_48_bell_crowded_trips} of its ${F.line_48_bell_trips} trips`],
  [8, `${n("d1_school_n")} public high schoolers riding Muni, ${n("d1_school_bell_n")} (${F.d1_school_bell_pc}%)`],
  [8, `Citywide, ${F.city_school_bell_pc}% do`],
];
for (const [i, w] of words) check(steps[i].md.includes(w), `step ${i + 1} prints "${w}" from the data`);
check(F.d11_dest1 === "Financial District/South Beach" && F.d11_dest2 === "Tenderloin" && F.d11_dest3 === "South of Market", "District 11's top three work neighborhoods are the ones step 1 names, in order");
check(F.d11_commute_line_14R_n / F.d11_commute_routed > 0.5, `more than half of District 11's routed riders ride the 14R, as step 3 says (${F.d11_commute_line_14R_n} of ${F.d11_commute_routed})`);
check(F.wait_top[0][0] === "Twin Peaks" && F.wait_top[1][0] === "West of Twin Peaks", `Twin Peaks and West of Twin Peaks wait longest (${F.wait_top.slice(0, 2).map((x) => x.join(" "))})`);
const low = F.wait_top.slice(-3).map((x) => x[0]).sort();
check(low.join() === ["Japantown", "Outer Mission", "Outer Richmond"].join() && F.wait_top.slice(-3).every((x) => x[1] < 13), `Japantown, the Outer Mission and the Outer Richmond wait least, each under 13 minutes (${F.wait_top.slice(-3).map((x) => x.join(" "))})`);
check(F.share_shown.includes("Financial District/South Beach") && F.share_shown.includes("Outer Richmond"), "the Outer Richmond and the Financial District are on the share map");
check(F.city_school_share_pc > F.city_commute_share_pc && F.city_school_crowd_min > F.city_commute_crowd_min, "high schoolers have it worse than commuters, on share and crowded minutes");
check(F.d1_school_crowd_min < F.city_school_crowd_min && F.d1_school_bell_pc < F.city_school_bell_pc, "District 1's high schoolers ride fewer standing-room buses than the city's, as step 9 says");
check(Number.isFinite(F.school_lincoln_high_n) && F.school_lincoln_high_n > 0, `Lincoln High has students riding Muni there (${F.school_lincoln_high_n})`);
// every number in the words is one this test checked
// names, not figures: the districts, the lines, and the 2021 newsletter's address (link targets are left out)
const NAMES = new Set(["11", "14", "38", "1", "28", "29", "48", "13"]);
check(steps.every((s) => s.md.replace(/\]\([^)]*\)/g, "]").split(/\s+/).length <= 55), `no step runs over 55 words (${steps.map((s) => s.md.replace(/\]\([^)]*\)/g, "]").split(/\s+/).length)})`);
const loose = steps.flatMap((s, i) => (s.md.replace(/\]\([^)]*\)/g, "]").match(/\d[\d,.]*\d|\d/g) || [])
  .filter((x) => !NAMES.has(x) && !words.some(([j, w]) => j === i && w.includes(x))).map((x) => `step ${i + 1}: ${x}`));
check(!loose.length, `no number in the words goes unchecked (${loose.join(", ")})`);

if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
