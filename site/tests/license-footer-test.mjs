#!/usr/bin/env node
// Every built page says what may be reused, and every link a shared component makes to a full tool has a Code link
// beside it, as does an article's first text link to each tool.
//
//   npm run build && node tests/license-footer-test.mjs [dist]
//
// Bryan, 2026-12-10, the footer's words: "Pages and charts free to reuse or remix with credit under CC BY 4.0 and code
// is free to use under MIT license".
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { REPO, TOOL_FOLDERS, STORY_TOOLS, FRAME_TOOLS, toolAt, codeHref, codeLink, withCodeLinks } from "../src/tool-code.mjs";
import { githubLink } from "../src/github-link.mjs";

const SITE = path.resolve(import.meta.dirname, "..");
const ROOT = path.resolve(SITE, "..");
const DIST = path.resolve(process.argv[2] ?? path.join(SITE, "dist"));

const WORDS = "Pages and charts free to reuse or remix with credit under CC BY 4.0 and code is free to use under MIT license";
const LINKS = [["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"], ["MIT license", `${REPO}/blob/main/LICENSE`]];
// and the repo itself, as the site's Open in GitHub button after the words (src/github-link.mjs)
const REPO_BUTTON = githubLink(REPO);

// Pages shown inside another page, which carries the line itself.
const FRAMED = [
  /^embed\//,
  /^deliberation\/app\//,
  /^transportation\/muni\/crowded-trips(-story)?\//,
  // the wait-time story's animated bus stop, a figure the story frames (src/pages/transportation-muni-wait-time-simulation.mjs)
  /^transportation\/muni\/wait-time-simulation\//,
];

const problems = [];

// The mapping: each tool's folder is in the repo, and the story and frame lists name tools on it.
for (const [tool, folder] of Object.entries(TOOL_FOLDERS)) {
  const at = path.join(ROOT, folder);
  if (!fs.existsSync(at) || !fs.statSync(at).isDirectory()) problems.push(`src/tool-code.mjs: ${tool}'s folder ${folder} isn't in the repo`);
}
for (const t of [...Object.values(STORY_TOOLS), ...Object.values(FRAME_TOOLS)]) if (!TOOL_FOLDERS[t]) problems.push(`src/tool-code.mjs: ${t} has no folder`);
const storySrc = fs.readFileSync(path.join(SITE, "src/safety-map/story.mjs"), "utf8");
for (const [, name] of storySrc.match(/const MAPS = \{([\s\S]*?)\n\};/)[1].matchAll(/^  "?([\w-]+)"?: /gm)) if (!STORY_TOOLS[name]) problems.push(`src/tool-code.mjs: the ${name} story has no tool`);
assert.equal(toolAt("https://sf-works.org/transportation/comfort-map/?a=1#b"), "/transportation/comfort-map");
assert.equal(toolAt("/transportation/comfort-map/about/"), "");
assert.equal(toolAt("/transportation/projects/"), "/transportation/bike/projects");

// The framed maps an article shows, each with its folder.
for (const name of ["hin-people-injuries", "speed-camera-rotation"]) if (TOOL_FOLDERS[FRAME_TOOLS[name]] !== "tools/street-safety") problems.push(`src/tool-code.mjs: the framed map ${name} has no folder`);

// An article's text: one Code link a tool, at its first link, and none in navigation, a note's mark or a gallery, on the
// tool's own page, or beside one that's already there.
{
  const a = (t = "map") => `<a href="https://sf-works.org/transportation/comfort-map/?x=1">${t}</a>`, note = ` <span class="code-note">${codeLink("/transportation/comfort-map")}</span>`;
  assert.equal(withCodeLinks(`<p>See the ${a()}, or ${a()}.</p><p>${a()}</p>`), `<p>See the ${a()}${note}, or ${a()}.</p><p>${a()}</p>`);
  assert.equal(withCodeLinks(`<nav>${a()}</nav><ul class="tool-gallery"><li>${a()}</li></ul><p>${a("<b>map</b>")}</p>`).split(note).length, 2);
  const line = `<p class="tool-code">${codeLink("/transportation/comfort-map")}</p>`;
  for (const same of [`<nav>${a()}</nav>`, `<p>x<sup>${a()}</sup></p>`, `<p>${a('<img src="x.png">')}</p>`, `${line}\n<p>${a()}</p>`, `<p><strong>${a()}</strong></p>\n${line}`, `<p>${a()} ${codeLink("/transportation/comfort-map")}</p>`, '<p><a href="/transportation/comfort-map/about/">About</a></p>']) assert.equal(withCodeLinks(same), same);
  assert.equal(withCodeLinks(`<p>${a()}</p>`, { self: "/transportation/comfort-map" }), `<p>${a()}</p>`);
}

function* pagesUnder(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* pagesUnder(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

assert.ok(fs.existsSync(path.join(DIST, "index.html")), `no built site at ${DIST}: run npm run build first`);
let pages = 0, pairs = 0, texts = 0;
const articles = new Set();
// Where a shared component links to a tool: the link's own cell, and the Code link that must be in it.
const CELLS = [["li.tg-item", "a.tg-thumb"], ["#menu-dashboards li", "a:not(.gh-link)"], [".dir-list li", ":scope > a:not(.gh-link)"], [".sm-legend", "a.es-open"]];
for (const f of pagesUnder(DIST)) {
  const rel = path.relative(DIST, f), html = fs.readFileSync(f, "utf8");
  if (/http-equiv="refresh"/.test(html.slice(0, 4000))) continue;   // only sends the reader on
  if (!FRAMED.some((r) => r.test(rel))) {
    pages++;
    const feet = [...html.matchAll(/<footer class="site-license">([\s\S]*?)<\/footer>/g)];
    if (feet.length !== 1) problems.push(`${rel}: ${feet.length} license lines, want 1`);
    else {
      if (!feet[0][1].includes(REPO_BUTTON)) problems.push(`${rel}: the license line has no Open in GitHub button to the repo`);
      if (feet[0][1].replace(REPO_BUTTON, "").replace(/<[^>]+>/g, "").trim() !== WORDS) problems.push(`${rel}: the license line doesn't say "${WORDS}"`);
      for (const [t, href] of LINKS) if (!feet[0][1].includes(`<a href="${href}">${t}</a>`)) problems.push(`${rel}: the license line's "${t}" doesn't link to ${href}`);
    }
  }
  if (!/tg-item|menu-dashboards|dir-list|es-open|sm-story"|md-embed|gh-link|<article class="post/.test(html)) continue;
  const { document: d } = parseHTML(html);
  // A shared component's button goes to a tool's folder (a link to code in an article's prose may go anywhere in the repo).
  for (const a of d.querySelectorAll(":is(.code-note, .tool-code, #menu-dashboards, .dir-list, .sm-legend) a.gh-link")) {
    const folder = a.getAttribute("href").replace(`${REPO}/tree/main/`, "");
    if (!Object.values(TOOL_FOLDERS).includes(folder)) problems.push(`${rel}: a Code link goes to ${a.getAttribute("href")}`);
  }
  for (const [cell, link] of CELLS) for (const c of d.querySelectorAll(cell)) {
    const a = c.querySelector(link), want = a && codeHref(a.getAttribute("href"));
    if (!want) continue;
    pairs++;
    if (!c.querySelector(`a.gh-link[href="${want}"]`)) problems.push(`${rel}: the link to ${a.getAttribute("href")} has no Code link`);
  }
  // An article's first text link to each tool. One in navigation, a note, a gallery or a figure has its own or needs none.
  const own = `/${rel.replace(/\/?index\.html$/, "")}`, seen = new Set([toolAt(own)]);
  for (const a of d.querySelectorAll("article.post a[href]")) {
    const t = toolAt(a.getAttribute("href"));
    if (!t || seen.has(t) || !a.textContent.trim() || a.closest(".fn-list, nav, footer, sup, figure, .tool-gallery, .tool-code, .cite, .sfw, .open-map")) continue;
    seen.add(t);
    texts++;
    articles.add(rel);
    const block = a.closest("p, li, h2, h3, h4, td, blockquote"), code = `a.gh-link[href="${codeHref(t)}"]`;
    const lines = [block, block?.previousElementSibling, block?.nextElementSibling].filter((e, n) => e && (!n || e.matches(".tool-code")));
    if (!lines.some((e) => e.querySelector(code))) problems.push(`${rel}: the text link to ${t} has no Code link beside it`);
  }
  for (const n of d.querySelectorAll(".code-note")) if (n.closest("nav, sup, .fn-list, .tool-gallery")) problems.push(`${rel}: a Code link in navigation, a note or a gallery`);
  for (const e of d.querySelectorAll("iframe.md-embed")) {
    const t = FRAME_TOOLS[e.getAttribute("data-block")];
    if (!t) continue;
    pairs++;
    if (!e.nextElementSibling?.querySelector(`a.gh-link[href="${codeHref(t)}"]`)) problems.push(`${rel}: the framed ${e.getAttribute("data-block")} has no Code link under it`);
  }
  const want = [...d.querySelectorAll(".sm-story[data-story]")].map((e) => STORY_TOOLS[e.getAttribute("data-story")]);
  for (const t of want) {
    pairs++;
    if (!d.querySelector(`.tool-code a.gh-link[href="${codeHref(t)}"]`)) problems.push(`${rel}: the framed ${t} has no Code link under it`);
  }
}
assert.ok(articles.size > 5 && texts > 5, `only ${articles.size} articles and ${texts} links to tools in their text found`);
assert.ok(pages > 20 && pairs > 10, `only ${pages} pages and ${pairs} tool links found`);
assert.deepEqual(problems, [], `\n  ${problems.slice(0, 40).join("\n  ")}`);
console.log(`license-footer-test: ${pages} pages carry the license line, ${pairs} tool links have their Code link, and so do ${texts} links in the text of ${articles.size} articles`);
