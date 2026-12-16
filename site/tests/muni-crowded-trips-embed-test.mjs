// The crowding map Part 1's transit page frames (::scratch{block="muni-crowded-trips"}), as the build publishes it: its
// citywide figures are the ones in site/data/muni-crowded-commutes.json now. A saved copy of the map went on showing
// 45% of transit commuters on a standing-room ride after the data, and the words above the map, said 59%.
//
// Run: node tests/muni-crowded-trips-embed-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadPages, renderParts } from "../src/md-pages.mjs";

const SRC = "transportation/safer-streets-whitepaper/part-1/transit.mdx";
const page = loadPages().find((p) => p.src === SRC);
assert.ok(page, `${SRC} is a page the site loads`);
// Part 1.4 now tells the crowding story in its scroll stories, which draw the live map, so it may frame no copy at all
const framed = /::scratch\{block="muni-crowded-trips"\}/.test(page.body);
const asset = renderParts(page).assets.find((a) => a.path === "/embed/figures/muni-crowded-trips");
if (!framed) { assert.ok(!asset, "a page that frames no crowding map publishes no copy of it"); console.log("muni-crowded-trips embed: ok (Part 1.4 frames no copy)"); process.exit(0); }
assert.ok(asset, "the page publishes the crowding map it frames");
const html = String(asset.html);

const inPage = (id) => JSON.parse(new RegExp(`<script type="application/json" id="${id}">([^<]*)</script>`).exec(html)[1]);
const data = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "muni-crowded-commutes.json"), "utf8"));
const c = data.city;
const pct = (there, back, riders) => Math.round((100 * (there + back)) / (2 * riders));
const want = {
  commute: { riders: c.riders, share: pct(c.am_trip[0], c.pm[0], c.riders), minutes: c.min[0] },
  school: { riders: c.students, share: pct(c.bell_am[0], c.bell_pm[0], c.students), minutes: c.smin[0] },
};
// the bubbles' data and the panel's both carry the citywide row: [riders, share, standing-room minutes, ...]
for (const id of ["cct-data", "cct-panel-data"]) {
  const city = inPage(id).city;
  const got = Object.fromEntries(Object.keys(want).map((g) => [g, { riders: city[g][0], share: Math.round(100 * city[g][1]), minutes: city[g][2] }]));
  assert.deepEqual(got, want, `the framed map's citywide figures (${id}) are site/data/muni-crowded-commutes.json's`);
}
console.log(`muni-crowded-trips embed: ok (commutes ${want.commute.share}%, ${want.commute.minutes} min; school trips ${want.school.share}%, ${want.school.minutes} min)`);
