// Which copy of the Muni standing-room data a page reads: the live one (site/data), which the daily refresh rebuilds, or
// the white paper's (site/data/stories/crowding), which stays put.
//
// The white paper's crowding story (<MapStory map="crowding">, content/transportation/safer-streets-whitepaper/part-1/
// transit.mdx) types its figures into its words: "81% of the Outer Richmond's transit commuters". The daily refresh
// moves those figures, so the story's map draws the copy its words were written from, with that copy's dates in its
// caption. The Muni dashboard and the explorable map read the live files.
//
// To move the story to newer data: copy muni-crowded-commutes.json, muni-rider-flows.json, muni-school-flows.json and
// muni-peak.json from site/data into site/data/stories/crowding, all four together, then edit the words until
// tests/muni-crowded-trips-test.mjs passes.

import nodePath from "node:path";

const LIVE = nodePath.join(import.meta.dirname, "..", "data");
const STORY = nodePath.join(LIVE, "stories", "crowding");
let dir = LIVE;

/** Where to read one of the four files from now. Call it at read time; a path kept in a constant is always live. */
export const dataPath = (name) => nodePath.join(dir, name);

/** Runs `fn`, which must be synchronous, with the four files read from the story's copy. */
export function withStoryData(fn) {
  const was = dir;
  dir = STORY;
  try { return fn(); } finally { dir = was; }
}
