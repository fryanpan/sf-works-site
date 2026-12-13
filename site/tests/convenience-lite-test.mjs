#!/usr/bin/env node
// The convenience map's light data (src/convenience-lite.mjs) draws the same map as the full data: the page logic
// (tools/travel/convenience-map-core.js) over each gives the same shade for every block, trip type and mode, and the
// same counts, in all of SF and in every district, with every set of mode boxes and with each driving choice, once
// the page has fetched that choice's shares file as it does (needShare()). And the rows files put every block's full
// row back, and the light data carries only the typical choice's shares, with Easy Car Access's and Expensive Paid
// Parking's own blocks deferred to their files too. The typical choice's shares come as the all-modes value alone,
// which draws the page as it opens (every mode checked, the best option) the same as the full data; its sets of modes
// are a file the page fetches when a mode control or a block needs them (needModes()).
//
//   node site/tests/convenience-lite-test.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";

import { ROOT } from "../scripts/lib/repo.mjs";
import { liteData, ROWS_CHUNK } from "../src/convenience-lite.mjs";

const CORE = fs.readFileSync(path.join(ROOT, "tools/travel/convenience-map-core.js"), "utf8");
const STEP = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(path.join(ROOT, "site/src/maplibre.mjs"), "utf8"))[1];
const FULL = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/convenience-map/data.json"), "utf8"));
const { data: LITE, chunks, shares } = liteData(FULL);

// (each core runs in its own realm, so its objects are compared as JSON)
function core(D) {
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  vm.createContext(ctx);
  vm.runInContext(CORE.replace("__STEP__", STEP), ctx);
  return ctx.window.CMCore(JSON.parse(JSON.stringify(D)));
}
const A = core(FULL), B = core(LITE), A0 = core(FULL);
const MODES = ["best", "transit", "walk_c", "bike_c"];
let checks = 0;

// the page as it opens, before any file: every mode checked, the best option, typical driving
for (const d of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
  A.setDistrict(d); B.setDistrict(d);
  assert.equal(JSON.stringify(B.COUNT), JSON.stringify(A.COUNT), `on open, district ${d}: the count of competitive trip types`);
  assert.equal(JSON.stringify(B.perKind), JSON.stringify(A.perKind), `on open, district ${d}: each trip type's people`);
  assert.equal(B.WS, A.WS, `on open, district ${d}: work's share`);
  checks += 3;
}
A.setDistrict(0); B.setDistrict(0);
for (const k of A.KINDS) {
  for (let i = 0; i < FULL.pop.length; i++) {
    if (A.colorFor(i, k, "best") !== B.colorFor(i, k, "best")) assert.fail(`on open: block ${i} ${k} shades ${B.colorFor(i, k, "best")} on the light data, ${A.colorFor(i, k, "best")} on the full`);
  }
  checks++;
}
const keep = String(FULL.params.competitive);
assert.equal(B.needsModes(), keep, "the typical choice's sets of modes are a file");
B.addShare(keep, JSON.parse(JSON.stringify(shares[keep])));
assert.equal(B.needsModes(), null, "nothing left to fetch for the sets of modes");

for (const car of A.carChoices().map((c) => c[0] || null)) {
  const want = B.needsShare(car);
  if (want) { assert.ok(shares[want], `car ${car}: a shares file for cut ${want}`); B.addShare(want, JSON.parse(JSON.stringify(shares[want]))); }
  assert.equal(B.needsShare(car), null, `car ${car}: nothing left to fetch`);
  A.setCar(car); B.setCar(car);
  for (const mask of [7, 1, 2, 4, 3, 5, 6]) {
    A.setModes(mask); B.setModes(mask);
    for (const d of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
      A.setDistrict(d); B.setDistrict(d);
      assert.equal(JSON.stringify(B.COUNT), JSON.stringify(A.COUNT), `car ${car}, modes ${mask}, district ${d}: the count of competitive trip types`);
      assert.equal(JSON.stringify(B.perKind), JSON.stringify(A.perKind), `car ${car}, modes ${mask}, district ${d}: each trip type's people`);
      assert.equal(B.WS, A.WS, `car ${car}, modes ${mask}, district ${d}: work's share`);
      checks += 3;
    }
    A.setDistrict(0); B.setDistrict(0);
    for (const k of A.KINDS) for (const m of MODES) {
      for (let i = 0; i < FULL.pop.length; i++) {
        if (A.colorFor(i, k, m) !== B.colorFor(i, k, m)) assert.fail(`car ${car}, modes ${mask}: block ${i} ${k} ${m} shades ${B.colorFor(i, k, m)} on the light data, ${A.colorFor(i, k, m)} on the full`);
      }
      checks++;
    }
  }
}
// Big objects are compared by identity or by one string, never assert.deepEqual: a failing deepEqual on data this size
// builds a full inspect-and-diff of both sides, which ran one test process to 86 GB on 2026-12-13.
assert.ok(JSON.stringify(chunks.map((c) => c.rows).flat()) === JSON.stringify(FULL.rows), "the rows files hold every block's full row, in order");
// each rows file carries its blocks' typical sets of modes, which a block's panel reads (C.addModeRows())
const P = core(LITE);
chunks.forEach((c, n) => P.addModeRows(n * ROWS_CHUNK, JSON.parse(JSON.stringify(c.ts))));
let off = 0;
for (const k of P.KINDS.filter((q) => String(A0.cutFor(q)) === keep)) for (const m of MODES) for (let i = 0; i < FULL.pop.length; i++) if (P.tierShare(i, k, m) !== A0.tierShare(i, k, m)) off++;
assert.equal(off, 0, "with every rows file in, each block's share by each mode matches the full data");
assert.equal(chunks.length, Math.ceil(FULL.rows.length / ROWS_CHUNK));
assert.deepEqual(Object.keys(LITE.tshare), [String(FULL.params.competitive)], "the page carries only the typical choice's shares");
assert.deepEqual([...LITE.tshare_files].sort(), Object.keys(FULL.tshare).sort(), "every choice's shares are a file, the typical one's sets of modes included");
assert.ok(LITE.tshare_modes === keep && shares[keep] === FULL.tshare[keep], "tshare/<typical>.json carries the typical choice's full sets of modes");
let lone = 0;
for (const [k, a] of Object.entries(FULL.tshare[keep])) a.forEach((v, i) => { const w = LITE.tshare[keep][k][i]; if (Array.isArray(v) ? w !== v[6] : w !== v) lone++; });
assert.equal(lone, 0, "the page's typical shares are each block's all-modes value");
assert.ok(!LITE.params.muni_waits || !LITE.params.muni_waits.adjust, "Muni's wait table is left out");
// Easy Car Access and Expensive Paid Parking load on demand, block and shares together (coordinator, 2026-12-13: "load
// the Easy and Paid blocks on demand, the same way the other share files load"); high school's default block stays
for (const c of ["1.1", "2.4"]) {
  const stub = JSON.stringify(LITE["cut" + c]).slice(0, 80);
  assert.ok(stub === JSON.stringify({ cut: +c, deferred: true }), `the page carries only a stub of cut${c} (${stub})`);
  assert.ok(!!shares[c] && shares[c].tshare === FULL.tshare[c] && shares[c].alt === FULL["cut" + c], `tshare/${c}.json carries that choice's shares and its block`);
}
assert.ok(JSON.stringify(LITE.cut2.high_share) === JSON.stringify(FULL.cut2.high_share) && JSON.stringify(LITE.cut2.subsets.high) === JSON.stringify(FULL.cut2.subsets.high),
  "high school's default block stays on the page");
// read nowhere on the page (high school is always at cut2, work never is): left out, students kept for the weights
assert.ok(!LITE.cut2.subsets.work && !LITE.subsets.high && !LITE.school.high.share && LITE.subsets.work && LITE.school.high.students,
  "the page leaves out high school's 1.5x shares and work's 2x subsets, and keeps work's subsets and high school's students");
const fresh = core(LITE);
assert.equal(fresh.needsShare(null), null, "Typical needs no file");
assert.equal(fresh.needsModes(), keep, "a fresh page still needs the sets of modes");
assert.deepEqual([fresh.needsShare("1"), fresh.needsShare("2.4")], ["1.1", "2.4"], "Easy Car Access and Expensive Paid Parking each need their file");
assert.deepEqual(JSON.parse(JSON.stringify(fresh.carChoices())), JSON.parse(JSON.stringify(A.carChoices())), "the picker offers every choice before its file lands");
console.log(`ok: the light data shades and counts as the full data (${checks} checks), and its ${chunks.length} rows files hold every row`);
