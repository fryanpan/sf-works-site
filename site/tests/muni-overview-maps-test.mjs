#!/usr/bin/env node
// Tests the Muni dashboard's two rush-hour overview maps (src/muni-peak-maps.mjs): each sits in its own section, the
// excess wait map after the charts that introduce extra wait, the crowding map after the crowding-by-hour chart that
// opens its section, their lines at least 3 to 9px wide, and the Crowding section names its weekdays once.
//
//   node site/tests/muni-overview-maps-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";
const html = (await import(path.join(ROOT, "site", "src", "pages", "transportation-muni-performance.mjs"))).render();

/** The first element after a section's heading. */
function after(id) {
  const h = new RegExp(`<h3 class="sec" id="${id}">[^<]*</h3>`).exec(html);
  assert.ok(h, `no <h3 id="${id}"> on the dashboard`);
  return html.slice(h.index + h[0].length).trimStart();
}

// Page order (Bryan, 2026-12-06). Wait Times: the excess wait map comes after the charts that introduce extra wait,
// "Put this extra wait time map further below, after introducing the concept". Crowding: the crowding-by-hour chart
// opens the section, "Put this one first in the section", and the crowding map follows it.
const at = (re, what) => { const i = html.search(re); assert.ok(i >= 0, `no ${what} on the dashboard`); return i; };
const ewtMap = at(/data-peak="ewt"/, "excess wait map");
assert.ok(ewtMap > at(/id="wait-times"/, "Wait Times heading"), "the excess wait map belongs in the Wait Times section");
assert.ok(ewtMap > at(/id="how-often"/, "how-often chart"), "the excess wait map should come after the how-often chart");
assert.ok(ewtMap > at(/id="wait"[ >]/, "extra wait cause chart"), "the excess wait map should come after the chart that introduces extra wait");
assert.ok(ewtMap > at(/extra wait/i, "mention of extra wait"), "the excess wait map should come after the page first explains extra wait");
assert.ok(ewtMap < at(/id="speed"/, "Speed heading"), "the excess wait map stays in the Wait Times section");
const crowdNext = after("crowding");
assert.match(crowdNext, /^<h4 class="sub" id="crowd-hours">Standing room peaks in the afternoon rush<\/h4>/, `Crowding should open on the crowding-by-hour chart, not ${crowdNext.slice(0, 80)}`);
assert.ok(at(/data-peak="crowd"/, "crowding map") > at(/id="crowd-hours"/, "crowding-by-hour chart"), "the crowding map comes after the crowding-by-hour chart");
for (const metric of ["crowd", "ewt"]) {
  const i = html.indexOf(`<figure class="muni-fig mu-peak" data-peak="${metric}"`);
  assert.ok(i >= 0, `the ${metric} map's figure is missing`);
  assert.match(html.slice(i, html.indexOf("</figure>", i)), /class="mu-peak-map glmap"/, `${metric}: the map's figure has no map element`);
}

// Each line a little wider, so lines and directions side by side are easier to tell apart (Bryan, 2026-12-06):
// at least 3px at zoom 11 and 9px at zoom 16, 1.5 times the earlier 2 and 6, with each direction offset by at least
// half the width so the two directions of a street don't cover each other.
{
  const { PEAK_SCRIPT } = await import(path.join(ROOT, "site", "src", "muni-peak-maps.mjs"));
  const w = /"line-width": W\(([\d.]+), ([\d.]+)\)/.exec(PEAK_SCRIPT);
  const o = /"line-offset": W\(([\d.]+), ([\d.]+)\)/.exec(PEAK_SCRIPT);
  assert.ok(w && o, "the peak maps should set line-width and line-offset by zoom");
  assert.ok(+w[1] >= 3 && +w[2] >= 9, `line width should be at least 3 to 9px, is ${w[1]} to ${w[2]}`);
  assert.ok(+o[1] >= w[1] / 2 && +o[2] >= w[2] / 2, `each direction's offset (${o[1]} to ${o[2]}) should be at least half the width`);
}
assert.equal((html.match(/data-peak="crowd"/g) || []).length, 1, "the crowding map should appear once");
assert.equal((html.match(/data-peak="ewt"/g) || []).length, 1, "the excess wait map should appear once");
assert.match(html, /\/embed\/muni\/peak\.js/, "the maps should load the daily refresh's data, /embed/muni/peak.js");

// One place per fact: the Crowding section's weekday span is written once.
const crowd = after("crowding");
const sec = crowd.slice(0, crowd.search(/<script|<h[23][ >]/) === -1 ? undefined : crowd.search(/<script|<h[23][ >]/));
const spans = sec.match(/on \d+ weekdays?, \d{1,2} [A-Z][a-z]+ to \d{1,2} [A-Z][a-z]+ \d{4}/g) || [];
assert.ok(spans.length >= 1, "the Crowding section should name its weekdays");
assert.equal(new Set(spans).size, spans.length, `the Crowding section should name each weekday span once, found ${spans.join("; ")}`);

// "Who has crowded commutes" (Bryan, 2026-12-06): a bubble per neighborhood, sized by its transit commuters and shaded
// by the share whose commute has a leg at standing room or fuller, with an AM/PM peak picker, placed in the Crowding
// section after "Crowded routes during rush hours", its title above the map.
{
  const fig = at(/<figure class="muni-fig mu-cc"/, "crowded commutes map");
  assert.ok(fig > at(/data-peak="crowd"/, "crowding map"), "the crowded commutes map comes after the crowding map");
  assert.ok(fig > at(/id="crowding"/, "Crowding heading"), "the crowded commutes map is in the Crowding section");
  const end = html.indexOf("</figure>", fig), F = html.slice(fig, end);
  // a title before the chart (Bryan, 2026-12-07: "Make sure there's a title before this chart"), said once
  const head = html.lastIndexOf('<h4 class="sub" id="crowd-commutes">Estimated: Who commutes on standing-room buses</h4>', fig);
  assert.ok(head > at(/data-peak="crowd"/, "crowding map") && /^\s*$/.test(html.slice(head, fig).replace(/<h4[^>]*>[^<]*<\/h4>/, "")), "the heading sits directly above the map");
  assert.ok(!/Who commutes on standing-room buses/.test(F), "the title isn't repeated on the map");
  assert.ok(F.indexOf("map-title") < F.indexOf("mu-cc-map"), "the citywide figure is inside the map's wrapper, before the map");
  // the city fills the frame (Bryan, 2026-12-07: "Map should zoom in more by default"): a tall map, thin fit margins
  {
    const src = fs.readFileSync(path.join(ROOT, "site", "src", "muni-crowded-commutes.mjs"), "utf8");
    assert.ok(+/\.mu-cc-map \{ height: (\d+)px/.exec(src)[1] >= 600, "the crowded commutes map is at least 600px tall on a laptop");
    const pad = /var pad = function \(\) \{ var p = el\.clientWidth < 500 \? (\d+) : (\d+); return \{ top: p \+ \(el\.clientWidth < 500 \? (\d+) : (\d+)\)/.exec(src);
    assert.ok(pad && +pad[2] + +pad[4] <= 50 && +pad[2] <= 20, "the map's fit leaves at most 50px on top and 20px on the sides");
  }
  assert.deepEqual([...F.matchAll(/<button type="button" data-pk="(\w+)" aria-pressed="(\w+)"/g)].map((m) => [m[1], m[2]]), [["am", "false"], ["pm", "true"], ["bell_am", "false"], ["bell_pm", "false"]], "AM and PM peaks and the two school bell windows (tests/muni-school-bell-test.mjs), PM pressed");
  const data = JSON.parse(/<script type="application\/json" id="mu-cc-data">([^<]*)<\/script>/.exec(F)[1]);
  const { crowdedCommutes } = await import(path.join(ROOT, "site", "src", "muni-crowded-commutes.mjs"));
  const D = crowdedCommutes();
  assert.ok(data.hoods.length >= 35, `a bubble for each neighborhood with transit commuters, ${data.hoods.length}`);
  for (const [name, at, riders, am, pm, , students] of data.hoods) {
    assert.ok(at[0] > -122.52 && at[0] < -122.35 && at[1] > 37.7 && at[1] < 37.83, `${name}'s bubble is in San Francisco`);
    // a bubble has transit commuters, or high schoolers for the school bell views (tests/muni-school-bell-test.mjs)
    assert.ok((riders > 0 || students > 0) && am[0] <= riders + 1 && pm[0] <= riders + 1, `${name}: crowded no more than its riders`);
  }
  // the figures are the rider-weighted file's: neighborhoods add up to the city, and the city line prints its counts
  const sum = (k, j) => D.hoods.reduce((a, h) => a + (k === "riders" ? h.riders : h[k][j]), 0);
  assert.ok(Math.abs(sum("riders") - D.city.riders) <= D.hoods.length, "neighborhoods' riders add up to the city's");
  for (const p of ["am", "pm"]) {
    assert.ok(Math.abs(sum(p, 0) - D.city[p][0]) <= D.hoods.length, `${p}: neighborhoods' crowded add up to the city's`);
    assert.match(F, new RegExp(`<b>${D.city[p][0].toLocaleString("en-US")}</b> of ${D.city.riders.toLocaleString("en-US")} transit commuters`), `${p}: the city line, count first`);
  }
  assert.ok(D.coverage.bus_minutes_with_figure_am >= 0.6, "most bus ride minutes are joined to a crowding figure");
  // one sequential ramp, the crowding map's, and no red
  const { CROWD_COLORS } = await import(path.join(ROOT, "site", "src", "muni-peak-maps.mjs"));
  assert.deepEqual([...F.matchAll(/<i class="dot" style="background:(#[0-9a-f]{6})"><\/i>/g)].map((m) => m[1]), CROWD_COLORS, "the key is the crowding map's ramp");
  assert.match(html, /CROWDED_COMMUTES|mu-cc-data/, "the map's data is inside the page");
  assert.match(html, /q\.set\("commute", pk\)/, "the picked peak is kept in the address");
  // when the crowding map's window has moved past this file's (the 2026-12-09 refresh, PR #306), the caption names its own
  // weekdays, once, whichever peak is picked; when they match it names none
  {
    const { crowdedCommutesMap } = await import(path.join(ROOT, "site", "src", "muni-crowded-commutes.mjs"));
    const spanRe = /on \d+ weekdays, \d{1,2} [A-Z][a-z]+ to \d{1,2} [A-Z][a-z]+ \d{4}/g;
    const P = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "muni-peak.json"), "utf8")).crowd;
    const withCrowd = (crowd) => crowdedCommutesMap({ ...D, crowd: { ...D.crowd, ...crowd } }).match(spanRe) || [];
    assert.deepEqual(withCrowd({ days: 19, first: "2026-11-02", last: "2026-11-27" }), ["on 19 weekdays, 2 November to 27 November 2026"], "a different window is written once");
    assert.deepEqual(withCrowd({ first: P.first, last: P.last }), [], "the same window as the map above isn't repeated");
  }
  console.log("muni-overview-maps-test: crowded commutes ok");
}

console.log("muni-overview-maps-test: ok");

// The crowding map's scale reaches the fullest stretch in the data, with finer steps below it (Bryan, 2026-12-06:
// "we should have more granular scale that goes higher than 25% if some busses are more than 25% crowded").
{
  const { peak, crowdScale, CROWD_MAP_COLORS } = await import(path.join(ROOT, "site", "src", "muni-peak-maps.mjs"));
  // the combined peak and each peak alone (columns 8 and 9, the AM/PM picker's views)
  const max = Math.max(...peak().seg.flatMap((r) => [r[4], r[8], r[9]]).filter((v) => v != null));
  const f0 = html.indexOf('data-peak="crowd"');
  const fig = html.slice(f0, html.indexOf("</figure>", f0));
  const cuts = /data-cuts="([^"]+)"/.exec(fig)[1].split(",").map(Number);
  // the key is the site's sequential key (src/seq-key.mjs): each step's full range is its colour cell's title
  const labels = [...fig.matchAll(/<span class="sk-c[^"]*" style="[^"]*" title="([^"]+)"><\/span>/g)].map((m) => m[1]);
  assert.equal(labels.length, cuts.length + 1, "one key entry per step");
  assert.ok(cuts.length >= 5, `the crowding scale should have six or more steps, has ${cuts.length + 1}`);
  const top = /^(\d+) to (\d+)%$/.exec(labels.at(-1));
  assert.ok(top, `the top step should name its range, "NN to NN%", not "${labels.at(-1)}"`);
  assert.equal(+top[1], Math.round(cuts.at(-1) * 100), "the top step starts at the last cut");
  assert.ok(+top[2] / 100 >= max, `the top step (${labels.at(-1)}) should cover the fullest stretch, ${Math.round(max * 1000) / 10}%`);
  assert.ok(+top[2] / 100 - max < 0.1, `the top step (${labels.at(-1)}) should end within 10 points of the fullest stretch`);
  assert.ok(cuts.every((c, i) => i === 0 || c > cuts[i - 1]), "the cuts rise");
  // Bryan, 2026-12-07, on the key's "60 to 100%" step: "Give me one more at 80%"
  assert.deepEqual(cuts.slice(-2), [0.6, 0.8], "the top steps split at 60% and 80%");
  assert.ok(cuts.slice(0, 4).every((c, i) => i === 0 || c - cuts[i - 1] <= 0.1001), "steps under 40% are 10 points or finer");
  assert.equal(crowdScale().max, max);
  // Lightness carries the order: each step darker than the last (OKLab L), the ends well apart, and no red hue.
  const okL = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
    return 0.2104542553 * Math.cbrt(l) + 0.793617785 * Math.cbrt(m) - 0.0040720468 * Math.cbrt(s);
  };
  const colors = /data-colors="([^"]+)"/.exec(fig)[1].split(",");
  assert.deepEqual(colors, CROWD_MAP_COLORS);
  assert.equal(colors.length, labels.length, "one colour per step");
  const L = colors.map(okL);
  assert.ok(L.every((v, i) => i === 0 || v < L[i - 1] - 0.04), `each step should be darker than the last: ${L.map((v) => v.toFixed(2))}`);
  assert.ok(L[0] - L.at(-1) >= 0.35, "the two ends differ in lightness by 0.35 or more");
  for (const c of colors) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); assert.ok(!(r > g + 40 && r > b + 40), `${c} reads as red`); }
}
console.log("muni-overview-maps-test: scale ok");

// Titles and the AM/PM peak picker (Bryan, 2026-12-06): the crowding map is titled "Crowded routes during rush hours",
// and each map has a picker for SFMTA's two weekday peaks, AM (6 to 9am) and PM (4 to 7pm), drawn from each peak's own
// figures in muni-peak.json, not the two pooled.
{
  const { peak, PEAKS } = await import(path.join(ROOT, "site", "src", "muni-peak-maps.mjs"));
  assert.match(html, /<h4 class="sub" id="crowd-map">Standing-room routes during rush hours<\/h4>\s*<figure class="muni-fig mu-peak" data-peak="crowd"/, "the crowding map's title");
  const D = peak();
  for (const metric of ["crowd", "ewt"]) {
    const i = html.indexOf(`data-peak="${metric}"`);
    const fig = html.slice(i, html.indexOf("</figure>", i));
    const btns = [...fig.matchAll(/<button type="button" data-pk="(am|pm)" aria-pressed="(true|false)">([^<]+)<\/button>/g)];
    assert.deepEqual(btns.map((b) => b[1]), ["am", "pm"], `${metric}: the map needs an AM and a PM button`);
    assert.equal(btns.filter((b) => b[2] === "true").length, 1, `${metric}: one peak pressed`);
    const cols = Object.fromEntries(/data-cols="([^"]+)"/.exec(fig)[1].split(",").map((x) => x.split(":")).map(([k, v]) => [k, +v]));
    assert.deepEqual(Object.keys(cols).sort(), ["am", "pm"], `${metric}: a data column for each peak`);
    const pooled = metric === "crowd" ? 4 : 3;
    for (const pk of ["am", "pm"]) {
      const c = cols[pk];
      assert.notEqual(c, pooled, `${metric} ${pk}: reads the pooled column`);
      const v = D.seg.map((r) => r[c]).filter((x) => x != null);
      assert.ok(v.length >= 2000, `${metric} ${pk}: ${v.length} stretches with a figure, want 2000 or more`);
      assert.ok(v.every((x) => (metric === "crowd" ? x >= 0 && x <= 1 : x >= -5 && x <= 30)), `${metric} ${pk}: a figure out of range`);
    }
    // the two peaks are different data, not one copied
    const diff = D.seg.filter((r) => r[cols.am] != null && r[cols.pm] != null && r[cols.am] !== r[cols.pm]).length;
    assert.ok(diff > 500, `${metric}: AM and PM differ on only ${diff} stretches`);
    assert.equal((fig.match(/<span class="pk" data-pk="(am|pm)"(?! hidden)/g) || []).length, 1, `${metric}: the caption names one peak's hours`);
  }
  assert.equal(PEAKS.length, 2);
}
console.log("muni-overview-maps-test: peaks ok");

// "Who has crowded commutes": each neighborhood's outline is drawn, thin and grey, under the bubbles (Bryan,
// 2026-12-07: "outline the neighborhood boundaries around each bubble"), from data inside the page.
{
  const cc = /<script type="application\/json" id="mu-cc-data">([^<]*)<\/script>/.exec(html);
  assert.ok(cc, "the crowded commutes map's data is inside the page");
  const D = JSON.parse(cc[1]);
  assert.ok(Array.isArray(D.outlines) && D.outlines.length >= 41, `the crowded commutes map carries the 41 neighborhoods' outlines, not ${D.outlines && D.outlines.length}`);
  const hood = html.indexOf('map.addLayer({ id: "cc-hood", type: "line"'), bubbles = html.indexOf('map.addLayer({ id: "cc", type: "circle"');
  assert.ok(hood > 0, "the crowded commutes map adds a neighborhood outline layer");
  assert.ok(bubbles > hood, "the outline layer is added before the bubbles, so it draws under them");
  console.log("muni-overview-maps-test: crowded commutes outlines ok");
}

// The Crowding section's other figure, the crowding-by-hour chart, counts each line's busier direction
// (tests/muni-crowd-direction-test.mjs), run from here so `npm run check` carries it.
await import("./muni-crowd-direction-test.mjs");

await import("./seq-key-test.mjs");
