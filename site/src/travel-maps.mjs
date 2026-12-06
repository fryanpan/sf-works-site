// What the two standalone travel maps share as site pages: the Walking and Biking Comfort Map
// (pages/transportation-comfort-map.mjs) and the Safe and Convenient Trips map
// (pages/transportation-convenience-map.mjs).
//
// Bryan, 2026-12-03: "release ... both the comfort score map and also ... the safety and convenience map as drafts
// onto the public site? I think they're good enough to go out." Each map is a whole HTML document written by its
// generator in tools/travel/ (comfort-map.py --site, convenience-map.py --html --site) into site/data/<map>/page.html,
// with its data files beside it. The page module fills the map head and the colour tokens here, at build time, so the
// published map draws on the same base map as every other map on the site, and adds the way back to
// the site and the trailing slash its relative data fetches need. Published as listed drafts (src/directory.mjs):
// "(Draft)" in their titles, and listed like published pages.

import fs from "node:fs";
import nodePath from "node:path";
import { MAP_HEAD } from "./maplibre.mjs";
import { EARLY_PREVIEW_CSS } from "./layout.mjs";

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
${EARLY_PREVIEW_CSS}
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
  // The map fills the page, so the mouse wheel zooms it (sfMap.create, maplibre.mjs).
  if (!/<\/head>\s*<body[\s>]/.test(html)) throw new Error(`${dir}/page.html: no <body> after </head>`);
  html = html.replace(/(<\/head>\s*<body)(?=[\s>])/, "$1 data-map-tool");
  for (const [from, to] of edits) put(from, to);
  // The generator's code comments cite the person who asked for each choice; the published page leaves them out.
  html = html.replace(/\/\*[\s\S]*?\*\//g, (c) => (PERSON.test(c) ? "" : c)).replace(/[ \t]*\/\/ [^\n]*/g, (c) => (PERSON.test(c) ? "" : c));
  if (PERSON.test(html)) throw new Error(`${dir}/page.html: a person's name is left after the comments were taken out`);
  // The way back to the site sits above the <h1>. No Draft tag here: the <h1> already ends "(Draft)" (draftTitle), and
  // saying it twice fails the tool guide's one-place-per-fact check.
  // A template whose <h1> sits away from its controls (the convenience map's, over its maps) marks the bar's place
  // with <!--crumb-->.
  const mark = html.indexOf("<!--crumb-->");
  const h1 = mark >= 0 ? mark : html.indexOf("<h1");
  if (h1 < 0) throw new Error(`${dir}/page.html: no <h1>`);
  const rest = mark >= 0 ? html.slice(mark + "<!--crumb-->".length) : html.slice(h1);
  return `${html.slice(0, h1)}<p class="sfw-crumb"><a href="/">SF Works</a> › <a href="/transportation">Mobility</a></p>\n      ${rest}`;
}

// ---- Each map's own About page ----------------------------------------------------------------------------------
//
// Bryan, 2026-12-05: "about this data pages that are split up to match each tool and page that needs one". Each map's
// generator writes its method into an "About this data" dialog in page.html. The site takes the dialog out of the map
// and publishes its text as the map's own page at <map>/about (pages/transportation-*-about.mjs), so the method is
// in one place and the map links to it.

const DIALOG = /<dialog id="about"[\s\S]*?<\/dialog>\n?/g;

/** The map page's HTML with its About dialog taken out; the build stops unless there is exactly one. */
export function dropDialog(dir, html) {
  const n = (html.match(DIALOG) || []).length;
  if (n !== 1) throw new Error(`${dir}/page.html: ${n} About dialogs, want 1`);
  return html.replace(DIALOG, "");
}

/** The dialog's text in a map's page.html, from just after `start` to just before `end` (each must be there). */
export function dialogText(dir, start, end) {
  const html = fs.readFileSync(nodePath.join(DATA, dir, "page.html"), "utf8");
  const d = html.match(DIALOG);
  if (!d || d.length !== 1) throw new Error(`${dir}/page.html: no single About dialog`);
  const i = d[0].indexOf(start), j = d[0].indexOf(end, i + start.length);
  if (i < 0 || j < 0) throw new Error(`${dir}/page.html: the About dialog has no ${JSON.stringify(i < 0 ? start : end)}`);
  return d[0].slice(i + start.length, j).trim();
}

const SMALL = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to"]);
const titleCase = (s) => s.replace(/[A-Za-z][\w']*/g, (w, at) => (at > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1)));

/**
 * Dialog text as page text: headings in Title Case, as on the site's other pages, and links that open in the same
 * tab, since a page isn't a dialog over a map.
 */
export function asPageText(html) {
  return html
    .replace(/<h2>([^<]*)<\/h2>/g, (_, t) => `<h2>${titleCase(t)}</h2>`)
    .replace(/ target="_blank" rel="noopener"/g, "");
}
