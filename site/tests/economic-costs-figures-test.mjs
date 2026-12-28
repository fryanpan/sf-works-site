#!/usr/bin/env node
// Tests that the Safer Streets white paper's two costs pages print the crash, driving and
// health figures analysis/economic-costs/economic_costs.py computes, after the rounding each page uses. A page once printed a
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
function checkBar(page, text, label, actual = r.health) {
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = find(page, text, new RegExp(`"k": "${esc}", "v": ([\\d.]+), "lab": "\\$([\\d.]+)([MB])"`), `the "${label}" bar`);
  if (!m) return;
  check(`${page} chart "${label}" v`, m[1], actual, 1e9, 2);
  check(`${page} chart "${label}" lab`, m[2], actual, UNIT[m[3]], 2);
}
// Finds a sentence and checks each dollar figure in it, in order. "{usd}" in the sentence stands for a figure.
const USD = "\\$([\\d.]+) ?(million|billion|M|B)";
function checkDollars(page, text, sentence, actuals) {
  const source = sentence.split("{usd}").map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ +/g, " +")).join(USD);
  const m = find(page, text, new RegExp(source), `"${sentence}"`);
  if (m) actuals.forEach((a, i) => check(`${page} "${sentence}", figure ${i + 1}`, m[2 * i + 1], a, UNIT[m[2 * i + 2]]));
}
const ksi = r.ksi_collisions, other = r.other_collisions, driving = r.driving, cause = r.driving_by_cause;

// ---- costs.mdx ----
{
  const p = "costs.mdx", t = read(p);
  checkBar(p, t, "Health we'd gain at 40% car trips");
  checkBar(p, t, "KSI collisions", ksi);
  checkBar(p, t, "All other collisions", other);
  checkBar(p, t, "Other: congestion, climate, air, noise", driving);
  checkDollars(p, t, "The crash bars, {usd} a year", [ksi + other]);
  checkDollars(p, t, "congestion {usd}, climate {usd}, air {usd} and noise {usd}", [cause.congestion, cause.climate, cause.air, cause.noise]);
  // Printed to the hundred million.
  const o = find(p, t, /take on another \$(\d+)M in other costs/, "the other costs sentence");
  if (o && num(o[1]) !== Math.round(driving / 1e8) * 100) failures.push(`${p} other costs: page prints $${o[1]}M, script gives $${Math.round(driving / 1e6)}M`);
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
  checkDollars(p, t, "Crashes and driving cost SF about {usd} a year", [r.total]);
  checkDollars(p, t, "under How I Built It: {usd} + {usd} + {usd}", [ksi, other, driving]);
  checkDollars(p, t, "Deaths and severe injuries are {usd} of that", [ksi]);
  checkDollars(p, t, "cost about four fifths as much, {usd}", [other]);
  checkDollars(p, t, "come to {usd}, about three times", [ksi + other]);
  for (const [label, a] of [["Deaths and severe injuries", ksi], ["Other injuries and property damage", other], ["Congestion, climate, air, noise", driving]]) {
    checkBar(p, t, label, a);
    checkDollars(p, t, `| ${label} | {usd} |`, [a]);
  }
  checkDollars(p, t, "congestion $0.147 ({usd}), climate $0.113 ({usd}), air pollution $0.013", [cause.congestion, cause.climate]);
  checkDollars(p, t, "all-locations rate) ({usd}) and noise $0.002 ({usd})", [cause.air, cause.noise]);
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

assert.deepEqual(failures, [], `cost figures disagree with economic_costs.py:\n  ${failures.join("\n  ")}`);
console.log(`economic-costs-figures-test: both pages match economic_costs.py (${Math.round(r.deaths_avoided)} deaths, $${Math.round(r.health / 1e6)}M in health, $${(r.total / 1e9).toFixed(1)}B in crashes and driving)`);
