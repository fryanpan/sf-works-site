// The School Trips map story on 1.5 (part-1/transit.mdx) says what Bryan's step text says, paragraph for paragraph,
// and has a map change at each of his marks. Bryan, 2026-12-14, on "Crowding Map Story: Step Text" at "School Trips:
// Crowding on Key Routes": "Please make sure that the timing and text match what's in this part of the story", and at
// its [2]: "the Supervisor Joel Engardio section is glommed onto the initial text"; at "School Trips: Crowding by Home
// Community": "Please make sure the story matches this updated description -- I don't see school labels". And "For all
// issues I find, please make sure we have automated tests."
//
// For each step-text section named in SECTIONS, against the <MapStep> whose bold title is the same:
//   1. the step's paragraphs are his Text paragraphs, word for word (whitespace and quote style normalised, a mark's
//      surrounding spaces ignored), one paragraph per paragraph, so no two of his paragraphs run together;
//   2. each [n] / [n.m] mark in his text past [1] has a keyframe ("n" in the step's states), and the step has no
//      whole-number keyframe his text doesn't mark;
//   3. a "[2]" paragraph starts a panel of its own (flow-story.mjs, panelsOf: a beat mark at a paragraph's start), so the
//      Engardio paragraph is not a second paragraph of the [1] panel;
//   4. where his Map list asks for school labels at a mark, that mark's keyframe names schools to ring and label.
//
// Only Story #3 (School Trips) is checked. Story #1's cards carry figures Bryan settled in threads after the step text
// was written (the 14R's riders, the SFMTA card's [2.5]), and Story #2 (wait time) is on hold, so a check of every
// section would fail on choices that are his, not drift.
//
// The step text is a board-bound working note kept outside this repo; where it is absent (CI) the test says so and
// passes. STEP_TEXT=<path> names it; an argument names the
// transit.mdx to check (default: this site's).
//
//   node site/tests/school-trips-story-text-test.mjs [path/to/transit.mdx]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, SITE } from "../scripts/lib/repo.mjs";

const SECTIONS = ["School Trips: Crowding on Key Routes", "School Trips: Crowding by Home Community"];
const SOURCE = [process.env.STEP_TEXT].find((p) => p && fs.existsSync(p));
const ARTICLE = process.argv[2] || path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/transit.mdx");

if (!SOURCE) {
  console.log(`school-trips-story-text-test: skipped, no step text (set STEP_TEXT to the board-bound note, not in git)`);
  process.exit(0);
}

const norm = (s) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/ /g, " ")
  .replace(/\s*(\[\d+(?:\.\d+)?\])\s*/g, " $1 ").replace(/\s+/g, " ").trim();
const MARK = /\[(\d+(?:\.\d+)?)\](?!\()/g;

/** His section: { map: [visual lines in order], text: [paragraphs] }, from "## N. Title" to the next numbered heading. */
export function stepSection(src, title) {
  const lines = src.split("\n");
  const at = lines.findIndex((l) => /^##\s+\d+\.\s+/.test(l) && l.replace(/^##\s+\d+\.\s+/, "").trim() === title);
  assert.ok(at >= 0, `the step text has a section "${title}"`);
  let end = lines.findIndex((l, i) => i > at && (/^##\s+\d+\.\s+/.test(l) || /^#\s/.test(l)));
  if (end < 0) end = lines.length;
  const body = lines.slice(at + 1, end).join("\n");
  // the Text part starts at "**Text**", "**Text.**", "Text." or a "## Text" heading
  const m = /(^|\n)(?:##\s*Text\s*\n|\*\*Text\.?\*\*\.?|Text\.?(?=\s*\[))/.exec(body);
  assert.ok(m, `"${title}": the step text has a Text part`);
  const map = body.slice(0, m.index).split("\n").map((l) => l.trim()).filter((l) => l && !/^Map:?\s*$/.test(l));
  const text = body.slice(m.index + m[0].length).split(/\n\s*\n/).map(norm).filter(Boolean);
  return { map, text };
}

/** The article's step with that bold title: { paras, states }. */
export function articleStep(mdx, title) {
  const steps = mdx.split(/<MapStep\b/).slice(1).map((s) => s.slice(0, s.indexOf("</MapStep>")));
  const s = steps.find((x) => x.includes(`**${title}**`));
  assert.ok(s, `${path.basename(ARTICLE)} has a <MapStep> titled "${title}"`);
  const open = s.indexOf("}}>") >= 0 ? s.slice(0, s.indexOf("}}>") + 2) : "";
  const st = /states=\{(\{.*\})\}\s*>?\s*$/s.exec(open);
  const states = st ? JSON.parse(st[1]) : {};
  const words = s.slice(s.indexOf("}}>") + 3).replace(`**${title}**`, "");
  const paras = words.split(/\n\s*\n/).map(norm).filter((p) => p && !/^!\[/.test(p));
  return { paras, states };
}

const src = fs.readFileSync(SOURCE, "utf8"), mdx = fs.readFileSync(ARTICLE, "utf8");
let fails = 0;
const check = (fn, what) => { try { fn(); } catch (e) { fails++; console.error(`FAIL ${what}\n  ${e.message.split("\n").join("\n  ")}`); } };

for (const title of SECTIONS) {
  const his = stepSection(src, title), ours = articleStep(mdx, title);
  check(() => assert.deepEqual(ours.paras, his.text), `"${title}": paragraphs match the step text`);
  const marks = [...new Set(his.text.join(" ").match(MARK) || [])].map((x) => x.slice(1, -1));
  check(() => {
    for (const k of marks) if (Number(k) > 1) assert.ok(k in ours.states, `mark [${k}] has a keyframe (states has ${JSON.stringify(Object.keys(ours.states))})`);
    for (const k of Object.keys(ours.states)) if (/^\d+$/.test(k)) assert.ok(marks.includes(k), `keyframe "${k}" has a mark [${k}] in the step text`);
  }, `"${title}": a keyframe at each of his marks`);
  check(() => {
    for (const p of ours.paras) {
      const inner = p.slice(1).search(/\[\d+\](?!\()/);
      if (/^\[\d+\]/.test(p)) continue;
      assert.ok(inner < 0 || !his.text.some((h) => h.startsWith(p.slice(inner + 1, inner + 4))), `"${p.slice(0, 60)}…" runs a marked paragraph on`);
    }
    for (const h of his.text) if (/^\[\d+(\.\d+)?\]/.test(h)) assert.ok(ours.paras.some((p) => p.startsWith(h.slice(0, 5)) && p === h), `his paragraph "${h.slice(0, 50)}…" starts a paragraph (a panel) of its own`);
  }, `"${title}": each marked paragraph is its own panel`);
  // his Map list, in order: the k-th numbered visual goes with mark [k]; its bullets belong to it
  let k = 0;
  const labelled = new Set();
  for (const l of his.map) {
    if (/^(\[\d+\]|\d+(\.\d+)?\.?\s)/.test(l)) k++;
    if (/labels? for (the )?destination high schools/i.test(l)) labelled.add(k);
  }
  for (const v of labelled) {
    const st = v === 1 ? null : ours.states[String(v)];
    check(() => assert.ok(st && st.layer === "flow" && Array.isArray(st.schools) && st.schools.length >= 2, `visual ${v} asks for the destination high schools' labels; keyframe "${v}" names ${JSON.stringify(st && st.schools)}`), `"${title}": school labels at visual ${v}`);
  }
}
if (fails) { console.error(`school-trips-story-text-test: ${fails} failed (${SOURCE} against ${ARTICLE})`); process.exit(1); }
console.log(`school-trips-story-text-test: ok (${SECTIONS.length} sections)`);
