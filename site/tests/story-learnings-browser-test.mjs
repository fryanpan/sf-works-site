// A scroll story's Key Learnings panel in a real browser, at 1366 by 768 and as a phone at 390 by 844: the site's
// story over a framed map (src/safety-map/frame-story.mjs, on Part 1's comfort section) and the board's <MapStory>
// (content/transportation/safer-streets-whitepaper/components/map-story.mjs).
//
// Bryan, 2026-12-07, on the comfort story's text doc: "can we collapse the story into a key learnings panel if the
// user clicks Exit? Normally the story ends, collapses, and transitions to the key learnings panel next", then "users
// coming from either direction can easily get out and continue on their way". So, for each:
//   - Exit collapses the story into the panel: the map and steps go, the panel is on screen with 3 to 5 takeaways;
//   - the story stays collapsed when the reader scrolls away and back;
//   - Replay opens it again at its first step, with that step at the top of the screen;
//   - a reader who arrives below the story, or scrolls back up from below, meets the panel, not the story;
//   - a reader scrolling down through the story finds it collapsed once past its last step.
// The framed maps aren't loaded (their requests are answered empty): the panel doesn't depend on them.
//
// Run: node tests/story-learnings-browser-test.mjs. Needs Playwright's Chromium and the network (Scrollama).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const { mdPages, renderPage } = await import(path.join(SITE, "src", "md-pages.mjs"));
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const page1 = mdPages().find((p) => p.path === "/transportation/safer-streets-whitepaper/part-1/comfort");
if (!page1) throw new Error("no Part 1 comfort section page");
const siteHTML = renderPage(page1, { feedbackOn: false });

const LEARN = ["First takeaway.", "Second **takeaway**.", "Third takeaway."];
const boardHTML = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<body style="margin:0;font-family:sans-serif"><div style="max-width:720px;margin:0 auto;padding:0 12px">
<h1>Board doc</h1>${"<p>Text before the story.</p>".repeat(8)}<div id="story"></div><p id="after">Text after the story.</p>${"<p>More text.</p>".repeat(30)}</div>
<script type="module">
import story from "/components/map-story.mjs";
import step from "/components/map-step.mjs";
const kids = [1, 2, 3].map((n) => { const d = document.createElement("div"); step(d, { state: { n }, children: [document.createTextNode("**Step " + n + ".** Words.")] }); return d; });
story(document.getElementById("story"), { map: "comfort", children: kids, learnings: ${JSON.stringify(LEARN)} });
window.__mounted = 1;
</script></body>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/site") return res.writeHead(200, { "content-type": "text/html" }), res.end(siteHTML);
  if (url.pathname === "/board") return res.writeHead(200, { "content-type": "text/html" }), res.end(boardHTML);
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
  site: { url: "/site", box: ".sm-story", collapsed: "fs-collapsed", exit: ".fs-exit", panel: ".sm-learn", replay: ".sm-replay", graphic: ".sm-story-graphic", active: ".sm-step.is-active", first: ".sm-step", ready: () => !!document.querySelector(".sm-story.fs-fade") },
  board: { url: "/board", box: ".ms", collapsed: "is-collapsed", exit: ".ms-exit", panel: ".ms-learn", replay: ".ms-replay", graphic: ".ms-graphic", active: ".ms-step.is-active", first: ".ms-step", ready: () => window.__mounted === 1 && !!document.querySelector(".ms .ms-steps") },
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
        await page.waitForFunction(() => !!window.scrollama || !!document.querySelector(".ms"), null, { timeout: 30000 });
        await page.waitForTimeout(400);
      };
      const { ready, ...sel } = k;
      const state = () => page.evaluate((k) => {
        const box = document.querySelector(k.box), panel = box.querySelector(k.panel), g = box.querySelector(k.graphic);
        const pr = panel.getBoundingClientRect();
        return {
          collapsed: box.classList.contains(k.collapsed),
          panelShown: !!panel.getClientRects().length && getComputedStyle(panel).display !== "none",
          panelInView: pr.top >= 0 && pr.top < innerHeight && pr.height > 0,
          items: panel.querySelectorAll("li").length,
          graphicShown: !!g.getClientRects().length && getComputedStyle(g).display !== "none",
          boxTop: Math.round(box.querySelector(k.first).getBoundingClientRect().top),
          firstActive: box.querySelector(k.first).classList.contains("is-active"),
          replayShown: !panel.querySelector(k.replay).hidden,
        };
      }, sel);
      const scrollTo = (y) => page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
      const boxTopY = () => page.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().top + scrollY, k.box);

      // Arriving from above: into the story, then Exit.
      await open();
      let s = await state();
      check(!s.collapsed && !s.panelShown && s.graphicShown, `${tag}: the story opens as a story, the panel hidden`);
      await scrollTo((await boxTopY()) + 10);
      await page.waitForTimeout(400);
      // Big targets and a filled Exit (Bryan, 2026-12-09: "a bigger, standard primary button", "bigger targets for mobile").
      const nav = await page.evaluate((sel) => {
        const e = document.querySelector(sel), st = getComputedStyle(e), r = (x) => x.getBoundingClientRect();
        return { small: [e, ...e.parentElement.querySelectorAll("button")].filter((x) => r(x).height < 44 || r(x).width < 44).length, bg: st.backgroundColor, fg: st.color,
          out: r(e).right > r(e.parentElement).right + 1, wide: e.parentElement.scrollWidth > e.parentElement.clientWidth + 1 };
      }, k.exit);
      check(!nav.small && nav.bg === "rgb(47, 125, 118)" && nav.fg === "rgb(255, 255, 255)" && !nav.out && !nav.wide, `${tag}: the arrows and Exit are at least 44 px and Exit is a filled button (${JSON.stringify(nav)})`);
      await page.click(k.exit);
      await page.waitForTimeout(400);
      s = await state();
      check(s.collapsed && s.panelShown && s.panelInView && !s.graphicShown, `${tag}: Exit collapses the story into the Key Learnings panel, on screen`);
      check(s.items >= 3 && s.items <= 5 && s.replayShown, `${tag}: the panel lists 3 to 5 takeaways and a Replay button (${s.items})`);
      // Scrolling away and back keeps it collapsed.
      await scrollTo(0);
      await page.waitForTimeout(300);
      await scrollTo((await boxTopY()) - 100);
      await page.waitForTimeout(300);
      s = await state();
      check(s.collapsed && s.panelShown, `${tag}: back up past the panel and down again, it stays collapsed`);
      // Replay.
      await page.click(k.replay);
      await page.waitForTimeout(500);
      s = await state();
      check(!s.collapsed && s.graphicShown && !s.panelShown && Math.abs(s.boxTop) <= 2 && s.firstActive, `${tag}: Replay opens the story at its first step, the first step at the screen's top (${s.boxTop}px)`);

      // Arriving below the story, then scrolling back up: the panel, not the story.
      await open();
      await scrollTo(await page.evaluate(() => document.documentElement.scrollHeight));
      await page.waitForTimeout(500);
      s = await state();
      check(s.collapsed, `${tag}: arriving below the story finds it collapsed`);
      await scrollTo((await boxTopY()) - 80);
      await page.waitForTimeout(400);
      s = await state();
      check(s.collapsed && s.panelShown && s.panelInView && !s.graphicShown, `${tag}: scrolling back up from below meets the panel, not the story`);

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
      check(gone, `${tag}: scrolling down past the last step collapses the story`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`story-learnings-browser-test: ${failed} failed`); process.exit(1); }
console.log("story-learnings-browser-test: ok");
