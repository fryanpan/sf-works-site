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

// About the data, and the injury drawing still lifts cleanly from the Street Safety map.
assert.match(L.about([L.item("slow", { data: fc(), asOf: "November 2026" })]), /^<li>Slow Streets: <a href="https:\/\/data\.sfgov\.org\/d\/hkz3-itiu"[^>]*>DataSF hkz3-itiu<\/a>, November 2026\.<\/li>$/);
assert.throws(() => injuryDrawing("nothing here"), /changed shape/);
assert.ok(!/fetch\(/.test(MAP_LAYERS_JS), "a board frame refuses fetch");

console.log(`ok: ${LAYER_IDS.length} reusable map layers, ${ids.length} MapLibre layers`);
