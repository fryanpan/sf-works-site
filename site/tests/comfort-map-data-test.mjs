// The comfort map's published data (site/data/comfort-map/, written by tools/travel/comfort-map.py --site).
//
// Bryan, 2026-12-06: "I requested just to show one intersection rating for each roadway". A biking corner's score is
// riding straight across its streets, a stopped crossing counted as comfortable (comfort-map.py bike_crossing_min()),
// so taking the left turns out of it must not leave more corners unscored than the 646 the map had while lefts set
// it. In every time of day too (periods/<id>.json "cb").
import fs from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";

const DIR = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), "..", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(nodePath.join(DIR, ...p), "utf8"));
const BEFORE = 646;   // corners with no biking score in the build of 2026-12-04, when left turns set it
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };

const c = read("corners.json");
const none = (a) => a.filter((v) => v == null).length;
check(none(c.bike) <= BEFORE, `biking: ${none(c.bike)} of ${c.bike.length} corners unscored, at most ${BEFORE}`);
for (const f of fs.readdirSync(nodePath.join(DIR, "periods")).sort()) {
  const p = read("periods", f);
  check(p.cb.length === c.bike.length && none(p.cb) <= BEFORE, `${f}: ${none(p.cb)} corners unscored for biking, at most ${BEFORE}`);
}

// Bryan, 2026-12-07: "Can you show how each factor changes the comfort score?" Every crossing whose share is its street's
// own score carries its factor breakdown (comfort-map.py row_points(), lib/comfort_parts.py): [best case %, [[factor,
// points lost], ...]], the rows adding up to best case minus the crossing's share, within a point of rounding. A biking
// share held to the street ridden (street_share) is that street's, and a stopped street ridden across scores the car-free
// 81% with no factors, so neither has one.
const S = read("strings.json").s, FACTORS = new Set(["traffic", "ridden", "speed", "lanes", "width", "road", "lane", "marking", "wait", "seniors", "turns"]);
let scored = 0, missing = 0, off = [], unknown = new Set();
for (const f of fs.readdirSync(nodePath.join(DIR, "tiles")).sort()) {
  for (const cd of Object.values(read("tiles", f).c || {})) {
    for (const r of cd.r) {
      for (const [ix, x] of [[6, r[6]], [7, r[7]]]) {
        if (!x || x[1] == null || (x[3] && "street_share" in x[3])) continue;
        if (!x[4] && ix === 7 && x[1] === 810) continue;
        scored++;
        if (!x[4]) { missing++; continue; }
        const [best, rows] = x[4], end = best - rows.reduce((t, q) => t + q[1], 0);
        rows.forEach((q) => { if (!FACTORS.has(q[0])) unknown.add(q[0]); });
        if (Math.abs(end - Math.round(x[1] / 10)) > 1) off.push(`${S[r[1]]}: ${best} less ${rows.map((q) => q.join(" ")).join(", ")} is not ${x[1] / 10}`);
      }
    }
  }
}
check(scored > 1000 && missing === 0, `every one of ${scored} crossings scored on their street has its factor breakdown (${missing} without)`);
check(!off.length, `each breakdown adds up to its crossing's share (${off.length} don't: ${off.slice(0, 2).join("; ")})`);
check(!unknown.size, `every factor is one the panel names (${[...unknown].join(", ")})`);
process.exit(fails ? 1 : 0);
