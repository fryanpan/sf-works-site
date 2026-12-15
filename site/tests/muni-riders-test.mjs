#!/usr/bin/env node
// One definition of riders' figures across the Muni dashboard's small multiples, the Who Rides Crowded Buses map and
// its story, and the click flow's data (src/muni-riders.mjs). Bryan, 2026-12-08: "have these charts be built on the
// same shared components and data as we use in the other standalone community dashboard and in the story in the
// whitepaper".
//   - each district's figures on the overview page (riders()) are the hover panel's, which both pages print, and the
//     story's (figures());
//   - a flow file for every neighborhood and district, each stretch's route with an SFMTA badge colour, widths
//     (riders) varying, District 11 with its branch labels, each branch point's percents summing to 100;
//   - the hover panel's top lines say they count the riders we route, not all transit riders (District 11's 14R carries
//     1,601 of the 2,348 we route, 29% of its 5,454 riders);
//   - the flow's grey legend says what grey is, no crowding readings, which takes in some bus stretches too;
//   - no stretch repeats another's line and geometry (muni-peak.json's 15 loop does), so none draws twice;
//   - the dashboard draws a clicked area's flow inside its own SVG district maps, on their projection, with no separate
//     MapLibre flow map (Bryan, 2026-12-09: "Can you show key lines sankey in the same maps
//     instead of a separate map");
//
//   node tests/muni-riders-test.mjs
import { riders } from "../src/muni-community.mjs";
import { greyReason, tripRow, panelData, flowFiles, crowdedCommutes, riderFlows, RIDERS_JS, NO_READINGS_LABEL } from "../src/muni-riders.mjs";
import { figures } from "../src/muni-crowded-trips.mjs";
import { parseHTML } from "linkedom";
import { areaShapes } from "../src/muni-community.mjs";

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const D = crowdedCommutes(), P = panelData(), F = figures();
for (const g of ["commute", "school"]) {
  const bad = [];
  for (const r of riders(g).slice(1)) {
    const id = r.label.replace("District ", ""), p = P.areas[`district-${id}`][g];
    const crowded = p[1] == null ? null : Math.round(p[0] * p[1]);
    if (r.n !== p[0] || r.crowded !== crowded || r.wait !== p[3] || r.ride !== p[4] || r.ewt !== p[5]) bad.push(`${id}: page ${[r.n, r.crowded, r.wait, r.ride, r.ewt]} panel ${[p[0], crowded, p[3], p[4], p[5]]}`);
    // the average wait is the timetable's wait plus the excess wait, never under the excess (Bryan, 2026-12-09)
    const m = g === "school" ? D.districts.find((d) => d.id === id).smin : D.districts.find((d) => d.id === id).min;
    if (p[3] != null && (Math.abs(p[3] - m[4] - p[5]) > 0.11 || p[3] < p[5])) bad.push(`${id}: wait ${p[3]} is not scheduled ${m[4]} + excess ${p[5]}`);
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
// trips route on BART and Caltrain too, named by operator: District 11's riders mostly take BART, and the 14R is its top Muni line
const muniLines = d11.commute.lines.filter(([r]) => r !== "BART" && r !== "Caltrain");
check(muniLines[0][0] === "14R", `the 14R carries the most of District 11's Muni riders (${muniLines[0]})`);
check(d11.commute.lines.some(([r]) => r === "BART") && !d11.commute.lines.some(([r]) => /^(BART|CT):/.test(r)), `BART rides are named BART, never a route id (${d11.commute.lines.map((l) => l[0])})`);
check(d11.badges.BART && d11.badges.BART[0] === "#5F6B7A", `BART's badge is the calm grey (${d11.badges.BART})`);
check(d11.commute.br.length >= 2 && d11.commute.br.every((b) => b[2] > 0 && b[3] > 0 && b[3] <= 100), `District 11's flow labels its branches (${d11.commute.br.map((b) => `${b[2]} · ${b[3]}%`).join(", ")})`);
check(d11.commute.f.some((s) => s[2] == null) && d11.commute.f.some((s) => s[2] != null), "rail stretches carry no crowding figure, bus stretches do");
const pts = {};
d11.commute.br.forEach((b) => { (pts[b[4]] = pts[b[4]] || []).push(b[3]); });
check(Object.keys(pts).length > 0 && !("undefined" in pts) && Object.values(pts).every((v) => v.length >= 2 && v.reduce((a, b) => a + b, 0) === 100), `each of District 11's branch points splits one stream, its percents summing to 100 (${JSON.stringify(pts)})`);
const RF = riderFlows(), seen = new Set(), twice = RF.st.filter((s) => { const k = s[0] + "|" + s[1].join(","); if (seen.has(k)) return true; seen.add(k); return false; });
check(!twice.length, `no flow stretch repeats another's line and geometry (${twice.length} do)`);

// the hover panel and the flow's legend, run as the browser runs them
const js = RIDERS_JS.split("<script>").find((x) => x.includes("window.sfRiders")).replace("</script>", "");
const win = {};
new Function("window", "document", js)(win, {});
const el = { innerHTML: "", querySelector: () => null };
win.sfRiders.panel(el, P, "district-11", "commute", {});
const routed = P.areas["district-11"].commute_routed.toLocaleString("en-US");
const linesP = (el.innerHTML.match(/<p class="rp-lines">.*?<\/p>/) || [""])[0];
check(linesP.includes(`of the ${routed} riders we route`), `District 11's hover panel says its top lines count the ${routed} riders we route (${linesP.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")})`);
// Bryan, 2026-12-09: the wait bar is the average wait, with the excess wait inside it as a small second figure
const pw = P.areas["district-11"].commute, wv = (el.innerHTML.match(/data-k="wait"[^]*?<span class="rp-v">(.*?)<\/span>/) || [])[1] || "";
check(!/Extra wait/.test(el.innerHTML) && /Average wait, a day/.test(el.innerHTML) && wv.includes(`<b>${pw[3].toFixed(1)}</b>`) && wv.includes(`${pw[5].toFixed(1)} excess`),
  `District 11's panel bars the average wait with the excess beside it (${wv.replace(/<[^>]+>/g, "")})`);
check((el.innerHTML.match(/class="rp-t"/g) || []).length === 4, "the panel keeps four bars, none for excess wait on its own");
win.sfRiders.panel(el, P, "district-11", "commute", { flow: d11.commute });
// Bryan, 2026-12-09: "Does nobody take BART? or Muni train lines?" Muni Metro sends readings; only
// the F, cable cars, BART and some bus stretches have none, so the grey must not say trains send none.
check(el.innerHTML.includes(NO_READINGS_LABEL) && !/no occupancy readings \(trains/i.test(el.innerHTML), `the flow's grey legend says which lines have no readings and doesn't say trains send none (${NO_READINGS_LABEL})`);
check(/F, cable cars, BART/.test(NO_READINGS_LABEL) && !/trains,/.test(NO_READINGS_LABEL), `the grey label names the F, cable cars and BART, not trains in general (${NO_READINGS_LABEL})`);
check((el.innerHTML.match(new RegExp(routed.replace(",", ","), "g")) || []).length === 1, `the open flow's panel prints the ${routed} riders we route once`);
// Bryan, 2026-12-09: "Drop the all SF chart". With no area hovered or picked, only the hint shows.
win.sfRiders.panel(el, P, null, "commute", { hint: "Hover a district for its figures." });
check(!/All of SF|rp-bars/.test(el.innerHTML) && el.innerHTML.includes("Hover a district"), `with no area picked the panel shows only its hint, no all-of-SF chart (${el.innerHTML.slice(0, 80)})`);

// the flow in the dashboard's own maps
const muni = await import("../src/pages/transportation-muni.mjs");
const html = muni.render(), { document: doc } = parseHTML(html);
check(!doc.querySelector(".mc-flow-map, .mc-flow") && !/maplibre-gl/.test(html), "the Muni dashboard has no separate flow map and loads no MapLibre");
const svgs = [...doc.querySelectorAll(".mc-maps-fig[data-level=district] svg.mc-map-svg")];
const C = new Map(areaShapes("district").map((s) => [s.d, s.center])), Rd = Math.PI / 180;
let worst = 0;
for (const svg of svgs) {
  const [k, tx, ty] = (svg.getAttribute("data-proj") || "").split(" ").map(Number);
  for (const c of svg.querySelectorAll("circle[data-d]")) {
    const [lon, lat] = C.get(c.getAttribute("data-d"));
    worst = Math.max(worst, Math.hypot(tx + k * lon * Rd - +c.getAttribute("cx"), ty - k * Math.log(Math.tan(Math.PI / 4 + (lat * Rd) / 2)) - +c.getAttribute("cy")));
  }
}
check(svgs.length >= 3 && worst < 0.5, `every district map carries its projection, each bubble within half a pixel of it (${svgs.length} maps, worst ${worst.toFixed(3)} px)`);
const w2 = {};
new Function("window", "document", js)(w2, doc);
const svg0 = svgs[0], [, , vw, vh] = svg0.getAttribute("viewBox").split(" ").map(Number);
const drawn = w2.sfRiders.svgShow(svg0, d11, "commute", [[[-122.45, 37.71], [-122.43, 37.72], [-122.44, 37.73]]]);
const segs = [...svg0.querySelectorAll(".rf-svg path.rf-s")];
const inside = segs.filter((p) => p.getAttribute("d").match(/-?[\d.]+,-?[\d.]+/g).every((q) => { const [x, y] = q.split(",").map(Number); return x > -40 && x < vw + 40 && y > -40 && y < vh + 40; })).length;
check(drawn === d11.commute.f.length && segs.length === drawn && new Set(segs.map((p) => p.getAttribute("stroke-width"))).size > 5, `District 11's flow draws in the SVG map, one path a stretch, widths varying (${segs.length} of ${d11.commute.f.length})`);
check(inside >= 0.95 * segs.length, `the flow sits on the map's frame (${inside} of ${segs.length} stretches inside it)`);
const badges = [...svg0.querySelectorAll(".rf-svg .rf-badge text")].map((t) => t.textContent);
check(badges.length >= 2 && badges[0] === d11.commute.lines[0][0] && svg0.querySelector(".rf-svg .rf-area"), `the top lines are labelled in the map and the area outlined (${badges.join(", ")})`);
w2.sfRiders.svgClear(svg0);
check(!svg0.querySelector(".rf-svg"), "clearing removes the flow from the map");
// Bryan, 2026-12-14, on District 11, whose riders spend over half their ride minutes on BART: "Show D11 figure
// anyway". A district's BART and Caltrain minutes count as read at no standing, so no district is grey for cover.
import("../src/muni-crowded-commutes.mjs").then(({ FEW, MIN_COVER, ROUTED_FLOOR }) => {
  for (const dd of crowdedCommutes().districts) {
    const why = ["share", "crowd"].map((m) => greyReason(tripRow(dd, "commute"), m, FEW, MIN_COVER, ROUTED_FLOOR));
    check(why.every((w) => w !== "cover"), `District ${dd.id} shows its crowding figures (cover ${dd.cover}, BART and Caltrain ${dd.regional})`);
  }
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log("\nall passed");
});
