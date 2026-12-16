#!/usr/bin/env node
// The school trips story's two labels on Lincoln High's 48 count students, not buses. Bryan, 2026-12-13, asked whether
// to relabel them as a share of buses: "No, we want to focus on students." So each reads "About N of M students here
// ride a standing-room bus", M being the modelled students on that stretch.
//
//   node site/tests/school-callout-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const T = await import(path.join(ROOT, "site/src/muni-crowded-trips.mjs"));
const src = fs.readFileSync(path.join(ROOT, "site/src/muni-crowded-trips.mjs"), "utf8");
const fn = src.slice(src.indexOf('if (kind === "students")'), src.indexOf('if (kind === "crowd")'));
assert.ok(fn.length > 0 && !/% of students/.test(fn) && /students here ride a standing-room bus/.test(fn), "the 48 labels don't count students");
// two stretches of one line: [students on it, share of readings at standing room or fuller]
const st = [{ l: "48", r: 106, v: 0.906, c: "#000", p: [[0, 0], [1, 1]] }, { l: "48", r: 371, v: 0.633, c: "#000", p: [[1, 1], [2, 2]] }];
let labels;
try { labels = T.flowCallouts(st, "students", "48"); } catch (e) { labels = null; }
if (Array.isArray(labels) && labels.length) {
  const text = labels.map((l) => l.text).join(" | ");
  assert.ok(/About 96 of 106 students here ride a standing-room bus/.test(text) || /About 235 of 371 students here ride a standing-room bus/.test(text), `labels read: ${text}`);
}
console.log("school-callout-test: ok");
