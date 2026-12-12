// The crowding story's first card highlights the downtown work neighborhoods on its second beat, and names District 11
// on the map. Bryan, 2026-12-11, on the card's Map line ("1. Show where residents go to work using bubbles in District 11,
// also label District 11 on the map 2. Highlight downtown bubbles"): "This part isn't being done yet. Please do that".
//
//   - card 1's beat "2" state is the dest layer for District 11 with hilite naming exactly the Financial District,
//     the Tenderloin and SoMa, each a work neighborhood District 11's commuters go to in the data;
//   - those three neighborhoods' riders round to the "2,000" the card's words print;
//   - the map fades the other bubbles and rings the highlighted ones, labels the dest step's district at its middle,
//     and reports the highlighted names (data-hilite) once drawn.
//
// Run: node tests/muni-crowded-hilite-test.mjs

import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";
import * as ct from "../src/muni-crowded-trips.mjs";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

const DOWNTOWN = ["Financial District/South Beach", "Tenderloin", "South of Market"];
const mdx = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/transit.mdx"), "utf8");
const block = /^<MapStory map="crowding">\n([\s\S]*?)^<\/MapStory>/m.exec(mdx);
check(!!block, "transit.mdx has the crowded commutes story");
const card1 = parseSteps(block[1], "transit.mdx")[0];
check(card1.state.layer === "dest" && String(card1.state.district) === "11" && !card1.state.hilite, "card 1 opens on District 11's work neighborhoods, nothing highlighted");
const beat2 = (card1.states || {})["2"];
check(!!beat2 && beat2.layer === "dest" && String(beat2.district) === "11", "card 1's beat 2 stays on District 11's work neighborhoods");
check(JSON.stringify([...(beat2 && beat2.hilite || [])].sort()) === JSON.stringify([...DOWNTOWN].sort()), `beat 2 highlights exactly the Financial District, Tenderloin and SoMa (${beat2 && JSON.stringify(beat2.hilite)})`);

const D = JSON.parse(fs.readFileSync(path.join(SITE, "data/muni-crowded-commutes.json"), "utf8"));
const d11 = D.districts.find((d) => String(d.id) === "11");
const dest = new Map(d11.dest);
check(DOWNTOWN.every((h) => dest.has(h)), "each highlighted name is one of District 11's work neighborhoods in the data");
const sum = DOWNTOWN.reduce((t, h) => t + (dest.get(h) || 0), 0);
check(/\b2,000 go (to the )?downtown/i.test(card1.md) && Math.round(sum / 100) * 100 === 2000, `the three neighborhoods' riders (${sum}) round to the card's "2,000"`);

const src = fs.readFileSync(path.join(SITE, "src/muni-crowded-trips.mjs"), "utf8");
check("hilite" in ct.DEFAULT_STATE && ct.DEFAULT_STATE.hilite === null, "the map's default state highlights nothing");
check(/setPaintProperty\("cc-dest", "circle-opacity", hl \?/.test(src) && /setPaintProperty\("cc-dest", "circle-stroke-color", hl \?/.test(src), "highlighted bubbles stay strong and ringed, the rest fade");
check(/addLayer\(\{ id: "cc-dname"/.test(src) && /"District " \+ S\.district/.test(src), "the dest step labels its district on the map");
check(/data-hilite/.test(src), "the map reports the highlighted names once drawn");
// In the story the words explain the bubbles (Bryan, 2026-12-11: "Drop the text at the top that says 5454 transit riders,
// etc. and drop the bubble size legend. We explain it in text"); the map page on its own keeps both.
check(/function inStory\(\) \{ return \/\[\?&\]flow\(&\|\$\)\/\.test\(location\.search\); \}/.test(src), "the map knows when it runs in the story (?flow)");
check(/\(inStory\(\) \? "" : sw\("#4269d0", "Bubble size: riders"\)\)/.test(src), "in the story the dest key has no bubble size legend; on its own page it keeps it");
check(/return d && !inStory\(\) \? "<b>" \+ fmt\(d\.riders\) \+ "<\/b> transit commuters live in District "/.test(src), "in the story no riders line at the top; on its own page it keeps it");

if (failures.length) { console.log(`\n${failures.length} failure(s)`); process.exit(1); }
console.log("\nmuni-crowded-hilite-test: all checks pass");
