#!/usr/bin/env node
// Tests that three figures in Part 1 of the Safer Streets white paper, once typed into the pages by hand, are the
// figures their generators in analysis/whitepaper-figures/ compute:
//
//   surveys.mdx        "What People Want vs. What The City Works On": the four counts (people in collisions a day,
//                      hurt a day, severely injured a week, killed a month) are surveys_focus.py's labels, and the
//                      footnote's "about N hurt" and "about N cars damaged", where the page prints them. The counts
//                      come from out/whitepaper-figures/surveys-focus.json, which records the DataSF reads, after
//                      `surveys_focus.py --offline` confirms the file matches its own reads (no network here).
//   comfort-score.mdx  "San Francisco Corners by Walking Grade": every bar is corners_by_grade.py's count from the
//                      comfort map's data, and the sentence "N of the M corners graded get an A ... and K get an F".
//   convenience.mdx    "Share for whom a trip is competitive, by scenario": every point and end label is
//                      convenience_curve.py's, from the map's own p_curve(); and the prose's 2.4x and 1.1x, where
//                      printed, are the map's Expensive Paid Parking and Easy Car Access centres. The page must carry
//                      the chart or that prose.
//
//   node site/tests/whitepaper-figures-test.mjs [pages-dir]
//
// pages-dir defaults to site/content/transportation/safer-streets-whitepaper/part-1.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

import { ROOT } from "../scripts/lib/repo.mjs";

const dir = path.resolve(process.argv[2] || path.join(ROOT, "site", "content", "transportation", "safer-streets-whitepaper", "part-1"));
const gen = (name, ...args) => execFileSync("python3", [path.join(ROOT, "analysis", "whitepaper-figures", name), ...args], { encoding: "utf8" });
const read = (name) => fs.readFileSync(path.join(dir, name), "utf8");
const num = (s) => Number(s.replace(/,/g, ""));

let passes = 0;
const failures = [];
const check = (ok, what) => { if (ok) passes++; else failures.push(what); console.log((ok ? "  ok   " : "  FAIL ") + what); };

// A PlotChart's data object, found by the start of its title; null when the page has no such chart.
function chartData(text, title) {
  const esc = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = text.match(new RegExp(`title="${esc}[^"]*"\\s*\\n\\s*data=\\{(\\{.*?\\})\\}\\s*\\n`, "s"));
  return m ? JSON.parse(m[1]) : null;
}

// ---- surveys.mdx ----
{
  const p = "surveys.mdx", t = read(p);
  gen("surveys_focus.py", "--offline");
  const S = JSON.parse(fs.readFileSync(path.join(ROOT, "out", "whitepaper-figures", "surveys-focus.json"), "utf8"));
  const d = chartData(t, "What People Want vs. What The City Works On");
  check(d !== null, `${p}: the "What People Want vs. What The City Works On" chart is on the page`);
  if (d) {
    for (const [tier, want] of Object.entries(S.labels)) {
      const row = (d.t || []).find((x) => x.k === tier);
      const lab = row && (d.c || []).find((x) => x.y === row.y);
      check(lab && lab.t === want, `${p}: the "${tier}" tier reads "${want}" (page: "${lab ? lab.t : "no label"}")`);
    }
  }
  const hurt = t.match(/is about (\d+) hurt/);
  if (hurt) check(num(hurt[1]) === S.footnote.hurt_per_day, `${p}: footnote "about ${hurt[1]} hurt" a day is ${S.footnote.hurt_per_day}`);
  const cars = t.match(/about (\d+) cars damaged/);
  if (cars) check(num(cars[1]) === S.footnote.cars_damaged_per_day, `${p}: footnote "about ${cars[1]} cars damaged" a day is ${S.footnote.cars_damaged_per_day}`);
}

// ---- comfort-score.mdx ----
{
  const p = "comfort-score.mdx", t = read(p);
  const G = JSON.parse(gen("corners_by_grade.py", "--json"));
  const d = chartData(t, "San Francisco Corners by Walking Grade");
  check(d !== null, `${p}: the corners-by-grade chart is on the page`);
  if (d) check(isDeepStrictEqual(d.a, G.chart.a), `${p}: every bar is the comfort map's count (${JSON.stringify(G.by_grade)})`);
  const m = t.match(/([\d,]+) of the ([\d,]+) corners graded get an A for walking, and ([\d,]+) get an F/);
  check(!!m, `${p}: the sentence "N of the M corners graded get an A ... and K get an F" is on the page`);
  if (m) {
    check(num(m[1]) === G.by_grade.A, `${p}: ${m[1]} corners get an A (map: ${G.by_grade.A})`);
    check(num(m[2]) === G.graded, `${p}: ${m[2]} corners graded (map: ${G.graded})`);
    check(num(m[3]) === G.by_grade.F, `${p}: ${m[3]} corners get an F (map: ${G.by_grade.F})`);
  }
}

// ---- convenience.mdx ----
{
  const p = "convenience.mdx", t = read(p);
  const K = JSON.parse(gen("convenience_curve.py", "--json"));
  const d = chartData(t, "Share for whom a trip is competitive");
  if (d) {
    check(isDeepStrictEqual(d.a, K.chart.a), `${p}: every point of the scenario curves is p_curve()'s (${K.chart.a.length} points)`);
    check(isDeepStrictEqual(d.l, K.chart.l), `${p}: each curve's end label sits on its last point`);
  }
  const paid = t.match(/pay for parking at work might shift the threshold to ([\d.]+)x/);
  if (paid) check(Number(paid[1]) === K.centres["Expensive Paid Parking"], `${p}: paid parking's ${paid[1]}x is the map's centre (${K.centres["Expensive Paid Parking"]})`);
  const easy = t.match(/easy access to a car might shift it to ([\d.]+)x/);
  if (easy) check(Number(easy[1]) === K.centres["Easy Car Access"], `${p}: easy car access's ${easy[1]}x is the map's centre (${K.centres["Easy Car Access"]})`);
  check(!!(d || paid || easy), `${p}: carries the scenario chart or the 2.4x and 1.1x sentences; if they were reworded, update this test`);
}

console.log(`\n${passes} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Each page figure must be what its generator in analysis/whitepaper-figures/ gives: fix the page or the script, not this test.");
  process.exit(1);
}
