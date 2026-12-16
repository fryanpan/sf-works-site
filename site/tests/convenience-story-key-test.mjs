// The convenience story's key on a wide screen sits in the left panel, under the title, and the one map and the grid of
// small maps fill the right side, clear of it (Bryan, 2026-12-09: "put the title, and the legend, and then space, and
// then cards on the left panel and then do a grid that takes up all of the right side").
//
// Run: node tests/convenience-story-key-test.mjs
import * as story from "../src/convenience-map/story.mjs";
const { STORY_HEAD } = story;

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; console.error("FAIL", msg); } };
const wide = (STORY_HEAD.split("@media (min-width: 761px) {")[1] || "").split("@media")[0];
const px = (re) => Number((re.exec(wide) || [])[1]);
const keyLeft = px(/html\.cm-story \.keys \{[^}]*\bleft: (\d+)px;/), keyWide = px(/html\.cm-story \.keys \{[^}]*\bwidth: (\d+)px;/);
const titleLeft = px(/html\.cm-story \.stage-head \{[^}]*\bleft: (\d+)px;/);
// the maps' left edge: a fixed inset, or --cm-side with its fallback (the story widens it to clear its words box, never
// narrower than the fallback; src/convenience-map/story.mjs)
const mapsLeft = px(/\.app\.multi \.stage-body \{[^}]*inset: 0 0 0 (?:var\(--cm-side, )?(\d+)px\)?;/);
check(/html\.cm-story \.keys \{[^}]*top: calc\(var\(--cm-head-h[^}]*right: auto;/.test(wide), "the key sits under the title, at the left");
check(keyLeft === titleLeft, `the key lines up with the title (${keyLeft}, ${titleLeft})`);
check(mapsLeft >= keyLeft + keyWide, `the maps start right of the key (${mapsLeft}, ${keyLeft + keyWide})`);
// and the story's script, where it moves that edge for its words box, keeps it at least that far right
const sides = Object.values(story).filter((v) => typeof v === "string" && v.includes('"--cm-side"')).join("\n");
check(!sides || new RegExp(`"--cm-side", \\(phone \\? ${mapsLeft} : Math\\.max\\(${mapsLeft}, `).test(sides), `the story never starts the maps left of ${mapsLeft}px`);
check(!/#multi \{[^}]*padding-top/.test(wide), "the grid keeps no empty band at its top for the key");
// Each rule above has to win: no later rule for a wide screen puts the key back at the right.
check(!/html\.cm-story \.keys \{[^}]*right: \d/.test(STORY_HEAD.split("@media (min-width: 761px) {").slice(1).join("")), "nothing after it moves the key to the right");
if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("convenience-story-key: the key is in the left panel, clear of the maps");
