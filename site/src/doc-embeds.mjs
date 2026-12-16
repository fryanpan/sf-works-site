// The figure pages a board doc frames with `::scratch{block="<name>"}`, as
// files the site can publish.
//
// On the board, `::scratch{block="nhood-vmt"}` frames scratch/embeds/nhood-vmt/
// index.html, a page one of the embed generators writes (nhood-* from
// scripts/neighborhood-maps-embed.py, intro-* from tools/street-safety/intro-trends-embed.py).
// scratch/ is gitignored and never reaches the site, so the site keeps its own
// copy of each figure page here, data/embeds/<name>.html, refreshed from
// scratch/embeds by `npm run deploy-docs` (scripts/deploy-docs.mjs) before it
// builds. A copy is published only when a built page frames it
// (src/md-pages.mjs, pageAssets), at /embed/figures/<name>/, so a figure
// waiting here for an unpublished doc goes nowhere.
//
// Two figures have no copy here: the crowding map and the survey tree (RENDERED
// below) are drawn at each build from the data the site has then, since saved
// copies of them went stale.
//
// A map page carries the basemap setting its generator ran with. The build
// puts in the site's own (src/maplibre.mjs, BASEMAP), so the maps get the
// site's Google monochrome tiles wherever the site has its key, and no key is
// ever stored in these files.

import fs from "node:fs";
import nodePath from "node:path";
import { BASEMAP, GOOGLE_LOGO } from "./maplibre.mjs";
import { CREDIT_CSS, mapCredit } from "./data-credits.mjs";
import { liteEmbed } from "./convenience-lite.mjs";
import { crowdedTripsPage } from "./muni-crowded-trips.mjs";
import { treePage } from "./survey-tree.mjs";

export const EMBEDS = nodePath.join(import.meta.dirname, "..", "data", "embeds");

/** The address a figure is published at. */
export const embedPath = (name) => `/embed/figures/${name}`;

/** The figures the build draws itself, so their figures are always the site's current data's. */
const RENDERED = { "muni-crowded-trips": () => crowdedTripsPage(), "survey-tree": () => treePage() };

/** Whether the build draws this figure, so no saved copy of it is kept or refreshed. */
export const isRendered = (name) => Object.hasOwn(RENDERED, name);

/** The block names there are figure pages for. */
export const embedNames = () => [...new Set([
  ...Object.keys(RENDERED),
  ...(fs.existsSync(EMBEDS) ? fs.readdirSync(EMBEDS).filter((f) => f.endsWith(".html")).map((f) => f.slice(0, -5)) : []),
])].sort();

/** The saved maps that show their data's credit line (src/data-credits.mjs). */
const CREDITED = new Set(["side-street-traffic"]);

const BASEMAP_LITERAL = /\bBASEMAP = \{[^\n]*?\}(?=, GLYPHS = )/;
// The Google logo the map code draws over Google's tiles, written empty by a generator run without the key: put in
// with the basemap, or the page shows a broken image where Google's terms require the logo.
const LOGO_LITERAL = /\bLOGO = "(?:[^"\\]|\\.)*"(?=, GSTYLES = )/;

/**
 * One figure page's HTML, with the site's basemap in place of the one it was
 * written with. `dir` is where it is kept: data/embeds, or a folder page's own
 * embeds/ (src/page-versions.mjs), so a published version keeps its own copy.
 */
export function embedHTML(name, dir = EMBEDS) {
  if (dir === EMBEDS && isRendered(name)) return RENDERED[name]();
  let html = fs.readFileSync(nodePath.join(dir, `${name}.html`), "utf8");
  // the convenience figures carry the map's light data (src/convenience-lite.mjs): the site's speed budget
  if (name.startsWith("convenience-")) html = liteEmbed(html);
  // a saved copy's map code can't read the page's credit line, so it is put in by hand
  const ATTRIB = '<div class="maplibregl-ctrl-attrib-inner"></div>';
  if (CREDITED.has(name)) {
    if (!html.includes(ATTRIB)) throw new Error(`data/embeds/${name}.html: no credit line to add the data's to`);
    const line = `<div class="sf-data-credit">${mapCredit(name)}</div>`;
    html = html.replace(`'${ATTRIB}'`, () => JSON.stringify(ATTRIB + line).replace(/<\//g, "<\\/"));
    html = html.replace("</head>", () => `<style>${CREDIT_CSS}</style></head>`);
  }
  if (!BASEMAP_LITERAL.test(html)) return html;
  return html
    .replace(BASEMAP_LITERAL, () => `BASEMAP = ${JSON.stringify(BASEMAP)}`)
    .replace(LOGO_LITERAL, () => `LOGO = ${JSON.stringify(GOOGLE_LOGO)}`);
}
