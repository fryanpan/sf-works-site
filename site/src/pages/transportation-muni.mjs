// The Muni dashboard's front page: how Muni serves San Francisco's communities. Built to
// docs/product/data-story-guidelines.md; method and caveats are on /transportation/muni/about and on each source map's
// About page. The figures and the chart are src/muni-community.mjs, which says where each comes from.
//
// Bryan, 2026-12-07: "On the main Muni Dashboard, can we start instead with a community-oriented front page ... And move
// all of the technical metrics to the second page." In his order: Ridership, Satisfaction, then Key Trips, Commute and
// School, each asking who can make the trip without driving, assuming they can't bike, and which communities' riders
// meet unexpected delays, crowding and long rides. The technical figures are /transportation/muni/performance
// (transportation-muni-performance.mjs), and a link to one of their old #sections here, or with the old ?days= period,
// goes on there (OLD_IDS).

import { page, EARLY_PREVIEW } from "../layout.mjs";
import { esc } from "../html.mjs";
import { data, CSS, both, cite, SRC_RIDERS, SRC_RIDERS_SYS, SRC_SAT, ridersByDayChart, satisfactionChart, PAGES, DRAFT_NOTE, DATA_READ_ISO, span } from "../muni.mjs";
import {
  ridership, satHead, access, hardestSchool, riders, ridersHead, columns, peopleCol, minutesCol, whyNone, roundK, fmt,
  SCHOOL_KINDS, COMMUNITY_CSS,
} from "../muni-community.mjs";
import { crowdedCommutes } from "../muni-crowded-commutes.mjs";
import * as performance from "./transportation-muni-performance.mjs";
import * as lines from "./transportation-muni-lines.mjs";
import * as optimizer from "./transportation-muni-optimizer.mjs";

export const path = "/transportation/muni";
export const file = "transportation/muni/index.html";
// Published as a draft, kept out of the sitemap and every list (src/muni.mjs DRAFT_NOTE).
export const sitemap = false;
export const listing = { draft: true, title: "Muni Performance Dashboard", line: "Who rides, how they rate it, and who can get to work and school by Muni.", parent: "section", order: 3, pages: PAGES, crumb: "Muni" }; // Bryan, 2026-11-16: "Breadcrumbs should just be Muni"
// The date the lists show beside this page: the one in its "Data updated" line (src/page-dates.mjs).
export const dataUpdated = DATA_READ_ISO;

const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-11-09", "2026-12-04" -> "9 November to 4 December 2026". */
const dayRange = (a, b) => { const d = (x) => `${+x.slice(8, 10)} ${MONTHS[+x.slice(5, 7) - 1]}`; return `${d(a)}${a.slice(0, 4) === b.slice(0, 4) ? "" : ` ${a.slice(0, 4)}`} to ${d(b)} ${b.slice(0, 4)}`; };

/** The performance page's section ids, which were this page's until 2026-12-07: a link to one comes here and goes on. */
export const OLD_IDS = ["performance", "top", "overview", "wait-times", "how-often", "wait", "wait-map", "along", "hours", "on-time",
  "delivered", "speed", "speed-hours", "speed-trend", "crowding", "crowd-hours", "crowd-map", "crowd-commutes"];
// In the <head>, before anything draws: an old #section or the old period switch's ?days= (or ?view=) moves on to the
// same place on the performance page, keeping the query and the hash.
const OLD_LINKS = `<script>(function(){var ids=${JSON.stringify(OLD_IDS)},h=location.hash.slice(1),q=new URLSearchParams(location.search);if(ids.indexOf(h)>=0||q.has("days")||q.has("view"))location.replace(${JSON.stringify(`${BASE}${performance.path}/`)}+location.search+location.hash);})();</script>`;

// The dashboard's other pages, under the title (Bryan, 2026-11-21: "make sure the front dashboard has links to the line
// page and upgrade page"). Names only: a line under each ran past five words (UX review, 2026-12-07).
const link = (m) => `<li><a href="${m.path}/">${esc(m.listing.title)}</a>${m.listing.draft ? ' <span class="tag">Draft</span>' : ""}</li>`;
const LINKS_HTML = `<ul class="dir-list muni-links">\n${[performance, lines, optimizer].map(link).join("\n")}\n</ul>`;

// hrefs take the base path from the build (scripts/site-files.mjs withBase); only the script above adds it itself
const CONV = "/transportation/convenience-map/";
const CROWD = "/transportation/muni/crowded-trips/";
const SRC_CONV = `<a href="${CONV}">SF Works, Safe and Convenient Trips map</a> (Muni and walk only)`;
const SRC_CROWD = `<a href="${CROWD}">SF Works, Who Rides Crowded Buses</a>`;
const SRC_LODES = '<a href="https://lehd.ces.census.gov/data/">Census LODES 2023</a>';
const SRC_SFUSD = '<a href="https://public.tableau.com/views/SFUSDPublicDataDashboard/Story1">SFUSD enrollment by home ZIP, 2025-26</a>';
const SRC_511 = '<a href="https://511.org/open-data/transit">511 crowding and stop records</a>';

/** Every figure the page prints, from the data, so a test can hold the words to it. */
export function figures() {
  const cc = crowdedCommutes();
  const acc = access();
  return { ridership: ridership(), acc, commute: riders("commute", cc), school: riders("school", cc), cc };
}

/** The commute access heading: the districts with the most and fewest commuters, by share, who can go by Muni or on
 * foot about as fast as driving. The city's figure is the chart's top row, so the heading doesn't repeat it. */
export function accessHead(A) {
  const ds = A.slice(1), sh = (r) => r.work[0] / r.work[1];
  const hi = ds.reduce((a, b) => (sh(b) > sh(a) ? b : a)), lo = ds.reduce((a, b) => (sh(b) < sh(a) ? b : a));
  return `Without a bike, ${hi.label} commuters are likeliest to have a commute by Muni or on foot that competes with driving, ${lo.label}'s least`;
}

export function render() {
  const F = figures();
  const R = F.ridership, A = F.acc, city = A[0];
  const [wn, wof] = city.work;
  const hard = hardestSchool(A);
  const cityC = F.commute[0], cityS = F.school[0];

  // the riders columns, the same four for commuters and high schoolers
  const riderCols = (who) => [
    { ...peopleCol("On a crowded bus", (r) => r.crowded, (r) => r.n), none: (r) => whyNone(r.crowdedWhy) },
    { ...minutesCol("Extra wait, a day", (r) => r.ewt), none: (r) => whyNone(r.ewtWhy) },
    { ...minutesCol("Time on Muni, a day", (r) => r.ride), none: () => "Too few routed trips" },
  ];

  const body = `${OLD_LINKS}${CSS}${COMMUNITY_CSS}
<h1>Muni Performance Dashboard ${EARLY_PREVIEW}</h1>
${DRAFT_NOTE}
<p class="dek">How Muni serves each part of the city: who rides, how they rate it, and who can get to work and school without a car.</p>
${LINKS_HTML}

<h2 id="ridership">Ridership</h2>
<h4 class="sub" id="riders-by-day">Muni carries ${roundK(R.now)} riders a weekday, ${R.pct2019}% of its 2019 level</h4>
<p>SFMTA's average daily boardings each month, from its <a href="https://www.sfmta.com/reports/average-daily-muni-boardings-route-and-month-pre-pandemic-present">count by route and month</a>; the headline is the weekday average for ${esc(span(R.months))}.</p>
<figure class="muni-fig">${both((W) => ridersByDayChart(data.ridership.byMonth, W))}</figure>
${cite("Riders", "riders", [SRC_RIDERS_SYS, SRC_RIDERS])}

<h2 id="satisfaction">Satisfaction</h2>
<h4 class="sub" id="satisfaction-trend">${esc(satHead())}</h4>
<p>The share of riders rating Muni good or excellent in <a href="https://www.sfmta.com/reports/customer-rating-overall-customer-satisfaction-muni">SFMTA's rider survey</a>, each year it ran. The survey reports the city as a whole, so there's no figure by neighborhood.</p>
<figure class="muni-fig">${both((W) => satisfactionChart(data.satisfaction, W))}</figure>
${cite("Satisfaction", "satisfaction", [SRC_SAT])}

<h2 id="key-trips">Key Trips</h2>
<h3 class="sec" id="commute">Commute</h3>
<h4 class="sub" id="commute-access">${esc(accessHead(A))}</h4>
<p>We time each SF resident's trip to their own job (${SRC_LODES}) by Muni and on foot, on streets most people find comfortable to walk, against the same trip by car. A trip counts when it takes at most 1.5 times the drive (<a href="${CONV}about/">how we time trips</a>).</p>
<figure class="muni-fig">${both((W) => columns(A, [peopleCol("Commuters with a competitive trip", (r) => r.work[0], (r) => r.work[1])], W, { label: "Commuters with a Muni or walking commute within 1.5 times the drive" }))}</figure>
${cite("Commute access", "commute-access", [SRC_CONV, SRC_LODES])}

<h4 class="sub" id="commute-riders">${esc(ridersHead(F.commute, "commuters"))}</h4>
<p>We route each transit commuter's 8 AM trip to work on Muni and the trip home, then read ${SRC_511} for those buses from ${esc(dayRange(F.cc.crowd.first, F.cc.crowd.last))}. Crowded is standing room or fuller; extra wait is how much longer riders wait than the timetable promises.</p>
<figure class="muni-fig">${both((W) => columns(F.commute, riderCols("Transit commuters"), W, { label: "Transit commuters' Muni trips" }))}</figure>
${cite("Commuters' trips", "commute-riders", [SRC_CROWD, SRC_LODES])}
<p class="key-line">Each neighborhood is on the <a href="${CROWD}">Who Rides Crowded Buses map</a>.</p>

<h3 class="sec" id="school">School</h3>
<h4 class="sub" id="school-access">${esc(hard[1])} school is the hardest school trip to make by Muni or on foot</h4>
<p>For elementary and middle school we time every resident's trip to the nearest public school; for high school, SFUSD students' trips to the schools they attend (${SRC_SFUSD}). By Muni or on foot on comfortable streets, a trip counts when it takes at most 1.5 times the drive, or twice for high school (<a href="${CONV}about/">how we time trips</a>).</p>
<figure class="muni-fig">${both((W) => columns(A, SCHOOL_KINDS.map(([k, name, who]) => peopleCol(`${name}, ${who}`, (r) => r[k][0], (r) => r[k][1])), W, { label: "People with a Muni or walking school trip that competes with driving" }))}</figure>
${cite("School access", "school-access", [SRC_CONV, SRC_SFUSD])}

<h4 class="sub" id="school-riders">${esc(ridersHead(F.school, "high schoolers"))}</h4>
<p>SFUSD high schoolers whose fastest trip to school is on Muni, routed to the morning bell and home at the afternoon bell, with ${SRC_511} at those times. We don't have elementary and middle school riders' trips.</p>
<figure class="muni-fig">${both((W) => columns(F.school, riderCols("High schoolers on Muni"), W, { label: "SFUSD high schoolers' Muni trips" }))}</figure>
${cite("Students' trips", "school-riders", [SRC_CROWD, SRC_SFUSD])}
`;
  return page({
    title: "Muni Performance Dashboard",
    description: `Muni carries ${roundK(R.now)} riders a weekday. Without a bike, ${roundK(wn)} of ${roundK(wof)} SF commuters can get to work by Muni or on foot about as fast as driving.`,
    path,
    body,
    sourcesNote: "",
    directory: false,
  });
}
