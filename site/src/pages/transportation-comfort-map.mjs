// Walking and Biking Comfort Map: every block coloured by the share of people comfortable walking or riding it, every
// corner by its crossing score, with context layers and a panel of every input and its source.
//
// Bryan, 2026-12-03: "release ... both the comfort score map and also ... the safety and convenience map as drafts
// onto the public site? I think they're good enough to go out." The map and its data are written by
// tools/travel/comfort-map.py --site into site/data/comfort-map/; src/travel-maps.mjs turns its page.html into this
// page. A listed draft (src/directory.mjs): marked Draft on the page and "(Draft)" in its title, and listed like a
// published page (Bryan, 2026-12-03: "I meant to start publishing them as listed drafts. But mark them as draft in
// the title.").

import { mapPage, dataFiles, readJSON } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";

export const path = "/transportation/comfort-map";
export const file = "transportation/comfort-map/index.html";
export const listing = { draft: true, listed: true, title: "Walking and Biking Comfort Map", line: "How comfortable each block and corner is to walk or ride, and why.", parent: "section", order: 5, crumb: "Comfort Map" };

const META = readJSON("comfort-map", "meta.json");
// The date the lists show beside this page, the one its "Data updated" line gives: the newest of the comfort inputs'
// read dates and the Telraam counts' last day (comfort-map.py meta.data_updated).
export const dataUpdated = META.data_updated;

export function render() {
  return mapPage("comfort-map", {
    edits: [
      ["<title>Walking and Biking Comfort Review Map</title>", `<title>${draftTitle("Walking and Biking Comfort Map")} — SF Works</title>`],
      ["<h1>Walking and Biking Comfort Review Map</h1>", `<h1>${draftTitle("Walking and Biking Comfort Map")}</h1>`],
      ['". Private review page."', '"."'],
      ['<p class="meta" id="about-commit"></p>', `<h2>Updates</h2>
  <p>This draft is a snapshot: its data was last updated ${dataUpdated}. We rebuild it by hand; it isn't on a regular refresh yet.</p>
  <p class="meta" id="about-commit"></p>`],
    ],
  });
}

/** The map's data files, published beside the page, which fetches them by relative path. */
export function pages() {
  return dataFiles("comfort-map", path);
}
