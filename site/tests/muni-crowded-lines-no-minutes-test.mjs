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
// the layers the map turns off off the areas layer: one by one, or as a list handed the same rule
const hidden = new Set();
for (const m of html.matchAll(/map\.setLayoutProperty\("([\w-]+)", "visibility", [^;]*S\.layer !== "areas" \? "none" : "visible"\)/g)) hidden.add(m[1]);
for (const m of html.matchAll(/\[((?:"[\w-]+",?\s*)+)\]\.forEach\(function \((\w+)\) \{ map\.setLayoutProperty\(\2, "visibility", [^;]*S\.layer !== "areas" \? "none" : "visible"\)/g))
  for (const id of m[1].match(/[\w-]+/g)) hidden.add(id);
for (const id of ids) assert.ok(hidden.has(id), `"${id}" is hidden on a step whose layer isn't "areas", so a lines step prints no neighborhood's minutes`);
console.log("muni-crowded-lines-no-minutes-test: ok");
