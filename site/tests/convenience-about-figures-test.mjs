#!/usr/bin/env node
// The convenience map's summary and About text say what this build says (pre-send review of the smooth curve,
// 2026-12-13). Through the map's own core over the build's data (site/data/convenience-map/data.json):
//   (1) the summary (D.lede, written by convenience-map.py lede()) names each figure the core gives for that trip type,
//       and the trip types it calls furthest behind are the core's four lowest;
//   (2) Competitive gives the parking minutes' weight: grocery and work with both ends, the home end only and none, as
//       data.json's sensitivity key holds them;
//   (3) the slope (1.735) is printed, said to come from min(walk, transit) over car with bike left out, and applied to
//       a ratio that includes the bike; the settings' provenance says the same;
//   (4) Competitive gives the built map's ACS check (15.0 points, against 18.1 for the citywide average) with ACS
//       B08301 linked, each centre's source, who Typical stands for, why high school stays at 2x, the curve at 0.5x to
//       3x, a hard cutoff's grocery and work, and why the map can read below today's car-free share;
//   (5) LODES's 401,338 is named as the commuters the map covers;
//   (6) the SFUSD dashboard link is the live one, and the 2025-26 version is named;
//   (7) the MTC Equity Priority Communities region is MTC's consolidated Plan Bay Area 2050+ set: 78 tracts, both
//       vintages, and the About page says 78.
//
//   node tests/convenience-about-figures-test.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const STEP = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(path.join(ROOT, "site/src/maplibre.mjs"), "utf8"))[1];
const D = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/convenience-map/data.json"), "utf8"));
const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "tools/travel/convenience-map-core.js"), "utf8").replace("__STEP__", STEP), ctx);
const C = ctx.window.CMCore(D);

let passes = 0, failures = 0;
const check = (ok, what) => { if (ok) passes++; else failures++; console.log((ok ? "  ok   " : "  FAIL ") + what); };
const text = (h) => String(h || "").replace(/<\/t[dh]>/g, " ").replace(/<[^>]+>/g, "").replace(/&times;/g, "x").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ");
const about = D.about || "", aboutT = text(about);

// (1) the summary
const lede = D.lede || "", figs = D.lede_figures || {};
const NAME = { grocery: /grocery/, park: /a park/, commercial: /shops/, library: /library/, work: /work/, high: /high school/,
  middle: /middle school/, elementary: /elementary school/, caltrain: /Caltrain/, bart: /BART/, ggp: /Golden Gate Park/ };
check(lede.length > 0 && Object.keys(figs).length === 8, `(1) the build writes a summary and its eight figures (${Object.keys(figs).length})`);
for (const [k, v] of Object.entries(figs)) {
  check(C.pct(k) === v, `(1) ${k}: the summary's ${v}% is the core's ${C.pct(k)}%`);
  const at = lede.indexOf(v + "%"), name = NAME[k] && NAME[k].exec(lede);
  check(at >= 0 && !!name, `(1) ${k}: the summary names it with ${v}%`);
}
const S0 = D.sensitivity, SD = S0.dest || {}, z0 = Object.values(S0["0.0"]);
const range = [S0.home.grocery, S0.home.work, SD.grocery, SD.work, S0["0.0"].grocery, S0["0.0"].work, Math.min(...z0), Math.max(...z0)];
check(JSON.stringify((lede.match(/\d+(?=%)/g) || []).map(Number).sort()) === JSON.stringify([...Object.values(figs), ...range].sort()),
  "(1) the summary gives no figure the build didn't");
const low = C.KINDS.slice().sort((a, b) => C.pct(a) - C.pct(b) || (a < b ? -1 : 1)).slice(0, 4);
check(low.every((k) => k in figs) && /furthest behind/.test(lede), `(1) the trips furthest behind are the core's four lowest (${low.join(", ")})`);
check(!/a little over half|Work, BART and Caltrain/.test(lede + about), "(1) the old hand-written summary is gone");
// how a resident counts, once in each place a reader meets the figure (second pre-send review, 2026-12-13)
check(lede.startsWith("Counting each resident by how competitive their trip is,") && lede.includes(`at ${D.params.mode_choice.centres.typical}× the drive's time counts half`),
  "(1) the summary says how a resident counts: by how competitive their trip is, half at the centre");
check(/counts half/.test(C.shareNote()) && /how competitive their best trip is/.test(C.shareNote()), `(1) the legend's note says the same (${C.shareNote()})`);
check(/So each resident counts by how competitive their best trip is/.test(aboutT) && /average (\d+)% competitive, not that \1% of residents have one/.test(aboutT),
  "(1) About says plainly that the figure is an average, not a head count");
// the parking minutes' range in the summary's own paragraph
check(lede.includes(`counting the home end only, grocery is ${S0.home.grocery}% and work ${S0.home.work}%; the far end only, ${SD.grocery}% and ${SD.work}%; neither end, ${S0["0.0"].grocery}% and ${S0["0.0"].work}%, with every trip type between ${Math.min(...z0)}% and ${Math.max(...z0)}%`),
  `(2) the summary gives the parking minutes' range: home end only, far end only, neither end, and every trip type's span with none (${Math.min(...z0)} to ${Math.max(...z0)})`);
// the parking rows are on each headline's own basis: a school trip parks only at home, so its home-end row is its
// headline and its far-end row is its no-parking row; the build writes every trip type in each row (third pre-send review)
check(["0.0", "home", "dest"].every((a) => S0[a] && C.KINDS.every((k) => typeof S0[a][k] === "number")), "(2) the parking rows cover every trip type, far end only included");
check(["elementary", "middle", "high"].every((k) => S0.home[k] === C.pct(k) && SD[k] === S0["0.0"][k]),
  `(2) school trips: home end only is the headline, far end only is no parking (high ${S0.home.high} vs ${C.pct("high")}, ${SD.high} vs ${S0["0.0"].high})`);

// (2) the parking minutes
const S = D.sensitivity, pw = Math.round(100 * D.work_commuter_share);
const park = new RegExp(`with both ends, ${C.pct("grocery")}% of residents count for the nearest grocery and ${pw}% of commuters for work; ` +
  `with the home end only, ${S.home.grocery}% and ${S.home.work}%; with the far end only, ${SD.grocery}% and ${SD.work}%; ` +
  `with none, as Access Across America counts, ${S["0.0"].grocery}% and ${S["0.0"].work}%, and every trip type falls between ${Math.min(...z0)}% and ${Math.max(...z0)}%`);
const comp = aboutT.slice(aboutT.indexOf("Competitive: each trip"), aboutT.indexOf("Car: the quickest drive"));
check(park.test(comp), `(2) Competitive gives grocery and work with both ends, the home end only and none (${S.home.grocery}/${S["0.0"].grocery})`);

// (3) the slope's provenance
const MC = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/travel/convenience-mode-choice.json"), "utf8"));
const car = aboutT.slice(aboutT.indexOf("Car: the quickest drive"), aboutT.indexOf("Muni: "));
check(/isn't a measured time/.test(car) && /buildTazdata\.py/.test(about) && /sfpark_pilot_project_evaluation\.pdf/.test(about),
  "(2) Car says TERMINAL is MTC's formula, not a measured time, and links SFpark's evaluation");
// SFpark like for like (third pre-send review): what drivers said, what SFMTA timed, 11.6 as the pre-SFpark figure,
// against the map's priced zones, and no claim that SF's figures run at or above the map's
check(/Drivers asked there said they looked for 11\.6 minutes in the pilot areas in spring 2011, before SFpark, and 5\.6 to 6\.6 after it/.test(car)
  && /timed search runs found a space within 9\.2 minutes 98% of the time before and 6\.6 after/.test(car)
  && /average search was 4 minutes in 2012 and 1\.6 in 2013/.test(car),
  "(2) SFpark: reported search 11.6 (spring 2011, before) and 5.6 to 6.6 after; timed 98th percentile 9.2 to 6.6; Sundays 4 and 1.6");
check(/the 59 zones with priced parking add a median of 4\.59 minutes \(3\.31 to 5\.90\) to park and walk at the destination/.test(car)
  && /Nothing measured in SF covers the home end/.test(car) && !/at or above/.test(car) && !/against a median of/.test(car),
  "(2) SFpark is set against the 59 priced zones' median 4.59 (3.31 to 5.90), the home end has no SF measurement, no 'at or above'");
check(!/no stated reason/.test(about) && /density term is large there/.test(car), "(2) zone 115's 25.5 minutes is put down to the formula's density term");
check(/1\.735/.test(comp) && /quicker of walking and transit/.test(comp) && /Bike wasn't in that ratio/.test(comp) && /includes the bike/.test(comp),
  "(3) About prints the slope 1.735, fitted on walking and transit, applied to a ratio with the bike");
check(/min\(walk, transit\)/.test(MC.about) && !/best non-car time/.test(MC.about) && MC.fit.tours === 998106 && MC.fit.run === "output-8",
  "(3) the settings' provenance: min(walk, transit) over car, all 998,106 tours, output-8");
check(/min\(walk, transit\)/.test(D.params.mode_choice_source) && !/14\.3/.test(D.params.mode_choice_source), "(3) the build's mode_choice_source says the same");
const py = fs.readFileSync(path.join(ROOT, "tools/travel/convenience-map.py"), "utf8");
check(!/against\n# the best non-car time over car time/.test(py) && /min\(walk, transit\) minutes over car minutes, bike not in the ratio/.test(py),
  "(3) the build's comment says min(walk, transit), bike not in the ratio");

// (4) the Competitive section
check(/misses by 15\.0 points/.test(comp) && /reads about 6 points above/.test(comp) && /citywide average misses by 18\.1/.test(comp),
  "(4) the ACS check is the built map's: 15.0 points, about 6 high, against 18.1 for the citywide average");
check(/ACSDT5Y2024\.B08301/.test(about), "(4) ACS 2020-24 B08301 is linked");
check(/Gartsman et al\.\s+2020/.test(comp) && /van Exel and Rietveld 2010/.test(comp) && /2\.44x/.test(comp), "(4) each centre's source: Gartsman, van Exel and Rietveld, the model's 2.44x");
check(/Typical stands for SF residents as a whole/.test(comp), "(4) says who Typical stands for");
check(/High school stays centred at 2x whichever is picked: a drop-off doesn't park at the school/.test(comp), "(4) gives the reason high school stays at 2x");
const centre = D.params.mode_choice.centres.typical, curve = (r) => Math.round(100 / (1 + Math.pow(r / centre, D.params.mode_choice.slope)));
const want = [0.5, 1, 1.5, 2, 3].map((r) => `${r}x ${curve(r)}%`);
check(want.every((w) => comp.includes(w)) && want.join(",") === "0.5x 87%,1x 67%,1.5x 50%,2x 38%,3x 23%",
  `(4) the table of the curve: ${want.join(", ")}`);
check(new RegExp(`hard 1\\.5x cutoff.*gives ${MC.cutoff_1_5.grocery}% for the nearest grocery and ${MC.cutoff_1_5.work}% for work`).test(comp) && MC.cutoff_1_5.grocery === 92 && MC.cutoff_1_5.work === 63,
  "(4) a hard 1.5x cutoff: grocery 92%, work 63%");
check(/the map can read below that share/.test(comp), "(4) says why the map can read below today's car-free share in dense tracts");

// (5) LODES
check(new RegExp(`of the ${D.commuters.toLocaleString("en-US")} commuters the map covers work outside SF`).test(aboutT) && D.commuters === 401338,
  "(5) 401,338 is the commuters the map covers");

check(/the 149,678 SF residents the map routes to jobs in the other eight Bay Area counties, of LEHD LODES 2023's 150,061, count too/.test(aboutT),
  "(5) the 149,678 outside SF is the map's routed share of LODES's 150,061");
check(new RegExp(`covers ${D.commuters_sf.toLocaleString("en-US")} of LODES's ${D.sf_to_sf_jobs.toLocaleString("en-US")} SF-to-SF commuters: .*nor the 71 in block groups with no street`).test(aboutT),
  "(5) the SF-to-SF gap names both causes: same block group and the 71 with no street");
// (TCQSM) the manual's own words, on in-vehicle times
check(/Tolerable for choice riders/.test(comp) && /Tedious for all riders/.test(comp) && /Exhibit 5-24/.test(comp)
  && /It compares riding times, leaving out the walk and first wait for transit and parking for the car; ours counts all of them, door to door/.test(comp),
  "(4) TCQSM's own bands, on riding times both sides, against our door-to-door times");
// which drive the slope's model run timed (third pre-send review): with parking at both ends, as the map's is
check(new RegExp(`Our model run below times the drive the same way, with MTC's parking minutes at both ends \\(the home end only for school\\), and its curve crosses half at ${MC.fit.half_at}x`).test(comp),
  "(4) says the model run's drive includes the parking minutes at both ends, as the map's does");
// links: TRB's site has been down since mid-November 2026, and the TCQSM link opened the HCM's page; DOIs instead
check(/<a href='https:\/\/doi\.org\/10\.17226\/24766'>Transit\s+Capacity and Quality of Service Manual/.test(about)
  && /<a href='https:\/\/doi\.org\/10\.17226\/24798'>Highway Capacity Manual/.test(about) && !/trb\.org/.test(about),
  "(links) TCQSM is doi 10.17226/24766, the HCM doi 10.17226/24798, and nothing links trb.org");
// the bike start constant
check(/fitted to Google's bike times under an earlier corner-wait rule; a refit under the current one gives 0\.46/.test(aboutT), "the bike start constant says it predates the current corner rule");
// the slope reruns: exact figures, no broad claims
const RR = MC.slope_rerun, moves = Object.entries(RR.shares).map(([k, v]) => [k, Math.max(...v) - Math.min(...v)]).sort((a, b) => b[1] - a[1]);
check(!/under 3 points|ranking does not change/.test(about) && comp.includes(`Rerun at slopes from ${Math.min(...RR.slopes)} to ${Math.max(...RR.slopes)}, the range the same run gives for households with no car, grade school and errand and leisure tours, the figures move by up to ${moves[0][1].toFixed(1)} points`)
  && moves.every(([, m]) => comp.includes(m.toFixed(1))) && /high school falls just below Caltrain/.test(comp),
  `(slope) About gives the reruns' exact moves (${moves.map(([k, m]) => k + " " + m.toFixed(1)).join(", ")}) and the one swap`);

// (6) SFUSD
check(!/SFUSDPublicDataDashboard\/Story1/.test(about) && /SFUSDPublicDataDashboard\/SFUSDPublicDataDashboard/.test(about), "(6) the SFUSD dashboard link is the live one");
check(/the 2025-26 version, read 2026-10-08/.test(aboutT) && /2025-26 dashboard counted 15,125 students/.test(aboutT) && /its schools' totals add to 14,883/.test(aboutT) && !/14,658/.test(aboutT),
  "(6) 15,125 (2025-26) against 14,883 (2026-27), both as the schools' totals; not the district figure 14,658");

// (7) MTC Equity Priority Communities
const epc = C.REGIONS.find((r) => r.id === "epc"), tracts = epc.t.split(" ");
const MORE = "012001 012405 015801 015900 017803 020101 022902 025702 026001 026201 026202 026404 031202 031301 031401 031402 042700 980600".split(" ");
const pop = D.geoid.reduce((s, g, i) => s + (tracts.includes(g.slice(5, 11)) ? D.pop[i] : 0), 0);
check(tracts.length === 78 && MORE.every((t) => tracts.includes(t)), `(7) the region is MTC's consolidated set: 78 tracts, the 2014-2018 vintage's 18 included (${tracts.length})`);
check(pop === 259880, `(7) its residents: 259,880, the 60 tracts' 195,246 and the 18's 64,634 (${pop.toLocaleString("en-US")})`);
const ab = fs.readFileSync(path.join(ROOT, "site/src/pages/transportation-convenience-map-about.mjs"), "utf8");
check(ab.includes(`are the ${tracts.length} San Francisco census tracts`), "(7) the About page names the same count");

console.log(`convenience about figures: ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
