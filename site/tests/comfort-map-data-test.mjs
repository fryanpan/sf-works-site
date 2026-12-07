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
process.exit(fails ? 1 : 0);
