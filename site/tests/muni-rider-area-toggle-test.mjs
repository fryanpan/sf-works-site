#!/usr/bin/env node
// Tests the Tracts | Neighborhoods | Districts switch on the Muni dashboard's rider maps (src/pages/transportation-muni.mjs,
// src/muni-community.mjs areaMaps). Bryan, 2026-12-09, asked whether to map the riders by districts or neighborhoods:
// "Toggle both"; and 2026-12-14: "use census tract for the commute analyses" (tracts open; high schoolers stay on
// neighborhoods, their smallest reasonable unit).
//   - a "Region Size" switch in each section, under its subtitle and right above its maps (Bryan, 2026-12-15),
//     Census Tracts | Neighborhoods | Districts for commuters, Neighborhoods | Districts for high schoolers;
//   - the rows' headings name tracts, districts or neighborhoods with the switch, and no line duplicates the switch;
//   - the commuters' row draws all three levels, tracts shown; the high schoolers' row draws neighborhoods (shown
//     under Tracts too) and districts; 241 tracts, 41 neighborhoods, 11 districts a map;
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
const blocks = html.split('<div class="mc-area" ').slice(1).map((b) => b.split('<h4 class="sub"')[0]);
assert.equal(blocks.length, 2, "two rows of rider maps");
// Bryan, 2026-12-15: "Can you associate this under commutes instead of floating it above? And put it right above the
// charts, and give it a label 'Region Size'": a switch in each section, under its subtitle and right above its maps
const bars = [...html.matchAll(/<div class="mc-area-bar" data-for="(\w+)"[^>]*>([\s\S]*?)<\/label><\/div>/g)];
assert.deepEqual(bars.map((m) => m[1]), ["commute", "school"], "one switch in the commuters' section, one in the high schoolers'");
assert.ok(!/mc-area-seg/.test(html.slice(html.indexOf('id="key-trips"'), html.indexOf('id="commute"'))), "no switch floats above the commuters' heading");
for (const [m, want] of [[bars[0], [["tract", "true", "Census Tracts"], ["hood", "false", "Neighborhoods"], ["district", "false", "Districts"]]],
  [bars[1], [["hood", "true", "Neighborhoods"], ["district", "false", "Districts"]]]]) {
  assert.match(m[2], /<span class="mc-area-lbl" id="mc-area-lbl-\w+">Region Size<\/span>/, `${m[1]}: labelled Region Size`);
  const seg = /<div class="seg mc-area-seg" role="group" aria-labelledby="mc-area-lbl-\w+">([\s\S]*?)<\/div>/.exec(m[2]);
  assert.ok(seg, `${m[1]}: the switch is named by its label`);
  const buttons = [...seg[1].matchAll(/<button type="button" data-area="(\w+)"(?: data-also="tract")? aria-pressed="(\w+)">([^<]*)<\/button>/g)].map((x) => [x[1], x[2], x[3]]);
  assert.deepEqual(buttons, want, `${m[1]}: its levels, the first pressed`);
  assert.equal(seg[1].replace(/<button[\s\S]*?<\/button>/g, "").trim(), "", `${m[1]}: nothing in the switch but its buttons`);
}
assert.match(blocks[0], /<div class="mc-unit" data-level="tract">/, "commuters: tracts shown");
assert.match(blocks[0], /<div class="mc-unit" data-level="hood" hidden>/, "commuters: neighborhoods hidden until picked");
assert.match(blocks[0], /<div class="mc-unit" data-level="district" hidden>/, "commuters: districts hidden until picked");
assert.doesNotMatch(blocks[1], /data-level="tract"/, "high schoolers: no tract maps");
assert.match(blocks[1], /<div class="mc-unit" data-level="hood" data-also="tract">/, "high schoolers: neighborhoods shown under Tracts");
assert.match(blocks[1], /<div class="mc-unit" data-level="district" hidden>/, "high schoolers: districts hidden until picked");
const unesc = (x) => x.replace(/&#39;/g, "'").replace(/&amp;/g, "&");
// Bryan, 2026-12-15: "Just have the title say "Commutes within the City, by Census Tract". And in the subtitle, put
// "What the average rider from each census tract experiences on the daily commute" using 511 occupancy and stop records
// from ?? to ??": the title and subtitle name the level the switch shows, and the dates are the data's
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const md = (x) => `${MON[+x.slice(5, 7) - 1]} ${+x.slice(8, 10)}`, my = (x) => `${MON[+x.slice(5, 7) - 1]} ${x.slice(0, 4)}`;
const [e0, e1] = D.ewt.months.split("..");
// the high schoolers' figures read school days at the bells, so their dates can start later (Thanksgiving week has none)
const datesOf = (days) => `occupancy records from ${md(days.first)} to ${md(days.last)}, ${days.last.slice(0, 4)} and stop records from ${my(e0)} to ${my(e1)}.`;
for (const [id, sec, title, sub, levels] of [
  ["commute-riders", "commute", "Commutes within the City, by ", "What the average rider from each ", { tract: ["Census Tract", "census tract"], hood: ["Neighborhood", "neighborhood"], district: ["District", "district"] }],
  ["school-riders", "school", "Trips to SFUSD High Schools, by ", "What the average high schooler on Muni from each ", { hood: ["Neighborhood", "neighborhood"], district: ["District", "district"] }]]) {
  const dates = datesOf(sec === "school" ? D.school?.bell || D.crowd : D.crowd);
  const h3 = html.match(new RegExp(`<h3 class="sec" id="${sec}">([\\s\\S]*?)</h3>`))[1], h4 = html.match(new RegExp(`<h4 class="sub dek" id="${id}">([\\s\\S]*?)</h4>`))[1];
  assert.ok(h3.startsWith(title), `${sec}: the title, got ${h3}`);
  assert.ok(h4.startsWith(sub), `${id}: the subtitle, got ${h4}`);
  for (const [l, [T, t]] of Object.entries(levels)) {
    const shown = l === "tract" || (l === "hood" && !levels.tract);
    for (const [x, w] of [[h3, T], [h4, t]]) {
      const m = x.match(new RegExp(`<span class="mc-unit" data-level="${l}"( data-also="tract")?( hidden)?>([^<]*)</span>`));
      assert.ok(m && m[3] === w, `${id} ${l}: "${w}"`);
      assert.equal(!m[2], shown, `${id} ${l}: shown first is ${shown}`);
    }
  }
  assert.ok(h4.replace(/<[^>]+>/g, "").endsWith(dates), `${id}: the subtitle's dates are the data's (${dates}), got ${h4.replace(/<[^>]+>/g, "")}`);
  const after = html.slice(html.indexOf(`id="${id}"`)).split("</h4>")[1].trimStart();
  assert.ok(after.startsWith(`<div class="mc-area-bar" data-for="${sec}"`), `${id}: the Region Size switch right under the subtitle`);
  assert.ok(after.split("</label></div>")[1].trimStart().startsWith('<div class="mc-area"'), `${id}: the maps right under the switch`);
}
assert.doesNotMatch(html, /Each neighborhood is on the/, "no line pointing to neighborhoods elsewhere: the switch shows them");
assert.match(html, /<a href="\/transportation\/muni\/crowded-trips\/">SF Works, Who Rides Standing-Room Buses<\/a>/, "the crowding map stays linked in the sources");
ok("a Region Size switch right above each section's maps; tracts open; headings switch with it");

// ---- both levels, drawn ---------------------------------------------------------------------------------------------
const unit = (b, level) => b.split(`<div class="mc-unit" data-level="${level}"`)[1].split('<div class="mc-rider"')[0];
for (const [bi, g] of [[0, "commute"], [1, "school"]]) {
  for (const [level, want] of [["district", 11], ["hood", 41], ...(g === "commute" ? [["tract", 241]] : [])]) {
    const maps = unit(blocks[bi], level).split('<div class="mc-map">').slice(1);
    assert.equal(maps.length, g === "commute" ? 4 : 3, `${g} ${level}: ${g === "commute" ? "four" : "three"} maps`);
    for (const m of maps) {
      const areas = new Set([...m.matchAll(/<path[^>]*data-d="([^"]+)"/g)].map((x) => x[1]));
      assert.equal(areas.size, want, `${g} ${level}: ${want} areas drawn, got ${areas.size}`);
    }
  }
}
assert.equal(D.hoods.length, 41, "the data has the 41 Analysis Neighborhoods");
ok("every map draws 241 tracts, 41 neighborhoods or 11 districts");

// ---- the neighborhoods' figures and n/a ---------------------------------------------------------------------------
for (const [bi, g] of [[0, "commute"], [1, "school"]]) {
  const rows = C.riders(g, D, "hood");
  assert.equal(rows.length, 42, `${g}: the city and 41 neighborhoods`);
  const maps = unit(blocks[bi], "hood").split('<div class="mc-map">').slice(1);
  const measures = [["wait", 0], ["crowd", 1], ["ride", 2]];   // the map order (Bryan, 2026-12-15: average wait first)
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
assert.equal(C.areaFromSearch(""), "tract");
assert.equal(C.areaFromSearch("?area=hood"), "hood");
assert.equal(C.areaFromSearch("?area=district"), "district");
assert.equal(C.areaFromSearch("?area=x"), "tract", "anything else opens tracts");
assert.equal(C.searchWithArea("", "hood"), "?area=hood");
assert.equal(C.searchWithArea("", "district"), "?area=district");
assert.equal(C.searchWithArea("?area=hood", "tract"), "");
assert.equal(C.searchWithArea("?x=1&area=hood", "tract"), "?x=1");
assert.equal(C.areaFromSearch(C.searchWithArea("?x=1", "hood")), "hood");

// run the page's switch script against a small stand-in for the page
const script = /<script>(\(function\(\)\{var A=[\s\S]*?)<\/script>/.exec(html);
assert.ok(script, "the page carries the switch script");
const el = (attrs) => {
  const e = { attrs: { ...attrs }, hidden: !!attrs.hidden, on: {} };
  e.getAttribute = (k) => (k in e.attrs ? e.attrs[k] : null);
  e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
  e.removeAttribute = (k) => { delete e.attrs[k]; };
  e.addEventListener = (t, f) => { e.on[t] = f; };
  return e;
};
// two rows of maps and two headings, the commuters' (0, 2) with three levels, the high schoolers' (1, 3) with
// neighborhoods (also under Tracts) and districts, and the one switch
const rows = [0, 1, 2, 3].map((i) => ({ r: el({}), units: i % 2 === 0
  ? [el({ "data-level": "tract" }), el({ "data-level": "hood", hidden: true }), el({ "data-level": "district", hidden: true })]
  : [el({ "data-level": "hood", "data-also": "tract" }), el({ "data-level": "district", hidden: true })] }));
const btns = [el({ "data-area": "tract", "aria-pressed": "true" }), el({ "data-area": "hood", "aria-pressed": "false" }), el({ "data-area": "district", "aria-pressed": "false" })];
// the high schoolers' switch: Neighborhoods (pressed under Tracts too) and Districts; and each section's equity box
const sbtns = [el({ "data-area": "hood", "data-also": "tract", "aria-pressed": "true" }), el({ "data-area": "district", "aria-pressed": "false" })];
const sbars = [el({ "data-area": "tract" }), el({ "data-area": "tract" })], boxes = [el({}), el({})];
const run = (search, hash = "") => {
  const loc = { pathname: "/transportation/muni/", search, hash };
  const history = { state: null, replaceState: (_s, _t, u) => { const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(u); loc.search = m[2] || ""; loc.hash = m[3] || ""; } };
  const document = { querySelectorAll: (s) => (s === ".mc-area" ? rows.map((x) => x.r) : s === ".mc-area,.mc-area-bar" ? [...rows.map((x) => x.r), ...sbars] : s === ".mc-unit" ? rows.flatMap((x) => x.units) : s === ".mc-area-seg button" ? [...btns, ...sbtns] : s === ".mc-eq-box" ? boxes : []) };
  vm.runInNewContext(script[1], { document, location: loc, history, URLSearchParams, String });
  return loc;
};
const shown = () => rows.slice(0, 2).map((x) => x.units.filter((u) => !u.hidden).map((u) => u.attrs["data-level"]).join());
const loc = run("?area=hood&x=1", "#school");
assert.deepEqual(rows.map((x) => x.units.filter((u) => !u.hidden).map((u) => u.attrs["data-level"]).join()), ["hood", "hood", "hood", "hood"], "?area=hood opens neighborhoods in both rows and headings");
assert.equal(btns.map((b) => b.attrs["aria-pressed"]).join(), "false,true,false");
btns[2].on.click();
assert.deepEqual(shown(), ["district", "district"], "Districts moves both rows");
assert.equal(loc.search, "?area=district&x=1", "Districts writes ?area=district and keeps the rest");
assert.equal(loc.hash, "#school", "the hash stays");
btns[0].on.click();
assert.equal(loc.search, "?x=1", "Tracts takes ?area= out");
assert.deepEqual(shown(), ["tract", "hood"], "Tracts: commuters by tract, high schoolers by neighborhood");
btns[1].on.click();
assert.equal(loc.search, "?x=1&area=hood", "Neighborhoods writes ?area=hood");
assert.deepEqual(shown(), ["hood", "hood"]);
run("");
assert.deepEqual(shown(), ["tract", "hood"], "no ?area= opens tracts (high schoolers on neighborhoods)");
assert.equal(sbtns.map((b) => b.attrs["aria-pressed"]).join(), "true,false", "the high schoolers' Neighborhoods is pressed under Tracts");
sbtns[0].on.click();
assert.deepEqual(shown(), ["tract", "hood"], "the high schoolers' Neighborhoods under Tracts leaves the commuters on tracts");
sbtns[1].on.click();
assert.deepEqual(shown(), ["district", "district"], "the high schoolers' Districts moves both rows");
assert.ok(sbars.every((b) => b.attrs["data-area"] === "district"), "each switch bar knows the level (its equity box hides on districts)");
sbtns[0].on.click();
assert.deepEqual(shown(), ["hood", "hood"], "the high schoolers' Neighborhoods from Districts opens neighborhoods");
// the equity box: ?eq=1 turns it on in every section, a change writes the address and leaves the level alone
const l2 = run("?area=hood&eq=1");
assert.ok(rows.every((x) => "data-eq-on" in x.r.attrs) && boxes.every((b) => b.checked), "?eq=1 opens with the filter on");
boxes[0].checked = false; boxes[0].on.change();
assert.ok(rows.every((x) => !("data-eq-on" in x.r.attrs)) && boxes.every((b) => !b.checked), "unticking clears it in every section");
assert.equal(l2.search, "?area=hood");
boxes[1].checked = true; boxes[1].on.change();
assert.equal(l2.search, "?area=hood&eq=1", "ticking writes ?eq=1");
btns[0].on.click();
assert.ok(rows.every((x) => "data-eq-on" in x.r.attrs) && l2.search === "?eq=1", "the filter survives a level switch");
ok("?area= opens its level; the switch moves every row and heading and round-trips through the address");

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
