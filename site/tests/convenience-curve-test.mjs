#!/usr/bin/env node
// The convenience map counts each trip by a travel model, not a cutoff. Bryan, 2026-12-13, on the map: "I feel like
// the map is both too optimistic and too pessimistic and so is unrealistic. Like for Muni, one block over it goes from
// 0% to 100%. ... we can have Typical be one curve, Paid parking be a different one and car owner be a third curve."
// A trip's chance of going without the car is MTC Travel Model One's mode choice as fitted to SF, mixed by the block's
// zero-car households (tools/travel/convenience-map.py p_noncar(); the page's C.pTrip()).
//
// Checks, through the map's own core over the build's data (site/data/convenience-map/data.json):
//   (a) Typical is the model as fitted: the page's function gives the fitting harness's own predictions
//       (scratch/runs/qa-curves score_curve.py, spec tm1-v2), and the build says it counts by that model;
//   (b) a Muni trip at 1.49x and at 1.51x the drive count within a point of each other (the step counted 100% and 0%);
//   (c) each driving choice is its own curve: Easy Car Access below Typical below Expensive Paid Parking on every
//       block's errands, and high school keeps its 2x cutoff whichever is picked (the model's school constants were
//       fitted to kindergartners; Fable review, 2026-12-12);
//   (d) a walk counts by its time alone, so a block's walk share is the model with the walk alone on offer;
//   (e) Expensive Paid Parking prices a one-hour stay at MTC's downtown rate, not the whole tour (Bryan, 2026-12-13,
//       choosing "Plain + 1-hr parking"): each trip type's parking term is coef_ivt x 0.6 x one hour's cost / its
//       value of time (tools/travel/convenience-mode-choice.json "parking").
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

// (a) the harness's predictions (walk minutes at the map's 230 ft a minute), on block 0 with its zero-car share set
check(D.params.p_competitive === "mtc_logit" && D.params.mode_choice && Array.isArray(D.zc) && D.zc.length === D.pop.length,
  `(a) the build counts by the travel model, with a zero-car share per block (${D.params.p_competitive})`);
C.setCar(null);
const zc0 = D.zc[0];
for (const [k, t, car, zc, want] of [["grocery", { walk: 12, transit: 15 }, 10, 0.3, 0.527464771], ["work", { bike: 20, transit: 30 }, 25, 0.5, 0.6472638649],
  ["middle", { walk: 25, bike: 15, transit: 35 }, 12, 0.2, 0.237652106], ["library", { walk: 40, bike: 18 }, 9, 0, 0.0450106498]]) {
  D.zc[0] = zc;
  const got = C.pTrip(0, k, t, car);
  check(near(got, want, 1e-5), `(a) ${k}: the page gives the fitted model's ${want.toFixed(4)} (${got.toFixed(6)})`);
}
D.zc[0] = zc0;

// (b) a hair either side of 1.5x
let gap = 0;
for (let i = 0; i < D.pop.length; i += 7) for (const car of [6, 12, 25]) gap = Math.max(gap, C.pTrip(i, "grocery", { transit: 1.49 * car }, car) - C.pTrip(i, "grocery", { transit: 1.51 * car }, car));
check(gap > 0 && gap < 0.01, `(b) Muni at 1.49x and 1.51x the drive count within a point (widest gap ${(100 * gap).toFixed(2)} points)`);

// (c) the three choices on the build's own figures
const KINDS = ["grocery", "pharmacy", "restaurant", "coffee", "park", "library", "commercial", "laundry", "hardware"].filter((k) => C.KINDS.includes(k));
const byChoice = {};
for (const [v, label] of C.carChoices()) {
  C.setCar(v);
  let y = 0, n = 0;
  for (const k of KINDS) for (let i = 0; i < D.pop.length; i++) { const s = C.tierShare(i, k, "best"); if (s != null) { y += D.pop[i] * s; n += D.pop[i]; } }
  byChoice[v] = { share: y / n, high: C.cutFor("high"), label };
}
C.setCar(null);
check(C.carChoices().length === 3, `(c) the build has all three choices (${C.carChoices().map((c) => c[1]).join(", ")})`);
const [easy, typ, paid] = ["1", "", "2.4"].map((v) => byChoice[v]);
check(easy.share < typ.share && typ.share < paid.share, `(c) errands: Easy Car Access ${(100 * easy.share).toFixed(1)}% < Typical ${(100 * typ.share).toFixed(1)}% < Expensive Paid Parking ${(100 * paid.share).toFixed(1)}%`);
check([easy, typ, paid].every((c) => c.high === 2), "(c) high school stays on its 2x cutoff whichever choice is picked");
check(C.pTrip(0, "high", { transit: 24 }, 12) === 1 && C.pTrip(0, "high", { transit: 24.2, walk: 40 }, 12) === 0,
  "(c) high school counts a trip within 2x the drive, and none beyond it");

// (d) a walk's share is the model with the walk alone, at the block's zero-car share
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
check(checked > 1000 && off <= 0.01 * checked, `(d) a walk's share is the model with the walk alone (${off} of ${checked} blocks more than a point off)`);

// (e) one hour of parking
const PK = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/travel/convenience-mode-choice.json"), "utf8")).parking;
check(PK.stay_hours === 1, `(e) the mode-choice settings price a stay of one hour (${PK.stay_hours})`);
const offPark = Object.entries(PK.kinds).filter(([k, tt]) => {
  const K = D.params.mode_choice.kinds[k], T = PK.tour_types[tt];
  return !K || !near(K.park, K.ivt * PK.ivt_cost_multiplier * PK.rate_cents_per_hour[T.rate] * 1 / T.value_of_time, 1e-5);
}).map(([k]) => `${k} ${D.params.mode_choice.kinds[k] && D.params.mode_choice.kinds[k].park}`);
check(!offPark.length, `(e) every trip type's parking term is one hour at MTC's downtown rate${offPark.length ? "; off: " + offPark.join(", ") : ""}`);

console.log(`convenience curve: ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
