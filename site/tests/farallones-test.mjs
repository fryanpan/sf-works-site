// No map draws the Farallon Islands as part of District 4. Bryan, 2026-12-10: "District 4 shouldn't include the Farallon
// islands -- please fix in all maps".   node tests/farallones-test.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
// a [lon, lat] pair whose longitude is out by the islands, such as [-123.00111,37.63983] or [-122.94501,37.66977]
const FAR = /\[\s*-(?:122\.[7-9]|123\.[01])\d*,\s*37\.[67]\d*\s*\]/;
let failed = 0, read = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!/\.(json|geojson|js|html)$/.test(e.name)) continue;
    const hit = FAR.exec(fs.readFileSync(p, "utf8"));
    read++;
    if (hit) { failed++; console.error(`FAIL ${path.relative(DATA, p)}: ${hit[0]} is out by the Farallon Islands`); }
  }
};
walk(DATA);
const d4 = JSON.parse(fs.readFileSync(path.join(DATA, "supervisor-districts.json"), "utf8")).districts.find((d) => d.district === 4);
const west = Math.min(...d4.coords.flat(2).map((p) => p[0]));
if (!(west > -122.53)) { failed++; console.error(`FAIL District 4 reaches west to ${west}`); }
if (!FAR.test("[-123.00111,37.63983]") || FAR.test("[-122.4945,37.7425]")) { failed++; console.error("FAIL the test's own pattern"); }
console.log(failed ? `${failed} failed` : `ok: no Farallon Islands in ${read} data files`);
process.exit(failed ? 1 : 0);
