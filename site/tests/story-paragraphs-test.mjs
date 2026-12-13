// Every line of a scroll story's step is its own paragraph in its words box, never run into the one before.
//
// Bryan, 2026-12-12: "please keep the paragraphs separate in the textbox instead of jumbling them together. Formatting
// is important for clarity -- fix this on all stories". A step doc writes a new paragraph as a new line; markdown ran a
// single line break into the paragraph before it, and so did the board's <MapStory> when it parted a step's words.
//
// For every <MapStory> step on Part 1's story pages (1.4 comfort, 1.5 crowding and wait, 1.6 convenience, 1.8
// injuries), as the site renders the page and as the board parts the tag's source: the step's panels hold one <p> for
// each line of its words (less a title line all in bold and a slide's image line), and one more for each "[n]" mark
// part way through a line, which starts a panel of its own. And a step whose lines no blank line parts gets a paragraph
// a line, on the site and on the board.
//
// Run: node tests/story-paragraphs-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { SITE } from "../scripts/lib/repo.mjs";

const { mdPages, renderPage } = await import(path.join(SITE, "src", "md-pages.mjs"));
const { parseSteps } = await import(path.join(SITE, "src", "safety-map", "story.mjs"));
const C = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const flow = await import(path.join(C, "flow-story.mjs"));
// the board's own parting of a tag's source, read out of map-story.mjs (which the board loads, so it exports only its tag)
const typedSrc = /\nfunction typedSteps\(src\) \{[\s\S]*?\n\}\n/.exec(fs.readFileSync(path.join(C, "map-story.mjs"), "utf8"));
if (!typedSrc) throw new Error("map-story.mjs has no typedSteps()");
const typedSteps = new Function(`${typedSrc[0]}; return typedSteps;`)();

// The paragraphs a step's words should make: a line each, and one more for each mark part way through a line.
const MARK = /\[[1-9]\d?(?:\.[1-9]\d?)?(?:\*)?(?:,\s*\d+(?:\.\d+)?\s*s)?\](?!\()/g;
const want = (md) => md.split("\n").map((l) => l.trim()).filter((l) => l && !/^\*\*[^*]+\*\*$/.test(l) && !/^!\[[^\]]*\]\([^)]*\)$/.test(l))
  .reduce((n, l) => n + 1 + [...l.matchAll(MARK)].filter((m) => m.index > 0 && l.slice(0, m.index).replace(MARK, "").trim()).length, 0);

// The site's panels for each card on a page: <p>s across the card's panels.
const panelParas = (html) => {
  const { document } = parseHTML(html);
  const keep = globalThis.document;
  globalThis.document = document;
  try {
    return [...document.querySelectorAll(".sm-story")].map((story) => [...story.querySelectorAll(".sm-step-card")].map((card) =>
      flow.panelsOf(card).reduce((n, p) => { const { document: d } = parseHTML(`<div>${p.html}</div>`); return n + d.querySelectorAll("p, li").length; }, 0)));
  } finally { globalThis.document = keep; }
};

const SLUGS = ["comfort", "transit", "convenience", "injuries"];
let checked = 0, multi = 0;
for (const slug of SLUGS) {
  const file = path.join(SITE, `content/transportation/safer-streets-whitepaper/part-1/${slug}.mdx`);
  const text = fs.readFileSync(file, "utf8");
  const blocks = [...text.matchAll(/^<MapStory map="[^"]+">\n([\s\S]*?)^<\/MapStory>/gm)];
  assert.ok(blocks.length, `${slug}: has a story`);
  const page = mdPages().find((p) => p.path === `/transportation/safer-streets-whitepaper/part-1/${slug}`);
  assert.ok(page, `${slug}: is a page`);
  const got = panelParas(String(renderPage(page, { feedbackOn: false })));
  blocks.forEach((b, bi) => {
    const steps = parseSteps(b[1], slug);
    steps.forEach((s, si) => {
      const n = want(s.md);
      if (!n) return;
      if (n > 1) multi++;
      assert.equal(got[bi][si], n, `${slug} story ${bi + 1} step ${si + 1}: ${n} paragraphs in its words boxes on the site, got ${got[bi][si]}`);
      checked++;
    });
    // the board parts the tag's source a line a paragraph
    const typed = typedSteps(b[0]);
    steps.forEach((s, si) => {
      const lines = s.md.split("\n").filter((l) => l.trim()).length;
      assert.equal(typed[si].length, lines, `${slug} story ${bi + 1} step ${si + 1}: the board parts ${lines} paragraphs, got ${typed[si].length}`);
    });
  });
}
assert.ok(multi >= 8, `the stories have steps of several paragraphs to check (${multi})`);

// A step whose lines no blank line parts: a paragraph a line, on the site and on the board.
{
  const src = '<MapStep state={{"mode": "walk"}}>\n\n**Title**\n\nFirst line of words.\nSecond line, its own paragraph.\n[2] A marked line.\n\n</MapStep>';
  const [s] = parseSteps(src, "test");
  const { marked } = await import("marked");
  const { document } = parseHTML(`<div id="c">${marked.parse(s.md)}</div>`);
  const ps = [...document.querySelectorAll("#c > p")].map((p) => p.textContent.trim());
  assert.deepEqual(ps, ["Title", "First line of words.", "Second line, its own paragraph.", "[2] A marked line."], "the site renders each line as its own paragraph");
  assert.deepEqual(typedSteps(`<MapStory map="comfort">\n${src}\n</MapStory>`)[0].map((t) => t.trim()), ["**Title**", "First line of words.", "Second line, its own paragraph.", "[2] A marked line."], "and the board parts each line");
}
console.log(`story-paragraphs-test: ok (${checked} steps, ${multi} of several paragraphs)`);
