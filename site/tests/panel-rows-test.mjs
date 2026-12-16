// The side-street traffic map's layer rows line up. Bryan, 2026-12-13, on the panel: "alignment is a mess -- what you
// should do is right align all counts. Put the (i) right beside the text" and "Don't make some items bold (e.g. actual
// counts) and some not bold. Just let them be. There's no information conveyed by emphasis", after "you made Speed hump
// Requests go onto two lines unnecessarily". And "For all issues I find, please make sure we have automated tests."
//
// Checks the page as tools/street-safety/side-street-traffic.py writes it:
//   1. Every tree row is label, then the (i) if any, then the count, in one .rw wrapper, so the (i) follows the text.
//   2. The count is pushed right (margin-left: auto) and rows never wrap.
//   3. No tree row is bold or uppercase, and the accordion's bold summary style doesn't reach the tree's summaries.
//   4. Parent rows have no native disclosure marker eating their width, so their counts share the leaves' column.
// Before the fix, check 1 failed: the (i) sat after the count, at the row's far right.
//
// Run: node tests/panel-rows-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SITE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = fs.readFileSync(path.join(SITE, "data", "side-street-traffic", "page.html"), "utf8");

const tree = html.match(/function treeHtml\(nodes, d\) \{[\s\S]*?\n  \}/);
assert.ok(tree, "treeHtml() not found");
assert.match(tree[0], /'<span class="rw"><label>[^\n]*n\.label \+ "<\/label>" \+ \(n\.ib \|\| ""\) \+ '<span class="n"/,
  "a tree row isn't label, then (i), then count");

const css = html.match(/<style>[\s\S]*?<\/style>/g).join("\n");
assert.match(css, /\.rw \{[^}]*display: inline-flex;[^}]*width: 100%;[^}]*white-space: nowrap;/, "rows can wrap or don't fill the panel");
assert.match(css, /\.rw \.n \{[^}]*margin-left: auto;/, "counts aren't right-aligned");
assert.match(css, /\.acc summary\.frow \{[^}]*font: inherit;/, "the accordion's bold summary style reaches the tree's rows");
assert.doesNotMatch(css, /\.frow[^{]*\{[^}]*(font-weight: *[6-9]00|text-transform: *uppercase)/, "a tree row is bold or uppercase");
assert.match(css, /summary\.frow \{[^}]*list-style: none;/, "parent rows keep the native marker, so their counts sit off the column");
assert.match(css, /summary\.frow::-webkit-details-marker \{ display: none; \}/, "Safari's marker still takes width on parent rows");

console.log("ok: panel rows line up");
