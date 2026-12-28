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
//   - every figure a step prints is the data's (a typed number left behind by a refresh fails here).
//
// Run: node tests/muni-crowded-trips-test.mjs

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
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
check(/class="seg cct-measure"[^]*?data-v="wait" aria-pressed="false">Average wait<span class="lg"> time per day/.test(html) && !/data-v="ewt"/.test(html), "the measure switch offers Average wait in place of Excess wait");
check(ct.measureId("ewt") === "wait" && ct.measureId("crowd") === "crowd" && ct.CROWDED_TRIPS_SCRIPT.includes("S.measure = MID(S.measure)"), "a story step's old measure \"ewt\" shows the average wait");
check(!ct.MEASURES.some((m) => /crowd(ed|ing)/i.test(m.label)), "no measure label says crowded or crowding");
check(/F, cable car, BART and Caltrain minutes don't count toward standing room/.test(html) && !/Train, F and cable car minutes/.test(html) && /bus or Muni Metro train counts as standing room/.test(html),
  "the caption says Metro trains count and only the F, cable cars, BART and Caltrain don't (Bryan, 2026-12-09)");
// trips route on BART and Caltrain too (the convenience map's routing build), and say so
check(/We route each trip on Muni, BART and Caltrain/.test(html) && /BART and Caltrain boardings aren't in it/.test(html), "the caption says trips route on Muni, BART and Caltrain and the average wait is Muni's boardings");
check(/cable cars have none/.test(html), "the caption says cable cars carry no excess wait figure");
// Bryan, 2026-12-14: "switch to timed arrival please for buses that are less frequent than 12 minutes"
check(/2 minutes on a line that runs less often than every 12 minutes/.test(html), "the caption says an infrequent line's scheduled wait is 2 minutes");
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
check(metroHoods.every((h) => h && G(T2.get(h.name)[2], "share") === null) && D.city.cover >= 0.9 * (1 - D.city.rail), `neighborhoods riding Muni Metro carry a standing-room share, and ${D.city.cover} of the city's ride minutes have a reading (${D.city.rail} on BART, Caltrain, the F and cable cars, which send none)`);
const unrouted = D.hoods.filter((h) => h.riders >= 100 && h.routed < T.routed);
check(unrouted.every((h) => ["share", "crowd", "wait"].every((m) => G(T2.get(h.name)[2], m) === "routed")), `neighborhoods under the routed floor are grey everywhere (${unrouted.map((h) => h.name).join(", ")})`);
const ccm = await import("../src/muni-crowded-commutes.mjs");
check(/"routed":0\.3/.test(ccm.crowdedCommutesMap(D)) && /D\.routed/.test(ccm.CROWDED_COMMUTES_SCRIPT), "the dashboard's crowded commutes map greys on the routed floor too");

// the About page says what the map can't (finding 9) and how it greys
const about = (await import("../src/pages/transportation-muni-about.mjs")).render();
const aboutTxt = typeof about === "string" ? about : JSON.stringify(about);
check(/id="crowded-trips"/.test(aboutTxt) && /less often than every 12 minutes in that hour, like the 36 or the 58, we take the scheduled wait as 2 minutes/.test(aboutTxt) && /Cable cars have none/.test(aboutTxt), "the About page's crowded trips section gives the low-frequency lines' timed 2-minute wait and notes cable cars");
check(T.city.commute[2] === D.city.min[0] && T.city.school[2] === D.city.smin[0], "the citywide row carries the file's crowded minutes");

// the lines
const d11 = T.districts["11"];
check(d11 && d11.lines.includes("14R") && d11.lines.length <= ct.KEY_MAX, `District 11's key lines include the 14R (${d11 && d11.lines})`);
check(Object.values(T.districts).every((d) => d.lines.length && d.dest.length && d.outline.length), "every district has key lines, destinations and an outline");
// a neighborhood a story step names ("hood"; Bryan, 2026-12-15, the Outer Richmond as 1.4's crowding example): its riders,
// work neighborhoods summing to them (crowded-commutes.py work_dests), key lines from its flow, outline and flow key
{
  const o = T.hoodAreas["Outer Richmond"], rows = D.hoods.filter((h) => h.riders > 0);
  check(o && o.riders === D.hoods.find((h) => h.name === "Outer Richmond").riders && o.lines[0] === "38R" && o.outline.length && o.key === "hood-outer-richmond",
    `the Outer Richmond's map entry: ${o && o.riders} riders, lines ${o && o.lines}, flow ${o && o.key}`);
  check(rows.every((h) => h.dest && Math.abs(h.dest.reduce((a, x) => a + x[1], 0) - h.riders) <= h.dest.length + 1), "every neighborhood's work destinations sum to its riders");
  check(rows.every((h) => T.hoodAreas[h.name] && T.hoodAreas[h.name].outline.length), "every neighborhood with riders has a map entry with an outline");
  const F0 = ct.figures(D);
  check(F0.d11_downtown_n === F0.d11_dest1_n + F0.d11_dest2_n + F0.d11_dest3_n, `"the downtown area" is the dest step's three highlighted neighborhoods (${F0.d11_downtown_n})`);
}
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
  check(S.includes(ct.flowArrows.toString()) && /"cc-flow": "dest", "cc-flow-head": "dest"/.test(S) && /\["cc-flow", S\.layer === "dest" \? flowFeatures\(/.test(S),
    "the page draws the arrows from the same function, on the dest layer only");
  check(S.indexOf('id: "cc-flow"') < S.indexOf('id: "cc-dest"') && /"line-color": "#7d8ea3", "line-opacity": 0\.6/.test(S), "the arrows are a calm grey under the bubbles");
}
const ix = T.lines.names.indexOf("14R");
check(ix >= 0 && T.lines.seg.filter((s) => s[0] === ix).length > 20, "the page carries the 14R's stretches");

// the lines' morning average wait, metric "wait_am": the weekday AM timetabled wait plus the excess, from the stop file
{
  const read = (...p) => JSON.parse(fs.readFileSync(path.join(SITE, "data", ...p), "utf8"));
  const P = read("muni-peak.json"), M = read("muni-map.json"), stops = new Map(M.stops.map((s) => [s.stop, s.name]));
  check((ct.METRICS || []).includes("wait_am") && ct.METRICS.includes("ewt") && T.lines.wait_am, 'the lines layer still takes the morning metrics, "wait_am" and "ewt"');
  const gz = path.join(SITE, "..", "data", "muni-ewt", "stoppeak", `${P.ewt.month}.csv.gz`);
  const [head, ...rows] = zlib.gunzipSync(fs.readFileSync(gz)).toString().trim().split(/\r?\n/).map((l) => l.split(","));
  const c = Object.fromEntries(head.map((h, i) => [h, i])), by = new Map();
  for (const r of rows) {
    if (![6, 7, 8].includes(+r[c.hr])) continue;
    const label = M.lines[r[c.route]] && `${r[c.route]} ${M.names[r[c.route]] || ""}`.trim();
    const order = label && M.lines[r[c.route]].order[r[c.dir]];
    if (!order) continue;
    const k = [label, stops.get(order.at(-1)), stops.get(r[c.stop])].join("|");
    const a = by.get(k) || { ids: new Set(), swt: 0, eb: 0, awt: 0, ob: 0 };
    a.ids.add(r[c.stop]); a.swt += r[c.swt] * r[c.eb]; a.eb += +r[c.eb];
    if (r[c.awt]) { a.awt += r[c.awt] * r[c.ob]; a.ob += +r[c.ob]; }
    by.set(k, a);
  }
  // each stretch on the key lines whose stop name is one stop: timetabled wait plus its excess column, against its wait
  let n = 0; const off = [];
  for (const r of P.seg) {
    const a = by.get([P.lines[r[0]], P.names[r[1]], P.names[r[2]]].join("|"));
    if (!a || a.ids.size !== 1 || r[6] == null || !T.lines.full.includes(P.lines[r[0]])) continue;
    n++;
    if (!(Math.abs(a.swt / a.eb + r[6] - r[12]) < 0.011) || !(Math.abs(a.awt / a.ob - r[12]) < 0.006)) off.push(`${P.lines[r[0]]} ${P.names[r[2]]} ${r[12]}`);
  }
  check(n > 500 && !off.length, `the wait column is the AM timetabled wait plus the excess (${n} stretches; ${off.slice(0, 3).join(", ")})`);
  check(P.seg.every((r) => (r[6] == null) === (r[12] == null)), "a stretch has a wait where it has an AM excess wait, and is grey elsewhere");
  check(P.seg.every((r) => r.length === 14 && (r[7] == null) === (r[13] == null) && (r[13] == null || r[13] >= Math.max(0, r[7]))), "a stretch has a PM wait where it has a PM excess wait, and never under it");
  const J = ct.CROWDED_TRIPS_SCRIPT;
  check(/S\.metric === "wait_am" \? 4/.test(J) && T.lines.seg.every((s) => s.length === 5 && (s[4] == null) === (s[3] == null)), "the page draws its fifth field for it");
  check(/"Average wait, weekday mornings/.test(J) && /min average wait/.test(J), "its key and tooltip say average wait");
}

// both commutes (Bryan, 2026-12-10, on the story's second card: "Update the story and data to refer only to Commutes and
// for both morning and evening")
{
  const { riderFlows, flowFiles, RIDERS_JS, BOTH_CUTS } = await import("../src/muni-riders.mjs");
  const RF = riderFlows();
  for (const [id, a] of Object.entries(RF.areas.district)) {
    const c = a.commute, b = [];
    if (!c.min || c.min.length !== c.f.length) b.push("min");
    if (!c.w || !c.w.length) b.push("w");
    else {
      const am = c.w.reduce((t, x) => t + x[5], 0), pm = c.w.reduce((t, x) => t + x[6], 0);
      // the wait spots count Muni boardings, so every rider whose trip boards Muni (nm); a BART-only trip has none
      const nm = c.nm ?? c.n;
      if (am < 0.9 * nm || pm < 0.9 * nm) b.push(`boardings ${am} out, ${pm} home of ${nm} Muni riders`);
    }
    check(!b.length, `District ${id}'s commute flow carries both commutes (${b.join(", ") || "ok"})`);
  }
  const c = RF.areas.district["11"].commute;
  const all14 = c.f.map(([i, n], k) => [RF.lines[RF.st[i][0]], n, c.min && c.min[k]]).filter((x) => x[0] === "14R");
  const m14 = all14.filter((x) => x[1] >= 0.5 * Math.max(...all14.map((y) => y[1])));   // its busy stretches
  check(m14.length > 3 && m14.every((x) => x[2] > 2 && x[2] < 27), `the 14R's District 11 riders stand ${m14[0] && m14[0][2]} minutes each way, in colour`);
  // trips route on BART too, so District 11's riders mostly ride BART downtown and board Muni at home in the morning
  // and at Balboa Park station on the way home
  const five = (c.w || []).find((x) => /Balboa Park BART/.test(x[2])), geneva = (c.w || []).find((x) => /Geneva Ave & Mission St/.test(x[2]));
  check(five && five[6] > 10 * five[5] && geneva && geneva[5] > 2 * geneva[6], `District 11 gets on at home in the morning and at Balboa Park station in the evening (${five}; ${geneva})`);
  // a stop's wait mixes its own morning and evening waits, so it lies between them
  const P = JSON.parse(fs.readFileSync(path.join(SITE, "data", "muni-peak.json"), "utf8"));
  const at = P.seg.filter((x) => five && P.names[x[2]] === five[2]).map((x) => x[13]).filter((v) => v != null);
  check(five && at.length && five[4] >= Math.min(...at) - 0.5 && five[4] <= Math.max(...at) + 4, `the evening stop at Balboa Park reads the PM wait (${five && five[4]}, its lines ${at})`);
  // the page: the story's crowd and wait steps use them, and say commutes, not morning
  const J = ct.CROWDED_TRIPS_SCRIPT, w = {};
  new Function("window", "document", RIDERS_JS.split("<script>").find((x) => x.includes("window.sfRiders")).replace(/<\/script>[^]*$/, ""))(w, {});
  const fw = {}, file = flowFiles().find((x) => x.path.endsWith("/district-11.js"));
  new Function("window", file.html.toString())(fw);
  const e = fw.__riderFlows["district-11"];
  const both = w.sfRiders.features(e, "commute", "both"), old = w.sfRiders.features(e, "commute"), plain = w.sfRiders.features(e, "commute", "lines");
  check(both.fc.features.some((f, i) => f.properties.c !== old.fc.features[i].properties.c) && both.fc.features.every((f, i) => (f.properties.v < 0 ? null : f.properties.v) === e.commute.min[i]), "card 2's flow is coloured by minutes over both commutes");
  check(new Set(plain.fc.features.map((f) => f.properties.c)).size === 1 && !plain.br.features.length && plain.lb.features.length >= 2, "card 3's lines are one grey, badges kept");
  check(/commuters on board, both commutes/.test(J) && /Average wait at each stop, both commutes/.test(J) && !/8 AM trip to work|morning rush|morning commute/i.test(J.slice(J.indexOf("function flowTitle"), J.indexOf("function keyHtml"))), "the commute steps' titles say both commutes, with nothing morning only");
  check(/% of " \+ who \+ "' " \+ \(S\.group === "school" \? "rush-hour trips" : "commutes"\)/.test(J), "a commuters' share is of their commutes");
  check(/students|high schoolers/i.test(J) && /morning bell trip to school/.test(J), "the school trips story keeps its morning bell wording");
  check(/L\[S\.metric\] \|\| L\.crowd/.test(J), "the lines draw even on the stops' metric, which has no scale of its own for stretches");
  check(JSON.stringify(BOTH_CUTS) === JSON.stringify(ct.MEASURES.find((m) => m.id === "crowd").cuts.map((x) => x / 2)), "a shade means the same minutes on the flow (each way) as on the neighborhoods (a day)");
}

// registration
const board = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/components/map-story.mjs"), "utf8");
check(board.includes(`crowding: { flow: true, path: '${ct.TOOL_PATH}?story=1&flow', state: 'sfworks:cc-state'`), "the board's MapStory knows map=\"crowding\"");
const story = fs.readFileSync(path.join(SITE, "src/safety-map/story.mjs"), "utf8");
check(/crowding: CROWDING/.test(story), "the site's MapStory knows map=\"crowding\"");
const page = await import("../src/pages/transportation-muni-crowded-trips.mjs");
check(page.path + "/" === ct.TOOL_PATH && /figure class="cct"/.test(page.render()), "the frame page is published at the tool's address");

// the pair layer (Bryan, on the school trips story's third card: "Show small multiples, two maps"): a bubble a school,
// and one a district, each with the same figures the school trips map and the steps read
check(T.pair.district.length === 11 && T.pair.school.length >= 15, `the pair layer has every district and the high schools (${T.pair.district.length}, ${T.pair.school.length})`);
for (const k of ["district", "school"]) check(T.pair[k].every((r) => r[2] && r[2][0] < -122 && r[3] > 0), `every ${k} on the pair layer has a place and riders`);
check(JSON.stringify(T.pair.district.map((r) => r[4])) === JSON.stringify(D.districts.map((d) => d.smin[0])), "the districts' standing-room minutes are the data's");
check(T.pair.school.filter((r) => r[4] == null).every((r) => r[3] < 100 || /Burton/.test(r[0])) && T.pair.school.find((r) => /Galileo/.test(r[0]))[4] === ct.figures(D).school_galileo_high_crowd_min, "only the schools with too few routed riders are grey, and Galileo's minutes are the data's");
for (const x of ct.CROWDED_TRIPS_SCRIPT.matchAll(/<script>([\s\S]*?)<\/script>/g)) { let err = ""; try { new Function(x[1]); } catch (e) { err = e.message; } check(!err, `the map's script parses (${err || "ok"})`); }
check(/class="cct-pair" hidden>/.test(html) && (html.match(/data-pair="/g) || []).length === 2, "the pair layer starts hidden, with two maps");

// the stories: the morning commute, then school trips (Bryan, 2026-12-09, on the step text doc: "Please edit and fill in
// parts of the story and then implement draft")
const mdx = fs.readFileSync(path.join(SITE, "tests/fixtures/crowding-part-1-story.mdx"), "utf8");
const blocks = [...mdx.matchAll(/^<MapStory map="crowding">\n([\s\S]*?)^<\/MapStory>/gm)];
check(blocks.length === 2, `the fixture has the two crowding stories (${blocks.length})`);
const steps = blocks.flatMap((b) => parseSteps(b[1], "crowding-part-1-story.mdx"));
const LAYERS = ["areas", "dest", "lines", "flow", "pair"], KEYS = new Set(["layer", "group", "measure", "metric", "district", "hood", "tract", "by", "camera", "box", "school"]);
const okState = (s) => Object.keys(s).every((k) => KEYS.has(k)) && LAYERS.includes(s.layer || "areas") &&
  (!s.measure || ct.MEASURES.some((m) => m.id === ct.measureId(s.measure))) && (!s.group || ct.GROUPS.some((g) => g.id === s.group)) &&
  (!s.metric || (ct.METRICS || ["crowd", "ewt"]).includes(s.metric)) &&
  (s.layer === "areas" || (s.layer === "flow" && s.school ? T.schools.some((x) => x[0] === s.school) : s.tract != null ? T.tractAreas[s.tract] : s.hood != null ? T.hoodAreas[s.hood] : T.districts[String(s.district)]));
check(steps.every((s) => okState(s.state)), "every step's state is one the map reads, its school one with a flow");
check(steps.every((s) => s.state.box && s.state.box !== "middle-left"), "every step puts its words box in a corner (Bryan: \"put these boxes up top, or move them around\")");
const order = steps.map((s) => `${s.state.layer}${s.state.layer === "lines" ? ":" + s.state.metric : ""}${s.state.layer === "areas" ? ":" + (s.state.group || "commute") + ":" + s.state.measure : ""}${s.state.layer === "flow" ? ":" + (s.state.school || "district " + s.state.district) : ""}`);
const want = ["dest", "lines:crowd", "lines:crowd", "lines:ewt", "areas:commute:wait", "areas:commute:share", "flow:Lincoln High", "areas:school:crowd", "flow:district 1"];
check(order.join() === want.join(), `the steps run in the step text doc's order (${order.join(" > ")})`);
check(steps.every((s) => s.md && !/[—–;]/.test(s.md)), "every step has words, with no dashes or semicolons");
const sentences = (md) => md.replace(/\*\*.+?\*\*/, "").trim().split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean).length;
check(steps.every((s) => sentences(s.md) >= 1 && sentences(s.md) <= 3), `every step is one to three sentences (${steps.map((s) => sentences(s.md))})`);

// every figure in the words, from the data the story draws: its own copy in site/data/stories/crowding, which the
// daily refresh leaves alone (src/muni-story-data.mjs), so a refresh moving the live files does not fail the words
const F = withStoryData(() => ct.figures(crowdedCommutes()));
const n = (k) => F[k].toLocaleString("en-US");
const hundreds = (v) => (Math.round(v / 100) * 100).toLocaleString("en-US");
const words = [
  [0, `About ${hundreds(F.d11_n)} residents`], [0, n("d11_dest1_n")], [0, n("d11_dest2_n")], [0, n("d11_dest3_n")],
  [2, `about ${Math.round(F.d11_crowd_min / 2)} of their ${Math.round(F.d11_bus_min / 2)} minutes`],
  [3, `${F.d11_wait_min} minutes a day`],
  [4, (F.twin_peaks_riders + F.west_of_twin_peaks_riders).toLocaleString("en-US")], [4, `${F.twin_peaks_wait_min} and ${F.west_of_twin_peaks_wait_min} minutes a day`],
  [4, `against ${F.city_commute_wait_min} citywide`], [4, "under 13 minutes"],
  [5, `${n("outer_richmond_share_n")} of the Outer Richmond's ${n("outer_richmond_riders")} transit commuters (${F.outer_richmond_share_pc}%)`],
  [5, `${n("financial_district_south_beach_share_n")} of ${n("financial_district_south_beach_riders")} in the Financial District (${F.financial_district_south_beach_share_pc}%)`],
  [5, `about ${hundreds(F.city_commute_share_n)} of ${hundreds(F.city_commute_n)} (${F.city_commute_share_pc}%)`],
  [6, `${F.line_48_bell_crowded_trips} of the 48's ${F.line_48_bell_trips} trips`],
  [8, `mostly the ${F.d1_school_lines.slice(0, 3).join(", ")} and ${F.d1_school_lines[3]}`],
  [8, `${n("d1_school_bell_n")} of the ${n("d1_school_n")} riding Muni (${F.d1_school_bell_pc}%)`],
  [8, `${F.d1_school_crowd_min} standing-room minutes a day, against ${F.city_school_crowd_min} citywide, where ${F.city_school_bell_pc}%`],
];
for (const [i, w] of words) check(steps[i].md.includes(w), `step ${i + 1} prints "${w}" from the data`);
check(F.d11_dest1 === "Financial District/South Beach" && F.d11_dest2 === "Tenderloin" && F.d11_dest3 === "South of Market", "District 11's top three work neighborhoods are the ones step 1 names, in order");
// Bryan, 2026-12-14: "roughly 2/3 use 14R; that doesn't quite compute. If there's 5,000 people and 1,560 riders pass
// through": the 14R sentence counts against the same 5,500 transit commuters the step before names, not the routed riders.
{
  const page = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/transit.mdx"), "utf8");
  const s14 = page.split(/\n\s*\n/).find((p) => p.includes("14R Mission Rapid"));
  const want = `About ${hundreds(F.d11_commute_line_14R_n)} of District 11's ${hundreds(F.d11_n)} transit commuters ride the 14R`;
  // the Part 1 story now follows one tract on the 29 (Bryan's board text), so this holds when a 14R sentence comes back
  check(!s14 || (s14.includes(want) && !/two in three/i.test(s14)), `any 14R sentence on the page reads "${want}", on the 5,500 base`);
}
check(F.d11_commute_line_14R_n > 0, `District 11's routed riders ride the 14R, as step 3 says (${F.d11_commute_line_14R_n} of ${F.d11_commute_routed})`);
check(F.wait_top[0][0] === "Twin Peaks", `Twin Peaks waits longest (${F.wait_top.slice(0, 2).map((x) => x.join(" "))})`);
const low = F.wait_top.slice(-3).map((x) => x[0]).sort();
check(low.join() === ["Nob Hill", "Tenderloin", "Western Addition"].join() && F.wait_top.slice(-3).every((x) => x[1] < 13), `Nob Hill, the Tenderloin and the Western Addition wait least, each under 13 minutes (${F.wait_top.slice(-3).map((x) => x.join(" "))})`);
check(F.share_shown.includes("Financial District/South Beach") && F.share_shown.includes("Outer Richmond"), "the Outer Richmond and the Financial District are on the share map");
check(F.city_school_share_pc > F.city_commute_share_pc && F.city_school_crowd_min > F.city_commute_crowd_min, "high schoolers have it worse than commuters, on share and crowded minutes");
check(F.d1_school_crowd_min < F.city_school_crowd_min && F.d1_school_bell_pc < F.city_school_bell_pc, "District 1's high schoolers ride fewer standing-room buses than the city's, as step 9 says");
check(Number.isFinite(F.school_lincoln_high_n) && F.school_lincoln_high_n > 0, `Lincoln High has students riding Muni there (${F.school_lincoln_high_n})`);
// every number in the words is one this test checked
// names, not figures: the districts, the lines, and the 2021 newsletter's address (link targets are left out)
const NAMES = new Set(["11", "14", "38", "1", "28", "29", "48", "13"]);
const loose = steps.flatMap((s, i) => (s.md.replace(/\]\([^)]*\)/g, "]").match(/\d[\d,.]*\d|\d/g) || [])
  .filter((x) => !NAMES.has(x) && !words.some(([j, w]) => j === i && w.includes(x))).map((x) => `step ${i + 1}: ${x}`));
check(!loose.length, `no number in the words goes unchecked (${loose.join(", ")})`);

if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
