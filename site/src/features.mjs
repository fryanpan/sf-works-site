// Tools that are built but not yet released on sf-works.org.
//
// Bryan, 2026-09-28: "please feature flag and hide the housing and permits
// parts of the site for now -- I'd like to get the biking part out ASAP and
// refine the rest over the coming weeks."
//
// A hidden tool's pages are not rendered, it is left out of the navigation and
// the sitemap, and a home-page heading linking to it is dropped with the
// paragraph under it (src/content.mjs). Production builds hide it. Staging and the local
// dev server set SITE_SHOW_HIDDEN=1 so the tool can still be reviewed there.
// Releasing a tool is deleting its name from this list.

// Grand Juries: built 2026-10-23.
// Daily Trips: the full access map, built 2026-10-23.
export const HIDDEN_TOOLS = ["housing", "permits", "grand-juries", "daily-trips"];

// Single pages built but not yet released, hidden the same way while Bryan
// reviews them on the staging server.
//
// /embed/injuries: the injury map framed in the board doc (src/injury-blocks.mjs).
// The injury page itself was dropped on 2026-10-23 (Bryan: "Drop the page on sf
// works and keep just one mdx file with charts pleases"), and its map embed stays
// hidden from production.
//
// /transportation/fix-explorer (Stacking Fixes for SF Crashes, with its tools-by-source table) and
// /transportation/through-streets: the tools behind Part 2 of the safer streets white paper, taken off
// sf-works.org with it. Bryan, 2026-12-07: "Please unpublish any part 2 tools also from sf-works."
// tests/unpublished-pages-test.mjs checks they stay off.
//
// /deliberation (the Proposition Review Meeting) and its app and briefs: SF Works has one topic, transportation. Bryan,
// 2026-12-16: "take off the topics from the SF Works site. We only have one topic at the moment, it's transportation."
//
// /transportation/how-residents-travel and its About page: Bryan, 2026-12-16: "should not be released yet. It's a mess."
export const HIDDEN_PAGES = ["/embed/injuries", "/transportation/fix-explorer", "/transportation/through-streets", "/transportation/how-residents-travel", "/deliberation"];

// Pages taken off the site for good, staging included, each with where its
// address now sends the reader. Their source stays in the repo (src/pages) so
// its tests and the board docs' embeds keep working, but no build renders
// them: the build writes a redirect page at each one's address instead
// (scripts/site-files.mjs) and the worker answers the same addresses with a 301
// (src/worker.mjs).
//
// Safer School Trips, at /transportation/school-trips and its address before
// 2026-10-12: Bryan, 2026-11-08: "Remove the safer school trips section from sf
// works website for now", and 2026-11-19: "Archive and move aaay safer school
// trips pages from sf works".
export const ARCHIVED_PAGES = {
  "/transportation/school-trips": "/",
  "/transportation/bike/schools/trips": "/",
};

const showAll = process.env.SITE_SHOW_HIDDEN === "1";

/** True on staging and the dev server, which show what production hides. */
export const SHOW_HIDDEN = showAll;

// The tool a site path belongs to: "/housing/about" → "housing".
const toolOf = (p) => String(p).split("/").filter(Boolean)[0] || "";

export const toolShown = (tool) => showAll || !HIDDEN_TOOLS.includes(tool);
const under = (p, h) => p === h || String(p).startsWith(`${h}/`);

/** Where an archived page's address now sends the reader, or null. */
export const archivedTo = (p) => {
  const h = Object.keys(ARCHIVED_PAGES).find((a) => under(p, a));
  return h ? ARCHIVED_PAGES[h] : null;
};

export const pathShown = (p) =>
  !archivedTo(p) && toolShown(toolOf(p)) && (showAll || !HIDDEN_PAGES.some((h) => under(p, h)));
