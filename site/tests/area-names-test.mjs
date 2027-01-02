#!/usr/bin/env node
// The area search on the maps (src/area-select.mjs areaFilter()) takes the names people use, not only the City's list: "dogpatch" finds
// Potrero Hill and says why. Each name goes only to areas that hold it (src/area-names.json, tools/neighborhoods/area-names.py), and
// Enter picks an area only when one is left or a name is typed in full, so "sunset" doesn't pick Inner Sunset.
//
//   node site/tests/area-names-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { ROOT } from "../scripts/lib/repo.mjs";
import { areaControl, areaOptions, AREA_FILTER_JS, AREA_JS, findPicker } from "../src/area-select.mjs";

const NAMES = JSON.parse(fs.readFileSync(new URL("../src/area-names.json", import.meta.url), "utf8"));
const HOODS = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOT, "data/extract/neighborhoods/analysis-neighborhoods.geojson"), "utf8")).features
  .map((f) => [f.properties.nhood, f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates]));
const inRing = ([x, y], r) => r.reduce((on, [xi, yi], i) => { const [xj, yj] = r[(i + r.length - 1) % r.length]; return (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi ? !on : on; }, false);
const holds = (hood, at) => HOODS[hood].some(([out, ...holes]) => inRing(at, out) && !holes.some((h) => inRing(at, h)));

// every name's point is inside the area it's listed under, and no other
const labels = new Set(areaOptions().map((o) => o.label));
for (const [name, areas] of Object.entries(NAMES)) {
  assert.ok(!labels.has(name), `${name} is an area's own name`);
  for (const [area, x] of Object.entries(areas)) {
    assert.ok(labels.has(area), `${name}: no area called ${area}`);
    assert.deepEqual(Object.keys(HOODS).filter((h) => holds(h, x.at)), [area], `${name}'s point is in ${area}`);
    assert.ok(x.how === "same" || x.share >= 0.2 && (x.how === "whole") === (x.share >= 0.9), `${name} in ${area}: ${x.share}, ${x.how}`);
  }
}

const { document } = parseHTML(`<body>${areaControl()}</body>`);
const filter = new Function("document", `${AREA_FILTER_JS}; return areaFilter;`)(document);
const opts = [...document.querySelectorAll(".ss-opt")];
const ask = (q) => { const got = filter(opts, q, (o) => o.dataset.label), on = opts.filter((o) => o.style.display !== "none"); assert.equal(got.n, on.length); return { on: on.map((o) => o.dataset.label), sure: got.sure && got.sure.dataset.label, says: on.map((o) => o.textContent.replace(/\s+/g, " ").trim()) }; };

// each area by its own name, and each everyday name by itself: a name inside one area picks it on Enter
for (const o of areaOptions()) assert.equal(ask(o.label).sure, o.label, `${o.label} typed in full`);
for (const [name, areas] of Object.entries(NAMES)) {
  const got = ask(name), whole = Object.keys(areas).filter((a) => areas[a].how !== "part");
  for (const a of Object.keys(areas)) assert.ok(got.on.includes(a), `"${name}" finds ${a}`);
  if (whole.length) assert.equal(got.sure, whole[0], `"${name}" typed in full picks ${whole[0]}`);
  else if (got.on.length > 1) assert.equal(got.sure, null, `"${name}" is split, so it picks nothing by itself: ${got.on}`);
}
for (const [q, want] of [["outer sunset", "Sunset/Parkside"], ["parkside", "Sunset/Parkside"], ["soma", "South of Market"], ["fidi", "Financial District/South Beach"], ["dogpatch", "Potrero Hill"],
  ["the haight", "Haight Ashbury"], ["haight", "Haight Ashbury"], ["the mission", "Mission"], ["hunter's point", "Bayview Hunters Point"], ["saint francis wood", "West of Twin Peaks"], ["st francis wood", "West of Twin Peaks"],
  ["Fisherman’s Wharf", "North Beach"], ["bayview-hunters point", "Bayview Hunters Point"], ["viz valley", "Visitacion Valley"], ["union square", "Financial District/South Beach"], ["the east cut", "Financial District/South Beach"], ["District 9", "District 9"]])
  assert.equal(ask(q).sure, want, `"${q}" picks ${want}`);
// several choices: all show, and none is picked
for (const [q, both] of [["sunset", ["Inner Sunset", "Sunset/Parkside"]], ["the sunset", ["Inner Sunset", "Sunset/Parkside"]], ["richmond", ["Inner Richmond", "Outer Richmond"]], ["alamo square", ["Hayes Valley", "Western Addition"]], ["lower haight", ["Haight Ashbury", "Hayes Valley"]]]) {
  const got = ask(q); assert.deepEqual(got.on, both, `"${q}"`); assert.equal(got.sure, null, `"${q}" picks nothing by itself`);
}
// an option found by another name says so, and its own name doesn't
assert.deepEqual([ask("dogpatch").says, ask("alamo square").says, ask("potrero").says[0], ask("soma").says], [["Potrero Hill includes Dogpatch"], ["Hayes Valley includes part of Alamo Square", "Western Addition includes part of Alamo Square"], "Potrero Hill", ["South of Market"]]);
assert.ok(ask("").on.length === opts.length && ask("").sure === null && ask("zzz").on.length === 0 && ask("zzz").sure === null, "nothing typed shows all, and nonsense none");

// Enter in the shared picker: marks the first of several, and takes it on a second press; a sure one goes at once
const wired = (html, key) => {
  const { document: d, window: w } = parseHTML(`<body>${html}</body>`), picked = []; w.Element.prototype.scrollIntoView = () => {};
  new Function("document", "matchMedia", "pick", `${AREA_JS}; areaPicker(pick, ${JSON.stringify(key)});`)(d, () => ({ matches: false }), (v) => picked.push(v));
  const input = d.getElementById(`ss-${key}-find`), say = (type, k) => { const e = new w.Event(type, { bubbles: true, cancelable: true }); e.key = k; input.dispatchEvent(e); };
  return (q, presses) => { input.value = q; say("input"); picked.length = 0; for (let i = 0; i < presses; i++) say("keydown", "Enter"); return [...picked]; };
};
const area = wired(areaControl(), "area");
assert.deepEqual([area("sunset", 1), area("sunset", 2), area("dogpatch", 1), area("", 1)], [[], ["Inner_Sunset"], ["Potrero_Hill"], []]);
const line = wired(findPicker({ key: "line", label: "Line", find: "", none: "", groups: [{ title: "Lines", items: [["18", "18 46th Avenue"], ["8", "8 Bayshore"], ["8AX", "8AX Bayshore A Express"]].map(([value, label]) => ({ value, label })) }] }), "line");
assert.deepEqual([line("8", 1), line("bayshore", 1), line("46th", 1)], [["8"], [], ["18"]], "a bus line's own number picks it");
console.log(`ok: ${Object.keys(NAMES).length} everyday names, each in an area that holds it`);
