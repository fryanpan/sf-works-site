#!/usr/bin/env node
// Tests that the Muni dashboard opens its Crowding and Wait Times sections on their rush-hour overview maps. Bryan,
// thread 5hdv3sui34ag (2026-12-06), at the Crowding heading: "I was expecting the crowding overview map here. And the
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
  assert.match(next, new RegExp(`^<figure class="muni-fig mu-peak" data-peak="${metric}">`), `${id}: the section should open on its ${metric} map, not ${next.slice(0, 80)}`);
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
