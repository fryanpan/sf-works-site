#!/usr/bin/env node
// The convenience map counts each trip by a smooth curve on its time ratio to driving, not a cutoff and not a fitted
// travel model. Bryan, 2026-12-13, answering "Convenience map: measure who has an option, or how people will travel?":
// "Smooth 1.5x curve"; by voice: "we want a model that responds to changes in the street. And not just builds in
// assumptions about what can't be changed." A trip's share of people free to not drive is 1 / (1 + (r / centre)^1.735),
// r = its quickest walk, bike or Muni time over the drive's (tools/travel/convenience-map.py p_noncar(); the page's
// C.pTrip()).
//
// Checks, through the map's own core over the build's data (site/data/convenience-map/data.json):
//   (a) block 0206011010's ride to Caltrain, 19.6 minutes against a 21.6-minute drive (0.91x), counts for most of the
//       people comfortable on it: comfort x the curve, not the 1% MTC's bike constant gave;
//   (b) the curve is 0.5 at each choice's centre (Typical 1.5, Easy Car Access 1.1, Expensive Paid Parking 2.4) and
//       has no jump: 1.49x and 1.51x the drive count within a point;
//   (c) Easy Car Access < Typical < Expensive Paid Parking on every block's every trip type but high school, and in
//       the page's curve at every ratio;
//   (d) high school is centred at 2x whichever choice is picked;
//   (e) a walk counts by its time alone, so a block's walk share is the curve with the walk alone on offer;
//   (f) the settings carry only the slope and the centres: no mode constant, parking cost or stay length.
//
//   node tests/convenience-curve-test.mjs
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
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const MC = D.params.mode_choice;
const curve = (r, c) => 1 / (1 + Math.pow(r / c, 1.735));   // scratch/runs/qa-curves/curve_3.py, not the page's code
check(D.params.p_competitive === "ratio_curve" && MC && MC.slope === 1.735, `the build counts by the ratio curve, slope 1.735 (${D.params.p_competitive})`);
C.setCar(null);

// (a) block 0206011010 to Caltrain by bike alone (D.tshare's mask 2 is the ride alone)
const bi = D.geoid.findIndex((g) => g.endsWith("0206011010")), ki = C.KINDS.indexOf("caltrain");
const cell = bi >= 0 ? D.rows[bi][ki] : null;
if (cell) {
  const r = cell[C.MI.bike_c] / cell[C.MI.car], ride = D.tshare["1.5"].caltrain[bi][1];
  check(r > 0.85 && r < 0.95, `(a) block 0206011010's comfortable ride to Caltrain is about 0.9x the drive (${r.toFixed(3)})`);
  check(ride >= 5 && ride <= 100 * curve(r, 1.5) + 1, `(a) that ride counts for ${ride}% of residents: its comfort share x the curve's ${(100 * curve(r, 1.5)).toFixed(0)}%, not about 1%`);
} else check(false, "(a) block 0206011010 is on the map with a Caltrain trip");

// (b) half at each centre, no jump
for (const [v, c, nm] of [[null, 1.5, "Typical"], ["1", 1.1, "Easy Car Access"], ["2.4", 2.4, "Expensive Paid Parking"]]) {
  C.setCar(v);
  let gap = 0, half = 0;
  for (const car of [6, 12, 25]) {
    half = Math.max(half, Math.abs(C.pTrip(0, "grocery", { transit: c * car }, car) - 0.5));
    gap = Math.max(gap, C.pTrip(0, "grocery", { transit: (c - 0.01) * car }, car) - C.pTrip(0, "grocery", { transit: (c + 0.01) * car }, car));
  }
  check(half < 1e-9, `(b) ${nm}: half of people count at ${c}x the drive`);
  check(gap > 0 && gap < 0.01, `(b) ${nm}: ${(c - 0.01).toFixed(2)}x and ${(c + 0.01).toFixed(2)}x count within a point (gap ${(100 * gap).toFixed(2)} points)`);
}
C.setCar(null);

// (c) the three choices on the build's own figures, block by block
const choices = C.carChoices().map((c) => c[0]);
check(choices.length === 3, `(c) the build has all three choices (${C.carChoices().map((c) => c[1]).join(", ")})`);
let pairs = 0, bad = [];
for (const k of C.KINDS.filter((k) => D.tshare["1.5"][k] && k !== "high")) {
  const e = D.tshare["1.1"] && D.tshare["1.1"][k], t = D.tshare["1.5"][k], p = D.tshare["2.4"] && D.tshare["2.4"][k];
  if (!e || !p) { bad.push(k + " missing"); continue; }
  for (let i = 0; i < t.length; i++) {
    if (!t[i]) continue;
    for (let m = 0; m < t[i].length; m++) { pairs++; if (e[i][m] > t[i][m] || t[i][m] > p[i][m]) bad.push(`${k} ${D.geoid[i]} mask ${m + 1}: ${e[i][m]} ${t[i][m]} ${p[i][m]}`); }
  }
}
check(pairs > 100000 && !bad.length, `(c) Easy Car Access <= Typical <= Expensive Paid Parking on ${pairs} block figures${bad.length ? "; off: " + bad.slice(0, 3).join(", ") : ""}`);
let order = true;
for (let r = 0.1; r < 6; r += 0.1) {
  const ps = ["1", null, "2.4"].map((v) => { C.setCar(v); return C.pTrip(0, "grocery", { bike: 10 * r }, 10); });
  if (!(ps[0] < ps[1] && ps[1] < ps[2])) order = false;
}
C.setCar(null);
check(order, "(c) the page's curve: Easy Car Access < Typical < Expensive Paid Parking at every ratio from 0.1x to 6x");

// (d) high school centred at 2x
let hs = true;
for (const v of [null, "1", "2.4"]) { C.setCar(v); if (Math.abs(C.pTrip(0, "high", { transit: 24 }, 12) - 0.5) > 1e-9 || Math.abs(C.pTrip(0, "high", { transit: 30 }, 12) - curve(2.5, 2)) > 1e-9) hs = false; }
C.setCar(null);
check(hs && MC.centres.high === 2, "(d) high school counts half of people at 2x the drive, whichever choice is picked");

// (e) a walk's share is the curve with the walk alone
const KINDS = ["grocery", "pharmacy", "restaurant", "coffee", "park", "library", "commercial", "laundry", "hardware"].filter((k) => C.KINDS.includes(k));
let checked = 0, off = 0;
for (const k of KINDS) {
  for (let i = 0; i < D.pop.length; i++) {
    // walks count by time, so every band suits everyone and the quickest is the walk on any street (the row's walk)
    const x = C.cell(i, k), s = C.tierShare(i, k, "walk_c");
    if (!x || s == null || x[C.MI.walk] == null || !x[C.MI.car]) continue;
    checked++;
    if (Math.abs(s - C.pTrip(i, k, { walk: x[C.MI.walk] }, x[C.MI.car])) > 0.011) off++;
  }
}
check(checked > 1000 && off <= 0.01 * checked, `(e) a walk's share is the curve with the walk alone (${off} of ${checked} blocks more than a point off)`);

// (f) nothing of MTC's fit in the settings
const SET = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/travel/convenience-mode-choice.json"), "utf8"));
// beside them only the About's notes: the fit's provenance, the ACS check and what a hard cutoff gives (pre-send review,
// 2026-12-13), none of which the curve reads, and no constant, cost or stay length among them
const NOTES = JSON.stringify({ fit: SET.fit, check: SET.check, cutoff_1_5: SET.cutoff_1_5, slope_rerun: SET.slope_rerun });
check(Object.keys(SET).sort().join() === "about,centres,check,cutoff_1_5,fit,slope,slope_rerun" && SET.slope === 1.735 && JSON.stringify(SET.centres) === JSON.stringify({ easy: 1.1, high: 2, paid: 2.4, typical: 1.5 })
  && !/asc|const|cost|stay|coef/i.test(NOTES),
  `(f) the curve's settings are its slope and four centres, with the About's notes only (${Object.keys(SET).join(", ")})`);
check(!("zc" in D), "(f) the build carries no zero-car share per block");

console.log(`convenience curve: ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
