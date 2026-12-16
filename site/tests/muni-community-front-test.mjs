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
      // a district has no routed floor (Bryan, 2026-12-14, "Show D10's figure"; routedFloor)
      const few = d[n] < 100, unrouted = false;
      const row = `District ${d.id}`;
      const cells = [...html.matchAll(/aria-label="([^"]*)"/g)].map((x) => x[1]).filter((x) => x.startsWith(g === "school" ? "SFUSD high schoolers' Muni trips" : "Transit commuters' Muni trips"));
      const cell = (title) => { const c = cells.find((x) => x.includes(`: ${title}, `) && x.includes("; District 1 ")); assert.ok(c, `${g}: no ${title} chart`); return c.replace(/\.$/, "").split("; ").find((x) => x.startsWith(`${row} `) || x.includes(`, ${row} `)); };
      const crowd = cell("Time on a standing-room bus, a day"), ewt = cell("Average wait, a day");
      assert.ok(!cells.some((x) => x.includes(": Extra wait, a day, ")), `${g}: the excess wait map is replaced by the average wait map`);
      if (few || unrouted) {
        assert.match(crowd, /Too few/, `${g} ${row}: left out on crowding`);
        assert.match(ewt, /Too few/, `${g} ${row}: left out on excess wait`);
        continue;
      }
      if (d[cover] >= 0.5) {
        // standing-room minutes a day there and back (min[0]), in whole minutes like the wait (Bryan, 2026-12-15:
        // "Was expecting standing room minutes")
        assert.ok(new RegExp(`(^|, )${row} ${d[min][0].toFixed(0)} min\\*?$`).test(crowd), `${g} ${row}: standing-room minutes ${d[min][0].toFixed(0)}, got ${crowd}`);
      } else assert.match(crowd, /Mostly on unread lines/, `${g} ${row}: too little of the ride on read buses for a crowding figure`);
      if (d[ecover] >= 0.5) assert.ok(ewt.includes(`${row} ${d[min][5].toFixed(0)} min`), `${g} ${row}: average wait, got ${ewt}`);
      assert.ok(cell("Total time on transit, a day").includes(`${row} ${d[min][3].toFixed(1)} min`), `${g} ${row}: total time on transit`);
    }
  }
  ok("riders' counts, standing-room minutes, average wait and time on transit are muni-crowded-commutes.json's, by district, left out where its map greys them");
}
{
  // Bryan, 2026-12-15, on the dashboard's front page: "Please remember to cut explanatory text and leave it for the
  // about". The maps carried an asterisk on a high-rail area's standing-room figure and a footnote under them; now
  // neither, and the area's details panel says it in one muted line instead, at every level the asterisk was on
  // (districts and neighborhoods), for the areas with RAIL_HIGH or more of their ride minutes on unread rail.
  const R = await import(path.join(ROOT, "site", "src", "muni-riders.mjs"));
  const { RAIL_HIGH, RAIL_LINE, panelData } = R;
  assert.equal(RAIL_HIGH, 0.25);
  assert.equal((await import(path.join(ROOT, "site", "src", "muni-community.mjs"))).RAIL_HIGH, RAIL_HIGH);
  const D = J("muni-crowded-commutes.json");
  assert.doesNotMatch(html, /class="mc-note"/, "no footnote paragraph under the rider maps");
  assert.ok(!html.includes("which send no occupancy readings, so its standing-room figure runs low"), "the old footnote's text is gone from the page");
  for (const f of html.match(/<figure class="mc-maps-fig"[\s\S]*?<\/figure>/g)) {
    assert.doesNotMatch(f, /<text[^>]*>[^<]*\*<\/text>/, "no map label ends in an asterisk");
    for (const al of f.match(/aria-label="[^"]*"/g)) assert.doesNotMatch(al, /\d\*/, `no figure text carries an asterisk: ${al.slice(0, 80)}`);
  }
  // the panel's data flags exactly the areas the asterisk rule picked, with a figure to qualify, and no tract
  const P = panelData(["district", "hood", "tract"], D);
  let flagged = 0;
  for (const [level, list, id] of [["district", D.districts, (x) => x.id], ["hood", D.hoods, (x) => x.name], ["tract", D.tracts || [], (x) => x.id]]) {
    for (const x of list) for (const g of ["commute", "school"]) {
      const row = P.areas[R.areaKey(level, id(x))][g], rail = (g === "school" ? x.srail : x.rail) ?? 0;
      const want = level !== "tract" && row[2] != null && rail >= RAIL_HIGH;
      assert.equal(row[10], want ? 1 : 0, `${level} ${id(x)} ${g}: rail ${rail}, figure ${row[2]}, flag ${row[10]}`);
      flagged += want;
    }
  }
  assert.ok(flagged > 0, "at least one area is flagged, so the panel line is exercised");
  // the panel prints the line for a flagged area and not for an unflagged one (the page's own script, in a sandbox)
  const js = R.RIDERS_JS.replace(/<\/?script[^>]*>/g, "\n");
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const ctx = { window: {}, document: { querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}), head: { appendChild() {} } }, location: { search: "" }, console };
  vm.createContext(ctx);
  try { vm.runInContext(js, ctx); } catch (e) { /* the route helpers may want more of the DOM; sfRiders is what's tested */ }
  const sf = ctx.window.sfRiders;
  assert.ok(sf && sf.panel, "window.sfRiders.panel is defined");
  const pick = (want) => { for (const [k, a] of Object.entries(P.areas)) for (const g of ["commute", "school"]) if (!k.startsWith("tract-") && a[g][10] === want && a[g][2] != null) return [k, g]; };
  const show = ([k, g]) => { const el = { innerHTML: "", querySelector: () => null }; sf.panel(el, P, k, g, { simple: true, access: g === "commute" }); return el.innerHTML; };
  const on = pick(1), off = pick(0);
  assert.ok(show(on).includes(`<p class="rp-foot rp-rail">${esc(RAIL_LINE)}</p>`), `${on.join(" ")}: the panel says its standing-room figure runs low`);
  assert.ok(!show(off).includes("rp-rail"), `${off.join(" ")}: no rail line in the panel`);
  ok(`no asterisk or footnote on the rider maps; the panel says a high-rail area's standing-room figure runs low (${flagged} area rows flagged)`);
}
ok(`${n} checks`);
console.log("muni-community-front-test: ok");
