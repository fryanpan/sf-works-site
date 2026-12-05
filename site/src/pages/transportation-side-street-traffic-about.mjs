// About the data for Rush-Hour Traffic on San Francisco Streets: which blocks the map counts, where each block's
// rush-hour figure comes from, the speed hump requests and injuries it draws, and when the data was read.
//
// Bryan, 2026-12-05: "about this data pages that are split up to match each tool and page that needs one". The text
// is the map's own: tools/street-safety/side-street-traffic.py about() writes it into the About dialog of
// site/data/side-street-traffic/page.html, and this page prints it. The map no longer carries the dialog
// (transportation-side-street-traffic.mjs), so the method is in one place. A draft like its map: "(Draft)" in its
// title.

import { page } from "../layout.mjs";
import { draftTitle } from "../directory.mjs";
import { readJSON, dialogText, asPageText } from "../travel-maps.mjs";

export const path = "/transportation/side-street-traffic/about";
export const file = "transportation/side-street-traffic/about/index.html";

const META = readJSON("side-street-traffic", "meta.json");
export const dataUpdated = META.data_updated;

const TITLE = draftTitle("About Rush-Hour Traffic on San Francisco Streets");

// The read dates side-street-traffic.py records, as "[DataSF abhw-ffzx — queried 2026-12-04]".
const queried = (tag) => (String(tag || "").match(/queried (\d{4}-\d{2}-\d{2})/) || [])[1];
const SOURCES = [
  { label: "SFMTA, Mid-Block Traffic Calming Areas (DataSF abhw-ffzx)", href: "https://data.sfgov.org/d/abhw-ffzx", read: queried(META.requests?.read) },
  { label: "Police crash reports, people hurt (DataSF nwes-mmgh)", href: "https://data.sfgov.org/d/nwes-mmgh", read: queried(META.injuries?.source) },
  { label: "Rush-hour traffic, from the Walking and Biking Comfort Map", href: "/transportation/comfort-map/about", read: META.traffic?.comfort_data_updated },
].filter((s) => s.read);

export function render() {
  const body = `<div class="st-about">
<h1>${TITLE}</h1>
<p class="lede">Which blocks <a href="/transportation/side-street-traffic/">Rush-Hour Traffic on San Francisco Streets</a> counts, where each block's figure comes from, and what the requests and injuries layers show.</p>
${asPageText(dialogText("side-street-traffic", "<h2>About the data</h2>", "</dialog>"))}
</div>`;
  return page({
    title: TITLE,
    description: "Which San Francisco blocks the rush-hour traffic map counts, where each block's figure comes from, and what its speed hump request and injury layers show.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
