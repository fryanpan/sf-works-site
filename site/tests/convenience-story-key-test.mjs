// The convenience story's key sits top right on desktop, over the one map and above the grid of small maps, which start
// below it (Bryan, 2026-12-08: "Move the legend to the top right, above the maps on desktop").
//
// Run: node tests/convenience-story-key-test.mjs
import { STORY_HEAD } from "../src/convenience-map/story.mjs";

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; console.error("FAIL", msg); } };
const desktop = STORY_HEAD.split("@media (max-width: 760px)")[0];
check(/html\.cm-story \.keys \{[^}]*top: 12px;[^}]*right: 12px;/.test(desktop), "the key is pinned top right");
check(!/\.app\.multi \.keys \{[^}]*bottom:/.test(desktop), "the grid view doesn't move the key to the bottom on desktop");
check(/\.app\.multi #multi \{ padding-top: max\(4px, calc\(var\(--cm-key-h/.test(desktop), "the grid's small maps start below the key");
check(/setProperty\("--cm-key-h", k\.offsetHeight/.test(STORY_HEAD), "a script keeps --cm-key-h at the key's height");
console.log(fail ? `${fail} failed` : "ok: convenience story key top right, grid below it");
process.exit(fail ? 1 : 0);
