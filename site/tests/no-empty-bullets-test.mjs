#!/usr/bin/env node
// No whitepaper page has an empty bullet: a list item with no text renders as a stray dot above its sub-bullets.
// Bryan, 2026-12-14, on 1.2's Key Asks: "Uh, there's an extra bullet here?"
//
//   node site/tests/no-empty-bullets-test.mjs
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const dir = path.join(ROOT, "site", "content", "transportation", "safer-streets-whitepaper");
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.mdx?$/.test(e.name)) files.push(p);
  }
})(dir);
const bad = [];
for (const f of files) {
  let fence = false;
  fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
    if (/^\s*(>\s*)*```/.test(line)) fence = !fence;
    if (!fence && /^\s*(>\s*)*[-*+]\s*$/.test(line)) bad.push(`${path.relative(ROOT, f)}:${i + 1}`);
  });
}
if (bad.length) { console.error(`FAIL empty bullet(s):\n  ${bad.join("\n  ")}`); process.exit(1); }
console.log(`no-empty-bullets: ok (${files.length} files)`);
