// The survey tree's night safety figure is the City Survey's 2026 wave, labelled so, everywhere it shows: the survey
// results page, its About page and the tree Part 1 of the white paper frames. It used to be 2023's 37%, and Part 1's
// tree was a saved copy that a data change couldn't reach.
//
// Run: node tests/survey-tree-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadPages, renderParts } from "../src/md-pages.mjs";
import * as survey from "../src/pages/transportation-what-people-want.mjs";
import * as about from "../src/pages/transportation-what-people-want-about.mjs";

const SRC = "transportation/safer-streets-whitepaper/part-1/surveys.mdx";
const part1 = loadPages().find((p) => p.src === SRC);
assert.ok(part1, `${SRC} is a page the site loads`);
const asset = renderParts(part1).assets.find((a) => a.path === "/embed/figures/survey-tree");
assert.ok(asset, "the page publishes the survey tree it frames");

for (const [name, html] of [["Part 1's tree", String(asset.html)], ["the survey results page", await survey.render()]]) {
  assert.match(html, /19% Feel unsafe walking alone at night \(City Survey, 2026\)/, `${name} reads out the 2026 figure`);
  // what each drawing shows, its lines joined
  for (const svg of html.match(/<svg class="survey-tree [\s\S]*?<\/svg>/g)) {
    const text = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(" ");
    assert.match(text, /19% Feel unsafe walking alone at night City Survey, 2026/, `${name} draws the 2026 figure`);
    assert.doesNotMatch(text, /37%|City Survey, 2023/, `${name} no longer draws 2023's`);
  }
}

const data = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "city-survey-night.json"), "utf8"));
assert.equal(data.wave, "2026");
assert.ok(Math.abs(data.very_unsafe + data.unsafe - data.unsafe_or_very) < 0.11, "the share is the unsafe and very unsafe answers together");

const aboutHtml = await about.render();
assert.match(aboutHtml, /night safety share from the Controller's <a [^>]*>2026 City Survey<\/a>/, "About names the 2026 survey");
assert.doesNotMatch(aboutHtml, /2023 City Survey|City Survey 2023/, "About doesn't name 2023's");
console.log("survey-tree: ok");
