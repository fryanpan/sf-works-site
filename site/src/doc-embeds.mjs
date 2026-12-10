// The figure pages a board doc frames with `::scratch{block="<name>"}`, as
// files the site can publish.
//
// On the board, `::scratch{block="nhood-vmt"}` frames scratch/embeds/nhood-vmt/
// index.html, a page one of the embed generators writes (nhood-* from
// scripts/neighborhood-maps-embed.py, intro-* from scripts/intro-trends-embed.py).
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
import { BASEMAP } from "./maplibre.mjs";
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

const BASEMAP_LITERAL = /\bBASEMAP = \{[^\n]*?\}(?=, GLYPHS = )/;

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
  if (!BASEMAP_LITERAL.test(html)) return html;
  return html.replace(BASEMAP_LITERAL, `BASEMAP = ${JSON.stringify(BASEMAP)}`);
}
