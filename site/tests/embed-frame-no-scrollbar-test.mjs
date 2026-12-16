#!/usr/bin/env node
// A doc's figure frame (::scratch{block=...}) never shows its own scrollbar: the frame takes the height its page
// posts, and a page a few pixels taller than that posted height drew a second scrollbar inside the article.
// Bryan, 2026-12-14, on the 1.3 bike comfort chart: "There's an extra scrollbar on the chart just below here?"
//
//   node site/tests/embed-frame-no-scrollbar-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const src = fs.readFileSync(path.join(ROOT, "site", "src", "md-components.mjs"), "utf8");
const frames = src.match(/<iframe class="\$\{cls\}"[^\n]*?<\/iframe>/g) || [];
assert.ok(frames.length >= 2, "found the ::scratch frame templates");
for (const f of frames) assert.match(f, /scrolling="no"/, `figure frame without scrolling="no": ${f}`);

const page = fs.readFileSync(path.join(ROOT, "site", "data", "embeds", "bike-comfort-types.html"), "utf8");
assert.match(page, /html,body\{overflow:hidden\}/, "bike-comfort-types hides its own overflow");
console.log(`embed-frame-no-scrollbar: ok (${frames.length} frame templates)`);
