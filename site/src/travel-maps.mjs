// What the two standalone travel maps share as site pages: the Walking and Biking Comfort Map
// (pages/transportation-comfort-map.mjs) and the Safe and Convenient Trips map
// (pages/transportation-convenience-map.mjs).
//
// Bryan, 2026-12-03: "release ... both the comfort score map and also ... the safety and convenience map as drafts
// onto the public site? I think they're good enough to go out." Each map is a whole HTML document written by its
// generator in tools/travel/ (comfort-map.py --site, convenience-map.py --html --site) into site/data/<map>/page.html,
// with its data files beside it. The page module fills the map head and the colour tokens here, at build time, so the
// published map draws on the same base map as every other map on the site, and adds the Draft tag, the way back to
// the site and the trailing slash its relative data fetches need. Published as listed drafts (src/directory.mjs):
// marked Draft, with "(Draft)" in their titles, and listed like published pages.

import fs from "node:fs";
import nodePath from "node:path";
import { MAP_HEAD } from "./maplibre.mjs";

const SRC = import.meta.dirname;
export const DATA = nodePath.join(SRC, "..", "data");

// The :root colour tokens of the site's stylesheet, which the maps' own CSS reads (--ink, --seq-1 and so on).
const ROOT_TOKENS = fs.readFileSync(nodePath.join(SRC, "layout.mjs"), "utf8").match(/:root\s*\{[^}]*\}/)[0];

export const readJSON = (...p) => JSON.parse(fs.readFileSync(nodePath.join(DATA, ...p), "utf8"));

// The map's data files under site/data/<dir>, as files published beside its page: every .json, subfolders included.
export function dataFiles(dir, path) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(nodePath.join(DATA, dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.name.endsWith(".json")) out.push({ path: `${path}/${r}`, file: `${path.slice(1)}/${r}`, html: fs.readFileSync(nodePath.join(DATA, dir, r)), sitemap: false });
    }
  };
  walk("");
  return out;
}

const PERSON = /\bBryan\b/;

// The bar above the map's title: the way back to the site and its section.
const CSS = `<style>
.sfw-crumb { font-size: 12px; color: var(--muted); margin: 0 0 6px; }
.sfw-crumb a { color: inherit; }
.sfw-draft { display: inline-block; vertical-align: middle; font: 600 11px/1 "Public Sans", system-ui, sans-serif; letter-spacing: 0.02em;
  color: var(--grey-dark); border: 1px solid var(--grey-dark); border-radius: 4px; padding: 3px 6px; margin-left: 6px; margin-left: 4px; }
</style>`;
// A page reached without its trailing slash fetches its data files from the folder above, so add the slash first.
const SLASH = `<script>if (!/\\/$/.test(location.pathname)) history.replaceState(null, "", location.pathname + "/" + location.search + location.hash);</script>`;

/**
 * A map's page from its generator's template: the map head and colour tokens filled, then each [from, to] in `edits`
 * applied once (each must match, so a template change that moves one stops the build rather than dropping it), then
 * the site bar with the Draft tag before the first <h1>.
 */
export function mapPage(dir, { edits = [], fill = {} }) {
  let html = fs.readFileSync(nodePath.join(DATA, dir, "page.html"), "utf8");
  const put = (from, to) => {
    if (!html.includes(from)) throw new Error(`${dir}/page.html: no ${JSON.stringify(from.slice(0, 60))} to replace`);
    html = html.replace(from, () => to);
  };
  put("__MAP_HEAD__", `${SLASH}\n${MAP_HEAD}`);
  put("__ROOT_TOKENS__", ROOT_TOKENS);
  for (const [k, v] of Object.entries(fill)) put(k, v);
  put("</head>", `${CSS}\n</head>`);
  for (const [from, to] of edits) put(from, to);
  // The generator's code comments cite the person who asked for each choice; the published page leaves them out.
  html = html.replace(/\/\*[\s\S]*?\*\//g, (c) => (PERSON.test(c) ? "" : c)).replace(/[ \t]*\/\/ [^\n]*/g, (c) => (PERSON.test(c) ? "" : c));
  if (PERSON.test(html)) throw new Error(`${dir}/page.html: a person's name is left after the comments were taken out`);
  // The Draft tag sits on the site bar, not in the <h1>, whose text the convenience map rewrites as the view changes.
  const h1 = html.indexOf("<h1");
  if (h1 < 0) throw new Error(`${dir}/page.html: no <h1>`);
  return `${html.slice(0, h1)}<p class="sfw-crumb"><a href="/">SF Works</a> › <a href="/transportation">Mobility</a> <span class="sfw-draft">Draft</span></p>\n      ${html.slice(h1)}`;
}
