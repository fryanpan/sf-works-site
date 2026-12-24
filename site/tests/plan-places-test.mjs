#!/usr/bin/env node
// A link's plan= (src/plan-places.js): what it takes, what it refuses, and that both maps read it and are otherwise as
// they were. The drawing itself is tests/plan-places-browser-test.mjs.
//
//   node tests/plan-places-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SITE = path.join(import.meta.dirname, ".."), read = (f) => fs.readFileSync(path.join(SITE, f), "utf8");
const ctx = { console }; vm.createContext(ctx); vm.runInContext(read("src/plan-places.js"), ctx); vm.runInContext(read("src/safety-map/state.js"), ctx);
const { PlanPlaces: P, SafetyMapState: S } = ctx, plain = (x) => JSON.parse(JSON.stringify(x));

// ---- the form it takes, and nothing else
const GOOD = "Bayview_Pathway*c20220.20661.b7260.115-1";
assert.deepEqual(plain(P.parse(GOOD)), { name: "Bayview Pathway", corners: [20220000, 20661000], blocks: [7260000, 115001] });
assert.deepEqual(plain(P.parse("A*b806")), { name: "A", corners: [], blocks: [806000] });
for (const bad of [null, undefined, 5, {}, "", "*c1", "A", "A*", "A*c", "A*20220", "A*c1b2", "A*b1.c2", "A*c1.", "A*c1..2", "A*c1.x", "A*c1234567", "A*c1-2222", "A*c1 ", "<img_src=x_onerror=alert(1)>*c1", "A<b*c1", "A&amp;*c1", 'A"*c1', "A%3Cb*c1",
  "_A*c1", `${"A".repeat(61)}*c1`, `A*c${Array.from({ length: 251 }, (_, i) => i + 1).join(".")}`, `A*c${"1.".repeat(2000)}1`]) assert.equal(P.parse(bad), null, String(bad).slice(0, 60));

// ---- the places it finds, on the published file
const F = JSON.parse(read("data/street-safety/plan-places.json")), K = 1e5;
const basemap = { points(d) { const o = []; let x = 0, y = 0; for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; o.push([x / K, y / K]); } return o; },
  decode(e) { const o = []; let x = 0, y = 0, k = 0; for (const n of e.n) { const r = []; for (let i = 0; i < n; i++, k += 2) { x += e.d[k]; y += e.d[k + 1]; r.push([x / K, y / K]); } o.push(r); } return o; } };
const sum = (l) => l.reduce((a, b) => a + b, 0);
assert.equal(F.corners.ids.length, F.corners.n.length); assert.equal(F.corners.d.length, 2 * F.corners.n.length); assert.equal(F.blocks.ids.length, F.blocks.n.length); assert.equal(F.blocks.lines.n.length, F.blocks.n.length);
assert.ok(F.corners.ids.every((g) => g > 0) && F.blocks.ids.every((g) => g > 0), "each street number once, in order");
assert.equal(sum(F.corners.n) + sum(F.blocks.n) + F.unplaced, F.people, "everyone is at one place, or unplaced");
// the same people the Street Safety map counts at every level in those years
const M = JSON.parse(read("data/street-safety/map.json")), yes = (y) => Number(y) >= F.years[0] && Number(y) <= F.years[1];
const map = sum(Object.entries(M.light.by_level_year).filter(([k]) => yes(k.split("/")[1])).map(([, n]) => n)) + M.people.filter((p) => !p.lg && yes(p.d.slice(0, 4))).length;
assert.ok(Math.abs(map - F.people) <= 0.002 * map, `${F.people} people at places, the map counts ${map}`);

// Real plans: the corners and blocks of each, with the people its policy check counts there (read 2026-12-24). DataSF still
// corrects old reports, so a person or two either way is not a fault.
const PLANS = [["Bayview_Pathway*c20203.20204.20205.20208.20209.20210.20215.20220.20232.20483.20484.20486.20490.20492.20497.20501.20502.20503.20506.20507.20661.b7260.7261.7496.7893.8922.8954.8955.8956.8957.9551", 142, 21, 10],
  ["Cesar_Chavez_Bikeway*c20708.20730.20824.23534.23535.23611.b2467.2468.2469.2470.2471.2472", 89, 6, 6],
  ["17th_St_Bikeway*b786.791.792.793.794.795.796.797.798.799.800.801.802.803.804.806.807.808.809.810", 32, 0, 20]];
for (const [code, hurt, corners, blocks] of PLANS) {
  const f = P.find(P.parse(code), F, basemap), n = (t) => f.features.filter((x) => x.geometry.type === t).length;
  assert.equal(f.missing, 0, code); assert.ok(Math.abs(f.hurt - hurt) <= 2, `${code.split("*")[0]}: ${f.hurt} hurt, its check says ${hurt}`);
  assert.equal(n("Point"), corners); assert.equal(n("LineString"), blocks);
  const [[w, s], [e, t]] = f.bounds; assert.ok(w > -122.52 && e < -122.35 && s > 37.7 && t < 37.83 && w < e && s < t);
  assert.equal(P.words(P.parse(code), f, F.years), `${code.split("*")[0].replace(/_/g, " ")}: ${f.hurt} people hurt, 2018 to 2025`);
}
// a street number the city doesn't have: no outline for it, and no count that leaves it out
const gone = P.find(P.parse("A*c20220.999999"), F, basemap); assert.equal(gone.missing, 1); assert.equal(gone.features.length, 1); assert.equal(P.words(P.parse("A*c20220.999999"), gone, F.years), "A");
assert.equal(P.find(P.parse("A*c999999"), F, basemap).bounds, null);

// ---- the Street Safety map's address
const base = "#at=-122.38773,37.73505,13.55&years=2018-2025&severity=pain";
assert.equal(S.fromHash(`${base}&plan=${GOOD}`).plan, GOOD); assert.equal(S.toHash(S.fromHash(`${base}&plan=${GOOD}`)), `${base}&plan=${GOOD}`);
assert.equal(S.fromHash(`${base}&plan=${GOOD}&fit=1`).fitPlan, true); assert.doesNotMatch(S.toHash(S.fromHash(`${base}&plan=${GOOD}&fit=1`)), /fit=/);
assert.equal(S.merge(S.fromHash(`${base}&plan=${GOOD}`), { filter: { user: ["Biking"] } }).plan, GOOD, "a filter keeps the outline");
assert.ok(!("plan" in S.merge(S.fromHash(`${base}&plan=${GOOD}`), { plan: null })), "clearing drops it");
for (const x of ["", "&fit=1", "&plan=%3Cb%3E*c1", "&plan=A*c1x&fit=1"]) assert.deepEqual(plain(S.fromHash(base + x)), plain(S.fromHash(base)), `the same state with ${x || "nothing"}`);
assert.ok(!("plan" in S.normalize({})) && !("plan" in S.DEFAULTS), "a map with no plan has the state it always had");
// without the script (a story or an embed that doesn't load it) the address still opens
const old = {}; vm.createContext(old); vm.runInContext(read("src/safety-map/state.js"), old); assert.deepEqual(plain(old.SafetyMapState.fromHash(`${base}&plan=${GOOD}`)), plain(S.fromHash(base)));

// ---- the pages load it, and the file is published where both read it
const { pages } = await import("../src/pages/transportation-street-safety.mjs"), comfort = await import("../src/pages/transportation-comfort-map.mjs");
assert.ok((await pages()).some((p) => p.path === "/transportation/street-safety/data/plan-places.json"));
assert.match(await comfort.render(), /url: "\.\.\/street-safety\/data\/plan-places\.json"/);
assert.doesNotMatch(read("src/plan-places.js"), /innerHTML|insertAdjacentHTML|setHTML/, "the name is set as text");
console.log("plan-places-test: ok");
