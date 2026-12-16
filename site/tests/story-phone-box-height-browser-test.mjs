// On a phone no story text box covers more than a third of the screen (Bryan, 2026-12-14: "we want to keep the text
// boxes relatively small so that they don't cover very much of the screen. And on mobile, let's triage and be open to
// splitting up text boxes at the paragraphs when needed"). flow-story.mjs splits a taller box at its paragraph breaks
// (phoneSplit), each paragraph whole.
//
// In Chromium against the live staging site, at 390x844 and 390x667, on each Part 1 page with a story: every text box
// is at most a third of the screen's height (4 px of slack), and lists the boxes that were split.
//
// Run: node tests/story-phone-box-height-browser-test.mjs [base], base defaulting to http://127.0.0.1:8765 (or
// STORY_BASE). Needs Playwright's Chromium.

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const PAGES = ["comfort", "convenience", "transit", "injuries", "through-traffic"];
const SIZES = [[390, 844], [390, 667]];

const browser = await chromium.launch();
let fail = 0, seen = 0;
const split = new Set();
for (const [W, H] of SIZES) for (const page of PAGES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  try {
    await p.goto(`${BASE}/transportation/safer-streets-whitepaper/part-1/${page}/`, { waitUntil: "load", timeout: 120000 });
    await p.waitForFunction(() => document.querySelector(".fl-on .fl-panel"), null, { timeout: 20000 });
  } catch (e) { fail++; console.log(`FAIL ${page} ${W}x${H}: ${e.message.split("\n")[0]}`); await p.close(); continue; }
  const rows = await p.evaluate(() => [...document.querySelectorAll(".fl-on")].flatMap((st, s) => [...st.querySelectorAll(".fl-panel")].map((e, i) => ({
    s, i, h: e.getBoundingClientRect().height, paras: e.children.length, split: e.hasAttribute("data-split"), words: e.textContent.replace(/\s+/g, " ").trim().slice(0, 60) }))));
  for (const r of rows) {
    seen++;
    if (r.split) split.add(`${page} story ${r.s}: "${r.words}"`);
    const bad = r.h > H / 3 + 4;
    if (bad) fail++;
    if (bad) console.log(`FAIL ${page} story ${r.s} box ${r.i} ${W}x${H}: ${Math.round(r.h)} px tall, over a third of ${H} (${Math.round(H / 3)} px), ${r.paras} paragraph${r.paras === 1 ? "" : "s"}: "${r.words}"`);
  }
  await p.close();
}
await browser.close();
console.log(`\n${seen} boxes checked; ${fail} over a third of the screen`);
if (split.size) { console.log("split at paragraph breaks:"); [...split].forEach((x) => console.log("  " + x)); }
if (!seen) { console.log("FAIL no box found"); process.exit(1); }
process.exit(fail ? 1 : 0);
