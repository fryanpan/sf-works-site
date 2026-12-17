#!/usr/bin/env node
// The front page in a browser, at 1366 and 390 wide: its four graphics load, nothing scrolls sideways, and the
// Dashboards and Topics menus open, close and list working links. Bryan, 2026-12-10: "just make the dashboard and
// topics dropdowns at the top."
//
//   npm run build && node tests/front-page-browser-test.mjs [--shots <dir>]
//   node tests/front-page-browser-test.mjs --page-only   (no build: skips whether each link's page exists)
//
// Needs Playwright's Chromium.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import * as home from "../src/pages/home.mjs";

const DIST = path.resolve(import.meta.dirname, "..", "dist");
const PAGE_ONLY = process.argv.includes("--page-only");
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
if (!PAGE_ONLY && !fs.existsSync(path.join(DIST, "index.html"))) throw new Error("no built site: run npm run build, or pass --page-only");

// sf-works.org's header also has a Feedback button, which the build adds only with a Userback token.
process.env.USERBACK_TOKEN = "test";
const withFeedback = home.render();
delete process.env.USERBACK_TOKEN;
const images = new Map(home.pages().map((p) => [p.path, p.html]));
const server = http.createServer((req, res) => {
  const at = new URL(req.url, "http://x").pathname;
  let body = at === "/" ? home.render() : images.get(at);
  if (!PAGE_ONLY) {
    const f = path.join(DIST, at.endsWith("/") ? `${at}index.html` : at);
    body = f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile() ? fs.readFileSync(f) : null;
  }
  if (at === "/with-feedback") body = withFeedback;
  if (body == null) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": at.endsWith(".webp") ? "image/webp" : "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: w < 600, hasTouch: w < 600 });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/userback\.io/, (r) => r.abort());
    await page.goto(`${base}/with-feedback`);
    await page.evaluate(() => document.fonts.ready);
    check(await page.locator("[data-feedback-open]").isVisible(), `${w}: the Feedback button shows`);
    const rows = await page.$$eval("header.masthead .brand, header.masthead .hm-btn, header.masthead .share-btn", (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); return (r.top + r.bottom) / 2; }));
    check(Math.max(...rows) - Math.min(...rows) < 12, `${w}: the header is one row`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${w}: the header with Feedback fits`);
    await page.goto(`${base}/`);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(async () => { for (const i of document.querySelectorAll(".card img")) { i.loading = "eager"; await i.decode().catch(() => {}); } });
    const widths = await page.$$eval(".card img", (xs) => xs.map((i) => i.naturalWidth));
    check(widths.length === 4 && widths.every((x) => x > 0), `${w}: all four graphics load`);
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(await over() <= 0, `${w}: no sideways scroll`);
    const plain = await page.$$eval("header.masthead .brand, header.masthead .hm-btn, header.masthead .share-btn", (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); return (r.top + r.bottom) / 2; }));
    check(Math.max(...plain) - Math.min(...plain) < 12, `${w}: the header is one row`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `front-${w}.png`), fullPage: true });

    const names = await page.$$eval("header.masthead .hm-btn", (xs) => xs.map((b) => b.textContent.trim()));
    for (const name of names) {
      const btn = page.getByRole("button", { name, exact: true });
      const list = page.locator(`#menu-${name.toLowerCase()}`);
      const state = async () => [await btn.getAttribute("aria-expanded"), await list.isVisible()].join();
      check(await state() === "false,false", `${w}: ${name} starts closed`);
      const box = await btn.boundingBox();
      check(box.height >= 44 && box.width >= 44, `${w}: ${name} is at least 44px to tap`);
      await btn.click();
      check(await state() === "true,true", `${w}: ${name} opens`);
      const links = await list.locator("a:not(.code-link)").evaluateAll((xs) => xs.map((a) => { const r = a.getBoundingClientRect(); return { href: a.getAttribute("href"), h: r.height, left: r.left, right: r.right, hit: a.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2)) }; }));
      check(links.length === 6 && links.every((l) => l.h >= 44 && l.left >= 0 && l.right <= w && l.hit), `${w}: ${name}'s six links are on screen, uncovered and 44px tall`);
      check(await over() <= 0, `${w}: ${name} open adds no sideways scroll`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `front-${w}-${name.toLowerCase()}.png`) });
      await btn.click();
      check(await state() === "false,false", `${w}: ${name}'s button closes it`);
      await btn.press("Enter");
      await page.keyboard.press("Tab");
      check(await list.locator("a").first().evaluate((a) => a === document.activeElement), `${w}: Tab goes from ${name} to its first link`);
      await page.keyboard.press("Escape");
      check(await state() === "false,false" && await btn.evaluate((b) => b === document.activeElement), `${w}: Escape closes ${name} and returns to its button`);
      await btn.click();
      await page.mouse.click(w - 4, h - 4);
      check(await state() === "false,false", `${w}: a click elsewhere closes ${name}`);
    }
    if (names.includes("Topics")) {
      await page.getByRole("button", { name: "Dashboards" }).click();
      await page.getByRole("button", { name: "Topics" }).click();
      check(await page.locator("#menu-topics").isVisible() && await page.locator("#menu-dashboards").isHidden(), `${w}: opening one menu closes the other`);
    }

    if (!PAGE_ONLY) {
      const hrefs = [...new Set(await page.$$eval(".hm-list a:not(.code-link), .card", (xs) => xs.map((a) => a.getAttribute("href"))))];
      for (const href of hrefs) {
        const r = await page.request.get(base + href), body = await r.text();
        check(r.ok() && !/http-equiv="refresh"/.test(body), `${w}: ${href} is a page`);
      }
    }
    check(!errors.length, `${w}: no script errors ${errors.join("; ")}`);
    await page.close();
  }
} finally { await browser.close(); server.close(); }
console.log(failed ? `front-page-browser-test: ${failed} failed` : "front-page-browser-test: ok");
process.exit(failed ? 1 : 0);
