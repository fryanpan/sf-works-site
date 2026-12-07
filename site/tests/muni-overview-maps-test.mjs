#!/usr/bin/env node
// Tests that the Muni dashboard opens its Crowding and Wait Times sections on their rush-hour overview maps. Bryan, 2026-12-06,
// at the Crowding heading: "I was expecting the crowding overview map here. And the
// excess wait overview map above in the excess wait section". Each section's heading is followed directly by its map
// (src/muni-peak-maps.mjs), and the Crowding section names its weekdays once.
//
//   node site/tests/muni-overview-maps-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";
const html = (await import(path.join(ROOT, "site", "src", "pages", "transportation-muni.mjs"))).render();

/** The first element after a section's heading. */
function after(id) {
  const h = new RegExp(`<h3 class="sec" id="${id}">[^<]*</h3>`).exec(html);
  assert.ok(h, `no <h3 id="${id}"> on the dashboard`);
  return html.slice(h.index + h[0].length).trimStart();
}

for (const [id, metric] of [["crowding", "crowd"], ["wait-times", "ewt"]]) {
  const next = after(id);
  assert.match(next, new RegExp(`^<figure class="muni-fig mu-peak" data-peak="${metric}"[ >]`), `${id}: the section should open on its ${metric} map, not ${next.slice(0, 80)}`);
  const fig = next.slice(0, next.indexOf("</figure>"));
  assert.match(fig, /class="mu-peak-map glmap"/, `${id}: the map's figure has no map element`);
}
assert.equal((html.match(/data-peak="crowd"/g) || []).length, 1, "the crowding map should appear once");
assert.equal((html.match(/data-peak="ewt"/g) || []).length, 1, "the excess wait map should appear once");
assert.match(html, /\/embed\/muni\/peak\.js/, "the maps should load the daily refresh's data, /embed/muni/peak.js");

// One place per fact: the Crowding section's weekday span is written once.
const crowd = after("crowding");
const sec = crowd.slice(0, crowd.search(/<script|<h[23][ >]/) === -1 ? undefined : crowd.search(/<script|<h[23][ >]/));
const spans = sec.match(/on \d+ weekdays?, \d{1,2} [A-Z][a-z]+ to \d{1,2} [A-Z][a-z]+ \d{4}/g) || [];
assert.equal(spans.length, 1, `the Crowding section should name its weekdays once, found ${spans.length}`);

console.log("muni-overview-maps-test: ok");

// The crowding map's scale reaches the fullest stretch in the data, with finer steps below it (Bryan, 2026-12-06:
// "we should have more granular scale that goes higher than 25% if some busses are more than 25% crowded").
{
  const { peak, crowdScale, CROWD_COLORS } = await import(path.join(ROOT, "site", "src", "muni-peak-maps.mjs"));
  const max = Math.max(...peak().seg.map((r) => r[4]).filter((v) => v != null));
  const fig = after("crowding").slice(0, after("crowding").indexOf("</figure>"));
  const cuts = /data-cuts="([^"]+)"/.exec(fig)[1].split(",").map(Number);
  const labels = [...fig.matchAll(/<\/i>([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.equal(labels.length, cuts.length + 1, "one key entry per step");
  assert.ok(cuts.length >= 5, `the crowding scale should have six or more steps, has ${cuts.length + 1}`);
  const top = /^(\d+) to (\d+)%$/.exec(labels.at(-1));
  assert.ok(top, `the top step should name its range, "NN to NN%", not "${labels.at(-1)}"`);
  assert.equal(+top[1], Math.round(cuts.at(-1) * 100), "the top step starts at the last cut");
  assert.ok(+top[2] / 100 >= max, `the top step (${labels.at(-1)}) should cover the fullest stretch, ${Math.round(max * 1000) / 10}%`);
  assert.ok(+top[2] / 100 - max < 0.1, `the top step (${labels.at(-1)}) should end within 10 points of the fullest stretch`);
  assert.ok(cuts.every((c, i) => i === 0 || c > cuts[i - 1]), "the cuts rise");
  assert.ok(cuts.slice(0, 4).every((c, i) => i === 0 || c - cuts[i - 1] <= 0.1001), "steps under 40% are 10 points or finer");
  assert.equal(crowdScale().max, max);
  // Lightness carries the order: each step darker than the last (OKLab L), the ends well apart, and no red hue.
  const okL = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
    return 0.2104542553 * Math.cbrt(l) + 0.793617785 * Math.cbrt(m) - 0.0040720468 * Math.cbrt(s);
  };
  const colors = /data-colors="([^"]+)"/.exec(fig)[1].split(",");
  assert.deepEqual(colors, CROWD_COLORS);
  assert.equal(colors.length, labels.length, "one colour per step");
  const L = colors.map(okL);
  assert.ok(L.every((v, i) => i === 0 || v < L[i - 1] - 0.04), `each step should be darker than the last: ${L.map((v) => v.toFixed(2))}`);
  assert.ok(L[0] - L.at(-1) >= 0.35, "the two ends differ in lightness by 0.35 or more");
  for (const c of colors) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); assert.ok(!(r > g + 40 && r > b + 40), `${c} reads as red`); }
}
console.log("muni-overview-maps-test: scale ok");
