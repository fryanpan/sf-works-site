#!/usr/bin/env node
// The Comfort Map's walking grades count the lanes at each crosswalk (tools/travel/crossing-lanes.py), and a side street
// shows its own grade, never the grade of the main street it ends at (lib/walk_comfort.py corner_grades()). Read from the
// published tiles, so a rebuild that drops either fails.
//
//   node site/tests/comfort-walk-lanes-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const read = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), "utf8"));
const DIR = ["site", "data", "comfort-map"];
const words = read(...DIR, "strings.json").s;
const B = read("site", "data", "street-roles", "streets.json").blocks;
const block = new Map(B.cnn.map((c, i) => [String(c), i]));

// {"corner|street": the lane counts of its blocks there}
const counted = new Map();
for (const [node, cnn, lanes, , , was] of read("data", "extract", "crossing-lanes", "crossing-lanes.json").rows) {
  const k = node + "|" + B.name[block.get(String(cnn))];
  if (!counted.has(k)) counted.set(k, []);
  counted.get(k).push([lanes, was]);
}
const blocksAt = new Map();
B.name.forEach((n, i) => { for (const p of new Set([B.a[i], B.b[i]])) { const k = p + "|" + n; blocksAt.set(k, (blocksAt.get(k) || 0) + 1); } });

let lanes = 0, moved = 0, own = 0;
for (const t of read(...DIR, "blocks.json").tiles) {
  for (const [node, corner] of Object.entries(read(...DIR, "tiles", t + ".json").c)) {
    for (const r of corner.r) {
      const cell = r[5], terms = cell && cell[3] && cell[3].terms, k = node + "|" + words[r[1]];
      if (!terms) continue;
      if (r[7] != null) { own++; assert.equal(r[7], cell[1], `corner ${node}: crossing ${words[r[1]]} shows its own grade`); }
      const c = counted.get(k);
      if (!c || c.length !== blocksAt.get(k) || !c.every((q) => q[0] === c[0][0])) continue;   // the street's arms differ, or one wasn't counted
      const used = terms.pts.find((q) => q[0] === "lanes")[2];
      assert.equal(used, c[0][0], `corner ${node}: the grade for crossing ${words[r[1]]} counts the lanes at the crosswalk`);
      lanes++;
      if (c[0][0] !== c[0][1]) moved++;
    }
  }
}
assert.ok(own > 10000, `crossings with a grade: ${own}`);
assert.ok(lanes > 4000 && moved > 500, `crossings read on counted lanes: ${lanes}, ${moved} of them not SFMTA's count`);
console.log(`ok   ${lanes} crossing rows are graded on the lanes at the crosswalk, ${moved} of them not SFMTA's count`);
console.log(`ok   ${own} crossing rows show their own street's grade`);
