// Every published article in one list, opened from "Articles" in the front page's header.
//
// Bryan, 2026-12-23: "the BRP article is no longer discoverable from the front page. Can we add back in a way to get to
// all articles?" The front page shows four recent ones, so this page holds the rest. The list is set here by hand, newest
// first. A page with no publishing date on record gives the day its words last changed a lot, as `updated`. tests/articles-test.mjs fails when a published post, comment, survey report or white paper page isn't on it.

import { page } from "../layout.mjs";
import { esc } from "../html.mjs";
import { mdPages } from "../md-pages.mjs";
import { shortDate } from "../page-dates.mjs";
import { pathShown } from "../features.mjs";

// Under /transportation, the only topic the site publishes (tests/unpublished-pages-test.mjs).
export const path = "/transportation/articles";
export const file = "transportation/articles/index.html";

const W = "/transportation/safer-streets-whitepaper";

/** Part 1's own pages, in the order the paper reads them. Only pages with a place in that order, so its appendices stay off. */
export const partOne = () => mdPages().filter((p) => p.path.startsWith(`${W}/part-1/`) && p.status !== "draft" && !p.version && Number.isFinite(Number(p.front.order ?? NaN)))
  .sort((a, b) => a.front.order - b.front.order).map((p) => ({ href: `${p.path.replace(/\/$/, "")}/`, title: p.front.title }));

export const ARTICLES = [
  { href: `${W}/`, title: "Safer Streets Using a Community-wide Approach", date: "2026-12-10",
    line: "Why San Francisco's street safety process has failed, and what to do instead. A white paper in parts.", parts: true },
  { href: "/transportation/what-people-want/", title: "Survey Results on What People Want", date: "2026-12-10", updated: true,
    line: "What San Franciscans say they need to get around, from surveys and neighborhood plans." },
  { href: "/comments/2026-11-17-street-safety-public-comment/", title: "Public Comment on the Street Safety Initiative", date: "2026-11-16",
    line: "Written comment to the County Transportation Authority Board for its November 17 meeting." },
  { href: "/transportation/bike/", title: "SF's Biking and Rolling Plan: Will It Ever Get Built?", date: "2026-10-08",
    line: "How much of the plan we've built so far, and how the city could build it faster." },
];

const CSS = `<style>
.arts { list-style: none; margin: 18px 0 0; padding: 0; max-width: 44rem; }
.arts > li { padding: 16px 0; border-top: 1px solid var(--rule); }
.arts h2 { font-size: 1.2rem; line-height: 1.3; margin: 0; letter-spacing: normal; }
.arts p { margin: 4px 0 0; }
.arts .when { font-size: 0.85rem; color: var(--muted); }
.arts ol { margin: 8px 0 0; padding-left: 1.4rem; }
.arts ol a { display: block; padding: 5px 0; }
</style>`;

const row = (a) => `<li><h2><a href="${a.href}">${esc(a.title)}</a></h2><p>${esc(a.line)}</p>${a.parts ? `<ol aria-label="Part 1">${partOne().map((p) => `<li><a href="${p.href}">${esc(p.title)}</a></li>`).join("")}</ol>` : ""}<p class="when">${a.updated ? "Updated" : "Published"} <time datetime="${a.date}">${shortDate(a.date)}</time></p></li>`;

export function render() {
  return page({
    title: "All Articles",
    description: "Every article on SF Works, newest first.",
    path,
    directory: false,
    body: `${CSS}
<h1>All Articles</h1>
<ul class="arts">
${ARTICLES.filter((a) => pathShown(a.href)).map(row).join("\n")}
</ul>`,
  });
}
