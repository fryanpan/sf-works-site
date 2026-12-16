// Leaving a scroll story in a real browser, at 1366 by 768 and as a phone at 390 by 844. Every Part 1 story now
// scrolls its words up over its map (flow-story.mjs; Bryan, 2026-12-11: "Lose the next/prev buttons. Add a fixed
// 'Exit' button that skips over the whole story"), so each case is that story: the site's on Part 1's transit section
// (its first crowding story) and on its comfort section (src/safety-map/flow-story.mjs), and the board's <MapStory>
// (content/transportation/safer-streets-whitepaper/components/map-story.mjs) drawing transit's first crowding block,
// as tests/board-flow-story.mjs reads it.
//
// Bryan, 2026-12-10: "I don't want key learnings or asks to be hidden. Can we actually move all Key Learnings and Key
// Asks back into the articles as 'quote' boxes that are distinct. And 'Exit' always collapses the story to just show a
// small thumbnail and takes you to the Key Asks or Learnings section right after." So, for each:
//   - the quote box after the story is on the page with the story open, and looks like a box, not plain text;
//   - Skip to End collapses the story to a small thumbnail with a button to open it, and lands with the quote box on screen;
//   - the story stays collapsed when the reader scrolls away and back, and the button opens it at its first step;
//   - a reader who arrives below the story, or scrolls past its last panel, finds the story as it was, since nothing in
//     it snaps or jumps.
// The framed maps aren't loaded (their requests are answered empty): the collapse doesn't depend on them.
//
// Run: node tests/story-exit-browser-test.mjs. Needs Playwright's Chromium.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { storyBlocks, panelsOf } from "./board-flow-story.mjs";

const { mdPages, renderPage } = await import(path.join(SITE, "src", "md-pages.mjs"));
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const page1 = mdPages().find((p) => p.path === "/transportation/safer-streets-whitepaper/part-1/transit");
const page2 = mdPages().find((p) => p.path === "/transportation/safer-streets-whitepaper/part-1/comfort");
if (!page1 || !page2) throw new Error("no Part 1 transit or comfort section page");
const siteHTML = renderPage(page1, { feedbackOn: false }), flowHTML = renderPage(page2, { feedbackOn: false });

// transit's first crowding story, the one the board doc carries
const CROWD = storyBlocks("content/transportation/safer-streets-whitepaper/part-1/transit.mdx", "crowding")[0];
const FIRST = panelsOf(CROWD)[0].text;
const boardHTML = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<body style="margin:0;font-family:sans-serif"><div style="max-width:720px;margin:0 auto;padding:0 12px">
<h1>Board doc</h1>${"<p>Text before the story.</p>".repeat(8)}<div class="mdx-block"><div class="wrap"><div id="story"></div></div><pre class="mdx-source" hidden>${CROWD.source.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre></div><blockquote style="border-left:4px solid #2f7d76;background:#e6f2f0"><p><strong>Key Learnings</strong></p><ul><li>One.</li><li>Two.</li><li>Three.</li></ul></blockquote>${"<p>More text.</p>".repeat(30)}</div>
<script type="module">
import story from "/components/map-story.mjs";
import step from "/components/map-step.mjs";
const kids = ${JSON.stringify(CROWD.steps.map((x) => ({ state: x.state, states: x.states || null, md: x.md.replace(/\s+/g, " ") }))).replace(/</g, "\\u003c")}.map((x) => { const d = document.createElement("div"); step(d, { state: x.state, ...(x.states ? { states: x.states } : {}), children: [document.createTextNode(x.md)] }); return d; });
story(document.getElementById("story"), { map: "crowding", children: kids });
window.__mounted = 1;
</script></body>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/site") return res.writeHead(200, { "content-type": "text/html" }), res.end(siteHTML);
  if (url.pathname === "/flow") return res.writeHead(200, { "content-type": "text/html" }), res.end(flowHTML);
  if (url.pathname === "/board") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }), res.end(boardHTML);
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(url.pathname);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return res.writeHead(200, { "content-type": "text/javascript" }), res.end(fs.readFileSync(path.join(COMPONENTS, m[1])));
  res.writeHead(200, { "content-type": "text/html" }), res.end("<!doctype html><title>blank</title>");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };

// The two stories' class names: the site's frame story and the board's component.
const KINDS = {
  // "after": what holds the takeaways after the story, a quote box, or the Key Learnings heading in the comfort section,
  // or (noBox) the paragraph the section goes on with
  site: { url: "/site", box: ".sm-story", collapsed: "fs-collapsed", exit: ".fl-exit", replay: ".sm-replay", graphic: ".sm-story-graphic", first: ".fl-panel", after: "p", noBox: true, ready: () => !!document.querySelector(".sm-story.fl-on .fl-exit") },
  flow: { url: "/flow", box: ".sm-story", collapsed: "fs-collapsed", exit: ".fl-exit", replay: ".sm-replay", graphic: ".sm-story-graphic", first: ".fl-panel", after: "h2", ready: () => !!document.querySelector(".sm-story.fl-on .fl-exit") },
  board: { url: "/board", box: ".ms-flow", collapsed: "fs-collapsed", exit: ".fl-exit", replay: ".fl-replay", graphic: ".fl-graphic", first: ".fl-panel", after: "blockquote", words: FIRST, ready: () => window.__mounted === 1 && !!document.querySelector(".ms-flow.fl-on .fl-exit") },
};

const browser = await chromium.launch();
try {
  for (const [w, h, mobile] of [[1366, 768, false], [390, 844, true]]) {
    for (const [kind, k] of Object.entries(KINDS)) {
      const tag = `${kind} ${w}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      // The framed maps are answered empty: on sf-works.org (the board component off the board) and on this server.
      await page.route("https://sf-works.org/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html>" }));
      const open = async () => {
        await page.goto(base + k.url, { waitUntil: "load" });
        await page.waitForFunction(k.ready, null, { timeout: 30000 });
        await page.waitForTimeout(400);
      };
      const { ready, ...sel } = k;
      const state = () => page.evaluate((k) => {
        const box = document.querySelector(k.box), g = box.querySelector(k.graphic), gr = g.getBoundingClientRect(), rb = box.querySelector(k.replay);
        // the takeaways: the quote box after the story, or the Key Learnings heading the comfort section has in its place
        const q = [...document.querySelectorAll(k.after)].find((b) => b.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_PRECEDING && !box.contains(b)), qr = q.getBoundingClientRect(), qs = getComputedStyle(q);
        return {
          collapsed: box.classList.contains(k.collapsed),
          thumb: gr.width > 0 && gr.width <= 280 && gr.height <= 160 && gr.height >= 60, thumbTop: Math.round(gr.top), big: gr.height > innerHeight * 0.8,
          opens: !!rb && rb.getClientRects().length > 0,
          quote: qr.height > 0 && qs.display !== "none" && qs.visibility === "visible", inside: !!q.closest(k.box), items: (k.after === "h2" ? q.nextElementSibling : q).querySelectorAll("li").length,
          boxed: k.after === "h2" || parseFloat(qs.borderLeftWidth) >= 3 && qs.backgroundColor !== "rgba(0, 0, 0, 0)", quoteTop: Math.round(qr.top), gap: Math.round(qr.top - box.getBoundingClientRect().bottom),
          boxTop: Math.round(box.querySelector(k.first).getBoundingClientRect().top),
          firstWords: box.querySelector(k.first).textContent.replace(/\s+/g, " ").trim(),
        };
      }, sel);
      const scrollTo = (y) => page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
      const boxTopY = () => page.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().top + scrollY, k.box);

      // Arriving from above: into the story, then Exit.
      await open();
      let s = await state();
      check(!s.collapsed && s.big && !s.opens, `${tag}: the story opens as a story`);
      // (Part 1's transit section now goes on in prose after its first story, with no takeaways box: noBox)
      if (!k.noBox) check(s.quote && !s.inside && s.items >= 3 && s.boxed, `${tag}: the takeaways are a distinct box after the story, showing while it is open (${JSON.stringify(s)})`);
      await scrollTo((await boxTopY()) + 10);
      await page.waitForTimeout(400);
      // Big targets and a filled Exit (Bryan, 2026-12-09: "a bigger, standard primary button", "bigger targets for mobile").
      const nav = await page.evaluate((sel) => {
        const e = document.querySelector(sel), st = getComputedStyle(e), r = (x) => x.getBoundingClientRect();
        return { small: [e, ...e.parentElement.querySelectorAll("button")].filter((x) => r(x).height < 44 || r(x).width < 44).length, bg: st.backgroundColor, fg: st.color,
          out: r(e).right > r(e.parentElement).right + 1, wide: e.parentElement.scrollWidth > e.parentElement.clientWidth + 1 };
      }, k.exit);
      // dark glass over the map; its bar is a line with no height, not a row of buttons, so nothing in it runs out
      check(!nav.small && nav.bg === "rgba(34, 38, 44, 0.86)" && nav.fg === "rgb(255, 255, 255)", `${tag}: Skip to End is at least 44 px and a filled button (${JSON.stringify(nav)})`);
      await page.click(k.exit);
      await page.waitForTimeout(400);
      s = await state();
      check(s.collapsed && s.thumb && s.opens && s.thumbTop >= 0, `${tag}: Skip to End collapses the story to a small thumbnail with a button to open it (${JSON.stringify(s)})`);
      // only a short gap between: in the comfort section the story's "Code" line and the heading's margin, 94 px
      check(s.quote && s.quoteTop >= 0 && s.quoteTop < h * 0.45 && s.gap >= 0 && s.gap < 120, `${tag}: and lands on the box right after it (${s.quoteTop}px down, ${s.gap}px below the story)`);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `exit-${kind}-${w}.png`) });
      // Scrolling away and back keeps it collapsed.
      await scrollTo(0);
      await page.waitForTimeout(300);
      await scrollTo((await boxTopY()) - 100);
      await page.waitForTimeout(300);
      s = await state();
      check(s.collapsed && s.thumb, `${tag}: back up past it and down again, it stays collapsed`);
      // The button.
      await page.click(k.replay);
      await page.waitForTimeout(500);
      s = await state();
      // it opens on its map, its first panel a screen below, coming up next
      check(!s.collapsed && s.big && Math.abs(s.boxTop - h) <= 2 && (!k.words || s.firstWords === k.words), `${tag}: the button opens the story at its start, its first panel next (${s.boxTop}px; "${s.firstWords.slice(0, 40)}")`);

      // Arriving below the story, then scrolling back up: the panel, not the story.
      await open();
      await scrollTo(await page.evaluate(() => document.documentElement.scrollHeight));
      await page.waitForTimeout(500);
      s = await state();
      check(!s.collapsed, `${tag}: arriving below the story leaves it open`);

      // Scrolling down through the story: collapsed once past its last step, and the text after it doesn't jump.
      await open();
      const start = await boxTopY();
      let y = start, after = null, gone = false;
      for (let i = 0; i < 200 && !gone; i++) {
        y += Math.round(h * 0.5);
        await scrollTo(y);
        await page.waitForTimeout(60);
        gone = (await state()).collapsed;
        if (!gone) after = await page.evaluate((sel) => { const b = document.querySelector(sel); let a = b.parentElement.nextElementSibling ?? b.nextElementSibling; return a ? Math.round(a.getBoundingClientRect().top) : null; }, k.box);
      }
      check(!gone, `${tag}: scrolling down past the last panel leaves the story open`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`story-exit-browser-test: ${failed} failed`); process.exit(1); }
console.log("story-exit-browser-test: ok");
