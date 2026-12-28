// The crowding map's lines step shows the lines and nothing of the neighborhood bubbles (src/muni-crowded-trips.mjs).
// Bryan, 2026-12-14, on Part 1's "Crowding on the Commutes" step [1] ("Here are the lines residents
// ride to work"): "this map is a mess -- why are we showing minutes in step 1 along with counts?" The bubbles' figures
// that don't fit inside a bubble go beside it on their own layer, "cc-label-out", and that layer was never hidden with
// the bubbles, so a lines step printed "18 min", "13 min" and the rest over the lines and their % key.
// So every symbol layer drawn from the bubbles' source "cc" is hidden whenever the step's layer isn't "areas".
import assert from "node:assert/strict";
import { crowdedTripsPage } from "../src/muni-crowded-trips.mjs";

const html = crowdedTripsPage();
const ids = [...html.matchAll(/map\.addLayer\(\{ id: "([\w-]+)", type: "symbol", source: "cc",/g)].map((m) => m[1]);
assert.ok(ids.includes("cc-label") && ids.includes("cc-label-out"), `the bubbles' figures are drawn inside and beside them (found ${ids.join(", ")})`);
// the map shows a layer only on the step layer this table gives it (`want[id] = vis[id] === S.layer && ...`)
const table = /var vis = (\{[^}]*\}), want = \{\};/.exec(html);
assert.ok(table && /want\[id\] = vis\[id\] === S\.layer &&/.test(html), "each layer is shown only on its own step layer");
const on = new Map([...table[1].matchAll(/"?([\w-]+)"?: "(\w+)"/g)].map((m) => [m[1], m[2]]));
for (const id of ids) assert.equal(on.get(id), "areas", `"${id}" shows only on a step whose layer is "areas", so a lines step prints no neighborhood's minutes`);
console.log("muni-crowded-lines-no-minutes-test: ok");
