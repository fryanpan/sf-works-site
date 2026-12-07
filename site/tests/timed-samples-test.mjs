#!/usr/bin/env node
// Tests how the speed budget check (tests/page-budget-test.mjs) judges repeated timings of a page
// (tests/timed-samples.mjs): one slow outlier among three samples passes, a page slow on most samples fails, and a
// page within its budget on the first sample is timed only once.
//
//   node site/tests/timed-samples-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import { median, needsRetry, aggregate, sampleUntilSettled, RETRIES } from "./timed-samples.mjs";

const LIMIT = { lcp_ms: 2500, tti_ms: 3800, tap_ms: 200, route_ms: 1000 };
const limit = (k) => LIMIT[k] ?? Infinity;
const feed = (xs) => { let i = 0; return async () => xs[i++]; };
const passes = (agg) => Object.entries(agg).every(([k, a]) => a.value <= limit(k));

assert.equal(median([3, 1, 2]), 2);
assert.equal(median([4, 1]), 2.5);
assert.equal(median([]), null);
assert.equal(RETRIES, 2);

// one slow outlier among three passes: the first sample is the outlier (Street Safety's 8.6 s largest paint)
{
  const agg = await sampleUntilSettled(feed([{ lcp_ms: 8600, tti_ms: 3000 }, { lcp_ms: 1700, tti_ms: 3100 }, { lcp_ms: 1800, tti_ms: 2900 }]), limit);
  assert.deepEqual(agg.lcp_ms.samples, [8600, 1700, 1800]);
  assert.equal(agg.lcp_ms.value, 1800);
  assert.ok(passes(agg));
}
// the outlier can be any of the three, once the first sample has triggered the retries
{
  const agg = await sampleUntilSettled(feed([{ tap_ms: 224 }, { tap_ms: 128 }, { tap_ms: 296 }]), limit);
  assert.equal(agg.tap_ms.value, 224);
  assert.ok(!passes(agg), "over on two of three is a real failure");
  const agg2 = await sampleUntilSettled(feed([{ tap_ms: 224 }, { tap_ms: 128 }, { tap_ms: 150 }]), limit);
  assert.equal(agg2.tap_ms.value, 150);
  assert.ok(passes(agg2));
}
// a consistently slow page fails
{
  const agg = await sampleUntilSettled(feed([{ route_ms: 1031 }, { route_ms: 1170 }, { route_ms: 1100 }]), limit);
  assert.deepEqual(agg.route_ms.samples, [1031, 1170, 1100]);
  assert.equal(agg.route_ms.value, 1100);
  assert.ok(!passes(agg));
}
// a page within its budget is timed once
{
  let n = 0;
  const agg = await sampleUntilSettled(async () => { n++; return { lcp_ms: 1700, tti_ms: 3000 }; }, limit);
  assert.equal(n, 1);
  assert.deepEqual(agg.tti_ms.samples, [3000]);
}
// a page's own listed figure is its limit for the retry too, and a sample missing a figure is left out of its median
{
  assert.ok(!needsRetry({ tti_ms: 6000 }, (k) => (k === "tti_ms" ? 6200 : limit(k))));
  assert.ok(needsRetry({ tti_ms: 7100 }, (k) => (k === "tti_ms" ? 6200 : limit(k))));
  const agg = aggregate([{ tap_ms: 300, route_ms: 900 }, { tap_ms: 150 }, { tap_ms: 160, route_ms: 950 }]);
  assert.deepEqual(agg.route_ms.samples, [900, 950]);
  assert.equal(agg.route_ms.value, 925);
  assert.equal(agg.tap_ms.value, 160);
}
console.log("timed-samples: ok");
