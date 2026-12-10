#!/usr/bin/env node
// The walking key's grade filter and its text (tools/travel/comfort-map.html). Bryan, 2026-12-08, on the walking map's
// key: "Drop the explanatory text. Please make it still possible to select a range and see only the worst corners", and
// on the B row's "Calm": "Where the frack does this text come from? Calm? For major street intersections with tons of
// traffic?". Checks that the key prints no source paragraph and no plain-words gloss, that each grade is a button, that
// choosing a grade cuts every better-graded and ungraded corner and keeps that grade and worse, that A cuts nothing, and
// that the choice round-trips through the URL as wmin.
//
//   node site/tests/comfort-walk-filter-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const tpl = fs.readFileSync(path.join(ROOT, "tools", "travel", "comfort-map.html"), "utf8");

// no explanation under the key, and no glosses on the grades
assert.ok(!tpl.includes("Intersections only. From the crossed street"), "the walking key prints no source paragraph");
assert.ok(!/id="gsrc"/.test(tpl), "the walking key has no source paragraph element");
assert.ok(!/wg\.gloss|walk_grades\)?\.gloss/.test(tpl), "the walking key prints no gloss beside a grade");
assert.ok(/<button type="button" data-g="/.test(tpl), "each grade in the walking key is a button");

// the cut test, run as the page runs it: a corner's w is 5 for A down to 0 for F, -1 for no grade
const m = tpl.match(/  function cutTest\(prop, m\) \{[\s\S]*?\n  \}/);
assert.ok(m, "the template has cutTest()");
const ctx = { GRADES: ["A", "B", "C", "D", "E", "F"], level: 0, BREAKS: [100, 200], mode: "walk", wlevel: 0 };
vm.createContext(ctx);
vm.runInContext("function cutAt(m) { return level && m === mode && m === \"bike\" ? BREAKS[level - 1] : null; }\n" + m[0] +
  "\nthis.cutTest = cutTest;", ctx);
// evaluate a MapLibre expression of the shapes cutTest builds, on one corner's w
function ev(e, w) {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e;
  if (op === "get") return w;
  if (op === "any") return a.some((x) => ev(x, w));
  if (op === ">") return ev(a[0], w) > ev(a[1], w);
  if (op === "<") return ev(a[0], w) < ev(a[1], w);
  throw new Error("unexpected op " + op);
}
const wOf = { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0 };
ctx.wlevel = 0;
assert.equal(ctx.cutTest("w", "walk"), null, "with A chosen (all grades), nothing is cut");
ctx.wlevel = 3;   // D and worse
const t = ctx.cutTest("w", "walk");
for (const [g, w] of Object.entries(wOf)) {
  assert.equal(ev(t, w), "ABC".includes(g), `with D chosen, a ${g} corner is ${"ABC".includes(g) ? "cut" : "kept"}`);
}
assert.equal(ev(t, -1), true, "with D chosen, an ungraded corner is cut");
ctx.mode = "bike";
assert.equal(ctx.cutTest("w", "walk"), null, "the walking filter cuts nothing while the map is in biking mode");

// the URL: written as wmin, read back only for a real grade other than A
assert.ok(/if \(st\.wmin && st\.wmin !== "A"\) q\.set\("wmin", st\.wmin\);/.test(tpl), "the state writes wmin to the URL");
assert.ok(/if \(GRADES\.indexOf\(q\.get\("wmin"\)\) > 0\) st\.wmin = q\.get\("wmin"\);/.test(tpl), "the URL's wmin is read back");
assert.ok(/if \(wlevel\) st\.wmin = GRADES\[wlevel\];/.test(tpl), "the view state carries the chosen grade");

console.log("comfort-walk-filter-test: all passed");
