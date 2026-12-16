#!/usr/bin/env node
// Pages taken off sf-works.org stay off it: the built site has no page at their address, and no page,
// sitemap or feed in dist/ links to them. A markdown page's source stays under content/ with `status: draft`
// (src/md-pages.mjs); a tool page's module stays under src/pages/ and its address is in HIDDEN_PAGES
// (src/features.mjs). Either way it can still be edited and previewed on staging.
//
//   npm run build && node tests/unpublished-pages-test.mjs [dist]
//
// Bryan, 2026-12-07, on the safer streets white paper's Part 2: "Unpublish part 2. It's not ready to go." And the
// same day: "Please unpublish any part 2 tools also from sf-works." And 2026-12-16, on the speed camera post: "Unpublish
// it. And remove any links from the whitepaper for now."
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.argv[2] ?? path.join(SITE, "dist"));

// Addresses that must not be public, each with the content file that holds its source.
const UNPUBLISHED = [
  { address: "/transportation/safer-streets-whitepaper/part-2", source: "content/transportation/safer-streets-whitepaper/part-2.mdx" },
  // Part 2's tools: Stacking Fixes for SF Crashes (with its tools-by-source table) and the through streets map.
  { address: "/transportation/fix-explorer", source: "src/pages/transportation-fix-explorer.mjs" },
  { address: "/transportation/through-streets", source: "src/pages/transportation-through-streets.mjs" },
  { address: "/transportation/speed-cameras", source: "content/transportation/speed-cameras/page.mdx" },
];
const { HIDDEN_PAGES } = await import(path.join(SITE, "src", "features.mjs"));

assert.ok(fs.existsSync(path.join(DIST, "index.html")), `no built site at ${DIST}: run npm run build first`);

function* files(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.(html|xml|txt|json)$/.test(e.name)) yield p;
  }
}

const problems = [];
for (const { address, source } of UNPUBLISHED) {
  // The source is kept, as a draft, so the board can keep editing it.
  const src = path.join(SITE, source);
  assert.ok(fs.existsSync(src), `${source} is gone: keep it, as a draft`);
  if (source.startsWith("content/")) {
    const front = fs.readFileSync(src, "utf8").match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
    if (!/^status:\s*draft\s*$/m.test(front)) problems.push(`${source} should say status: draft`);
  } else if (!HIDDEN_PAGES.includes(address)) problems.push(`${address} should be in HIDDEN_PAGES (src/features.mjs)`);

  const rel = address.replace(/^\//, "");
  for (const out of [path.join(DIST, rel), path.join(DIST, `${rel}.html`)]) {
    if (fs.existsSync(out)) problems.push(`${address} is built: ${path.relative(DIST, out)}`);
  }
  // A link to it, relative to the site or absolute, with or without a trailing slash, .html, query or anchor.
  const esc = address.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const link = new RegExp(`(?:https?://(?:www\\.)?sf-works\\.org)?${esc}(?:/|\\.html|\\.mdx?)?(?=["'<\\s?#)]|$)`, "m");
  // And a relative link from a page in the same folder, href="part-2" or href="./part-2/".
  const base = path.posix.basename(address).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const relLink = new RegExp(`href=["'](?:\\./)?${base}(?:/|\\.html|\\.mdx?)?["'#?]`);
  const folder = path.join(DIST, path.posix.dirname(rel));
  for (const f of files(DIST)) {
    const text = fs.readFileSync(f, "utf8");
    if (link.test(text) || (f.startsWith(folder + path.sep) && relLink.test(text))) problems.push(`${path.relative(DIST, f)} links to ${address}`);
  }
}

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
console.log(`unpublished-pages-test: ${UNPUBLISHED.length} address(es) absent from ${path.relative(process.cwd(), DIST) || DIST}`);
