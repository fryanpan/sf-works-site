// The Street Roles map's official maps (tools/street-roles/official-sources.py): the page opens on our own roles, each
// official map is drawn alone until Compare with ours is on, and the comparison follows the roles on screen.
//
// The miles below are from a separate comparison of the five sources with the roles the rules alone give, before any
// stretch was set by hand (streets.json rulings' `was`), so this checks the page's sums against figures it didn't make.
//
// Run: node tests/street-roles-official-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";
import { model, OFFICIAL, OFFICIAL_FILE } from "../src/street-roles.mjs";
import * as tool from "../src/pages/transportation-street-roles.mjs";

const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
const S = read("site/data/street-roles/streets.json"), O = read(OFFICIAL_FILE), M = model(), B = S.blocks;
const now = B.role.map((r) => S.roles[r]), rules = now.slice();
for (const r of S.rulings) r.blocks.forEach((b, i) => { rules[b] = S.roles[r.was[i][0]]; });

assert.deepEqual(O.cnn ? O.cnn.length : B.cnn.length, B.cnn.length, "a class for each block");
const WANT = { map6: [108.0, 43.7, 66.8], pw: [174.1, 59.7, 0.8], datasf: [109.2, 28.9, 65.7], caltrans: [143.9, 85.0, 31.0], bsp: [109.6, 46.8, 65.3] };
assert.deepEqual(OFFICIAL.map((o) => o.id), Object.keys(WANT));
for (const [id, want] of Object.entries(WANT)) {
  const r = M.official(S, O, id, (i) => rules[i]);
  want.forEach((w, k) => assert.ok(Math.abs(r.ofMiles[k + 1] - w) < 0.25, `${id} class ${k + 1}: ${r.ofMiles[k + 1].toFixed(2)} miles, want ${w}`));
  // the map alone and the comparison are the same streets
  assert.ok(Math.abs(r.ownMiles[1] + r.ownMiles[2] - r.ofMiles[1] - r.ofMiles[2]) < 1e-6, id);
}

// It follows the roles: a stretch made through moves from "only on theirs" to "through on both", and nothing else moves.
const oak = S.rulings.find((r) => r.id === "oak").blocks;
const a = M.official(S, O, "map6", (i) => rules[i]), b = M.official(S, O, "map6", (i) => (oak.includes(i) ? "through" : rules[i]));
assert.ok(oak.every((i) => a.of[i] === 2 && b.of[i] === 1), "Oak: only on Map 6, then through on both");
assert.equal(a.of.filter((c, i) => c !== b.of[i]).length, oak.length);
assert.deepEqual(a.own, b.own, "Map 6 itself doesn't move");

// The page opens on our map with the switch off, and says how old each source is.
const html = await tool.render();
assert.match(html, /<wa-select[^>]*value="ours"[^>]*data-map/);
assert.match(html, /<wa-switch(?![^>]*checked)[^>]*data-cmp[^>]*>Compare with ours</);
for (const o of OFFICIAL) assert.ok(html.includes(`<wa-option value="${o.id}">${o.name}</wa-option>`) && html.includes(o.when), `${o.name} and ${o.when} on the page`);
assert.ok(tool.pages().some((p) => p.path.endsWith("/official-sources.json")), "the page's data file is served");
console.log("street-roles-official-test: ok");
