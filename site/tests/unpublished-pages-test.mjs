#!/usr/bin/env node
// A page taken off sf-works.org stays off it: the built site sends its address to the front page, and nothing in dist/
// links to it. (removed-paths-test.mjs checks the pages whose files left this repo.)
//
//   npm run build && node tests/unpublished-pages-test.mjs [dist]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.argv[2] ?? path.join(SITE, "dist"));

assert.ok(fs.existsSync(path.join(DIST, "index.html")), `no built site at ${DIST}: run npm run build first`);

function* files(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.(html|xml|txt|json)$/.test(e.name)) yield p;
  }
}

const problems = [];

// The Mobility index, /transportation, sends the reader to the front page, and nothing links to it or lists it. The
// pages under it stay. Bryan, 2026-12-09: "we don't need a nested Mobility page yet -- unpublish that one."
const index = path.join(DIST, "transportation", "index.html");
if (!fs.existsSync(index) || !/http-equiv="refresh" content="0; url=\/"/.test(fs.readFileSync(index, "utf8"))) problems.push("/transportation should redirect to /");
const toIndex = /(?:href|value)=["'](?:https?:\/\/(?:www\.)?sf-works\.org)?\/transportation\/?(?:[?#][^"']*)?["']|<loc>[^<]*\/transportation\/?<\/loc>/;
for (const f of files(DIST)) {
  const hit = fs.readFileSync(f, "utf8").match(toIndex);
  if (hit) problems.push(`${path.relative(DIST, f)} links to /transportation: ${hit[0]}`);
}
assert.deepEqual(problems, [], `unpublished pages reached the built site:\n  ${problems.join("\n  ")}`);
console.log(`unpublished-pages-test: /transportation opens the front page in ${path.relative(process.cwd(), DIST) || DIST}`);
