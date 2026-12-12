// The crowding map's neighborhood bubbles each print their figure (src/muni-crowded-trips.mjs). Bryan, 2026-12-11, on
// the average-wait card of Part 1.5's wait-time story: "Make sure each bubble has text in it and we don't leave any
// out", and "please say this is the average wait time per day". A bubble greyed for too few riders or readings has
// no figure to print; every other one carries its figure, none hidden for size or for overlap.
import assert from "node:assert/strict";
import { crowdedTripsPage } from "../src/muni-crowded-trips.mjs";

const html = crowdedTripsPage();
const label = html.match(/map\.addLayer\(\{ id: "cc-label"[\s\S]*?\}\);/);
assert.ok(label, "the map has its bubble label layer");
assert.doesNotMatch(label[0], /filter:/, "no bubble's label is filtered out by size");
assert.match(label[0], /"text-allow-overlap": true, "text-ignore-placement": true/, "nor dropped where labels meet");
assert.match(html, /var RS = \["interpolate", \["linear"\], \["zoom"\], 10, \["max", 9,/, "a small bubble is drawn big enough for its figure");
assert.match(html, /label: few \? "" : areaLabel\(S\.measure, v\)/, "every bubble not greyed gets its figure");
assert.ok(html.includes("Average wait time per day") && !html.includes("Average wait a day"), "the wait measure says it's per day");

// the destination step (Story 1, card 1) prints every work neighborhood's rider count too, none filtered by size, and
// fits every bubble, not only the biggest six, with room for its radius (a phone cut the 886 bubble at its right edge)
const dest = html.match(/map\.addLayer\(\{ id: "cc-dest-label"[\s\S]*?\}\);/);
assert.ok(dest, "the map has its destination label layer");
assert.doesNotMatch(dest[0], /filter:/, "no destination bubble's count is filtered out by size");
assert.match(dest[0], /"text-allow-overlap": true, "text-ignore-placement": true/, "nor dropped where counts meet");
assert.match(html, /var R = \["interpolate", \["linear"\], \["zoom"\], 10, \["max", 9,/, "a small destination bubble is drawn big enough for its count");
assert.match(html, /if \(S\.layer === "dest"\) extend\(b, d\.dest\.map\(/, "the camera fits every destination bubble");
assert.doesNotMatch(html, /d\.dest\.slice\(0, 6\)/, "not only the biggest six");
assert.match(html, /var defPad = function \(\) \{ var p = \(el\.clientWidth < 500 \? 10 : 18\) \+ destPad\(\)/, "and pads by the biggest bubble's radius");

console.log("muni-crowded-labels-test: ok");
