#!/usr/bin/env node
// The comfort map's grey street casing is thin at whole-city zoom and full width from zoom 13. Bryan, 2026-12-13, asked
// whether to thin it because at city zoom it muddied the lines' colour: "Thin it out".
//
//   node site/tests/comfort-casing-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../scripts/lib/repo.mjs";

let n = 0;
for (const f of ["tools/travel/comfort-map.html", "site/data/comfort-map/page.html"]) {
  const t = fs.readFileSync(path.join(ROOT, f), "utf8");
  const a = t.indexOf("var CASE = {"), b = t.indexOf("function streetCasings", a);
  assert.ok(a > 0 && b > a, `${f}: the casing code isn't where the test expects it`);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(t.slice(a, b) + "\nthis.widen = widen;", ctx);
  // the walk layer's width: 1.1 px at zoom 11, 2.2 at 13, 4 at 15
  const w = ctx.widen(["interpolate", ["linear"], ["zoom"], 11, 1.1, 13, 2.2, 15, 4]);
  const at = (z) => w[w.indexOf(z) + 1];
  assert.ok(at(11) - 1.1 <= 0.6 + 1e-9, `${f}: the casing adds ${(at(11) - 1.1).toFixed(2)} px at city zoom (11), more than 0.6`); n++;
  assert.equal(+(at(13) - 2.2).toFixed(6), 2, `${f}: the casing isn't 2 px wider at zoom 13`); n++;
  assert.equal(+(at(15) - 4).toFixed(6), 2, `${f}: the casing isn't 2 px wider at zoom 15`); n++;
}
console.log(`comfort-casing-test: ${n} passed`);
