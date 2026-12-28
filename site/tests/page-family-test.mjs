// The build draws its two largest sets of pages in threads of their own (scripts/lib/page-family.mjs). A thread must give
// exactly what the module's own pages() gives, and a page that fails to draw must stop the build, not go missing from it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { familyInThread } from "../scripts/lib/page-family.mjs";
import { OWN_THREAD } from "../scripts/site-files.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "page-family-"));
const made = (name, code) => { const f = path.join(dir, name); fs.writeFileSync(f, code); return pathToFileURL(f).href; };
try {
  const good = made("good.mjs", `export function* pages() {
    yield { path: "/a", file: "a/index.html", html: "<p>Señor</p>" };
    yield { path: "/b.jpg", file: "b.jpg", html: Buffer.from([0, 255, 7]), sitemap: false };
  }`);
  const pages = await familyInThread(good);
  assert.deepEqual(pages, [...(await import(good)).pages()], "the same pages in the same order");
  assert.ok(Buffer.isBuffer(pages[1].html), "a file published as it is comes back a Buffer");

  // A set shared between threads: each draws its part, and the parts joined in order are the whole set.
  const parts = made("parts.mjs", `const ALL = ["a", "b", "c"].map((x) => ({ path: "/" + x, file: x + ".html", html: x }));
  export const pages = (part = 0, of = 1) => ALL.filter((_, i) => Math.floor((i * of) / ALL.length) === part);
  export const others = () => ALL.slice(1);`);
  assert.deepEqual((await Promise.all([0, 1].map((k) => familyInThread(parts, { args: [k, 2] })))).flat(), (await import(parts)).pages());
  assert.deepEqual(await familyInThread(parts, { fn: "others" }), (await import(parts)).others(), "a named export's pages");

  await assert.rejects(familyInThread(made("bad.mjs", 'export const pages = () => { throw new Error("no data for the 14R"); };')), /no data for the 14R/);
  await assert.rejects(familyInThread(made("gone.mjs", "process.exit(0);")), /ended with code 0 and no pages/);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

// The modules the build names are there and have pages to draw.
for (const [name, threads] of Object.entries(OWN_THREAD)) {
  const code = fs.readFileSync(path.join(import.meta.dirname, "..", "src", "pages", name), "utf8");
  assert.match(code, /export function\*? pages\(/, `${name} exports pages()`);
  if (threads > 1) assert.match(code, /export function pages\(part = 0, of = 1\)/, `${name} can draw its pages in parts`);
}
console.log(`page-family-test: a thread gives a module's own pages, and a failure in one stops the build (${Object.keys(OWN_THREAD).join(", ")})`);
