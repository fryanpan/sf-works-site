// Rush-Hour Traffic on Residential Streets: every residential block by cars a minute at rush hour, with the blocks
// residents asked SFMTA to calm (built, accepted, not yet reviewed) and the people hurt since 2021.
//
// Bryan, 2026-12-04, on the whitepaper's Part 1: "Draw me this map please -- it already mostly exists somewhere ..
// Make it nice, make it a standalone tool and embed it here." The map and its data are written by
// tools/street-safety/side-street-traffic.py into site/data/side-street-traffic/; src/travel-maps.mjs turns its
// page.html into this page. A listed draft, like the comfort map whose traffic figures it draws.

import { mapPage, dataFiles, readJSON } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";

export const path = "/transportation/side-street-traffic";
export const file = "transportation/side-street-traffic/index.html";
export const listing = { draft: true, listed: true, title: "Rush-Hour Traffic on Residential Streets", line: "Which residential blocks carry over 2 cars a minute at rush hour, and where residents asked for speed humps.", parent: "section", order: 6, crumb: "Side Street Traffic" };

const META = readJSON("side-street-traffic", "meta.json");
// The date the lists show beside this page, the one its "Data updated" line gives: the newer of the request list's
// load date and the comfort map's traffic read (side-street-traffic.py meta.data_updated).
export const dataUpdated = META.data_updated;

export function render() {
  return mapPage("side-street-traffic", {
    edits: [
      ["<title>Rush-Hour Traffic on Residential Streets</title>", `<title>${draftTitle("Rush-Hour Traffic on Residential Streets")} — SF Works</title>`],
      ["<h1>Rush-Hour Traffic on Residential Streets</h1>", `<h1>${draftTitle("Rush-Hour Traffic on Residential Streets")}</h1>`],
    ],
  });
}

/** The map's data files, published beside the page, which fetches them by relative path. */
export function pages() {
  return dataFiles("side-street-traffic", path);
}
