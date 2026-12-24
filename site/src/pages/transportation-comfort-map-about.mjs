// About the data for the Walking and Biking Comfort Map: how each corner is graded for walking, how each block and time
// of day is scored for biking, what the context layers and street photos are, and when the data was read.
//
// Bryan, 2026-12-05: "about this data pages that are split up to match each tool and page that needs one". The text
// is the map's own: tools/travel/comfort-map.py writes it into the About dialog of site/data/comfort-map/page.html,
// and this page prints it, with the two figures the map's script used to fill in read from meta.json. The map no
// longer carries the dialog (transportation-comfort-map.mjs), so the method is in one place. Why the score exists and
// which parts rest on research and SF data is the white paper's comfort score page, linked rather than repeated. A
// draft like its map: "(Draft)" in its title.

import { page } from "../layout.mjs";
import { draftTitle } from "../directory.mjs";
import { countsText } from "../bike-corners.mjs";
import { readJSON, dialogText, asPageText } from "../travel-maps.mjs";

export const path = "/transportation/comfort-map/about";
export const file = "transportation/comfort-map/about/index.html";

const META = readJSON("comfort-map", "meta.json");
export const dataUpdated = META.data_updated;

const TITLE = draftTitle("About the Walking and Biking Comfort Map");
const n = (v) => Number(v).toLocaleString("en-US");

/** The dialog's text with the figures the map's script filled in at run time (page.html, D.meta.tod). */
function method() {
  const T = META.tod || {}, cov = T.coverage || {};
  const fill = [
    ['<span id="ab-tel">Telraam</span>', T.counters_used ? `${T.counters_used.length} Telraam` : "Telraam"],
    ["__BIKE_CORNER_COUNTS__", countsText(readJSON("comfort-map", "bike-corners.json").meta.counts)],
    ['<span id="ab-shaped"></span>', cov.counted ? `${n(cov.counted_shaped)} of the ${n(cov.counted)} counted blocks found one.` : ""],
  ];
  let html = dialogText("comfort-map", '<h3 id="about-h">About this data</h3>', '<p class="meta" id="about-commit"></p>');
  for (const [from, to] of fill) {
    if (!html.includes(from)) throw new Error(`comfort-map/page.html: the About dialog has no ${from}`);
    html = html.replace(from, () => to);
  }
  return asPageText(html);
}

const SOURCES = [
  { label: "SFMTA and Toole Design, 2023 draft Bike Comfort Index", href: "https://services6.arcgis.com/bom7L4u7y1k0qkF1/arcgis/rest/services/Bike_Comfort_Index_Score/FeatureServer/4", read: META.bci_read },
  { label: "SFMTA and SFDPH, 2024 High Injury Network", read: META.hin_read },
  { label: "OpenStreetMap contributors: crosswalks and streets", href: "https://www.openstreetmap.org/copyright", read: "2026-12-10" },
].filter((s) => s.read);

export function render() {
  const body = `<div class="cm-about">
<h1>${TITLE}</h1>
<p class="lede">How the <a href="/transportation/comfort-map/">Walking and Biking Comfort Map</a> grades each corner for walking, scores each block for biking at each time of day, and what its layers show. Why we score comfort, and which parts rest on research and San Francisco data and which don't yet, is on <a href="/transportation/safer-streets-whitepaper/part-1/comfort-score">The Comfort Score</a>.</p>
${method()}
<h2>Updates</h2>
<p>Its data was last updated ${dataUpdated}. We rebuild it every day from its sources, so it changes when they do. The biking scores come from <a href="https://github.com/fryanpan/sf-works-site/blob/main/lib/comfort.py">lib/comfort.py</a> and the walking grades from <a href="https://github.com/fryanpan/sf-works-site/blob/main/lib/walk_comfort.py">lib/walk_comfort.py</a>.</p>
</div>`;
  return page({
    title: TITLE,
    description: "How the Walking and Biking Comfort Map grades each San Francisco corner for walking, scores each block for biking at each time of day, and what its layers show.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
