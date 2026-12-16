#!/usr/bin/env node
// Tests that every page and story frame showing 511 data carries the tag line "Data provided by 511.org", linked to
// http://www.511.org, beside its figures (511 Data Disseminator Agreement §5(b): "in visual proximity" to the data).
//
//   1. Each page that draws on 511 (Muni stop observations, occupancy readings, GTFS-realtime) prints the line, as a
//      link to www.511.org, outside its end-of-page source list.
//   2. Every 511 source link left in a page's body has the line in the same section (before the next heading).
//   3. The Muni dashboard's cite() puts the line under any figure whose sources name a 511 dataset, and only those.
//   4. The story frames the white paper and the Muni story scroll over (Who Rides Standing-Room Buses in story mode,
//      the Muni rush-hour story's stage) move the line onto the map's credit line, where the captions are hidden.
//   5. No module under src/ cites a 511 dataset without being one of the covered ones here, so a new figure built on
//      511 data fails this test until it carries the line.
//
//   node site/tests/attribution-511-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SITE = path.join(import.meta.dirname, "..");
const LINE = /<a href="http:\/\/www\.511\.org">Data provided by 511\.org<\/a>/;
const LINES = new RegExp(LINE.source, "g");
const OPEN_DATA = /href="https?:\/\/(?:www\.)?511\.org\/open-data[^"]*"/g;
const load = (f) => import(path.join(SITE, "src", f));

// The page body, without the end-of-page source list, scripts and styles: what sits beside the figures.
const bodyOf = (html) => {
  const end = html.indexOf('<section class="freshness" id="sources">');
  return (end === -1 ? html : html.slice(0, end)).replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
};

// 1 and 2: the pages.
const PAGES = [
  ["pages/transportation-muni.mjs", 2],               // Commutes and Riding to SFUSD High Schools
  ["pages/transportation-muni-performance.mjs", 10],  // every wait, on-time, speed and standing-room figure
  ["pages/transportation-muni-lines.mjs", 2],
  ["pages/transportation-muni-line.mjs", 5],
  ["pages/transportation-muni-optimizer.mjs", 2],     // the map's source line and the line's history charts
  ["pages/transportation-muni-about.mjs", 1],
  ["pages/transportation-muni-crowded-trips.mjs", 1],
  ["pages/neighborhood-travel.mjs", 0],               // draws no 511 measure today; the section rule still holds
];
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };
for (const [f, min] of PAGES) {
  let html;
  try {
    html = (await load(f)).render();
  } catch (e) {
    failures.push(`${f}: didn't render (${e.message.split("\n")[0]})`);
    continue;
  }
  const body = bodyOf(html);
  const n = (body.match(LINES) || []).length;
  if (n < min) failures.push(`${f}: "Data provided by 511.org" linked to www.511.org beside ${n} figure(s), expected at least ${min}`);
  const sections = body.split(/(?=<h[1-4][\s>])/);
  for (const s of sections) {
    if (OPEN_DATA.test(s) && !LINE.test(s)) {
      const head = (/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/.exec(s)?.[1] || "the page top").replace(/<[^>]+>/g, "").slice(0, 60);
      failures.push(`${f}: section "${head}" cites 511 data with no "Data provided by 511.org" line beside it`);
    }
    OPEN_DATA.lastIndex = 0;
  }
}

// 3: the dashboard's cite() helper.
const muni = await load("muni.mjs");
check(LINE.test(muni.cite("Excess wait", "excess-wait", [muni.SRC_511, muni.SRC_GTFS])), "cite() with a 511 source prints the line");
check(!LINE.test(muni.cite("Service hours", "delivered", [muni.SRC_SFMTA])), "cite() with no 511 source prints no line");
const nt = (await load("neighborhood-travel.mjs")).MEASURES.find((m) => m[0] === "ewt");
check(!nt || LINE.test(nt[4]), "How Residents Travel's extra-wait measure prints the line in its source");
const cc = await load("muni-crowded-commutes.mjs");
check(LINE.test(muni.cite("Standing-room commutes", "hours", cc.SOURCES)), "the crowded-commutes map's sources print the line");

// 4: the story frames.
const trips = (await load("muni-crowded-trips.mjs")).crowdedTripsPage();
check(/class="attr-511"[^>]*>\s*<a href="http:\/\/www\.511\.org">Data provided by 511\.org<\/a>/.test(trips), "Who Rides Standing-Room Buses prints the line");
const hidden = /html\.cc-story ([^{]*)\{ display: none !important; \}/.exec(trips)?.[1] || "";
check(!/attr-511/.test(hidden), "story mode doesn't hide the line");
check(/STORY && document\.querySelector\("\.attr-511"\)[\s\S]{0,160}\.sf-gattrib/.test(trips) && /html\.cc-story \.sf-gattrib \.attr-511 \{[^}]*display: inline/.test(trips), "story mode moves the line onto the map's credit line, as the white paper's crowding story shows it (tests/story-511-line-browser-test.mjs checks it covers nothing)");
const story = (await load("muni-story.mjs")).STORY;
check(LINE.test(story.stage), "the Muni rush-hour story's stage prints the line");

// 5: no uncovered module cites a 511 dataset.
const COVERED = new Set(["muni.mjs", "muni-crowded-commutes.mjs", "muni-crowded-trips.mjs", "neighborhood-travel.mjs", "attribution-511.mjs",
  ...PAGES.map(([f]) => f)]);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const file of walk(path.join(SITE, "src")).filter((f) => /\.m?js$/.test(f))) {
  const rel = path.relative(path.join(SITE, "src"), file);
  if (/511\.org\/open-data/.test(fs.readFileSync(file, "utf8")) && !COVERED.has(rel)) failures.push(`src/${rel} cites a 511 dataset but isn't covered by this test`);
}

assert.deepEqual(failures, [], `\n  ${failures.join("\n  ")}`);
console.log("attribution-511: ok");
