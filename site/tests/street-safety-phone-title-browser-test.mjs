// On a phone, the Street Safety map's "Early preview" badge sits clear of the count above it ("Showing 1,574 people
// injured, 179 killed"), which it overlapped (the map check Bryan asked for, 2026-12-09).
//
// Run: node tests/street-safety-phone-title-browser-test.mjs. Needs Playwright's Chromium and the network.
import http from "node:http";
import { chromium } from "playwright";

const safety = await import("../src/pages/transportation-street-safety.mjs");
const files = new Map([[safety.path + "/", safety.render()]]);
for (const p of await safety.pages()) files.set(p.path, p.html);
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p);
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  r.end(body == null ? "" : body);
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(`http://127.0.0.1:${server.address().port}${safety.path}/`);
await page.waitForSelector(".ss-maptitle .ss-count:not(:empty)", { timeout: 60000 });
const hit = await page.evaluate(() => {
  const b = document.querySelector(".ss-maptitle .early-preview").getBoundingClientRect();
  const r = document.createRange(); r.selectNodeContents(document.querySelector(".ss-maptitle .ss-count"));
  return [...r.getClientRects()].filter((t) => t.width && t.left < b.right && t.right > b.left && t.top < b.bottom - 0.5 && t.bottom > b.top + 0.5).map((t) => `${t.top} to ${t.bottom} against ${b.top} to ${b.bottom}`);
});
await browser.close(); server.close();
console.log(hit.length ? "FAIL the badge overlaps the count: " + hit.join("; ") : "ok: the badge clears the count");
if (hit.length) process.exit(1);
// The site's Share popover, which this map's title holds: whole on screen and on top, here and on the other map tools.
await import("./share-popover-browser-test.mjs");
