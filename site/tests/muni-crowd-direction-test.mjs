#!/usr/bin/env node
// Tests that the Muni dashboard's crowding-by-hour chart ("Buses are most crowded in the afternoon rush", data.crowdByHour
// in site/data/muni.json, built by tools/muni/muni-ewt/site_data.py) counts each line's busier direction, not both
// directions pooled. Bryan, 2026-12-06: pooling lets a near-empty inbound bus dilute a packed outbound one, which
// disconnects the chart from what riders feel. For each line and hour the direction with the higher share at standing
// room or fuller is kept (among directions with 60 or more readings, else the one with more readings), then lines
// are pooled by readings. The chart's key says so.
//
//   node site/tests/muni-crowd-direction-test.mjs
//
// Part of `npm run check` in site/, through tests/muni-overview-maps-test.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

const CROWDED = ["standing_room", "crushed", "full", "not_accepting"];
const READS = 60;
const csv = fs.readFileSync(path.join(ROOT, "data", "muni-ewt", "optimizer", "crowding_levels_hour.csv"), "utf8").trim().split("\n");
const head = csv[0].split(",");
const rows = csv.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [head[i], v])))
  .filter((r) => r.day_type === "weekday" && +r.hour >= 6 && +r.hour <= 22);
const crowded = (r) => CROWDED.reduce((a, k) => a + +r[k], 0);
const share = (r) => (+r.reads ? crowded(r) / +r.reads : 0);

const byHourLine = new Map();
for (const r of rows) {
  const k = `${r.hour}|${r.line}`;
  if (!byHourLine.has(k)) byHourLine.set(k, []);
  byHourLine.get(k).push(r);
}
const pooled = {}, busier = {};
for (const [k, rs] of byHourLine) {
  const h = +k.split("|")[0];
  pooled[h] ??= [0, 0]; busier[h] ??= [0, 0];
  for (const r of rs) { pooled[h][0] += crowded(r); pooled[h][1] += +r.reads; }
  const ok = rs.filter((r) => +r.reads >= READS);
  const pick = (ok.length ? ok : [rs.reduce((a, b) => (+b.reads > +a.reads ? b : a))])
    .reduce((a, b) => (share(b) > share(a) || (share(b) === share(a) && +b.reads > +a.reads) ? b : a));
  busier[h][0] += crowded(pick); busier[h][1] += +pick.reads;
}

const data = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "muni.json"), "utf8"));
const hours = data.crowdByHour.hours;
assert.equal(hours.length, 17, "6am to 10pm");
let differ = 0;
for (const x of hours) {
  const shown = CROWDED.reduce((a, k) => a + (x[k] || 0), 0);
  const want = 100 * busier[x.hour][0] / busier[x.hour][1], pool = 100 * pooled[x.hour][0] / pooled[x.hour][1];
  assert.ok(Math.abs(shown - want) < 0.05, `${x.hour}h: chart shows ${shown.toFixed(2)}% crowded, the busier direction gives ${want.toFixed(2)}% (both directions pooled: ${pool.toFixed(2)}%)`);
  if (Math.abs(want - pool) > 1) differ++;
}
assert.ok(differ >= 5, `the busier direction should differ from pooled in most hours, differs in ${differ}`);

const { render } = await import(path.join(ROOT, "site", "src", "pages", "transportation-muni-performance.mjs"));
const html = render();
const i = html.indexOf('id="crowd-hours"');
assert.ok(i >= 0, "no crowding-by-hour chart");
assert.match(html.slice(i, html.indexOf("</figure>", i)), /<p class="key-line">[^<]*the busier direction of each line/, "the chart's key should say it counts the busier direction of each line");
console.log("muni-crowd-direction-test: ok");
