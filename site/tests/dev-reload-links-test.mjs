// The dev server reloads when a board doc's bound file changes through a link in content/ (Bryan, 2026-12-14: "as I
// edit the mdx doc, I can have a dev server also update live"). linkTargets finds the folders links point into.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { linkTargets } from "../scripts/dev-reload.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "links-"));
const bound = path.join(tmp, "bound", "part-1"), content = path.join(tmp, "content", "part-1");
fs.mkdirSync(bound, { recursive: true }); fs.mkdirSync(content, { recursive: true });
fs.writeFileSync(path.join(bound, "a.mdx"), "x");
fs.symlinkSync(path.join(bound, "a.mdx"), path.join(content, "a.mdx"));
fs.writeFileSync(path.join(content, "plain.mdx"), "y");
const got = linkTargets([path.join(tmp, "content") + path.sep]);
assert.deepEqual(got, [fs.realpathSync(bound) + path.sep], "the linked file's folder is watched, and only it");
fs.rmSync(tmp, { recursive: true, force: true });
console.log("dev-reload-links: ok");
