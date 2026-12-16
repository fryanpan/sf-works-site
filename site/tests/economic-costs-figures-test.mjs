#!/usr/bin/env node
// Tests that the Safer Streets white paper's two costs pages print the health figures
// analysis/economic-costs/economic_costs.py computes, after the rounding each page uses. A page once printed a
// hand-computed range; this fails whenever a page's figure and the script's disagree.
//
//   node site/tests/economic-costs-figures-test.mjs [pages-dir]
//
// pages-dir defaults to site/content/transportation/safer-streets-whitepaper/part-1 and must hold costs.mdx and
// economic-costs.mdx. Each figure is compared at the precision the page prints it: "$548M" to the million,
// "$1.0B" to a tenth of a billion, a chart value of 0.548 to a thousandth of a billion.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { ROOT } from "../scripts/lib/repo.mjs";

const dir = path.resolve(process.argv[2] || path.join(ROOT, "site", "content", "transportation", "safer-streets-whitepaper", "part-1"));
const script = path.join(ROOT, "analysis", "economic-costs", "economic_costs.py");
const r = JSON.parse(execFileSync("python3", [script, "--json"], { encoding: "utf8" }));
const range = r.health_range;
const trips = r.health_detail.trips;

const read = (name) => fs.readFileSync(path.join(dir, name), "utf8");
const decimals = (s) => (s.split(".")[1] || "").length;
const num = (s) => Number(s.replace(/,/g, ""));
const UNIT = { M: 1e6, B: 1e9, million: 1e6, billion: 1e9 };

const failures = [];
const UNIT_NAME = { 1: "", 1e6: " million", 1e9: " billion" };
const sigFigs = (s) => s.replace(/[,.]/g, "").replace(/^0+/, "").length;
function check(what, printed, actual, unit = 1, minSig = 1) {
  // The script's figure, rounded the way the page printed it. The headline health figure must carry at least two
  // significant figures, so a page that rounds $548M to "$1B" or "0.5" can't pass by printing less.
  const d = decimals(printed);
  const expected = Math.round((actual / unit) * 10 ** d) / 10 ** d;
  const u = UNIT_NAME[unit];
  if (num(printed) !== expected) failures.push(`${what}: page prints ${printed}${u}, script gives ${expected.toFixed(d)}${u}`);
  else if (sigFigs(printed) < minSig) failures.push(`${what}: page prints ${printed}${u}, fewer than ${minSig} significant figures`);
}
function find(page, text, re, what) {
  const m = text.match(re);
  if (!m) failures.push(`${page}: can't find ${what} (${re}); if the sentence was reworded, update this test`);
  return m;
}
function checkBar(page, text, label) {
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = find(page, text, new RegExp(`"k": "${esc}", "v": ([\\d.]+), "lab": "\\$([\\d.]+)([MB])"`), `the "${label}" bar`);
  if (!m) return;
  check(`${page} chart "${label}" v`, m[1], r.health, 1e9, 2);
  check(`${page} chart "${label}" lab`, m[2], r.health, UNIT[m[3]], 2);
}

// ---- costs.mdx ----
{
  const p = "costs.mdx", t = read(p);
  checkBar(p, t, "Health we'd gain at 40% car trips");
  const m = find(p, t, /about (\d+) fewer deaths a year, or \$([\d.]+) to \$([\d.]+) (billion|million)/, "the deaths and range footnote");
  if (m) {
    check(`${p} deaths a year`, m[1], r.deaths_avoided);
    check(`${p} range low`, m[2], range.dollars.p5, UNIT[m[4]]);
    check(`${p} range high`, m[3], range.dollars.p95, UNIT[m[4]]);
  }
  const s = find(p, t, /premature deaths by \$([\d.]+) (million|billion) a year/, "the premature deaths sentence");
  if (s) check(`${p} premature deaths sentence`, s[1], r.health, UNIT[s[2]], 2);
}

// ---- economic-costs.mdx ----
{
  const p = "economic-costs.mdx", t = read(p);
  // the health bar: its label names the deaths range, and it carries the dollar range (Bryan's edits, 2026-12-16)
  const bar = find(p, t, /"k": "Health gain \((\d+) to (\d+) fewer deaths\)", "v": ([\d.]+), "lo": ([\d.]+), "hi": ([\d.]+), "lab": "\$([\d.]+)([MB]) \(\$([\d.]+)([MB]) to \$([\d.]+)([MB])\)"/, "the health bar");
  if (bar) {
    check(`${p} chart deaths low`, bar[1], range.deaths.p5);
    check(`${p} chart deaths high`, bar[2], range.deaths.p95);
    check(`${p} chart v`, bar[3], r.health, 1e9, 2);
    check(`${p} chart lo`, bar[4], range.dollars.p5, 1e9);
    check(`${p} chart hi`, bar[5], range.dollars.p95, 1e9);
    check(`${p} chart lab`, bar[6], r.health, UNIT[bar[7]], 2);
    check(`${p} chart lab low`, bar[8], range.dollars.p5, UNIT[bar[9]]);
    check(`${p} chart lab high`, bar[10], range.dollars.p95, UNIT[bar[11]]);
  }
  const row = find(p, t, /\| Health we'd gain at 40% car trips\s*\| \$([\d.]+)([MB]) \(\$([\d.]+)([MB]) to \$([\d.]+)([MB])\)\s*\|[^|\n]*?About (\d+) fewer deaths a year \((\d+) to (\d+)\)/, "the table's Health row");
  if (row) {
    check(`${p} table Health`, row[1], r.health, UNIT[row[2]], 2);
    check(`${p} table Health low`, row[3], range.dollars.p5, UNIT[row[4]]);
    check(`${p} table Health high`, row[5], range.dollars.p95, UNIT[row[6]]);
    check(`${p} table deaths`, row[7], r.deaths_avoided);
    check(`${p} table deaths low`, row[8], range.deaths.p5);
    check(`${p} table deaths high`, row[9], range.deaths.p95);
  }
  const tr = find(p, t, /([\d,]+) new walks, ([\d,]+) bike rides and ([\d,]+) transit trips/, "the weekday trips");
  if (tr) {
    // Printed to the thousand.
    for (const [i, k] of [[1, "walk"], [2, "bike"], [3, "transit"]]) {
      const expected = Math.round(trips[k] / 1000) * 1000;
      if (num(tr[i]) !== expected) failures.push(`${p} ${k} trips: page prints ${tr[i]}, script gives ${expected.toLocaleString("en-US")}`);
    }
  }
  // the summary's health line: the figure and its range
  const s = find(p, t, /we'd gain about \$([\d.]+) (million|billion) a year in health\*\* \(between \$([\d.]+) (million|billion) and \$([\d.]+) (million|billion)\)/, "the summary's health line");
  if (s) {
    check(`${p} summary health`, s[1], r.health, UNIT[s[2]], 2);
    check(`${p} summary health low`, s[3], range.dollars.p5, UNIT[s[4]]);
    check(`${p} summary health high`, s[5], range.dollars.p95, UNIT[s[6]]);
  }
}

assert.deepEqual(failures, [], `health figures disagree with economic_costs.py:\n  ${failures.join("\n  ")}`);
console.log(`economic-costs-figures-test: both pages match economic_costs.py (${Math.round(r.deaths_avoided)} deaths, $${Math.round(r.health / 1e6)}M)`);
