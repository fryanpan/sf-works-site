// Walking and Biking Comfort Map: every block coloured by the share of people comfortable riding it, every corner by
// its walking grade, A (calmest) to F, with context layers and a panel of every input and its source. The walking grade
// is a display layer only: the convenience map counts walking by time (Bryan, 2026-12-08).
//
// Bryan, 2026-12-03: "release ... both the comfort score map and also ... the safety and convenience map as drafts
// onto the public site? I think they're good enough to go out." The map and its data are written by
// tools/travel/comfort-map.py --site into site/data/comfort-map/; src/travel-maps.mjs turns its page.html into this
// page. A listed draft (src/directory.mjs): marked Draft on the page and "(Draft)" in its title, and listed like a
// published page (Bryan, 2026-12-03: "I meant to start publishing them as listed drafts. But mark them as draft in
// the title.").
//
// The map's method lives on its own page, /transportation/comfort-map/about (transportation-comfort-map-about.mjs),
// so the About dialog the generator writes is taken out here and its link goes to that page.

import { mapPage, dataFiles, readJSON, dropDialog } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";
import { EARLY_PREVIEW, licenseLine } from "../layout.mjs";
import { SEQ_KEY_HEAD } from "../seq-key.mjs";

export const path = "/transportation/comfort-map";
export const file = "transportation/comfort-map/index.html";
export const listing = { draft: true, listed: true, title: "Walking and Biking Comfort Map", line: "How comfortable each block is to ride and each corner is to cross on foot, and why.", parent: "section", order: 5, crumb: "Comfort Map" };

const META = readJSON("comfort-map", "meta.json");
// The date the lists show beside this page, the one its "Data updated" line gives: the newest of the comfort inputs'
// read dates and the Telraam counts' last day (comfort-map.py meta.data_updated).
export const dataUpdated = META.data_updated;

export function render() {
  return dropDialog("comfort-map", mapPage("comfort-map", {
    // the comfort scale is the site's sequential key with its slider (src/seq-key.mjs)
    fill: { __SEQ_KEY__: SEQ_KEY_HEAD },
    edits: [
      ["<title>Walking and Biking Comfort Review Map</title>", `<title>${draftTitle("Walking and Biking Comfort Map")} — SF Works</title>`],
      // the map names the mode it shows (keys() sets mt-mode); it opens on biking
      ["<h1>Walking and Biking Comfort Review Map</h1>", `<h1>Estimated <span id="mt-mode">Biking</span> Comfort Map ${EARLY_PREVIEW}</h1>`],
      ['". Private review page."', '"."'],
      // The About dialog's link goes to the About page instead, in a new tab when the map is framed in another page.
      ['<a href="#about" id="about-open">About this data</a>', '<a href="about/" id="about-open">About the data</a>'],
      ['id="about-open">About the data</a></p>', `id="about-open">About the data</a></p>\n      ${licenseLine()}`],
      ['    document.getElementById("full-p").hidden = false;\n', '    document.getElementById("full-p").hidden = false;\n    document.getElementById("about-open").target = "_blank";\n'],
      // The script that filled and opened the dialog; the About page prints these figures at build time.
      ['    if (T.counters_used) document.getElementById("ab-tel").textContent = T.counters_used.length + " Telraam";\n', ""],
      ['    if (cov.counted) document.getElementById("ab-shaped").textContent = fmt(cov.counted_shaped) + " of the " + fmt(cov.counted) + " counted blocks found one.";\n', ""],
      [`  document.getElementById("about-open").addEventListener("click", function (e) {
    e.preventDefault();
    document.getElementById("about-commit").textContent = "Scores from lib/comfort.py, " + ((D.meta || {}).commit || "") + ". Bike Comfort Index read " + ((D.meta || {}).bci_read || "") + ".";
    document.getElementById("about").showModal();
  });
  document.getElementById("about-close").addEventListener("click", function () { document.getElementById("about").close(); });
`, ""],
    ],
  }));
}

/** The map's data files, published beside the page, which fetches them by relative path. */
export function pages() {
  return dataFiles("comfort-map", path);
}
