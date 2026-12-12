// scripts/check-public.mjs refuses a page that names a private folder, and lets a public address that only contains the
// same word pass. Part 1.7 cites the WHO's Global Plan, whose address runs through "health-topics/", which the check
// used to read as the private repo's topics/ folder.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.join(import.meta.dirname, "..", "scripts", "check-public.mjs");
let fail = 0;
const check = (ok, what) => { if (!ok) { fail++; console.error("FAIL: " + what); } };

function run(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-public-"));
  try {
    fs.writeFileSync(path.join(dir, "page.mdx"), text);
    execFileSync(process.execPath, [SCRIPT], { env: { ...process.env, CHECK_PUBLIC_ROOT: dir }, stdio: "pipe" });
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

check(run("[Global Plan](https://cdn.who.int/media/docs/default-source/documents/health-topics/road-traffic-injuries/plan.pdf)"),
  "a public address through health-topics/ passes");
check(run("See release-notes/ and site.proposals/ on their own sites."), "a longer folder name that ends in a private one passes");
check(!run("From research/topics/sf-civic-data.md"), "a link into the private topics/ folder fails");
check(!run("topics/sf-civic-data.md"), "a bare topics/ path fails");
check(!run("see notes/2026-12/draft.md"), "a notes/ path fails");
check(!run("../../sf-works/research"), "a path out of the repo fails");

if (fail) { console.error(`${fail} failed`); process.exit(1); }
console.log("check-public-test: private folders fail, public addresses that contain the word pass");
