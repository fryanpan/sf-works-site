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
const GOOD = "c20220.20661.b7260.115-1", OLD = `Bayview_Pathway*${GOOD}`;
assert.deepEqual(plain(P.parse(GOOD)), { corners: [20220000, 20661000], blocks: [7260000, 115001] });
assert.deepEqual(plain(P.parse("b806")), { corners: [], blocks: [806000] });
// an old link's name is dropped, whatever it says, and is in nothing the maps keep
for (const n of ["Bayview_Pathway", "<img src=x onerror=alert(1)>", "", "a*b", "A".repeat(200)]) { assert.equal(P.places(`${n}*${GOOD}`), GOOD); assert.deepEqual(plain(P.parse(`${n}*${GOOD}`)), plain(P.parse(GOOD))); }
for (const bad of [null, undefined, 5, {}, "", "A", "A*", "c", "20220", "c1b2", "b1.c2", "c1.", "c1..2", "c1.x", "c1234567", "c1-2222", "c1 ", "c1*A", "<b>",
  `c${Array.from({ length: 251 }, (_, i) => i + 1).join(".")}`, `c${"1.".repeat(2000)}1`]) assert.equal(P.parse(bad), null, String(bad).slice(0, 60));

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

// Real plans: the corners and blocks of each, with the people its policy check counts there (read 2026-12-24) and its runs
// of joined blocks. DataSF still corrects old reports, so a person or two either way is not a fault.
const PLANS = [["Bayview", "c20203.20204.20205.20208.20209.20210.20215.20220.20232.20483.20484.20486.20490.20492.20497.20501.20502.20503.20506.20507.20661.b7260.7261.7496.7893.8922.8954.8955.8956.8957.9551", 142, 21, 10],
  ["Cesar Chavez", "c20708.20730.20824.23534.23535.23611.b2467.2468.2469.2470.2471.2472.2473", 89, 6, 7], ["17th St", "b786.791.792.793.794.795.796.797.798.799.800.801.802.803.804.806.807.808.809.810", 32, 0, 20]];
for (const [name, code, hurt, corners, blocks] of PLANS) {
  const f = P.find(P.parse(code), F, basemap), of = (t) => f.features.filter((x) => x.geometry.type === t).map((x) => x.geometry.coordinates);
  assert.equal(f.missing, 0, name); assert.ok(Math.abs(f.hurt - hurt) <= 2, `${name}: ${f.hurt} hurt, its check says ${hurt}`);
  assert.equal(of("Point").length, corners); assert.equal(f.corners, corners); assert.equal(f.blocks, blocks);
  const [[w, s], [e, t]] = f.bounds; assert.ok(w > -122.52 && e < -122.35 && s > 37.7 && t < 37.83 && w < e && s < t);
  // the two forms of link draw the same thing and say the same thing: the places alone, and an old link's name in front
  const g = P.find(P.parse(`Cesar_Chavez_Bikeway*${code}`), F, basemap); assert.deepEqual(plain(g), plain(f)); assert.equal(P.words(g, true), P.words(f, true)); assert.equal(P.places(`Cesar_Chavez_Bikeway*${code}`), code);
  // the label: the count with nothing else said for it, and never a name; between corners when the plan has none
  assert.equal(P.words(f, true), `This plan: ${f.hurt} people hurt${name === "17th St" ? " between corners" : ""}`); assert.equal(P.words(f, false), "This plan");
  // every block is in one run, and no two runs end where only those two meet: each end drawn is an end of the outline
  const lines = of("LineString"), one = P.parse(code).blocks.map((b) => P.find({ corners: [], blocks: [b] }, F, basemap).features[0].geometry.coordinates);
  assert.equal(sum(lines.map((l) => l.length - 1)), sum(one.map((l) => l.length - 1)), `${name}: every piece of every block, once`);
  const near = (a, b) => Math.hypot((a[0] - b[0]) * 0.79, a[1] - b[1]) < 3e-5, ends = lines.flatMap((l) => [l[0], l.at(-1)]);
  for (const p of ends) assert.notEqual(ends.filter((q) => near(p, q)).length, 2, `${name}: two runs end at ${p} that should be one`);
  if (name === "17th St") assert.ok(lines.length <= 4, `17th St is a few long outlines, not ${lines.length}`);
}
assert.equal(P.words({ bounds: [], hurt: 1, corners: 1, missing: 0 }, true), "This plan: 1 person hurt");
// joining: a loop, a fork (three ends meet, so all three stop there) and blocks drawn in opposite directions
const q = (...a) => plain(P.runs(a));
assert.deepEqual(q([[0, 0], [1, 0]], [[2, 0], [1, 0]]), [[[0, 0], [1, 0], [2, 0]]]); assert.equal(q([[0, 0], [1, 0]], [[1, 0], [1, 1]], [[1, 1], [0, 0]]).length, 1); assert.equal(q([[0, 0], [1, 0]], [[1, 0], [2, 0]], [[1, 0], [1, 1]]).length, 3); assert.equal(q([[0, 0], [1, 0]], [[3, 0], [4, 0]]).length, 2);
// the ends are closed by the line's round caps, in both the line and its white edge
for (const l of P.layers("#000", "#fff").filter((x) => x.type === "line")) assert.equal(l.layout["line-cap"], "round", l.id);
// a street number the city doesn't have: no outline for it, and no count that leaves it out; none at all is said plainly
const gone = P.find(P.parse("c20220.999999"), F, basemap); assert.equal(gone.missing, 1); assert.equal(gone.features.length, 1); assert.equal(P.words(gone, true), "This plan");
const none = P.find(P.parse("c999999.b999998"), F, basemap); assert.equal(none.bounds, null); assert.equal(P.words(none, true), "We couldn't find this plan's streets");

// ---- where the label goes: inside the map and off the page's boxes, as near its plan as that allows
const ROOM = [390, 750], SIZE = [240, 46], BOXES = [[0, 0, 280, 225], [300, 600, 390, 690], [0, 680, 200, 740], [200, 690, 390, 740]];
for (const want of [[60, 300], [320, 300], [-900, 300], [900, 2000], [60, -500], [20, 100], [140, 610], [10, 700]]) {
  const [x, y] = P.place(want, SIZE, ROOM, BOXES), t = `label wanted at ${want}, put at ${x}, ${y}`;
  assert.ok(x >= 0 && y >= 0 && x + SIZE[0] <= ROOM[0] && y + SIZE[1] <= ROOM[1], t); assert.ok(!BOXES.some((b) => x < b[2] && x + SIZE[0] > b[0] && y < b[3] && y + SIZE[1] > b[1]), t);
}
assert.deepEqual(plain(P.place([60, 300], SIZE, ROOM, BOXES)), [60, 300], "an open place is kept");
{ const own = [[100, 340, 300, 372]], [x, y] = P.place([60, 300], SIZE, ROOM, BOXES, own); assert.ok(y + SIZE[1] <= 340 || y >= 372, "off the plan's own outline where there is room");
  assert.deepEqual(plain(P.place([60, 300], SIZE, ROOM, BOXES, [[0, 0, 390, 750]])), [60, 300], "over the outline when there is nowhere else"); }
{ const [x, y] = P.place([50, 50], SIZE, ROOM, [[0, 0, 390, 750]]); assert.ok(x >= 0 && y >= 0 && x + SIZE[0] <= 390 && y + SIZE[1] <= 750, "with no open place it is still inside the map"); }

// ---- where the plan is framed: in the largest clear part of the map, whatever the page's boxes leave
{
  const CC = [[-122.40206, 37.7494], [-122.38657, 37.75033]];
  // a 360x640 phone's boxes under the live header, a phone on its side, and a laptop, about where the live page puts them
  for (const [name, size, boxes] of [["360x640", [360, 544], [[14, 10, 115, 125], [121, 10, 248, 37], [14, 131, 228, 190], [6, 202, 223, 242], [6, 249, 204, 293], [6, 445, 180, 518], [184, 470, 354, 518], [266, 438, 356, 466], [326, 370, 356, 435]]],
    ["800x390", [800, 419], [[10, 11, 309, 71], [10, 81, 309, 239], [10, 244, 480, 360], [324, 12, 430, 270], [445, 12, 786, 43], [324, 270, 730, 310], [745, 200, 792, 419], [0, 294, 800, 419]]],
    ["1366x768", [1366, 672], [[10, 11, 310, 662], [324, 12, 706, 130], [815, 13, 1042, 43], [1067, 11, 1356, 430], [320, 588, 660, 646], [1267, 500, 1356, 650]]]]) {
    const p = P.room(CC, size, boxes); assert.ok(p, `${name}: there is an open part`);
    const r = [p.left, p.top, size[0] - p.right, size[1] - p.bottom]; assert.ok(r[2] - r[0] >= 40 && r[3] - r[1] >= 10, `${name}: room for the plan`);
    assert.ok(!boxes.some((b) => r[0] - 20 < b[2] && r[2] + 20 > b[0] && r[1] - 20 < b[3] && r[3] + 20 > b[1]), `${name}: clear of every box, with room for the rings`);
  }
  assert.equal(P.room(CC, [360, 544], [[0, 0, 360, 544]]), null, "no open part");
}

// ---- the Street Safety map's address
const base = "#at=-122.38773,37.73505,13.55&years=2018-2025&severity=pain";
assert.equal(S.fromHash(`${base}&plan=${GOOD}`).plan, GOOD); assert.equal(S.toHash(S.fromHash(`${base}&plan=${GOOD}`)), `${base}&plan=${GOOD}`);
assert.equal(S.toHash(S.fromHash(`${base}&plan=${OLD}`)), `${base}&plan=${GOOD}`, "an old link's name is dropped from the address too");
assert.equal(S.fromHash(`${base}&plan=${GOOD}&fit=1`).fitPlan, true); assert.doesNotMatch(S.toHash(S.fromHash(`${base}&plan=${GOOD}&fit=1`)), /fit=/);
assert.equal(S.merge(S.fromHash(`${base}&plan=${GOOD}`), { filter: { user: ["Biking"] } }).plan, GOOD, "a filter keeps the outline");
assert.ok(!("plan" in S.merge(S.fromHash(`${base}&plan=${GOOD}`), { plan: null })), "clearing drops it");
for (const x of ["", "&fit=1", "&plan=%3Cb%3E", "&plan=c1x&fit=1"]) assert.deepEqual(plain(S.fromHash(base + x)), plain(S.fromHash(base)), `the same state with ${x || "nothing"}`);
assert.ok(!("plan" in S.normalize({})) && !("plan" in S.DEFAULTS), "a map with no plan has the state it always had");
// without the script (a story or an embed that doesn't load it) the address still opens
const old = {}; vm.createContext(old); vm.runInContext(read("src/safety-map/state.js"), old); assert.deepEqual(plain(old.SafetyMapState.fromHash(`${base}&plan=${GOOD}`)), plain(S.fromHash(base)));

// ---- the map's total: "in all of SF" only while a plan is outlined and no area is picked
const oc = { window: {}, console }; vm.createContext(oc); vm.runInContext(read("src/safety-map/overlay.js"), oc);
const said = (planShown, area = null) => oc.SafetyOverlay.headline({ data: () => ({}), figures: () => ({ people: 29811, killed: 242 }), ...(planShown == null ? {} : { planShown: () => planShown }) }, { view: "injuries", filter: { severity: "pain", area } }, true).replace(/<[^>]*>/g, "");
assert.equal(said(true), "Showing 29,569 people injured, 242 killed in all of SF"); for (const p of [null, false]) assert.equal(said(p), "Showing 29,569 people injured, 242 killed");
assert.equal(said(true, { district: 9 }), "Showing 29,569 people injured, 242 killed", "a picked area is in the title");

// ---- the pages load it, and the file is published where both read it
const { pages } = await import("../src/pages/transportation-street-safety.mjs"), comfort = await import("../src/pages/transportation-comfort-map.mjs");
assert.ok((await pages()).some((p) => p.path === "/transportation/street-safety/data/plan-places.json"));
assert.match(await comfort.render(), /url: "\.\.\/street-safety\/data\/plan-places\.json"/);
assert.doesNotMatch(read("src/plan-places.js"), /innerHTML|insertAdjacentHTML|setHTML/, "nothing is set as HTML");
console.log("plan-places-test: ok");
