// Average wait prints in whole minutes everywhere it shows: the crowding map's bubbles, its hover text and the Muni
// dashboard's table. Bryan, 2026-12-11, on Part 1.5's average-wait map: "In all versions of this diagram, show "13 min"
// instead of 12.6 and round to nearest number. In this story and also in the main dashboard".
import assert from "node:assert/strict";
import { crowdedTripsPage } from "../src/muni-crowded-trips.mjs";
import { minutesCol } from "../src/muni-community.mjs";

const html = crowdedTripsPage();
const src = html.match(/var show = function \(m, v\) \{[^\n]*\};/);
assert.ok(src, "the map has its figure formatter");
const show = new Function(`${src[0]}; return show;`)();
assert.equal(show("wait", 12.6), "13", "average wait rounds to the nearest minute");
assert.equal(show("wait", 12.4), "12");
assert.equal(show("share", 0.456), "46%", "a share stays a whole percent");
assert.equal(show("crowd", 12.64), "12.6", "standing-room minutes keep one decimal");
// a bubble's figure (areaLabel): average wait in whole minutes, "13 min"; in the story (?flow) standing-room minutes too
// (Bryan, 2026-12-12, on "Crowding by Community": 'Each bubble contains a number like "31 min"')
assert.match(html, /label: few \? "" : areaLabel\(S\.measure, v\)/, "the bubbles print areaLabel()'s figure");
const al = html.match(/var areaLabel = function \(m, v\) \{[^\n]*\};/);
assert.ok(al, "the map has its bubble formatter");
const areaLabel = (story) => new Function("show", "inStory", `${al[0]}; return areaLabel;`)(show, () => story);
assert.equal(areaLabel(false)("wait", 12.6), "13 min", "a wait bubble reads like \"13 min\"");
assert.equal(areaLabel(true)("wait", 12.6), "13 min", "in the story too");
assert.equal(areaLabel(false)("crowd", 12.64), "12.6", "the explorable map's standing-room minutes keep one decimal");
assert.equal(areaLabel(true)("crowd", 30.6), "31 min", "the story's standing-room minutes read like \"31 min\"");

const col = minutesCol("Average wait, a day", (r) => r.wait, undefined, 0);
assert.equal(col.main({ wait: 12.6 }), "13 min", "the dashboard's wait column prints whole minutes");
assert.equal(minutesCol("Time on Muni", (r) => r.ride).main({ ride: 31.26 }), "31.3 min", "other minute columns keep one decimal");
const dash = await import("node:fs").then((fs) => fs.readFileSync(new URL("../src/pages/transportation-muni.mjs", import.meta.url), "utf8"));
assert.match(dash, /minutesCol\("Average wait, a day", \(r\) => r\.wait, undefined, 0\)/, "the dashboard asks for whole minutes");

console.log("muni-wait-whole-minutes-test: ok");
