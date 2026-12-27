#!/usr/bin/env node
// Tests that every published file made from the Convenience Map's minutes is made from the build the map shows. Each one
// names its build, and this works the map's own out from its page data and fails where one differs. The Muni planner's
// files once stayed weeks behind the map and nothing said so.
//   run      the run stamp (src/convenience-run.mjs): the per-block route files, and the Muni planner's files
//   routing  the routing build's id: the crowding figures (tests/muni-crowded-routing-build-test.mjs says more)
//   rule     how it counts people: the curve's slope and centres and the minutes added to a bike ride. The planner works
//            its figures out from its own copy, and once kept an older cutoff and an older bike start.
//
//   node site/tests/convenience-build-id-test.mjs
//   CONV_DATA=<a folder laid out as site/data> node site/tests/convenience-build-id-test.mjs   # another tree's files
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

/** The map's counting rule as the planner's files carry it (area-scenario-build.py counting_rule()). */
export function rule(D) {
  const { slope, centres } = D.params.mode_choice;
  return JSON.stringify({ slope, w: centres.typical, h: centres.high, bikeStart: D.params.bike_start_min });
}
const ruleOf = (P) => P.rule && JSON.stringify({ slope: P.rule.slope, w: P.rule.centres?.w, h: P.rule.centres?.h, bikeStart: P.rule.bikeStart });
/** [file, the map's rule, its own] for each planner file that counts another way. */
export const otherRules = (D, files) => files.map(([f, r]) => [f, rule(D), r]).filter(([, want, got]) => want !== got);

const planner = fs.readdirSync(path.join(DATA, "muni-area-planner")).filter((f) => f.endsWith(".json")).sort();
const plans = planner.map((f) => [`muni-area-planner/${f}`, read("muni-area-planner", f)]);
const rules = plans.map(([f, P]) => [f, ruleOf(P)]);
const files = [
  ["convenience-map/routes.json", "run", read("convenience-map", "routes.json").run],
  ...plans.map(([f, P]) => [f, "run", P.run]),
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
const off = otherRules(D, rules);
check(!off.length, `every planner file counts people the way the map does (${rules.length} files)` + off.slice(0, 3).map(([f, want, got]) => `\n     ${f} counts by ${got || "no rule it names"}, the map by ${want}`).join(""));
// a map with another slope, centre or bike start counts another way, and so does a planner file with an older one
for (const [what, change] of [["slope", (P) => { P.mode_choice.slope = 2; }], ["centre", (P) => { P.mode_choice.centres.typical = 1.6; }], ["high school centre", (P) => { P.mode_choice.centres.high = 1.5; }], ["bike start", (P) => { P.bike_start_min = 0.78; }]]) {
  const x = { params: structuredClone(D.params) }; change(x.params);
  check(otherRules(x, rules).length === rules.length, `every planner file fails beside a map with another ${what}`);
}
check(otherRules(D, [["an old file", ruleOf({ cuts: { w: 1.5, h: 2 } })]]).length === 1, "a planner file with no rule fails");
// a map with one trip a tenth of a minute off, or routed on another street file, is another build
const w = structuredClone(D), at = w.rows.findIndex((r) => r[0] && typeof r[0][0] === "number");
w.rows[at][0][0] += 0.1;
check(["convenience-map/routes.json", "muni-area-planner/budget.json", "muni-area-planner/mission.json"].every((n) => otherBuilds(w, files).some(([f]) => f === n)), "the route files and the planner's fail beside a map with other minutes");
const s = structuredClone(D), legs = s.params.muni_waits.adjust.legs;
legs.inputs_read = { ...legs.inputs_read, "sf.osm.pbf": "0000000000000000" };
check(otherBuilds(s, files).some(([f]) => f === "muni-crowded-commutes.json"), "the crowding files fail beside a map routed on another street file");
console.log(failed ? `${failed} failed` : "convenience build id: ok");
process.exit(failed ? 1 : 0);
