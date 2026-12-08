#!/usr/bin/env node
// One definition of riders' figures across the Muni dashboard's small multiples, the Who Rides Crowded Buses map and
// its story, and the click flow's data (src/muni-riders.mjs). Bryan, 2026-12-08: "have these charts be built on the
// same shared components and data as we use in the other standalone community dashboard and in the story in the
// whitepaper".
//   - each district's figures on the overview page (riders()) are the hover panel's, which both pages print, and the
//     story's (figures());
//   - a flow file for every neighborhood and district, each stretch's route with an SFMTA badge colour, widths
//     (riders) varying, District 11 with its branch labels;
//
//   node tests/muni-riders-test.mjs
import { riders } from "../src/muni-community.mjs";
import { panelData, flowFiles, crowdedCommutes } from "../src/muni-riders.mjs";
import { figures } from "../src/muni-crowded-trips.mjs";

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const D = crowdedCommutes(), P = panelData(), F = figures();
for (const g of ["commute", "school"]) {
  const bad = [];
  for (const r of riders(g).slice(1)) {
    const id = r.label.replace("District ", ""), p = P.areas[`district-${id}`][g];
    const crowded = p[1] == null ? null : Math.round(p[0] * p[1]);
    if (r.n !== p[0] || r.crowded !== crowded || r.ewt !== p[3] || r.ride !== p[4]) bad.push(`${id}: page ${[r.n, r.crowded, r.ewt, r.ride]} panel ${[p[0], crowded, p[3], p[4]]}`);
    if (g === "commute" && p[2] != null && (F[`d${id}_crowd_min`] !== p[2] || F[`d${id}_n`] !== p[0])) bad.push(`${id}: story ${F[`d${id}_crowd_min`]} panel ${p[2]}`);
  }
  check(!bad.length, `${g}: every district's figures match on the overview page, the panel and the story ${bad.join("; ")}`);
}
const city = riders("commute")[0];
check(city.n === P.city.commute[0] && city.ride === P.city.commute[4], `the city's figures match (${city.n} riders, ${city.ride} min on Muni)`);

const files = flowFiles();
const want = D.hoods.filter((h) => h.riders >= 50).length + D.districts.length;
check(files.length >= want, `a flow file per neighborhood and district (${files.length}, at least ${want})`);
const load = (key) => { const w = {}; new Function("window", files.find((f) => f.path.endsWith(`/${key}.js`)).html.toString())(w); return w.__riderFlows[key]; };
const d11 = load("district-11");
check(d11.commute.n > 1000 && d11.commute.f.length > 100 && new Set(d11.commute.f.map((s) => s[3])).size > 20, `District 11's flow: ${d11.commute.n} routed riders on ${d11.commute.f.length} stretches, widths varying`);
check(d11.commute.f.every((s) => d11.badges[s[0]] && /^#[0-9A-Fa-f]{6}$/.test(d11.badges[s[0]][0])), "every stretch's line has an SFMTA badge colour");
check(d11.badges["14R"] && d11.badges["14R"][0].toUpperCase() === "#BF2B45", `the 14R's badge is SFMTA's Rapid red (${d11.badges["14R"]})`);
check(d11.commute.lines[0][0] === "14R", `the 14R carries the most District 11 riders (${d11.commute.lines[0]})`);
check(d11.commute.br.length >= 2 && d11.commute.br.every((b) => b[2] > 0 && b[3] > 0 && b[3] <= 100), `District 11's flow labels its branches (${d11.commute.br.map((b) => `${b[2]} · ${b[3]}%`).join(", ")})`);
check(d11.commute.f.some((s) => s[2] == null) && d11.commute.f.some((s) => s[2] != null), "rail stretches carry no crowding figure, bus stretches do");
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
