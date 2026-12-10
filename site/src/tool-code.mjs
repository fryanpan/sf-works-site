// Where each tool's code lives in the public repo: the one list behind every "Code" link on the site.
//
// Bryan, 2026-12-10: pages and charts are free to reuse, and the code is free too, so wherever a shared component links
// to a full tool (the tool gallery, the front page's Dashboards menu, the lists of pages, a scroll story or a framed
// map) a small Code link goes to the folder that holds it. tests/license-footer-test.mjs checks each folder exists.

export const REPO = "https://github.com/fryanpan/sf-works-site";

/** A tool's address on the site, and the folder of this repo with its code. */
export const TOOL_FOLDERS = {
  "/transportation/street-safety": "tools/street-safety",
  "/transportation/side-street-traffic": "tools/street-safety",
  "/transportation/comfort-map": "tools/travel",
  "/transportation/convenience-map": "tools/travel",
  "/transportation/how-residents-travel": "tools/travel",
  "/daily-trips": "tools/travel",
  "/transportation/muni": "tools/muni",
  "/transportation/muni/performance": "tools/muni",
  "/transportation/muni/lines": "tools/muni",
  "/transportation/muni/crowded-trips": "tools/muni",
  "/transportation/muni/optimizer": "tools/muni/muni-ewt",
  "/transportation/muni/area-planner": "tools/muni/area-scenarios",
  "/transportation/street-roles": "tools/street-roles",
  "/transportation/bike/projects": "tools/projects",
  "/transportation/bike/community-plans": "tools/bike-network",
  "/transportation/school-trips": "tools/school-trips",
  "/transportation/fix-explorer": "analysis/crash-profiles",
  "/grand-juries": "tools/grand-juries",
  // drawn by the site itself, with no script under tools/
  "/transportation/what-people-want": "site/src",
  "/deliberation": "site/data/deliberation",
};

/** The tool each scroll story frames, by its map's name (src/safety-map/story.mjs). */
export const STORY_TOOLS = {
  "street-safety": "/transportation/street-safety",
  comfort: "/transportation/comfort-map",
  convenience: "/transportation/convenience-map",
  muni: "/transportation/muni",
  crowding: "/transportation/muni/crowded-trips",
  traffic: "/transportation/side-street-traffic",
};

/** The tool a framed figure is a copy of, by its block's name (src/md-components.mjs, ::scratch). */
export const FRAME_TOOLS = {
  "side-street-traffic": "/transportation/side-street-traffic",
  "comfort-map-embed": "/transportation/comfort-map",
  "muni-crowded-trips": "/transportation/muni/crowded-trips",
  "survey-tree": "/transportation/what-people-want",
};

/** The tool an address opens, or "" when it opens none: the tool's own page, whatever its query or anchor. */
export function toolAt(href) {
  const at = String(href).replace(/^https:\/\/sf-works\.org(?=\/)/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  return Object.hasOwn(TOOL_FOLDERS, at) ? at : "";
}

/** The address of the code behind the tool `href` opens, or "". */
export function codeHref(href) {
  const at = toolAt(href);
  return at && `${REPO}/tree/main/${TOOL_FOLDERS[at]}`;
}

/** The small Code link that goes beside a link to a tool, or "" when `href` opens none. `newTab` in a frame. */
export function codeLink(href, { newTab = false } = {}) {
  const to = codeHref(href);
  return to && `<a class="code-link" href="${to}"${newTab ? ' target="_blank" rel="noopener"' : ""}>Code</a>`;
}

/** The same on a line of its own, under a story or a framed map. */
export const codeLine = (href) => {
  const a = href ? codeLink(href) : "";
  return a && `<p class="tool-code">${a}</p>`;
};
