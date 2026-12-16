#!/usr/bin/env node
// Part 1.6's injury map story has exactly the six steps in Bryan's story step-text doc. Bryan, 2026-12-14, on Review 4:
// "I thought I'd asked to remove a couple of these story steps like drivers not yielding. Didn't need so much
// contents. Was overwhelming". The page had kept a "Drivers Not Yielding" step his doc had cut.
// "For all issues I find, please make sure we have automated tests" (2026-12-06).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const file = path.join(import.meta.dirname, "..", "content", "transportation", "safer-streets-whitepaper", "part-1", "injuries.mdx");
const src = fs.readFileSync(file, "utf8");
const story = src.slice(src.indexOf("<MapStory"), src.indexOf("</MapStory>"));
const titles = [...story.matchAll(/<MapStep[^\n]*>\s*\n\s*\*\*([^*]+)\*\*/g)].map((m) => m[1].trim());
assert.deepEqual(
  titles,
  ["Every Person Injured Since 2021", "Crash Details", "Top Causes of Severe Injuries and Death", "Pedestrian Violations", "Unsafe Speed", "Running Red Lights"],
  "the injury story's steps match Bryan's step-text doc, in order",
);
assert.ok(!/not-yielding-in-crosswalk|Not Yielding/i.test(story), "the Drivers Not Yielding step stays cut");
console.log("injury-story-steps-test: ok");
