// The trial biking layer at corners (site/data/comfort-map/bike-corners.json, drawn by site/src/bike-corners.mjs):
// its data keeps the two measures apart, every corner has a result or a reason, and the page shows it only in biking's
// own Intersections view, labeled as uncertain. The scoring itself is tested in lib/tests/test_bike_corners.py.
//   node tests/bike-corners-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { bikeCorners, BIKE_CORNERS_HEAD } from "../src/bike-corners.mjs";

const at = (p) => new URL(p, import.meta.url), json = (p) => JSON.parse(fs.readFileSync(at(p), "utf8"));
const d = json("../data/comfort-map/bike-corners.json"), B = bikeCorners(), N = d.r.length;

// ---- the data
for (const k of ["node", "pt", "control", "why", "x", "d", "s"]) assert.equal(d[k].length, N, `column ${k} is short`);
assert.equal(new Set(d.node).size, N, "a corner is in the file twice");
assert.ok(N > 7000, `only ${N} corners`);
const corners = new Set(json("../data/comfort-map/corners.json").node);
assert.ok(d.node.filter((n) => corners.has(n)).length / N > 0.99, "corners don't match the map's");

const LEVELS = ["1", "2", "3", "4"], SURVEYS = Object.keys(d.meta.survey), counts = {};
for (let i = 0; i < N; i++) {
  const r = d.results[d.r[i]], why = d.why[i] < 0 ? null : d.why_codes[d.why[i]], m = B.mark(d, i);
  counts[why || r] = (counts[why || r] || 0) + 1;
  if (LEVELS.includes(r)) {
    assert.ok(d.control[i] === 0 || d.control[i] === 1, `corner ${d.node[i]}: a level where every street stops`);
    assert.equal(Math.max(...d.x[i].map((x) => x[1])), +r, `corner ${d.node[i]}: the level isn't its hardest crossing's`);
    assert.equal(m.c, "level"); assert.equal(m.label, r);
    assert.ok(!/%/.test(m.label), "a level printed as a percent");
  } else if (SURVEYS.includes(r)) {
    assert.equal(d.control[i], 3, `corner ${d.node[i]}: a survey share with no signal`);
    assert.ok(d.d[i].some((q) => q[0] === r && !q[3]), `corner ${d.node[i]}: a share with no design on the city's list`);
    assert.equal(m.c, "share"); assert.match(m.label, /%$/); assert.equal(m.v, 0, "a share carries a level");
  } else {
    assert.equal(r, "none"); assert.ok(why, `corner ${d.node[i]}: no score and no reason`);
    assert.ok(d.why_text[d.why[i]].length > 10);
    assert.ok(m.c === "none" || (m.c === "ask" && why === "bike_signal"));
  }
}
// the file's own counts are what its rows hold
assert.ok(counts["1"] > counts["2"] && counts["4"] > 50, JSON.stringify(counts));
// no bike share above the most comfortable street (81%)
for (const s of Object.values(d.meta.survey)) for (const v of [s.alone, s.turning]) assert.ok(v > 0 && v <= 81, `share ${v}`);

// ---- the words
const key = B.legendHtml();
assert.match(key, /New and uncertain/);
assert.ok(!/—/.test(BIKE_CORNERS_HEAD), "an em dash in the layer's words");
const first = (f) => { for (let i = 0; i < N; i++) if (f(B.mark(d, i), i)) return B.panel(d, i, (s) => s); };
const lv = first((m) => m.c === "level"), sh = first((m) => m.c === "share" && /to/.test(m.label)), no = first((m) => m.c === "none");
assert.match(lv.big, /^Level [1-4]$/); assert.match(lv.html, /Peter Furth/); assert.match(lv.html, /What We Don't Know/); assert.ok(!/% of people|comfortable/.test(lv.html));
assert.match(sh.big, /^\d+ to \d+%$/); assert.match(sh.html, /Portland State/); assert.match(sh.html, /What We Don't Know/); assert.ok(!/Level \d/.test(sh.html + sh.big));
assert.equal(no.big, "Not scored"); assert.ok(no.html.length > 20);

// ---- the page
const html = fs.readFileSync(at("../data/comfort-map/page.html"), "utf8");
assert.match(html, /data-lay="streets" aria-pressed="true"/, "the map must open on streets");
assert.match(html, /mode = "bike", lay = "streets"/);
assert.match(html, /function bxOn\(\) \{ return mode === "bike" && topLay === "comfort" && lay !== "streets"; \}/);
assert.match(html, /lay = !STORY && \(st\.crossings/, "a story may not draw the trial layer");
console.log(`bike-corners-test: ok (${N} corners, ${JSON.stringify(counts)})`);
