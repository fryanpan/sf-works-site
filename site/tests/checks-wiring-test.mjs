#!/usr/bin/env node
// Holds how .github/workflows/checks.yml splits the browser tests over machines: a split that loses a part would pass
// with that part never run. Here:
//   - every group a step runs in is in the browser job's matrix, and every group in the matrix has a step;
//   - a group run with --shard i/n has all n of its shards, each once;
//   - the url-selection jobs together name every tool tests/url-selection-browser-test.mjs picks in, and its suites.
//
//   node site/tests/checks-wiring-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { ROOT } from "../scripts/lib/repo.mjs";

const { browser } = yaml.load(fs.readFileSync(path.join(ROOT, ".github/workflows/checks.yml"), "utf8")).jobs;
const jobs = browser.strategy.matrix.include;
const groups = new Set(jobs.map((j) => j.group));
const named = new Set(browser.steps.flatMap((s) => [...String(s.if ?? "").matchAll(/matrix\.group == '([\w-]+)'/g)].map((m) => m[1])));
assert.deepEqual([...named].sort(), [...groups].sort(), "the groups the steps run in are the matrix's groups");

for (const g of groups) {
  const shards = jobs.filter((j) => j.group === g).map((j) => /--shard (\d+)\/(\d+)/.exec(j.args)).filter(Boolean);
  if (!shards.length) continue;
  const n = +shards[0][2];
  assert.ok(shards.every((s) => +s[2] === n), `${g}: every shard is of the same number`);
  assert.deepEqual(shards.map((s) => +s[1]).sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i + 1), `${g}: shards 1 to ${n}, each once`);
}
// a step held to one shard names a shard the matrix has
for (const s of browser.steps) {
  const at = /matrix\.group == '([\w-]+)' && matrix\.args == '([^']*)'/.exec(String(s.if ?? ""));
  if (at) assert.ok(jobs.some((j) => j.group === at[1] && j.args === at[2]), `"${s.name}" runs in ${at[1]} ${at[2]}, which the matrix has`);
}

const src = fs.readFileSync(path.join(ROOT, "site/tests/url-selection-browser-test.mjs"), "utf8");
const usage = /url-selection-browser-test\.mjs \[([\w|-]+) \.\.\.\]/.exec(src)[1].split("|");
const picks = [...src.matchAll(/^await (?:run|tool|only)\("(\w+)"/gm)].map((m) => m[1]);
assert.deepEqual(jobs.filter((j) => j.group === "url-selection").flatMap((j) => j.args.split(" ")).sort(), usage.slice().sort(), "the url-selection jobs run every tool and suite, each once");
assert.ok(picks.length > 0 && picks.every((p) => usage.includes(p)), `the tools picked in are all in the usage line (${picks.join(", ")})`);
console.log(`checks-wiring-test: ok (${groups.size} groups, ${jobs.length} browser jobs)`);
