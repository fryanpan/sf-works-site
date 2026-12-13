#!/usr/bin/env node
// Card 4 of the transit story ("SFMTA's Equity Analysis") labels slide 9's Frequent rows with how many lines each side
// holds (Bryan, 2026-12-11: "I expected prominent callouts showing that equity routes = ... and
// non-equity = 1"). Counts from SFMTA, Muni Service Equity Strategy Update FY 26-27 & FY 27-28, Figure 2, printed p. 9:
// of the 11 Frequent lines, 10 are Muni Equity Routes and one, the 28 19th Ave, is not.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";

const src = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/transit.mdx"), "utf8");
const step = src.split(/\n(?=<MapStep )/).find((b) => b.includes("**SFMTA's Equity Analysis**"));
assert.ok(step, "card 4 is in transit.mdx");
const states = JSON.parse(step.match(/states=\{(\{.*?\})\}>/s)[1]);
const labels = (states["2"].slide.marks || []).map((m) => m[4]).filter(Boolean);
assert.deepEqual(labels, ["10 bus lines", "1 bus line: the 28"], "card 4's [2] step labels the Frequent equity and non-equity rows");
// The labels cover none of the slide's numbers (Bryan, 2026-12-11: they sat over the Frequent rows'
// 7% and 13%). On slide 9 the table's first column runs from 41.8% to 71.1% of the slide's width and the percent column
// from 71.1% to 92.2% (measured at 1366 wide: slide x 473 to 1324, columns 829 / 1078 / 1258). So each labelled mark
// stays in the first column, and its label sits off the slide, beside, above or below it, with a leader line to its
// row: never a numbered key (Bryan, 2026-12-12: "Don't use redundant visual symbology and keep it minimal but clear").
// story-slide-test and story-steps-clear-browser-test check where the labels land.
const PCT_COL = [71.1, 92.2];
for (const m of states["2"].slide.marks) {
  assert.ok(m[0] + m[2] <= PCT_COL[0] + 0.15, `mark "${m[4]}" ends at ${m[0] + m[2]}%, inside the first column, clear of the percent column`);
  assert.notEqual(m[5], "key", `mark "${m[4]}" labels its row with a leader line, not a numbered key`);
}
console.log("equity slide callouts: ok");
