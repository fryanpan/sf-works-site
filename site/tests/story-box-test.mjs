// Where a scroll story's words box sits, per step (src/safety-map/frame-story.mjs BOXES, boxOf and boxPad, and the
// board's copy in content/transportation/safer-streets-whitepaper/components/map-story.mjs). Bryan, 2026-12-07, on the
// transit story: "probably better layout to put these boxes up top, or move them around to highlight what we're
// talking about".
//
//   - a step's "box" is the story's, not the map's: boxOf takes it out of the state the map gets, and an unknown or
//     missing box is the middle of the left, today's place;
//   - a step naming a box that isn't one of the five stops the build, naming the page;
//   - on a wide screen the camera padding keeps clear of the box wherever it sits: the middle of the left takes the left
//     side, a corner takes its side or its edge, whichever leaves the map the bigger square;
//   - the board's MapStory carries the same boxOf and boxPad, word for word, puts its box in each step's corner, strips
//     the box from what it sends the map and sends the box's place as `cover`; the site's glue does the same;
//   - both renderers' wide-screen CSS has the four corners, and the site's sits in a wide-screen rule so a phone keeps
//     its box at the foot;
//   - the crowding map moves its key and title off a box at the top.
//
// Run: node tests/story-box-test.mjs

import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
import { BOXES, boxOf, boxPad, wordedStep, stepScroll, frameStoryGlue, FRAME_STORY_CSS } from "../src/safety-map/frame-story.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";
import { CROWDED_TRIPS_SCRIPT, CROWDED_TRIPS_CSS } from "../src/muni-crowded-trips.mjs";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

// boxOf
check(BOXES.join() === "middle-left,top-left,top-right,bottom-left,bottom-right", `five places (${BOXES})`);
const a = boxOf({ layer: "dest", district: 11, box: "top-left" });
check(a.box === "top-left" && !("box" in a.state) && a.state.layer === "dest" && a.state.district === 11, "boxOf takes the box out of the map's state");
check(boxOf({ layer: "areas" }).box === "middle-left" && boxOf({ box: "centre" }).box === "middle-left", "no box, or an unknown one, is the middle of the left");

// a bad box stops the build
let threw = "";
try { parseSteps('<MapStep state={{"layer": "areas", "box": "top-middle"}}>\nWords.\n</MapStep>', "page.mdx"); } catch (e) { threw = e.message; }
check(/page\.mdx/.test(threw) && /top-middle/.test(threw), `a step naming an unknown box stops the build (${threw})`);
check(parseSteps('<MapStep state={{"layer": "areas", "box": "bottom-right"}}>\nWords.\n</MapStep>', "page.mdx")[0].state.box === "bottom-right", "a step naming a known box parses");

// boxPad, on a 1366 by 768 screen with a 340 by 200 box
const W = 1366, H = 768, base = { top: 80, right: 24, bottom: 30, left: 24 }, gap = 30;
const card = (box) => {
  const x = box.includes("right") ? W - 16 - 340 : 16, y = box.startsWith("top") ? 16 : box.startsWith("bottom") ? H - 16 - 200 : (H - 200) / 2;
  return { left: x, top: y, right: x + 340, bottom: y + 200 };
};
const room = (p) => Math.min(W - p.left - p.right, H - p.top - p.bottom);
const mid = boxPad("middle-left", W, H, card("middle-left"), base, gap);
check(mid.left === 386 && mid.top === 80 && mid.right === 24, `the middle of the left takes the left side (${JSON.stringify(mid)})`);
const tr = boxPad("top-right", W, H, card("top-right"), base, gap);
check(tr.right === 16 + 340 + gap && tr.left === 24, `a box at the top right takes the right side on a wide screen (${JSON.stringify(tr)})`);
for (const b of BOXES) {
  const p = boxPad(b, W, H, card(b), base, gap), c = card(b);
  // the box is outside the padded area: the padded area and the box don't overlap
  const area = { left: p.left, top: p.top, right: W - p.right, bottom: H - p.bottom };
  const overlap = area.left < c.right && c.left < area.right && area.top < c.bottom && c.top < area.bottom;
  check(!overlap && room(p) > 300, `${b}: the camera's area keeps clear of the box (${JSON.stringify(p)})`);
}
// a short, wide map: a corner box takes its edge if that leaves the bigger square
const flat = boxPad("top-left", 900, 1200, { left: 16, top: 16, right: 356, bottom: 120 }, base, gap);
check(flat.top === 150 && flat.left === 24, `a short box at the top left of a tall map takes the top (${JSON.stringify(flat)})`);
const side = boxPad("bottom-left", 900, 700, { left: 16, top: 400, right: 356, bottom: 684 }, base, gap);
check(side.left === 386 && side.bottom === 30, `a tall box at the bottom left takes the left side (${JSON.stringify(side)})`);

// the site's glue
const glue = frameStoryGlue({ story: "x", stage: ".s", src: "data-frame", title: "t", state: "s", ready: "r", idle: "i" });
check(glue.includes(boxPad.toString()) && glue.includes(boxOf.toString()), "the site's glue runs the same boxOf and boxPad");
// Previous and Next skip a wordless step (Bryan, 2026-12-08: the card after one "never appears"), on the site and the board.
const W5 = [true, true, false, true, false];
check(wordedStep(W5, 1, 1) === 3 && wordedStep(W5, 3, -1) === 1 && wordedStep(W5, 3, 1) === -1 && wordedStep(W5, 0, -1) === -1, "wordedStep goes to the nearest step with words and passes over a wordless one");
check(glue.includes(wordedStep.toString()) && /go\(wordedStep\(worded/.test(glue), "the site's glue's Previous and Next go through wordedStep");
check(/cover: phone\(\) \? null : cover\(\)/.test(glue) && /boxOf\(JSON\.parse\(steps\[i\]\.getAttribute\("data-state"\)\)\)\.state/.test(glue), "the site's glue strips the box from the map's state and sends the box's place");
check(/place\(i\);\s*send\(i, 1400\)/.test(glue), "the site's glue moves the box before the map flies");
check(/texts\[0\]\.classList\.add\("is-on"\);[^\n]*\n\s*place\(0\);/.test(glue), "the site's glue places the first step's box before the map's first view");
const wide = /@media \(min-width: 761px\) \{([\s\S]*?)\n\}/.exec(FRAME_STORY_CSS)?.[1] || "";
check(["top-left", "top-right", "bottom-left", "bottom-right"].every((b) => wide.includes(`.fs-words.at-${b}`)), "the site's four corners sit in a wide-screen rule, so a phone keeps its box at the foot");

// the board's copy
const board = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/components/map-story.mjs"), "utf8");
check(glue.includes(stepScroll.toString()) && board.includes(stepScroll.toString().replace(/^export /, "")), "the site and the board scroll from step to step by the same stepScroll");
check(board.includes(wordedStep.toString()) && /go\(wordedStep\(worded/.test(board), "the board's MapStory carries the same wordedStep, and its Previous and Next go through it");
check(board.includes(boxPad.toString()) && board.includes(boxOf.toString()) && JSON.stringify(JSON.parse(/const BOXES = (\[.*?\]);/.exec(board)?.[1] || "[]")) === JSON.stringify(BOXES), "the board's MapStory carries the same BOXES, boxOf and boxPad");
check(/cover: narrow\(\) \? null : cover\(\)/.test(board) && /boxOf\(JSON\.parse\(steps\[i\]\.dataset\.state \|\| '\{\}'\)\)\.state/.test(board), "the board's MapStory strips the box from the map's state and sends the box's place");
check(/place\(i\);\s*send\(i, 1400\)/.test(board), "the board's MapStory moves the box before the map flies");
check(["top-left", "top-right", "bottom-left", "bottom-right"].every((b) => board.includes(`.ms-box.at-${b}`)) && /\.ms\.is-narrow \.ms-box \{[^}]*top: auto; bottom: 12px/.test(board),
  "the board's four corners, with the narrow story's foot rule winning over them");

// the Street Safety story, which has its own script, keeps the box from its map too
const safety = fs.readFileSync(path.join(SITE, "src/safety-map/story.mjs"), "utf8");
check(/var stateOf = function \(el\) \{ var st = JSON\.parse\(el\.getAttribute\("data-state"\)\); delete st\.box;/.test(safety), "the Street Safety story strips the box from its map's state");

// the crowding map keeps its key and title off a box at the top, and lays its key out wide whenever the parent does
check(/phone = !m\.cover && window\.matchMedia/.test(CROWDED_TRIPS_SCRIPT) && /html\.cc-story:not\(\.cc-wide\) \.cct-key/.test(CROWDED_TRIPS_CSS),
  "a frame narrower than 761 px under a story laid out wide (the board's between 640 and 760) keeps its key in the corner");
// the crowding map keeps its key and title off a box at the top
check(/m\.cover/.test(CROWDED_TRIPS_SCRIPT) && /cc-key-low/.test(CROWDED_TRIPS_SCRIPT) && /html\.cc-story\.cc-key-low \.cct-key \{ top: auto; bottom: 12px; \}/.test(CROWDED_TRIPS_CSS),
  "the crowding map drops its key to the bottom right under a box at the top right");

if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
