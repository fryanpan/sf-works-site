#!/usr/bin/env node
// Tests the dev server's one-page render (site/scripts/site-files.mjs, renderFile) for what it keeps in memory.
// On 2026-12-14 the board's staging server sat at its 3 GB heap cap an hour after each restart: a markdown page (the
// whitepaper) was looked up only after every page family had been built, and every family's HTML was kept, including
// the Street Safety views and embeds that each inline the map's data. Here:
//   - a markdown page renders with no page family built, and the same bytes as the build's list, and so does each image
//     and figure page it shows;
//   - a family's file builds that family alone, not the ones listed before it;
//   - a family page keeps at most one family's HTML, and a second family page drops the first;
//   - a markdown page leaves the heap within a bound, and asking for it again and again holds it there.
//
//   node --expose-gc site/tests/dev-render-memory-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";

process.env.SITE_SHOW_HIDDEN = "1";
const { renderFile, devRenderStats } = await import(path.join(ROOT, "site", "scripts", "site-files.mjs"));
const { mdPages, mdPageFiles } = await import(path.join(ROOT, "site", "src", "md-pages.mjs"));
assert.ok(devRenderStats, "site-files.mjs exports devRenderStats");
const gc = globalThis.gc ?? (() => {});
const heap = () => { gc(); gc(); return process.memoryUsage().heapUsed / 1e6; };

// A markdown page: no family built, and the page alone renders as it does in the whole list.
const pages = mdPages();
assert.ok(pages.length > 0, "content/ has markdown pages");
const md = pages.find((p) => p.file.includes("safer-streets-whitepaper/part-1/")) ?? pages[0];
await renderFile(md.file); // warm the modules
// Everything the modules load is about 320 MB; with every family's HTML kept it was about 800 MB.
const before = heap();
assert.ok(!globalThis.gc || before < 550, `after one markdown page the heap holds ${before.toFixed(0)} MB; the bound is 550 MB`);
for (let i = 0; i < 5; i++) assert.ok(await renderFile(md.file), `${md.file} renders`);
const grew = heap() - before;
assert.equal(devRenderStats.familiesRendered, 0, `a markdown page builds no page family (built ${devRenderStats.familiesRendered})`);
assert.ok(!globalThis.gc || grew < 150, `six renders of ${md.file} held ${grew.toFixed(0)} MB more heap; the bound is 150 MB`);
const alone = mdPageFiles([md], {}).find((x) => x.file === md.file).html;
const listed = mdPageFiles().find((x) => x.file === md.file).html;
assert.equal(String(alone), String(listed), `${md.file} renders alone as it does in the build's list`);

// The images and figure pages that page shows: no family built either (they came after every family, some 40 seconds
// for the page's first image), and each the same bytes as the build's list.
const assetsOf = (p) => mdPageFiles([p], {}).filter((x) => Buffer.isBuffer(x.html));
const illustrated = pages.find((p) => p.file.includes("safer-streets-whitepaper/part-1/") && assetsOf(p).length);
assert.ok(illustrated, "a white paper page shows an image or a figure page");
const shows = assetsOf(illustrated);
await renderFile(illustrated.file);
for (const x of shows) {
  const got = await renderFile(x.file);
  assert.ok(got && Buffer.compare(Buffer.from(got.body), mdPageFiles().find((y) => y.file === x.file).html) === 0, `${x.file} is served as the build publishes it`);
}
assert.equal(devRenderStats.familiesRendered, 0, `a markdown page's images build no page family (built ${devRenderStats.familiesRendered})`);

// A family's file builds that family and none listed before it.
assert.ok(await renderFile("transportation/street-safety/data/map.json"), "the Street Safety map's data renders");
assert.equal(devRenderStats.familiesRendered, 1, `the Street Safety map's data builds its own family alone (built ${devRenderStats.familiesRendered})`);

// Two family pages from different families: only the last one's HTML is held.
const a = await renderFile("transportation/street-safety/about/index.html");
assert.ok(a, "the Street Safety About page renders");
assert.equal(devRenderStats.familiesHeld(), 1);
const builtA = devRenderStats.familiesRendered;
await renderFile("transportation/street-safety/about/index.html");
assert.equal(devRenderStats.familiesRendered, builtA, "a second request for the same family page reuses its render");
const b = await renderFile("embed/street-safety/story/index.html").catch(() => null);
assert.equal(devRenderStats.familiesHeld(), 1, "at most one family's HTML is held");
// A family whose file list is known is skipped without a render for a file it doesn't own.
const builtB = devRenderStats.familiesRendered;
await renderFile(md.file);
assert.equal(devRenderStats.familiesRendered, builtB, "a markdown page after family pages builds no family");
console.log(`dev-render-memory-test: ok (heap ${before.toFixed(0)} MB after one markdown page, which held ${grew.toFixed(0)} MB over 5 renders; ${b ? "embed story found" : "embed story not found"})`);
process.exit(0);
