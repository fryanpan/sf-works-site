#!/usr/bin/env node
// The site writes American English, so no text a reader sees says "colour" (the Muni crowding key once said
// "Colour:"). Reads the page code (src/), the doc components (content/**/components) and the saved figure pages
// (data/embeds), drops comments, and flags "colour", "colours", "coloured" or "colouring" left in what remains, other
// than a code name: a function call, an object key, a property or a variable (colour(...), colours:, C.colours,
// var colour = ...). Comments may keep their British spelling; they are not on the page.
//
//   node site/tests/american-color-test.mjs
import fs from "node:fs";
import path from "node:path";

const SITE = path.resolve(import.meta.dirname, "..");
// Skipped until the Street Safety map's own work changes them: src/safety-map/ ("too few to colour" on the
// through-traffic card) and the injuries figure page that map's build writes (data/embeds/hin-people-injuries.html).
const SKIP = [path.join(SITE, "src", "safety-map") + path.sep, path.join(SITE, "data", "embeds", "hin-people-injuries.html")];

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") yield* walk(p); }
    else yield p;
  }
}
const files = [
  ...walk(path.join(SITE, "src")),
  ...[...walk(path.join(SITE, "content"))].filter((p) => p.includes(`${path.sep}components${path.sep}`)),
  ...[...walk(path.join(SITE, "data", "embeds"))].filter((p) => p.endsWith(".html")),
].filter((p) => /\.(mjs|js|ts|html)$/.test(p) && !SKIP.some((s) => p.startsWith(s)));

/** The text with its comments blanked out, keeping line numbers. */
function uncommented(s) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return s
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[\s;{}(,])\/\/[^\n]*/g, (m, pre) => pre + blank(m.slice(pre.length)));
}

const WORD = /\b[Cc]olou?r(?:s|ed|ing)?\b/g;
const bad = [];
for (const f of files) {
  const raw = fs.readFileSync(f, "utf8");
  if (raw.startsWith("version https://git-lfs")) continue;
  const lines = uncommented(raw).split("\n");
  lines.forEach((line, i) => {
    for (const m of line.matchAll(WORD)) {
      if (!/ou/.test(m[0])) continue;
      const before = line.slice(0, m.index), after = line.slice(m.index + m[0].length);
      if (/\.$/.test(before) || /^\s*(\(|\.|\[|=[^=])/.test(after)) continue; // a call, property or variable
      if (/^\s*:/.test(after) && /(^\s*|[{,]\s*)$/.test(before)) continue; // an object key
      bad.push(`${path.relative(SITE, f)}:${i + 1}: …${line.slice(Math.max(0, m.index - 50), m.index + 40).trim()}…`);
    }
  });
}
if (bad.length) {
  console.error(`FAIL ${bad.length} British "colour" in text a reader sees; the site spells it "color":\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
console.log(`american-color: ok (${files.length} files)`);
