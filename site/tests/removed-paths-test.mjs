#!/usr/bin/env node
// Unfinished pages and tools stay out of this repo: no tracked file sits at a path they used, and no page, built or in
// the source, is at an address they used, or links to one.
//
//   node tests/removed-paths-test.mjs          # the tracked files and the pages' sources
//   node tests/removed-paths-test.mjs dist     # and a built site: its files and its links
//
// The paths and addresses are hashes (the first 20 hex digits of SHA-256), so this file doesn't list unfinished work.
// A path's hash covers everything under it. To put one back on purpose, delete the hash the failure prints.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SITE = path.resolve(import.meta.dirname, "..");
const ROOT = path.resolve(SITE, "..");
const PATHS = new Set([
  "03b1dc9ab15206feb7ed",
  "094659b8b40b82075d11",
  "09fe156d55df0afd49d0",
  "0c59a4d67f408e718b42",
  "0d8d3db94bbfa221a5f1",
  "108c6654eb1724cd52c2",
  "1398b0f64b5f8c3ab9bb",
  "1c9c72c73b5f6255ed34",
  "1caba50dbd19b0def18c",
  "1f0e593544f9b49557e1",
  "2d0c7f26522e0e8a19f1",
  "2fee04a7d7543ff28bcc",
  "300b10951df3b64e3243",
  "30e862ad4c176d112545",
  "41832fc95dcfe7983a1d",
  "438e1ba204a005c0a0a8",
  "452a365ddbc43d67c894",
  "4a124f656360ef52378a",
  "5748349a5cd43174cdde",
  "67bd37df8b8ac48e812b",
  "6854b7b4c9cf521645cf",
  "6d2ddafc3c2549cdec72",
  "74b5ffc3eb74a14d8025",
  "772511e6357ed01d77cc",
  "843992f2ddc4c1aa0c30",
  "95ff3b081d81ec662e43",
  "98fb0dd7062e6158f4c9",
  "a277fb5e91b2e1b06375",
  "b61fe75604ee231e8f6f",
  "be9a09720316188e725e",
  "c0bc6d2899d9217ee648",
  "c3708ef78508f721c5c5",
  "c66cabced3696df957ec",
  "d1674e9cedefe73695f2",
  "d4ebb6cacf5d5bb5eab7",
  "e3551aca7c9b1f4bbbd2",
  "e36351e2120f7fb1afe1",
  "e483d06fe9baf2b2c0f9",
  "e51ba990c5827e387878",
  "e67fec5f6a7637adaf03",
  "e8a1479fd61680b332a8",
  "ea91792a6b409829ec25",
  "eea3d799e1e0cadbb4ff",
  "f06e5ccf794a1187b300",
  "f5241e02ccfa09ddeebc",
  "f845aeab2f7c366a777c",
  "fe216362891be1e35962",
  "fe715aae086ad9d47cc2",
  "ff7249bb41a7d878f1a8",
]);
const ADDRESSES = new Set([
  "04520642a65cbe4bb7bd",
  "2a0ca12af0e1a8b99e79",
  "52cd8e4910c1db5a51e6",
  "7a25b3cc6b68492ef7ac",
  "a100dd75158fbf0178a3",
  "a176dc33dda70a96235c",
  "acaac8497c0ce61dbff2",
  "cebe868a7940c9aa3874",
  "d3dcaf4bfff4f32462fd",
  "dfce9667663ba4a8ee97",
  "e384781c04743f5d8bcf",
  "fadc9bb1362025f7d708",
  "fe47a1076cb65e01cba2",
]);

const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 20);
// The hash of `p`, or of a folder above it, that is in `set`, or undefined.
const hit = (p, set) => {
  const parts = p.split("/");
  for (let i = parts.length; i > 0; i--) { const x = hash(parts.slice(0, i).join("/")); if (set.has(x)) return x; }
};
const address = (a) => hit(a.replace(/^https?:\/\/(?:www\.)?sf-works\.org/, "").replace(/[?#].*$/, "").replace(/(?:\/index)?\.(?:html|mdx?)$/, "").replace(/\/+$/, ""), ADDRESSES);

const problems = [];
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 }).split("\0").filter((f) => f && fs.existsSync(path.join(ROOT, f)));
assert.ok(tracked.length > 1000, `git lists only ${tracked.length} files`);
for (const f of tracked) {
  const x = hit(f, PATHS);
  if (x) problems.push(`${f}: an unfinished file is back (${x})`);
  if (f.startsWith("site/content/")) { const y = address(f.slice("site/content".length)); if (y) problems.push(`${f}: an unfinished page's text is back (${y})`); }
  if (/^site\/src\/pages\/[^/]+\.mjs$/.test(f)) {
    const at = /^export const path = ["'`]([^"'`]+)["'`]/m.exec(fs.readFileSync(path.join(ROOT, f), "utf8"));
    const y = at && address(at[1]);
    if (y) problems.push(`${f}: an unfinished page is back at ${at[1]} (${y})`);
  }
}

let built = 0;
if (process.argv[2]) {
  const DIST = path.resolve(process.argv[2]);
  assert.ok(fs.existsSync(path.join(DIST, "index.html")), `no built site at ${DIST}: run npm run build first`);
  for (const e of fs.readdirSync(DIST, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const full = path.join(e.parentPath, e.name), f = path.relative(DIST, full);
    built++;
    const x = address("/" + f);
    if (x) problems.push(`dist/${f}: an unfinished page is built (${x})`);
    if (!/\.(html|xml|txt)$/.test(f)) continue;
    const text = fs.readFileSync(full, "utf8");
    const at = new URL("/" + f, "https://sf-works.org");
    for (const m of text.matchAll(/(?:href|src|data-src|value)=["']([^"'\s]+)["']|<loc>([^<]+)<\/loc>/g)) {
      let u;
      try { u = new URL((m[1] ?? m[2]).replace(/&amp;/g, "&"), at); } catch { continue; }
      if (!/^(www\.)?sf-works\.org$/.test(u.hostname)) continue;
      const y = address(u.pathname);
      if (y) problems.push(`dist/${f} links to ${u.pathname}, an unfinished page (${y})`);
    }
  }
}
const shown = problems.slice(0, 40);
assert.deepEqual(shown, [], `unfinished pages or tools are in the public repo (${problems.length}):\n  ${shown.join("\n  ")}`);
console.log(`removed-paths-test: none of ${PATHS.size} paths or ${ADDRESSES.size} addresses is back (${tracked.length} files${built ? `, ${built} built` : ""})`);
