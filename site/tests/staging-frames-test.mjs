#!/usr/bin/env node
// Staging inside the board writes each figure into its frame, since the board's sandbox refuses a framed address: the
// survey chart was a blank box (Bryan, 2026-12-11). sf-works.org, with no base path, frames the address as before.
import assert from "node:assert/strict";
import { inlineFrames } from "../scripts/site-files.mjs";

const frame = '<iframe class="md-embed" src="/x/embed/figures/survey-tree/?block=survey-tree" data-block="survey-tree" style="height:480px"></iframe>';
assert.equal(inlineFrames(frame, ""), frame, "no base path: unchanged");
const out = inlineFrames(frame, "/x");
assert.match(out, /^<iframe class="md-embed" srcdoc="[^"<]{500,}" data-block="survey-tree" style="height:480px"><\/iframe>$/, "staging: the figure is in the frame, fully escaped");
assert.match(out, /Low traffic stress/, "and it is the survey chart");
assert.doesNotMatch(out, /location\.search/, "with its address read replaced");
console.log("staging-frames-test: ok");
