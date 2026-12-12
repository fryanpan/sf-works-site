#!/usr/bin/env node
// Tests the reusable map layers (src/map-layers): every definition builds layers MapLibre's style spec allows (each
// paint and layout property belongs to its layer's type, each source is there), the parameters reach the layers, and the loader draws in the order a map asks for.
// Bryan, 2026-12-09: "can we come up with a reusable, parameterized layer definition so that we can bring whatever
// layers up in whatever map whenever needed?"
//
//   node site/tests/map-layers-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { MAP_LAYERS_JS, LAYER_IDS, injuryDrawing } from "../src/map-layers/index.mjs";

// The browser's script, with a canvas that draws nothing (the injury icons).
const canvas = () => ({ getContext: () => new Proxy({}, { get: () => () => ({}), set: () => true }), toDataURL: () => "data:," });
const el = { getBoundingClientRect: () => ({ width: 1366 }) };
const ctx = { document: { documentElement: el, createElement: canvas }, matchMedia: () => ({ matches: false }) };
ctx.window = ctx;
vm.runInNewContext(MAP_LAYERS_JS.replace(/^<script>|<\/script>$/g, ""), ctx);
const L = ctx.mapLayers;
const plain = (x) => JSON.parse(JSON.stringify(x));
const fc = (...f) => ({ type: "FeatureCollection", features: f });
const pt = (c, p = {}) => ({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: c } });

// Every layer builds, as valid MapLibre style, with a short label and a swatch.
assert.ok(LAYER_IDS.length >= 18 && !LAYER_IDS.includes("report-heat"));
const all = LAYER_IDS.map((id) => L.item(id, { data: fc() }));
for (const it of all) {
  assert.ok(it.label && it.label.split(/\s+/).length <= 5, `${it.id}: label "${it.label}"`);
  assert.ok(it.swatch.startsWith('<i class="sw') && !/[{}]|undefined/.test(it.swatch + it.keyHtml), `${it.id}: ${it.swatch} ${it.keyHtml}`);
  assert.ok(it.layers.length && !it.on, `${it.id}: no layers, or on without being asked`);
  for (const c of it.click) assert.ok(it.layerIds.includes(c), `${it.id}: taps answer on ${c}, which isn't one of its layers`);
  assert.ok(!JSON.stringify(it.layers).includes('"param"'), `${it.id}: a parameter was left unfilled`);
  for (const l of plain(it.layers).filter((x) => !it.draw[x.id])) {
    const own = l.type === "symbol" ? /^(text|icon|symbol)-/ : new RegExp(`^${l.type}-`);
    assert.ok(["fill", "line", "circle", "heatmap", "symbol"].includes(l.type) && it.sources[l.source], `${l.id}: type ${l.type}, source ${l.source}`);
    for (const k of [...Object.keys(l.paint || {}), ...Object.keys(l.layout || {})]) assert.match(k, own, `${l.id}: ${k} on a ${l.type} layer`);
  }
}
const ids = all.flatMap((it) => plain(it.layerIds));
assert.equal(new Set(ids).size, ids.length, "two layers share a MapLibre id");

// Parameters: colours, thresholds, label zoom, paint, words, on at start.
const old = L.item("old", { data: fc(), colors: ["#111111", "#222222"], breaks: [9], on: true, label: "Older neighbors", paint: { old: { "fill-opacity": 0.2 } } });
assert.deepEqual(plain(old.layers[0].paint), { "fill-color": ["step", ["get", "old"], "#111111", 9, "#222222"], "fill-opacity": 0.2 });
assert.ok(old.on && old.label === "Older neighbors" && old.keyHtml.includes("#222222") && old.keyHtml.includes(">9<"));
assert.equal(L.item("schools", { data: fc(), labelZoom: 12 }).layers[1].minzoom, 12);
assert.equal(L.item("schools", { data: fc() }).layers[1].minzoom, 15.3, "an override leaked into the definition");
assert.deepEqual(plain(L.item("dbl", { data: fc() }).layerIds), ["dbl-heat", "dbl-pt"]);
assert.throws(() => L.item("nosuch"), /no map layer named nosuch/);

// A subset: by the map's bounds, and by a MapLibre filter that joins the layer's own.
const two = fc(pt([-122.42, 37.76], { name: "in" }), pt([-122.5, 37.7], { name: "out" }));
assert.deepEqual(plain(L.item("rail", { data: two, bounds: [-122.45, 37.75, -122.38, 37.79] }).sources.rail.features.map((f) => f.properties.name)), ["in"]);
assert.deepEqual(plain(L.item("bike-aaa", { data: fc(), where: ["==", ["get", "yr"], 2025] }).layers[0].filter), ["all", ["==", ["get", "tier"], "aaa"], ["==", ["get", "yr"], 2025]]);

// Cards.
const card = (id, params, layer, p) => plain(L.cardFor([L.item(id, { data: fc(), ...params })], layer, p));
assert.deepEqual(card("schools", { from: "17th St" }, "schools", { name: "X", pub: "Public", ft: 1234, grades: "K-5" }), { eyebrow: "Public school", title: "X", fig: "1,200 ft", cap: "from 17th St", more: "Grades K-5" });
assert.equal(card("schools", {}, "schools", { name: "X", pub: "Public", grades: "K-5" }).fig, undefined);
assert.equal(card("muni", {}, "routes", { route: "N", y: 0 }).eyebrow, "Muni Metro");
assert.equal(card("muni", { card: false }, "routes", {}), null);
assert.equal(card("old", {}, "old-edge", {}), null, "an edge answers a tap");
const hurt = fc(pt([0, 0], { id: "a", k: 1, u: "Walking", when: "2021", where: "W", what: "w", mi: 1, si: 0 }), pt([0, 0], { id: "a", k: 0, u: "Biking", when: "2022", where: "W", what: "x", mi: 1, si: 0 }));
assert.equal(card("inj", { data: hurt }, "inj-fan", { id: "a" }).title, "2 people hurt here");
assert.deepEqual(plain(L.item("inj", { data: hurt }).sources.inj.features.map((f) => f.properties.sp)), ["walk-adult-k", "bike-s"]);

// Drawing: MapLibre is called in the order asked for, or areas, heat, lines, points, labels.
const draw = (items, opts) => { const out = [], src = {}; L.add({ getSource: (s) => src[s], addSource: (s, d) => { src[s] = d; }, addLayer: (l) => out.push(l.id), hasImage: () => true }, items, opts); return [out, Object.keys(src)]; };
const pair = [L.item("rail", { data: fc() }), L.item("cor", { data: fc() })];
assert.deepEqual(draw(pair)[0], ["cor", "cor-edge", "rail", "rail-lab", "cor-lab"]);
assert.deepEqual(draw(pair, { order: ["rail-lab", "rail", "cor-lab", "cor-edge", "cor"] })[0], ["rail-lab", "rail", "cor-lab", "cor-edge", "cor"]);
assert.throws(() => draw(pair, { order: ["rail"] }), /not listed rail-lab, cor, cor-edge, cor-lab/);
assert.deepEqual(draw([L.item("trf", { data: fc() }), L.item("cap", { data: fc() })])[1], ["traffic"], "two layers on one source add it once");
assert.deepEqual(draw([L.item({ id: "mine", sources: { m: fc }, layers: [{ id: "m", type: "line", source: "m" }] })])[0], ["m"]);

// The standard injury layer (Bryan, 2026-12-10, thread k29bdewduktq: "Make that the standard injury layer with a shared
// implementation"): every map that shows injuries draws them with injuryLayer, and no other file holds a heat map of its
// own. The Street Safety map is the one the shared layer's drawing is lifted from.
{
  const ROOT = path.resolve(import.meta.dirname, "../.."), src = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const INJURY_MAPS = ["tools/travel/comfort-map.html", "site/data/comfort-map/page.html", "tools/street-safety/side-street-traffic.py", "site/data/side-street-traffic/page.html",
    "site/data/embeds/side-street-traffic.html", "site/src/traffic-map/map.js", "site/src/pages/transportation-school-trips.mjs", "site/src/injury-page.mjs"];
  for (const f of INJURY_MAPS) {
    assert.match(src(f), /injuryLayer\.add\(/, `${f}: its injuries aren't the shared layer`);
    // the embed and no other carries the shared layer's own code inline
    if (!f.includes("/embeds/")) assert.ok(!/type: ?"heatmap", (id|source)|id: "inj", type: "(heatmap|circle)"/.test(src(f).replace(/var heat = function \(k\) \{ return \{ type: "heatmap", id: "heat", name/, "")), `${f}: a heat map of its own`);
  }
  const I = ctx.injuryLayer, hi = ctx.injuryDrawing(el);
  // One icon a person: road user and severity pick it, everyone at one corner fans out, the worst hurt on top.
  const F = plain(I.features([{ c: [0, 0], sv: 3, u: "Walking" }, { c: [0, 0], sv: 0, u: "Walking" }, { c: [1, 1], sv: 1, u: "Biking" }, { c: [2, 2], sv: 2, u: "Other" }], hi.lightIcon));
  assert.deepEqual(F.map((f) => [f.properties.sp, f.properties.si]), [["walk-adult-p", 0], ["walk-adult-k", 1], ["bike-s", 0], ["dot-v", 0]]);
  assert.ok(F.every((f) => Object.keys(hi.sprites).includes(f.properties.sp)), "an icon that isn't drawn");
  // Heat or icons at every zoom: the icons are full where the heat begins to go.
  const [h, p] = plain(I.crossfade(hi.layers.filter((l) => l.id === "heat" || l.id === "fan"), hi.zoom));
  assert.ok(p.minzoom < hi.zoom && hi.zoom < h.maxzoom, `icons from ${p.minzoom}, heat to ${h.maxzoom}`);
  const at = (e, z) => { const [a, va, b, vb] = e.slice(3); return z <= a ? va : z >= b ? vb : va + (vb - va) * (z - a) / (b - a); };
  for (let z = 12; z < 18; z += 0.01) {
    const heat = z < h.maxzoom ? at(h.paint["heatmap-opacity"], z) : 0, people = z >= p.minzoom ? at(p.paint["icon-opacity"], z) : 0;
    assert.ok(Math.max(heat, people) >= 0.5, `zoom ${z.toFixed(2)}: heat ${heat}, icons ${people}`);
  }
  assert.deepEqual(plain(I.decode([[0, 0], [1, 1]], "ag")), [{ c: [0, 0], sv: 0, u: "Walking" }, { c: [1, 1], sv: 2, u: "Biking" }]);
  // Every injured person on the traffic map has a letter.
  const T = JSON.parse(src("site/data/side-street-traffic/data.json")).inj;
  assert.equal(T.who.length, T.level.length);
  assert.ok([...T.who].every((c, i) => (c.charCodeAt(0) - 97) % 4 === T.level[i]), "a letter's severity isn't the person's");
}

// The School Trips map colours each kid's icon by how badly they were hurt, like the other maps' icons.
{
  const pts = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../data/school-sim/injuries.json"), "utf8")).pts, page = fs.readFileSync(path.join(import.meta.dirname, "../src/pages/transportation-school-trips.mjs"), "utf8");
  assert.ok(pts.every((p) => p.length === 5 && [0, 1, 2, 3].includes(p[4])) && new Set(pts.map((p) => p[4])).size === 4, "a kid with no severity");
  const icon = /icon: ("walk-kid-" \+ "ksvp"\[p\[4\]\])/.exec(page);
  assert.ok(icon && /sv: p\[4\]/.test(page), "the School Trips map doesn't draw a kid's severity");
  const have = Object.keys(ctx.injuryDrawing(el).sprites), want = new Set(pts.map((p) => new Function("p", "return " + icon[1])(p)));
  assert.deepEqual([...want].filter((k) => !have.includes(k)), [], "an icon the injury layer doesn't draw");
}

// About the data, and the injury drawing still lifts cleanly from the Street Safety map.
assert.match(L.about([L.item("slow", { data: fc(), asOf: "November 2026" })]), /^<li>Slow Streets: <a href="https:\/\/data\.sfgov\.org\/d\/hkz3-itiu"[^>]*>DataSF hkz3-itiu<\/a>, November 2026\.<\/li>$/);
assert.throws(() => injuryDrawing("nothing here"), /changed shape/);
assert.ok(!/fetch\(/.test(MAP_LAYERS_JS), "a board frame refuses fetch");

console.log(`ok: ${LAYER_IDS.length} reusable map layers, ${ids.length} MapLibre layers`);
