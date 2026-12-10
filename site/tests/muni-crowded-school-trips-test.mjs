#!/usr/bin/env node
// Tests the school trips view of the "Who has crowded commutes" map (src/muni-crowded-commutes.mjs), the figure a doc
// frames with ::scratch{block="muni-crowded-school-trips"}. Bryan asked, at the commute map's heading: "Can we add a
// similar map for school trips?" So the same component, in a school view:
//   - the picker offers only the morning and afternoon school bell windows, the morning bell pressed;
//   - the citywide line and the caption are the bells' only, count first;
//   - the colour key, the crowding rule and the bubbles' data are the commute map's;
//   - bubbles are scaled so the busiest neighborhood is as big as on the commute map, and the share is printed on as
//     many bubbles as there;
//   - the 29 and 14R readout stays with the commute map (one place per fact).
// And the figure page (data/embeds/muni-crowded-school-trips.html) holds that one map, its heading, its data inside
// the page (a board frame can't fetch), and posts its height.
//
//   node site/tests/muni-crowded-school-trips-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const cc = await import(path.join(ROOT, "site", "src", "muni-crowded-commutes.mjs"));
const D = cc.crowdedCommutes();
const fmt = (n) => Math.round(n).toLocaleString("en-US");

const F = cc.crowdedCommutesMap(D, { view: "school" });
const buttons = [...F.matchAll(/<button type="button" data-pk="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map((m) => [m[1], m[2], m[3]]);
assert.deepEqual(buttons.map((b) => b[0]), ["bell_am", "bell_pm"], `school view: the picker offers the two bell windows only, offers ${buttons.map((b) => b[0])}`);
assert.deepEqual(buttons.map((b) => b[2]), ["School AM", "School PM"], "the buttons say School AM and School PM");
assert.equal(buttons.find((b) => b[1] === "true")?.[0], "bell_am", "the morning bell is pressed by default");
assert.match(F, /<figure class="muni-fig mu-cc" data-pk="bell_am" data-default="bell_am"/, "the figure opens on the morning bell and says so for its script");

// the citywide line, one per bell, count first; nothing about commuters
for (const k of ["bell_am", "bell_pm"]) {
  const line = new RegExp(`<span class="pk" data-pk="${k}"${k === "bell_am" ? "" : " hidden"}><b>${fmt(D.city[k][0])}</b> of ${fmt(D.city.students)} high schoolers[^<]*<small>${Math.round(100 * D.city[k][1])}%</small>`);
  assert.match(F, line, `${k}: the citywide line, count first`);
}
assert.doesNotMatch(F, /data-pk="(am|pm)"/, "no rush hour choice, line or caption in the school view");
assert.doesNotMatch(F, /transit commuters/, "nothing about commuters");
assert.doesNotMatch(F, /mu-cc-lines/, "the 29 and 14R readout stays with the commute map");

// the commute map's key and rule
const keyOf = (h) => /<p class="mu-peak-key">.*?<\/p>/.exec(h)[0];
const all = cc.crowdedCommutesMap(D);
assert.equal(keyOf(F), keyOf(all), "the same colour key as the commute map");
const dataOf = (h) => JSON.parse(/<script type="application\/json" id="mu-cc-data">([^<]*)<\/script>/.exec(h)[1]);
const S = dataOf(F), A = dataOf(all);
assert.deepEqual([S.cuts, S.colors, S.few, S.cover], [A.cuts, A.colors, A.few, A.cover], "the same cuts, colours and grey rules");
assert.deepEqual(S.hoods, A.hoods, "the same neighborhoods and figures");
// the commute map is as it was
assert.deepEqual(A.rk ?? 1, 1, "the commute map's bubbles keep their size");
assert.equal(A.lab ?? 400, 400, "the commute map labels bubbles of 400 or more");
const maxR = Math.max(...D.hoods.map((h) => h.riders || 0)), maxS = Math.max(...D.hoods.map((h) => h.students || 0));
assert.ok(Math.abs(S.rk * Math.sqrt(maxS) - Math.sqrt(maxR)) < 0.5, `the busiest neighborhood's bubble is as wide as on the commute map (rk ${S.rk})`);
assert.ok(S.lab < 400 && S.lab > 50, `labels go on smaller student counts (${S.lab})`);
const withShare = S.hoods.filter((h) => h[6] >= S.few && h[7][1] != null && h[9] >= S.cover);
assert.ok(withShare.length >= 20, `20 or more neighborhoods with a morning bell share, ${withShare.length}`);

// the script takes its default from the figure, so the Muni page keeps PM and the school view opens on the bell
assert.match(cc.CROWDED_COMMUTES_SCRIPT, /getAttribute\("data-default"\)/, "the script reads the figure's default");
assert.match(cc.CROWDED_COMMUTES_SCRIPT, /D\.rk/, "the script scales the bubbles by the figure's own factor");

// the figure page a board doc frames
const html = fs.readFileSync(path.join(ROOT, "site", "data", "embeds", "muni-crowded-school-trips.html"), "utf8");
const count = (re) => (html.match(re) || []).length;
assert.equal(count(/class="mu-cc-map\b/g), 1, "exactly one map");
assert.equal(count(/<figure\b/g), 1, "only the one figure");
assert.match(html, /<h2[^>]*>Who rides standing-room buses to school<\/h2>/, "the map's heading");
assert.equal(count(/<h[1-6]\b/g), 1, "no other heading");
assert.match(html, /<script type="application\/json" id="mu-cc-data">\{/, "the data is inside the page");
assert.doesNotMatch(html, /fetch\([^)]*(muni|crowd|\.json)/, "the data is not fetched: a board frame is sandboxed");
assert.match(html, /type: "sfworks:height"/, "posts its height");
assert.match(html, /data-default="bell_am"/, "the page opens on the morning bell");
assert.doesNotMatch(html, /data-pk="(am|pm)"/, "no rush hour views in the page");
console.log("muni-crowded-school-trips-test: ok");
