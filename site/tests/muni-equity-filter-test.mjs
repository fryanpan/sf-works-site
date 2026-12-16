#!/usr/bin/env node
// The equity filter beside the Muni dashboard's Region Size switch (src/muni-community.mjs areaSwitch, EQUITY; data
// from data/muni-equity-areas.json, scripts/muni-equity-areas.py). Bryan, 2026-12-15: "add another toggle beside it for
// census tract to filter on MTC Equity Priority only (but still compare vs. SF wide averages). And if I choose
// neighborhoods, toggle to SFMTA Equity Priority".
//   - the data file has an EPC value for every one of the dashboard's 241 2020 tracts, and its SFMTA neighborhoods are
//     all Analysis Neighborhoods the maps draw;
//   - every tract map marks the EPC tracts (data-eq) and no others; every neighborhood map marks the SFMTA equity
//     neighborhoods; district maps mark nothing;
//   - each section's filter carries the label for each level it has (MTC for tracts, SFMTA for neighborhoods) and none
//     for districts.
// The browser half (greying, hiding on districts, keys unchanged) is tests/muni-equity-filter-browser-test.mjs.
//
//   node site/tests/muni-equity-filter-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const S = (f) => path.join(ROOT, "site", "src", f);
const front = await import(S("pages/transportation-muni.mjs"));
const C = await import(S("muni-community.mjs"));
const { crowdedCommutes, areaKey } = await import(S("muni-riders.mjs"));
const html = front.render();
const D = crowdedCommutes();
const E = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "muni-equity-areas.json"), "utf8"));
const ours = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "neighborhood-travel.json"), "utf8")).geoid;

// ---- the data -------------------------------------------------------------------------------------------------------
assert.equal(ours.length, 241);
for (const g of ours) assert.equal(typeof E.mtc_epc.tracts[g], "boolean", `tract ${g} has an EPC value`);
assert.equal(Object.keys(E.mtc_epc.tracts).length, 241, "no tract in the file the maps don't draw");
const nEpc = ours.filter((g) => E.mtc_epc.tracts[g]).length;
assert.ok(nEpc > 30 && nEpc < 120, `a plausible EPC count, got ${nEpc}`);
for (const k of ["source", "url", "read", "rule"]) assert.ok(E.mtc_epc[k] && E.sfmta_equity[k], `both lists carry their ${k}`);
const hoods = new Set(D.hoods.map((h) => h.name));
assert.equal(Object.keys(E.sfmta_equity.neighborhoods).length, 9, "SFMTA's nine equity neighborhoods");
for (const n of E.sfmta_equity.hoods) assert.ok(hoods.has(n), `${n} is an Analysis Neighborhood on the maps`);
console.log(`ok   EPC value for all 241 tracts (${nEpc} EPCs); SFMTA's nine neighborhoods map to ${E.sfmta_equity.hoods.length} Analysis Neighborhoods`);

// ---- the maps mark the listed areas -------------------------------------------------------------------------------
const wantHood = new Set(E.sfmta_equity.hoods.map((n) => areaKey("hood", n).slice(5)));
const figs = [...html.matchAll(/<figure class="mc-maps-fig" data-level="(\w+)">([\s\S]*?)<\/figure>/g)];
assert.ok(figs.length >= 5, "the commuters' three levels and the high schoolers' two");
for (const [, level, body] of figs) {
  for (const m of body.split('<div class="mc-map">').slice(1)) {
    const tagged = (t) => new Set([...m.matchAll(new RegExp(`<${t}\\b[^>]*>`, "g"))].filter((x) => / data-eq=""/.test(x[0])).map((x) => / data-d="([^"]+)"/.exec(x[0])[1]));
    const marked = tagged("path");
    const drawn = new Set([...m.matchAll(/<path[^>]*data-d="([^"]+)"/g)].map((x) => x[1]));
    const want = level === "tract" ? new Set(ours.filter((g) => E.mtc_epc.tracts[g])) : level === "hood" ? wantHood : new Set();
    assert.deepEqual([...marked].sort(), [...want].filter((d) => drawn.has(d)).sort(), `${level}: the listed areas are marked, no others`);
    if (level === "hood") {
      const dots = tagged("circle");
      assert.deepEqual([...dots].sort(), [...wantHood].sort(), "hood: the listed neighborhoods' bubbles are marked");
    }
  }
}
console.log("ok   tract maps mark the EPC tracts, neighborhood maps SFMTA's, district maps none");

// ---- the labels -----------------------------------------------------------------------------------------------------
const bar = (g) => new RegExp(`<div class="mc-area-bar" data-for="${g}"[^>]*>([\\s\\S]*?)</label></div>`).exec(html)[1];
const labels = (g) => [...bar(g).matchAll(/<span class="mc-unit" data-level="(\w+)"( data-also="tract")?( hidden)?>([^<]*)<\/span>/g)].map((m) => [m[1], !m[3], m[4]]);
assert.match(bar("commute"), /<label class="mc-eq"><input type="checkbox" class="mc-eq-box">/, "commuters: a checkbox beside the switch");
assert.deepEqual(labels("commute"), [["tract", true, "MTC Equity Priority only"], ["hood", false, "SFMTA Equity Priority only"]], "commuters: MTC for tracts, SFMTA for neighborhoods, none for districts");
assert.deepEqual(labels("school"), [["hood", true, "SFMTA Equity Priority only"]], "high schoolers: SFMTA for neighborhoods (shown under Tracts too)");
assert.match(html, /\.mc-area-bar\[data-area="district"\] \.mc-eq \{ display: none; \}/, "the filter hides on districts");
console.log("ok   each section's filter label follows the level and hides for districts");
console.log("muni-equity-filter-test: ok");
