// Part 1.6's convenience story quotes the map's own figures, so its words must match what the map shows.
//
// Bryan, 2026-12-09, on the Part 1.6 story: "Is the standalone map up to date? Or is the one
// here most up to date? Please update all maps and get them working well". The story's Key Learnings and its District
// 10 step were written on 2026-12-07's map data (45% of commuters, 80% for groceries, 59/43/44% of students, 69% of
// District 10 commuters without a way), and the four-period rerun of 2026-12-09 moved every one of them, so the story
// and the map beside it disagreed. This test computes each quoted figure the way the map does (the map's own core,
// tools/travel/convenience-map-core.js, over site/data/convenience-map/data.json, the weekday AM peak) and checks the
// doc's numbers against it.
//
// Run: node tests/convenience-story-figures-test.mjs

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { ROOT } from "../scripts/lib/repo.mjs";

const DOC = process.env.STORY_DOC || path.join(ROOT, "site/content/transportation/safer-streets-whitepaper/part-1/convenience.mdx");
const STEP = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(path.join(ROOT, "site/src/maplibre.mjs"), "utf8"))[1];
const D = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/convenience-map/data.json"), "utf8"));
const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "tools/travel/convenience-map-core.js"), "utf8").replace("__STEP__", STEP), ctx);
const C = ctx.window.CMCore(D);
const pct = (k, d = 0) => { C.setDistrict(d); const v = C.pct(k); C.setDistrict(0); return v; };

const doc = fs.readFileSync(DOC, "utf8").replace(/\s+/g, " ");
const grab = (re, what) => { const m = re.exec(doc); assert.ok(m, `the doc no longer says ${what} (${re})`); return m.slice(1).map(Number); };

let n = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); n++; console.log(`ok ${n} ${name}`); }
  catch (e) { failed++; console.log(`not ok ${name}\n  ${String(e.message).split("\n").join("\n  ")}`); }
};

// Bryan rewrote the story on 2026-12-09; these are the figures it quotes now. Modes are bits: the map's own list.
const work = (set, d = 0) => { set && set(); const v = pct("work", d); C.setModes(7); C.setCar(false); return v; };
const BIT = { bike: 0, muni: 0, walk: 0 };
for (let b = 1; b < 8; b <<= 1) { C.setModes(b); BIT[C.modesParam()] = b; }
C.setModes(7);

test("the citywide share with an alternative to driving to work matches the map", () => {
  const [all] = grab(/Overall, about (\d+)% of people have a viable alternative/, "the citywide share");
  assert.equal(all, work());
});

test("the share without biking matches the map", () => {
  const [noBike] = grab(/Muni and walking only give roughly (\d+)% of people/, "the share with Muni and walking only");
  assert.ok(BIT.muni && BIT.walk, "the map has Muni and walking modes");
  assert.equal(noBike, work(() => C.setModes(BIT.muni | BIT.walk)));
});

test("the car owners' share matches the map", () => {
  const [car] = grab(/For car owners, only (\d+)% have a good alternative/, "the car owners' share");
  assert.equal(car, work(() => C.setCar(true)));
});

test("District 10 commuters without a way match the map", () => {
  const [step] = grab(/In District 10, about (\d+)% of commuters don't have/, "District 10's share in its step");
  assert.equal(step, 100 - work(null, 10));
});

test("the Key Learnings' fractions hold on the map", () => {
  grab(/less than (2)\/3s of commuters have a good alternative/, "the commuters' fraction");
  grab(/less than (1)\/3 have a competitive alternative/, "the car owners' fraction");
  assert.ok(work() < 67, "commuters with an alternative are under two thirds");
  assert.ok(work(() => C.setCar(true)) < 33.4, "car owners with an alternative are under a third");
});

console.log(`${n} passed, ${failed} failed`);
if (failed) process.exit(1);
