// Every interactive tool on the site says "Early preview" beside its title, and articles don't. Bryan, by voice,
// 2026-12-06: "let's use 'Early preview' on all tools until we get more feedback", and "For all issues I find, please
// make sure we have automated tests."
//
// The pages are rendered as the build renders them (scripts/site-files.mjs, sf-works.org's set, hidden tools left
// out). Two checks:
//
//   1. Each page under TOOLS (tests/tool-pages.mjs) has the label (src/layout.mjs EARLY_PREVIEW) inside its <h1>, once.
//   2. Each other page that loads a map or carries a control (a select, a slider, a checkbox, a radio button) is
//      either under TOOLS or named in ARTICLES. So a new map or tool page fails here until someone decides which it
//      is, and a tool can't ship without the label.
//
// Embeds, About pages and redirects are skipped: an embed is a figure inside an article, an About page explains a
// tool, and a redirect has no title. Run: node tests/early-preview-test.mjs

import assert from "node:assert/strict";
import { siteFiles } from "../scripts/site-files.mjs";
import { TOOLS, ARTICLES, notTool } from "./tool-pages.mjs";
import { pathShown } from "../src/features.mjs";

const under = (p, h) => p === h || (h !== "/" && p.startsWith(`${h}/`));
const pathOf = (file) => "/" + file.replace(/(^|\/)index\.html$/, "").replace(/\/$/, "");
const LABEL = /<span class="early-preview"[^>]*>Early preview<\/span>/g;
const INTERACTIVE = /maplibre-gl\.js|<select\b|<wa-select\b|<sl-select\b|<wa-slider\b|<input[^>]*type="(?:range|checkbox|radio)"/;

const pages = (await siteFiles())
  .filter((f) => f.file.endsWith(".html") && typeof f.body === "string")
  .map((f) => ({ path: pathOf(f.file), html: f.body }))
  .filter(({ path, html }) => !path.startsWith("/embed/") && !/http-equiv="refresh"/.test(html) && path !== "/404.html");

let failures = 0;
const check = (ok, msg) => { if (!ok) { failures++; console.log("  FAIL " + msg); } };

const tools = pages.filter((p) => TOOLS.some((t) => under(p.path, t)) && !notTool(p));
// A tool hidden from sf-works.org (src/features.mjs) has no page in this build, and that's expected.
const SHOWN = TOOLS.filter((t) => pathShown(t));
for (const t of SHOWN) check(tools.some((p) => p.path === t), `${t} is listed as a tool but the build has no page there`);
for (const { path, html } of tools) {
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  check(h1, `${path}: no <h1> to put the label beside`);
  if (!h1) continue;
  check((h1[1].match(LABEL) || []).length === 1, `${path}: the <h1> lacks the "Early preview" label (src/layout.mjs EARLY_PREVIEW)`);
  check(!/\(Draft\)|>Draft</.test(h1[1]), `${path}: the <h1> says Draft as well as Early preview`);
}

for (const p of pages) {
  const { path, html } = p;
  if (!INTERACTIVE.test(html) || tools.some((t) => t.path === path) || notTool(p)) continue;
  if (ARTICLES.includes(path)) continue;
  check(false, `${path} has a map or controls but is in neither TOOLS nor ARTICLES: a tool gets the "Early preview" label beside its <h1> and goes in TOOLS; an article goes in ARTICLES`);
}
for (const a of ARTICLES) {
  const p = pages.find((x) => x.path === a);
  if (p) check(!p.html.includes('class="early-preview"'), `${a} is an article but carries the "Early preview" label`);
}

assert.ok(tools.length >= SHOWN.length, "no tool pages found");
if (failures) {
  console.log(`early-preview-test: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`early-preview-test: ${tools.length} tool pages carry the Early preview label; ${ARTICLES.length} articles don't`);
