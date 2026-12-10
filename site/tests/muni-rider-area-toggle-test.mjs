#!/usr/bin/env node
// Tests the Districts | Neighborhoods switch on the Muni dashboard's rider maps (src/pages/transportation-muni.mjs,
// src/muni-community.mjs areaMaps). Bryan, 2026-12-09, asked whether to map the riders by districts or neighborhoods:
// "Toggle both".
//   - one switch on the page, Districts pressed, under the Key Trips heading and above both rows of rider maps
//     (commuters, high schoolers), with nothing else in it (the tool rules fail the same control shown twice);
//   - the rows' headings name districts or neighborhoods with the switch, and no line duplicates the switch;
//   - each row draws both levels, districts shown and neighborhoods hidden, 11 districts and 41 neighborhoods a map;
//   - the neighborhoods' figures are Who Rides Crowded Buses' (kpis), with its n/a rule, and every n/a is drawn as one;
//   - ?area=hood opens neighborhoods, a click on the switch moves every row and heading and writes the address (other query
//     parameters and the hash kept), and Districts takes ?area= back out;
//   - the hover panel and flow map have a neighborhood's data under the key its bubble asks for.
//
//   node site/tests/muni-rider-area-toggle-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const S = (f) => path.join(ROOT, "site", "src", f);
const front = await import(S("pages/transportation-muni.mjs"));
const C = await import(S("muni-community.mjs"));
const { crowdedCommutes, kpis, areaKey } = await import(S("muni-riders.mjs"));
const html = front.render();
const D = crowdedCommutes();
let n = 0; const ok = (m) => { n++; console.log(`ok   ${m}`); };

// ---- the switch -----------------------------------------------------------------------------------------------------
const blocks = html.split('<div class="mc-area" ').slice(1);
assert.equal(blocks.length, 2, "two rows of rider maps");
const segs = [...html.matchAll(/<div class="seg mc-area-seg"[^>]*>([\s\S]*?)<\/div>/g)];
assert.equal(segs.length, 1, `one switch on the page, got ${segs.length}`);
const kt = html.indexOf('id="key-trips"'), segAt = segs[0].index;
assert.ok(kt > 0 && segAt > kt && segAt < html.indexOf('id="commute"') && segAt < html.indexOf('<div class="mc-area" '), "the switch sits under Key Trips, above both rows");
{
  const seg = segs[0];
  const buttons = [...seg[1].matchAll(/<button type="button" data-area="(\w+)" aria-pressed="(\w+)">([^<]*)<\/button>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(buttons, [["district", "true", "Districts"], ["hood", "false", "Neighborhoods"]], "Districts | Neighborhoods, Districts pressed");
  assert.equal(seg[1].replace(/<button[\s\S]*?<\/button>/g, "").trim(), "", "nothing in the switch but its two buttons");
}
for (const b of blocks) {
  assert.match(b, /<div class="mc-unit" data-level="district">/, "districts shown");
  assert.match(b, /<div class="mc-unit" data-level="hood" hidden>/, "neighborhoods hidden until picked");
}
for (const [id, g, who] of [["commute-riders", "commute", "commuters"], ["school-riders", "school", "high schoolers"]]) {
  const h = html.match(new RegExp(`<h4 class="sub" id="${id}">([\\s\\S]*?)</h4>`))[1];
  const span = (l) => { const m = h.match(new RegExp(`<span class="mc-unit" data-level="${l}"( hidden)?>([^<]*)</span>`)); assert.ok(m, `${id}: a ${l} heading`); return m; };
  assert.equal(span("district")[1], undefined, `${id}: the district heading shows first`);
  assert.equal(span("hood")[1], " hidden", `${id}: the neighborhood heading waits`);
  const unesc = (x) => x.replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  assert.equal(unesc(span("district")[2]), C.ridersHead(C.riders(g, D), who));
  assert.equal(unesc(span("hood")[2]), C.ridersHead(C.riders(g, D, "hood"), who));
  assert.doesNotMatch(span("hood")[2], /District \d/, `${id}: the neighborhood heading names no district`);
}
assert.doesNotMatch(html, /Each neighborhood is on the/, "no line pointing to neighborhoods elsewhere: the switch shows them");
assert.match(html, /<a href="\/transportation\/muni\/crowded-trips\/">SF Works, Who Rides Standing-Room Buses<\/a>/, "the crowding map stays linked in the sources");
ok("one Districts | Neighborhoods switch under Key Trips drives both rows; districts open; headings switch with it");

// ---- both levels, drawn ---------------------------------------------------------------------------------------------
const unit = (b, level) => b.split(`<div class="mc-unit" data-level="${level}"`)[1].split('<div class="mc-rider"')[0];
for (const [bi, g] of [[0, "commute"], [1, "school"]]) {
  for (const [level, want] of [["district", 11], ["hood", 41]]) {
    const maps = unit(blocks[bi], level).split('<div class="mc-map">').slice(1);
    assert.equal(maps.length, 3, `${g} ${level}: three maps`);
    for (const m of maps) {
      const areas = new Set([...m.matchAll(/<path[^>]*data-d="([^"]+)"/g)].map((x) => x[1]));
      assert.equal(areas.size, want, `${g} ${level}: ${want} areas drawn, got ${areas.size}`);
    }
  }
}
assert.equal(D.hoods.length, 41, "the data has the 41 Analysis Neighborhoods");
ok("every map draws 11 districts or 41 neighborhoods");

// ---- the neighborhoods' figures and n/a ---------------------------------------------------------------------------
for (const [bi, g] of [[0, "commute"], [1, "school"]]) {
  const rows = C.riders(g, D, "hood");
  assert.equal(rows.length, 42, `${g}: the city and 41 neighborhoods`);
  const maps = unit(blocks[bi], "hood").split('<div class="mc-map">').slice(1);
  const measures = [["share", 0], ["wait", 1], ["ride", 2]];
  for (const [k, mi] of measures) {
    const want = D.hoods.filter((h) => kpis(h, g)[k] == null).map((h) => areaKey("hood", h.name).slice(5)).sort();
    const got = [...maps[mi].matchAll(/<text[^>]*data-d="([^"]+)"[^>]*>n\/a</g)].map((x) => x[1]).sort();
    assert.deepEqual(got, want, `${g} ${k}: the n/a neighborhoods are the ones Who Rides Crowded Buses greys`);
    for (const h of D.hoods) {
      const v = kpis(h, g)[k];
      if (v == null || k !== "ride") continue;
      assert.ok(maps[mi].includes(`${h.name} ${v.toFixed(1)} min`), `${g} ${h.name}: time on Muni ${v.toFixed(1)}`);
    }
  }
}
ok("the neighborhoods' figures are kpis()'s, and every greyed neighborhood is drawn n/a");

// ---- the address -----------------------------------------------------------------------------------------------------
assert.equal(C.areaFromSearch(""), "district");
assert.equal(C.areaFromSearch("?area=hood"), "hood");
assert.equal(C.areaFromSearch("?area=tract"), "district", "anything else opens districts");
assert.equal(C.searchWithArea("", "hood"), "?area=hood");
assert.equal(C.searchWithArea("?area=hood", "district"), "");
assert.equal(C.searchWithArea("?x=1&area=hood", "district"), "?x=1");
assert.equal(C.areaFromSearch(C.searchWithArea("?x=1", "hood")), "hood");

// run the page's switch script against a small stand-in for the page
const script = /<script>(\(function\(\)\{var A=[\s\S]*?)<\/script>/.exec(html);
assert.ok(script, "the page carries the switch script");
const el = (attrs) => {
  const e = { attrs: { ...attrs }, hidden: !!attrs.hidden, on: {} };
  e.getAttribute = (k) => (k in e.attrs ? e.attrs[k] : null);
  e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
  e.addEventListener = (t, f) => { e.on[t] = f; };
  return e;
};
// two rows of maps and two headings, each with both levels, and the one switch
const rows = [0, 1, 2, 3].map(() => ({ r: el({}), units: [el({ "data-level": "district" }), el({ "data-level": "hood", hidden: true })] }));
const btns = [el({ "data-area": "district", "aria-pressed": "true" }), el({ "data-area": "hood", "aria-pressed": "false" })];
const run = (search, hash = "") => {
  const loc = { pathname: "/transportation/muni/", search, hash };
  const history = { state: null, replaceState: (_s, _t, u) => { const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(u); loc.search = m[2] || ""; loc.hash = m[3] || ""; } };
  const document = { querySelectorAll: (s) => (s === ".mc-area" ? rows.map((x) => x.r) : s === ".mc-unit" ? rows.flatMap((x) => x.units) : s === ".mc-area-seg button" ? btns : []) };
  vm.runInNewContext(script[1], { document, location: loc, history, URLSearchParams, String });
  return loc;
};
const shown = () => rows.slice(0, 2).map((x) => x.units.filter((u) => !u.hidden).map((u) => u.attrs["data-level"]).join());
const loc = run("?area=hood&x=1", "#school");
assert.deepEqual(rows.map((x) => x.units.filter((u) => !u.hidden).map((u) => u.attrs["data-level"]).join()), ["hood", "hood", "hood", "hood"], "?area=hood opens neighborhoods in both rows and headings");
assert.equal(btns.map((b) => b.attrs["aria-pressed"]).join(), "false,true");
btns[0].on.click();
assert.deepEqual(shown(), ["district", "district"], "Districts moves both rows");
assert.equal(loc.search, "?x=1", "Districts takes ?area= out and keeps the rest");
assert.equal(loc.hash, "#school", "the hash stays");
btns[1].on.click();
assert.equal(loc.search, "?x=1&area=hood", "Neighborhoods writes ?area=hood");
assert.deepEqual(shown(), ["hood", "hood"]);
run("");
assert.deepEqual(shown(), ["district", "district"], "no ?area= opens districts");
ok("?area=hood opens neighborhoods; the switch moves every row and heading and round-trips through the address");

// ---- panel and flow keys -------------------------------------------------------------------------------------------
const PD = JSON.parse(/id="mc-panel-data">([\s\S]*?)<\/script>/.exec(html)[1]);
for (const h of D.hoods) {
  const k = areaKey("hood", h.name);
  assert.ok(PD.areas[k], `the panel has ${h.name} under ${k}`);
  assert.ok(Array.isArray(PD.outlines[k]) && PD.outlines[k].length, `the flow map has ${h.name}'s outline`);
}
for (const d of D.districts) assert.ok(PD.areas[`district-${d.id}`] && PD.outlines[`district-${d.id}`], `District ${d.id} still in the panel`);
assert.match(html, /lv \+ "-" \+ k/, "the panel asks for the shown level's key");
ok("the hover panel and flow map carry every neighborhood under the key its bubble asks for");

ok(`${n} checks`);
console.log("muni-rider-area-toggle-test: ok");
