// Muni data for embedding, under /embed/muni/. Kept out of the sitemap and marked noindex.
//
// /embed/muni/peak.js: the white paper's rush-hour maps (the muni-key embed), weekday peak-hour
// crowding and excess wait on every stop to stop stretch of every line. Its data is site/data/muni-peak.json, which
// the daily refresh rebuilds (the muni-peak step, tools/muni/muni-ewt/muni_peak_data.py, which describes the file).
// It is published as a script that sets window.SFW_MUNI_PEAK rather than as JSON, because a board doc's frame has an
// opaque origin and its fetch() never answers, while a <script src> loads from any origin.

import fs from "node:fs";
import nodePath from "node:path";

const DATA = nodePath.join(import.meta.dirname, "..", "..", "data", "muni-peak.json");

export const path = "/embed/muni";
export const file = "embed/muni/index.html";
// Kept out of the sitemap by the build (scripts/site-files.mjs skips `asset`).
export const asset = true;
export const sitemap = false;

export function render() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Muni Data for Embedding — SF Works</title>
<style>body { font-family: system-ui, sans-serif; margin: 24px 16px; background: #ffffff; color: #15181c; }</style>
</head>
<body>
<h1>Muni data for embedding</h1>
<ul>
<li><a href="/embed/muni/peak.js">peak.js</a>: weekday rush-hour standing room and excess wait on every stretch of every line, as <code>window.SFW_MUNI_PEAK</code></li>
</ul>
</body>
</html>
`;
}

/** The data as a script; the JSON is parsed and written back so a broken file fails the build, not the embed. */
export function pages() {
  const d = JSON.parse(fs.readFileSync(DATA, "utf8"));
  const js = `window.SFW_MUNI_PEAK=${JSON.stringify(d)};\n`;
  return [{ path: "/embed/muni/peak.js", file: "embed/muni/peak.js", html: Buffer.from(js), sitemap: false }];
}
