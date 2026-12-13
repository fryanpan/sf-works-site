// Every scroll story changes its map once a step's whole words box is on screen, not when the box first shows
// (Bryan, 2026-12-12, on Part 1.8: "Please update all stories so that the keyframe visually on the story transitions
// as the text box at that key frame is fully visible, not when it first starts being visible").
//
// The stories whose words scroll over their map (flow-story.mjs: comfort, transit, convenience, the street-safety
// frame Part 1.8 uses) are held to it in a browser by story-steps-clear-browser-test.mjs. This holds the stories whose
// step cards sit in tall steps beside a sticky map (the inline Street Safety, Muni and side-street traffic stories) to
// the same rule: none uses Scrollama's "step's top crosses the screen's middle" trigger any more, each runs
// sfWholeStep (src/story-whole-box.mjs), and sfWholeStep picks the last step whose card is wholly on screen.
//
// Run: node tests/story-whole-box-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { SITE } from "../scripts/lib/repo.mjs";
import { WHOLE_BOX_JS } from "../src/story-whole-box.mjs";

// 1. No story steps on Scrollama's trigger; the three that did run sfWholeStep.
const hits = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  const f = path.join(d, e.name);
  if (e.isDirectory()) walk(f); else if (/\.(mjs|js)$/.test(e.name) && /onStepEnter/.test(fs.readFileSync(f, "utf8"))) hits.push(path.relative(SITE, f));
} };
["src", "content"].forEach((d) => walk(path.join(SITE, d)));
assert.deepEqual(hits, [], `no story steps when a step's top crosses the screen (Scrollama's onStepEnter): ${hits.join(", ")}`);
for (const f of ["src/safety-map/story.mjs", "src/muni-story.mjs", "src/traffic-map/story.mjs"]) {
  const t = fs.readFileSync(path.join(SITE, f), "utf8");
  assert.ok(t.includes("WHOLE_BOX_JS") && t.includes("sfWholeStep"), `${f} carries the whole-box rule and runs it`);
}

// 2. sfWholeStep, run over stand-in steps on an 800 px screen: each card is 200 px tall, its top at `tops[i]`.
const H = 800, tops = [0, 0, 0];
let onScroll = null, frame = null;
const win = { innerHeight: H, addEventListener: (k, f) => { if (k === "scroll") onScroll = f; }, requestAnimationFrame: (f) => { frame = f; return 1; } };
win.window = win;
const steps = tops.map((_, i) => ({ querySelector: () => ({ getBoundingClientRect: () => ({ top: tops[i], bottom: tops[i] + 200, height: 200 }) }) }));
vm.runInNewContext(WHOLE_BOX_JS.replace(/<\/?script>/g, ""), win);
const went = [];
const at = (t) => { t.forEach((v, i) => { tops[i] = v; }); onScroll(); frame(); return went.at(-1); };
tops.splice(0, 3, 900, 1900, 2900);                      // the story still below the screen
win.sfWholeStep(steps, (i) => went.push(i));
assert.deepEqual(went, [], "before any card is whole, no step is called");
assert.equal(at([700, 1700, 2700]), undefined, "the first card half on screen: still nothing");
assert.equal(at([590, 1590, 2590]), 0, "the first card wholly on screen: step 1");
assert.equal(at([-300, 700, 1700]), 0, "the second card half on screen: still step 1");
assert.equal(at([-400, 599, 1599]), 1, "the second card wholly on screen (its foot at 799): step 2");
assert.equal(at([-300, 700, 1700]), 0, "scrolled back so the second card is half out: step 1 again");
console.log("story-whole-box: ok");
