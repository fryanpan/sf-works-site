// Rush-Hour Traffic on San Francisco Streets colours main streets, not only residential ones. Bryan, on the board,
// 2026-12-06: "This map should show through traffic on residential and non-residential streets. Please color main
// streets too". And "For all issues I find, please make sure we have automated tests."
//
// Reads the map's page and data as tools/street-safety/side-street-traffic.py writes them (site/data/side-street-traffic/)
// and runs the page's own blockStyle(), the function that gives each block its class and its dashed flag. Checks:
//
//   1. In the default view (the site page, not the embed), counted blocks of Market St and Mission St get a colour
//      from the ramp, drawn solid, and SF-CHAMP blocks of the same streets get a colour drawn dashed.
//   2. Most main-street blocks are coloured, so the map isn't residential only.
//   3. The legend's title covers every street, and the old Residential / All counted switch is gone.
//   4. Every coloured block whose figure is not a count (SF-CHAMP, carried, our block model) is dashed, on every street.
//
// Run: node tests/side-street-traffic-test.mjs (its own step in .github/workflows/checks.yml)

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "data", "side-street-traffic");
const html = fs.readFileSync(path.join(DIR, "page.html"), "utf8");
const D = JSON.parse(fs.readFileSync(path.join(DIR, "data.json"), "utf8"));

// Bryan, 2026-12-07, on the doc embed: "it's still short". A doc frame stays at the board's 320px default unless the
// page posts its height, so the page must post {type: "sfworks:height"} with its block name.
assert.match(html, /parent\.postMessage\(\{ type: "sfworks:height", block: [^}]*"side-street-traffic", height: h \}/, "the page doesn't post its height to a doc frame");

// The doc embed's map is tall enough to read: 860px from 761px wide up (the app's height), 560px at a phone's width.
{
  const emb = fs.readFileSync(path.join(path.dirname(DIR), "embeds", "side-street-traffic.html"), "utf8");
  // the map's box (.mapbox) carries the height in both layouts, as side-street-traffic.py writes it
  const wide = emb.match(/@media \(min-width: 761px\)[\s\S]*?\.embed \.mapbox \{ height: (\d+)px/);
  assert.ok(wide && +wide[1] >= 700, `the embed's map is under 700px tall on a wide screen (${wide && wide[1]})`);
  const narrow = emb.match(/@media \(max-width: 760px\)[\s\S]*?\.embed \.mapbox \{ height: (?:min\(\d+px, max\()?(\d+)px/);
  assert.ok(narrow && +narrow[1] >= 560, `the embed's map is under 560px tall at a phone's width (${narrow && narrow[1]})`);
}

const src = html.match(/\/\/ BEGIN blockStyle[^\n]*\n([\s\S]*?)\n\s*\/\/ END blockStyle/);
assert.ok(src, "page.html has no blockStyle() between its BEGIN and END markers");
const blockStyle = new Function(src[1] + "\nreturn blockStyle;")();
const VC = JSON.parse(html.match(/var VC = (\[[^\]]*\])/)[1]);
const colour = (t) => (t.k >= 0 ? VC[t.k] : null);

const named = (i, name) => D.names[D.p[i][6][0]] === name;
for (const street of ["Market St", "Mission St"]) {
  const blocks = D.p.map((p, i) => i).filter((i) => named(i, street) && typeof D.p[i][8] === "number");
  const counted = blocks.filter((i) => D.p[i][2] === 0);
  const modelled = blocks.filter((i) => D.p[i][2] === 1);
  assert.ok(counted.length > 0, `${street}: no counted main-street block in data.json`);
  for (const i of counted) {
    const t = blockStyle(D.p[i], false);
    assert.ok(colour(t), `${street} block ${i}: counted but no colour in the default view`);
    assert.equal(t.m, 0, `${street} block ${i}: counted but drawn dashed`);
  }
  assert.ok(modelled.length > 0, `${street}: no SF-CHAMP block in data.json`);
  for (const i of modelled) {
    const t = blockStyle(D.p[i], false);
    assert.ok(colour(t), `${street} block ${i}: SF-CHAMP figure but no colour`);
    assert.equal(t.m, 1, `${street} block ${i}: SF-CHAMP figure drawn solid`);
  }
}

const main = D.p.filter((p) => typeof p[8] === "number");
const coloured = main.filter((p) => colour(blockStyle(p, false)));
assert.ok(main.length >= 4000, `only ${main.length} main-street blocks in data.json`);
assert.ok(coloured.length >= 0.8 * main.length, `only ${coloured.length} of ${main.length} main-street blocks coloured`);

const legend = html.match(/<h2 id="kvt">([^<]*)<\/h2>/);
assert.ok(legend, "no legend title (h2#kvt)");
assert.match(legend[1], /all streets/i, `legend title "${legend[1]}" doesn't cover all streets`);
assert.ok(!/id="vcnt"/.test(html), "the All counted switch is still on the page");

console.log(`side-street traffic: ${coloured.length} of ${main.length} main-street blocks coloured; Market and Mission counted blocks solid, modelled dashed`);

// 4. Every figure that isn't a count is drawn dashed, on residential and main streets alike, and every count solid.
//    p[2] is the figure's kind: 0 counted, 1 SF-CHAMP, 2 carried, 3 none, 4 our block model.
let dashed = 0;
D.p.forEach((p, i) => {
  const t = blockStyle(p, false);
  if (t.k < 0) return;
  if (p[2] === 0) assert.equal(t.m, 0, `block ${i}: a count drawn dashed`);
  else { assert.equal(t.m, 1, `block ${i}: kind ${p[2]} (not a count) drawn solid`); dashed++; }
});
assert.ok(D.p.some((p) => typeof p[8] !== "number" && p[2] === 1 && blockStyle(p, false).m === 1), "no residential SF-CHAMP block drawn dashed");
console.log(`side-street traffic: all ${dashed} coloured blocks without a count are dashed`);

// 5. With no "modelled" key row (t-MJmuAY2PyrVJ, 2026-12-09), a colour's row counts every block drawn in it except our
// block model's (p[2] 4, never in the totals), so in the embed's residential view the rows over 2 a minute add up to
// the headline's blocks over 2 a minute.
{
  assert.ok(html.includes("if (t.k >= 0 && D.p[i][2] !== 4) cnt[t.k]++;"), "the key rows don't count modelled blocks with their colour");
  const cnt = [0, 0, 0, 0, 0];
  D.p.forEach((p, i) => { const t = blockStyle(p, true); if (t.k >= 0 && p[2] !== 4) cnt[t.k]++; });
  assert.equal(cnt[2] + cnt[3] + cnt[4], D.fig.over, `the key rows over 2 a minute (${cnt.slice(2)}) don't add up to the headline's ${D.fig.over}`);
  console.log(`side-street traffic: key rows over 2 a minute add up to the headline's ${D.fig.over}`);
}
