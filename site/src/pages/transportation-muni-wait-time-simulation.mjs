// How We Measure Wait Time: the animated bus stop the white paper's wait-time story scrolls over (src/wait-sim.mjs),
// alone on a page, with ?story=1 its frame. Kept out of the sitemap: it is a figure, not a page of its own.
import { waitSimPage, TOOL_PATH } from "../wait-sim.mjs";

export const path = TOOL_PATH.replace(/\/$/, "");
export const file = `${TOOL_PATH.slice(1)}index.html`;
export const asset = true;
export const sitemap = false;

export function render() {
  return waitSimPage();
}
