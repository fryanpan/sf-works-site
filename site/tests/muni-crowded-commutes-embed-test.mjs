#!/usr/bin/env node
// Tests the "Who has crowded commutes" figure page a doc frames with ::scratch{block="muni-crowded-commutes"}
// (data/embeds/muni-crowded-commutes.html): it holds that one map and nothing else from the Muni page, carries its own
// heading, keeps its data inside the page (a doc's frame can't fetch), and posts its height to the frame.
//
//   node site/tests/muni-crowded-commutes-embed-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const html = fs.readFileSync(path.join(import.meta.dirname, "..", "data", "embeds", "muni-crowded-commutes.html"), "utf8");
const count = (re) => (html.match(re) || []).length;

assert.equal(count(/class="mu-cc-map\b/g), 1, "exactly one crowded-commutes map");
assert.equal(count(/<figure\b/g), 1, "only the one figure from the Muni page");
assert.match(html, /<h2[^>]*>Who commutes on standing-room buses<\/h2>/, "the map's heading");
assert.match(html, /<h2[^>]*>Who commutes on standing-room buses<\/h2>\s*<p class="cc-sub">Shows % of residents riding transit whose commute has a standing-room bus\. Size of bubble represents number of riders\.<\/p>/, "the subtitle under the heading, in Bryan's words with the feed's term for the level");
assert.equal(count(/<h[1-6]\b/g), 1, "no other heading");
assert.match(html, /<script type="application\/json" id="mu-cc-data">\{/, "the data is inside the page");
assert.doesNotMatch(html, /fetch\([^)]*(muni|crowd|\.json)/, "the data is not fetched: a board frame is sandboxed");
assert.match(html, /type: "sfworks:height"/, "posts its height");
assert.match(html, /href="https:\/\/sf-works\.org\/transportation\/muni\/#crowd-commutes"/, "source line links the Muni page");
// each neighborhood's outline under the bubbles (Bryan, 2026-12-07: "outline the neighborhood boundaries around each bubble")
const data = JSON.parse(/<script type="application\/json" id="mu-cc-data">([^<]*)<\/script>/.exec(html)[1]);
assert.ok(Array.isArray(data.outlines) && data.outlines.length >= 41, "carries the 41 neighborhoods' outlines");
const hood = html.indexOf('map.addLayer({ id: "cc-hood", type: "line"'), bubbles = html.indexOf('map.addLayer({ id: "cc", type: "circle"');
assert.ok(hood > 0, "adds the neighborhood outline layer");
assert.ok(bubbles > hood, "the outline layer goes under the bubbles");
console.log("muni-crowded-commutes embed: ok");
