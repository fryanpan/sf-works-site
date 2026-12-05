#!/usr/bin/env node
// Bring the live preview checkout up to origin/main without touching the files the board's docs are bound to.
//
//   npm run live:sync
//
// The live checkout (README, "Live preview") holds board docs' files with edits that have not been deployed yet, so a
// plain `git pull` refuses whenever main changed one of them, and `git stash` would put the old text on disk for a
// moment, which the board reads back. So: fetch; for each locally changed file whose bytes already equal origin/main's
// (a page that was just deployed), stage it, which makes it clean against the merge; then fast-forward. A changed file
// that differs from main is left as it is, and if main also changed it the fast-forward stops and names it, with
// nothing on disk touched.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const git = (args, opts = {}) => execFileSync("git", args, { encoding: "utf8", ...opts });
const REPO = git(["rev-parse", "--show-toplevel"]).trim();
const g = (args, opts) => git(args, { cwd: REPO, ...opts });

g(["fetch", "origin", "main"], { stdio: "inherit" });
const changed = g(["status", "--porcelain", "--untracked-files=all"]).split("\n").filter(Boolean)
  .map((l) => l.slice(3).replace(/^.* -> /, ""));
let staged = 0;
for (const f of changed) {
  const full = path.join(REPO, f);
  if (!fs.existsSync(full)) continue;
  let main;
  try {
    main = execFileSync("git", ["show", `origin/main:${f}`], { cwd: REPO, maxBuffer: 1 << 30 });
  } catch {
    continue; // not on main
  }
  // An LFS file is a pointer on main; compare what `git add` would store.
  const stored = execFileSync("git", ["hash-object", "--path", f, full], { cwd: REPO, encoding: "utf8" }).trim();
  const onMain = g(["rev-parse", `origin/main:${f}`]).trim();
  if (stored === onMain || fs.readFileSync(full).equals(main)) {
    g(["add", "--", f]);
    staged++;
  }
}
try {
  g(["merge", "--ff-only", "origin/main"], { stdio: "inherit" });
} catch {
  console.error("live:sync: main changed a file that also has undeployed edits here; deploy or resolve it first. Nothing on disk was changed.");
  process.exit(1);
}
// The staged copies now match HEAD; leave the index matching too.
g(["reset", "--quiet"]);
console.log(`live:sync: at ${g(["rev-parse", "--short", "HEAD"]).trim()}, ${staged} deployed file(s) matched main`);
