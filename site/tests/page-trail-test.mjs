#!/usr/bin/env node
// The page trail at the top of a page under a tool that the tool's own menu doesn't list, such as a draft: it names that page,
// not the menu's first entry. The Muni planner's read "SF Works > Muni > Overview". A page the menu lists keeps its own name.
//
//   node site/tests/page-trail-test.mjs
import assert from "node:assert/strict";
import { fillCrumbs } from "../src/directory.mjs";
import * as planner from "../src/pages/transportation-muni-area-planner.mjs";
import * as muni from "../src/pages/transportation-muni.mjs";

const entries = [muni, planner].map((p) => ({ path: p.path, ...p.listing }));
const trail = (at) => fillCrumbs(`<!--sfworks:crumbs ${at}-->`, entries);
const last = (html) => [...html.matchAll(/<sl-button[^>]*><span[^>]*>([^<]*)<\/span>/g)].at(-1)?.[1];
const marked = (html) => [...html.matchAll(/<sl-menu-item[^>]* checked[^>]*>([^<]*)</g)].map((m) => m[1]);

for (const at of [planner.path, `${planner.path}/about`]) {
  assert.equal(last(trail(at)), "Faster Trips by Budget", `${at}: the trail names the planner`);
  assert.ok(!marked(trail(at)).includes("Overview"), `${at}: and marks no other page as the one shown`);
}
assert.equal(last(trail(muni.path)), "Overview"); assert.deepEqual(marked(trail(muni.path)).slice(-1), ["Overview"]);
for (const [at, name] of [["/transportation/muni/lines", "Lines"], ["/transportation/muni/line", "Lines"], ["/transportation/muni/performance", "Performance"]]) assert.equal(last(trail(at)), name);
console.log("ok: the page trail names the page shown");
