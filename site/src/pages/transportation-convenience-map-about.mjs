// About the data for Safe and Convenient Trips: the places each block's trips go to, how walking, biking, Muni and the
// car are timed, what counts as competitive with driving, and when the data was read.
//
// Bryan, 2026-12-05: "about this data pages that are split up to match each tool and page that needs one". The text
// is the map's own: tools/travel/convenience-map.py writes the summary sentence (lede, from the build's own figures) and
// the method (about) into data.json, and the map used to show both in a dialog. The map no longer carries the dialog
// (transportation-convenience-map.mjs), so the method is in one place. A draft like its map: "(Draft)" in its title.

import { page } from "../layout.mjs";
import { draftTitle } from "../directory.mjs";
import { readJSON, asPageText } from "../travel-maps.mjs";
import { esc } from "../html.mjs";
import { ABOUT_CREDITS } from "../data-credits.mjs";
import { aboutText } from "./transportation-convenience-map.mjs";

export const path = "/transportation/convenience-map/about";
export const file = "transportation/convenience-map/about/index.html";

const D = readJSON("convenience-map", "data.json");
// The day Muni's schedule was read, the date the map's own "Data updated" line gives.
export const dataUpdated = D.updated.transit_read;

const TITLE = draftTitle("About Safe and Convenient Trips");

/** The map's summary sentence, written by the build from its own figures (convenience-map.py lede()). */
function lede() {
  if (typeof D.lede !== "string" || !D.lede.trim()) throw new Error("convenience-map/data.json: no lede");
  return D.lede;
}

const SOURCES = [
  { label: "SFMTA, GTFS Transit Data (the Muni schedule)", href: "https://www.sfmta.com/reports/gtfs-transit-data", read: D.updated.transit_read },
  { label: "MTC, Equity Priority Communities, Plan Bay Area 2050+", href: "https://mtc.ca.gov/planning/transportation/access-equity-mobility/equity-priority-communities", read: "2026-12-13" },
  { label: "SFMTA, Muni Service Equity Strategy", href: "https://www.sfmta.com/projects/muni-service-equity-strategy", read: "2026-12-09" },
];

export function render() {
  if (typeof D.about !== "string" || !D.about.trim()) throw new Error("convenience-map/data.json: no about");
  const body = `<div class="cv-about">
<h1>${TITLE}</h1>
<p class="lede">How <a href="/transportation/convenience-map/">Safe and Convenient Trips</a> times each trip and decides whether walking, biking or Muni competes with driving. ${esc(lede())}</p>
${asPageText(aboutText(D.about))}
<h2>Regions</h2>
<p>The <a href="https://mtc.ca.gov/planning/transportation/access-equity-mobility/equity-priority-communities">MTC Equity Priority Communities</a> are the 78 San Francisco census tracts in MTC's Plan Bay Area 2050+ Equity Priority Communities: the 60 of its ACS 2018-2022 list and 18 from its ACS 2014-2018 list, which the plan keeps. The nine neighborhoods are those of SFMTA's <a href="https://www.sfmta.com/projects/muni-service-equity-strategy">Muni Service Equity Strategy</a>, with SFMTA's own boundaries. The other neighborhoods are the city's <a href="https://data.sfgov.org/d/j2bu-swwd">Analysis Neighborhoods</a>. A block counts in a neighborhood when its center is inside.</p>
${ABOUT_CREDITS}
</div>`;
  return page({
    title: TITLE,
    description: "How the Safe and Convenient Trips map times walking, biking, Muni and car trips from every San Francisco block, and what counts as competitive with driving.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
