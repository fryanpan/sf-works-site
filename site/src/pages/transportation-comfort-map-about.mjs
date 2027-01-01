// About the data for the Walking and Biking Comfort Map: how each corner and block is graded for walking, how each block and time
// of day is scored for biking, what the context layers and street photos are, and when the data was read.
//
// Bryan, 2026-12-05: "about this data pages that are split up to match each tool and page that needs one". The text
// is the map's own: tools/travel/comfort-map.py writes it into the About dialog of site/data/comfort-map/page.html,
// and this page prints it, with the two figures the map's script used to fill in read from meta.json. The map no
// longer carries the dialog (transportation-comfort-map.mjs), so the method is in one place. Why the score exists and
// which parts rest on research and SF data is the white paper's comfort score page, linked rather than repeated. A
// draft like its map: "(Draft)" in its title.

import { readFileSync } from "node:fs";
import { page } from "../layout.mjs";
import { draftTitle } from "../directory.mjs";
import { readJSON, dialogText, asPageText } from "../travel-maps.mjs";

export const path = "/transportation/comfort-map/about";
export const file = "transportation/comfort-map/about/index.html";

const META = readJSON("comfort-map", "meta.json");
export const dataUpdated = META.data_updated;

const SW = readJSON("comfort-map", "sidewalks.json"), BG = readJSON("comfort-map", "block-grades.json");
// the day the curb to curb widths were measured, which the daily refresh doesn't change (tools/travel/block-grades.py)
const CURBS_MADE = JSON.parse(readFileSync(new URL("../../../data/extract/block-grades/curbs.json", import.meta.url), "utf8")).made;
const pct = (a, b) => Math.round((100 * a) / b) + "%";
const day = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** The figures in the section on walking along a block, from the files the map draws. */
export function blockFigures() {
  const am = BG.counts.am, all = am.hcm.reduce((a, v) => a + v, 0), drawn = SW.w.filter((_, i) => SW.f[i] >= 0);
  return { before: pct(am.hcm[0], all), after: pct(am.hcm[0] - am.lowered, all), unknown: pct(drawn.filter((w) => w == null).length, drawn.length) };
}

const TITLE = draftTitle("About the Walking and Biking Comfort Map");
const n = (v) => Number(v).toLocaleString("en-US");

/** The dialog's text with the figures the map's script filled in at run time (page.html, D.meta.tod). */
function method() {
  const T = META.tod || {}, cov = T.coverage || {}, F = blockFigures();
  const fill = [
    ['<span id="ab-tel">Telraam</span>', T.counters_used ? `${T.counters_used.length} Telraam` : "Telraam"],
    ['<span id="ab-shaped"></span>', cov.counted ? `${n(cov.counted_shaped)} of the ${n(cov.counted)} counted blocks found one.` : ""],
    ["__BG_BEFORE__", F.before],
    ["__BG_AFTER__", F.after],
    ["__BG_CURBS__", day(CURBS_MADE)],
    ["__SW_READ__", day(SW.read)],
    ["__SW_UNKNOWN__", F.unknown],
    ["__SW_BUILT__", String(SW.counts.rebuilt)],
    ["__SW_JOBS__", [...new Map(SW.rebuilt.projects.map((p) => [p[0], p])).values()].map(([name, , url]) => `<a href="${url.replace(/&/g, "&amp;")}" target="_blank" rel="noopener">${name}</a>`).join(", ")],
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
  { label: "SFMTA, Sidewalk Widths, a 2014 survey (DataSF 4g86-grxu)", href: "https://data.sfgov.org/d/4g86-grxu", read: SW.read },
  { label: "SFMTA, curb lines", href: "https://services.arcgis.com/Zs2aNLFN00jrS4gG/arcgis/rest/services/FinalCurbwithEVRules/FeatureServer/0", read: SW.read },
  { label: "OpenStreetMap contributors: crosswalks and streets", href: "https://www.openstreetmap.org/copyright", read: "2026-12-10" },
].filter((s) => s.read);

export function render() {
  const body = `<div class="cm-about">
<h1>${TITLE}</h1>
<p class="lede">How the <a href="/transportation/comfort-map/">Walking and Biking Comfort Map</a> grades each corner and block for walking, scores each block for biking at each time of day, and what its layers show. Why we score comfort, and which parts rest on research and San Francisco data and which don't yet, is on <a href="/transportation/safer-streets-whitepaper/part-1/comfort-score">The Comfort Score</a>.</p>
${method()}
<h2>Updates</h2>
<p>Its data was last updated ${dataUpdated}. We rebuild it every day from its sources, so it changes when they do. The biking scores come from <a href="https://github.com/fryanpan/sf-works-site/blob/main/lib/comfort.py">lib/comfort.py</a> and the walking grades from <a href="https://github.com/fryanpan/sf-works-site/blob/main/lib/walk_comfort.py">lib/walk_comfort.py</a> for corners and <a href="https://github.com/fryanpan/sf-works-site/blob/main/lib/block_grade.py">lib/block_grade.py</a> for blocks.</p>
</div>`;
  return page({
    title: TITLE,
    description: "How the Walking and Biking Comfort Map grades each San Francisco corner and block for walking, scores each block for biking at each time of day, and what its layers show.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
