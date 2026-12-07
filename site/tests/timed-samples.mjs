// How tests/page-budget-test.mjs turns repeated timings of one page into the figure it checks. A shared CI runner
// times the same commit's page at 1.7 s on one run and 8.6 s on the next, so one sample measures the runner as much
// as the page. Each timed page is sampled once; if any timed figure is over its limit, the page is sampled
// RETRIES more times and each figure is the median of its samples. One slow outlier among three passes; a page slow
// on two of three fails. The budgets themselves don't move.
//
// Pure functions, tested by tests/timed-samples-test.mjs.

// the figures timed on the phone profile, which a retry re-measures; weights (tap_kib) ride along and take the median too
export const TIMED_KEYS = ["lcp_ms", "tti_ms", "tap_ms", "route_ms"];
export const RETRIES = 2;

export function median(xs) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// true when any timed figure in one sample ({key: value}) is over its limit, limit(key) giving the page's limit
export function needsRetry(sample, limit) {
  return TIMED_KEYS.some((k) => sample[k] != null && sample[k] > limit(k));
}

// samples: [{key: value}, ...] for one page, in the order taken. Returns {key: {value, samples}}, value the median
// of that key's samples (a sample that lacks the key, such as a route never drawn, is left out of it).
export function aggregate(samples) {
  const keys = [...new Set(samples.flatMap((s) => Object.keys(s)))];
  return Object.fromEntries(keys.map((k) => {
    const xs = samples.map((s) => s[k]).filter((x) => x != null);
    return [k, { value: median(xs), samples: xs }];
  }));
}

// sample(): one timing of the page, resolving to {key: value}. Takes one sample, and RETRIES more if it is over.
export async function sampleUntilSettled(sample, limit, retries = RETRIES) {
  const samples = [await sample(0)];
  if (needsRetry(samples[0], limit)) for (let i = 1; i <= retries; i++) samples.push(await sample(i));
  return aggregate(samples);
}
