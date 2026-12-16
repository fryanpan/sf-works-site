#!/usr/bin/env node
// Part 1's convention: a section's scroll story lives in its own article, as a <MapStory> block, and the map tool it
// steps through stays a standalone tool. Bryan, 2026-12-13, on Part 1.7's story built as a page beside the traffic map:
// "Wrong thing to build. This was meant to be integrated into this article like all other sections. Why didn't you
// follow conventions?" and "The traffic map is meant to be a standalone flexible tool for exploration -- please make
// sure it remains that way. And this article has the story."
//
// For every part-1/*.mdx (each is a board doc's file):
//   - a section whose words carry story steps (a <MapStep>, or a draft step's "[1] " mark at a paragraph's start) has
//     them inside a <MapStory> block in the article, with the two import lines the board needs, and no step mark left
//     loose outside it;
//   - no section links to a separate story page for its story (an address ending /story or /story/).
//
//   node site/tests/part-1-stories-in-article-test.mjs [dir]    # dir: a part-1 folder, by default this checkout's
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { SITE } from "../scripts/lib/repo.mjs";

const DIR = process.argv[2] || path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1");
const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".mdx")).sort();
assert.ok(files.length >= 8, `only ${files.length} Part 1 sections in ${DIR}`);

let n = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); n++; console.log(`ok ${n} ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
};

for (const f of files) {
  const text = fs.readFileSync(path.join(DIR, f), "utf8");
  // the article with its MapStory blocks taken out: what a reader meets as plain prose
  const outside = text.replace(/^<MapStory\b[^\n]*>[\s\S]*?^<\/MapStory>[ \t]*$/gm, "");
  const steps = /<MapStep\b/.test(text) || /^\[\d+(?:\.\d+)?\] /m.test(text);
  if (steps) test(`${f}: its story steps are a <MapStory> in the article`, () => {
    assert.match(text, /^<MapStory map="[\w-]+"/m, "no <MapStory> block");
    assert.doesNotMatch(outside, /^\[\d+(?:\.\d+)?\] /m, "a draft step mark outside the <MapStory> block");
    assert.doesNotMatch(outside, /<MapStep\b/, "a <MapStep> outside the <MapStory> block");
    assert.match(text, /^import MapStory from '\.\.\/components\/map-story\.mjs'$/m, "no MapStory import");
    assert.match(text, /^import MapStep from '\.\.\/components\/map-step\.mjs'$/m, "no MapStep import");
  });
  test(`${f}: links to no separate story page`, () => {
    const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((u) => /\/story\/?(?:[?#].*)?$/.test(u));
    assert.deepEqual(links, []);
  });
}

// Part 1.7 is the section Bryan named: its story is the traffic map's.
test("through-traffic.mdx carries the traffic map's story", () => {
  assert.match(fs.readFileSync(path.join(DIR, "through-traffic.mdx"), "utf8"), /^<MapStory map="traffic">$/m);
});

if (failed) { console.log(`part-1-stories-in-article-test: ${failed} failed`); process.exit(1); }
console.log(`part-1-stories-in-article-test: ${n} passed`);
