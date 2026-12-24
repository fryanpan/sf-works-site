// The trial biking layer at corners (site/data/comfort-map/bike-corners.json, drawn by site/src/bike-corners.mjs):
// nearly every corner with a street to cross has a color, the key holds three classes, a grey dot and a ring, and the page
// shows the layer only in biking's own Intersections view, labeled as uncertain. The scoring itself is tested in
// lib/tests/test_bike_corners.py.
//   node tests/bike-corners-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";
import { bikeCorners, countsText, BIKE_CORNERS_HEAD, BIKE_CORNERS_JS } from "../src/bike-corners.mjs";
import { seqKeyHtml } from "../src/seq-key.mjs";

const at = (p) => new URL(p, import.meta.url), json = (p) => JSON.parse(fs.readFileSync(at(p), "utf8"));
const d = json("../data/comfort-map/bike-corners.json"), B = bikeCorners(seqKeyHtml), N = d.r.length;
const text = (h) => parseHTML(`<div>${h.replaceAll("</p>", " </p>")}</div>`).document.querySelector("div").textContent.replace(/\s+/g, " ").trim();

// ---- "why are there so many missing intersections?" (Bryan, 2026-12-23): of the corners with a street to cross, no more
// than 3 in 100 have no color
const why = (i) => d.why_codes[d.why[i]], marks = d.r.map((_, i) => B.mark(d, i)), blank = (i) => /^no_(crossing|corner)$/.test(why(i));
const toCross = marks.filter((_, i) => !blank(i)).length, noColor = marks.filter((m, i) => !blank(i) && !m.v).length;
assert.ok(toCross > 6500, `only ${toCross} corners with a street to cross`);
assert.ok(noColor / toCross < 0.03, `${noColor} of ${toCross} corners with a street to cross have no color`);
// and the map has a point for every place, each in just one layer, so a tap opens the place tapped (14th and Ramona opened
// 14th and Rosemont, 55 feet away)
const points = B.features(d, () => [0, 0]).features, inLayer = (c) => points.filter((f) => f.properties.c === c).length;
assert.equal(points.length, N);
assert.equal(inLayer("none"), noColor, "a corner that isn't rated has no grey dot");
marks.forEach((m, i) => { assert.equal(m.c === "empty", why(i) === "no_crossing", `corner ${d.node[i]}: a ring for another reason`); assert.equal(m.c === "off", why(i) === "no_corner", `corner ${d.node[i]}: no mark for another reason`); });

// ---- "too complicated" (same comment): the key is a title, three classes, a grey dot and a hollow ring, with no
// ranges, percentages or question marks
const key = parseHTML(`<div id="k">${B.legendHtml()}</div>`).document.getElementById("k");
assert.equal(key.querySelectorAll("h2").length, 1, "the key has more than one title");
assert.equal(key.querySelectorAll(".seq-key .sk-c").length, 3, "the key isn't three classes on the site's range key");
const lines = [...key.querySelectorAll("li")].map((e) => e.textContent.trim());
assert.deepEqual(lines, ["Fine for most adults", "Confident riders only", "Only the most assertive", "Not rated", "Nothing to cross"]);
assert.ok(lines.length <= 5 && !/[0-9%?]/.test(text(B.legendHtml())), "a number, percentage or question mark in the key");
assert.match(text(B.legendHtml()), /New and uncertain/);
assert.ok(!key.querySelector("wa-slider"), "the key has a slider that does nothing");
assert.deepEqual([...new Set(marks.map((m) => m.v))].sort(), [0, 1, 2, 3], "the map draws something other than three classes and grey");

// ---- the data
for (const k of ["node", "pt", "control", "why", "x", "s"]) assert.equal(d[k].length, N, `column ${k} is short`);
assert.equal(new Set(d.node).size, N, "a corner is in the file twice");
const corners = new Set(json("../data/comfort-map/corners.json").node);
assert.ok(d.node.filter((n) => corners.has(n)).length / N > 0.99, "corners don't match the map's");
const CLASS = { 1: 1, 2: 1, 3: 2, 4: 3 }, counts = {};
for (let i = 0; i < N; i++) {
  counts[marks[i].c] = (counts[marks[i].c] || 0) + 1;
  if (d.control[i] >= 2) assert.equal(marks[i].c, "fine", `corner ${d.node[i]}: a signal or all-way stop that isn't fine`);
  if (why(i) === "crossing") assert.equal(marks[i].v, CLASS[Math.max(...d.x[i].map((x) => x[1]))], `corner ${d.node[i]}: not its hardest crossing's class`);
}
for (const [level, v] of Object.entries(CLASS)) assert.equal(B.levelColor(+level), B.COLORS[v - 1], "a crossing's bar and its corner's disc disagree");

// ---- the words
assert.ok(!/—|–/.test(BIKE_CORNERS_HEAD), "a dash in the layer's words");
const at17 = (st) => { const i = d.s.findIndex((s) => { const n = s.map((k) => d.names[k]); return n.includes("17TH ST") && n.includes(st); }); assert.ok(i >= 0, st); const p = B.panel(d, i, (s) => s); return { ...p, text: text(p.html) }; };
const mon = at17("MONUMENT WAY"), ord = at17("ORD ST"), val = at17("VALENCIA ST"), shot = at17("SHOTWELL ST");
assert.equal(mon.big, "Confident riders only"); assert.equal(mon.sub, "Crossing 17TH ST is the hard one");
assert.match(mon.text, /^Cars on 17TH ST don't have to stop\. It has 2 lanes and about [\d,]+ cars a day\. Nobody has counted the cars on this block, so that's the middle of our estimate\. The low end would make this corner fine for most adults\./);
assert.equal(ord.big, "Fine for most adults"); assert.ok(!/Nobody has counted/.test(ord.text), "a counted street called an estimate");
assert.match(val.text, /^We assume cars turn right at 22 mph or less/); assert.equal(val.sub, "Assumed, because it has a signal");
assert.equal(shot.big, "Not rated"); assert.match(shot.text, /one side is missing/);
for (let i = 0; i < N; i++) {
  const p = B.panel(d, i, (s) => s), t = text(p.html), all = p.big + p.sub + p.html;
  assert.ok(!/undefined|NaN|null/.test(all), `corner ${d.node[i]}: ${all.slice(0, 200)}`);
  assert.ok(t.split(" ").length <= 70, `corner ${d.node[i]}: its details run to ${t.split(" ").length} words`);
  assert.ok(!/[Ll]evel \d|\d to \d/.test(p.big + p.sub + t), `corner ${d.node[i]}: a level or range in its details`);
  // a rating that comes from the signal or the stop signs alone says it's assumed, right under it, and nothing in its
  // details argues with it (a survey line at every signal said 35% were comfortable)
  const assumed = { signal: "Assumed, because it has a signal", all_way: "Assumed, because every car stops", pending: "Assumed, because the city planned a signal here" }[why(i)];
  if (assumed) assert.equal(p.sub, assumed, `corner ${d.node[i]}: an assumed rating that doesn't say so`); else assert.ok(!/Assumed/.test(p.sub));
  assert.ok(!/survey|%/i.test(t), `corner ${d.node[i]}: ${t}`);
  if (why(i) === "lists_disagree") assert.ok(!/^No /.test(p.control), `corner ${d.node[i]}: "${p.control}" above a stop sign the city lists`);
  if (why(i) === "lists_disagree") assert.equal(t, "The city's stop sign and one-way lists disagree here.");
  // an estimate that could change the color says so, and one that couldn't doesn't
  if (why(i) === "crossing" && d.x[i][0][2] === "gap" && d.x[i][0][5] !== "count") {
    const e = [0, 1].map((k) => CLASS[Math.max(...d.x[i].map((x) => (x[9] || [x[1], x[1]])[k]))]);
    assert.equal(/ end would make this corner/.test(t), e[0] !== e[1], `corner ${d.node[i]}: ${t}`);
  }
}

// ---- the marks: the fine ones are quieter than the hard ones, and grey is the smallest, at every zoom
{
  const L = {};
  B.addTo({ addSource() {}, addLayer(l) { L[l.id] = l; } }, "bx", { features: [] }, "land", [[11, 1.64], [14, 4.37], [17, 9.56]]);
  assert.deepEqual(Object.keys(L), ["bx-off", "bx-empty", "bx-none", "bx"]);
  for (const id of ["bx-off", "bx-empty", "bx-none"]) assert.deepEqual(L[id].filter, ["==", ["get", "c"], id.slice(3)]);
  assert.equal(L["bx-off"].paint["circle-opacity"], 0, "a place with no mark draws one");
  const r = L.bx.paint["circle-radius"], g = L["bx-none"].paint["circle-radius"];
  for (let k = 4; k < r.length; k += 2) { const [, , , fine, , conf, hard] = r[k]; assert.ok(g[k] < conf && g[k] <= fine * 1.1 && fine < conf && conf < hard, `sizes at zoom ${r[k - 1]}: ${g[k]}, ${fine}, ${conf}, ${hard}`); }
  assert.equal(L.bx.minzoom, undefined); assert.equal(L["bx-none"].minzoom, undefined);
}
assert.match(BIKE_CORNERS_JS, /\)\(function seqKeyHtml/, "the page's copy has no range key");

// ---- About's counts are the file's own
{
  const about = countsText(d.meta.counts), n = (x) => x.toLocaleString("en-US");
  for (const x of [N, inLayer("fine") + inLayer("confident") + inLayer("assertive"), inLayer("none"), inLayer("empty"), inLayer("off")]) assert.ok(about.includes(n(x)), `${n(x)} isn't in: ${about}`);
  const page = await (await import("../src/pages/transportation-comfort-map-about.mjs")).render();
  assert.ok(page.includes(about) && !page.includes("__BIKE_CORNER"), "About doesn't print the counts");
}

// ---- the page
const html = fs.readFileSync(at("../data/comfort-map/page.html"), "utf8");
assert.match(html, /data-lay="streets" aria-pressed="true"/, "the map must open on streets");
assert.match(html, /mode = "bike", lay = "streets"/);
assert.match(html, /function bxOn\(\) \{ return mode === "bike" && topLay === "comfort" && lay !== "streets"; \}/);
assert.match(html, /lay = !STORY && \(st\.crossings/, "a story may not draw the trial layer");
console.log(`bike-corners-test: ok (${N} corners, ${JSON.stringify(counts)})`);
