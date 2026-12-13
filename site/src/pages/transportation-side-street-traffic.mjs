// Rush-Hour Traffic on San Francisco Streets: every residential and main street block by cars a minute at rush hour
// (counted solid, modelled dashed), with the blocks residents asked SFMTA to calm (built, accepted, not yet reviewed) and the people
// hurt since 2021.
//
// Bryan, 2026-12-04, on the whitepaper's Part 1: "Draw me this map please -- it already mostly exists somewhere ..
// Make it nice, make it a standalone tool and embed it here." The map and its data are written by
// tools/street-safety/side-street-traffic.py into site/data/side-street-traffic/; src/travel-maps.mjs turns its
// page.html into this page. A listed draft, like the comfort map whose traffic figures it draws.
//
// The map's method lives on its own page, /transportation/side-street-traffic/about
// (transportation-side-street-traffic-about.mjs), so the About dialog the generator writes is taken out here and its
// link goes to that page.

import { mapPage, dataFiles, readJSON, dropDialog } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";
import { EARLY_PREVIEW, licenseLine } from "../layout.mjs";
import { INJURY_LAYER_JS } from "../map-layers/index.mjs";
import { SEQ_KEY_HEAD } from "../seq-key.mjs";

export const path = "/transportation/side-street-traffic";
export const file = "transportation/side-street-traffic/index.html";
export const listing = { draft: true, listed: true, title: "Rush-Hour Traffic on San Francisco Streets", line: "Which residential blocks carry over 2 cars a minute at rush hour, traffic on main streets too, and where residents asked for speed humps.", parent: "section", order: 6, crumb: "Side Street Traffic" };

const META = readJSON("side-street-traffic", "meta.json");
// The date the lists show beside this page, the one its "Data updated" line gives: the newer of the request list's
// load date and the comfort map's traffic read (side-street-traffic.py meta.data_updated).
export const dataUpdated = META.data_updated;

export function render() {
  return dropDialog("side-street-traffic", mapPage("side-street-traffic", {
    // the cars-a-minute key is the site's sequential key (src/seq-key.mjs)
    fill: { __INJURY_LAYER__: INJURY_LAYER_JS, __SEQ_KEY__: SEQ_KEY_HEAD },
    edits: [
      ["<title>Rush-Hour Traffic on San Francisco Streets</title>", `<title>${draftTitle("Rush-Hour Traffic on San Francisco Streets")} — SF Works</title>`],
      ["<h1>Rush-Hour Traffic on San Francisco Streets</h1>", `<h1>Estimated Rush-Hour Traffic on San Francisco Streets ${EARLY_PREVIEW}</h1>`],
      ['<p class="aboutlink" id="aboutlink"></p>', `<p class="aboutlink" id="aboutlink"></p>\n   ${licenseLine()}`],
      // set close, so the side column still fits a 1366x768 screen
      ["</head>", "<style>.side { padding-bottom: 6px; } body[data-site-tool] .rest > .site-license { margin-top: 3px; line-height: 1.2; }</style>\n</head>"],
      // The About dialog's link goes to the About page instead, and the script that opened the dialog goes.
      [`'<a href="#" id="ab">About the data</a>';`, `'<a href="about/">About the data</a>';`],
      ['  if (!embed) $("#ab").addEventListener("click", function (e) { e.preventDefault(); $("#about").showModal(); });\n', ""],
    ],
  }));
}

/** The map's data files, published beside the page, which fetches them by relative path. */
export function pages() {
  return dataFiles("side-street-traffic", path);
}
