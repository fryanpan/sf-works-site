#!/usr/bin/env node
// No file of the built site holds a description of what a story step should show (src/story-descriptions.mjs): not in a
// page, its source, a data file, a feed or a social preview. Descriptions are the author's notes, public in the repo
// but not for readers of the site.
//
//   npm run build && node tests/story-descriptions-built-test.mjs [dist] [content]
//
// Two things are looked for in every text file: the comment itself, and each description line's longest run of plain
// words, which reads the same in HTML, JSON and XML. A run the pages' own words also have is left out, and so is a
// line with no run of MIN characters. tests/story-descriptions-test.mjs plants each kind of leak and sees it caught.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { findDescriptions, stripDescriptions } from "../src/story-descriptions.mjs";

const SITE = path.resolve(import.meta.dirname, "..");
const DIST = path.resolve(process.argv[2] ?? path.join(SITE, "dist"));
const CONTENT = path.resolve(process.argv[3] ?? path.join(SITE, "content"));
const MIN = 24;
const COMMENT = /\{\s*\/\*\s*show\s+[0-9a-f]{6}\b/;

assert.ok(fs.existsSync(path.join(DIST, "index.html")), `no built site at ${DIST}: run npm run build first`);

const files = (dir, ext) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && ext.test(e.name)).map((e) => path.join(e.parentPath, e.name));

let count = 0, words = "";
const runs = new Map(); // a description's run of words -> the content file it is in
for (const f of files(CONTENT, /\.mdx?$/)) {
  const text = fs.readFileSync(f, "utf8"), name = path.relative(CONTENT, f);
  words += stripDescriptions(text, name).toLowerCase() + "\n";
  for (const d of findDescriptions(text, name)) {
    count++;
    for (const line of d.description.split("\n")) {
      const run = (line.match(/[A-Za-z][A-Za-z ,]*[A-Za-z]/g) ?? []).sort((a, b) => b.length - a.length)[0] ?? "";
      if (run.length >= MIN) runs.set(run.slice(0, 40).trim().toLowerCase(), `${name}, step ${d.step}`);
    }
  }
}
for (const r of runs.keys()) if (words.includes(r)) runs.delete(r);
const any = runs.size ? new RegExp([...runs.keys()].join("|"), "i") : null; // letters, commas and spaces only

const problems = [];
let read = 0;
for (const f of files(DIST, /\.(html|xml|txt|json|js|mjs|css|md|mdx|svg|webmanifest|geojson|map)$/)) {
  const text = fs.readFileSync(f, "latin1"); // what is looked for is ASCII, and this is the quickest to read
  read++;
  const at = path.relative(DIST, f);
  if (text.includes("/*") && COMMENT.test(text)) problems.push(`${at} holds a story step's description comment`);
  const m = any?.exec(text);
  if (m) problems.push(`${at} has "${m[0]}", from the description at ${runs.get(m[0].toLowerCase())}`);
}
if (problems.length) {
  console.error(`story-descriptions-built-test: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`story-descriptions-built-test: ok (${count} descriptions, ${runs.size} runs of words, ${read} files)`);
