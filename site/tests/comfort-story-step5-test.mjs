#!/usr/bin/env node
// Part 1's comfort story, card 5 ("Explaining a Walking Comfort Score"), timed and labelled as Bryan's step text says
// (Bryan, 2026-12-14, on the step-text doc's section 5: "Can you please update step 5 to match this timing and
// labeling"), at Kearny and Commercial (Bryan approved the move from Stockton and Broadway, 2026-12-14):
//
//   [1]   (1.0) the corner with its panel open, its Wait for a gap row labelled "No signal, long wait for a gap" (an
//         uncontrolled crossing has that row where a signal's has Signal wait);
//   [1.5] its own text box, arriving early, adding the Older residents row labelled "Wide road is hard to cross for seniors"
//         (slower walkers 65+ now count at uncontrolled crossings, so that row carries a figure), with the first label kept.
//
// The card is read from the rendered page the way the story reads it (flow-story.mjs's panelsOf on the page's own
// card), so a mark run into the [1] paragraph, or a 1.5 that names another row, fails here. Every row a label names is
// checked against the corner's own panel rows in site/data/comfort-map/ (the worst crossing's terms, named as the
// panel names them), and the corner must grade D to F, so a move to a calm corner or a row it lacks fails.
// Run: node tests/comfort-story-step5-test.mjs.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { parseHTML } from "linkedom";
import { mdPages, renderPage } from "../src/md-pages.mjs";
import { panelsOf } from "../content/transportation/safer-streets-whitepaper/components/flow-story.mjs";
import { DATA } from "../src/travel-maps.mjs";

const PART = "/transportation/safer-streets-whitepaper/part-1";
const PT = [-122.40471, 37.79402];
const page = renderPage(mdPages().find((p) => p.path === `${PART}/comfort`), { feedbackOn: false });
const { document } = parseHTML(page);
globalThis.document = document;

const step = [...document.querySelectorAll('.sm-story[data-story="comfort"] .sm-step')].find((s) => JSON.stringify(JSON.parse(s.getAttribute("data-state")).corner) === JSON.stringify(PT));
assert.ok(step, "the comfort story has the Kearny and Commercial card");
const state = JSON.parse(step.getAttribute("data-state")), states = JSON.parse(step.getAttribute("data-states") || "{}");
assert.equal(state.panel, true, "[1] opens the corner's panel");
assert.deepEqual(state.camera.center, PT, "the camera centres on the corner");

const TWO = [["Wait for a gap", "No signal, long wait for a gap"]];
const SENIORS = ["Older residents", "Wide road is hard to cross for seniors"];
assert.deepEqual(state.factors, TWO, "[1] (1.0, its box wholly on screen) labels the gap-wait row, one label");
assert.deepEqual(Object.keys(states), ["1.5"], "the card's one later map change is the [1.5] one");
assert.deepEqual(states["1.5"].factors, [...TWO, SENIORS], "[1.5] keeps it and adds the Older residents row for seniors");

// The corner's own panel rows, from the data the comfort map reads: the corner nearest PT (corners.json pts are
// delta-coded at 1e-5 degrees), its walking grade, and its worst crossing's terms named as the panel's gradeTerms()
// names them.
const DIR = path.join(DATA, "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(path.join(DIR, ...p), "utf8"));
const C = read("corners.json");
let x = 0, y = 0, best = null;
for (let k = 0; k < C.node.length; k++) {
  x += C.pts[2 * k]; y += C.pts[2 * k + 1];
  const d = Math.hypot((x / 1e5 - PT[0]) * 0.79, y / 1e5 - PT[1]);
  if (!best || d < best.d) best = { d, k };
}
assert.ok(best.d < 2e-5, `a corner sits at the step's point (${best.d})`);
const GRADES = ["A", "B", "C", "D", "E", "F"];
assert.ok(C.walk[best.k] >= 3 && C.walk[best.k] <= 5, `the corner grades D to F (${GRADES[C.walk[best.k]]})`);
const node = String(C.node[best.k]);
let cd = null;
for (const t of read("blocks.json").tiles) { const T = read("tiles", t + ".json"); if (T.c[node]) { cd = T.c[node]; break; } }
assert.ok(cd, "the corner has a tile entry");
const LAB = { base: "Base", lanes: "Lanes", turns: "Turning cars", traffic: "Traffic", wait: "Signal wait", gap: "Wait for a gap", older: "Older residents" };
const worst = cd.r.filter((r) => r[5] && r[5][3] && r[5][3].terms).sort((a, b) => (b[5][1] ?? -1) - (a[5][1] ?? -1))[0];
const rows = worst[5][3].terms.pts.map((q) => LAB[q[0]] || q[0]);
for (const [row] of [...TWO, SENIORS]) assert.ok(rows.includes(row), `the corner's panel has a "${row}" row (${rows})`);
// and the page's panel code names rows the same way
const tool = fs.readFileSync(path.join(DIR, "page.html"), "utf8");
for (const [row] of [...TWO, SENIORS]) assert.ok(tool.includes(`lab = "${row}"`), `the panel code names a "${row}" row`);

// Two text boxes, [1] then [1.5] as its own, each its own paragraph.
const parts = panelsOf(step.querySelector(".sm-step-card")).map((p) => [p.html.replace(/<[^>]*>/g, "").trim(), p.beat, p.sub]);
assert.equal(parts.length, 2, "two text boxes: " + JSON.stringify(parts));
assert.deepEqual(parts.map((p) => [p[1], p[2]]), [[1, 0], [1, 5]], "the second box is the [1.5] half step");
assert.match(parts[0][0], /^For example, imagine walking down Commercial Street in Chinatown and crossing Kearny\..*wait a minute for a gap\.$/);
assert.equal(parts[1][0], "The wide crossing may be too slow for some seniors and kids.");

// The Older residents row at this uncontrolled crossing carries a real figure, so a step label can point at it
// (Bryan, 2026-12-14, picking "Add slower walkers": the 65+ wait for a gap and the all-ages wait), rendered by the page's own gradeTerms()
const ctx = { GRADES, D: { meta: JSON.parse(fs.readFileSync(path.join(DIR, "meta.json"), "utf8")) },
  esc: (s) => String(s == null ? "" : s), fmt: (v) => Number(v).toLocaleString("en-US"),
  perMin: (vph) => { const mm = vph / 60; return mm < 10 ? String(Math.round(mm * 10) / 10) : String(Math.round(mm)); } };
vm.createContext(ctx);
const fn = (name) => { const m = tool.match(new RegExp("  function " + name + "\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}\\n")); assert.ok(m, `the page has ${name}()`); return m[0]; };
vm.runInContext(["olderShare", "gapWait", "olderWait", "gradeTerms"].map(fn).join("") + "\nthis.gradeTerms = gradeTerms;", ctx);
const cells = [...ctx.gradeTerms(worst[5], worst).matchAll(/<span>([^<]*)<\/span><span class='pv'>([^<]*)<\/span><span class='pt'>([^<]*)<\/span>/g)].map((q) => q.slice(1));
const older = cells.find((q) => q[0] === "Older residents");
assert.ok(older && older[1] && older[1] !== "\u2013", `the Older residents row has a figure (${older && older[1]})`);
assert.match(older[1], /^([\d.]+ s|Over 10 min); \d+ in 100 residents (nearby|citywide) are 65\+; all ages ([\d.]+ s|Over 10 min), grade [A-F]$/,
  "it gives the 65+ wait, the share and the all-ages wait with its grade");
// the story keeps a reason's first phrase (src/pages/transportation-comfort-map.mjs, FLOW): the 65+ wait alone
assert.match(older[1].split(";")[0], /^([\d.]+ s|Over 10 min)$/, "the story's panel shows the 65+ wait");
assert.ok(worst[5][3].terms.wait65 >= worst[5][3].terms.pts.find((q) => q[0] === "gap")[2], "the 65+ wait is at least the 3.5 ft/s wait");

console.log(`comfort story card 5: Kearny and Commercial grades ${GRADES[C.walk[best.k]]}, [1] one label on a real row, [1.5] its own box adding the seniors' label: ok`);
