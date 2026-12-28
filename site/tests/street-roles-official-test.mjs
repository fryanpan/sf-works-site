// The Street Roles map's official maps (tools/street-roles/official-sources.py): the page opens on our own roles, each
// official map is drawn alone until Compare with ours is on, and the comparison follows the roles on screen.
//
// The miles below are from a separate comparison of the five sources with the roles the rules alone give, before any
// stretch was set by hand (streets.json rulings' `was`), so this checks the page's sums against figures it didn't make. Caltrans' miles also
// count the eight South Van Ness blocks its US 101 line runs on.
//
// Run: node tests/street-roles-official-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";
import { model, OFFICIAL, OFFICIAL_FILE } from "../src/street-roles.mjs";
import { DATA_UPDATED, OFFICIAL_READ, SUMMARY } from "../src/street-roles.mjs";
import * as about from "../src/pages/transportation-street-roles-about.mjs";
import * as tool from "../src/pages/transportation-street-roles.mjs";

const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
const S = read("site/data/street-roles/streets.json"), O = read(OFFICIAL_FILE), M = model(), B = S.blocks;
const now = B.role.map((r) => S.roles[r]), rules = now.slice();
for (const r of S.rulings) r.blocks.forEach((b, i) => { rules[b] = S.roles[r.was[i][0]]; });

assert.equal(S.half.length, B.cnn.length, "a half or whole for each block");
const WANT = { map6: [108.0, 43.7, 66.8], pw: [174.1, 59.7, 0.8], datasf: [109.2, 28.9, 65.7], caltrans: [144.0, 85.1, 30.8], bsp: [109.6, 46.8, 65.3] };
assert.deepEqual(OFFICIAL.map((o) => o.id), Object.keys(WANT));
for (const [id, want] of Object.entries(WANT)) {
  const r = M.official(S, O, id, (i) => rules[i]);
  want.forEach((w, k) => assert.ok(Math.abs(r.ofMiles[k + 1] - w) < 0.1, `${id} class ${k + 1}: ${r.ofMiles[k + 1].toFixed(2)} miles, want ${w}`));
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

// Every button, option, switch and hint is five words or fewer, and the network has one name.
const labels = [...html.matchAll(/<(?:button|wa-option|wa-switch|p data-edits)\b[^>]*>([^<]+)</g)].map((m) => m[1].trim()).filter(Boolean)
  .concat([...html.matchAll(/"(Tap a [^"]+)"/g)].map((m) => m[1]));
assert.ok(labels.length > 12 && labels.includes("Tap a colored street"), labels.join(" | "));
for (const l of labels) assert.ok(l.split(/\s+/).length <= 5, `"${l}" is over five words`);
assert.ok(!/with (this|the) network/i.test(html.replace(/^ *\/\/.*$/gm, "")), "the network is always our network");

// No date on the page is newer than its Data updated line, and Public Works' streets carry the day they were read.
const long = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
assert.ok(DATA_UPDATED >= OFFICIAL_READ && DATA_UPDATED >= SUMMARY.data_read, "Data updated is the newest read");
const readAt = OFFICIAL.map((o) => /read (\w+ \d+, \d{4})/.exec(o.when)?.[1]).filter(Boolean);
assert.equal(readAt.length, 1, "Public Works' read date");
assert.ok(Date.parse(readAt[0]) <= Date.parse(long(DATA_UPDATED)));

// About gives the hand-set miles summed from the blocks' own lengths, and a table row for every stretch.
const say = (await about.render()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const set = { through: 0, local: 0 };
for (const r of S.rulings) for (const b of r.blocks) set[now[b]] += B.ft[b] / 5280;
for (const role of ["through", "local"]) {
  assert.ok(Math.abs(set[role] - SUMMARY.set_by_hand_miles[role]) < 0.006, `${role}: ${set[role]} against ${SUMMARY.set_by_hand_miles[role]}`);
}
assert.ok(say.includes(`We set ${Math.round(set.through)} of the`) && say.includes(`${Math.round(set.local)} miles we set by hand`), "About's hand-set miles");
const reasons = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/street-roles/rulings.json"), "utf8")).rulings;
for (const r of reasons) assert.ok(say.includes(r.reason.replace(/<[^>]+>/g, "")), `About's table has ${r.id}`);
console.log("street-roles-official-test: ok");
