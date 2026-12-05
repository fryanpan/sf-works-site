#!/usr/bin/env node
// Bring the live preview checkout up to origin/main without touching the files the board's docs are bound to.
//
//   npm run live:sync
//
// The live checkout (README, "Live preview") holds board docs' files with edits that have not been deployed yet. After
// a deploy, main carries an older copy of those same files, so `git pull` refuses, and `git stash` would put the old
// text on disk for a moment, which the board reads back. The checkout never holds commits of its own, so instead:
// every file main changed that has no local edit here is written from main; every file with a local edit keeps it
// (the board's text is the newer one); then HEAD and the index move to origin/main, leaving the working files alone.

import { execFileSync } from "node:child_process";

const git = (args, opts = {}) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, ...opts });
const REPO = git(["rev-parse", "--show-toplevel"]).trim();
const g = (args, opts) => git(args, { cwd: REPO, ...opts });

g(["fetch", "origin", "main"], { stdio: "inherit" });
const ahead = g(["rev-list", "--count", "origin/main..HEAD"]).trim();
if (ahead !== "0") {
  console.error(`live:sync: this checkout has ${ahead} commit(s) main lacks; it should hold none. Nothing was changed.`);
  process.exit(1);
}
const dirty = new Set(g(["status", "--porcelain", "--untracked-files=all"]).split("\n").filter(Boolean)
  .map((l) => l.slice(3).replace(/^.* -> /, "")));
const moved = g(["diff", "--name-only", "--no-renames", "HEAD", "origin/main"]).split("\n").filter(Boolean);
const take = moved.filter((f) => !dirty.has(f));
const kept = moved.filter((f) => dirty.has(f));
// Files main deleted are removed by the reset below only from the index; remove them on disk too when unedited.
for (let i = 0; i < take.length; i += 200) {
  const batch = take.slice(i, i + 200);
  const onMain = batch.filter((f) => { try { g(["cat-file", "-e", `origin/main:${f}`]); return true; } catch { return false; } });
  if (onMain.length) g(["checkout", "origin/main", "--", ...onMain]);
  const gone = batch.filter((f) => !onMain.includes(f));
  if (gone.length) g(["rm", "--quiet", "--", ...gone]);
}
g(["reset", "--quiet", "--mixed", "origin/main"]);
console.log(`live:sync: at ${g(["rev-parse", "--short", "HEAD"]).trim()}; ${take.length} file(s) updated from main, ${kept.length} kept with local edits${kept.length ? ":\n  " + kept.join("\n  ") : ""}`);
