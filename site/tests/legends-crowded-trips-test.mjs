// The crowding map's colour keys (src/muni-crowded-trips.mjs), which Part 1.5 of the white paper frames for its
// crowding, wait-time and school-trips stories. Bryan, 2026-12-12, on the wait map: "Drop the "Citywide" subtitle up top
// and make the Average wait time per day a standard range legend with sequential categorical colors. ... Please make
// sure all legends comply with this"; and on the Lincoln High card: "please vastly simplify, use standard sequential
// grid legend, and should just say "% of students on standing-room only bus"".
//
// Checks that every colour key the map draws is the site's sequential key without its slider (src/seq-key.mjs), with
// no line of text per range; that the scales' colours get darker step by step; that the school trips story's key is its
// title and the scale, nothing else; and that the story has no "Citywide" line up top.
//
//   node site/tests/legends-crowded-trips-test.mjs
import assert from "node:assert/strict";
import { crowdedTripsPage, EWT_COLORS } from "../src/muni-crowded-trips.mjs";
import { CROWD_COLORS, CROWD_MAP_COLORS } from "../src/muni-peak-maps.mjs";
import { seqKeyHtml } from "../src/seq-key.mjs";

const html = crowdedTripsPage();
const keyFn = html.slice(html.indexOf("function keyHtml()"), html.indexOf("function cityHtml()"));
const cityFn = html.slice(html.indexOf("function cityHtml()"), html.indexOf("// the hover panel under the map"));
assert.ok(keyFn.length > 500 && cityFn.length > 100, "the page carries its key and title functions");

// every colour key is the sequential key: each scale branch draws rangeKey, and none writes a line per range
assert.match(html, /function rangeKey\(colors, labels\) \{ return '<div class="seq-key" style="--n:' \+ colors\.length \+ '" data-range-key>' \+ seqKeyHtml\(\{ id: "", colors: colors, labels: labels, slider: false \}\)/,
  "rangeKey draws the site's sequential key with no slider");
assert.ok(html.includes("function seqKeyHtml(o)"), "the page carries the component's own function");
assert.ok(html.includes(".seq-key .sk-c"), "and its stylesheet");
assert.equal((keyFn.match(/rangeKey\(/g) || []).length, 7, "seven scales, each drawn by rangeKey: stops, flow share, both, school flow, lines crowd, lines wait, neighborhoods");
assert.doesNotMatch(keyFn, /"Under "/, "no 'Under 12 min' line per range");
assert.doesNotMatch(keyFn, /\.colors\.map\(function \(c(ol)?, i\) \{ return sw\(/, "no swatch-and-text line per colour");
assert.doesNotMatch(html, /cct-ramp/, "the story's one-off ramp is gone, the same key everywhere");

// the school trips story's key: Bryan's title, then the scale, nothing else
assert.match(keyFn, /if \(inStory\(\) && flowGroup\(\) === "school"\) return "<b>% of students on standing-room only bus<\/b>" \+ fk;/,
  "the Lincoln High key is its title and the scale only");

// no "Citywide" line in the story
assert.match(cityFn, /if \(inStory\(\)\) return "";\s*var r = D\.city\[S\.group\]/, "the story drops the Citywide line");

// the key's markup: N + 1 boundary numbers over N cells, no slider
const k = seqKeyHtml({ id: "", colors: CROWD_COLORS, labels: ["0", "12", "15", "18", "21", "24", "33"], slider: false });
assert.equal((k.match(/class="sk-c/g) || []).length, 6);
assert.equal((k.match(/class="sk-l/g) || []).length, 7);
assert.doesNotMatch(k, /<input/, "no slider");

// sequential colours: lightness falls step by step on every scale the keys draw
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
for (const [name, cs] of Object.entries({ CROWD_COLORS, CROWD_MAP_COLORS, EWT_COLORS })) {
  for (let i = 1; i < cs.length; i++) assert.ok(lum(cs[i]) < lum(cs[i - 1]), `${name}: step ${i} darker than step ${i - 1}`);
}

console.log("legends-crowded-trips-test: ok");
