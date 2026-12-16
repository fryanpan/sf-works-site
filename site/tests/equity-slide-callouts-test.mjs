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
// Bryan cut the step's [2] from his story page on 2026-12-14, and with it the two labelled rows. Labels drawn on a slide
// still follow the rule below (story-slide-test.mjs 3g holds the component); on this step, any labelled mark that comes
// back must keep to the first column.
const marks = Object.values(states).flatMap((st) => st.slide?.marks || []);
assert.ok(!Object.keys(states).some((k) => parseFloat(k) >= 2), `card 4 has no state from [2] on (${Object.keys(states)})`);
const PCT_COL = [71.1, 92.2];
for (const m of marks.filter((x) => x[4])) {
  assert.ok(m[0] + m[2] <= PCT_COL[0] + 0.15, `mark "${m[4]}" ends at ${m[0] + m[2]}%, inside the first column, clear of the percent column`);
  assert.notEqual(m[5], "key", `mark "${m[4]}" asks for no numbered key: its label is drawn clear of the slide with a line to its row`);
}
console.log("equity slide callouts: ok");
