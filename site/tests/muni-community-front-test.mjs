#!/usr/bin/env node
// Tests the Muni dashboard's community front page (src/pages/transportation-muni.mjs) and the move of its technical
// figures to /transportation/muni/performance (transportation-muni-performance.mjs). Bryan, 2026-12-07: "On the main
// Muni Dashboard, can we start instead with a community-oriented front page ... And move all of the technical metrics
// to the second page. 1) Ridership, 2) Satisfaction 3) Key Trips 3.1) Commute ... 3.2) School".
//   - the front page's sections run in his order, and none of the technical sections is left on it;
//   - every section id the front page had before sits on the performance page, and an old link to one (or with the old
//     ?days= period) goes on there, keeping its hash and query;
//   - the breadcrumb's menu lists the performance page;
//   - the figures in the headings and charts are the data's: ridership and satisfaction from muni.json, who can go
//     without a car or a bike from the convenience map's data, riders' figures from muni-crowded-commutes.json, with a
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
const ORDER = ["ridership", "riders-by-day", "satisfaction", "satisfaction-trend", "key-trips", "commute", "commute-access", "commute-riders", "school", "school-access", "school-riders"];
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
  const [wn, wof] = W.city.work;
  assert.ok(wn > 0 && wn < wof, "some but not all commuters have a Muni or walking commute");
  const sh = (d) => d.work[0] / d.work[1];
  const hi = W.districts.reduce((a, b) => (sh(b) > sh(a) ? b : a)), lo = W.districts.reduce((a, b) => (sh(b) < sh(a) ? b : a));
  assert.match(html, new RegExp(`id="commute-access">Without a bike, District ${hi.d} commuters are likeliest[^<]*District ${lo.d}'s least<`));
  assert.ok(html.includes(`All of SF ${fmt(wn)} (${Math.round((100 * wn) / wof)}%)`), "the city's commute access is the chart's top row");
  // the bike makes a difference: picking every mode gives at least as many
  const { figures } = await import(path.join(ROOT, "site", "src", "convenience-map", "story.mjs"));
  const F = figures();
  for (const k of ["work", "elementary", "middle", "high"]) {
    assert.equal(F[`${k}_muniwalk_n`], W.city[k][0], `${k}: the city figure matches the map's Muni and Walk view`);
    assert.ok(F[`${k}_n`] >= W.city[k][0], `${k}: adding the bike can't lower the count`);
  }
  // each district's row in the commute chart prints its count and share
  for (const d of W.districts) {
    const [dn, dof] = d.work;
    assert.ok(html.includes(`District ${d.d} ${fmt(dn)} (${Math.round((100 * dn) / dof)}%)`), `District ${d.d}: commute access ${fmt(dn)} missing from the chart`);
  }
  const share = (k) => W.city[k][0] / W.city[k][1];
  const hard = ["elementary", "middle", "high"].reduce((a, b) => (share(b) < share(a) ? b : a));
  assert.match(html, new RegExp(`id="school-access">${hard[0].toUpperCase()}${hard.slice(1)} school is the hardest`, "i"));
  ok(`commute access (${fmt(wn)} of ${fmt(wof)}) and school access (${hard} hardest) are the convenience map's figures`);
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
      const crowd = cell("On a crowded bus"), ewt = cell("Extra wait, a day");
      if (few || unrouted) {
        assert.match(crowd, /Too few/, `${g} ${row}: left out on crowding`);
        assert.match(ewt, /Too few/, `${g} ${row}: left out on excess wait`);
        continue;
      }
      if (d[cover] >= 0.5) {
        const share = Math.round(1000 * ((d[there][0] + d[back][0]) / (2 * d[n]))) / 1000;
        assert.ok(crowd.includes(`${row} ${fmt(Math.round(d[n] * share))} (${Math.round(100 * share)}%)`), `${g} ${row}: crowded riders, got ${crowd}`);
      } else assert.match(crowd, /Mostly on trains/, `${g} ${row}: too little of the ride on read buses for a crowding figure`);
      if (d[ecover] >= 0.5) assert.ok(ewt.includes(`${row} ${d[min][2].toFixed(1)} min`), `${g} ${row}: excess wait, got ${ewt}`);
      assert.ok(cell("Time on Muni, a day").includes(`${row} ${d[min][3].toFixed(1)} min`), `${g} ${row}: time on Muni`);
    }
  }
  const D10 = D.districts.find((d) => d.id === "10");
  if (D10.routed < 0.3) assert.ok(!/District 10 commuters/.test(html), "a district with no commute figure isn't named in a heading");
  ok("riders' counts, crowded riders, extra wait and time on Muni are muni-crowded-commutes.json's, by district, left out where its map greys them");
}
ok(`${n} checks`);
console.log("muni-community-front-test: ok");
