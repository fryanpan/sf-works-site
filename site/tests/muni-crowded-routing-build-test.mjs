#!/usr/bin/env node
// Tests that the crowded commutes figures were routed in the same build the convenience map ships. Bryan, 2026-12-14:
// "we should be using a common routing model for all routing-based reports so that they're all up to date." The
// shipped crowding figures were once built on a Muni-only legs file while the convenience map had moved to Muni, BART
// and Caltrain, so District 11's BART riders were put on the 14R. tools/muni/crowded-commutes.py records the build its
// legs came from (routing, routing_build() there); this test recomputes the id from the convenience map's page data
// (params.muni_waits.adjust.legs) the same way and fails when they differ, so a rebuilt convenience map fails here
// until the crowding files are rebuilt on its legs.
//
//   node site/tests/muni-crowded-routing-build-test.mjs
//   MUNI_CC_FILE=<an older muni-crowded-commutes.json> node site/tests/muni-crowded-routing-build-test.mjs   # fails
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DATA = path.join(import.meta.dirname, "..", "data");
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));

/** routing_build()'s id in tools/muni/crowded-commutes.py, from a muni-legs.json's params. */
export function routingId(lp) {
  const rail = lp.rail || {};
  const feeds = Object.entries(rail.feeds || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const keys = [...(lp.keys || [])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const parts = [lp.departure || "", lp.gtfs_sha256 || "", lp.osm_timestamp || "", (lp.muni_adjust || {}).key || "", rail.set || "muni",
    ...feeds.map(([n, f]) => `${n}=${f.sha256}`),
    ...Object.keys(lp.inputs_read || {}).sort().map((n) => `read ${n}=${lp.inputs_read[n]}`), ...keys];
  return crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 16);
}

const legs = read(path.join(DATA, "convenience-map", "data.json")).params?.muni_waits?.adjust?.legs;
assert.ok(legs && legs.keys?.length, "the convenience map's page data names its routing build (params.muni_waits.adjust.legs)");
const shipped = routingId(legs);
const cc = read(process.env.MUNI_CC_FILE || path.join(DATA, "muni-crowded-commutes.json"));
const r = cc.routing;
assert.ok(r && r.id, "muni-crowded-commutes.json names the routing build it was built from (rebuild it with tools/muni/crowded-commutes.py)");
assert.equal(r.id, shipped, `muni-crowded-commutes.json was routed in build ${r.id}, the convenience map ships ${shipped}: rebuild it on the convenience map's muni-legs.json`);
assert.equal(r.rail, legs.rail?.set || "muni", "routed on the same rail feeds as the convenience map");
assert.equal(r.gtfs_sha256, legs.gtfs_sha256);
assert.equal(r.departure, legs.departure);
assert.equal(r.pairs, legs.keys.length);
if (!process.env.MUNI_CC_FILE) {
  assert.equal(read(path.join(DATA, "muni-rider-flows.json")).routing, r.id, "the riders' flows are from the same build");
  const sf = path.join(DATA, "muni-school-flows.json");
  if (fs.existsSync(sf)) assert.equal(read(sf).routing, r.id, "the school flows are from the same build");
}
// a rail itinerary is never put on a Muni line: the flows name BART and Caltrain rides by operator
const lines = read(path.join(DATA, "muni-rider-flows.json")).lines;
assert.ok(!lines.some((l) => /^(BART|CT):/.test(l)), "no rail route id appears as a line");
console.log(`muni crowded routing build: ok (${r.id}, rail ${r.rail})`);
