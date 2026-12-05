// About the data for Safe and Convenient Trips: the places each block's trips go to, how walking, biking, Muni and the
// car are timed, what counts as competitive with driving, and when the data was read.
//
// Bryan, 2026-12-05: "about this data pages that are split up to match each tool and page that needs one". The text
// is the map's own: tools/travel/convenience-map.py writes the summary sentence into page.html (LEDE) and the method
// into data.json (about), and the map used to show both in a dialog. The map no longer carries the dialog
// (transportation-convenience-map.mjs), so the method is in one place. A draft like its map: "(Draft)" in its title.

import fs from "node:fs";
import nodePath from "node:path";
import { page } from "../layout.mjs";
import { draftTitle } from "../directory.mjs";
import { DATA, readJSON, asPageText } from "../travel-maps.mjs";
import { esc } from "../html.mjs";
import { aboutText } from "./transportation-convenience-map.mjs";

export const path = "/transportation/convenience-map/about";
export const file = "transportation/convenience-map/about/index.html";

const D = readJSON("convenience-map", "data.json");
// The day Muni's schedule was read, the date the map's own "Data updated" line gives.
export const dataUpdated = D.updated.transit_read;

const TITLE = draftTitle("About Safe and Convenient Trips");

/** The map's summary sentence, as its script would have put it at the top of the dialog. */
function lede() {
  const html = fs.readFileSync(nodePath.join(DATA, "convenience-map", "page.html"), "utf8");
  const m = html.match(/\n\s*var LEDE = ("(?:[^"\\]|\\.)*");/);
  if (!m) throw new Error("convenience-map/page.html: no LEDE");
  return JSON.parse(m[1]);
}

const SOURCES = [
  { label: "SFMTA, GTFS Transit Data (the Muni schedule)", href: "https://www.sfmta.com/reports/gtfs-transit-data", read: D.updated.transit_read },
];

export function render() {
  if (typeof D.about !== "string" || !D.about.trim()) throw new Error("convenience-map/data.json: no about");
  const body = `<div class="cv-about">
<h1>${TITLE}</h1>
<p class="lede">How <a href="/transportation/convenience-map/">Safe and Convenient Trips</a> times each trip and decides whether walking, biking or Muni competes with driving. ${esc(lede())}</p>
${asPageText(aboutText(D.about))}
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
