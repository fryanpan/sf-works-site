// The thumbnail step keeps a committed picture only for a figure page the deploy itself is about to publish
// (scripts/lib/thumbnail-rules.mjs). The production deploy of 2026-12-08 failed on three such pages, which answered
// 404 on sf-works.org because no deploy had published them yet. Run: node tests/thumbnail-rules-test.mjs
import assert from "node:assert/strict";
import { notYetLive, figureName } from "../scripts/lib/thumbnail-rules.mjs";

const embeds = ["muni-key", "comfort-map-embed"];
assert.equal(figureName("https://sf-works.org/embed/figures/muni-key/"), "muni-key");
assert.equal(figureName("https://sf-works.org/transportation/muni/"), null);
// a figure the site holds, not live yet, with a committed picture: kept
assert.equal(notYetLive("https://sf-works.org/embed/figures/muni-key/", 404, { embeds, imageExists: true }), true);
// no committed picture: fails
assert.equal(notYetLive("https://sf-works.org/embed/figures/muni-key/", 404, { embeds, imageExists: false }), false);
// a figure the site does not hold (a typo, a removed figure): fails
assert.equal(notYetLive("https://sf-works.org/embed/figures/muni-kee/", 404, { embeds, imageExists: true }), false);
// a broken page, not a missing one: fails
assert.equal(notYetLive("https://sf-works.org/embed/figures/muni-key/", 500, { embeds, imageExists: true }), false);
// a page that is not a figure: fails
assert.equal(notYetLive("https://sf-works.org/transportation/muni/", 404, { embeds, imageExists: true }), false);
console.log("thumbnail-rules-test: all passed");
