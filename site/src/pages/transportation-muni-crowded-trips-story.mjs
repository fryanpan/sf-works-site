// The frame the white paper's crowding story (<MapStory map="crowding">) scrolls over, with ?story=1: Who Rides Crowded
// Buses on the data the story's words were written from (src/muni-story-data.mjs says why), with that data's riders'
// flows beside it.
import { crowdedTripsPage, TOOL_PATH, STORY_PATH } from "../muni-crowded-trips.mjs";
import { flowFiles } from "../muni-riders.mjs";
import { withStoryData } from "../muni-story-data.mjs";

export const path = STORY_PATH.replace(/\/$/, "");
export const file = `${STORY_PATH.slice(1)}index.html`;
export const asset = true;
export const sitemap = false;

const moved = (s) => s.replaceAll(`${TOOL_PATH}flows/`, `${STORY_PATH}flows/`);

export function render() {
  return moved(withStoryData(() => crowdedTripsPage()));
}

/** Each area's riders' flow, as the explorable map's (transportation-muni-crowded-trips.mjs pages()). */
export function pages() {
  return withStoryData(() => flowFiles()).map((f) => ({ ...f, path: moved(f.path), file: `${moved("/" + f.file).slice(1)}` }));
}
