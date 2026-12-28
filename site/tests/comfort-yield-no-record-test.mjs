#!/usr/bin/env node
// A crossing with no signal or stop sign whose record doesn't say whether it's a marked crosswalk assumes 25% of
// drivers yield; one recorded as unmarked stays at 10%. Bryan, 2026-12-10: "Use 25%". The 25% is our assumption
// (lib/signal_comfort.py YIELD_NO_RECORD), so the About and the panel must call it that. Checks the published tiles: each
// such crossing's printed wait is HCM 2010 Chapter 19's delay at its own rate, worked out here from the cell's inputs.
//
//   node site/tests/comfort-yield-no-record-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const DIR = path.join(ROOT, "site", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(path.join(DIR, ...p), "utf8"));
const py = fs.readFileSync(path.join(ROOT, "lib", "signal_comfort.py"), "utf8");
const constant = (name) => Number(py.match(new RegExp(`^${name} = ([\\d.]+)`, "m"))?.[1]);
assert.equal(constant("YIELD_NO_RECORD"), 0.25, "no record: 25%");
assert.equal(constant("YIELD_UNMARKED"), 0.1, "recorded as unmarked: 10%");
const meta = read("meta.json");
assert.equal(meta.walk_grades.yield.no_record, 0.25, "meta.json carries the no-record rate");
assert.equal(meta.walk_grades.yield.unmarked, 0.1);

// the HCM's wait, s, with drivers yielding at rate my (lib/signal_comfort.py yield_delay_s(), written apart from it)
const choose = (n, k) => (k === 0 ? 1 : (choose(n - 1, k - 1) * n) / k);
function wait(vph, widthFt, lanes, my) {
  const v = vph / 3600, tc = widthFt / 3.5 + 3, x = v * tc;
  const pb = 1 - Math.exp(-x / lanes), pd = 1 - (1 - pb) ** lanes;
  const dgd = (Math.exp(x) - x - 1) / v / pd;
  const h = (1 / v - (tc + 1 / v) * Math.exp(-x)) / (1 - Math.exp(-x));
  let q = 0;
  for (let k = 1; k <= lanes; k++) q += choose(lanes, k) * pb ** k * (1 - pb) ** (lanes - k) * my ** k;
  q /= pd;
  let left = pd, t = 0;
  for (let i = 1, n = Math.round(Math.exp(Math.min(x, 14))); i <= n && left > 1e-12; i++) { t += h * (i - 0.5) * left * q; left -= left * q; }
  return t + left * dgd;
}

const seen = { unknown: 0, unmarked: 0 };
for (const t of read("blocks.json").tiles) {
  for (const [node, cd] of Object.entries(read("tiles", t + ".json").c)) {
    for (const r of cd.r) {
      const f = r[5]?.[3];
      if (!f || !f.terms || !(f.yield_mark in seen)) continue;
      const my = f.yield_mark === "unknown" ? 0.25 : 0.1;
      assert.equal(f.yield_rate, my, `corner ${node}: a crossing ${f.yield_mark === "unknown" ? "with no record" : "recorded as unmarked"} takes ${my}`);
      const pt = (k) => f.terms.pts.find((q) => q[0] === k)[2];
      // the cell rounds its traffic to a car an hour, its width to a foot and its wait up to a tenth of a second
      const vph = pt("traffic")[0], ft = pt("older")[1], lanes = pt("lanes"), got = pt("gap");
      if (!vph) continue;
      // (a wait grows with the width but can fall as traffic grows, so the range is over both ends of each, not one corner)
      const want = wait(vph, ft, lanes, my), near = [];
      for (const dv of [-0.5, 0, 0.5]) for (const df of [-0.5, 0, 0.5]) near.push(wait(Math.max(0.01, vph + dv), ft + df, lanes, my));
      const lo = Math.min(...near), hi = Math.max(...near) + 0.1;
      assert.ok(got >= lo - 1e-6 && got <= hi + 1e-6, `corner ${node}: a ${got} s wait, ${want.toFixed(1)} s at ${my}`);
      seen[f.yield_mark]++;
    }
  }
}
assert.ok(seen.unknown > 500 && seen.unmarked > 500, `both kinds are in the tiles (${JSON.stringify(seen)})`);

// the words: the panel's crosswalk row and the About
const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");
assert.equal(fs.readFileSync(path.join(DIR, "page.html"), "utf8"), tpl, "the published page is the template");
const ctx = { D: { meta } };
vm.createContext(ctx);
vm.runInContext(tpl.match(/  function yieldNote\([\s\S]*?\n  \}\n/)[0] + "\nthis.yieldNote = yieldNote;", ctx);
const note = ctx.yieldNote;
assert.equal(note("unknown", 0.25, "none"), "No marking record, so we assume 25 in 100 drivers yield");
assert.equal(note("unmarked", 0.1, "none"), "Not marked, 10 in 100 drivers yield (US studies)");
assert.match(tpl, /doesn't say whether a crossing is marked, we assume 25 in 100 yield\. That's our assumption, not a study's/, "the About calls it our assumption");
assert.ok(!/the 10 in 100 is our assumption/.test(tpl), "the old assumption is gone");
console.log(`ok   ${seen.unknown} crossings with no record wait at 25%, ${seen.unmarked} recorded as unmarked at 10%`);
