#!/usr/bin/env node
// Every built page says what may be reused, and every link a shared component makes to a full tool has a Code link
// beside it.
//
//   npm run build && node tests/license-footer-test.mjs [dist]
//
// Bryan, 2026-12-10, the footer's words: "Pages and charts free to reuse or remix with credit under CC BY 4.0 and code
// is free to use under MIT license".
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { REPO, TOOL_FOLDERS, STORY_TOOLS, FRAME_TOOLS, toolAt, codeHref } from "../src/tool-code.mjs";

const SITE = path.resolve(import.meta.dirname, "..");
const ROOT = path.resolve(SITE, "..");
const DIST = path.resolve(process.argv[2] ?? path.join(SITE, "dist"));

const WORDS = "Pages and charts free to reuse or remix with credit under CC BY 4.0 and code is free to use under MIT license";
const LINKS = [["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"], ["code", REPO], ["MIT license", `${REPO}/blob/main/LICENSE`]];

// Pages shown inside another page, which carries the line itself.
const FRAMED = [
  /^embed\//,
  /^deliberation\/app\//,
  /^transportation\/muni\/crowded-trips(-story)?\//,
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

function* pagesUnder(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* pagesUnder(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

assert.ok(fs.existsSync(path.join(DIST, "index.html")), `no built site at ${DIST}: run npm run build first`);
let pages = 0, pairs = 0;
// The Muni dashboard's list of its own pages (.muni-links) is one tool's navigation, so it has none.
// Where a shared component links to a tool: the link's own cell, and the Code link that must be in it.
const CELLS = [["li.tg-item", "a.tg-thumb"], ["#menu-dashboards li", "a:not(.code-link)"], [".dir-list:not(.muni-links) li", ":scope > a:not(.code-link)"], [".sm-legend", "a.es-open"]];
for (const f of pagesUnder(DIST)) {
  const rel = path.relative(DIST, f), html = fs.readFileSync(f, "utf8");
  if (/http-equiv="refresh"/.test(html.slice(0, 4000))) continue;   // only sends the reader on
  if (!FRAMED.some((r) => r.test(rel))) {
    pages++;
    const feet = [...html.matchAll(/<footer class="site-license">([\s\S]*?)<\/footer>/g)];
    if (feet.length !== 1) problems.push(`${rel}: ${feet.length} license lines, want 1`);
    else {
      if (feet[0][1].replace(/<[^>]+>/g, "") !== WORDS) problems.push(`${rel}: the license line doesn't say "${WORDS}"`);
      for (const [t, href] of LINKS) if (!feet[0][1].includes(`<a href="${href}">${t}</a>`)) problems.push(`${rel}: the license line's "${t}" doesn't link to ${href}`);
    }
  }
  if (!/tg-item|menu-dashboards|dir-list|es-open|sm-story"|md-embed|code-link/.test(html)) continue;
  const { document: d } = parseHTML(html);
  for (const a of d.querySelectorAll("a.code-link")) {
    const folder = a.getAttribute("href").replace(`${REPO}/tree/main/`, "");
    if (!Object.values(TOOL_FOLDERS).includes(folder)) problems.push(`${rel}: a Code link goes to ${a.getAttribute("href")}`);
  }
  for (const [cell, link] of CELLS) for (const c of d.querySelectorAll(cell)) {
    const a = c.querySelector(link), want = a && codeHref(a.getAttribute("href"));
    if (!want) continue;
    pairs++;
    if (!c.querySelector(`a.code-link[href="${want}"]`)) problems.push(`${rel}: the link to ${a.getAttribute("href")} has no Code link`);
  }
  const want = [...d.querySelectorAll(".sm-story[data-story]")].map((e) => STORY_TOOLS[e.getAttribute("data-story")])
    .concat([...d.querySelectorAll("iframe.md-embed")].map((e) => FRAME_TOOLS[e.getAttribute("data-block")]).filter(Boolean));
  for (const t of want) {
    pairs++;
    if (!d.querySelector(`.tool-code a.code-link[href="${codeHref(t)}"]`)) problems.push(`${rel}: the framed ${t} has no Code link under it`);
  }
}
assert.ok(pages > 20 && pairs > 10, `only ${pages} pages and ${pairs} tool links found`);
assert.deepEqual(problems, [], `\n  ${problems.slice(0, 40).join("\n  ")}`);
console.log(`license-footer-test: ${pages} pages carry the license line, ${pairs} tool links have their Code link`);
