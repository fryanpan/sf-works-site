// Every file the site publishes, rendered from the page modules in src/pages.
//
// Astro builds the site (astro.config.mjs). It asks this module for the list
// of files and their bytes through one catch-all endpoint,
// astro/pages/[...file].ts, so the page modules keep rendering their own HTML
// exactly as they did under the old hand-written build. A real Astro page
// (.astro or .md under astro/pages/) sits beside the catch-all and wins over it
// for its own address.
//
// A page module exports `file` (where it lands in dist), `path` (its address)
// and `render()`. Data comes from JSON under data/, written by the collectors
// in this repo, so a build never reaches the network and never reaches outside
// this tree. The page metadata schema the board's editor shares is
// content/.workspaces/doc-metadata.schema.json (src/md-pages.mjs). Every module in
// src/pages is picked up; there is no list to keep.
//
// `astro build` loads this file through Node itself, not bundled by Vite (the
// endpoint imports it with @vite-ignore), so the page modules'
// import.meta.dirname and process.env mean what they always meant. `astro dev`
// loads it through Vite's module runner (scripts/dev-render.mjs), which gives
// them the same values and lets an edit drop the loaded copy.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ORIGIN } from "../src/layout.mjs";
import { pathShown, archivedTo } from "../src/features.mjs";
import { redirectPage } from "../src/redirect.mjs";
import { fillDirectory, fillCrumbs, draftTitle } from "../src/directory.mjs";
import { mdPageFiles, mdPages, mdListings, recentChanges, RECENT_MARK } from "../src/md-pages.mjs";
import { EMBEDS, embedHTML, isRendered } from "../src/doc-embeds.mjs";
import { familyInThread } from "./lib/page-family.mjs";
import { resolveDate, checkDates, fillDates, sourceFiles, gitDate, readFallback } from "../src/page-dates.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const PAGES = path.join(ROOT, "src", "pages");

// SITE_BASE_PATH serves the whole site under a path prefix ("/x/y", no
// trailing slash) for a host that proxies it there, such as the board's
// resource frame. Every root-relative href, src, action, content and CSS url()
// in the rendered HTML gets the prefix; absolute URLs, fragments and
// protocol-relative forms do not. Unset, the output is byte-identical to a
// build with no prefix. Production at sf-works.org never sets it.
export const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
const ROOT_URL = /((?:href|src|action|content|poster)=")\/(?!\/)/g;
const CSS_URL = /url\((["']?)\/(?!\/)/g;
// A redirect page's <meta http-equiv="refresh" content="0; url=/..."> too.
const REFRESH_URL = /(content="\d+;\s*url=)\/(?!\/)/g;
export const withBase = (html) =>
  BASE ? html.replace(ROOT_URL, `$1${BASE}/`).replace(CSS_URL, `url($1${BASE}/`).replace(REFRESH_URL, `$1${BASE}/`) : html;

// The maps' geometry and the mile basis, checked before anything is written:
// a bad shape, a project map missing its blocks (scripts/check-geometry.mjs)
// or a page on a different mile basis (scripts/check-mile-basis.mjs) stops the
// build. Returns the error lines; empty means pass.
export async function checkSite() {
  const { checkGeometry } = await import("./check-geometry.mjs");
  const { checkMileBasis } = await import("./check-mile-basis.mjs");
  return [...checkGeometry(), ...checkMileBasis()];
}

let rendered = null;

// [{file, body}] in write order, where `file` is the path under dist/ and
// `body` a string or a Buffer. Rendered once per process.
export function siteFiles() {
  rendered ??= render();
  return rendered;
}

// The page modules' file names, sorted, so every page is found with no list
// to keep.
function moduleNames() {
  const modules = fs
    .readdirSync(PAGES)
    .filter((f) => f.endsWith(".mjs"))
    .sort();
  if (modules.length === 0) throw new Error("build: no pages under src/pages");
  return modules;
}

async function loadModule(name) {
  const mod = await import(/* @vite-ignore */ pathToFileURL(path.join(PAGES, name)).href);
  if (!mod.file || !mod.path || typeof mod.render !== "function") {
    throw new Error(`build: ${name} must export \`file\`, \`path\` and \`render()\``);
  }
  return mod;
}

// The listed pages this build shows, as [{path, title, line, parent?, order?, views?}], from each page
// module's `listing` export (src/directory.mjs). A page hidden on this build
// (src/features.mjs) is left out, so no list links to a page that isn't there.
// Each carries `date`, the date its lists show beside it (src/page-dates.mjs): when its data was read, or its
// source files' last commit. A listed page with no date stops the build.
const dates = new Map(); // a page's date, asked of git once a process
function listingsOf(mods) {
  const names = moduleNames();
  const dateOf = (m, name) => {
    if (!dates.has(m.path)) dates.set(m.path, resolveDate({ path: m.path, dataUpdated: m.dataUpdated, dataLabel: m.dataLabel, files: sourceFiles(name, m) }));
    return dates.get(m.path);
  };
  const listed = mods
    .map((m, i) => [m, names[i]])
    .filter(([m]) => m.listing && !m.redirect && !m.asset && pathShown(m.path))
    .map(([m, name]) => ({ ...m.listing, title: listingTitle(m.listing), path: m.path, line: m.listing.line || "", date: dateOf(m, name) }));
  // The markdown pages marked `listed: true` (src/md-pages.mjs). One with no listed page above its address is a
  // top item of its section, as a page module sets with `parent: "section"`.
  const md = mdListings();
  const all = [...listed, ...md];
  for (const e of md) if (!all.some((x) => x !== e && e.path.startsWith(`${x.path}/`))) e.parent = "section";
  checkDates(all);
  return all;
}
// A page module's code, from site/, for dating its last change of function: the module and the local
// modules it imports directly, leaving out any that more than SHARED page modules import (layout, the
// directory, chart helpers), whose edits would date every page at once. Data files are never code, so a
// data refresh doesn't date a dashboard.
const SHARED = 3;
const importsOf = (name) => {
  const src = fs.readFileSync(path.join(PAGES, name), "utf8");
  return [...src.matchAll(/from\s+["'](\.\.?\/[^"']+\.m?js)["']/g)]
    .map((m) => path.relative(ROOT, path.resolve(PAGES, m[1])))
    .filter((f) => f.startsWith("src" + path.sep) && fs.existsSync(path.join(ROOT, f)));
};
function codeFiles(names) {
  const imports = new Map(names.map((n) => [n, importsOf(n)]));
  const uses = new Map();
  for (const list of imports.values()) for (const f of list) uses.set(f, (uses.get(f) || 0) + 1);
  return (name) => [`src/pages/${name}`, ...imports.get(name).filter((f) => uses.get(f) <= SHARED)];
}
// The listed pages Recent Changes shows beside the markdown pages, each dated by its code's last commit.
// A draft listing stays off the front page, as it stays off every list outside its own section; a listed draft
// (`listed: true` beside `draft: true`, src/directory.mjs) is shown, with "(Draft)" after its title.
const listingTitle = (l) => (l.draft && l.listed ? draftTitle(l.title) : l.title);
let recentExtra = null;
function recentOf(mods) {
  if (recentExtra) return recentExtra;
  const names = moduleNames();
  const filesOf = codeFiles(names);
  const fallback = readFallback();
  recentExtra = mods
    .map((m, i) => [m, names[i]])
    .filter(([m]) => m.listing && (!m.listing.draft || m.listing.listed) && !m.redirect && !m.asset && pathShown(m.path))
    .map(([m, name]) => ({ path: m.path, title: listingTitle(m.listing), summary: m.listing.line || "", updated: gitDate(filesOf(name)) || fallback[m.path] || "" }));
  return recentExtra;
}
const withRecentChanges = (html, mods) => (html.includes(RECENT_MARK) ? html.replace(RECENT_MARK, recentChanges(mdPages(), undefined, recentOf(mods))) : html);

async function allModules() {
  const mods = [];
  for (const name of moduleNames()) mods.push(await loadModule(name));
  return mods;
}
// The redirect page left at an archived page's address (src/features.mjs ARCHIVED_PAGES).
const archivedPage = (p) => redirectPage(archivedTo(p), "the SF Works front page");

// A page as published: its list of the pages under it, its breadcrumb and the dates of the pages it lists
// filled in, then the base path.
let currentMods = [];
// The board frames staging in a sandbox with no origin, and serves every page "frame-ancestors 'self'", so a figure
// framed inside a staging page is refused: the survey chart was a blank box (Bryan, 2026-12-11). Under a base path
// each figure is written into its frame instead, with the address it would have read put in.
export const inlineFrames = (html, base = BASE) =>
  base ? html.replace(/(<iframe class="md-embed[^"]*") src="[^"]*\/embed\/figures\/([\w-]+)\/\?block=[\w-]+"/g, (all, head, name) => {
    if (!isRendered(name) && !fs.existsSync(path.join(EMBEDS, `${name}.html`))) return all;   // a drawn figure has no saved copy
    const page = withBase(embedHTML(name)).replace(/\blocation\.search\b/g, `"?block=${name}&cw-frame=1"`).replace(/\bhistory\.replaceState\(/g, "(function () {})(");
    return `${head} srcdoc="${page.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`;
  }) : html;
// The comfort story's map, written into its page for the same reason, as JSON its glue reads (src/safety-map/flow-story.mjs);
// the map asks that page for its data, since a frame with no origin can't fetch it.
const FRAME_FETCH = `<script>(function () { var real = window.fetch; window.fetch = function (u, o) {
  var at = new URL(typeof u === "string" ? u : u.url, document.baseURI);
  if (at.host !== new URL(document.baseURI).host) return real.call(window, u, o);
  return new Promise(function (res) { var ch = new MessageChannel(); ch.port1.onmessage = function (e) { ch.port1.close(); res(new Response(e.data.body, { status: e.data.status })); }; window.parent.postMessage({ type: "sfworks:fetch", url: at.href }, "*", [ch.port2]); });
}; })();</script>`;
export function inlineStory(html, base = BASE) {
  if (!base || !html.includes('data-story="comfort"')) return html;
  const map = currentMods.find((m) => m.path === "/transportation/comfort-map");
  if (!map) return html;
  const page = withBase(map.render()).replace(/<head>/, () => `<head><base href="${base}/transportation/comfort-map/">${FRAME_FETCH}`)
    .replace(/\blocation\.search\b/g, '"?story&flow&cw-frame=1"').replace(/\bhistory\.replaceState\(/g, "(function () {})(");
  return html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => `<script type="application/json" data-frame-page="comfort">${JSON.stringify(page).replace(/</g, "\\u003c")}</script>\n</body>`);
}
const finish = (html, pagePath, listed) => inlineStory(inlineFrames(withBase(fillDates(fillCrumbs(fillDirectory(withRecentChanges(html, currentMods), pagePath, listed), listed), listed))));

// The dev server's one-page render (scripts/dev-render.mjs): the file under
// dist/ that `file` names, rendered exactly as the build renders it, or null.
// Only the module that owns it renders. A module's own page is found from its
// `file` export without rendering anything; a family page (`pages()`) costs
// that one family's render. The sitemap renders everything, since it lists everything.
//
// Memory: the families hold big pages (each Street Safety view and embed inlines the map's data), and keeping every
// family's HTML took the dev server to its 3 GB heap cap within the hour, and the laptop's disk down to 20 GB free
// in swap (2026-12-14). So a markdown page, which no family renders, is found before any family is built; a family
// keeps only the list of its file names once rendered; and only the family that served the last hit keeps its HTML.
// tests/dev-render-memory-test.mjs checks it.
const familyFiles = new Map();
let lastFamily = null;
const mdAssets = new Map(); // the images and figure pages of the markdown pages drawn so far, by file
export const devRenderStats = { familiesRendered: 0, familiesHeld: () => (lastFamily ? 1 : 0) };
function familyPages(name, mod) {
  if (lastFamily?.name === name) return lastFamily.pages;
  devRenderStats.familiesRendered++;
  const pages = mod.pages();
  familyFiles.set(name, new Set(pages.map((x) => x.file)));
  return pages;
}
export async function renderFile(file) {
  if (file === "sitemap.xml" || file === "robots.txt") {
    return (await siteFiles()).find((f) => f.file === file) ?? null;
  }
  const all = await allModules();
  currentMods = all;
  const listed = listingsOf(all);
  if (file === "404.html") {
    return { file, body: finish((await loadModule("home.mjs")).render(), "/", listed) };
  }
  const mods = [];
  for (const [i, name] of moduleNames().entries()) {
    const mod = all[i];
    if (!pathShown(mod.path)) {
      if (mod.file === file && archivedTo(mod.path)) return { file, body: withBase(archivedPage(mod.path)) };
      continue;
    }
    if (mod.file === file) return { file, body: finish(mod.render(), mod.path, listed) };
    if (typeof mod.pages === "function") mods.push([name, mod]);
  }
  // A module that can name one of its pages (pageFor, the Muni line pages) renders just that one: building a whole family
  // to serve one file took the first line page after each edit some 13 s (Bryan, 2026-12-08: "It takes a really long
  // time to open up a single line").
  for (const [, mod] of mods) {
    const p = typeof mod.pageFor === "function" ? mod.pageFor(file) : null;
    if (p) return { file, body: Buffer.isBuffer(p.html) ? p.html : finish(p.html, p.path, listed) };
  }
  // A markdown page or its revision history, rendered alone (the build renders the same page the same way).
  const own = mdPages().find((p) => p.file === file || (p.versions?.length && `${p.file.replace(/index\.html$/, "")}v/index.html` === file));
  if (own) {
    const drawn = mdPageFiles([own], {});
    for (const x of drawn) if (Buffer.isBuffer(x.html)) mdAssets.set(x.file, x);
    const hit = drawn.find((x) => x.file === file);
    if (hit) return { file, body: Buffer.isBuffer(hit.html) ? hit.html : finish(hit.html, hit.path, listed) };
  }
  // An image or figure page of a markdown page already drawn. No family renders one, and looking for it there first
  // built every family: about 40 seconds before a white paper page's first image, and past a browser test's 30-second
  // page load on a busy machine.
  if (mdAssets.has(file)) return { file, body: mdAssets.get(file).html };
  // The family at the nearest address above the file first: it nearly always owns the file, and any family tried before
  // it is built for nothing (the Street Safety map's data waited 27 seconds on the families before it in the list).
  const above = (mod) => (file.startsWith(`${mod.path.slice(1)}/`) ? mod.path.length : 0);
  mods.sort((a, b) => above(b[1]) - above(a[1]));
  for (const [name, mod] of mods) {
    if (familyFiles.has(name) && !familyFiles.get(name).has(file)) continue;
    const pages = familyPages(name, mod);
    const p = pages.find((x) => x.file === file);
    if (p) {
      lastFamily = { name, pages };
      return { file, body: Buffer.isBuffer(p.html) ? p.html : finish(p.html, p.path, listed) };
    }
  }
  const md = mdPageFiles().find((x) => x.file === file);
  if (md) return { file, body: Buffer.isBuffer(md.html) ? md.html : finish(md.html, md.path, listed) };
  return null;
}

// The page modules with the most drawing to do, whose pages() runs in a thread of its own from the start of the build
// (the Muni lines' charts were a third of it). Such a module's pages() may use only its own imports and data, as any
// page module's does; the list of pages under it, the crumbs and the dates are filled in here, as for every page.
// Each is given with the number of threads that share it, by pages(part, of). The markdown pages have a thread too.
export const OWN_THREAD = { "transportation-muni-line.mjs": 2, "transportation-projects.mjs": 1 };
const inThreads = (name, of) =>
  Promise.all(Array.from({ length: of }, (_, part) => familyInThread(pathToFileURL(path.join(PAGES, name)).href, { args: [part, of] }))).then((parts) => parts.flat());

async function render() {
  const modules = moduleNames();
  const ahead = new Map(Object.entries(OWN_THREAD).map(([name, of]) => [name, inThreads(name, of)]));
  for (const p of ahead.values()) p.catch(() => {}); // awaited below, where a failure stops the build
  const markdown = familyInThread(pathToFileURL(path.join(ROOT, "src", "md-pages.mjs")).href, { fn: "mdPageFiles" });

  const files = [];
  const paths = [];
  // A family drawn in threads is waited for only after every other page is drawn, then put in its own place in the order.
  const drawn = (mod, pages) => {
    for (const p of pages) {
      files.push({ file: p.file, body: Buffer.isBuffer(p.html) ? p.html : finish(p.html, p.path, listed) });
      if (p.sitemap !== false && mod.sitemap !== false) paths.push(p.path);
    }
  };
  const waiting = [];

  const all = await allModules();
  currentMods = all;
  const listed = listingsOf(all);

  for (const [i, mod] of all.entries()) {
    // A tool not yet released (src/features.mjs) is not built at all, so none
    // of its pages can be reached, linked or listed.
    if (!pathShown(mod.path)) {
      // An archived page leaves a redirect page at its address, so old links land somewhere.
      if (archivedTo(mod.path)) {
        console.log(`  ${mod.file}  archived, redirects to ${archivedTo(mod.path)}`);
        files.push({ file: mod.file, body: withBase(archivedPage(mod.path)) });
      } else console.log(`  ${mod.file}  hidden`);
      continue;
    }
    // A module that exports `redirect` renders a page that only sends the
    // reader on, so it stays out of the sitemap: the address it points at is
    // already there.
    // A draft (`sitemap = false`, as the Muni dashboard's pages export) is published but kept out too.
    if (!mod.redirect && !mod.asset && mod.sitemap !== false) paths.push(mod.path);
    files.push({ file: mod.file, body: finish(mod.render(), mod.path, listed) });

    // A module may also render a family of pages — one per project, say — by
    // exporting `pages()`, which returns `{path, file, html}` for each. They
    // are published and listed in the sitemap like any other page, except one
    // marked `sitemap: false` (an old address kept only so its links still
    // land). A Buffer is a file published as it is, such as a photo a page
    // loads lazily rather than inlining (the bike overview's explorer cards).
    if (typeof mod.pages === "function") {
      const inThread = ahead.get(modules[i]);
      if (inThread) waiting.push({ mod, inThread, file: files.length, path: paths.length });
      else drawn(mod, mod.pages());
    }
  }
  // The last first, so each family's place in the order still holds.
  for (const w of waiting.reverse()) {
    const after = files.splice(w.file), pathsAfter = paths.splice(w.path);
    drawn(w.mod, await w.inThread);
    for (const f of after) files.push(f);
    for (const p of pathsAfter) paths.push(p);
  }

  // The markdown pages under content/ (src/md-pages.mjs): a page with front
  // matter is published at its own address, drafts only where hidden pages
  // are shown, with the figure pages and images it uses. Their front matter is checked here, so a bad page stops the build.
  for (const p of await markdown) {
    // A Buffer is a figure page or image a page uses (src/md-pages.mjs),
    // published as it is and kept out of the sitemap.
    files.push({ file: p.file, body: Buffer.isBuffer(p.html) ? p.html : finish(p.html, p.path, listed) });
    if (p.sitemap) paths.push(p.path);
  }

  // A sitemap and a robots.txt, built from the pages that actually rendered,
  // so neither can list a page that no longer exists. Staging serves the same
  // files; the worker adds X-Robots-Tag: noindex there, which is what keeps it
  // unindexed.
  //
  // No <lastmod>: the only date available here is the build date, and a
  // rebuild that changed nothing would claim every page had changed. Each page
  // already carries the dates its figures were read, which is the honest version.
  files.push({
    file: "sitemap.xml",
    body: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${ORIGIN}${p}</loc></url>`).join("\n")}
</urlset>
`,
  });
  files.push({
    file: "robots.txt",
    body: `User-agent: *
Allow: /

Sitemap: ${ORIGIN}/sitemap.xml
`,
  });
  // A 404 that keeps the reader on the site rather than dropping them.
  files.push({
    file: "404.html",
    body: finish((await import(/* @vite-ignore */ pathToFileURL(path.join(PAGES, "home.mjs")).href)).render(), "/", listed),
  });

  const seen = new Set();
  for (const { file } of files) {
    if (seen.has(file)) throw new Error(`build: two pages write ${file}`);
    seen.add(file);
  }
  console.log(`build: ${modules.length} page modules, ${files.length} files${BASE ? ` under ${BASE}` : ""}`);
  return files;
}
