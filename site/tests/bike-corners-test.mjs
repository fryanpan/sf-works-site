// The trial biking layer at corners (site/data/comfort-map/bike-corners.json, drawn by site/src/bike-corners.mjs):
// its data keeps the two measures apart, every corner has a result or a reason, and the page shows it only in biking's
// own Intersections view, labeled as uncertain. The scoring itself is tested in lib/tests/test_bike_corners.py.
//   node tests/bike-corners-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";
import { bikeCorners, BIKE_CORNERS_HEAD, BIKE_CORNERS_JS } from "../src/bike-corners.mjs";
import { seqKeyHtml } from "../src/seq-key.mjs";

const at = (p) => new URL(p, import.meta.url), json = (p) => JSON.parse(fs.readFileSync(at(p), "utf8"));
const d = json("../data/comfort-map/bike-corners.json"), B = bikeCorners(seqKeyHtml), N = d.r.length;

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
    assert.equal(m.c, "level"); assert.equal(m.label, m.lo === m.hi ? r : `${m.lo} to ${m.hi}`); assert.ok(m.lo <= +r && +r <= m.hi, `corner ${d.node[i]}: its level is outside its range`);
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
assert.ok(!/—|–/.test(BIKE_CORNERS_HEAD), "a dash in the layer's words");
const text = (h) => parseHTML(`<div>${h}</div>`).document.querySelector("div").textContent.replace(/\s+/g, " ").trim();
// the rendered key: three headings, the survey's share under its own, the grey dot's line, the site's range key
const keyDoc = parseHTML(`<div id="k">${B.legendHtml()}</div>`).document, heads = [...keyDoc.querySelectorAll("h2")].map((h) => h.textContent);
assert.deepEqual(heads, ["Who a Crossing Suits New and uncertain", "Share Comfortable in a Survey", "Not Scored"]);
const under = (k) => { let t = "", e = keyDoc.querySelectorAll("h2")[k].nextElementSibling; while (e && e.tagName !== "H2") { t += " " + e.textContent; e = e.nextElementSibling; } return t.replace(/\s+/g, " ").trim(); };
assert.equal(keyDoc.querySelectorAll(".seq-key .sk-c").length, 4, "the levels aren't on the site's range key");
assert.ok(!keyDoc.querySelector("wa-slider"), "the key has a slider that does nothing");
assert.match(under(0), /^1 Children ?2 Most adults ?3 Confident riders ?4 Only the most assertive/); assert.ok(!/%/.test(under(0)), "a share under the levels");
assert.match(under(1), /37%.*Don't compare it with the levels/);
assert.match(under(2), /Half of SF's corners aren't scored, mostly signals and all-way stops\./);
// and what the key says is so
const gone = N - ["1", "2", "3", "4", ...SURVEYS].reduce((t, k) => t + (counts[k] || 0), 0);
assert.ok(gone / N > 0.45 && gone / N < 0.55, `${gone} of ${N} corners aren't scored, not half`);
assert.ok((counts.signal + counts.all_way) / gone > 0.7, "not mostly signals and all-way stops");
assert.ok(SURVEYS.some((k) => B.mark(d, d.r.findIndex((r) => d.results[r] === k)).label === "37%"), "the key's share isn't on the map");
assert.equal(text(B.stripHtml()), "Crossing level1234easy to hardnot scored");

// what a corner's panel says
const at17 = (st) => { const i = d.s.findIndex((s) => { const n = s.map((k) => d.names[k]); return n.includes("17TH ST") && n.includes(st); }); assert.ok(i >= 0, st); const p = B.panel(d, i, (s) => s); return { big: p.big, sub: p.sub, text: text(p.html), html: p.html, mark: B.mark(d, i) }; };
const hoff = at17("HOFF ST"), alb = at17("ALBION ST"), mon = at17("MONUMENT WAY"), shot = at17("SHOTWELL ST"), val = at17("VALENCIA ST"), ord = at17("ORD ST");
assert.equal(hoff.sub, "Suits children at best, most adults at worst"); assert.equal(hoff.big, "Crossing 17TH ST: level 1 to 2"); assert.equal(hoff.mark.label, "1 to 2");
assert.match(hoff.text, /This isn't about riding along 17TH ST\. There you go first: HOFF ST has the stop sign\./);
assert.match(hoff.text, /Nobody has counted cars on this block of 17TH ST\. Our estimate of 9,4\d0 gives level 2, and its likely range runs from level 1 to 2\./);
assert.match(hoff.text, /estimated by the county's traffic model, 2019 or earlier/);
for (const p of [alb, mon]) { assert.match(p.text, /no stop sign at this corner, so we can't say who goes first/); assert.ok(!/you go first/.test(p.text)); }
assert.equal(mon.big, "Crossing 17TH ST: level 2 to 3"); assert.equal(ord.big, "Crossing 17TH ST: level 2"); assert.match(ord.text, /, counted/);
assert.equal(shot.big, "Not scored"); assert.match(shot.text, /one approach has none\. One may be missing/);
assert.equal(val.big, "Not scored"); assert.match(val.text, /paint and plastic posts/); assert.match(val.html, /sfmta\.com\/media\/41107/);
const v18 = B.panel(d, d.s.findIndex((s) => { const n = s.map((k) => d.names[k]); return n.includes("18TH ST") && n.includes("VALENCIA ST"); }), (s) => s);
assert.match(text(v18.html), /^The city's list predates the 2025 rebuild here/);
for (let i = 0; i < N; i++) {
  const p = B.panel(d, i, (s) => s), m = B.mark(d, i);
  if (m.c === "level") { assert.match(p.big, /^Crossing .+: level [1-4]( to [2-4])?$/); assert.match(p.html, /Peter Furth/); assert.match(p.html, /What We Don't Know/); assert.ok(!/% of people|comfortable/.test(p.html)); }
  else if (m.c === "share") { assert.match(p.big, /^\d+%$/); assert.match(p.html, /Portland State/); assert.match(p.html, /What We Don't Know/); assert.ok(!/[Ll]evel \d/.test(p.html + p.big)); }
  else { assert.equal(p.big, "Not scored"); assert.ok(p.html.length > 20); }
  assert.ok(!/undefined|NaN|null/.test(p.big + p.sub + p.html), `corner ${d.node[i]}: ${p.html.slice(0, 200)}`);
}

// ---- the marks: every corner at every zoom, the numbers and boxes over the basemap's street names
{
  const L = {}, order = ["land", "highway-name-major"], on = {};
  const ctx = new Proxy({}, { get: (t, k) => k === "getImageData" ? () => ({}) : () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  const map = { addImage() {}, addSource() {}, addLayer(l, under) { L[l.id] = l; under ? order.splice(order.indexOf(under), 0, l.id) : order.push(l.id); }, getLayer: (id) => L[id], getStyle: () => ({ layers: order.map((id) => ({ id })) }),
    moveLayer(id) { order.splice(order.indexOf(id), 1); order.push(id); }, on(e, f) { (on[e] = on[e] || []).push(f); } };
  B.addTo(map, "bx", { features: [] }, "land", [[11, 2], [17, 10]]);
  delete globalThis.document;
  assert.equal(L["bx-none"].minzoom, undefined, "a corner with no score is missing when zoomed out");
  assert.equal(L.bx.minzoom, undefined);
  assert.deepEqual(L["bx-none"].filter[2], ["literal", ["none", "ask"]], "a bike signal we can't read has no dot when zoomed out");
  assert.ok(L["bx-none"].paint["circle-radius"][4] >= 1.5, "the grey dots are too small to see across all of SF");
  assert.ok(!L["bx-n"].layout["text-allow-overlap"] && !L["bx-n"].layout["icon-allow-overlap"], "two close corners print on each other");
  const below = () => Math.max(...order.map((id, k) => (/^highway-name-/.test(id) ? k : -1)));
  for (const id of ["bx-n", "bx-box"]) assert.ok(order.indexOf(id) > below(), `${id} is under the street names`);
  order.push("highway-name-minor"); on.sfbasemap.forEach((f) => f());   // the basemap falls back and adds its names again
  for (const id of ["bx-n", "bx-box"]) assert.ok(order.indexOf(id) > below(), `${id} is under the street names after the basemap changes`);
}
assert.match(BIKE_CORNERS_JS, /\)\(function seqKeyHtml/, "the page's copy has no range key");

// ---- the page
const html = fs.readFileSync(at("../data/comfort-map/page.html"), "utf8");
assert.match(html, /data-lay="streets" aria-pressed="true"/, "the map must open on streets");
assert.match(html, /mode = "bike", lay = "streets"/);
assert.match(html, /function bxOn\(\) \{ return mode === "bike" && topLay === "comfort" && lay !== "streets"; \}/);
assert.match(html, /lay = !STORY && \(st\.crossings/, "a story may not draw the trial layer");
console.log(`bike-corners-test: ok (${N} corners, ${JSON.stringify(counts)})`);
