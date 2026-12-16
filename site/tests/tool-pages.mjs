// The site's tool pages and its articles with maps or controls: one list, read by early-preview-test.mjs (the "Early
// preview" label) and url-state-test.mjs (URL state and the share button). A new tool goes in TOOLS here and both tests
// cover it; early-preview-test fails a page with a map or controls that is in neither list.

// The tools: a page at or under each path. Interactive pages a reader works, rather than reads top to bottom.
export const TOOLS = [
  "/transportation/comfort-map",
  "/transportation/convenience-map",
  "/transportation/side-street-traffic",
  "/transportation/street-safety",
  "/transportation/fix-explorer",
  "/transportation/street-roles",
  "/transportation/street-plan-benefits",
  "/transportation/muni",
  "/transportation/bike/projects", // the project list, with its search and filters, and each project's page
  "/deliberation",
];
// Under a tool's path but not a tool page of its own, by path or by what the page says.
export const NOT_TOOL = [
  /\/about$/, // the tool's method
  /^\/deliberation\/app$/, // the meeting app, framed by /deliberation, which carries the label
  /This project is no longer on the list of current street projects/, // a gone project's notice (transportation-projects.mjs)
  /\/story$/, // a tool's scroll story: an article that reads top to bottom, listed in ARTICLES
  /^\/transportation\/muni\/crowded-trips$/, // the crowding map alone, a frame the white paper's story and docs embed (noindex, out of the sitemap); the Muni dashboard is its tool
  /^\/transportation\/muni\/wait-time-simulation$/, // the wait-time story's simulated bus stop, a frame the white paper's story embeds (out of the sitemap); not a tool
];
export const notTool = (p) => NOT_TOOL.some((r) => r.test(p.path) || r.test(p.html));
// Pages with maps or controls that are articles: read top to bottom, with a finding up top.
export const ARTICLES = [
  "/", // the front page's gallery
  "/transportation/bike", // the Biking and Rolling Plan article
  "/transportation/bike/community-plans",
  "/transportation/how-residents-travel", // "One column article" (src/pages/neighborhood-travel.mjs)
  "/transportation/through-streets",
  "/transportation/what-people-want",
  "/transportation/convenience-map/story", // Who's Free to Choose as a scroll story
  "/transportation/safer-streets-whitepaper/part-1", // the white paper's Part 1, with its three scroll stories
  "/transportation/safer-streets-whitepaper/part-1/comfort", // Part 1's articles, each with a scroll story on a map
  "/transportation/safer-streets-whitepaper/part-1/convenience",
  "/transportation/safer-streets-whitepaper/part-1/transit",
  "/transportation/safer-streets-whitepaper/part-1/injuries",
  "/transportation/safer-streets-whitepaper/part-1/through-traffic",
];
