// A page that never finishes loading makes scripts/thumbnails.mjs fail quickly, naming the page, instead of hanging
// the deploy. The production deploy of 2026-12-08 sat in the thumbnail step for hours. A local server stands in for
// sf-works.org: one page that loads, then one that sends its headers and part of its body and never ends.
// Needs Chrome ($CHROME, the macOS default, or google-chrome on PATH). Run: node tests/thumbnails-timeout-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "..", "scripts", "thumbnails.mjs");

const hung = new Set();
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/ok")) {
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<!doctype html><body style="margin:0"><div style="width:600px;height:400px;background:#4269d0"></div></body>');
  } else if (req.url.startsWith("/never-loads")) {
    res.writeHead(200, { "content-type": "text/html" });
    res.write("<!doctype html><body><p>Loading");   // and never res.end()
    hung.add(res);
  } else {
    res.writeHead(404); res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const content = fs.mkdtempSync(path.join(os.tmpdir(), "thumbnails-timeout-"));
const items = [
  { label: "A page that loads", image: "ok.webp", frame: `${base}/ok/` },
  { label: "A page that never loads", image: "never.webp", frame: `${base}/never-loads/` },
];
fs.writeFileSync(path.join(content, "page.mdx"), `<ToolGallery items={${JSON.stringify(items)}} />\n`);

const TIMEOUT_MS = 10000;
const started = Date.now();
const child = spawn(process.execPath, [script, "--check", "--content", content], {
  env: { ...process.env, THUMBNAIL_PAGE_TIMEOUT_MS: String(TIMEOUT_MS) },
  stdio: ["ignore", "pipe", "pipe"],
});
let out = "";
child.stdout.on("data", (d) => { out += d; });
child.stderr.on("data", (d) => { out += d; });
// The test's own guard: if the script hangs, kill it and fail.
const guard = setTimeout(() => child.kill("SIGKILL"), 60000);
const [code, signal] = await new Promise((r) => child.on("exit", (c, s) => r([c, s])));
clearTimeout(guard);
const seconds = (Date.now() - started) / 1000;
for (const res of hung) res.destroy();
server.close();
fs.rmSync(content, { recursive: true, force: true });

try {
  assert.equal(signal, null, `thumbnails.mjs hung and was killed after ${seconds.toFixed(0)} s`);
  assert.equal(code, 1, `thumbnails.mjs should exit 1 on a page that never loads; it exited ${code}`);
  assert.match(out, /A page that loads -> ok\.webp/, "the page that loads should still be shot");
  assert.match(out, new RegExp(`A page that never loads \\(${base.replace(/[.]/g, "\\.")}/never-loads/\\) FAILED`), "the failure should name the page");
  assert.match(out, /did not finish within 10 s/, "the failure should say it ran out of time");
  assert.ok(seconds < 45, `thumbnails.mjs took ${seconds.toFixed(0)} s to fail; it should fail soon after its ${TIMEOUT_MS / 1000} s page timeout`);
} catch (e) {
  console.error(out);
  throw e;
}
console.log(`thumbnails-timeout-test: a page that never loads failed the run in ${seconds.toFixed(0)} s, naming the page`);
