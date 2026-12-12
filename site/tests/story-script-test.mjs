// scripts/story-script.mjs: a map story's script read into the article's <MapStory> block, and the two compared.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ARTICLES, parseArticle, buildBlock, scriptCards, diffCards } from "../scripts/story-script.mjs";

const TOOL = path.resolve(import.meta.dirname, "../scripts/story-script.mjs");

// The article's block writes back exactly as it was read, so a rewrite changes only what the script changed.
const article = fs.readFileSync(ARTICLES.comfort, "utf8"), parsed = parseArticle(article);
assert.equal(buildBlock(parsed.open, parsed.cards), parsed.block, "the comfort article's block round-trips");
assert.ok(parsed.cards.length >= 7);

// The structured form: typed map lines, timed steps, an Ask line kept apart from the words.
const structured = `
<StoryCard n="6" title="Intro to Biking Comfort Map">
Map: bike; streets; whole city
1.1: callout JFK Promenade
1.2: callout Slow Sanchez
1.3 (3s): callout Portola painted lane

Switching from walking to biking, most of the city feels unsafe to bike in for most people.
</StoryCard>
<StoryCard n="7" title="All Ages and Abilities">
Map: bike; streets; only 70%+ comfortable; callout JFK Promenade
2: callout Valencia
Ask: a photo for Sunset Dunes

If we look only at routes that work for all ages, [2] we're left with a patchwork.
</StoryCard>`;
const [six, seven] = scriptCards(structured);
assert.deepEqual([six.title, six.state, six.states, six.unmapped], ["Intro to Biking Comfort Map", { mode: "bike", lay: "streets" },
  { "1.1": { callouts: ["JFK Promenade"] }, "1.2": { callouts: ["JFK Promenade", "Slow Sanchez"] }, "1.3": { callouts: ["JFK Promenade", "Slow Sanchez", "Portola painted lane"], after: 3 } }, []]);
assert.deepEqual([seven.state, seven.states, seven.ask, seven.paras], [{ mode: "bike", lay: "streets", min: 70, callouts: ["JFK Promenade"] },
  { 2: { callouts: ["JFK Promenade", "Valencia"] } }, ["a photo for Sunset Dunes"], ["If we look only at routes that work for all ages, [2] we're left with a patchwork."]]);
assert.deepEqual(scriptCards(`<StoryCard n="1" title="T">\nMap: walk; callout Nowhere Street; spin the map\n\nWords.\n</StoryCard>`)[0].unmapped,
  ["1: callout Nowhere Street", "1: spin the map"], "a callout the map doesn't know, or a phrase it can't place, is listed, not guessed");

// The free-text form the comfort script uses today, as Bryan typed it on 2026-12-11 (lines run together where the
// board's editor joins them).
const free = `# Comfort Map Story: Step Text

## 1. My Walking Comfort Score

**Map**:

1 Walking comfort; whole city1.1 Highlight one intersection that's an A with label "Grade A (calmest)"1.2 Highlight a different intersection that's an F with label "Grade F (highest stress)"

**Text:**

This map shows estimated walking comfort. We graded each intersection.

## 3. High Injury Network

Map: 1. walking comfort; District 3; High Injury Network on, filtered

Text:

Many uncomfortable corners are on the High Injury Network.

## 5. Explaining a Walking Comfort Score

Map: walking comfort; District 3; corner 37.79766, -122.40864

- 1.0 with its score panel open
- 1.1 As user scrolls highlight 4 lanes and high traffic volume

Text:

For example, imagine walking north on Stockton.

## 7. All Ages and Abilities

Map: 1. Filter out everything that's not 70%+ comfortable, so only keep JFK highlighted2. Fade in labels for Valencia (81% comfortable).

[1] If we look only at routes, [2] we're left with a patchwork.
`;
const cards = scriptCards(free);
assert.deepEqual(cards.map((c) => c.n), [1, 3, 5, 7]);
assert.deepEqual([cards[0].state, cards[0].states], [{ mode: "walk" }, { "1.1": { callouts: ["Grade A (calmest)"] }, "1.2": { callouts: ["Grade A (calmest)", "Grade F (highest stress)"] } }]);
assert.deepEqual(cards[1].state, { mode: "walk", d: 3, ctx: ["hin"] });
assert.deepEqual(cards[2].state, { mode: "walk", d: 3, corner: [-122.40864, 37.79766], panel: true, camera: { center: [-122.40864, 37.79766], zoom: 17 } });
assert.deepEqual(cards[2].unmapped, ["1.1: As user scrolls highlight 4 lanes and high traffic volume"], "what it can't read is listed");
assert.deepEqual([cards[3].state, cards[3].states], [{ mode: "walk", min: 70, callouts: ["JFK Promenade"] }, { 2: { callouts: ["JFK Promenade", "Valencia"] } }]);
assert.deepEqual(cards[0].paras, ["This map shows estimated walking comfort. We graded each intersection."]);

// --check names each card that differs and what: here the article's card 1 has other words.
const diffs = diffCards([{ ...cards[0], paras: ["Other words."] }], { cards: [{ title: "My Walking Comfort Score", ...cards[0], paras: cards[0].paras }] });
assert.equal(diffs.length, 1);
assert.match(diffs[0].diffs[0], /^words: script "Other words\."/);

// --apply-staging writes the script into the article, and refuses while any map line is unread.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "story-script-")), art = path.join(dir, "a.mdx"), scr = path.join(dir, "s.mdx");
fs.writeFileSync(art, "# Page\n\nBefore.\n\n" + parsed.block + "\n\nAfter.\n");
fs.writeFileSync(scr, structured.replace("Ask: a photo for Sunset Dunes\n", ""));
let r = spawnSync(process.execPath, [TOOL, scr, "--article", art, "--apply-staging"], { encoding: "utf8" });
assert.equal(r.status, 0, r.stderr);
const out = fs.readFileSync(art, "utf8"), back = parseArticle(out);
assert.ok(out.startsWith("# Page\n\nBefore.\n\n<MapStory map=\"comfort\">") && out.endsWith("</MapStory>\n\nAfter.\n"), "only the block changes");
assert.deepEqual(back.cards.map((c) => c.title), ["Intro to Biking Comfort Map", "All Ages and Abilities"]);
r = spawnSync(process.execPath, [TOOL, scr, "--article", art], { encoding: "utf8" });
assert.equal(r.status, 0, "and then the check agrees: " + r.stdout);
fs.writeFileSync(scr, structured);
r = spawnSync(process.execPath, [TOOL, scr, "--article", art, "--apply-staging"], { encoding: "utf8" });
assert.equal(r.status, 1);
assert.match(r.stderr, /card 7: ask: a photo for Sunset Dunes/);
assert.equal(fs.readFileSync(art, "utf8"), out, "and leaves the article as it was");
fs.rmSync(dir, { recursive: true });

console.log("story-script-test: ok");
