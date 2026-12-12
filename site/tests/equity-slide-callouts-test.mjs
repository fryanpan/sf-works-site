#!/usr/bin/env node
// Card 4 of the transit story ("SFMTA's Equity Analysis") labels slide 9's Frequent rows with how many lines each side
// holds (Bryan, 2026-12-11, thread kkkob8c2w96u: "I expected prominent callouts showing that equity routes = ... and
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
assert.deepEqual(labels, ["10 bus lines", "1 bus line (the 28)"], "card 4's [2] step labels the Frequent equity and non-equity rows");
console.log("equity slide callouts: ok");
