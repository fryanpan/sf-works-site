// The comfort map's published data (site/data/comfort-map/, written by tools/travel/comfort-map.py --site).
//
// Bryan, 2026-12-08, docs/decisions/street-safety.md "Drop intersection comfort scores; intersections add wait time
// only": the comfort model scores blocks only, and walking counts by time with no block comfort score. So the files
// hold biking block scores and nothing for corners or walking: no corners.json, no walking scores in blocks.json or a
// period file, and no corner panels or walking rows in the tiles. Every ridden block still has its biking share, held
// to the car-free street's 81%.
import fs from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";

const DIR = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), "..", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(nodePath.join(DIR, ...p), "utf8"));
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };

check(!fs.existsSync(nodePath.join(DIR, "corners.json")), "no corners.json");
const b = read("blocks.json");
check(!("walk" in b), "blocks.json has no walking scores");
const ridden = b.bike.filter(Boolean).length;
check(ridden > 10000, `${ridden} blocks have a biking score`);
const top = Math.max(...b.bike.filter(Boolean).flat().map((p) => p[2]));
check(top <= 810, `no biking share above 81% (highest ${top / 10}%)`);
const periods = fs.readdirSync(nodePath.join(DIR, "periods")).sort();
check(periods.length === 7, `seven times of day (${periods.join(", ")})`);
for (const f of periods) {
  const keys = Object.keys(read("periods", f)).sort().join(",");
  check(keys === "bike,mph,vph", `${f}: biking, traffic and speed only (${keys})`);
}
let corner = 0, walkRows = 0;
for (const f of fs.readdirSync(nodePath.join(DIR, "tiles"))) {
  const t = read("tiles", f);
  if (t.c) corner++;
  walkRows += Object.values(t.b || {}).filter((v) => "w" in v).length;
}
check(!corner && !walkRows, `no corner panels (${corner} tiles) and no walking rows (${walkRows} blocks) in the tiles`);
const counts = read("meta.json").counts;
check(!Object.keys(counts).some((k) => /corner|walk/.test(k)), "meta.json counts no corners and no walking");
process.exit(fails ? 1 : 0);
