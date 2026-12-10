// The survey tree's night safety figure is 37%, from the City Survey's 2023 wave, everywhere it shows: the survey
// results page, its About page and the tree Part 1 of the white paper frames. Bryan ruled on 2026-12-10 that it stays on
// 2023, not 2026's 19%. Part 1's tree was once a saved copy that a data change couldn't reach.
//
// Run: node tests/survey-tree-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadPages, renderParts } from "../src/md-pages.mjs";
import { sourceLine, tree } from "../src/survey-tree.mjs";
import * as survey from "../src/pages/transportation-what-people-want.mjs";
import * as about from "../src/pages/transportation-what-people-want-about.mjs";

const SRC = "transportation/safer-streets-whitepaper/part-1/surveys.mdx";
const part1 = loadPages().find((p) => p.src === SRC);
assert.ok(part1, `${SRC} is a page the site loads`);
const asset = renderParts(part1).assets.find((a) => a.path === "/embed/figures/survey-tree");
assert.ok(asset, "the page publishes the survey tree it frames");

for (const [name, html] of [["Part 1's tree", String(asset.html)], ["the survey results page", await survey.render()]]) {
  assert.match(html, /37% Feel unsafe walking alone at night \(City Survey, 2023\)/, `${name} reads out the 2023 figure`);
  // what each drawing shows, its lines joined
  for (const svg of html.match(/<svg class="survey-tree [\s\S]*?<\/svg>/g)) {
    const text = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(" ");
    assert.match(text, /37% Feel unsafe walking alone at night City Survey, 2023/, `${name} draws the 2023 figure`);
    assert.doesNotMatch(text, /19%|City Survey, 2026/, `${name} doesn't draw 2026's`);
  }
}

// Every row is from 2023 or later, and reads out its figure, who said it and the survey it came from.
const rows = tree().flatMap((root) => root.kids.flatMap((leaf) => leaf.res));
for (const r of rows) assert.ok(Number(r.src.slice(-4)) >= 2023, `${r.src} is from 2023 or later`);
assert.deepEqual(rows.map((r) => `${r.pct}% ${r.text} (${r.src})`), [
  "70% Voters who call investing in pedestrian safety very important (GrowSF poll, 2024)",
  "33% Voters who feel unsafe crossing at a crosswalk (GrowSF poll, 2024)",
  "45% Voters who call investing in protected bike lanes very important (GrowSF poll, 2024)",
  "53% Muni riders who rate safety from crime on board or waiting good or excellent (SFMTA rider survey, 2025)",
  "37% Feel unsafe walking alone at night (City Survey, 2023)",
  "53% Long trips make the school trip stressful (SFCTA caregivers, 2023)",
  "58% Voters who call investing in faster transit very important (GrowSF poll, 2024)",
  "63% Muni riders who rate on-time service good or excellent (SFMTA rider survey, 2025)",
  "78% Voters who call investing in transit frequency and reliability very important (GrowSF poll, 2024)",
  "64% Muni riders who rate frequency good or excellent (SFMTA rider survey, 2025)",
]);

const data = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "city-survey-night.json"), "utf8"));
assert.equal(data.wave, "2023");
assert.ok(Math.abs(data.very_unsafe + data.unsafe - data.unsafe_or_very) < 0.11, "the share is the unsafe and very unsafe answers together");

const aboutHtml = await about.render();
assert.match(aboutHtml, /night safety share from the Controller's <a [^>]*>2023 City Survey<\/a>/, "About names the 2023 survey");
assert.doesNotMatch(aboutHtml, /2026 City Survey|City Survey 2026/, "About doesn't name 2026's");
assert.match(aboutHtml, /results from three citywide polls/, "About counts the polls the tree uses");
assert.match(aboutHtml, /535 adult SF residents/, "About says who answered the rider survey");
assert.match(sourceLine(), /Feel somewhat or very unsafe crossing/, "the source line gives a poll's second question");
console.log("survey-tree: ok");
