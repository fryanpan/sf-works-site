#!/usr/bin/env node
// Tests that every published file made from the Convenience Map's minutes is made from the build the map shows. Each one
// names its build, and this works the map's own out from its page data and fails where one differs. The Muni planner's
// files once stayed weeks behind the map and nothing said so.
//   run      the run stamp (src/convenience-run.mjs): the per-block route files, and the Muni planner's files
//   routing  the routing build's id: the crowding figures (tests/muni-crowded-routing-build-test.mjs says more)
// The one exception is planner-not-rebuilt.json beside this test: the planner's files that were built before it, each by
// its exact contents. Any other planner file, or a listed one that changes, has to name the map's build.
//
//   node site/tests/convenience-build-id-test.mjs
//   CONV_DATA=<a folder laid out as site/data> node site/tests/convenience-build-id-test.mjs   # another tree's files
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { runStamp } from "../src/convenience-run.mjs";
import { routingId } from "./muni-crowded-routing-build-test.mjs";

const DATA = process.env.CONV_DATA || path.join(import.meta.dirname, "..", "data");
const read = (...f) => JSON.parse(fs.readFileSync(path.join(DATA, ...f), "utf8"));

/** [file, what it should name, what it names] for each file that isn't of D's build. */
export function otherBuilds(D, files) {
  const run = runStamp(D), routing = routingId(D.params.muni_waits.adjust.legs);
  return files.map(([f, kind, got]) => [f, kind === "run" ? run : routing, got]).filter(([, want, got]) => want !== got);
}

const LEFT = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "planner-not-rebuilt.json"), "utf8"));
/** Whether a planner file is, byte for byte, one listed as not rebuilt. */
export const notRebuilt = (name, bytes) => LEFT.files[name] === crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16);

const planner = fs.readdirSync(path.join(DATA, "muni-area-planner")).filter((f) => f.endsWith(".json")).sort();
const bytes = (f) => fs.readFileSync(path.join(DATA, "muni-area-planner", f));
const left = planner.filter((f) => notRebuilt(f, bytes(f)));
const files = [
  ["convenience-map/routes.json", "run", read("convenience-map", "routes.json").run],
  ...planner.filter((f) => !left.includes(f)).map((f) => [`muni-area-planner/${f}`, "run", read("muni-area-planner", f).run]),
  ["muni-crowded-commutes.json", "routing", read("muni-crowded-commutes.json").routing?.id],
  ["muni-rider-flows.json", "routing", read("muni-rider-flows.json").routing],
  ["muni-school-flows.json", "routing", read("muni-school-flows.json").routing],
];
const D = read("convenience-map", "data.json");
let failed = 0;
const check = (ok, name) => { console.log((ok ? "ok   " : "FAIL ") + name); if (!ok) failed++; };

check(planner.length > 40, `the planner has a file for each neighborhood, an index and the budget (${planner.length})`);
const bad = otherBuilds(D, files);
check(!bad.length, `every file is of the build the map shows (${files.length} files)` + bad.slice(0, 5).map(([f, want, got]) => `\n     ${f} is of ${got || "no build it names"}, the map of ${want}`).join("") + (bad.length > 5 ? `\n     and ${bad.length - 5} more` : ""));
if (left.length) console.log(`     and ${left.length} planner files listed as not rebuilt: ${LEFT.reason}`);
check(!Object.keys(LEFT.files).some((f) => !left.includes(f)), "every file listed as not rebuilt is still the one listed" + Object.keys(LEFT.files).filter((f) => !left.includes(f)).slice(0, 5).map((f) => `\n     ${f} has changed: rebuild it on the map's build and take it off planner-not-rebuilt.json`).join(""));
check(!planner.length || !notRebuilt(planner[0], Buffer.concat([bytes(planner[0]), Buffer.from("\n")])), "a listed file that changes by a byte is no longer excused");
check(!notRebuilt("a-new-neighborhood.json", bytes(planner[0])), "a new planner file isn't excused");
// a map with one trip a tenth of a minute off, or routed on another street file, is another build
const w = structuredClone(D), at = w.rows.findIndex((r) => r[0] && typeof r[0][0] === "number");
w.rows[at][0][0] += 0.1;
check(otherBuilds(w, files).some(([f]) => f === "convenience-map/routes.json"), "the route files fail beside a map with other minutes");
const s = structuredClone(D), legs = s.params.muni_waits.adjust.legs;
legs.inputs_read = { ...legs.inputs_read, "sf.osm.pbf": "0000000000000000" };
check(otherBuilds(s, files).some(([f]) => f === "muni-crowded-commutes.json"), "the crowding files fail beside a map routed on another street file");
console.log(failed ? `${failed} failed` : "convenience build id: ok");
process.exit(failed ? 1 : 0);
