#!/usr/bin/env node
// Part 1.8's injuries map below the story (the hin-people-injuries figure, site/data/embeds/hin-people-injuries.html)
// is framed at the height its page reports, so on a phone it never scrolls inside itself and its caption shows whole.
//
// The walk of the live Part 1 pages at 390 wide, 2026-12-12: "The embedded injuries map scrolls inside itself, and its
// caption is cut off." The figure's key and caption are written when its map has loaded, which on a phone comes well
// after the page's own load. The page reported its height at load, 800 ms in, and when the body's own children changed,
// so a map that loaded later left the frame at the shorter height, with the key and caption below its foot. Here the
// basemap is held back 2.5 s, as a slow phone connection does, and the frame must still grow to the whole figure.
//
// At 390 by 844 with taps, in Chromium and WebKit. Run: node tests/embed-height-late-legend-browser-test.mjs
// [chromium|webkit]; SHOTS=<folder> also writes a screenshot of the figure's foot. Needs Playwright's browsers and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, webkit } from "playwright";
import { EMBED_SCRIPT } from "../src/md-components.mjs";
import { embedPath } from "../src/doc-embeds.mjs";
import { SITE } from "../scripts/lib/repo.mjs";

const NAME = "hin-people-injuries";
const FIGURE = fs.readFileSync(path.join(SITE, "data/embeds", `${NAME}.html`));
// The frame as md-components.mjs writes it for ::scratch{block="hin-people-injuries"} on a page.
const PARENT = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body { margin: 0; padding: 0 16px; font: 16px/1.5 system-ui, sans-serif; } iframe.md-embed { display: block; width: 100%; border: 0; margin: 12px 0; }</style>
</head><body class="md-page"><p>Text above the figure.</p>
<iframe class="md-embed" src="${embedPath(NAME)}/?block=${NAME}" data-block="${NAME}" title="${NAME}" loading="lazy" style="height:480px"></iframe>
<p>Text below the figure.</p>${EMBED_SCRIPT}</body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  if (u === "/page/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(PARENT); }
  if (u === `${embedPath(NAME)}/`) { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(FIGURE); }
  res.writeHead(404); res.end();
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/page/`;

let bad = 0;
const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const engines = { chromium, webkit };
const which = process.argv.slice(2).filter((a) => engines[a]);
for (const name of which.length ? which : Object.keys(engines)) {
  const browser = await engines[name].launch(name === "chromium" ? { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } : {});
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: name === "chromium", hasTouch: true });
  const page = await ctx.newPage();
  // The basemap's tiles and style come late, as on a phone over a slow connection.
  await page.route(/tile\.googleapis\.com|basemaps|tiles/, async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); r.continue().catch(() => {}); });
  await page.goto(url, { waitUntil: "load" });
  const frame = await (await page.waitForSelector("iframe.md-embed")).contentFrame();
  await frame.waitForLoadState("load");
  // the figure's key and caption are written once its map has loaded
  const written = await frame.waitForFunction(() => (document.getElementById("cap")?.textContent || "").trim().length > 20, null, { timeout: 45000 }).then(() => true, () => false);
  check(written, `${name}: the figure's map loaded and wrote its caption`);
  if (written) {
    await page.waitForTimeout(1500);
    const m = await frame.evaluate(() => {
      const cap = document.getElementById("cap").getBoundingClientRect();
      return { need: document.documentElement.scrollHeight, inner: innerHeight, capBottom: Math.ceil(cap.bottom + scrollY) };
    });
    const h = await page.evaluate(() => document.querySelector("iframe.md-embed").getBoundingClientRect().height);
    check(m.need <= m.inner + 1, `${name}: the figure doesn't scroll inside its frame (frame ${Math.round(h)}px, figure ${m.need}px)`);
    check(m.capBottom <= h, `${name}: the caption ends inside the frame (caption's foot at ${m.capBottom}px, frame ${Math.round(h)}px)`);
    if (process.env.SHOTS) {
      await page.evaluate(() => { const f = document.querySelector("iframe.md-embed").getBoundingClientRect(); scrollTo(0, f.bottom + scrollY - innerHeight + 60); });
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(process.env.SHOTS, `embed-height-${name}.png`) });
    }
  }
  await browser.close();
}
server.close();
console.log(bad ? `${bad} failed` : "embed-height-late-legend: all passed");
process.exit(bad ? 1 : 0);
