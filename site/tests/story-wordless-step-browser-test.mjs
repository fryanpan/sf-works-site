// A scroll story's step with no words never hides the next step's words, in a real browser at 1366 by 768 and as a
// phone at 390 by 844: the site's story over a framed map (src/safety-map/frame-story.mjs, on Part 1's comfort
// section) and the board's <MapStory> (content/transportation/safer-streets-whitepaper/components/map-story.mjs) with
// a step list that has a wordless step in it.
//
// Bryan, 2026-12-08, on Part 1's comfort story: the "Explaining a Walking Comfort Score" card never appeared, whether
// he clicked next or scrolled. A wordless step sat just before it. On a wordless step the words box fades out, and the
// Previous and Next buttons ride in that box, so they faded out with it: Next led to a blank map with no way on but
// the scroll, and the counter called the blank map a step. So, for each story:
//   - Next walks every step that has words, in order, from the first to the last, and each click lands on a step whose
//     words are showing in a box that can be seen;
//   - the counter counts only the steps with words;
//   - scrolling to each step with words shows that step's words.
// The framed maps aren't loaded (their requests are answered empty): the words box doesn't depend on them.
//
// Run: node tests/story-wordless-step-browser-test.mjs. Needs Playwright's Chromium and the network (Scrollama).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const { mdPages, renderPage } = await import(path.join(SITE, "src", "md-pages.mjs"));
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const page1 = mdPages().find((p) => p.path === "/transportation/safer-streets-whitepaper/part-1/comfort");
if (!page1) throw new Error("no Part 1 comfort section page");
// The site page, with a wordless step put back before the corner step if the page no longer has one, so the test
// holds the component to the case whatever the page's text does.
let siteHTML = renderPage(page1, { feedbackOn: false });
if (!/<div class="sm-step-card"><\/div>/.test(siteHTML)) {
  siteHTML = siteHTML.replace(/(<div class="sm-step" data-step="\d+" data-state="[^"]*corner[^"]*">)/,
    '<div class="sm-step" data-step="x" data-state="{&quot;mode&quot;:&quot;walk&quot;}"><div class="sm-step-card"></div></div>$1');
}

const BOARD_STEPS = [["First", "Words one."], ["Second", "Words two."], [null, ""], ["Third", "Words three."], ["Fourth", "Words four."]];
const boardHTML = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<body style="margin:0;font-family:sans-serif"><div style="max-width:720px;margin:0 auto;padding:0 12px">
<h1>Board doc</h1>${"<p>Text before the story.</p>".repeat(8)}<div id="story"></div><p id="after">Text after the story.</p>${"<p>More text.</p>".repeat(30)}</div>
<script type="module">
import story from "/components/map-story.mjs";
import step from "/components/map-step.mjs";
const kids = ${JSON.stringify(BOARD_STEPS)}.map(([t, w], n) => { const d = document.createElement("div"); step(d, { state: { n }, children: t ? [document.createTextNode("**" + t + "**"), document.createTextNode(w)] : [] }); return d; });
story(document.getElementById("story"), { map: "comfort", children: kids });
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

const KINDS = {
  site: { url: "/site", box: ".sm-story", step: ".sm-step", card: ".sm-step-card", words: ".fs-words", text: ".fs-text.is-on", next: ".fs-next", count: ".fs-count",
    ready: () => !!window.scrollama && !!document.querySelector(".sm-story.fs-fade .fs-words") },
  board: { url: "/board", box: ".ms", step: ".ms-step", card: ".ms-card", words: ".ms-box", text: ".ms-text.is-on", next: ".ms-next", count: ".ms-count",
    ready: () => window.__mounted === 1 && !!document.querySelector(".ms .ms-steps") },
};

const browser = await chromium.launch();
try {
  for (const [w, h, mobile] of [[1366, 768, false], [390, 844, true]]) {
    for (const [kind, k] of Object.entries(KINDS)) {
      const tag = `${kind} ${w}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      await page.route("https://sf-works.org/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html>" }));
      await page.goto(base + k.url, { waitUntil: "load" });
      const { ready, ...sel } = k;
      await page.waitForFunction(ready, null, { timeout: 30000 });
      await page.waitForTimeout(400);
      // Each step's own words, from its card, and which have any.
      const cards = await page.evaluate((k) => [...document.querySelector(k.box).querySelectorAll(k.step)].map((s) => (s.querySelector(k.card)?.textContent || "").replace(/\s+/g, " ").trim()), sel);
      const worded = cards.filter(Boolean);
      check(cards.length > worded.length, `${tag}: the story has a wordless step to test (${cards.length - worded.length} of ${cards.length})`);
      const shown = () => page.evaluate((k) => {
        const box = document.querySelector(k.box), words = box.querySelector(k.words), t = box.querySelector(k.text), nx = box.querySelector(k.next);
        const r = words.getBoundingClientRect();
        return {
          text: (t?.textContent || "").replace(/\s+/g, " ").trim(),
          visible: getComputedStyle(words).opacity === "1" && r.bottom > 0 && r.top < innerHeight && r.height > 0,
          next: !!nx && !nx.hidden && getComputedStyle(words).pointerEvents !== "none",
          count: box.querySelector(k.count)?.textContent || "",
        };
      }, sel);
      const firstTop = () => page.evaluate((k) => document.querySelector(k.box).querySelector(k.step).getBoundingClientRect().top + scrollY, sel);

      // Next, click by click, from the first step.
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), await firstTop());
      await page.waitForTimeout(700);
      const seen = [];
      let s = await shown();
      seen.push(s.text);
      check(s.count === `1 of ${worded.length}`, `${tag}: the counter counts only steps with words ("${s.count}", ${worded.length} with words)`);
      for (let i = 0; i < cards.length + 2 && s.next; i++) {
        await page.click(k.next);
        await page.waitForTimeout(1200);
        s = await shown();
        check(!!s.text && s.visible, `${tag}: Next click ${i + 1} lands on a step whose words show ("${s.text.slice(0, 40)}")`);
        seen.push(s.text);
      }
      check(JSON.stringify(seen) === JSON.stringify(worded), `${tag}: Next walks every step with words, in order (${seen.length} of ${worded.length})`);

      // Scrolling to each step with words shows its words.
      for (let i = 0; i < cards.length; i++) {
        if (!cards[i]) continue;
        const y = await page.evaluate(([k, i]) => document.querySelector(k.box).querySelectorAll(k.step)[i].getBoundingClientRect().top + scrollY, [sel, i]);
        await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
        await page.waitForTimeout(900);
        s = await shown();
        check(s.text === cards[i] && s.visible, `${tag}: scrolled to step ${i + 1}, its words show ("${cards[i].slice(0, 40)}")`);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`story-wordless-step-browser-test: ${failed} failed`); process.exit(1); }
console.log("story-wordless-step-browser-test: ok");
