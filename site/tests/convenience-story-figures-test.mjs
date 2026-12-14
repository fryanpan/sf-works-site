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

// The figures the story quotes as of Bryan's 2026-12-10 rewrite of the Part 1.6 doc: the District 10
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

// Bryan, 2026-12-13, on whether to keep the Equity Priority Communities card in the 1.6 story: "Cut it". No step of
// the story may frame the map to the equity priority regions or name them.
test("the story has no Equity Priority Communities step", () => {
  const story = /<MapStory map="convenience">([\s\S]*?)<\/MapStory>/.exec(doc);
  assert.ok(story, "the doc has its convenience story");
  const steps = story[1].split("<MapStep").slice(1);
  const epc = steps.filter((s) => /"district":\s*"epc"/.test(s) || /equity priority/i.test(s));
  assert.equal(epc.length, 0, `${epc.length} step(s) still show the Equity Priority Communities: ${epc.map((s) => s.slice(0, 120)).join(" | ")}`);
});

// Bryan, 2026-12-13, on the 1.6 map's subtitle: "Just show data updated. The subtitle now says almost the same thing
// as the top". Under the grid's title the map prints only its "Data updated <date>" line.
test("the map's grid subtitle is only its Data updated line", () => {
  for (const f of ["tools/travel/convenience-map.html", "site/data/convenience-map/page.html"]) {
    const html = fs.readFileSync(path.join(ROOT, f), "utf8");
    const stat = /<p class="sub" id="sub">([^<]*)<\/p>/.exec(html);
    assert.ok(stat, `${f}: the map has its subtitle`);
    assert.ok(!/free to choose/i.test(stat[1]), `${f}: the subtitle before the data loads repeats the title: ${stat[1]}`);
    const set = /\$\("sub"\)\.innerHTML = S\.kind === "all" \? (.+?) : /.exec(html);
    assert.ok(set, `${f}: the map sets its grid subtitle`);
    assert.equal(set[1], '"Data updated " + subDate() + "."', `${f}: the grid subtitle is the Data updated line alone`);
  }
});

// Bryan, 2026-12-13: the driving picker's heading is "What Is Competitive?", and (choosing "Plain + 1-hr parking") its
// choices are named plainly, with no multiplier: "Typical, Easy Car Access, Expensive Paid Parking".
test("the driving picker is headed What Is Competitive? and names its choices without a ratio", () => {
  const el = { style: {}, innerHTML: "", querySelector: () => ({ addEventListener() {} }) };
  C.carPicker(el, () => {});
  assert.match(el.innerHTML, /<label class="pick" for="car">What Is Competitive\?<\/label>/);
  assert.ok(!/Parking and Car Access/.test(el.innerHTML), "the old heading is gone");
  const opts = [...el.innerHTML.matchAll(/<option value="[^"]*">([^<]*)<\/option>/g)].map((m) => m[1]);
  assert.deepEqual(opts, ["Expensive Paid Parking", "Typical Scenario", "Easy Car Access"]);
  for (const f of ["site/data/convenience-map/page.html", "site/data/embeds/convenience-highlights.html", "site/data/embeds/convenience-overview.html"]) {
    const html = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.ok(html.includes('for="car">What Is Competitive?</label>') && !/Parking and Car Access/.test(html), `${f}: the picker's heading`);
    const cars = (html.match(/var CARS = \[.*\];/) || [""])[0];   // the choices as the page ships them (comments may quote old wording)
    assert.ok(cars.includes('["", null, "Typical Scenario"]') && !/\d(\.\d+)?\s*(x|×|times)|as long as driving/i.test(cars), `${f}: the choices name no ratio (${cars})`);
  }
});

console.log(`${n} passed, ${failed} failed`);
if (failed) process.exit(1);
