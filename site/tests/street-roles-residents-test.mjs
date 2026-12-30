// The Street Roles page's count of residents comfortable biking, run as the page runs it (the worker's own source):
// with no changes it gives the build's figures, and with changed streets the count lib/comfort.py gives when every trip
// may take its new best route (tools/street-roles/residents-cases.json, by street-roles.py recount).
//
// Run: node tests/street-roles-residents-test.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { S, B, read, roleOf } from "./street-roles-data.mjs";
import { SLOW_INDEX, SLOW_SHARES, SUMMARY, COMFORT } from "../src/street-roles.mjs";
import { WORKER_SRC, residentCounter } from "../src/street-roles-residents.mjs";
import * as tool from "../src/pages/transportation-street-roles.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", ".."), text = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const R = read("residents"), F = COMFORT.figures.bike, sha = crypto.createHash("sha256").update(text("site/data/street-roles/streets.json")).digest("hex");
assert.equal(R.streets_sha256, sha, "residents.json was built from this streets.json");

// The build's own figures, today and with the default roles, and what the page shows for them.
const count = residentCounter(B, S.nodes, R);
assert.ok(Math.abs(count((i) => R.level.today[i], true) - F.today) < 0.51, "today");
assert.ok(Math.abs(count((i) => R.level.network[i]) - F.network) < 0.51, "with the default roles");
const html = await tool.render();
assert.match(html, /Biking<span[^>]*>[^<]*<\/span><\/th><td>380,000<\/td><td data-trip="bike">400,000<\/td>/);
// The build calls every short walk comfortable, so the page gives no walking figure.
assert.equal(COMFORT.figures.walk.today, COMFORT.figures.walk.short);
assert.ok(!/<th scope="row">Walking/.test(html), "no walking row");

// One file weighs the kinds of place, by their share of SF residents' trips, and the build and the page both use it.
{
  const W = JSON.parse(text("tools/street-roles/trip-weights.json")), kinds = Object.keys(W.kinds), weight = Object.fromEntries(kinds.map((k) => [k, W.kinds[k].weight]));
  assert.deepEqual(W.kinds.commercial.parts, W.shops.B); assert.equal(W.shops.used, "B");
  const raw = kinds.map((k) => W.kinds[k].parts.reduce((t, p) => t + W.trips.percent[W.parts[p].purpose] * W.parts[p].share, 0)), all = raw.reduce((a, b) => a + b);
  kinds.forEach((k, i) => assert.ok(Math.abs(weight[k] - raw[i] / all) < 0.0001, `${k}: ${weight[k]} is what the surveys give, ${raw[i] / all}`));
  assert.ok(Math.abs(Object.values(weight).reduce((a, b) => a + b) - 1) < 1e-9);
  for (const [k, p] of Object.entries(W.parts)) assert.ok((p.choice || p.measured) && (!p.measured || W.sources[p.source]?.url), `${k} says what was measured, with its source, or that it's our choice`);
  // libraries by the library's own visits a day, against the errand trips the survey counts in a day
  const lib = W.parts.library, [visits, trips] = [/([\d,]+) library visits/.exec(W.sources.sfpl.what), /([\d,]+) weighted/.exec(W.sources.bats.what)].map((m) => +m[1].replace(/,/g, ""));
  assert.equal(lib.source, "sfpl"); assert.ok(Math.abs(lib.share - visits / 365 / (trips * W.trips.percent[lib.purpose] / 100)) < 0.0001, `${lib.share} of errands are library visits`);
  for (const p of ["library", "park", "groceries"]) assert.ok(W.vary[p][0] < W.parts[p].share && W.parts[p].share < W.vary[p][1], `${p}: the range holds our share`);
  assert.deepEqual(R.weights, weight); assert.deepEqual(COMFORT.weights, weight);
  for (const w of ["today", "network"]) assert.ok(Math.abs(kinds.reduce((t, k) => t + weight[k] * F.kinds[k][w], 0) - F[w]) < 1.01, `${w} is the weighted average`);
}

// The file holds totals by corner and by block, and no rows for people or addresses.
assert.deepEqual(Object.keys(R.homes), ["at", "gap", "pop"]); assert.ok(R.homes.pop.every((p) => Number.isInteger(p) && p > 0));
assert.ok(fs.statSync(path.join(ROOT, "site/data/street-roles/residents.json")).size < 400e3, "it stays small enough for a phone");
assert.ok(tool.pages().some((p) => p.path.endsWith("/residents.json")) && !tool.pages().some((p) => p.path.endsWith("/comfort.json")), "the page loads it, and not the trips' routes");

// The worker, fed as the page feeds it.
const said = [], self = { postMessage: (m) => said.push(m) };
new Function("self", WORKER_SRC)(self);
const send = (data) => { self.onmessage({ data }); return said.at(-1); };
send({ S: { blocks: B, nodes: S.nodes, roles: S.roles }, commutes: text("site/data/street-roles/commutes.json"), residents: text("site/data/street-roles/residents.json"), slow: SLOW_INDEX, shares: SLOW_SHARES, network: SUMMARY.connected_network });
assert.deepEqual(send({ key: "none", edits: {} }), { key: "none", commutes: SUMMARY.connected_network, residents: 0, moves: {} });
// It gives each changed block's comfort with our network, after the change and today: all of 41st Avenue made local is back
// at today's, but not Page made through.
{
  const on = (name) => B.cnn.filter((c, i) => B.name[i] === name && roleOf[i] === "bike"), as = (ids, r) => Object.fromEntries(ids.map((c) => [c, r])), a41 = on("41ST AVE"), page = on("PAGE ST");
  assert.ok(a41.length > 5 && page.length > 5);
  const back = send({ key: "41st", edits: as(a41, "local") });
  const like = (m) => Object.keys(m).filter((c) => Math.abs(m[c][1] - m[c][2]) <= 1);
  assert.ok(back.residents < 0); assert.deepEqual(Object.keys(back.moves).sort(), [...a41].sort()); assert.ok(Object.values(back.moves).every(([ours, now]) => now < ours)); assert.deepEqual(like(back.moves).sort(), [...a41].sort(), "41st Avenue made local is as comfortable as today");
  assert.ok(like(send({ key: "Page", edits: as(page, "through") }).moves).length < 0.1 * page.length, "Page made through isn't");
}

const K = JSON.parse(text("tools/street-roles/residents-cases.json"));
assert.equal(K.streets_sha256, sha, "the cases were counted on this streets.json");
const one = K.cases.filter((c) => c.district), many = K.cases.filter((c) => !c.district), role = new Map(B.cnn.map((c, i) => [c, roleOf[i]]));
assert.ok(one.length >= 42 && many.length >= 4 && new Set(one.map((c) => c.district)).size === 11, "42 streets across the 11 districts, and four sets of changes");
assert.equal(new Set(one.map((c) => { const [cnn, r] = Object.entries(c.edits)[0]; return role.get(cnn) + r; })).size, 6, "every way a role can change");
let worst = 0;
for (const c of K.cases) {
  const got = send({ key: c.name, edits: c.edits }).residents, want = c.residents - R.figures.network;
  worst = Math.max(worst, Math.abs(got - want));
  assert.ok(Math.abs(got - want) < 0.1, `${c.name}: the page counts ${got.toFixed(1)} residents, the build ${want.toFixed(1)}`);
}
console.log(`street-roles-residents-test: ok, ${K.cases.length} sets of changes within ${worst.toFixed(2)} residents of the build`);
