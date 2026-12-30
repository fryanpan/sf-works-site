// Picks the streets that test the Street Roles page's count of residents (residents-cases.json): the streets a review
// asked about, 36 more at random across roles and supervisor districts, and some with several changes at once. The
// draw is seeded, so it gives the same streets while the roles stand. tools/street-roles/street-roles.py recount then
// fills in each one's count.
//
//   node tools/street-roles/residents-cases.mjs
import fs from "node:fs";
import path from "node:path";
import { S, B, OPEN, roleOf, edits, read } from "../../site/tests/street-roles-data.mjs";
import { SLOW_SHARES } from "../../site/src/street-roles.mjs";
import { residentCounter, residentLevel } from "../../site/src/street-roles-residents.mjs";

const HERE = import.meta.dirname, R = read("residents");
const DISTRICTS = JSON.parse(fs.readFileSync(path.join(HERE, "../../site/data/comfort-map/districts.json"), "utf8")).d;
let seed = 1229;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
// each block's first point, and the district it's in
const first = [];
let k = 0, x = 0, y = 0;
S.lines.n.forEach((n) => { for (let j = 0; j < n; j++, k += 2) { x += S.lines.d[k]; y += S.lines.d[k + 1]; if (!j) first.push([x / 1e5, y / 1e5]); } });
const inRing = ([px, py], ring) => ring.reduce((c, [ax, ay], i) => { const [bx, by] = ring[(i || ring.length) - 1]; return (ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax ? !c : c; }, false);
const district = (i) => (DISTRICTS.find(([, polys]) => polys.some(([outer]) => inRing(first[i], outer))) || [0])[0];

const count = residentCounter(B, S.nodes, R), base = R.figures.network;
const moves = (e) => Math.abs(count(residentLevel(S, R, SLOW_SHARES, e)) - base) >= 1;
const cases = [], used = new Set();
const add = (s, r, d) => { used.add(s); cases.push({ name: `${B.name[s[0]]} to ${r}`, district: d, edits: edits(s, r) }); };
const named = (name, r) => { const s = OPEN.filter((o) => B.name[o[0]] === name && roleOf[o[0]] !== r).sort((a, b) => b.length - a.length)[0]; add(s, r, district(s[0])); };
[["PAGE ST", "through"], ["PAGE ST", "local"], ["LAKE ST", "through"], ["SANCHEZ ST", "through"], ["41ST AVE", "local"], ["GEARY BLVD", "local"]].forEach((a) => named(...a));
// Two in three move the count, so the test isn't mostly zeros; the rest are whatever the draw gives.
const KINDS = [["local", "through"], ["bike", "local"], ["through", "local"], ["bike", "through"], ["local", "bike"], ["through", "bike"]];
for (let q = 0; q < 36; q++) {
  const d = 1 + (q % 11), [from, to] = KINDS[(q + Math.floor(q / 11)) % KINDS.length];
  const pool = OPEN.filter((s) => !used.has(s) && roleOf[s[0]] === from && district(s[0]) === d);
  let s = null;
  for (let t = 0; t < 400 && pool.length; t++) { s = pool[Math.floor(rand() * pool.length)]; if (q % 3 === 2 || moves(edits(s, to))) break; }
  if (s) add(s, to, d);
}
// Several at once: earlier cases together, four or more streets each.
const pick = (...ix) => { const c = ix.map((i) => cases[i]); cases.push({ name: `Together: ${c.map((q) => q.name).join(", ")}`, edits: Object.assign({}, ...c.map((q) => q.edits)) }); };
pick(0, 2, 3, 4); pick(1, 5, 7, 9, 12, 14); pick(6, 8, 10, 11, 13, 15, 16, 17); pick(...Array.from({ length: 20 }, (_, i) => 20 + i));
fs.writeFileSync(path.join(HERE, "residents-cases.json"), JSON.stringify({
  about: "Changed streets and the residents comfortable biking with each, averaged over the kinds of daily place by trip-weights.json. The streets are picked by residents-cases.mjs and counted by street-roles.py recount.",
  streets_sha256: R.streets_sha256, cases,
}, null, 1) + "\n");
console.log(cases.length, "cases;", new Set(cases.map((c) => c.district)).size - 1, "districts");
cases.forEach((c) => console.log(c.district ?? "-", c.name.slice(0, 90), Math.round((count(residentLevel(S, R, SLOW_SHARES, c.edits)) - base))));
