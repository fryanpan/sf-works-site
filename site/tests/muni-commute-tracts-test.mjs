#!/usr/bin/env node
// The Muni dashboard's commute maps by census tract (src/muni-community.mjs tractMaps, src/pages/transportation-muni.mjs).
// Bryan, 2026-12-14: "do all equity analyses by the smallest geographic area reasonable and compare across this unit.
// And also valid to compare against a citywide baseline. Please update the main muni dashboard to use census tract for
// the commute analyses", and, the same day: "a by census tract analysis of whether Muni plus walking are competitive
// with driving, small multiples style? Hide all traces of biking on that map."
//   - the commuters' row opens on tracts: four linked maps (standing room, average wait, time on Muni, Muni and walking
//     against driving), each drawing all 241 tracts;
//   - a tract under TRACT_FLOOR (30) routed riders shows "Too few riders" in the neutral fill, with no figure, on the
//     transit maps, and a tract under 30 commuters does the same on the Muni and walking map;
//   - each tract's hover panel sets its figures against all of SF's;
//   - the Muni and walking map has no bike in it anywhere: title, rule line, key, labels, panel bar;
//   - the high schoolers' maps stay on Analysis Neighborhoods (no tract maps);
//   - the tract floor is the pipeline's (tools/muni/crowded-commutes.py TRACT_FLOOR), the access colours are the
//     convenience map's (SRAMP) Muni + walk set, every rider map is on the one diverging palette (DIVERGING), three
//     classes better than SF and three worse with SF's figure the middle boundary, marked on its key, and each panel bar
//     takes its area's colour on that measure's map.
//
//   node site/tests/muni-commute-tracts-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const S = (f) => path.join(ROOT, "site", "src", f);
const front = await import(S("pages/transportation-muni.mjs"));
const C = await import(S("muni-community.mjs"));
const { crowdedCommutes, kpis, areaKey } = await import(S("muni-riders.mjs"));
const { TRACT_FLOOR } = await import(S("muni-crowded-commutes.mjs"));
const html = front.render();
const D = crowdedCommutes();
let n = 0; const ok = (m) => { n++; console.log(`ok   ${m}`); };

// ---- the pipeline's tracts -------------------------------------------------------------------------------------------
assert.equal(TRACT_FLOOR, 30);
assert.match(fs.readFileSync(path.join(ROOT, "tools", "muni", "crowded-commutes.py"), "utf8"), /^TRACT_FLOOR = 30$/m, "the pipeline's floor is the page's");
assert.equal(D.tracts.length, 241, "the data has the 241 tracts");
assert.equal(D.tract_floor, TRACT_FLOOR);
const few = D.tracts.filter((t) => t.rn < TRACT_FLOOR), enough = D.tracts.filter((t) => t.rn >= TRACT_FLOOR);
assert.ok(few.length > 0 && enough.length > 150, `${few.length} tracts under the floor, ${enough.length} over`);
assert.ok(D.city.access && D.city.access[1] > 0, "the city has a Muni and walking figure");
ok(`the data carries 241 tracts, ${few.length} of them under ${TRACT_FLOOR} routed riders`);

// ---- the commuters' row: tracts, four maps --------------------------------------------------------------------------
const blocks = html.split('<div class="mc-area" ').slice(1);
const commute = blocks[0].split('<h4 class="sub"')[0], school = blocks[1].split('<h4 class="sub"')[0];
const tractUnit = commute.split('<div class="mc-unit" data-level="tract">')[1].split('<div class="mc-unit" data-level="hood"')[0];
const maps = tractUnit.split('<div class="mc-map">').slice(1);
assert.equal(maps.length, 4, "four tract maps");
const titles = maps.map((m) => /<p class="mc-h">([^<]*)<\/p>/.exec(m)[1]);
assert.deepEqual(titles, ["Average wait, a day", "Time on a standing-room bus, a day", "Total time on transit, a day", "% Competitive with Driving"]);
const ids = new Set(D.tracts.map((t) => t.id));
for (const m of maps) {
  const drawn = new Set([...m.matchAll(/<path[^>]*data-d="(\d{11})"/g)].map((x) => x[1]));
  assert.equal(drawn.size, 241, `${drawn.size} tracts drawn`);
  for (const d of drawn) assert.ok(ids.has(d), `tract ${d} in the data`);
}
ok("the commuters' row opens on four tract maps, each drawing all 241 tracts");

// ---- too few riders: the neutral fill, "Too few riders", no figure --------------------------------------------------
const fillOf = (m, id) => { const p = new RegExp(`<path[^>]*fill="(#[0-9a-f]{6})"[^>]*data-d="${id}"`).exec(m) || new RegExp(`<path[^>]*data-d="${id}"[^>]*fill="(#[0-9a-f]{6})"`).exec(m); return p && p[1]; };
const label = (m) => /<svg[^>]*aria-label="([^"]*)"/.exec(m.split('<div class="mc-key">')[0])[1].replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const rows = C.riders("commute", D, "tract");
for (const [mi, m] of maps.slice(0, 3).entries()) {
  const L = label(m).replace(/\.$/, "");
  for (const t of few) {
    const r = rows.find((x) => x.id === t.id);
    assert.equal(fillOf(m, t.id), C.TOO_FEW, `map ${mi}: ${r.label} under the floor is the neutral fill`);
    const said = L.split("; ").find((x) => x.startsWith(`${r.label} `) || x.endsWith(`: ${r.label} Too few riders`) || x.includes(`. ${r.label} `));
    assert.ok(said && said.endsWith("Too few riders"), `map ${mi}: ${r.label} reads "Too few riders", got ${said}`);
    assert.doesNotMatch(said.slice(r.label.length), /\d/, `map ${mi}: ${r.label} prints no figure`);
  }
  // a tract with a figure is never the neutral fill
  for (const t of enough) {
    const r = rows.find((x) => x.id === t.id), v = [r.wait, r.crowd, r.ride][mi];   // the map order: average wait, standing-room minutes, time on transit
    if (v != null) assert.notEqual(fillOf(m, t.id), C.TOO_FEW, `map ${mi}: ${r.label} has a figure and a colour`);
  }
}
const PD = JSON.parse(/id="mc-panel-data">([\s\S]*?)<\/script>/.exec(html)[1]);
for (const t of few) {
  const a = PD.areas[areaKey("tract", t.id)];
  assert.ok(a, `the panel has tract ${t.id}`);
  assert.deepEqual(a.commute.slice(1, 5), [null, null, null, null], `tract ${t.id}: no figure in the panel`);
  assert.equal(a.commute[8], 1, `tract ${t.id}: the panel says too few riders`);
}
assert.match(commute, /Missing data \(too few riders or missing line data\)/, "the key names what the grey means");
ok("every tract under 30 routed riders is the neutral fill, reads \"Too few riders\" and has no figure, on the map and in the panel");

// the Muni and walking map's own floor: under 30 commuters (no such tract today, so a made-up one)
{
  const fake = { ...D.tracts[0], id: "06075999999", access: [5, 12], rn: 200 };
  const k = kpis(fake, "commute", "tract");
  assert.equal(k.access, null, "a tract with 12 commuters has no Muni and walking figure");
  assert.equal(k.why.access, "few");
  const D2 = { ...D, tracts: [...D.tracts.slice(1), fake].map((t) => (t.id === D.tracts[1].id ? { ...t, access: [3, 20] } : t)) };
  const r2 = C.riders("commute", D2, "tract");
  const col = { title: "% Competitive with Driving", value: (r) => r.access, main: (r) => String(Math.round(r.accessN * r.access)), small: (r) => `${Math.round(100 * r.access)}%`, none: (r) => C.whyNone(r.accessWhy), higher: true };
  const m = C.tractMaps(r2, [col], { label: "test" });
  assert.equal(fillOf(m, D.tracts[1].id), C.TOO_FEW, "a tract under 30 commuters is the neutral fill on the Muni and walking map");
  assert.match(label(m).replace(/\.$/, ""), new RegExp(`${r2.find((x) => x.id === D.tracts[1].id).label} Too few riders`), "and reads \"Too few riders\"");
}
ok("a tract under 30 commuters shows \"Too few riders\" with no figure on the Muni and walking map");

// ---- against all of SF ---------------------------------------------------------------------------------------------
{
  const src = /<script>\s*(window\.sfRiders = window\.sfRiders \|\| \(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/.exec(html);
  assert.ok(src, "the page carries the panel script");
  const ctx = { window: {}, document: {}, Math, String, JSON, Object, Array };
  vm.runInNewContext(src[1].replace(/^window\.sfRiders = window\.sfRiders \|\| /, "window.sfRiders = "), ctx);
  const el = { innerHTML: "", querySelector: () => null };
  // Bryan, 2026-12-15: "Simplify to match the 4 top metrics above, and lose as much of the text as possible and have
  // one single vertical reference line as SF average": the dashboard's panel (simple) is the area's name, then the four
  // maps' measures in the maps' order and titles, each its figure and one line at all of SF's, at every level
  const WANT = { commute: ["Average wait, a day", "Time on a standing-room bus, a day", "Total time on transit, a day", "% Competitive with Driving"],
    school: ["Average wait, a day", "Time on a standing-room bus, a day", "Total time on transit, a day"] };
  const t = enough.find((x) => PD.areas[areaKey("tract", x.id)].commute.slice(2, 5).every((v) => v != null));
  const hoodKey = areaKey("hood", D.hoods.find((h) => PD.areas[areaKey("hood", h.name)]?.school?.[3] != null).name);
  for (const [key, g] of [[areaKey("tract", t.id), "commute"], [hoodKey, "commute"], [hoodKey, "school"], ["district-3", "commute"], ["district-3", "school"]]) {
    ctx.window.sfRiders.panel(el, PD, key, g, { simple: true, access: g === "commute" });
    const h = el.innerHTML, labels = [...h.matchAll(/<span class="rp-l">([^<]*)<\/span>/g)].map((x) => x[1].replace(/&amp;/g, "&"));
    assert.deepEqual(labels, WANT[g], `${key} ${g}: the panel's bars are the maps' measures, in order`);
    const bars = h.split('<span class="rp-t"').slice(1).map((b) => b.split('<span class="rp-v">')[0]);
    assert.equal(bars.length, WANT[g].length);
    for (const [i, b] of bars.entries()) assert.equal((b.match(/class="rp-c"/g) || []).length, 1, `${key} ${g} ${labels[i]}: one SF line`);
    // SF's line sits mid-row on every row: each row's scale is 0 to twice SF's figure (Bryan, 2026-12-15)
    for (const [i, b] of bars.entries()) assert.match(b, /class="rp-c" style="left:50\.0%"/, `${key} ${g} ${labels[i]}: SF's line mid-row`);
    assert.equal((h.match(/SF avg/g) || []).length, 1, `${key} ${g}: "SF avg" once`);
    assert.doesNotMatch(h, /excess|riders we route|Top lines|transit commuters|high schoolers|black tick|On a standing-room bus/, `${key} ${g}: no extra figures or sentences`);
    assert.doesNotMatch(h, /bik/i, "no bike in the panel");
    assert.ok(h.includes(`<b>${PD.areas[key][g][3].toFixed(0)}</b> <small>min</small>`), `${key} ${g}: average wait in whole minutes`);
  }
  const f = few[0];
  ctx.window.sfRiders.panel(el, PD, areaKey("tract", f.id), "commute", { simple: true, access: true });
  assert.match(el.innerHTML, /Too few riders/, "a tract under the floor says too few riders in the panel");
  // the neighborhoods' panel on the other page stays as it was
  ctx.window.sfRiders.panel(el, PD, areaKey("hood", D.hoods[0].name), "commute", {});
  assert.match(el.innerHTML, /On a standing-room bus/, "the crowding map's panel stays as it was");
  assert.doesNotMatch(el.innerHTML, /Muni and walking/, "the crowding map's panel has no Muni and walking bar");
}
assert.match(html, /simple: true, access: g === "commute"/, "the dashboard asks for the simple panel at every level");
// Bryan, 2026-12-15: "use the same color scale for all and use a diverging categorical scale (with no middle) with the
// SF average in the middle and marked on each legend". Every rider map, at every level, both rows: six classes from the
// one palette, three each side of SF's figure, SF's label on the key, better than SF in the same blues on every map
{
  // each key is the site's stepped key (src/seq-key.mjs) with SF's figure as its mark
  const keys = [...html.matchAll(/<div class="seq-key mc-scale"[^>]*>[\s\S]*?<\/div><\/div>/g)].map((x) => x[0]);
  // commuters: 4 maps at 3 levels; high schoolers: 3 maps at 2 levels
  assert.equal(keys.length, 4 * 3 + 3 * 2, `${keys.length} rider map keys`);
  const allKeys = html.split('<div class="mc-key">').length - 1;
  assert.equal(keys.length, allKeys, "every rider map key is the shared stepped key");
  assert.doesNotMatch(html, /mc-div-key|mc-sf-label/, "no hand-built diverging key is left");
  const attr = (k, a) => JSON.parse(new RegExp(`${a}="([^"]*)"`).exec(k)[1].replace(/&quot;/g, '"'));
  for (const k of keys) {
    const cols = attr(k, "data-c"), b = attr(k, "data-b"), id = /data-k="([^"]*)"/.exec(k)[1];
    const fills = [...k.matchAll(/class="sk-c[^"]*" style="background:(#[0-9a-f]{6})"/g)].map((x) => x[1]);
    assert.equal(fills.length, 6, `${id}: six swatches`);
    assert.deepEqual(fills, cols, `${id}: the swatches are the key's colours`);
    assert.deepEqual(id === "access" ? fills.slice().reverse() : fills, C.DIVERGING, `${id}: the one shared palette, better than SF in blue`);
    assert.equal(b.length, 7, `${id}: seven bounds`);
    assert.doesNotMatch(k, /<wa-slider/, `${id}: no slider on a rider map's key`);
    // Bryan, 2026-12-15: "divide up the categorical chunks to round numbers ... I don't know why it goes from 11 to 11.2
    // to 12.6": every bound strictly above the last, and no label but SF's carries a decimal
    for (let i = 1; i < 7; i++) assert.ok(b[i] > b[i - 1], `${id}: bounds strictly increasing ${b}`);
    const labels = [...k.matchAll(/<span class="sk-l[^"]*" style="left:[\d.]+%">([^<]*)<\/span>/g)].map((x) => x[1]);
    assert.equal(labels.length, 7, `${id}: one number a boundary (${labels})`);
    assert.equal(labels[3], "", `${id}: SF's boundary prints its mark, not a number`);
    // the unit goes once, in SF's label (Bryan, 2026-12-15: "38 52 min ... looks like it's all jumbled together")
    for (const l of labels.filter((x, i) => i !== 3)) assert.match(l, /^\d+$/, `${id}: break label "${l}" is a bare whole number`);
    assert.ok(b[2] < b[3] && b[3] < b[4], `${id}: SF's figure strictly between the inner classes ${b}`);
    assert.match(k, /<span class="sk-t" style="left:50%"><\/span>/, `${id}: a tick at SF's boundary`);
    assert.equal((k.match(/class="sk-ml"/g) || []).length, 1, `${id}: one mark label`);
    assert.match(k, /class="sk-ml" style="left:50%">SF avg [\d.]+(?: min|%)<\/span>/, `${id}: an "SF avg" label`);
  }
  // SF's figure is the middle bound on the tract maps
  const city = C.riders("commute", D, "tract")[0];
  const tb = maps.map((m) => attr(m.split('<div class="mc-key">')[1], "data-b")[3]);
  assert.deepEqual(tb.map((v) => +v.toFixed(4)), [city.wait, city.crowd, city.ride, city.access].map((v) => +v.toFixed(4)), "SF's figure is the middle bound");
  // a panel bar takes the colour its area has on that measure's map
  const src = /<script>\s*(window\.sfRiders = window\.sfRiders \|\| \(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/.exec(html);
  const ctx = { window: {}, document: {}, Math, String, JSON, Object, Array };
  vm.runInNewContext(src[1].replace(/^window\.sfRiders = window\.sfRiders \|\| /, "window.sfRiders = "), ctx);
  const scales = {};
  for (const m of maps) { const k = m.split('<div class="mc-key">')[1]; scales[/data-k="([^"]*)"/.exec(k)[1]] = { b: attr(k, "data-b"), c: attr(k, "data-c") }; }
  const el = { innerHTML: "", querySelector: () => null };
  let checked = 0;
  for (const t of enough.slice(0, 60)) {
    ctx.window.sfRiders.panel(el, PD, areaKey("tract", t.id), "commute", { simple: true, access: true, scales });
    const bars = el.innerHTML.split('<span class="rp-t"').slice(1);
    for (const [i, bar] of bars.entries()) {
      const want = fillOf(maps[i], t.id), got = /class="rp-f" style="[^"]*background:(#[0-9a-f]{6})/.exec(bar);
      if (want === C.TOO_FEW) { assert.ok(!got, `tract ${t.id} bar ${i}: no bar where the map has no figure`); continue; }
      assert.ok(got, `tract ${t.id} bar ${i}: a coloured bar`);
      assert.equal(got[1], want, `tract ${t.id} bar ${i}: the bar's colour is the map's`);
      checked++;
    }
  }
  assert.ok(checked > 150, `${checked} bars checked`);
  assert.match(html, /scales: scales/, "the page passes each map's classes to the panel");
}
ok("every rider map's key has six classes from the one diverging palette, SF's figure at the middle, marked; panel bars take the map's colour");
ok("the dashboard's panel shows the four maps' measures in order, each with one SF average line");

// ---- no bike on the Muni and walking map -----------------------------------------------------------------------------
{
  const access = maps[3];
  assert.doesNotMatch(access, /bik/i, "no bike in the map, its rule line, key or labels");
  // the rule lives on the About page (Bryan, 2026-12-15: cut explanatory text under the maps)
  assert.doesNotMatch(access, /<p class="mc-rule">/, "no explanatory line under the map");
  const section = html.slice(html.indexOf('id="commute"'), html.indexOf('id="school"'));
  assert.doesNotMatch(section.replace(/<script[\s\S]*?<\/script>/g, ""), /bik/i, "no bike anywhere in the commute section");
  // the access figure is the convenience map's Muni + walk set (bits 1 and 4), not every mode
  assert.match(fs.readFileSync(path.join(ROOT, "tools", "muni", "crowded-commutes.py"), "utf8"), /^ACCESS_MASK = 1 \| 4$/m);
  assert.match(access, /data-k="access"/, "the Muni and walking map is on the shared diverging palette");
}
ok("the Muni and walking map has no bike in it, no rule line under it, and uses the convenience map's Muni + walk share");

// ---- high schoolers stay on neighborhoods ----------------------------------------------------------------------------
assert.doesNotMatch(school, /data-level="tract"/, "no tract maps for high schoolers");
assert.match(school, /<div class="mc-unit" data-level="hood" data-also="tract">/, "their neighborhood maps show under Tracts");
{
  const hm = school.split('<div class="mc-unit" data-level="hood" data-also="tract">')[1].split('<div class="mc-unit" data-level="district"')[0].split('<div class="mc-map">').slice(1);
  assert.equal(hm.length, 3);
  for (const m of hm) assert.equal(new Set([...m.matchAll(/<path[^>]*data-d="([^"]+)"/g)].map((x) => x[1])).size, 41, "41 neighborhoods");
}
ok("the high schoolers' maps stay on the 41 Analysis Neighborhoods");

// ---- the colours ----------------------------------------------------------------------------------------------------
{
  const t = fs.readFileSync(path.join(ROOT, "site", "tests", "map-contrast-test.mjs"), "utf8");
  assert.match(t, /Muni dashboard rider maps, diverging palette/, "the rider maps' palette is in the map contrast check");
}
ok(`${n} checks`);
console.log("muni-commute-tracts-test: ok");
