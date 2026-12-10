#!/usr/bin/env node
// How Residents Travel counts walks by time alone (Bryan, 2026-12-08), so its walking chart shows only how many
// residents have a short walk. On 2026-12-10 it read "790,000 of 790,000" comfortable, because the data gives every
// short walk as comfortable. Biking keeps its "comfortable of within reach" figures. The white paper's comfort score
// page quotes the same data.
//
//   node site/tests/residents-walk-count-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";
const { render } = await import(path.join(ROOT, "site", "src", "pages", "neighborhood-travel.mjs"));
const about = await import(path.join(ROOT, "site", "src", "pages", "neighborhood-travel-about.mjs"));
const R = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "residents-travel.json"), "utf8"));
const html = await render();
const text = (s) => s.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const between = (a, b) => {
  const i = html.indexOf(`<h4 id="${a}"`), j = html.indexOf(b, i);
  assert.ok(i >= 0 && j > i, `the page has a ${a} section`);
  return html.slice(i, j);
};
const walk = between("walking", '<h4 id="biking"'), bike = between("biking", '<h3 id="crime"');
const sig2 = (n) => Number(n.toPrecision(2)).toLocaleString("en-US");

for (const [, [short]] of Object.entries(R.comfort.walk)) assert.ok(text(walk).includes(sig2(short)), `the walking chart shows ${sig2(short)}`);
assert.doesNotMatch(text(walk), /\d of \d/, 'no "X of Y" in the walking section');
assert.doesNotMatch(walk, /comfortable/i, "no claim of comfort in the walking section, labels included");
assert.match(text(bike), /\d of \d/, "biking keeps its comfortable of within reach figures");
assert.match(bike, /Expected to be comfortable making it/, "biking keeps its key");

// Nowhere on the page or its About page is a walk called comfortable.
for (const [name, s] of [["the page", html], ["its About page", await about.render()]]) {
  assert.doesNotMatch(s, /comfortable (walk|walks|walking)\b|walk(ing)? comfortably/i, `${name} calls no walk comfortable`);
}

const score = fs.readFileSync(path.join(ROOT, "site/content/transportation/safer-streets-whitepaper/part-1/comfort-score.mdx"), "utf8");
assert.doesNotMatch(score, /703,000|702,927|229,000|229,435|walk comfortably/, "the comfort score page has no figure from when walks were scored");
const chart = score.slice(score.indexOf("## What It Shows Today"), score.indexOf("## Choice 1"));
assert.doesNotMatch(chart, /"lab": "Walk /, "its chart has no walking comfort bar");
for (const [short, comf] of Object.values(R.comfort.bike)) assert.ok(short >= comf);

console.log("residents-walk-count-test: ok");
