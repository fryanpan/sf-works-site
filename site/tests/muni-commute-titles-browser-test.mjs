#!/usr/bin/env node
// The Muni dashboard's commute maps by census tract: every map title shows in full and clear of every other element
// at 1366 wide (a screenshot on 2026-12-14 had the fourth map's title, "Muni and walking competitive with driving",
// cut at its left and the row's titles under the sticky masthead and its Share button).
//   - each of the four titles is one the page prints, not cut (its text fits its box) and inside its own map's column
//     and the window;
//   - scrolled to the row as the page scrolls to it (scrollIntoView, which honours the row's scroll margin), no title
//     sits under the masthead, the Share button, or any other element: the topmost element at each title's corners
//     and middle is the title itself.
//
//   node tests/muni-commute-titles-browser-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium).
import http from "node:http";
import { chromium } from "playwright";

const { withBase } = await import("../scripts/site-files.mjs");
const muni = await import("../src/pages/transportation-muni.mjs");
const html = withBase(muni.render());
const server = http.createServer((req, res) => {
  if (new URL(req.url, "http://x").pathname !== "/transportation/muni/") { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/transportation/muni/`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const WANT = ["Average wait, a day", "Time on a standing-room bus, a day", "Total time on transit, a day", "% Competitive with Driving"];
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(url);
  const FIG = 'h4#commute-riders ~ .mc-area .mc-unit[data-level="tract"] figure.mc-maps-fig';
  // from below and from above, as a reader scrolling either way would arrive
  for (const from of ["above", "below"]) {
    await page.evaluate((f) => window.scrollTo(0, f === "above" ? 0 : document.body.scrollHeight), from);
    await page.locator(FIG).evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(150);
    const r = await page.locator(FIG).evaluate((fig) => [...fig.querySelectorAll(".mc-map > .mc-h")].map((h) => {
      const b = h.getBoundingClientRect(), m = h.parentElement.getBoundingClientRect();
      const pts = [[b.left + 1, b.top + 1], [b.right - 1, b.top + 1], [b.left + 1, b.bottom - 1], [b.right - 1, b.bottom - 1], [(b.left + b.right) / 2, (b.top + b.bottom) / 2]];
      const covered = pts.map(([x, y]) => document.elementFromPoint(x, y)).filter((e) => !(e === h || h.contains(e)))
        .map((e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : ""}`);
      return { text: h.textContent, cut: h.scrollWidth > h.clientWidth + 1, inMap: b.left >= m.left - 1 && b.right <= m.right + 1, inWin: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, covered };
    }));
    check(JSON.stringify(r.map((x) => x.text)) === JSON.stringify(WANT), `from ${from}: the four titles (${r.map((x) => x.text).join(" | ")})`);
    for (const x of r) {
      check(!x.cut && x.inMap && x.inWin, `from ${from}: "${x.text}" shows in full, inside its map and the window`);
      check(!x.covered.length, `from ${from}: "${x.text}" is under nothing${x.covered.length ? ` (covered by ${[...new Set(x.covered)].join(", ")})` : ""}`);
    }
  }
  await page.close();
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("muni-commute-titles-browser-test: ok");
