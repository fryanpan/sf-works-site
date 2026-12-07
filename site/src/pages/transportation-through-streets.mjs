// People Hurt Walking or Biking on Streets That Have a Bigger Street Beside Them: every city street block sorted by
// one rule (a candidate through street unless a bigger street runs parallel within a quarter mile), with each person
// killed or severely injured walking or biking from 2021 to 2025 placed on the street they were on.
//
// A listed draft. The page is a self-contained map built in the research repo (its method is in the side panel);
// site/data/through-streets/page.html is that file as built, and this module adds the draft title and the site's
// header.

import fs from "node:fs";
import nodePath from "node:path";
import { draftTitle } from "../directory.mjs";
import { withSiteHeader } from "../travel-maps.mjs";

const TITLE = "People Hurt Walking or Biking on Streets That Have a Bigger Street Beside Them";
const PAGE = nodePath.join(import.meta.dirname, "..", "..", "data", "through-streets", "page.html");

export const path = "/transportation/through-streets";
export const file = "transportation/through-streets/index.html";
export const listing = { draft: true, listed: true, title: TITLE, line: "Who was hurt walking or biking on streets that have a bigger street within a quarter mile, 2021 to 2025.", parent: "section", order: 7, crumb: "Through Streets" };

// The newer of its two reads: crashes on 2026-11-20, streets on 2026-11-10 (the page's own footnote).
export const dataUpdated = "2026-11-20";

export function render() {
  let html = fs.readFileSync(PAGE, "utf8");
  const put = (from, to) => {
    if (!html.includes(from)) throw new Error(`through-streets/page.html: no ${JSON.stringify(from.slice(0, 60))} to replace`);
    html = html.replace(from, () => to);
  };
  put(`<title>${TITLE}</title>`, `<title>${draftTitle(TITLE)} — SF Works</title>`);
  // the site's header above the page (src/travel-maps.mjs); a page that scrolls, not a full-screen tool
  return withSiteHeader(html, { path, fill: false, where: "through-streets/page.html" });
}
