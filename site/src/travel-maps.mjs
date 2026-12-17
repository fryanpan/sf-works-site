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
import { mapCreditScript } from "./data-credits.mjs";
import { EARLY_PREVIEW_CSS, FONTS, MASTHEAD_CSS, licenseLine, masthead, siteScripts } from "./layout.mjs";
import { GITHUB_LINK_CSS } from "./github-link.mjs";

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

// The site's own header, the one every page carries (layout.mjs masthead()): the breadcrumb with this page's step,
// Share and Feedback. Bryan, 2026-12-06: "swap it for the real site's breadcrumbs and real site's layout so that I see
// what it will look like when we deploy for real." A full-screen tool (data-site-tool="fill") is one screen on a
// laptop, the header and under it the tool filling the rest; on a phone the header sits above the tool and scrolls
// away with it. The tool's own Share button goes, since the header's copies the same address. A story frames a map
// with ?story=1 and shows no header.
const CSS = `<style>
${MASTHEAD_CSS}
body[data-site-tool] > header.masthead { height: auto; margin: 0; padding: 8px 16px; gap: 16px; border-bottom: 1px solid var(--rule, #dfe3e9); font-family: "Public Sans", ui-sans-serif, system-ui, sans-serif; color: var(--ink, #15181c); }
body[data-site-tool] > header.masthead a { color: inherit; }
/* the site\'s colour tokens, for a page whose own :root lacks them */
body[data-site-tool] .share-btn { background: var(--raised, #f4f6f8); border-color: var(--rule, #dfe3e9); }
body[data-site-tool] .share-pop, body[data-site-tool] .share-pop code { border-color: var(--rule, #dfe3e9); }
body[data-site-tool] .share-pop code { background: var(--raised, #f4f6f8); }
body[data-site-tool] #share { display: none; }
/* The license line: a map keeps it beside its About link (mapPage), any other page at its foot. */
body[data-site-tool] .site-license { margin: 10px 0 0; font-size: 11px; line-height: 1.4; color: var(--muted, #59626f); }
body[data-site-tool] .site-license a:not(.gh-link) { color: inherit; }
/* the license line's link to our code, the standard Open in GitHub button (src/github-link.mjs) */
${GITHUB_LINK_CSS}
body[data-site-tool] > .site-license { margin: 0; padding: 6px 16px; }
html.story .masthead, html.cm-story .masthead, html.story .site-license, html.cm-story .site-license { display: none; }
@media (min-width: 761px) {
  body[data-site-tool="fill"] { display: flex; flex-direction: column; height: 100vh; height: 100dvh; }
  body[data-site-tool="fill"] > header { flex: none; }
  body[data-site-tool="fill"] > .app, body[data-site-tool="fill"] > main { flex: 1 1 auto; min-height: 0; height: auto; }
  body[data-site-tool="fill"] > .app:not(.detail) { grid-template-rows: minmax(0, 1fr); }
}
/* An upright tablet's grid of small maps stacks the controls over the maps and scrolls as a page (the convenience
   map's own portrait rule), so there the tool takes its content's height rather than the screen's: squeezed to one
   screen, the side column ran its controls under the grid's title. */
@media (min-width: 761px) and (max-width: 1100px) and (orientation: portrait) {
  body[data-site-tool="fill"]:has(> .app.multi) { display: block; height: auto; }
  body[data-site-tool="fill"] > .app.multi { grid-template-rows: auto auto; height: auto; min-height: 0; }
}
</style>`;

/**
 * A page the site publishes as its generator wrote it (a whole HTML document), with the site's header at the top of
 * its body and the site's scripts at the end, as layout.mjs page() gives every other page. `fill` for a tool that
 * fills the screen under the header; `license: false` for one that carries licenseLine() in its own panel.
 */
export function withSiteHeader(html, { path, fill = true, license = true, where = path }) {
  const mh = masthead({ path });
  const put = (re, to) => {
    if (!re.test(html)) throw new Error(`${where}: no ${re} to put the site header by`);
    html = html.replace(re, to);
  };
  put(/<\/head>/, () => `${html.includes(FONTS) ? "" : `<link rel="stylesheet" href="${FONTS}">`}${mh.head}\n${CSS}\n</head>`);
  put(/(<\/head>\s*<body)([\s>])/, (_, b, c) => `${b} data-site-tool="${fill ? "fill" : "page"}"${c}`);
  put(/(<body data-site-tool[^>]*>)/, (b) => `${b}\n${mh.html}`);
  put(/<\/body>(?![\s\S]*<\/body>)/, () => `${license ? `${licenseLine()}\n` : ""}${mh.scripts}\n${siteScripts()}\n</body>`);
  return html;
}

// A page reached without its trailing slash fetches its data files from the folder above, so add the slash first.
const SLASH = `<script>if (!/\\/$/.test(location.pathname)) history.replaceState(null, "", location.pathname + "/" + location.search + location.hash);</script>`;

/**
 * A map's page from its generator's template: the map head and colour tokens filled, then each [from, to] in `edits`
 * applied once (each must match, so a template change that moves one stops the build rather than dropping it), then
 * the site's header at the top of the body.
 */
export function mapPage(dir, { edits = [], fill = {}, path = `/transportation/${dir}` }) {
  let html = fs.readFileSync(nodePath.join(DATA, dir, "page.html"), "utf8");
  const put = (from, to) => {
    if (!html.includes(from)) throw new Error(`${dir}/page.html: no ${JSON.stringify(from.slice(0, 60))} to replace`);
    html = html.replace(from, () => to);
  };
  put("__MAP_HEAD__", `${SLASH}\n${MAP_HEAD}\n${mapCreditScript(dir)}`);
  put("__ROOT_TOKENS__", ROOT_TOKENS);
  for (const [k, v] of Object.entries(fill)) put(k, v);
  put("</head>", `<style>${EARLY_PREVIEW_CSS}</style>\n</head>`);
  // The map fills the page, so the mouse wheel zooms it (sfMap.create, maplibre.mjs).
  if (!/<\/head>\s*<body[\s>]/.test(html)) throw new Error(`${dir}/page.html: no <body> after </head>`);
  html = html.replace(/(<\/head>\s*<body)(?=[\s>])/, "$1 data-map-tool");
  for (const [from, to] of edits) put(from, to);
  // The generator's code comments cite the person who asked for each choice; the published page leaves them out.
  html = html.replace(/\/\*[\s\S]*?\*\//g, (c) => (PERSON.test(c) ? "" : c)).replace(/[ \t]*\/\/ [^\n]*/g, (c) => (PERSON.test(c) ? "" : c));
  if (PERSON.test(html)) throw new Error(`${dir}/page.html: a person's name is left after the comments were taken out`);
  if (!html.includes(licenseLine())) throw new Error(`${dir}/page.html: no license line beside the About link`);
  return withSiteHeader(html.replace("<!--crumb-->", ""), { path, license: false, where: `${dir}/page.html` });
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
