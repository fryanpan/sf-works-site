#!/usr/bin/env node
// Tests that the white paper's maps carry their data's credit line, and the About pages the notices the sources ask for.
//
//   node site/tests/map-credits-test.mjs
import assert from "node:assert/strict";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
const at = (f) => import(path.join(SITE, "src", f));
const { mapCredit } = await at("data-credits.mjs");

const OSM = "openstreetmap.org/copyright", FIVE = "provided by", NOTICE = "Reproduced with permission granted by the City and County of San Francisco";
const { BROWSER } = await at("maplibre.mjs");
assert.ok(BROWSER.includes("window.sfMapCredit"), "sfMap draws the page's credit line");
for (const [f, needs] of [
  ["pages/transportation-comfort-map.mjs", [OSM, "SFMTA", "US Census"]],
  ["pages/transportation-convenience-map.mjs", [OSM, "SFMTA", "US Census", FIVE]],
  ["pages/transportation-muni-crowded-trips.mjs", [OSM, "SFMTA", "US Census", FIVE]],
  ["pages/transportation-muni-crowded-trips-story.mjs", [OSM, "SFMTA", "US Census", FIVE]],
  ["pages/transportation-side-street-traffic.mjs", ["SFMTA"]],
]) {
  const line = (await at(f)).render().match(/window\.sfMapCredit = ("(?:[^"\\]|\\.)*");/);
  assert.ok(line, `${f}: has a credit line`);
  for (const n of needs) assert.ok(JSON.parse(line[1]).includes(n), `${f}: credits ${n}`);
}
const { embedHTML } = await at("doc-embeds.mjs");
const saved = embedHTML("side-street-traffic").match(/att\.innerHTML = ("(?:[^"\\]|\\.)*");/);
assert.ok(saved && JSON.parse(saved[1]).includes(mapCredit("side-street-traffic")), "the saved rush-hour map credits its data");
assert.ok(embedHTML("muni-crowded-trips").includes("window.sfMapCredit = "), "the crowding figure credits its data");
for (const f of ["pages/transportation-convenience-map-about.mjs", "pages/transportation-muni-about.mjs"]) {
  const html = (await at(f)).render();
  for (const n of [OSM, NOTICE, "511.org"]) assert.ok(html.includes(n), `${f}: has ${n}`);
}
assert.ok((await at("pages/transportation-comfort-map-about.mjs")).render().includes(OSM), "the comfort map's About page credits OpenStreetMap");
console.log("map-credits-test: every map and About page credits its data");
