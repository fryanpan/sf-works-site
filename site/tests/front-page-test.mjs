#!/usr/bin/env node
// The front page's list of articles and menus, and the Mobility index's redirect to it. Renders only the front page.
//
//   node tests/front-page-test.mjs
//
// Part of `npm run check`. Bryan, 2026-12-09: "I want to include a key photo or especially engaging chart as the
// graphic for each article. And have the front page be more of a gallery of ~5 recent articles", and of the Mobility
// page, "unpublish that one". The built site's links are checked in unpublished-pages-test.mjs and
// front-page-browser-test.mjs.
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import * as home from "../src/pages/home.mjs";
import * as mobility from "../src/pages/transportation-index.mjs";
import { masthead } from "../src/layout.mjs";
import { ARCHIVED_PAGES } from "../src/features.mjs";
import worker from "../src/worker.mjs";

const html = home.render();
const { document: d } = parseHTML(html);

// Four cards, newest first, each with its graphic, title, one line and date.
const cards = [...d.querySelectorAll(".gallery .card")];
assert.equal(cards.length, 4, "four articles");
const images = new Map(home.pages().map((p) => [p.path, p.html]));
for (const c of cards) {
  const title = c.querySelector("h2")?.textContent.trim(), img = c.querySelector("img");
  assert.ok(title, "a card has a title");
  assert.ok(images.get(img.getAttribute("src"))?.length > 1000, `${title}: its graphic is published`);
  assert.ok(img.getAttribute("alt"), `${title}: its graphic has alt text`);
  assert.ok(c.querySelector(".w").textContent.trim() && c.querySelector("time"), `${title}: a line and a date`);
}
const dates = cards.map((c) => c.querySelector("time").getAttribute("datetime"));
assert.deepEqual(dates, [...dates].sort().reverse(), "newest first");

// The Dashboards menu in the header, closed to start, and no rows of links left in the page. Production has no Topics
// menu, since transportation is the only topic (Bryan, 2026-12-16); staging keeps it (SITE_SHOW_HIDDEN=1).
const menus = [...d.querySelectorAll("header.masthead nav .hm")];
assert.deepEqual(menus.map((m) => m.querySelector("button").textContent), process.env.SITE_SHOW_HIDDEN === "1" ? ["Dashboards", "Topics"] : ["Dashboards"]);
for (const m of menus) {
  const b = m.querySelector("button"), list = d.getElementById(b.getAttribute("aria-controls"));
  assert.equal(b.getAttribute("aria-expanded"), "false");
  assert.ok(list.hasAttribute("hidden"), "a menu starts closed");
  assert.equal(list.querySelectorAll("a[href]:not(.code-link)").length, 6);
}
assert.equal(d.querySelector("title").textContent, "SF Works: Research and Open Source Tools for Improving Our City");
assert.doesNotMatch(html, /Mobility/, "the front page doesn't mention the unpublished Mobility page");

// The Mobility index is a redirect, and no breadcrumb has a step for it, while pages under it keep their steps.
assert.equal(mobility.redirect, "/");
assert.match(mobility.render(), /http-equiv="refresh" content="0; url=\/"/);
const crumb = masthead({ path: "/transportation/muni" }).html;
assert.match(crumb, /<sl-breadcrumb-item href="\/">SF Works/);
assert.match(crumb, /<!--sfworks:crumbs \/transportation\/muni-->/, "the page's own steps stay");
assert.doesNotMatch(crumb, /Mobility|href="\/transportation"|value="\/transportation"/);
assert.doesNotMatch(masthead({ path: "/posts/x" }).html, /Mobility/);
for (const to of Object.values(ARCHIVED_PAGES)) assert.equal(to, "/", "an archived page doesn't land on the unpublished index");

// The worker's 301s: only the index itself moves.
const env = { ASSETS: { fetch: async () => new Response("asset") } };
const go = async (at, host = "sf-works.org") => {
  const r = await worker.fetch(new Request(`https://${host}${at}`), env);
  return r.status === 301 ? new URL(r.headers.get("location")).pathname : r.status;
};
for (const at of ["/transportation", "/transportation/", "/streets", "/streets/", "/transportation/school-trips/"]) assert.equal(await go(at), "/", at);
for (const at of ["/", "/transportation/muni/", "/transportation/bike/", "/transportation/safer-streets-whitepaper/"]) assert.equal(await go(at), 200, at);
assert.equal(await go("/streets/muni"), "/transportation/muni");
assert.equal(await go("/", "transportation.staging.sf-works.org"), 200, "the staging hostname opens the front page rather than looping");

console.log("front-page-test: ok");
