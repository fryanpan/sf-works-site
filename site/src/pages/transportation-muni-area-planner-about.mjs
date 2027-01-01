// About the data for Muni Planner by Budget: what the planner counts, how the money is spent, how a change is routed,
// how close the routing came to SFMTA's own figures, and what it can't tell you. tools/muni/area-scenarios/ holds the long form in
// each script's docstring; the figures here are read from the data files.

import fs from "node:fs";
import nodePath from "node:path";
import { page } from "../layout.mjs";
import { DATA } from "../travel-maps.mjs";
import { allocate, budgetRows, busK, carTrips, mean, ownCheck, routedGap, studentsChecked, twoFigures } from "../muni-area-model.mjs";
import { plannerCrowd } from "../muni-crowded-commutes.mjs";
import { CHECKS, GAIN_NOTE, LINE_FACTS } from "./transportation-muni-area-planner.mjs";

export const path = "/transportation/muni/area-planner/about";
export const file = "transportation/muni/area-planner/about/index.html";
export const sitemap = false;

const INDEX = JSON.parse(fs.readFileSync(nodePath.join(DATA, "muni-area-planner", "index.json"), "utf8"));
const BUDGET = JSON.parse(fs.readFileSync(nodePath.join(DATA, "muni-area-planner", "budget.json"), "utf8"));
const COSTS = Object.values(BUDGET.lines).map((l) => l.cost);
const RAIL = BUDGET.unpriced.filter((x) => /^[A-Z]+$/.test(x)), OTHER = BUDGET.unpriced.filter((x) => !/^[A-Z]+$/.test(x));
const TOP = Math.round(BUDGET.trips.w.plans.city.reduce((a, b) => a + b[2], 0) / 1e6).toLocaleString("en-US");
const OVER = BUDGET.overHour;   // commuters whose trip a change speeds up but leaves over an hour
const ROUTED = JSON.parse(fs.readFileSync(nodePath.join(DATA, "muni-area-planner", "routed-plans.json"), "utf8"));
const CAL = INDEX.calibration || {};
const RULE = INDEX.rule, AWAY = Object.values(INDEX.checks).reduce((s, c) => [s[0] + c.map.work_out[0], s[1] + c.map.work_out[1]], [0, 0]);
const ALL = INDEX.areas.reduce((s, a) => [s[0] + a.free[1], s[1] + a.free[0]], [0, 0]);
const MAP = Object.values(INDEX.checks).reduce((s, c) => s + c.map.commute.any[0], 0);   // the same commuters on the convenience map's own minutes
/** Minutes of riding a minute between buses counts as, 0 where the files use another wait rule. */
const gapOf = (wait) => (/^gap /.test(wait) ? +wait.slice(4) : 0);
const SHOWUP = INDEX.wait === "show-up", GAP = gapOf(INDEX.wait), CHECKED = !!CHECKS.city.w;   // whether the full check is of the plans the page has now
const at = (r, c) => Math.round(100 / (1 + Math.pow(r / c, RULE.slope)));
const n = (v) => Math.round(v).toLocaleString("en-US");
const k = (v) => `${Math.round(v / 1000).toLocaleString("en-US")},000`;

function equityTable() {
  const E = CAL.equity_strategy;
  if (!E) return "<p>The check against SFMTA's figures hasn't run yet.</p>";
  const run = E.runs["single 4:00 pm"];
  const rows = Object.entries(run).map(([nb, r]) => `<tr><td>${nb}</td>${r.sfmta.map((s, i) => `<td>${k(s)}</td><td>${k(r.ours[i])}</td>`).join("")}</tr>`).join("");
  return `<div style="overflow-x: auto"><table class="tbl"><thead><tr><th>Neighborhood</th><th>SFMTA 30 min</th><th>Ours</th><th>SFMTA 45 min</th><th>Ours</th><th>SFMTA 60 min</th><th>Ours</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function changeText() {
  const C = CAL.service_change;
  if (!C) return "<p>The check against a past service change hasn't run yet.</p>";
  return Object.values(C).map((c) => {
    const w = c.commute;
    return `<p>The ${c.route} in ${c.area}: its 7 to 9 AM trips went from ${c.am_trips[0]} on ${c.days[0]} to ${c.am_trips[1]} on ${c.days[1]}. Setting the planner's frequency to that rise on the earlier schedule changed the neighborhood's commutes by ${w.lever_mean_change} minutes on average, against ${w.real_mean_change} minutes when we routed the later schedule as it ran, a typical gap of ${w.weighted_mae} minutes a trip (correlation ${w.corr ?? "n/a"}, ${n(w.pairs)} home and work pairs). The later schedule changed other lines too, so part of the real change isn't the ${c.route}'s.</p>`;
  }).join("");
}

const STUDENTS = studentsChecked(ROUTED);
/** A gain with its sign, as the planner prints it: "+18", "0", "−3". */
const signed = (v) => (Math.round(v) > 0 ? "+" : Math.round(v) < 0 ? "−" : "") + n(Math.abs(Math.round(v)));
const span = (lo, hi) => `<td style="white-space: nowrap">${signed(lo)} to ${signed(hi)}</td>`;
/** The tables fit a phone: smaller type and less padding between columns. */
const CSS = `<style>@media (max-width: 480px) { .nt-about .fit { font-size: 0.8rem; } .nt-about .fit th, .nt-about .fit td { padding: 5px 4px; letter-spacing: 0; } .nt-about .fit thead th { font-size: 0.68rem; } }</style>`;
/** The plans' gains on the page beside the same plans checked in full: who once, over its rows. */
function routedTable() {
  const g = (v) => `+${n(v)}`;
  const rows = (who, R) => R.map((r, i) => `<tr>${i ? "" : `<th scope="rowgroup" rowspan="${R.length}">${who}</th>`}<td>$${r.budget / 1e6}</td><td>${g(r.page)}</td><td>${g(mean(r.routed))}</td>${span(Math.min(...r.routed), Math.max(...r.routed))}</tr>`).join("");
  return `<div style="overflow-x: auto"><table class="tbl fit" id="full-check"><thead><tr><th></th><th>Million a Year</th><th>This Page</th><th>Full Check</th><th>Range</th></tr></thead><tbody>${rows("Commuters", ROUTED.w)}${STUDENTS ? rows("Students", ROUTED.h) : ""}</tbody></table></div>`;
}

const say = ([lo, hi]) => (lo === hi ? (lo ? `${Math.abs(lo)}% ${lo > 0 ? "higher" : "lower"}` : "the same") : hi <= 0 ? `${Math.abs(hi)}% to ${-lo}% lower` : lo < 0 ? `${-lo}% lower to ${hi}% higher` : `${lo}% to ${hi}% higher`);

/** The plans made for one neighborhood, against the full check. */
const OWN = ownCheck(ROUTED), OWN_GAP = OWN.map((r) => Math.abs(Math.round(100 * (r.page / r.routed - 1))));
function ownTable() {
  return `<div style="overflow-x: auto"><table class="tbl fit" id="own-check"><thead><tr><th>Million a Year</th><th>This Page</th><th>Full Check</th><th>Middle Gap</th><th>Off by Half or More</th></tr></thead><tbody>${OWN.map((r) => `<tr><td>$${r.budget / 1e6}</td><td>+${n(r.page)}</td><td>+${n(r.routed)}</td><td>${r.middle}%</td><td>${r.half} of ${r.of}</td></tr>`).join("")}</tbody></table></div>`;
}

/** How often one neighborhood's count of faster trips sits over a tenth from the full check's, at the largest budget checked. */
function ownFaster() {
  const r = ROUTED.own[ROUTED.own.length - 1], F = Object.entries(r.fast || {}).filter(([, f]) => Math.max(...f) >= 100), off = F.filter(([, f]) => Math.abs(f[1] - f[0]) > 0.1 * f[0]);
  if (!off.length) return "";
  const ratio = ([, f]) => Math.max(f[1] / f[0], f[0] / f[1]), [slug, f] = off.sort((a, b) => ratio(b) - ratio(a))[0];
  return ` The count of faster trips can be off too. At $${r.budget / 1e6} million it's more than a tenth from the full check in ${off.length} of ${F.length} neighborhoods, most of all in ${INDEX.areas.find((a) => a.slug === slug).area}, with ${n(f[0])} on this page and ${n(f[1])} in the check. The planner says so beside its count.`;
}

/** The plans made for one district, against the full check: faster trips, then the gain with its lowest and highest run. */
const DIST = ["w", "h"].flatMap((t) => Object.entries(CHECKS.district[t]).flatMap(([d, L]) => (L || []).map((c) => ({ t, d, ...c }))).sort((a, b) => a.d - b.d || a.budget - b.budget));
const DIST_OFF = DIST.filter((c) => Math.abs(c.fast[1] / c.fast[0] - 1) > 0.1);
function districtTable() {
  return `<div style="overflow-x: auto"><table class="tbl fit" id="district-check"><thead><tr><th>District</th><th>$M</th><th>Faster Trips</th><th>Full Check</th><th>Gain</th><th>Full Check</th></tr></thead><tbody>${DIST.map((c) => `<tr><td>${c.d}${c.t === "h" ? " students" : ""}</td><td>${c.budget / 1e6}</td><td>${n(c.fast[0])}</td><td>${n(c.fast[1])}</td><td>${signed(c.v[0])}</td><td>${signed(c.v[2])} to ${signed(c.v[3])}</td></tr>`).join("")}</tbody></table></div>`;
}
function districtText() {
  const W = DIST.filter((c) => c.t === "w" && c.budget === 50e6), near = W.filter((c) => !DIST_OFF.includes(c)), off = near.map((c) => Math.abs(Math.round(100 * (c.fast[1] / c.fast[0] - 1))));
  const one = (c) => `District ${c.d}, where it counted ${n(c.fast[1])} and this page counts ${n(c.fast[0])}`;
  return `<p>Pick a district and the planner makes a plan for its residents alone. We checked all ${W.length} at $50 million a year for commuters. In ${near.length} of them the count of faster trips came out within ${Math.max(...off)}% of the full check.${DIST_OFF.length ? ` The two disagree most in ${DIST_OFF.map(one).join(", and in ")}. The planner says so beside its count.` : ""} Gain is how many more would have a safe alternative, and its full check is the lowest and highest run.</p>`;
}

/** Three neighborhoods' own plans beside the full check, with its lowest and highest run. */
function threeTable() {
  const rows = ["bayview-hunters-point", "visitacion-valley", "portola"].map((slug) => ROUTED.own.filter((r) => r.budget >= 10e6).map((r, i, R) => {
    const v = r.areas[slug];
    return `<tr>${i ? "" : `<th scope="rowgroup" rowspan="${R.length}">${BUDGET.hoods.find((h) => h.slug === slug).name}</th>`}<td>$${r.budget / 1e6}</td><td>+${n(v[0])}</td><td>+${n(v[1])}</td>${span(v[2], v[3])}</tr>`;
  }).join("")).join("");
  return `<div style="overflow-x: auto"><table class="tbl fit" id="three-check"><thead><tr><th></th><th>Million a Year</th><th>This Page</th><th>Full Check</th><th>Range</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** The furthest the commuter totals sit from the full check, in percent, in the neighborhoods whose line runs had Muni alone. */
const MUNI_ONLY = INDEX.areas.map((a) => a.slug).filter((x) => !ROUTED.rail.includes(x));
const MUNI_ONLY_GAP = Math.ceil(Math.max(...[...ROUTED.w, ...ROUTED.own].map((r) => {
  const t = MUNI_ONLY.reduce((a, x) => (r.areas[x] ? [a[0] + r.areas[x][0], a[1] + r.areas[x][1]] : a), [0, 0]);
  return 100 * Math.abs(t[0] / t[1] - 1);
})));

function checksText() {
  const intp = Object.values(INDEX.checks || {}).flatMap((c) => Object.values(c.interpolation || {}));
  const sum = (rs) => {
    const p = rs.reduce((a, r) => a + r.people, 0), m = rs.reduce((a, r) => a + r.people * (r.mean_abs_minutes || 0), 0);
    return { people: p, minutes: p ? (m / p).toFixed(1) : "0", flips: rs.reduce((a, r) => a + r.people_differ, 0) };
  };
  if (!intp.length) return "";
  const B = sum(intp);
  return `<p>Routing ${intp.length} lines at 15% faster against the page's halfway point to 30% was off by ${B.minutes} minutes a trip, and counted ${n(B.flips)} people differently.</p>`;
}

/** Today's transit commuters on a bus at standing room or fuller, citywide: [transit commuters, of them, the share]. */
const CROWD = plannerCrowd();
/** Car trips the citywide plan would replace, which can't be set beside the planner's own counts. */
function carText() {
  const a = allocate(BUDGET.trips.w.plans.city, BUDGET.sped.budget).buses, D = JSON.parse(fs.readFileSync(nodePath.join(DATA, "muni-area-planner", `${INDEX.areas[0].slug}.json`), "utf8"));
  const [lo, mid, hi] = carTrips({ lines: LINE_FACTS.map((l) => ({ ...l, id: l.name })), elasticity: D.elasticity }, { lines: Object.fromEntries(Object.entries(a).map(([l, b]) => [l, { k: busK(b, BUDGET.lines[l].peak), p: 0, scope: "line" }])) });
  return `<p>Studies of past service changes give a separate estimate. The city's plan at $${BUDGET.sped.budget / 1e6} million would replace about ${n(mid)} car trips a weekday, and it could be anywhere from ${n(lo)} to ${n(hi)}. That can't be set beside the +${n(BUDGET.sped.v[2])} commuters with a safe alternative. It counts every kind of trip, all day, by anyone on those lines, and it estimates what people would do. The planner counts one morning commute for people who live here, and only what they could do. So the planner doesn't show it.</p>
<p>The estimate follows <a href="https://ww2.arb.ca.gov/sites/default/files/2020-06/Impacts_of_Transit_Service_Strategies_on_Passenger_Vehicle_Use_and_Greenhouse_Gas_Emissions_Technical_Background_Document.pdf">Handy and others, 2013</a>: ridership rises 0.3%, 0.5% or 1.0% for each 1% more service, and 10%, 30% or 50% of new rides replace a car trip, weighted by car ownership along the line.</p>`;
}

/** What the count of faster trips leaves open, taken apart at one citywide budget (budget.json's made). */
function countText() {
  const M = BUDGET.made, P = BUDGET.trips.w.plans, T = BUDGET.trips.w.today, a = allocate(P.city, M.budget), all = M.cut.find((c) => c[0] === 1)[1], at = `$${M.budget / 1e6} million`;
  const line = (x) => LINE_FACTS.find((l) => l.name === x), [top, people] = M.top[0], peak = BUDGET.lines[top].peak, rides = line(top).weekday;
  const few = M.top.filter(([x]) => line(x).gap >= 15).reduce((t, [, x]) => t + x, 0), d = BUDGET.districts.findIndex((x) => x.id === "10");
  const own = (plan) => budgetRows(T, plan, allocate(plan, M.budget).n).district[d][4], pc = (x) => `${Math.round(100 * x / all)}%`;
  return `<h3 id="count">What the Count Leaves Open</h3>
<p>The page rounds its counts to about two figures. Here they are in full for the city's plan at ${at} a year.</p>
<ul>
<li><strong>The cutoff matters.</strong> ${n(all)} commuters save at least a minute. ${n(M.cut.find((c) => c[0] === 0.5)[1])} save at least half a minute, and ${n(M.cut.find((c) => c[0] === 2)[1])} save at least two.</li>
<li><strong>One line can be a big part of it.</strong> The ${top} goes from ${peak} buses to ${peak + a.buses[top]}, and ${n(people)} of the commuters, ${pc(people)}, get their biggest saving from it. It carries only ${n(rides)} rides a weekday, so ${people > rides ? "most" : "many"} of them don't ride it today.</li>
${SHOWUP ? `<li><strong>People may check the schedule.</strong> We assume they reach the stop at any minute. ${pc(few)} of the commuters get their biggest saving on a line that comes every 15 to 20 minutes today. Anyone who times those buses would save less than we count.</li>
` : GAP ? `<li><strong>The value of a shorter gap is borrowed.</strong> We found no San Francisco study of it, so ours comes from European ones. ${pc(few)} of the commuters get their biggest saving on a line that comes every 15 to 20 minutes today, where it matters most.</li>
` : ""}<li><strong>The city's plan doesn't spread its money evenly.</strong> District 10 gets ${n(own(P.city))} of the ${n(all)}. A plan that spends the same money for District 10's residents alone gets them ${n(own(P.district["10"]))}.</li>
<li><strong>It's the morning trip only.</strong> We count one trip to work, leaving between 8 and 9 AM, and no return trip. The new buses would run later in the day too, except on lines marked rush hours only, which run at both rushes.</li>
<li><strong>Remote and hybrid jobs count as daily.</strong> The Census counts jobs, not trips, so someone who works from home three days a week counts the same as someone who goes in every day.</li>
<li><strong>People who commute into San Francisco aren't counted.</strong> Some of them finish their trip on Muni, so more buses could help them too.</li>
</ul>`;
}

/** The headline's count, faster Muni trips, beside the full check's. */
function fasterText() {
  const R = ROUTED.w, x = R.map((r) => Math.round(100 * (r.faster[0] / r.faster[1] - 1)));
  return `<p>The count of faster trips came out ${say([Math.min(...x), Math.max(...x)])} than the full check for commuters: at $${R[0].budget / 1e6} million, ${n(R[0].faster[0])} on this page and ${n(R[0].faster[1])} in the check, where a trip's saving is its average over the ${R[0].routed.length} runs.</p>`;
}

/** The citywide gains that sit above every run of the check, and what differs between the two. */
function aboveText() {
  const hi = [["commuters", ROUTED.w], ["students", STUDENTS ? ROUTED.h : []]].flatMap(([who, R]) => R.filter((r) => Math.round(r.page) > Math.round(Math.max(...r.routed))).map((r) => `${signed(r.page)} ${who} at $${r.budget / 1e6} million`));
  return hi.length ? `Our ${hi.join(" and ")} sit${hi.length > 1 ? "" : "s"} just above the highest check, so the planner stretches its range to take ${hi.length > 1 ? "them" : "it"} in. We add up each line's own change, while the check runs the whole plan together on its own start times, so the two can differ by a few percent. We haven't worked out how much each part adds.` : "";
}

export function render() {
  const body = `${CSS}<div class="nt-about">
<h1>About Muni Planner by Budget</h1>
<p class="lede">What <a href="/transportation/muni/area-planner/">the planner</a> does, what it leaves out, and how it works.</p>

<h2>What It Does</h2>
<p>You pick how much more to spend running Muni buses each year, for the whole city or one area. The planner buys buses line by line and counts the people whose Muni trip would get faster.</p>
<p>It doesn't predict how many people would switch to Muni, and it doesn't say whether SFMTA has the buses and operators.</p>

<h2>What It Counts</h2>
<p>The first figure counts everyone whose Muni trip would be at least a minute faster with the whole plan running. Each person counts once, however many of their lines get more buses. The planner's map shades each neighborhood or district by the share of its people counted that way, on the same scale at every budget. They're people who would have a faster trip if they took Muni. Most commuters don't ride it today, so it isn't how many would switch. Where walking the whole way is quicker than Muni today, more buses count only once they beat the walk.</p>
<p id="wait">${SHOWUP ? `<strong>The wait.</strong> We assume you reach the stop at any minute, so your wait is about half the gap between buses. We count it that way today and after a change. The map instead has riders time a bus that comes less than every 12 minutes, and wait 2 minutes for it. That would hide most of what more buses do for them, so our count today is lower than the map's: ${n(ALL[1])} commuters with a safe alternative, against ${n(MAP)}.` : GAP ? `<strong>The wait.</strong> Each minute between buses counts as ${GAP} minutes of riding, both today and after a change. That covers waiting at the stop and planning your day around the bus. So going from a bus every 20 minutes to one every 10 counts as ${+(10 * GAP).toFixed(1)} minutes saved. The value is borrowed from <a href="https://eprints.whiterose.ac.uk/id/eprint/225392/">European studies</a> of short city bus trips, which put it between 0.5 and 0.78. When another line on your route comes sooner, the gap is the one between any of those buses. Waits at a transfer count minute for minute. Because long gaps count for more here than on the map, our count today is lower: ${n(ALL[1])} commuters with a safe alternative, against ${n(MAP)}.` : `<strong>The wait.</strong> Like the map, we assume riders time a bus that comes less than every 12 minutes, and wait 2 minutes for it. For a more frequent one they wait about half the gap. We count it that way today and after a change.`} More buses never save a trip more than the wait it has today.</p>
<p>Each commute is a San Francisco resident's job in San Francisco, by home and work block group, from the <a href="https://lehd.ces.census.gov/data/">Census Bureau's LODES 2023</a>. The minutes are the <a href="/transportation/convenience-map">Safe and Convenient Trips</a> map's: the drive includes parking at both ends, Muni includes each line's measured excess wait and standing room, and a bike ride includes ${RULE.bikeStart} minutes to get going, fitted to Google's bike times.</p>
<p>It counts people the way the map does. We take the quickest way other than the car and see how it compares with the drive. When it takes as long as the drive, ${at(1, RULE.centres.w)}% of commuters are free to choose it. At ${RULE.centres.w} times the drive it's 50%, and at twice the drive ${at(2, RULE.centres.w)}%. Everyone can take Muni or walk, but a bike ride only counts for the people comfortable on its most stressful block.</p>
<p>We leave out commutes to other counties. More buses could help them reach BART or Caltrain, but we haven't routed that yet. The map includes them: it has ${n(MAP + AWAY[1])} of ${n(ALL[0] + AWAY[0])} commuters free to choose, and ${n(AWAY[1])} of those ${n(AWAY[0])} who work outside the city.${SHOWUP || GAP ? "" : " For everyone else the two match."}</p>
<p>Neighborhoods are SF Planning's Analysis Neighborhoods, and districts are the <a href="https://data.sfgov.org/d/cqbw-m5m3">2022 supervisor districts</a>. Each home block group counts in one of each, so both add up to the citywide figure. The split by car at home uses each home tract's share of workers in households with no vehicle, from the <a href="https://data.census.gov/table/ACSDT5Y2023.B08141">ACS 2019-2023</a>. It's an estimate: a tract's share stands in for each of its trips.</p>
<p>High School switches to SFUSD students in grades 9 to 12, by home zip code and school, shared out to each zip's blocks by residents, as the map counts them. Students count the same way as commuters, except it's 50% at ${RULE.centres.h} times the drop-off drive.</p>

${countText()}

<h2>What It Can't Tell You</h2>
<ul>
<li>It prices added buses only. <a href="/transportation/muni/optimizer">Upgrade a Bus Line</a> also prices speed fixes.</li>
<li>It counts one trip type at a time. It leaves out other kinds of trips, which would add to the gain.</li>
<li>Commutes are San Francisco homes to San Francisco jobs. Residents who work in other counties aren't counted, and neither are people who commute in.</li>
<li>R5 reports whole minutes, and each change is routed from one point per block, so a change can read a minute long or short on any one trip. Other lines keep today's times, so a faster line can seem to lose a few people at their transfers. A faster bus can also leave a stop just before a rider gets there, so a faster 25 makes some trips from Treasure Island longer.</li>
</ul>
<h2 id="routed-whole">How Close the Gains Are</h2>
${CHECKED ? `<p>Citywide, our gains came out ${say(routedGap(ROUTED, "w"))} than a fuller check for commuters${STUDENTS ? `, and ${say(routedGap(ROUTED, "h"))} for students` : ""}. ${GAIN_NOTE}${STUDENTS ? "" : " We haven't checked student figures."}</p>
${routedTable()}
<div style="margin-top: 1rem">${fasterText()}${aboveText() ? `<p>${aboveText()}</p>` : ""}</div>` : `<p>We haven't run the fuller check on these plans yet, so the planner calls every gain "a rough estimate". ${GAIN_NOTE}</p>`}

<h3 id="not-checked">What We Didn't Check</h3>
<ul>
<li>Any line edit in Advanced: faster riding, fewer stops, or buses you add by hand.</li>
<li>New routes, trains and cable cars.</li>
${DIST.length ? `<li>A district's plan at budgets that aren't in <a href="#district">its table</a>, and plans for one neighborhood's students.</li>` : `<li>Plans for a district, and plans for one neighborhood's students.</li>`}
${CHECKED ? `<li>One neighborhood's plan under $${OWN[0].budget / 1e6} million or over $${OWN[OWN.length - 1].budget / 1e6} million.</li>
<li>The city's plan under $${ROUTED.w[0].budget / 1e6} million or over $${ROUTED.w[ROUTED.w.length - 1].budget / 1e6} million.</li>` : ""}
</ul>
<p>The planner calls those gains "a rough estimate".</p>

${CHECKED ? `<h3>One Neighborhood's Plan</h3>
<p>Pick one neighborhood and the planner makes a plan for it alone. We checked those for commuters. Added up, their gains came out within ${Math.max(...OWN_GAP)}% of the full check, but one neighborhood can be further off. So the planner shows a range, and says "Too uncertain to tell" where the range goes below zero.${ownFaster()}</p>
${ownTable()}
<p style="margin-top: 1rem">The last two columns leave out neighborhoods where both gains are under 5 people. A budget that buys the same buses as one we checked has the same range. Between two of them, the planner reads the range off a straight line by the money each plan spends. Any range stretches to take in our own gain. Here are three neighborhoods up close:</p>
${threeTable()}

${DIST.length ? `<h3 id="district">One District's Plan</h3>
${districtText()}
${districtTable()}
` : ""}
<h3>How We Checked</h3>
<p><strong>The full check.</strong> The planner finds how each line's change affects trips on its own. The full check changes every line in a plan at once and finds each trip again, with BART and Caltrain running. Nobody knows which minute a new timetable would start on, so we ran it ${ROUTED.w[0].routed.length} times with different starts. Full Check is the average, and Range is the lowest and highest. It covers added buses only.</p>
<p><strong>Near BART.</strong> In ${ROUTED.rail.length} neighborhoods where trips lean on BART most, we work out what more buses save with BART and Caltrain running. In the other ${MUNI_ONLY.length} we use Muni alone, and their commuter gains, added up, still came out within ${MUNI_ONLY_GAP}% of the full check.</p>` : "<h3>How We Work Out a Gain</h3>"}
<p><strong>Different starts.</strong> A line can look good because of a lucky start. So we choose buses on four starts and count what they gain on four others. Lines that gained almost nothing on the first four ran on those alone. In Bayview Hunters Point only the 15, 19, 23 and 24 have a second set. Its other 10 lines were chosen and counted on the same four starts, so its gains may read a little high.</p>
<p><strong>Several lines on one trip.</strong> One line can stand in for another, so we count the biggest time saving in full and half of each other one. The half is from an earlier round, and we didn't adjust it to match this check. Advanced uses it for speed and stop changes too.</p>
<p><strong>Small changes.</strong> We route each bus line at 1.25, 1.5, two and three times its buses, and scale between those. Trains and cable cars are routed only at two and three times.</p>

<h2>How the Money Is Spent</h2>
<p>The plan picks for people newly free to choose a safe alternative, while the first figure counts faster trips. A plan that went after faster trips would buy some different buses and speed up more of them.</p>
<p>The money buys buses, one line at a time, in the order that frees the most commuters per dollar, and the gain is worked out again after every purchase. Each extra bus on a line saves less than the one before, because it splits a gap that's already shorter.</p>
<p>The map counts a Muni trip over 60 minutes as no trip, and so do we today. When more buses speed one up, we count only what it gains on its real time today, so a 62-minute trip cut to 58 adds 4 minutes' worth, not a whole new trip. A trip that's still over an hour after the change counts its minutes too, though the map would still show no trip. That's ${n(OVER.people[0])} of the ${n(OVER.people[1])} commuters at $${OVER.budget / 1e6} million.</p>
<p>A plan ends when every line it uses is at three times today's buses, or when one more bus helps nobody. For one area that can come well before the budget does. Japantown's plan can use about $${+(BUDGET.trips.w.plans.hood.japantown.reduce((a, b) => a + b[2], 0) / 1e6).toPrecision(2)} million a year, and the planner says so and leaves the rest unspent.</p>
<p>With a neighborhood or district picked, the money follows a plan made for that area alone, which counts only the trips from its own homes, so every bus is picked for them. Those buses help people elsewhere too, and the map shows that.</p>
<p>A bus is one more in service at the line's busiest hour, running all day in the same proportion, so it multiplies the line's service by one over its peak buses. Its yearly cost is <a href="/transportation/muni/optimizer">Upgrade a Bus Line</a>'s: the bus-hours it adds at SFMTA's own operating cost per vehicle revenue hour in the <a href="${BUDGET.rates.url}">National Transit Database for 2025</a>, $${BUDGET.rates.motor} for a motor bus and $${BUDGET.rates.trolley} for a trolley bus. One bus costs from $${(Math.min(...COSTS) / 1e6).toFixed(2)} million a year on a rush-hour express to $${(Math.max(...COSTS) / 1e6).toFixed(1)} million on a busy all-day line.</p>
<p>The slider sets this running cost, and the planner shows it first. The most it could cost adds buying every bus, at about $${n(BUDGET.vehicle.yearly)} a year each: <a href="${BUDGET.vehicle.url}">SFMTA's 2024 order</a> of 94 hybrid buses, spread over their ${BUDGET.vehicle.years}-year life. A longer bus costs more. Muni may not have to buy the first ${BUDGET.vehicle.spare}. It ran ${BUDGET.vehicle.peak[2019]} at its busiest hour in 2019 and ${BUDGET.vehicle.peak[2025]} in 2025, <a href="${BUDGET.rates.url}">NTD's counts</a>, though we didn't check that all of them are still there.</p>
<p>Sometimes a few buses together do more for the money than the first one does, so a purchase can be several buses on one line. When that would cost more than $4 million a year, we buy it in parts, so a small budget still buys the first ones. A line goes up to three times today's buses, the most we routed.</p>
<p>The money runs out at $${TOP} million a year, when every line we priced is at three times today's buses. Trains and cable cars (${RAIL.join(", ")}) and a few other lines (${OTHER.join(", ")}) have no price per vehicle yet, so the money doesn't buy them; Advanced still edits them. Faster riding and fewer stops aren't bought either: their costs are per mile and per stop, not per bus.</p>
<p>We count commutes leaving between 8 and 9 AM, while a bus on an all-day line costs a full day's hours. A bus on a rush-hour express like the 8AX or 8BX runs only at the peaks, so it costs a fraction as much for the same morning trips. That's why they come first: it reflects how we count, and a rush-hour-only bus on an all-day line, which the planner can't buy yet, might do as well.</p>

<h2>Advanced</h2>
<p>Advanced edits any line, citywide or in the neighborhood or district you pick, starting from the buses the budget buys. It adds faster riding and, in a neighborhood, fewer stops. The gain it shows is for the area you're viewing. It also counts people with a safe alternative by whether they have a car at home, rounded to about two figures.</p>
<p id="standing-room">Buses at standing room aren't on the planner, since a budget doesn't change today's count. About ${n(twoFigures(CROWD.city[1]))} of ${n(twoFigures(CROWD.city[0]))} San Francisco transit commuters ride one at standing room or fuller, ${CROWD.hours}. The <a href="/transportation/muni/performance#crowd-commutes">Muni performance page</a> has a map of where they live.</p>

<h2>How a Change Is Routed</h2>
<p>We route Muni on Conveyal's R5 engine, with SFMTA's schedule and OpenStreetMap, leaving every minute from 8:00 to 8:59 AM on a weekday, for trips up to 90 minutes, and taking the middle trip time, the averaging <a href="https://d1rbsgppyrdqq4.cloudfront.net/s3fs-public/c160/TRB_17-06602_TRR_manuscript_preprint.pdf">Conway, Byrd and van der Linden (2017)</a> recommend. Today's trips on the map come from <a href="https://r5py.readthedocs.io/">r5py</a>, the open Python version of the engine. Changes go through our own search on the same engine, which finds the walks from each home once instead of again for every change. We checked it against r5py, and every trip we compared came out the same. Each change is one of <a href="https://docs-1jzvavjrk-conveyal.vercel.app/edit-scenario/modifications">Conveyal's scenario edits</a>, applied to the network and routed in full from every home in the neighborhood:</p>
<ul>
<li><strong>Buses per hour</strong> runs a bus line's own timetable more often, with every gap shorter by the same share, at 1.25, 1.5, two and three times the service. Trains and cable cars get extra trips in each gap instead, at two and three times. Between those levels, the change scales with the share of the wait between buses removed.</li>
<li><strong>Faster riding</strong> cuts the time between stops by 30%, inside the neighborhood or on the whole line, and the page scales it for smaller cuts. SFMTA's red lanes have measured up to 14% on <a href="https://sfmta.com/media/4649/download">Church Street</a>, and Van Ness BRT up to 36%.</li>
<li><strong>Fewer stops here</strong> drops the line's stops in the neighborhood that sit within 1,000 feet of the last stop kept, saving each trip 20 seconds a stop. That spacing and saving are our assumptions.</li>
<li><strong>Direct route</strong> runs a new bus every 10 minutes from the neighborhood's busiest stop toward the place its commuters most often go without a quick Muni trip, at 9 mph. It's an example to test, not a proposal.</li>
</ul>
<p>A trip's new Muni time is today's map time plus the change R5 finds, so the measured waits and standing room stay as they are. That's conservative: more buses usually means shorter excess waits and fewer standing-room buses.</p>
${checksText()}

<h2>How Close the Routing Comes</h2>
<p>SFMTA's <a href="https://www.sfmta.com/media/44786/download">Muni Service Equity Strategy</a> (Appendix B) counts jobs reachable by Muni from each equity neighborhood's tract centers at 4 pm on a Wednesday, walking at about 3 mph, on September 2025's schedule. We ran the same on 511's archived schedule for 17 September 2025:</p>
${equityTable()}
<p>We read SFMTA's neighborhoods as SF Planning's Analysis Neighborhoods, since the report doesn't list its tracts, and SFMTA's tool sweeps a travel shed from one start time on its own walking network, so the figures can't match exactly.</p>
${changeText()}

<h2 id="car-trips">Riders and Car Trips</h2>
${carText()}

</div>`;
  return page({ title: "About Muni Planner by Budget", description: "What Muni Planner by Budget does, what it leaves out, and how it works.", path, body });
}
