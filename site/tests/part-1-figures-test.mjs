#!/usr/bin/env node
// Part 1's pages type most of their figures into the words, so this test reads each page and checks the figures that
// our scripts make against the scripts' saved output. docs/part-1.md lists the script behind each one, and the figures
// that no test covers.
//
// Two kinds of check:
//   - a figure whose data only moves when someone moves it (the transit story's own data copy, the programs table, the
//     driving curves) has to match as the page rounds it;
//   - a figure whose data the daily refresh moves has to be close. The page is a snapshot, so a few more corners or
//     injuries don't fail it, but a wrong or badly out-of-date figure does. CLOSE below says how close.
//
// tests/economic-costs-figures-test.mjs covers the costs pages, tests/survey-tree-test.mjs the survey tree, and
// tests/traffic-story-test.mjs the count of busy residential blocks.
//
//   node site/tests/part-1-figures-test.mjs [pages-dir]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";
import { crowdedCommutes } from "../src/muni-crowded-commutes.mjs";
import { figures } from "../src/muni-crowded-trips.mjs";
import { withStoryData } from "../src/muni-story-data.mjs";
import { figures as trafficFigures } from "../src/traffic-map/story.mjs";

const PAGES = path.resolve(process.argv[2] || path.join(ROOT, "site/content/transportation/safer-streets-whitepaper/part-1"));
const json = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
const page = (f) => fs.readFileSync(path.join(PAGES, f), "utf8").replace(/\s+/g, " ");

const CLOSE = {
  corners: 0.02,     // a grade's corners, as a share of every graded corner
  residents: 0.01,   // a place's residents, as a share of every resident
  speedKsi: 0.1,     // people killed or severely hurt by unsafe speed, a count that grows every month
  rates: 0.2,        // people hurt a day, a week or a month, which the page gives as "about"
};

const failures = [];
let n = 0;
const check = (ok, what) => { n++; if (!ok) failures.push(what); };
/** The numbers a page prints in the groups of `re`. The check fails when the sentence is gone, so it can't pass by reading nothing. */
function printed(text, re, what) {
  const m = re.exec(text);
  if (!m) { failures.push(`can't find ${what} (${re}). If the words changed, update this test`); return null; }
  return m.slice(1).map((x) => Number(x.replace(/,/g, "")));
}
const same = (what, got, want) => check(got === want, `${what}: the page prints ${got}, the data gives ${want}`);
const near = (what, got, want, slack) => check(Math.abs(got - want) <= slack, `${what}: the page prints ${got}, the data gives ${want}`);
/** A chart's [label, value] rows, from the page's own JSON. */
function chart(text, title) {
  const at = text.indexOf(`title="${title}`), m = at < 0 ? null : /data=\{(\{.*?\})\} marks=/.exec(text.slice(at));
  if (!m) { failures.push(`can't find the chart "${title}"`); return []; }
  return JSON.parse(m[1]).a;
}

// ---- 1.1 surveys.mdx: people hurt a day, a week and a month (street-safety-map.py) ----
const MAP = json("site/data/street-safety/map.json");
// Everyone in a police report since 2021, as the map counts them: the carded people, less the deaths that no police
// report gives (lg) and anyone after the newest report, and the rest in `light`.
const L = MAP.light;
const people = [
  ...MAP.people.filter((p) => !p.lg && p.d <= L.newest).map((p) => ({ cause: p.ck, sv: p.k ? 0 : 1, at: p.c && p.c.map((v) => v.toFixed(4)).join() })),
  ...L.sv.map((sv, i) => ({ cause: L.cks[L.ck[i]], sv, at: `${(L.x[i] / 1e5).toFixed(4)},${(L.y[i] / 1e5).toFixed(4)}` })),
];
const ksi = people.filter((p) => p.sv <= 1), killed = people.filter((p) => p.sv === 0);
{
  const t = page("surveys.mdx"), days = (Date.parse(L.newest) - Date.parse("2021-01-01")) / 864e5 + 1;
  const rates = [
    [/About (\d+) people a day"\}, \{"y": 4\.5/, "people injured a day", people.length / days],
    [/About (\d+) people a week"/, "people severely injured a week", (ksi.length - killed.length) / (days / 7)],
    [/About (\d+) people a month"/, "people killed a month", killed.length / (days / 30.44)],
  ];
  for (const [re, what, v] of rates) {
    const p = printed(t, re, what);
    if (p) near(`1.1 ${what}`, p[0], Number(v.toFixed(2)), CLOSE.rates * v);
  }
}

// ---- 1.4 comfort.mdx and comfort-score.mdx (comfort-map.py, residents-travel.py) ----
{
  const t = page("comfort-score.mdx"), meta = json("site/data/comfort-map/meta.json");
  const by = meta.counts.corners_walk_by_grade, all = Object.values(by).reduce((a, b) => a + b, 0);
  const p = printed(t, /title="([\d,]+) San Francisco Corners by Walking Grade/, "the count of graded corners");
  if (p) near("1.4 graded corners", p[0], all, CLOSE.corners * all);
  const corners = chart(t, "7,389 San Francisco Corners by Walking Grade".replace("7,389", p ? p[0].toLocaleString("en-US") : ""));
  assert.equal(corners.length, 6, "six walking grades");
  for (const r of corners) {
    near(`1.4 corners graded ${r.k}`, r.v, by[r.k], CLOSE.corners * all);
    same(`1.4 the label on corners graded ${r.k}`, Number(r.lab.replace(/,/g, "")), r.v);
  }

  // How Residents Travel isn't on the site, but this chart still comes from its data
  const R = json("site/data/residents-travel.json");
  const KIND = { "Commercial district": "commercial", Park: "park", "Grocery store": "grocery", "Elementary school": "elementary", "High school": "high", Library: "library" };
  const q = printed(t, /Comfortably Bike to Each Place in 15 Minutes, of All ([\d,]+)"/, "the residents the bike chart is out of");
  if (q) near("1.4 residents", q[0], R.residents, CLOSE.residents * R.residents);
  const bikes = chart(t, "SF Residents Who Could Comfortably Bike");
  assert.equal(bikes.length, 6, "six places to bike to");
  for (const r of bikes) {
    const v = R.comfort.bike[KIND[r.k]][1], m = /^([\d,]+) \((\d+)%\)$/.exec(r.lab);
    near(`1.4 residents who could bike to: ${r.k}`, r.v, v, CLOSE.residents * R.residents);
    same(`1.4 ${r.k}'s label`, Number(m[1].replace(/,/g, "")), r.v);
    near(`1.4 ${r.k}'s percent`, Number(m[2]), Math.round((100 * v) / R.residents), 1);
  }

  // the score's anchors: SFMTA's survey and UC Davis's quiet streets
  const EMC = { "Bike lane with a concrete or rigid barrier": "rigid", "Bike lane with flexible posts": "flex", "Slow Street": "slow", "Painted bike lane": "paint", "Painted bike lane on a busy street": "paint_busy", "Sharing the lane with cars": "shared" };
  const kinds = chart(t, "Share of San Franciscans Comfortable Biking on Each Kind of Street");
  assert.equal(kinds.length, 6, "six kinds of street");
  for (const r of kinds) same(`1.4 share comfortable: ${r.k}`, r.v, Math.round(100 * meta.emc_share[EMC[r.k]]));
  const quiet = Math.round(100 * Number(/^QUIET_ANCHOR = ([\d.]+)/m.exec(fs.readFileSync(path.join(ROOT, "lib/comfort.py"), "utf8"))[1]));
  const c = page("comfort.mdx");
  for (const [f, text, re] of [["comfort.mdx", c, /falls from the (\d+)% people give a quiet street toward the (\d+)%/], ["comfort-score.mdx", t, /quiet two-lane, 25 mph streets average (\d+)%.*?the survey's (\d+)% for sharing the lane/]]) {
    const s = printed(text, re, `${f}'s quiet and shared shares`);
    if (s) { same(`1.4 ${f} quiet street`, s[0], quiet); same(`1.4 ${f} sharing the lane`, s[1], Math.round(100 * meta.emc_share.shared)); }
  }

  // each crossing in the map's tiles: whether the city records its marking, and what its grade comes from
  const Y = meta.walk_grades.yield;
  const y = printed(c, /I picked (\d+)% from that range, and (\d+)% for high-visibility crosswalks/, "the share of drivers who yield");
  if (y) { same("1.4 drivers yielding, marked", y[0], 100 * Y.marked); same("1.4 drivers yielding, high visibility", y[1], Math.round(100 * Y.continental)); }
  const w = printed(t, /(\d+)% at an unmarked one, (\d+)% where city data doesn't say which, and (\d+)% at flashing/, "the yield rates in the waits table");
  if (w) { same("1.4 unmarked", w[0], 100 * Y.unmarked); same("1.4 no record", w[1], 100 * Y.no_record); same("1.4 flashing lights", w[2], 100 * Y.rrfb); }
  let open = 0, noRecord = 0, bad = 0, badFromGap = 0;
  const dir = path.join(ROOT, "site/data/comfort-map/tiles");
  for (const f of fs.readdirSync(dir)) {
    for (const cd of Object.values(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).c || {})) {
      for (const r of cd.r) {
        if (!r[5]) continue;
        const [, g, , why] = r[5], mark = why && why.yield_mark;
        if (mark) { open++; if (mark === "unknown") noRecord++; }
        if (g >= 3) { bad++; if (mark && why.terms.wait_grade === g) badFromGap++; }
      }
    }
  }
  const z = printed(t, /about (\d) in (\d) crossings with no signal or stop sign/, "the crossings with no marking record");
  if (z) near("1.4 crossings with no marking record", z[0] / z[1], Number((noRecord / open).toFixed(2)), 0.05);
  check(/Almost every D, E or F comes from that wait/.test(c), "comfort.mdx no longer says where a D, E or F comes from. Update this test");
  check(badFromGap / bad > 0.9, `1.4 "Almost every D, E or F comes from that wait": ${badFromGap} of ${bad} crossings do`);
}

// ---- 1.5 transit.mdx (crowded-commutes.py), on the copy of the data the story draws ----
{
  const t = page("transit.mdx"), D = withStoryData(() => crowdedCommutes()), F = withStoryData(() => figures(crowdedCommutes()));
  const tract = new Map(D.tracts.map((x) => [x.id, x])), b = tract.get("06075023400");
  const crowd = (x) => (x.min ? x.min[0] : null), wait = (x) => (x.min ? x.min[5] : null), r1 = (v) => Number(v.toFixed(1));
  const one = (re, what, want) => { const p = printed(t, re, what); if (p) p.forEach((v, i) => same(`1.5 ${what}`, v, [want].flat()[i])); };
  one(/About (\d+) residents take transit to work/, "the Bayview tract's transit commuters", Math.round(b.riders / 10) * 10);
  const downtown = b.dest.filter(([h]) => ["Financial District/South Beach", "Tenderloin", "South of Market"].includes(h)).reduce((a, [, v]) => a + v, 0) / b.riders;
  check(/About a third go to the downtown area/.test(t) && Math.abs(downtown - 1 / 3) < 0.04, `1.5 "About a third go to the downtown area": ${downtown.toFixed(2)}`);
  one(/spends about ([\d.]+) minutes on a standing-room-only bus, against ([\d.]+) citywide/, "standing-room minutes", [r1(crowd(b)), r1(F.city_commute_crowd_min)]);
  one(/citywide average of (\d+) minutes/, "the citywide standing-room average", Math.round(F.city_commute_crowd_min));
  const hood = (h) => D.tracts.filter((x) => x.hood === h && crowd(x) != null);
  one(/average rider experiences just (\d+) minutes/, "the Mission's least crowded tract", Math.round(Math.min(...hood("Mission").map(crowd))));
  const epc = json("site/data/muni-equity-areas.json").mtc_epc.tracts;
  const min12 = printed(t, /several equity-priority census tracts spend (\d+)\+ minutes/, "the equity tracts' minutes");
  if (min12) { const k = D.tracts.filter((x) => epc[x.id] && crowd(x) >= min12[0]).length; check(k >= 3, `1.5 "several equity-priority census tracts spend ${min12[0]}+ minutes": ${k} do`); }
  const min20 = printed(t, /most crowded Outer Richmond tracts.*?spend over (\d+) minutes/, "the Outer Richmond's minutes");
  if (min20) { const k = hood("Outer Richmond").filter((x) => crowd(x) > min20[0]).length; check(k >= 3, `1.5 the Outer Richmond tracts over ${min20[0]} minutes: ${k}`); }

  // waits: each callout on the map names a tract and its minutes
  const calls = [...t.matchAll(/\{"tract": "(\d+)", "text": "[^"]*?: ([\d.]+) min a day"\}/g)];
  check(calls.length === 3, `1.5 the wait map has ${calls.length} tract callouts, not 3`);
  for (const [, id, v] of calls) same(`1.5 average wait in tract ${id}`, Number(v), r1(wait(tract.get(id))));
  const w = printed(t, /Bayview tracts spend (\d+) minutes a day waiting for buses, compared with ([\d.]+) minutes citywide\. That’s an extra (\d+) hours/, "the Bayview waits");
  if (w) {
    same("1.5 the citywide average wait", w[1], r1(F.city_commute_wait_min));
    const k = hood("Bayview Hunters Point").filter((x) => Math.abs(wait(x) - w[0]) < 1).length;
    check(k >= 2, `1.5 Bayview tracts waiting about ${w[0]} minutes a day: ${k}`);
    near("1.5 extra hours of waiting a year, over 250 workdays", w[2], Number((((w[0] - F.city_commute_wait_min) * 250) / 60).toFixed(1)), 1);
  }

  // school trips
  one(/Average of (\d+) minutes per student daily/, "Lincoln High's standing-room minutes", Math.round(F.school_lincoln_high_crowd_min));
  const schools = Object.keys(F).filter((k) => /^school_.*_crowd_min$/.test(k) && F[k] != null && F[k.replace("_crowd_min", "_n")] >= 100).map((k) => F[k]);
  const s = printed(t, /students at some high schools spend (\d+) minutes standing on a bus each day vs\. under (\d+) minutes/, "the high schools' range");
  if (s) { same("1.5 the most crowded high school", s[0], Math.round(Math.max(...schools))); check(schools.filter((v) => v < s[1]).length >= 2, `1.5 no two schools are under ${s[1]} minutes`); }
  const d = D.districts.map((x) => [x.smin[0], String(x.id)]).sort((x, y) => y[0] - x[0]);
  check(/high schoolers in District 9 spend more time on crowded buses than students in other districts/.test(t) && d[0][1] === "9", `1.5 high schoolers in District ${d[0][1]} spend the most time on crowded buses`);
}

// ---- 1.6 convenience.mdx (convenience-map.py, through the map's own core) ----
{
  const t = page("convenience.mdx"), D = json("site/data/convenience-map/data.json");
  const STEP = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(path.join(ROOT, "site/src/maplibre.mjs"), "utf8"))[1];
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "tools/travel/convenience-map-core.js"), "utf8").replace("__STEP__", STEP), ctx);
  const C = ctx.window.CMCore(D);
  const pct = (k, dist = 0) => { C.setDistrict(dist); const v = C.pct(k); C.setDistrict(0); return v; };

  const { centres, slope } = D.params.mode_choice, CENTRE = { "Easy Car Access": centres.easy, "Typical Scenario": centres.typical, "Expensive Paid Parking": centres.paid };
  const curve = chart(t, "Share for whom a trip is competitive, by scenario");
  assert.equal(curve.length, 60, "three curves of 20 points");
  for (const r of curve) near(`1.6 ${r.k} at ${r.r}x`, r.p, Number((100 / (1 + (r.r / CENTRE[r.k]) ** slope)).toFixed(2)), 0.1);
  const p = printed(t, /takes ([\d.]+)x as long as driving, (\d+)% of people consider it competitive/, "the Typical Scenario's half point");
  if (p) { same("1.6 the ratio where half find it competitive", p[0], centres.typical); same("1.6 the share there", p[1], 50); }
  const h = printed(t, /using a (\d)x threshold better matches actual mode share for high school/, "the high school threshold");
  if (h) same("1.6 the high school threshold", h[0], centres.high);

  // the words: each within about 5 points of what it says
  const says = (re, what, rows, lo, hi) => {
    check(re.test(t), `1.6 the page no longer says ${what}. Update this test`);
    for (const [k, dist] of rows) { const v = pct(k, dist); check(v >= lo && v <= hi, `1.6 "${what}": ${k}${dist ? ` in District ${dist}` : ""} is ${v}%`); }
  };
  says(/In District 3, most residents have a competitive option for groceries/, "most residents of District 3 for groceries", [["grocery", 3]], 75, 100);
  says(/only about six in ten have one for work, school, Caltrain, or Golden Gate Park/, "about six in ten", ["work", "middle", "high", "caltrain", "ggp"].map((k) => [k, 3]), 54, 66);
  says(/Only about half of residents have a competitive option to work/, "about half", [["work", 10]], 44, 56);
  says(/and four in ten to high school/, "four in ten", [["high", 10]], 34, 46);
  says(/only half of commuters have a good alternative option/, "half of commuters", [["work"]], 44, 56);
  check(/District 10 is the least connected district\. It ranks last for work, high school, Golden Gate Park and everyday errands like pharmacies and laundromats/.test(t), "1.6 the page no longer says where District 10 ranks last. Update this test");
  for (const k of ["work", "high", "ggp", "pharmacy", "laundry"]) {
    const rank = Array.from({ length: 11 }, (_, i) => [pct(k, i + 1), i + 1]).sort((a, b) => a[0] - b[0]);
    check(rank[0][1] === 10, `1.6 District ${rank[0][1]}, not 10, ranks last for ${k}`);
  }
}

// ---- 1.7 through-traffic.mdx: the speed hump requests (side-street-traffic.py) ----
{
  const t = page("through-traffic.mdx"), f = trafficFigures();
  const all = printed(t, /speed humps on almost (\d+) blocks/, "the blocks with a speed hump request"), left = printed(t, /more than (\d+) of those requests are still unbuilt/, "the requests not built");
  if (all) check(f.requests_total <= all[0] && f.requests_total > all[0] - 50, `1.7 "almost ${all[0]} blocks": the map has ${f.requests_total}`);
  if (left) check(f.requests_not_built > left[0] && f.requests_not_built < left[0] + 100, `1.7 "more than ${left[0]}" not built: the map has ${f.requests_not_built}`);
}

// ---- 1.8 injuries.mdx (street-safety-map.py, program-coverage.py) ----
{
  const t = page("injuries.mdx"), speed = ksi.filter((p) => p.cause === "unsafe-speed");
  const a = printed(t, /(\d+) people were killed or severely injured by unsafe speed/, "the people hurt by unsafe speed");
  if (a) near("1.8 killed or severely hurt by unsafe speed", a[0], speed.length, CLOSE.speedKsi * speed.length);
  const b = printed(t, /seriously hurt people at more than (\d+) places/, "the places"), places = new Set(speed.map((p) => p.at)).size;
  if (b) check(places > b[0], `1.8 "more than ${b[0]} places": the map has ${places}`);
  const c = printed(t, /speed cameras at (\d+) locations, shown here/, "the speed cameras");
  if (c) same("1.8 speed cameras", c[0], json("site/data/street-safety/speed-cameras.json").cameras.length);
  const d = printed(t, /only \[(\d+) red light camera locations\]/, "the red light cameras");
  if (d) same("1.8 red light cameras", d[0], json("site/data/street-safety/red-light-cameras.json").cameras.length);
  const e = printed(t, /\((\d+)% of people killed or severely injured since 2021\)/, "the red light share");
  if (e) near("1.8 red light running's share", e[0], Math.round((100 * ksi.filter((p) => p.cause === "red-light").length) / ksi.length), 1);
  const top = Object.entries(killed.reduce((o, p) => ({ ...o, [p.cause]: (o[p.cause] || 0) + 1 }), {})).filter(([k]) => !/^(other|unknown)/.test(k)).sort((x, y) => y[1] - x[1]);
  check(/The top cause for people killed is pedestrian violations/.test(t), "1.8 the page no longer names the top cause for people killed. Update this test");
  // the next cause is only a couple of deaths behind, so a near tie doesn't fail it
  const ped = (top.find(([k]) => k === "pedestrian-violation") || [0, 0])[1];
  check(ped >= 0.9 * top[0][1], `1.8 the top cause for people killed is ${top[0]}, and pedestrian violations are ${ped}`);

  const P = json("out/program-coverage/program-coverage.json").table, cell = (name, note) => new RegExp(`\\| ${name}.*?\\| ([\\d.]+)%${note || ""}`);
  const rows = [
    ["Fixed speed cameras at our 33 current sites", P.speedCameras.block.speedRelated.ksiPct, /All KSI within those blocks is ([\d.]+)%/, P.speedCameras.block.allCauses.ksiPct],
    ["Red light cameras at our 18 current sites", P.redLightCameras.codedCause.ksiPct, /All KSI at them is ([\d.]+)%/, P.redLightCameras.allCauses.ksiPct],
    ["No right turn on red at all signals", P.noRightTurnOnRed.ksiPct],
    ["Daylighting", P.daylighting.ksiPct],
  ];
  for (const [name, want, re2, want2] of rows) {
    const x = printed(t, cell(name), `the "${name}" row`);
    if (x) same(`1.8 ${name}`, x[0], want);
    const y = re2 && printed(t, re2, `the "${name}" note`);
    if (y) same(`1.8 ${name}, every cause`, y[0], want2);
  }
}

if (failures.length) { console.error(`part-1-figures-test: ${failures.length} of ${n} checks failed\n  ${failures.join("\n  ")}`); process.exit(1); }
console.log(`part-1-figures-test: ok, ${n} checks of the figures on Part 1's pages`);
