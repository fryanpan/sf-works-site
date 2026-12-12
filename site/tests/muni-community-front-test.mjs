#!/usr/bin/env node
// Tests the Muni dashboard's community front page (src/pages/transportation-muni.mjs) and the move of its technical
// figures to /transportation/muni/performance (transportation-muni-performance.mjs). Bryan, 2026-12-07: "On the main
// Muni Dashboard, can we start instead with a community-oriented front page ... And move all of the technical metrics
// to the second page. 1) Ridership, 2) Satisfaction 3) Key Trips 3.1) Commute ... 3.2) School".
//   - the front page's sections run in his order, and none of the technical sections is left on it;
//   - every section id the front page had before sits on the performance page, and an old link to one (or with the old
//     ?days= period) goes on there, keeping its hash and query;
//   - the breadcrumb's menu lists the performance page;
//   - the commute access section is gone (Bryan, 2026-12-08: "too speculative");
//   - the figures in the headings and charts are the data's: ridership and satisfaction from muni.json, who can get to
//     school without a car or a bike from the convenience map's data, riders' figures from muni-crowded-commutes.json, with a
//     district left out where Who Rides Crowded Buses leaves it out.
//
//   node site/tests/muni-community-front-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

const P = (f) => path.join(ROOT, "site", "src", "pages", f);
const front = await import(P("transportation-muni.mjs"));
const perf = await import(P("transportation-muni-performance.mjs"));
const html = front.render(), perfHtml = perf.render();
const J = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", f), "utf8"));
const fmt = (n) => Math.round(n).toLocaleString("en-US");
let n = 0; const ok = (m) => { n++; console.log(`ok   ${m}`); };

// ---- order --------------------------------------------------------------------------------------------------------
const ORDER = ["ridership", "riders-by-day", "satisfaction", "satisfaction-trend", "key-trips", "commute", "commute-riders", "school", "school-riders"];
const at = (id) => { const i = html.search(new RegExp(`<h[234][^>]* id="${id}"`)); assert.ok(i >= 0, `no heading id="${id}" on the front page`); return i; };
ORDER.reduce((prev, id) => { const i = at(id); assert.ok(i > prev, `"${id}" should come after the section before it`); return i; }, -1);
assert.match(html.slice(at("ridership"), at("ridership") + 200), />Ridership</);
assert.match(html.slice(at("satisfaction"), at("satisfaction") + 200), />Satisfaction</);
assert.match(html.slice(at("key-trips"), at("key-trips") + 200), />Key Trips</);
ok("sections run Ridership, Satisfaction, Key Trips (Commute, then School), each with access before riders");

// ---- the technical figures moved -----------------------------------------------------------------------------------
for (const id of front.OLD_IDS) {
  assert.match(perfHtml, new RegExp(` id="${id}"`), `the performance page should carry the old section #${id}`);
  assert.doesNotMatch(html, new RegExp(`<[a-z0-9]+[^>]* id="${id}"`), `the front page still has #${id}, so an old link to it wouldn't move on`);
}
assert.doesNotMatch(html, /data-peak=|class="period"|mu-cc-map/, "no technical map or period switch left on the front page");
assert.equal(perf.path, "/transportation/muni/performance");
assert.equal(perf.file, "transportation/muni/performance/index.html");
ok(`the ${front.OLD_IDS.length} old section ids are all on the performance page and none on the front page`);

// ---- old links go on --------------------------------------------------------------------------------------------
const script = /<script>(\(function\(\)\{var ids=[\s\S]*?)<\/script>/.exec(html);
assert.ok(script && html.indexOf(script[0]) < html.indexOf("<h1"), "the old-link script runs before the page draws");
const follow = (search, hash) => {
  let went = null;
  vm.runInNewContext(script[1], { location: { search, hash, replace: (u) => { went = u; } }, URLSearchParams });
  return went;
};
assert.equal(follow("", "#wait-times"), "/transportation/muni/performance/#wait-times");
assert.equal(follow("?days=90", ""), "/transportation/muni/performance/?days=90");
assert.equal(follow("?days=30", "#crowd-map"), "/transportation/muni/performance/?days=30#crowd-map");
assert.equal(follow("?view=dist", ""), "/transportation/muni/performance/?view=dist");
assert.equal(follow("", "#ridership"), null, "a front page section stays");
assert.equal(follow("", ""), null, "the plain address stays");
ok("an old #section or ?days= link moves on to the performance page with its hash and query");

// ---- navigation ---------------------------------------------------------------------------------------------------
const { PAGES } = await import(path.join(ROOT, "site", "src", "muni.mjs"));
assert.deepEqual(PAGES.slice(0, 2).map((p) => p[0]), ["/transportation/muni", "/transportation/muni/performance"], "the breadcrumb menu lists Overview, then Performance");
assert.match(html, /<a href="\/transportation\/muni\/performance\/">Performance<\/a>/, "the front page links the performance page");
ok("the breadcrumb menu and the front page link the performance page");

// ---- figures from the data ----------------------------------------------------------------------------------------
const M = J("muni.json");
{
  const now = M.ridership.windows["365"].now;
  const y19 = M.ridership.trend.filter((t) => t.month.startsWith("2019")).map((t) => t.weekday);
  const pct = Math.round((100 * now) / (y19.reduce((a, b) => a + b, 0) / y19.length));
  assert.match(html, new RegExp(`id="riders-by-day">Muni carries ${fmt(Math.round(now / 1000) * 1000)} riders a weekday, ${pct}% of its 2019 level<`));
  const last = M.satisfaction.at(-1);
  assert.match(html.slice(at("satisfaction-trend"), at("satisfaction-trend") + 200), new RegExp(`${last.year}[^<]*${Math.round(last.pct)}%|${Math.round(last.pct)}%[^<]*`));
  ok(`ridership (${fmt(now)} a weekday, ${pct}% of 2019) and satisfaction (${last.pct}% in ${last.year}) are muni.json's`);
}
{
  // who can go without a car or a bike: the convenience map's own figures with Muni and Walk picked
  const { withoutBike } = await import(path.join(ROOT, "site", "src", "convenience-map", "story.mjs"));
  const W = withoutBike();
  // Bryan, 2026-12-08, on the commute access section: "too speculative, and I like that the rest of the muni dashboard
  // is not modeled, it's mostly based on reality." So it's gone: no heading, no chart, no claim in the page's lines.
  assert.doesNotMatch(html, /id="commute-access"/, "the commute access section should be gone");
  assert.doesNotMatch(html, /Commuters with a competitive trip|commuters are likeliest/, "the commute access chart and heading should be gone");
  assert.doesNotMatch(html, /SF commuters can get to work by Muni or on foot/, "the page description shouldn't carry the commute access figure");
  // the bike makes a difference: picking every mode gives at least as many
  const { figures } = await import(path.join(ROOT, "site", "src", "convenience-map", "story.mjs"));
  const F = figures();
  for (const k of ["work", "elementary", "middle", "high"]) {
    assert.equal(F[`${k}_muniwalk_n`], W.city[k][0], `${k}: the city figure matches the map's Muni and Walk view`);
    assert.ok(F[`${k}_n`] >= W.city[k][0], `${k}: adding the bike can't lower the count`);
  }
  assert.doesNotMatch(html, /id="school-access"/, "the school access section should be gone (Bryan: too speculative)");
  ok("the commute and school access sections are gone; the page shows measured riders only");
}
{
  // riders: Who Rides Crowded Buses' figures by district, left out where that map greys them
  const D = J("muni-crowded-commutes.json");
  for (const [g, list, n, min, routed, cover, ecover, there, back] of [
    ["commute", D.districts, "riders", "min", "routed", "cover", "ecover", "am_trip", "pm"],
    ["school", D.districts, "students", "smin", "srouted", "scover", "secover", "bell_am", "bell_pm"]]) {
    for (const d of list) {
      const few = d[n] < 100, unrouted = d[routed] < 0.3;
      const row = `District ${d.id}`;
      const cells = [...html.matchAll(/aria-label="([^"]*)"/g)].map((x) => x[1]).filter((x) => x.startsWith(g === "school" ? "SFUSD high schoolers' Muni trips" : "Transit commuters' Muni trips"));
      const cell = (title) => { const c = cells.find((x) => x.includes(`: ${title}, `)); assert.ok(c, `${g}: no ${title} chart`); return c.replace(/\.$/, "").split("; ").find((x) => x.startsWith(`${row} `) || x.includes(`, ${row} `)); };
      const crowd = cell("On a standing-room bus"), ewt = cell("Average wait, a day");
      assert.ok(!cells.some((x) => x.includes(": Extra wait, a day, ")), `${g}: the excess wait map is replaced by the average wait map`);
      if (few || unrouted) {
        assert.match(crowd, /Too few/, `${g} ${row}: left out on crowding`);
        assert.match(ewt, /Too few/, `${g} ${row}: left out on excess wait`);
        continue;
      }
      if (d[cover] >= 0.5) {
        const share = Math.round(1e4 * ((d[there][0] + d[back][0]) / (2 * d[n]))) / 1e4;
        // the page prints the count, then its percent of the riders (peopleCol), so the percent is the rounded count's
        const k = Math.round(d[n] * share);
        assert.ok(crowd.includes(`${row} ${fmt(k)} (${Math.round(100 * k / d[n])}%)`), `${g} ${row}: crowded riders, got ${crowd}`);
      } else assert.match(crowd, /Mostly on unread lines/, `${g} ${row}: too little of the ride on read buses for a crowding figure`);
      // average wait prints in whole minutes (Bryan, 2026-12-11; tests/muni-wait-whole-minutes-test.mjs)
      if (d[ecover] >= 0.5) assert.ok(ewt.includes(`${row} ${d[min][5].toFixed(0)} min`), `${g} ${row}: average wait, got ${ewt}`);
      assert.ok(cell("Time on Muni, a day").includes(`${row} ${d[min][3].toFixed(1)} min`), `${g} ${row}: time on Muni`);
    }
  }
  const D10 = D.districts.find((d) => d.id === "10");
  if (D10.routed < 0.3) assert.ok(!/District 10 commuters/.test(html), "a district with no commute figure isn't named in a heading");
  ok("riders' counts, crowded riders, extra wait and time on Muni are muni-crowded-commutes.json's, by district, left out where its map greys them");
}
{
  // Bryan, 2026-12-08: "for districts that are high train ridership, put an asterisk beside their crowding %". A
  // district with RAIL_HIGH or more of its ride minutes on rail gets "*" wherever its crowding figure prints: the map
  // label and the figure's text; and the row carries the footnote saying why.
  const { RAIL_HIGH, RAIL_NOTE } = await import(path.join(ROOT, "site", "src", "muni-community.mjs"));
  assert.equal(RAIL_HIGH, 0.25);
  const D = J("muni-crowded-commutes.json");
  const unesc = (x) => x.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const fig = (id) => { const i = html.indexOf(`id="${id}"`); const f = html.slice(i).match(/<figure class="mc-maps-fig"[\s\S]*?<\/figure>/); assert.ok(f, `${id}: no maps figure`); return f[0]; };
  for (const [id, railKey] of [["school-riders", "srail"], ["commute-riders", "rail"]]) {
    const f = fig(id);
    const stat = unesc(f.match(/aria-label="([^"]*: On a standing-room bus, [^"]*)"/)[1]);
    const crowdMap = f.split('<div class="mc-map">')[1];
    for (const d of D.districts) {
      const piece = stat.split("; ").find((x) => x.startsWith(`District ${d.id} `) || x.includes(`, District ${d.id} `));
      const has = /\d+%\)\*/.test(piece), want = d[railKey] >= RAIL_HIGH && /%\)/.test(piece);
      assert.equal(has, want, `${id} District ${d.id}: asterisk on crowding is ${has}, the rule (${railKey} ${d[railKey]}) says ${want}`);
      const label = crowdMap.match(new RegExp(`<text[^>]*data-d="${d.id}"[^>]*>([^<]*)<`));
      assert.equal(/%\*$/.test(label[1]), want, `${id} District ${d.id}: map label "${label[1]}"`);
    }
    const starred = D.districts.some((d) => d[railKey] >= RAIL_HIGH), noted = f.includes(RAIL_NOTE.replace(/'/g, "&#39;")) || f.includes(RAIL_NOTE);
    assert.equal(noted, starred, `${id}: the footnote is under the maps exactly when a district is starred`);
  }
  const sf = fig("school-riders");
  const lab = (d) => sf.split('<div class="mc-map">')[1].match(new RegExp(`<text[^>]*data-d="${d}"[^>]*>([^<]*)<`))[1];
  // Muni Metro's trains send readings and count (Bryan, 2026-12-09), so rail here is the F, cable
  // cars and BART only, and no district rides enough of them for an asterisk; Districts 3 and 6 had one for Metro
  assert.doesNotMatch(lab(3), /%\*$/, "District 3's school crowding figure has no asterisk now that Metro counts");
  assert.doesNotMatch(lab(6), /%\*$/, "District 6's school crowding figure has no asterisk now that Metro counts");
  assert.doesNotMatch(lab(1), /\*/, "District 1's school crowding figure has no asterisk");
  ok("high-rail districts' crowding figures carry an asterisk on the map and in the text (school: Districts 3 and 6, not 1), with the footnote");
}
ok(`${n} checks`);
console.log("muni-community-front-test: ok");
