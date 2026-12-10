#!/usr/bin/env node
// Tests that the Muni pages' visible text calls our measure "standing room", never "crowded" or "crowding".
// Bryan, 2026-12-09, on the next step "Label the dashboard's crowding figure with what it counts": "Change our labels to
// not use crowding". Our figures count 511's live occupancy readings at STANDING_ROOM_ONLY or fuller; SFMTA's own
// "crowded" means over capacity, a far rarer thing (7 to 8% of 38R trips, against standing room on 75%). So every label,
// heading, legend, toggle, hover and About line we generate says "standing room", in the feed's own words, and "crowd"
// survives only where it names SFMTA's measure or report. Internal ids, URLs, JSON keys and state values ("crowd",
// /muni/crowded-trips/) are not visible text and stay as they are.
//
// What it reads: each Muni page module's rendered HTML (text, plus aria-label, title, alt and placeholder attributes,
// plus string literals with a space in them inside inline scripts, where the client draws legends and hover panels),
// the Muni embeds in site/data/embeds, the Muni story's markdown, and the Part 1 crowding story's generated props (learningsTitle, learnings) in transit.mdx.
// Bryan's own prose in transit.mdx is his to change and is not checked.
//
//   node site/tests/muni-standing-room-labels-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";

const SITE = path.join(ROOT, "site");
// The word, not an id: "crowd" joined to a dot, hyphen or underscore (D.crowd.first, #crowd-commutes) is code.
const CROWD = /(?<![.\w-])crowd(?:ed|ing|s)?(?![.\w-])/gi;
// SFMTA's own measure and report keep their name: "crowding" and "crowded trips" are their terms for trips over
// capacity, so a "crowd" with SFMTA or "over capacity" within 60 characters of it is theirs, not ours.
const SFMTA_TERM = /SFMTA|over capacity|crowding report/i;
// The optimizer's "Crowded trips" card is SFMTA's published share of trips over capacity, and the About page's
// optimizer section talks about that same measure; these phrases are that measure, by name.
const SFMTA_PHRASES = /crowded trips|crowded share|crowded-trip measure|crowding effect|crowding only|Crowding falls|crowding to the whole percent|points of crowding/i;

// The text a reader can see in a page: tag text with scripts and styles removed, a few attributes, and the string
// literals in inline scripts that read as words (have a space), which is how client code carries labels.
function visible(html) {
  const out = [];
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  for (const s of scripts) {
    const code = s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
    for (const m of code.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) if (/\s/.test(m[2])) out.push(m[2].replace(/\$\{[^}]*\}/g, " "));
  }
  for (const m of html.matchAll(/\b(?:aria-label|title|alt|placeholder)="([^"]*)"/gi)) out.push(m[1]);
  const text = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, "\n");
  out.push(...text.split("\n"));
  return out;
}

// Each piece that says "crowd" outside SFMTA's own term, with a little context.
function offenders(pieces) {
  const bad = [];
  for (const p of pieces) {
    for (const m of p.matchAll(CROWD)) {
      const ctx = p.slice(Math.max(0, m.index - 60), m.index + 60);
      if (!SFMTA_TERM.test(ctx) && !SFMTA_PHRASES.test(ctx)) bad.push(ctx.replace(/\s+/g, " ").trim());
    }
  }
  return [...new Set(bad)];
}

const failures = [];
const check = (where, pieces) => {
  const bad = offenders(pieces);
  if (bad.length) failures.push(`${where}:\n    ${bad.slice(0, 12).join("\n    ")}${bad.length > 12 ? `\n    ... and ${bad.length - 12} more` : ""}`);
};

// The Muni page modules
const pagesDir = path.join(SITE, "src", "pages");
const names = fs.readdirSync(pagesDir).filter((f) => /^(transportation-muni.*|embed-muni)\.mjs$/.test(f)).sort();
assert.ok(names.length >= 8, `expected the Muni page modules, found ${names.join(", ")}`);
for (const name of names) {
  const mod = await import(path.join(pagesDir, name));
  if (typeof mod.render === "function") check(`${name} render()`, visible(String(mod.render())));
  if (typeof mod.pageFor === "function") {
    // The line pages: two lines stand in for the family, since building every line takes a while
    for (const l of ["14R", "38R"]) {
      const p = mod.pageFor(`transportation/muni/lines/${l}/index.html`);
      if (p && !Buffer.isBuffer(p.html)) check(`${name} ${l}`, visible(String(p.html)));
    }
  } else if (typeof mod.pages === "function") {
    for (const p of mod.pages()) if (!Buffer.isBuffer(p.html) && /\.html$/.test(p.file)) check(`${name} ${p.file}`, visible(String(p.html)));
  }
}

// The Muni embeds the white paper and board docs frame (site/data/embeds/muni-*.html)
const embedsDir = path.join(SITE, "data", "embeds");
for (const f of fs.readdirSync(embedsDir).filter((f) => /^muni-.*\.html$/.test(f)).sort()) {
  check(`data/embeds/${f}`, visible(fs.readFileSync(path.join(embedsDir, f), "utf8")));
}

// The Muni story's markdown: the text a reader sees, less MapStep state and template expressions
const story = fs.readFileSync(path.join(SITE, "content", "transportation", "muni", "story.md"), "utf8")
  .replace(/state=\{\{[\s\S]*?\}\}/g, "")
  .replace(/\{\{[^}]*\}\}/g, "")
  .replace(/\]\([^)]*\)/g, "]");
check("content/transportation/muni/story.md", story.split("\n"));

// Part 1's crowding story: the props we generate (learningsTitle and learnings), not Bryan's prose around them
const transit = fs.readFileSync(path.join(SITE, "content", "transportation", "safer-streets-whitepaper", "part-1", "transit.mdx"), "utf8");
const tag = transit.match(/<MapStory map="crowding"[^>]*>/);
assert.ok(tag, 'transit.mdx should still carry <MapStory map="crowding">');
const props = [...tag[0].matchAll(/learningsTitle="([^"]*)"/g)].map((m) => m[1]);
const learn = tag[0].match(/learnings=\{(\[[\s\S]*?\])\}/);
if (learn) props.push(...JSON.parse(learn[1]));
assert.ok(props.length >= 2, "the crowding story's learnings title and learnings should be found");
check("transit.mdx MapStory learnings", props);

// The guard itself: SFMTA's term passes, ours fails
assert.equal(offenders(["SFMTA's crowding report counts trips over capacity."]).length, 0);
assert.equal(offenders(["Share on a Crowded Ride"]).length, 1);
assert.equal(offenders(["Share on a standing-room bus"]).length, 0);

if (failures.length) {
  console.error(`Muni labels still say "crowd" (use "standing room", per Bryan 2026-12-09):\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`muni-standing-room-labels-test: ${names.length} Muni page modules, the Muni embeds, the Muni story and Part 1's learnings say standing room`);
