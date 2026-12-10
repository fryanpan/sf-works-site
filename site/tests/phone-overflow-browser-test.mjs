// Muni's lines and the Fix Explorer fit a phone: the page doesn't scroll sideways and nothing is cut at its edge.
//
// Bryan, 2026-12-09, on Part 1.6: "Please update all maps and get them working well". At 390
// wide the lines table's "Standing Room" heading ran off the page, over its neighbours, and the Fix Explorer's title
// and last view ran past the right edge. How Residents Travel's keys split a swatch from its words.
//
// Run: node tests/phone-overflow-browser-test.mjs. Needs Playwright's Chromium.
import { chromium } from "playwright";
import http from "node:http";

const PAGES = [["transportation-muni-lines", ".ml-head button, .ml-list .ml-val"], ["transportation-fix-explorer", "body > header:not(.masthead) h1, body > header:not(.masthead) nav button"], ["neighborhood-travel", ".nt-key .nd"]];
const files = new Map(), at = new Map();
const slash = (p) => (p.endsWith("/") ? p : p + "/");
for (const [m] of PAGES) {
  const p = await import(`../src/pages/${m}.mjs`);
  at.set(m, slash(p.path)); files.set(slash(p.path), await p.render());
  for (const x of (p.pages ? await p.pages() : [])) files.set(x.path, x.html ?? x.body);
}
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p);
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : "text/html; charset=utf-8");
  r.end(body ?? "");
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const browser = await chromium.launch();
for (const w of [390, 360]) for (const [m, sel] of PAGES) {
  const page = await browser.newPage({ viewport: { width: w, height: 844 } });
  await page.goto(`http://127.0.0.1:${server.address().port}${at.get(m)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { const b = document.querySelector(".ml-more"); if (b) b.click(); });
  const o = await page.evaluate((sel) => {
    const W = document.documentElement.clientWidth;
    const els = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
    const text = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
    const name = (e) => e.textContent.trim().slice(0, 24);
    // past the page, past its own box (a heading over its neighbour), or under an ancestor that clips or scrolls it
    const bad = els.filter((e) => {
      const r = e.getBoundingClientRect(), t = text(e);
      if (t.right > W + 1 || t.left < r.left - 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") return true;
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a), b = a.getBoundingClientRect(); if (s.overflowX !== "visible" && r.right > b.right + 1) return true; }
      return false;
    }).map(name);
    return { over: document.documentElement.scrollWidth - W, n: els.length, bad };
  }, sel);
  check(o.over <= 0, `${w} ${m}: the page doesn't scroll sideways (${o.over}px over)`);
  check(o.n > 0 && !o.bad.length, `${w} ${m}: every heading, view and key is whole (${o.n} checked; cut: ${o.bad.join(", ") || "none"})`);
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "phone-overflow: all passed");
process.exit(fail ? 1 : 0);
