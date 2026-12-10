#!/usr/bin/env node
// Tests that each Muni page shows one date up top (Bryan, 2026-12-05: "why does it show two updates at dates up top?").
// The draft band's "Data updated <read date>" is the only date between the page's <h1> and its first section, and the
// date is the one the pipeline wrote to muni.json as `read`.
//
//   node site/tests/muni-dates-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";
const P = (f) => path.join(ROOT, "site", "src", "pages", f);
const { data } = await import(path.join(ROOT, "site", "src", "muni.mjs"));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const read = `${+data.read.slice(8, 10)} ${MONTHS[+data.read.slice(5, 7) - 1]} ${data.read.slice(0, 4)}`;
const DATE = new RegExp(`\\b\\d{1,2} (${MONTHS.join("|")}) \\d{4}\\b`, "g");

for (const f of ["transportation-muni.mjs", "transportation-muni-performance.mjs", "transportation-muni-lines.mjs", "transportation-muni-line.mjs", "transportation-muni-about.mjs"]) {
  const html = (await import(P(f))).render();
  const h1 = html.indexOf("</h1>");
  assert.ok(h1 > -1, `${f}: no <h1>`);
  const end = html.indexOf("<h2", h1);
  const top = html.slice(h1, end === -1 ? undefined : end).replace(/<script[\s\S]*?<\/script>/g, "");
  assert.equal((top.match(/Data updated/g) || []).length, 1, `${f}: expected one "Data updated" line up top`);
  assert.doesNotMatch(top, /Data through/, `${f}: a second date line ("Data through") is back up top`);
  assert.deepEqual(top.match(DATE), [read], `${f}: the one date up top should be the read date, ${read}`);
}
console.log("muni-dates-test: ok");
