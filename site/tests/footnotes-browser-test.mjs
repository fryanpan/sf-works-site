// Footnote markers in a real browser look like links: underlined, in the same
// colour as the page's other links.
//
// Bryan, 2026-12-07, on the footnotes in the margin and the phone popover:
// "Make them underlined like links so they look clickable." So each marker
// (sup.fn > a) has an underline whose colour and offset match an ordinary link
// in the same article, on both renderers that print markers: a markdown page
// (src/md-pages.mjs) and the bike network post (src/pages/post-sf-bike-network.mjs).
//
// Both pages are rendered by their own modules and served from memory.
// Run: node tests/footnotes-browser-test.mjs. Needs Playwright's Chromium:
// npx playwright install chromium.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const { loadPages, renderParts } = await import("../src/md-pages.mjs");
const bike = await import("../src/pages/post-sf-bike-network.mjs");

// A markdown page with a link and a footnote, in a content folder of its own.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "footnotes-browser-test-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
fs.mkdirSync(path.join(tmp, "w"));
fs.writeFileSync(path.join(tmp, "w", "doc.mdx"),
  `---\ntitle: Notes\nstatus: published\nupdated: 2026-12-07\n---\n\nA sentence with [a link](https://example.com) and a note.[^a] Another.[^b]\n\n[^a]: The first note, ${"long enough that one line of the margin cannot hold it. ".repeat(4)}\n\n[^b]: The second note.\n`);
execFileSync("git", ["init", "-q"], { cwd: tmp });
const md = renderParts(loadPages({ dir: tmp })[0]).html;

const pages = { "/md": md, "/bike": bike.render() };
const server = http.createServer((req, res) => {
  const html = pages[req.url.split("?")[0].replace(/\/$/, "")];
  res.writeHead(html ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(html ?? "");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};

const styles = () => {
  const pick = (el) => {
    if (!el) return null;
    const s = getComputedStyle(el);
    return { line: s.textDecorationLine, color: s.textDecorationColor, offset: s.textUnderlineOffset };
  };
  const marker = document.querySelector("sup.fn > a");
  const link = [...document.querySelectorAll(".post p a[href^='http']")].find((a) => !a.closest("sup, .fn-list, .cw-fn-note"));
  return { marker: pick(marker), link: pick(link) };
};

const browser = await chromium.launch();
try {
  for (const [width, label] of [[1600, "1600"], [1366, "1366"], [390, "390"]]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const p = await ctx.newPage();
    for (const where of Object.keys(pages)) {
      await p.goto(base + where);
      const { marker, link } = await p.evaluate(styles);
      check(marker && link, `${label} ${where}: a footnote marker and an ordinary link are found`);
      if (!marker || !link) continue;
      check(marker.line.includes("underline"), `${label} ${where}: the marker is underlined (text-decoration-line: ${marker.line})`);
      check(marker.color === link.color, `${label} ${where}: the marker's underline is the links' colour (${marker.color} vs ${link.color})`);
      check(marker.offset === link.offset, `${label} ${where}: the marker's underline sits where the links' does (${marker.offset} vs ${link.offset})`);
    }
    // Bryan, 2026-12-10: "the footnotes appear in full and don't start
    // collapsed, and they're missing the line that links them to the right place."
    await p.goto(base + "/md");
    const look = () => p.evaluate(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, h: r.height }; };
      const lead = document.querySelector(".cw-fn-leaders");
      return {
        notes: [...document.querySelectorAll(".cw-fn-note")].filter((n) => n.offsetHeight).map(box),
        lines: lead && lead.closest(".cw-fn-margin").offsetParent ? [...lead.querySelectorAll("line")].map((l) => { const m = l.getScreenCTM(); const pt = (x, y) => new DOMPoint(x, y).matrixTransform(m); return [pt(l.x1.baseVal.value, l.y1.baseVal.value), pt(l.x2.baseVal.value, l.y2.baseVal.value)].map((q) => ({ x: q.x, y: q.y })); }) : [],
        marks: [...document.querySelectorAll("sup.fn > a")].map(box),
        art: box(document.querySelector("article.post")),
        pop: !!document.querySelector(".cw-fn-pop:popover-open"),
      };
    });
    let l = await look();
    // Bryan, 2026-12-11: "Don't have references sections at the end of a page. Use the footnotes on the right."
    check(await p.evaluate(() => !document.querySelector(".cw-fn-sources").offsetHeight && !/References|Show all/.test(document.querySelector("article.post").innerText)), `${label}: no list of sources shows at the end of the page`);
    if (width > 1000) {
      check(l.notes.length === 2 && l.notes.every((n) => n.h < 26), `${label}: margin notes start as one line each (${l.notes.map((n) => Math.round(n.h))}px)`);
      const joined = (v) => v.lines.length === 2 && v.lines.every(([a, b], i) =>
        a.y >= v.marks[i].top - 1 && a.y <= v.marks[i].bottom + 1 && Math.abs(a.x - v.art.right) < 8 &&
        b.x <= v.notes[i].left + 1 && v.notes[i].left - b.x < 8 && b.y >= v.notes[i].top && b.y <= v.notes[i].bottom);
      check(joined(l), `${label}: a line joins each marker's line of text to its note`);
      await p.click('sup.fn > a[href="#fn-a"]');
      l = await look();
      check(l.notes[0].h > 40 && l.notes[1].h < 26, `${label}: a click on a marker opens its note in full`);
      check(l.notes[1].top >= l.notes[0].bottom && joined(l), `${label}: the next note moves down and stays joined`);
      await p.click(".cw-fn-note:not(.cw-fn-note-open)");
      l = await look();
      check(l.notes[0].h < 26, `${label}: opening another note folds the first`);
    } else {
      check(l.notes.length === 0 && l.lines.length === 0 && !l.pop, `${label}: no notes or lines show until a tap`);
      await p.click('sup.fn > a[href="#fn-a"]');
      check((await look()).pop, `${label}: a tap opens the note in a popover`);
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nfootnotes-browser-test: all checks pass");
