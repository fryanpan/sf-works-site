#!/usr/bin/env node
// The convenience map counts each trip on a curve, not a cutoff. Bryan, 2026-12-13, on the map: "I feel like the map
// is both too optimistic and too pessimistic and so is unrealistic. Like for Muni, one block over it goes from 0% to
// 100%. ... we can have Typical be one curve, Paid parking be a different one and car owner be a third curve." A trip
// whose option takes r times the drive counts 1 / (1 + (r / cut) ** slope): half at its cut, the slope MTC Travel
// Model One's shape (tools/travel/convenience-map.py p_competitive(), CURVE_SLOPE).
//
// Checks, through the map's own core over the build's data (site/data/convenience-map/data.json):
//   (a) each driving choice's curve, and high school's, counts a trip half at its ratio;
//   (b) the page's curve is the build's: the slope it writes, and 1.49x and 1.51x a point apart at most;
//   (c) blocks whose walk to the same kind of place straddles 1.5x the drive by a hair count within a few points of
//       each other (the step counted one 100% and the other 0%);
//   (d) a walk counts by its time alone, so a block's walk share is the curve at its walk's ratio to the drive.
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

// (a) half at each choice's ratio; the choice moves every trip but high school, which stays at 2x
const WANT = { "2.4": 2.4, "": 1.5, "1": 1.1 };
for (const [v, label] of C.carChoices()) {
  C.setCar(v);
  check(C.CUT === WANT[v], `(a) ${label}: the curve's middle is ${WANT[v]}x (${C.CUT})`);
  check(near(C.pAt(C.CUT, C.CUT), 0.5, 1e-12), `(a) ${label}: a trip ${C.CUT}x the drive counts half (${C.pAt(C.CUT, C.CUT)})`);
  check(C.cutFor("high") === 2 && near(C.pAt(2, C.cutFor("high")), 0.5, 1e-12), `(a) ${label}: high school counts half at 2x`);
}
C.setCar(null);
check(C.carChoices().length === 3, `(a) the build has all three choices (${C.carChoices().map((c) => c[1]).join(", ")})`);

// (b) the build writes the curve's slope, and the page draws the same curve
check(D.params.p_competitive === "curve" && near(D.params.curve_slope, 1.735, 1e-9), `(b) the build counts on the curve, slope ${D.params.curve_slope}`);
check(C.pAt(1.49, 1.5) - C.pAt(1.51, 1.5) < 0.01, `(b) 1.49x and 1.51x count ${C.pAt(1.49, 1.5).toFixed(3)} and ${C.pAt(1.51, 1.5).toFixed(3)}`);
check(C.pAt(1, 1.5) > C.pAt(1.5, 1.5) && C.pAt(1.5, 1.5) > C.pAt(2, 1.5), "(b) a quicker trip counts more and a slower one less");

// (c) and (d) on the build's own blocks: errands whose walk share is its time alone
const KINDS = ["grocery", "pharmacy", "restaurant", "coffee", "park", "library", "commercial", "laundry", "hardware"].filter((k) => C.KINDS.includes(k));
let pairs = 0, worst = 0, checked = 0, off = 0;
for (const k of KINDS) {
  const pts = [];
  for (let i = 0; i < D.pop.length; i++) {
    const r = C.ratioOf(i, k, "walk_c"), s = C.tierShare(i, k, "walk_c");
    if (r == null || s == null) continue;
    pts.push([r, s]);
    checked++;
    if (Math.abs(s - C.pAt(r, C.cutFor(k))) > 0.011) off++;
  }
  const lo = pts.filter((p) => p[0] >= 1.47 && p[0] < 1.5), hi = pts.filter((p) => p[0] > 1.5 && p[0] <= 1.53);
  for (const a of lo.slice(0, 20)) for (const b of hi.slice(0, 20)) { pairs++; worst = Math.max(worst, Math.abs(a[1] - b[1])); }
}
check(pairs > 50, `(c) blocks straddle 1.5x by under 0.03 (${pairs} pairs)`);
check(worst <= 0.04, `(c) such blocks count within 4 points of each other (widest gap ${(100 * worst).toFixed(1)} points)`);
check(checked > 1000 && off <= 0.01 * checked, `(d) a walk's share is the curve at its ratio (${off} of ${checked} blocks more than a point off)`);

console.log(`convenience curve: ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
