// The route files a tap draws are of the same run as the convenience map's minutes.
//
// On 2026-12-09 the map's data was that day's rerun and its route files were two days older, and no check said so. The
// pointer to the route files (data/convenience-map/routes.json) carries the stamp of the run they were exported from,
// and this recomputes the stamp of the page's own data.json (src/convenience-run.mjs). Where they differ, re-export
// the route files from the page's run and pack them (tools/travel/convenience-routes-pack.py).
//
// Run: node tests/convenience-routes-run-test.mjs
import fs from "node:fs";
import { runStamp } from "../src/convenience-run.mjs";

const read = (f) => JSON.parse(fs.readFileSync(new URL("../data/convenience-map/" + f, import.meta.url), "utf8"));
const D = read("data.json"), P = read("routes.json"), run = runStamp(D);
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
check(P.run === run, `the route files are of the page's run (routes.json ${P.run}, data.json ${run})`);
// the stamp moves with one block's minutes, and not with the page's words
const row = D.rows.find((r) => r[0]), was = row[0][0];
row[0][0] = was + 0.1;
check(runStamp(D) !== run, "a run that moves one trip by a tenth of a minute has another stamp");
row[0][0] = was;
check(runStamp({ ...D, about: "x" }) === run, "the page's words don't change the stamp");
console.log(fail ? `${fail} failed` : "convenience-routes-run: all passed");
process.exit(fail ? 1 : 0);
