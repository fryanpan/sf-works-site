// tests/unpublished-pages-test.mjs, which gates each release, still catches what it is there for. It reads each file of
// the build once and skips the ones with no link or unpublished address in them, so this plants each kind of leak in a
// small made-up build, one at a time, and the check must fail and name it. A clean build passes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEST = path.join(import.meta.dirname, "unpublished-pages-test.mjs");
const CLEAN = {
  "index.html": '<a href="/transportation/comfort-map/">Map</a><img src="/front/muni.webp">',
  "transportation/index.html": '<meta http-equiv="refresh" content="0; url=/">',
  "transportation/comfort-map/blocks.json": '{"d":[1,2,3],"name":"Señor Sisig"}',
  "sitemap.xml": "<loc>https://sf-works.org/transportation/comfort-map</loc>",
};
function run(extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "unpublished-"));
  try {
    for (const [f, text] of Object.entries({ ...CLEAN, ...extra })) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, f), text);
    }
    const r = spawnSync(process.execPath, [TEST, dir], { encoding: "utf8" });
    return { ok: r.status === 0, said: r.stdout + r.stderr };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const clean = run({});
assert.ok(clean.ok, `a clean build passes: ${clean.said}`);
const PAPER = "transportation/safer-streets-whitepaper";
for (const [what, extra, says] of [
  ["an unpublished page that was built", { "transportation/speed-cameras/index.html": "<p>Post</p>" }, "/transportation/speed-cameras is built"],
  ["a link to one", { "a.html": '<a href="/transportation/fix-explorer/">x</a>' }, "a.html links to /transportation/fix-explorer"],
  ["a full address in a data file", { "data/x.json": '{"u":"https://sf-works.org/transportation/speed-cameras"}' }, "data/x.json links to /transportation/speed-cameras"],
  ["a bare address in a text file", { "llms.txt": "See /deliberation\n" }, "llms.txt links to /deliberation"],
  ["a relative link from the same folder", { [`${PAPER}/index.html`]: '<a href="part-2/">Part 2</a>' }, `${PAPER}/index.html links to /${PAPER}/part-2`],
  ["a link to the Mobility index", { "b.html": '<a href="/transportation/">Mobility</a>' }, "b.html links to /transportation:"],
  ["the Mobility index in a menu", { "c.html": '<option value="/transportation">Mobility</option>' }, "c.html links to /transportation:"],
  ["the Mobility index in the sitemap", { "sitemap.xml": "<loc>https://sf-works.org/transportation</loc>" }, "sitemap.xml links to /transportation:"],
  ["a link to another topic", { "d.html": '<a href="/housing/">Housing</a>' }, "d.html links to /housing, a topic other than transportation"],
  ["another topic in the sitemap", { "sitemap.xml": "<loc>https://sf-works.org/permits</loc>" }, "sitemap.xml links to /permits"],
  ["a Topics menu", { "index.html": '<button id="menu-topics">Topics</button>' }, "the front page has a Topics menu"],
]) {
  const r = run(extra);
  assert.ok(!r.ok, `${what} fails the check`);
  assert.ok(r.said.includes(says), `${what}: the check says "${says}". It said: ${r.said.slice(0, 600)}`);
}
console.log("unpublished-pages-catches-test: a clean build passes and each of 11 leaks fails by name");
