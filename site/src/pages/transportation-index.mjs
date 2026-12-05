// The Mobility front page, where Mobility in the breadcrumb lands: what people
// want, the goal, then links to the main dashboards and reports.
//
// Bryan, 2026-11-19, on the breadcrumb's Mobility item: "Mobility should now
// land on a Transportation front page that outlines the top level goal and then
// links to the main reports and dashboards". On 2026-11-20 he asked that the
// page "consistently say Mobility" and, of the goal text, "Base this on what we
// have in Part 1": so the three wants and the SPUR goal are the "What Do People
// Want?" section of the white paper's Part 1.1, in his words.
//
// /transportation was the bike network overview until 2026-09-29 and a redirect
// to /transportation/bike until this page replaced it.
//
// Each link's line is the page's own `listing` line (src/directory.mjs), so the
// page and the site's lists describe a report the same way. A link whose page
// this build hides (src/features.mjs) is left out, so Daily Trips shows on
// staging only, as its page does. Each link also shows when its page's data was read or the page last changed
// (src/page-dates.mjs), filled in by scripts/site-files.mjs.
//
// A listed draft (src/directory.mjs) shows with "(Draft)" in its title rather than the Draft tag, and the white
// paper, a markdown page (src/md-pages.mjs), lists its parts under it as its section's lists do (Bryan, 2026-12-03:
// "I meant to start publishing them as listed drafts. But mark them as draft in the title.").

import { page } from "../layout.mjs";
import { esc } from "../html.mjs";
import { pathShown } from "../features.mjs";
import { dateMark } from "../page-dates.mjs";
import * as streetSafety from "./transportation-street-safety.mjs";
import * as muni from "./transportation-muni.mjs";
import * as dailyTrips from "./daily-trips.mjs";
import * as bike from "./post-sf-bike-network.mjs";
import * as travel from "./neighborhood-travel.mjs";
import * as wants from "./transportation-what-people-want.mjs";
import * as comfortMap from "./transportation-comfort-map.mjs";
import * as convenienceMap from "./transportation-convenience-map.mjs";
import * as sideStreetTraffic from "./transportation-side-street-traffic.mjs";
import { mdListings } from "../md-pages.mjs";
import { draftTitle } from "../directory.mjs";

export const path = "/transportation";
export const file = "transportation/index.html";

// A page module as a list entry: {path, title, line, tag}, where `tag` marks a draft that isn't listed elsewhere.
const fromModule = (m) => ({
  path: m.path,
  title: m.listing.draft && m.listing.listed ? draftTitle(m.listing.title) : m.listing.title,
  line: m.listing.line,
  tag: Boolean(m.listing.draft && !m.listing.listed),
});

// The white paper and its parts, from their pages' front matter, nested by address.
const MD = mdListings();
const fromPage = (p) => ({ ...MD.find((e) => e.path === p), tag: false });
const WHITEPAPER = "/transportation/safer-streets-whitepaper";

const GROUPS = [
  ["Dashboards", [streetSafety, muni, dailyTrips, comfortMap, convenienceMap, sideStreetTraffic].filter((m) => pathShown(m.path)).map(fromModule)],
  ["Reports", [...(MD.some((e) => e.path === WHITEPAPER) ? [fromPage(WHITEPAPER)] : []), ...[bike, travel, wants].filter((m) => pathShown(m.path)).map(fromModule)]],
];

// The listed markdown pages directly under `path`: those with no other listed page between.
const under = (path) => MD.filter((e) => e.path.startsWith(`${path}/`) && !MD.some((x) => x.path !== e.path && x.path.startsWith(`${path}/`) && e.path.startsWith(`${x.path}/`)));

const item = (e) => {
  const kids = under(e.path).map((k) => item({ ...k, tag: false }));
  return `<li><a href="${e.path}">${esc(e.title)}</a>${e.tag ? ' <span class="tag">Draft</span>' : ""}${e.line ? `<span class="dir-line">${esc(e.line)}</span>` : ""}${dateMark(e.path)}${kids.length ? `\n<ul class="dir-list">\n${kids.join("\n")}\n</ul>` : ""}</li>`;
};

const groups = GROUPS.map(([heading, entries]) =>
  entries.length ? `<h2>${heading}</h2>\n<ul class="dir-list">\n${entries.map(item).join("\n")}\n</ul>` : "",
).filter(Boolean).join("\n");

const BODY = `<h1>Mobility</h1>
<p class="lede">SF residents regularly say three things are important as they move around the city.</p>
<ul class="goals">
<li><strong>Convenience.</strong> Shorter trips, more frequent buses and trains, and living closer to transit.</li>
<li><strong>Safety.</strong> Low risk of crime, low traffic stress and low pedestrian stress.</li>
<li><strong>Cost.</strong> Biking, driving and transit are affordable.</li>
</ul>
<p>To make travel safe and convenient for everyone in a growing city, we need to do this:</p>
<blockquote><strong>"Walking, biking, and taking transit should be the safest and best ways to get around for people of all ages and abilities"</strong> (<a href="https://www.spur.org/policy-area/transportation">SPUR, Transportation</a>)</blockquote>
${groups}`;

const CSS = `<style>
.goals { padding-left: 1.2em; margin: 0 0 8px; }
.goals li { margin: 0 0 6px; line-height: 1.5; }
.dir-list > li > .tag { font-size: 0.75rem; vertical-align: 1px; color: var(--muted); background: var(--raised); }
</style>`;

export function render() {
  return page({
    title: "Mobility",
    description: "What San Franciscans want from getting around the city, and the dashboards and reports that track it.",
    path,
    body: CSS + BODY,
    directory: false,
  });
}
