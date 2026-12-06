// Stacking Fixes for SF Crashes: SF's crash groups, the fixes mapped to them, each fix's cost per person hurt avoided,
// and fixes stacked in order of return, citywide or in a district or neighborhood, with a knowledge base of every fix.
//
// A listed draft. analysis/crash-profiles/fix-explorer.py --site writes site/data/fix-explorer/: page.html with what
// the first view draws inline, and beside it the side files each other view fetches when it opens (a fix's entry, a
// grouping, a place, a stack the reader edits), so a phone loads the first view alone. This module adds the draft
// title and the way back to the site, and publishes the side files beside the page.

import fs from "node:fs";
import nodePath from "node:path";
import { draftTitle } from "../directory.mjs";
import { EARLY_PREVIEW, EARLY_PREVIEW_CSS } from "../layout.mjs";

const TITLE = "Stacking Fixes for SF Crashes";
const DIR = nodePath.join(import.meta.dirname, "..", "..", "data", "fix-explorer");

export const path = "/transportation/fix-explorer";
export const file = "transportation/fix-explorer/index.html";
export const listing = { draft: true, listed: true, title: TITLE, line: "Which street safety fixes avoid the most injuries for the money, alone and stacked, citywide or by district or neighborhood.", parent: "section", order: 8, crumb: "Fix Explorer" };

const read = () => fs.readFileSync(nodePath.join(DIR, "page.html"), "utf8");
// The date the crash data was read, which the generator puts in the page's data as read_on.
export const dataUpdated = read().match(/"read_on":"(\d{4}-\d{2}-\d{2})"/)[1];

// A page reached without its trailing slash fetches its side files from the folder above, so add the slash first.
const SLASH = `<script>if (!/\\/$/.test(location.pathname)) history.replaceState(null, "", location.pathname + "/" + location.search + location.hash);</script>`;
// The way back to the site sits in the page's header bar, on a line of its own on a phone.
const CSS = `<style>
.sfw-crumb { font-size: 12px; color: var(--muted); white-space: nowrap; }
.sfw-crumb a { color: inherit; }
${EARLY_PREVIEW_CSS}
@media (max-width: 760px) { .sfw-crumb { order: 0; flex-basis: 100%; } header h1 { white-space: normal; } }
</style>`;

export function render() {
  let html = read();
  const put = (from, to) => {
    if (!html.includes(from)) throw new Error(`fix-explorer/page.html: no ${JSON.stringify(from.slice(0, 60))} to replace`);
    html = html.replace(from, () => to);
  };
  put(`<title>${TITLE}</title>`, `${SLASH}\n<title>${draftTitle(TITLE)} — SF Works</title>`);
  put("</head>", `${CSS}\n</head>`);
  put(`<h1>${TITLE}</h1>`, `<p class="sfw-crumb"><a href="/">SF Works</a> › <a href="/transportation">Mobility</a></p>\n  <h1>${TITLE} ${EARLY_PREVIEW}</h1>`);
  return html;
}

/** Every side file under site/data/fix-explorer/ but the page, published beside it as it is. */
export function pages() {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(nodePath.join(DIR, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (r !== "page.html") out.push({ path: `${path}/${r}`, file: `${path.slice(1)}/${r}`, html: fs.readFileSync(nodePath.join(DIR, r)), sitemap: false });
    }
  };
  walk("");
  return out;
}
