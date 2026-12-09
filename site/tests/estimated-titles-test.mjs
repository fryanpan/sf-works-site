#!/usr/bin/env node
// "Estimated" goes once in each modelled map's or page's title, and measured figures carry no label. Bryan, on the
// labels doc (d-dVodmLuusRGF), 2026-12-09: "No need to add measured on things", "I don't want to add cruft that messes
// with readability", and, of three options, "Estimates, titles only". Data-story rule 4.8 and docs/decisions/site.md
// carry the ruling; "For all issues I find, please make sure we have automated tests" (2026-12-06).
//
// Two checks, read from source so the test stays light (no build):
//   1. Nothing under src/, content/ or the generated data/**/*.html emits a "(Measured)" label, a "Measured" title
//      prefix on a heading, or a title attribute that starts with "Measured".
//   2. Each modelled map or page the labels doc lists carries "Estimated" in its title, in the form the doc gives: in
//      front of a title we wrote, in brackets after one Bryan wrote, "Estimated:" in front of a question or sentence.
//
// Run: node tests/estimated-titles-test.mjs

import fs from "node:fs";
import path from "node:path";

const SITE = path.join(import.meta.dirname, "..");
const ROOT = path.join(SITE, "..");
let failures = 0;
const fail = (msg) => { failures++; console.log("  FAIL " + msg); };

// 1. No "Measured" label anywhere.
const MEASURED = [
  [/\(Measured[,)]/, 'a "(Measured)" label'],
  [/<h[1-6]\b[^>]*>\s*(?:<[^>]+>\s*)*Measured\b/, 'a heading that starts with "Measured"'],
  [/^#{1,6}\s+Measured\b/m, 'a markdown heading that starts with "Measured"'],
  [/\btitle\s*[:=]\s*["'`]Measured\b/, 'a title that starts with "Measured"'],
];
function* walk(dir, exts) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, exts);
    else if (exts.some((x) => e.name.endsWith(x))) yield p;
  }
}
const scanned = [...walk(path.join(SITE, "src"), [".mjs", ".js", ".html"]), ...walk(path.join(SITE, "content"), [".md", ".mdx"]),
  ...walk(path.join(SITE, "data"), [".html"])];
for (const f of scanned) {
  const text = fs.readFileSync(f, "utf8");
  for (const [re, what] of MEASURED) if (re.test(text)) fail(`${path.relative(SITE, f)}: ${what} (measured figures stay plain, rule 4.8)`);
}

// 2. Each listed modelled map or page has "Estimated" in its title.
const TITLES = [
  ["site/src/pages/transportation-comfort-map.mjs", '<h1>Estimated <span id="mt-mode">'],
  ["site/src/pages/transportation-convenience-map.mjs", '<h1 class="title" id="title">Estimated Safe and Convenient Trips from Each Community ${EARLY_PREVIEW}</h1>'],
  ["site/src/pages/transportation-street-safety.mjs", 'var VIEW_SPAN = { stress: " (Estimated)", through: " (Estimated, 2023)", bike: " (Estimated, 2023)" };'],
  ["site/src/pages/transportation-street-safety.mjs", ': " for a Drawn Area") : "") + " (Estimated, 2023)"; }'],
  ["site/src/pages/transportation-side-street-traffic.mjs", "<h1>Estimated Rush-Hour Traffic on San Francisco Streets ${EARLY_PREVIEW}</h1>"],
  ["site/src/pages/transportation-muni-performance.mjs", '<h4 class="sub" id="crowd-commutes">Estimated: Who commutes on standing-room buses</h4>'],
  ["site/src/pages/transportation-muni-area-planner.mjs", '<h1 class="title">Estimated Muni Planner by Budget ${EARLY_PREVIEW}</h1>'],
  ["site/src/muni-crowded-trips.mjs", '<h2 class="cc-h">Estimated: Who Rides Standing-Room Buses</h2>'],
  ["site/src/pages/transportation-school-trips.mjs", '<h2 id="tr-map-h">Estimated: Where Students Live and How They Get to School</h2>'],
  ["site/src/pages/daily-trips.mjs", "<h1>Estimated Daily Trips, Block by Block</h1>"],
  ["site/src/pages/neighborhood-travel.mjs", '<h3 id="muni-frequency-near-home">Estimated Muni Frequency Near Home</h3>'],
  ["site/src/pages/transportation-street-roles.mjs", "<h1>Estimated Street Roles Map ${EARLY_PREVIEW}</h1>"],
  ["site/src/pages/transportation-street-plan-benefits.mjs", "<h1>Estimated ${esc(TITLE)} ${EARLY_PREVIEW}</h1>"],
  ["site/src/pages/transportation-fix-explorer.mjs", "`<h1>Estimated ${TITLE} ${EARLY_PREVIEW}</h1>`"],
  ["site/src/toolkit-blocks.mjs", 'const TABLE_TITLE = "Estimated: what each street safety tool costs'],
  ["site/content/transportation/safer-streets-whitepaper/part-1/costs.mdx", `title="Estimated Economic Costs of San Francisco's Transportation Network"`],
  ["site/content/transportation/safer-streets-whitepaper/part-1/economic-costs.mdx", `title="Estimated Economic Costs of San Francisco's Transportation Network"`],
  ["site/content/transportation/safer-streets-whitepaper/part-1/comfort.mdx", "## Our Comfort Map (Estimated, Early Preview)"],
  ["site/content/transportation/safer-streets-whitepaper/part-1/transit.mdx", "## Riders in Thirteen SF Neighborhoods Experience Crowded Busses on Commutes More than 50% of the Time (Estimated)"],
  ["site/content/transportation/safer-streets-whitepaper/part-1/convenience.mdx", "### A Safety & Convenience Map (Estimated)"],
  ["tools/street-safety/side-street-traffic.py", '.replace("__TITLE__", "Estimated Rush-Hour Traffic on Residential Streets")'],
  ["site/data/embeds/side-street-traffic.html", "<h1>Estimated Rush-Hour Traffic on Residential Streets"],
];
for (const [file, want] of TITLES) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) { fail(`${file}: missing`); continue; }
  if (!fs.readFileSync(p, "utf8").includes(want)) fail(`${file}: the title lacks "Estimated" (want ${want})`);
}
// the street safety map's modelled views lost their old "(2023 Model)" tag to "(Estimated, 2023)"
if (fs.readFileSync(path.join(SITE, "src/pages/transportation-street-safety.mjs"), "utf8").includes("(2023 Model)")) fail('transportation-street-safety.mjs: a title still says "(2023 Model)"');

// 3. Our own tool titles put "Estimated" first, not in brackets after (t-MJmuAY2PyrVJ, 2026-12-09): the bracket form is
// only for a title Bryan wrote. Each of these was "<title> (Estimated)".
for (const [file, old] of [
  ["site/src/pages/transportation-muni-area-planner.mjs", "Muni Planner by Budget (Estimated)"],
  ["site/src/pages/transportation-street-plan-benefits.mjs", "${esc(TITLE)} (Estimated)"],
  ["site/src/pages/neighborhood-travel.mjs", "Muni Frequency Near Home (Estimated)"],
  ["site/src/pages/transportation-school-trips.mjs", "How They Get to School (Estimated)"],
]) if (fs.readFileSync(path.join(ROOT, file), "utf8").includes(old)) fail(`${file}: "Estimated" goes first in our own title, not after it (${old})`);

// 4. The street safety map's traffic-stress key has no measured/modelled/estimated "Data source" rows, its chart no
// "Measured, modelled or estimated" note, and a block's card no "Measured:", "Modelled:" or "Estimated:" prefix
// (Bryan, 2026-12-09: no label on keys or panels).
{
  const map = fs.readFileSync(path.join(SITE, "src/safety-map/map.js"), "utf8");
  for (const [re, what] of [
    [/>\s*(?:Measured|Modell?ed)\s*</, 'a key row labelled "Measured" or "Modelled"'],
    [/sm-key-h">Data source</, 'a "Data source" key section'],
    [/Measured, modell?ed or estimated/i, 'a "Measured, modelled or estimated" note'],
    [/"(?:Measured|Modell?ed|Estimated): /, 'a "Measured:", "Modelled:" or "Estimated:" panel prefix'],
  ]) if (re.test(map)) fail(`site/src/safety-map/map.js: ${what}`);
}

// 5. With those key rows gone, what solid, faded and dashed lines mean is method, said once in a sentence: the street
// safety map's About and the Part 1 injuries embed's traffic-stress caption, and on the rush-hour traffic map a note
// under its key, whose "Modelled, not counted" and "Not measured" rows go (t-MJmuAY2PyrVJ, 2026-12-09).
{
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const SOLID = "measured blocks are drawn solid, modelled blocks fainter and estimated blocks dashed";
  if (!read("site/src/pages/transportation-street-safety.mjs").includes("On the map, " + SOLID))
    fail("transportation-street-safety.mjs: the About's Traffic Stress section doesn't say how measured, modelled and estimated blocks are drawn");
  const hpi = read("site/data/embeds/hin-people-injuries.html");
  if (!hpi.includes("Measured blocks are drawn solid, modelled blocks fainter and estimated blocks dashed"))
    fail("data/embeds/hin-people-injuries.html: the traffic-stress caption doesn't say how measured, modelled and estimated blocks are drawn");
  if (/<\/i>(?:Measured|Modell?ed|Estimated)<\/span>/.test(hpi)) fail("data/embeds/hin-people-injuries.html: a Measured, Modelled or Estimated key row");
  if (/"(?:Measured|Modell?ed|Estimated): /.test(hpi)) fail("data/embeds/hin-people-injuries.html: a \"Measured:\", \"Modelled:\" or \"Estimated:\" card prefix");
  // regenerated from the template, it keeps the Part 1 frame's 860px map and names its own block in its height message
  if (!hpi.includes("#map { width: 100%; height: 860px;") || !hpi.includes('block: "hin-people-injuries", height: v'))
    fail("data/embeds/hin-people-injuries.html: not the Part 1 build (860px map, hin-people-injuries height message)");
  for (const f of ["tools/street-safety/side-street-traffic.py", "site/data/side-street-traffic/page.html", "site/data/embeds/side-street-traffic.html"]) {
    const t = read(f);
    if (t.includes("Modelled, not counted")) fail(`${f}: a "Modelled, not counted" key row`);
    if (/>Not measured<span class="n">/.test(t)) fail(`${f}: a "Not measured" key row`);
    // Every block is a solid line now, its source picked by the Show filter (Bryan, 2026-12-09: "don't use dots"), so the
    // note under the key says only what grey means.
    if (!t.includes('<p class="keynote" id="keynote">Grey blocks have no figure.</p>'))
      fail(`${f}: no note under the key saying what grey means`);
  }
}

if (failures) {
  console.log(`estimated-titles-test: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`estimated-titles-test: ok (${scanned.length} files scanned, ${TITLES.length} titles)`);
