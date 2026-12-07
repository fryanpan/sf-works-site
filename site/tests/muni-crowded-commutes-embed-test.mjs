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
assert.match(html, /<h2[^>]*>Who has crowded commutes<\/h2>/, "the map's heading");
assert.equal(count(/<h[1-6]\b/g), 1, "no other heading");
assert.match(html, /<script type="application\/json" id="mu-cc-data">\{/, "the data is inside the page");
assert.doesNotMatch(html, /fetch\([^)]*(muni|crowd|\.json)/, "the data is not fetched: a board frame is sandboxed");
assert.match(html, /type: "sfworks:height"/, "posts its height");
assert.match(html, /href="https:\/\/sf-works\.org\/transportation\/muni\/#crowd-commutes"/, "source line links the Muni page");
console.log("muni-crowded-commutes embed: ok");
