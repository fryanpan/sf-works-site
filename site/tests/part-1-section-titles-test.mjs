#!/usr/bin/env node
// Tests that the white paper's Part 1 section pages follow the order and titles of the list in the Part 1 overview
// (Bryan, 2026-12-13, on that list: "Can you renumber sections to match the ordering here? And update titles on each
// page and metadata to match the new titles here"). For each section: its `order` is its number in the list, its
// `title` and its own H1 are the list's title, the overview links it in that order under that title, and its
// <PrevNext> line points at the pages either side with their titles.
//
//   node site/tests/part-1-section-titles-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";

const DIR = path.join(ROOT, "site", "content", "transportation", "safer-streets-whitepaper");
const PART = "/transportation/safer-streets-whitepaper/part-1";

// The overview's list, in its order. A change to the list is a change here too.
const LIST = [
  ["surveys", "Traffic Stress, Crime, and Convenience"],
  ["costs", "Economic Impact of our Transportation Network"],
  ["comfort", "Where Do People Feel Unsafe Walking or Biking?"],
  ["transit", "Transit Convenience by Community"],
  ["convenience", "Do People Have Safe Routes that are Competitive with Driving?"],
  ["injuries", "Why do Crashes Happen?"],
  ["through-traffic", "Where does Car Through-Traffic Go?"],
  ["data-driven-approach", "Proposed Goals Based on Top Needs"],
];

const read = (f) => fs.readFileSync(path.join(DIR, f), "utf8");
const front = (src) => {
  const fm = src.match(/^---\n([\s\S]*?)\n---/)[1];
  const get = (k) => fm.match(new RegExp(`^${k}: (.*)$`, "m"))?.[1].trim().replace(/^"(.*)"$/, "$1");
  return { title: get("title"), crumb: get("crumb"), order: Number(get("order")) };
};
const attr = (line, k) => line.match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? null;
const prevNext = (src) => src.match(/^<PrevNext\b[^\n]*\/>/m)?.[0] ?? "";

const intro = read("part-1.mdx");

for (const [i, [slug, title]] of LIST.entries()) {
  const f = `part-1/${slug}.mdx`;
  const src = read(f);
  const fm = front(src);
  assert.equal(fm.order, i + 1, `${f}: order is its number in the overview's list (1.${i + 1})`);
  assert.equal(fm.title, title, `${f}: frontmatter title is the list's title`);
  assert.equal(src.match(/^# (.*)$/m)?.[1].trim(), title, `${f}: its H1 is the list's title`);
  assert.notEqual(fm.crumb, undefined, `${f}: keeps a short crumb`);

  const line = prevNext(src);
  assert.ok(line, `${f}: has a <PrevNext> line`);
  // The first section's Previous is the overview, under its own short label; every other one names the section before.
  const prev = LIST[i - 1];
  const prevHref = prev ? `${PART}/${prev[0]}` : PART;
  assert.equal(attr(line, "prev"), prevHref, `${f}: Previous goes to ${prevHref}`);
  if (prev) assert.equal(attr(line, "prevTitle"), prev[1], `${f}: Previous is titled "${prev[1]}"`);
  const next = LIST[i + 1];
  assert.equal(attr(line, "next"), next ? `${PART}/${next[0]}` : null, `${f}: Next follows the list`);
  assert.equal(attr(line, "nextTitle"), next ? next[1] : null, `${f}: Next carries the next section's title`);
}

// The overview links the sections in the list's order, each under its title, and its Next starts the list.
{
  const links = [...intro.matchAll(/\[([^\]]+)\]\(part-1\/([a-z-]+)\.mdx\)/g)].map((m) => [m[2], m[1].trim()]);
  assert.deepEqual(links, LIST, "the overview links every section in order under its title");
  const line = prevNext(intro);
  assert.equal(attr(line, "next"), `${PART}/${LIST[0][0]}`, "the overview's Next goes to the first section");
  assert.equal(attr(line, "nextTitle"), LIST[0][1], "the overview's Next carries the first section's title");
}

console.log(`part-1-section-titles-test: ok (${LIST.length} sections)`);
