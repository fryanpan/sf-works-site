#!/usr/bin/env node
// A saved figure page (data/embeds/<name>.html) is written by its generator without the maps key, so its map code
// carries an empty Google logo (`LOGO = ""`). The build swaps in the site's basemap (src/doc-embeds.mjs), and with it
// must swap in the logo, or a page drawn on Google's tiles shows a broken image where Google's terms require the logo.
// Built with a key, every saved map page that draws Google's tiles carries the logo as an SVG data address.
//
//   node site/tests/embed-google-logo-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

process.env.GOOGLE_MAPS_KEY = "dummy-test-key-not-real";
const { embedHTML, EMBEDS } = await import("../src/doc-embeds.mjs");

const LOGO = /\bLOGO = ("(?:[^"\\]|\\.)*")(?=, GSTYLES = )/;
let maps = 0;
for (const f of fs.readdirSync(EMBEDS).filter((f) => f.endsWith(".html")).sort()) {
  const raw = fs.readFileSync(path.join(EMBEDS, f), "utf8");
  if (!LOGO.test(raw)) continue; // not a map page, or an LFS pointer not pulled here
  const name = f.slice(0, -5);
  const html = embedHTML(name);
  assert.match(html, /BASEMAP = \{"kind":"google"/, `${name}: drawn on Google's tiles when the build has a key`);
  const logo = JSON.parse(LOGO.exec(html)[1]);
  assert.ok(logo.startsWith("data:image/svg+xml;base64,"), `${name}: the Google logo is an SVG data address, not ${JSON.stringify(logo.slice(0, 40))}`);
  const svg = Buffer.from(logo.split(",")[1], "base64").toString("utf8");
  assert.match(svg, /<svg[\s>]/, `${name}: the logo decodes to an SVG`);
  maps++;
}
assert.ok(maps >= 2, `found ${maps} saved map pages; expected the street maps at least`);
console.log(`embed-google-logo: ok (${maps} map pages)`);
