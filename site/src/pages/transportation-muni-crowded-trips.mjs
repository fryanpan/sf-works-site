// Who Rides Crowded Buses: the neighborhood map of commuters' and high schoolers' crowded Muni minutes, share of trips
// on a crowded bus and excess wait (src/muni-crowded-trips.mjs), alone on a page. It is the frame the white paper's
// crowding story (<MapStory map="crowding">) scrolls over, with ?story=1, and the explorable map after it. Kept out of
// the sitemap: the Muni dashboard is the map's home in the site's navigation.
import { crowdedTripsPage, TOOL_PATH } from "../muni-crowded-trips.mjs";
import { flowFiles } from "../muni-riders.mjs";

export const path = TOOL_PATH.replace(/\/$/, "");
export const file = `${TOOL_PATH.slice(1)}index.html`;
export const asset = true;
export const sitemap = false;

export function render() {
  return crowdedTripsPage();
}

/** Each neighborhood's and district's riders' flow, a small script the map (and the Muni dashboard's small multiples)
 * loads on a click (src/muni-riders.mjs flowFiles). */
export function pages() {
  return flowFiles();
}
