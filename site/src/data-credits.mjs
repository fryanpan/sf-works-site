// The credit lines our data sources ask for. Each map draws its own sources' line in its bottom corner, after the base
// map's credit (sfMap.create in maplibre.mjs reads window.sfMapCredit), so the line is there in a story's frame and an
// embed too. The base map's credit is Google's, which doesn't cover the data we draw over it.

const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

/** OpenStreetMap: the Open Database License's notice. 511: the wording its data agreement gives, near the data. */
const CREDIT = {
  osm: link("https://www.openstreetmap.org/copyright", "&copy; OpenStreetMap contributors"),
  sfmta: link("https://www.sfmta.com/reports/gtfs-transit-data", "SFMTA"),
  sfmtaTraffic: link("https://www.sfmta.com", "SFMTA"),
  sfcta: link("https://www.sfcta.org", "SFCTA"),
  census: link("https://data.census.gov", "US Census"),
  511: `Muni data provided by ${link("https://511.org", "511.org")}`,
};

/** The line's look, in the map styles (MAP_CSS in maplibre.mjs). */
export const CREDIT_CSS = `/* The base map's credit and the data's, on one line where they fit, clear of Google's logo on a phone. */
.sf-gattrib > div { display: inline; }
.sf-gattrib > .sf-data-credit { margin-left: 6px; }
/* two short lines, under the map's buttons */
@media (max-width: 700px) { .glmap .sf-gattrib { max-width: calc(100vw - 108px); padding: 1px 4px; font-size: 9px; line-height: 10.5px; text-align: right; } }`;

/** What each map draws. */
const MAPS = {
  "comfort-map": ["osm", "sfmtaTraffic", "sfcta", "census"],
  "convenience-map": ["osm", "sfmta", "census", "511"],
  "crowded-trips": ["osm", "sfmta", "census", "511"],
  "side-street-traffic": ["sfmtaTraffic", "sfcta"],
};

/** One map's credit line, as HTML. */
export function mapCredit(map) {
  if (!MAPS[map]) throw new Error(`data-credits: no credit line for ${map}`);
  return `Data: ${MAPS[map].map((k) => CREDIT[k]).join(", ")}`;
}

/** The script that gives a page's map its credit line; it goes before the map's own script. */
export const mapCreditScript = (map) => `<script>window.sfMapCredit = ${JSON.stringify(mapCredit(map))};</script>`;

/** The notice SFMTA's license asks of anything made from its timetable (clause 12, read 2026-12-10). */
export const ABOUT_CREDITS = `<h2 id="credits">Credits</h2>
<p>Street and path data ${CREDIT.osm}, under the ${link("https://opendatacommons.org/licenses/odbl/", "Open Database License")}. Muni waits: data provided by ${link("https://511.org", "511.org")}. Population and commutes: US Census Bureau.</p>
<p>${CREDIT.sfmta}'s timetable: Reproduced with permission granted by the City and County of San Francisco. The information has been provided by means of a nonexclusive, limited, and revocable license granted by the City and County of San Francisco. The City and County of San Francisco does not guarantee the accuracy, adequacy, completeness or usefulness of any information. The City and County of San Francisco provides this information "as is," without warranty of any kind, express or implied, including but not limited to warranties of merchantability or fitness for a particular purpose, and assumes no responsibility for anyone's use of the information.</p>`.replace(/ target="_blank" rel="noopener"/g, "");
