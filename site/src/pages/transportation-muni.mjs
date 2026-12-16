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
import { ATTR_511 } from "../attribution-511.mjs";
import { codeLink } from "../tool-code.mjs";
import { data, CSS, both, cite, SRC_RIDERS, SRC_RIDERS_SYS, SRC_SAT, ridersByDayChart, satisfactionChart, PAGES, DRAFT_NOTE, DATA_READ_ISO, span } from "../muni.mjs";
import {
  ridership, satHead, access, hardestSchool, riders, ridersHead, columns, peopleCol, minutesCol, whyNone, roundK, fmt,
  SCHOOL_KINDS, COMMUNITY_CSS, areaMaps, areaText, areaSwitch, AREA_JS, DISTRICT_MAPS_JS, riderFlowScript,
  tractsHead, ACCESS_RULE,
} from "../muni-community.mjs";
import { crowdedCommutes } from "../muni-crowded-commutes.mjs";
import * as performance from "./transportation-muni-performance.mjs";
import * as lines from "./transportation-muni-lines.mjs";
import * as optimizer from "./transportation-muni-optimizer.mjs";

export const path = "/transportation/muni";
export const file = "transportation/muni/index.html";
// Published as a draft, kept out of the sitemap and every list (src/muni.mjs DRAFT_NOTE).
export const sitemap = false;
export const listing = { draft: true, title: "Muni Performance Dashboard", line: "Who rides, how they rate it, and how riders' trips to work and school go.", parent: "section", order: 3, pages: PAGES, crumb: "Muni" }; // Bryan, 2026-11-16: "Breadcrumbs should just be Muni"
// The date the lists show beside this page: the one in its "Data updated" line (src/page-dates.mjs).
export const dataUpdated = DATA_READ_ISO;

const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-11-09", "2026-12-04" -> "9 November to 4 December 2026". */
/** "2026-11-09", "2026-12-04" -> "November 9 to December 4, 2026" (the riders sections' subtitles). */
const usRange = (a, b) => { const d = (x) => `${MONTHS[+x.slice(5, 7) - 1]} ${+x.slice(8, 10)}`; return `${d(a)}${a.slice(0, 4) === b.slice(0, 4) ? "" : `, ${a.slice(0, 4)}`} to ${d(b)}, ${b.slice(0, 4)}`; };
/** "2025-12..2026-11" -> "December 2025 to November 2026". */
const monthRange = (m) => m.split("..").map((x) => `${MONTHS[+x.slice(5, 7) - 1]} ${x.slice(0, 4)}`).join(" to ");
/** The 511 records the riders maps read: the occupancy readings' days and the stop records' (excess wait) months, from
 * site/data/muni-crowded-commutes.json, so the subtitle moves with the data. */
const recordsRead = (cc, days = cc.crowd) => `using <a href="https://511.org/open-data/transit">511</a> occupancy records from ${esc(usRange(days.first, days.last))} and stop records from ${esc(monthRange(cc.ewt.months))}`;
const dayRange = (a, b) => { const d = (x) => `${+x.slice(8, 10)} ${MONTHS[+x.slice(5, 7) - 1]}`; return `${d(a)}${a.slice(0, 4) === b.slice(0, 4) ? "" : ` ${a.slice(0, 4)}`} to ${d(b)} ${b.slice(0, 4)}`; };

/** The performance page's section ids, which were this page's until 2026-12-07: a link to one comes here and goes on. */
export const OLD_IDS = ["performance", "top", "overview", "wait-times", "how-often", "wait", "wait-map", "along", "hours", "on-time",
  "delivered", "speed", "speed-hours", "speed-trend", "crowding", "crowd-hours", "crowd-map", "crowd-commutes"];
// In the <head>, before anything draws: an old #section or the old period switch's ?days= (or ?view=) moves on to the
// same place on the performance page, keeping the query and the hash.
const OLD_LINKS = `<script>(function(){var ids=${JSON.stringify(OLD_IDS)},h=location.hash.slice(1),q=new URLSearchParams(location.search);if(ids.indexOf(h)>=0||q.has("days")||q.has("view"))location.replace(${JSON.stringify(`${BASE}${performance.path}/`)}+location.search+location.hash);})();</script>`;

// The dashboard's other pages, under the title (Bryan, 2026-11-21: "make sure the front dashboard has links to the line
// page and upgrade page"), each with a Code link. Names only: a line under each ran past five words (UX review, 2026-12-07).
const link = (m) => `<li><a href="${m.path}/">${esc(m.listing.title)}</a>${m.listing.draft ? ' <span class="tag">Draft</span>' : ""} ${codeLink(m.path)}</li>`;
const LINKS_HTML = `<ul class="dir-list muni-links">\n${[performance, lines, optimizer].map(link).join("\n")}\n</ul>`;

// hrefs take the base path from the build (scripts/site-files.mjs withBase); only the script above adds it itself
const CONV = "/transportation/convenience-map/";
const CROWD = "/transportation/muni/crowded-trips/";
const SRC_CONV = `<a href="${CONV}">SF Works, Safe and Convenient Trips map</a> (Muni and walk only)`;
const SRC_CROWD = `<a href="${CROWD}">SF Works, Who Rides Standing-Room Buses</a>`;
const SRC_LODES = '<a href="https://lehd.ces.census.gov/data/">Census LODES 2023</a>';
const SRC_SFUSD = '<a href="https://public.tableau.com/views/SFUSDPublicDataDashboard/Story1">SFUSD enrollment by home ZIP, 2025-26</a>';
// The maps read 511's occupancy and stop records, so each carries the 511 line under it (src/attribution-511.mjs).
const SRC_511 = '<a href="https://511.org/open-data/transit">511 occupancy and stop records</a>';

/** Every figure the page prints, from the data, so a test can hold the words to it. */
export function figures() {
  const cc = crowdedCommutes();
  const acc = access();
  return { ridership: ridership(), acc, commute: riders("commute", cc), school: riders("school", cc),
    commuteHoods: riders("commute", cc, "hood"), schoolHoods: riders("school", cc, "hood"), commuteTracts: riders("commute", cc, "tract"), cc };
}

export function render() {
  const F = figures();
  const R = F.ridership, A = F.acc;
  const cityC = F.commute[0], cityS = F.school[0];

  // the riders measures, the same three for commuters and high schoolers, each one map, by census tract, neighborhood or
  // district (src/muni-community.mjs areaMaps); commuters get a fourth, Muni and walking against driving (Bryan,
  // 2026-12-14: "a by census tract analysis of whether Muni plus walking are competitive with driving, small multiples
  // style? Hide all traces of biking on that map")
  const riderCols = (group = "school") => [
    { ...minutesCol("Average wait, a day", (r) => r.wait, undefined, 0), none: (r) => whyNone(r.waitWhy), k: "wait" },
    { ...minutesCol("Time on a standing-room bus, a day", (r) => r.crowd, undefined, 0), none: (r) => whyNone(r.crowdWhy), k: "crowd" },
    // ride minutes on every transit mode there and back, BART and Caltrain legs included, waits not (crowded-commutes.py min[3])
    { ...minutesCol("Total time on transit, a day", (r) => r.ride), none: (r) => whyNone(r.crowdedWhy === "few" ? "few" : "routed"), k: "ride" },
    ...(group === "commute" ? [{ ...peopleCol("% Competitive with Driving", (r) => (r.access == null ? null : Math.round(r.accessN * r.access)), (r) => r.accessN),
      none: (r) => whyNone(r.accessWhy), k: "access", higher: true }] : []),
  ];

  const body = `${OLD_LINKS}${CSS}${COMMUNITY_CSS}
<h1>Muni Performance Dashboard ${EARLY_PREVIEW}</h1>
${DRAFT_NOTE}
<p class="dek">How Muni serves each part of the city: who rides, how they rate it, how commuters' Muni trips go, and who can get to school without a car.</p>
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
<h3 class="sec" id="commute">Commutes within the City, by ${areaText({ tract: "Census Tract", hood: "Neighborhood", district: "District" })}</h3>
<h4 class="sub dek" id="commute-riders">What the average rider from each ${areaText({ tract: "census tract", hood: "neighborhood", district: "district" })} experiences on the daily commute, ${recordsRead(F.cc)}.</h4>
${areaSwitch("commute")}
${areaMaps({ tract: F.commuteTracts, district: F.commute, hood: F.commuteHoods }, riderCols("commute"), { label: "Transit commuters' Muni trips", who: "transit commuters", group: "commute" })}
${cite("Commuters' trips", "commute-riders", [SRC_CROWD, SRC_CONV, SRC_LODES])}
${ATTR_511}

<h3 class="sec" id="school">Trips to SFUSD High Schools, by ${areaText({ hood: "Neighborhood", district: "District" })}</h3>
<h4 class="sub dek" id="school-riders">What the average high schooler on Muni from each ${areaText({ hood: "neighborhood", district: "district" })} experiences on the daily trip to school, ${recordsRead(F.cc, F.cc.school?.bell || F.cc.crowd)}.</h4>
${areaSwitch("school", ["hood", "district"])}
${areaMaps({ district: F.school, hood: F.schoolHoods }, riderCols(), { label: "SFUSD high schoolers' Muni trips", who: "high schoolers on Muni", group: "school" })}
${cite("Students' trips", "school-riders", [SRC_CROWD, SRC_SFUSD])}
${ATTR_511}
${AREA_JS}
${DISTRICT_MAPS_JS}
${riderFlowScript(F.cc)}
`;
  return page({
    title: "Muni Performance Dashboard",
    description: `Muni carries ${roundK(R.now)} riders a weekday. Who rides, how they rate it, and how riders' trips to work and school go.`,
    path,
    body,
    sourcesNote: "",
    directory: false,
  });
}
