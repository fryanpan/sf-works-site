// Part 1.6's convenience story quotes the map's own figures, so its words must match what the map shows.
//
// Bryan, 2026-12-09, on the Part 1.6 story: "Is the standalone map up to date? Or is the one
// here most up to date? Please update all maps and get them working well". The story's Key Learnings and its District
// 10 step were written on 2026-12-07's map data (45% of commuters, 80% for groceries, 59/43/44% of students, 69% of
// District 10 commuters without a way), and the four-period rerun of 2026-12-09 moved every one of them, so the story
// and the map beside it disagreed. Bryan's 2026-12-10 rewrite quotes a new set (District 10's commute step and the Personal Circumstances card).
// This test computes each quoted figure the way the map does (the map's own core,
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

// The figures the story quotes as of Bryan's 2026-12-10 rewrite of the Part 1.6 doc (d-cfVy0J3xMmXp): the District 10
// commute step, and the Personal Circumstances card's three (all modes, Muni and walking only, car owners).
test("District 10 commuters without a good way match the map", () => {
  const [step] = grab(/In District 10, about (\d+)% of commuters don't have/, "District 10's share in its step");
  assert.equal(step, 100 - pct("work", 10));
});

test("the Personal Circumstances card's three shares match the map", () => {
  const [all] = grab(/about (\d+)% of people have a viable alternative/, "the all-modes commute share");
  const [walk] = grab(/Muni and walking only give roughly (\d+)% of people/, "the Muni-and-walking share");
  const [car] = grab(/For car owners, only (\d+)% have/, "the car owners' share");
  assert.equal(all, pct("work"), "every mode");
  C.setModes(C.parseModes("muni,walk")); const w = C.pct("work"); C.setModes(C.parseModes(null));
  assert.equal(walk, w, "Muni and walking only (the card's states 2: modes muni,walk)");
  C.setCar("1"); const c = C.pct("work"); C.setCar(null);
  assert.equal(car, c, "car owners (the card's states 3: car 1)");
});

console.log(`${n} passed, ${failed} failed`);
if (failed) process.exit(1);
