// The survey results page in a real browser, at a wide laptop and a phone.
//
// Bryan, 2026-12-06, on /transportation/what-people-want/: "Let the survey
// results range a bit wider (e.g. up to 1200px) on wider screens". So:
//   - at 1440 wide, each results block (the tree, the four plans) is wider than
//     the prose and no wider than 1200px, sits inside the window, and the plans
//     sit two to a row;
//   - at 390 wide, nothing is wider than the screen, so the page doesn't scroll sideways.
//
// The page is rendered by its own module (src/pages/transportation-what-people-want.mjs)
// and served from memory. Run: node tests/survey-width-browser-test.mjs. Needs
// Playwright's Chromium: npx playwright install chromium.

import http from "node:http";
import { chromium } from "playwright";

const page = await import("../src/pages/transportation-what-people-want.mjs");
const html = await page.render();

const server = http.createServer((req, res) => {
  if (req.url.split("?")[0].replace(/\/$/, "") === page.path) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  } else {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}${page.path}/`;

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};

const measure = () => {
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: Math.round(r.width) };
  };
  const prose = [...document.querySelectorAll(".md-page p")].find((p) => !p.closest(".survey-wide") && p.textContent.length > 120);
  return {
    vw: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    prose: prose && box(prose),
    blocks: [...document.querySelectorAll(".survey-wide")].map((el) => ({ cls: el.className, ...box(el) })),
    tree: [...document.querySelectorAll(".survey-tree")].filter((s) => getComputedStyle(s).display !== "none").map(box),
    cards: [...document.querySelectorAll(".plan-card")].map(box),
  };
};

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(url);
  const w = await p.evaluate(measure);
  check(w.prose && w.prose.width > 300, `1440: the prose column is found (${w.prose?.width}px)`);
  check(w.blocks.length === 2, `1440: two wide results blocks, the tree and the plans (${w.blocks.length})`);
  for (const b of w.blocks) {
    check(b.width > w.prose.width, `1440: ${b.cls} (${b.width}px) is wider than the prose (${w.prose.width}px)`);
    check(b.width <= page.WIDE_MAX, `1440: ${b.cls} is at most ${page.WIDE_MAX}px (${b.width}px)`);
    check(b.left >= 0 && b.right <= w.vw, `1440: ${b.cls} sits inside the window (${b.left} to ${b.right} of ${w.vw})`);
  }
  check(w.tree.length === 1 && w.tree[0].width > w.prose.width && w.tree[0].width <= page.WIDE_MAX, `1440: one tree drawing shows, wider than the prose and at most ${page.WIDE_MAX}px (${w.tree.map((t) => t.width)})`);
  check(w.cards.length === 4 && w.cards[0].top === w.cards[1].top && w.cards[2].top === w.cards[3].top, `1440: the four plans sit two to a row (${w.cards.map((c) => `${c.left},${c.top}`).join(" ")})`);
  check(w.cards.every((c) => c.width <= page.WIDE_MAX / 2), `1440: each plan card is at most half the block (${w.cards.map((c) => c.width)})`);
  check(w.scrollWidth <= w.vw, `1440: no sideways scroll (${w.scrollWidth} of ${w.vw})`);
  await ctx.close();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const q = await phone.newPage();
  await q.goto(url);
  const n = await q.evaluate(measure);
  check(n.vw === 390, `390: the window is 390 wide (${n.vw})`);
  check(n.scrollWidth <= n.vw, `390: no sideways scroll (${n.scrollWidth} of ${n.vw})`);
  for (const b of [...n.blocks, ...n.tree, ...n.cards]) check(b.left >= 0 && b.right <= n.vw, `390: ${b.cls ?? "a figure"} fits the screen (${b.left} to ${b.right})`);
  await phone.close();
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nsurvey-width-browser-test: all checks pass");
