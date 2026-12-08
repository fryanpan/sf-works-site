#!/usr/bin/env node
// Tests the school bell views of the Muni dashboard's "Who has crowded commutes" map (src/muni-crowded-commutes.mjs).
// Bryan approved this fix from a supervisor's review of the white paper's Part 1: "Add school trips at bell times to
// the crowding analysis and name the 29 and 14R as routes to report on." So:
//   - the map's picker offers the morning and afternoon school bell windows beside the AM and PM peaks, and each one
//     has its citywide line (count first) and its bubbles' figures;
//   - a readout under the map names the 29 and the 14R, with crowded trips a day in each bell window and each peak,
//     the figures site/data/muni-peak.json's "routes" gives;
//   - one line says the readings can't separate students from other riders.
//
//   node site/tests/muni-school-bell-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const { render } = await import(path.join(ROOT, "site", "src", "pages", "transportation-muni-performance.mjs"));
const html = render();
const f0 = html.indexOf('<figure class="muni-fig mu-cc"');
assert.ok(f0 >= 0, "no crowded commutes map");
const F = html.slice(f0, html.indexOf("</figure>", f0));

// the picker: both peaks, then both school bell windows, PM peak pressed
const buttons = [...F.matchAll(/<button type="button" data-pk="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map((m) => [m[1], m[2], m[3]]);
assert.deepEqual(buttons.map((b) => b[0]), ["am", "pm", "bell_am", "bell_pm"], `the picker should offer the two peaks and the two school bell windows, offers ${buttons.map((b) => b[0])}`);
assert.equal(buttons.find((b) => b[1] === "true")?.[0], "pm", "the PM peak is pressed by default");
assert.ok(buttons.slice(2).every((b) => /^School (AM|PM)$/.test(b[2])), "the bell buttons say School AM and School PM");

// each bell window has its citywide line, count first, and the bubbles carry its figures
const P = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "muni-peak.json"), "utf8"));
const D = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "muni-crowded-commutes.json"), "utf8"));
for (const k of ["bell_am", "bell_pm"]) {
  const span = new RegExp(`<span class="pk" data-pk="${k}" hidden><b>${D.city[k][0].toLocaleString("en-US")}</b> of ${D.city.students.toLocaleString("en-US")} high schoolers`);
  assert.match(F, span, `${k}: the citywide line, count first`);
  assert.ok(D.city[k][0] > 0 && D.city[k][0] <= D.city.students, `${k}: crowded high schoolers between 0 and the routed ones`);
}
const data = JSON.parse(/<script type="application\/json" id="mu-cc-data">([^<]*)<\/script>/.exec(F)[1]);
const withBell = data.hoods.filter((h) => h[6] >= 100 && h[7][1] != null && h[8][1] != null);
assert.ok(withBell.length >= 20, `20 or more neighborhoods with 100 or more routed high schoolers and both bell figures, ${withBell.length}`);

// the readout: the 29 and the 14R, crowded trips a day of trips a day, then the share, in all four windows
const r0 = F.indexOf('<div class="mu-cc-lines">');
assert.ok(r0 > 0, "no readout of the named lines under the map");
const R = F.slice(r0);
assert.match(R, /<caption>[^<]*29[^<]*14R[^<]*<\/caption>/, "the readout's caption names the 29 and 14R");
const fmt = (n) => Math.round(n).toLocaleString("en-US");
for (const ln of ["29", "14R"]) {
  const row = new RegExp(`<tr data-line="${ln}">(.*?)</tr>`).exec(R);
  assert.ok(row, `no ${ln} row in the readout`);
  const cells = [...row[1].matchAll(/<td data-pk="(\w+)"><span class="n"><b>([\d,]+)<\/b> of ([\d,]+)<\/span> <small>(\d+)%<\/small><\/td>/g)];
  assert.deepEqual(cells.map((c) => c[1]), ["bell_am", "bell_pm", "am", "pm"], `${ln}: a number in each window, bells first`);
  for (const [, k, c, n, s] of cells) {
    const [ct, t, days] = P.routes[ln][k];
    assert.equal(c, fmt(ct / days), `${ln} ${k}: crowded trips a day`);
    assert.equal(n, fmt(t / days), `${ln} ${k}: trips a day`);
    assert.equal(+s, Math.round((100 * ct) / t), `${ln} ${k}: share`);
    assert.ok(t / days >= 10, `${ln} ${k}: ${t / days} trips a day is too few to be the line`);
  }
}

// the caveat: one line, and nothing calls the riders students
assert.match(R, /can't tell students from other riders/, "the readout says the readings can't separate students from other riders");
assert.doesNotMatch(F, /students (ride|are on) (a )?crowded/i, "nothing says students ride crowded buses");
assert.match(html, /q\.set\("commute", pk\)/, "the picked window is kept in the address");
console.log("muni-school-bell-test: ok");
