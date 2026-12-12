// A scroll story's step with no words, in a real browser at 1366 by 768 and as a phone at 390 by 844: the site's story
// on Part 1's transit section (its first crowding story, src/safety-map/flow-story.mjs) and the board's <MapStory>
// (content/transportation/safer-streets-whitepaper/components/map-story.mjs) with a step list that has a wordless step
// in it.
//
// Bryan, 2026-12-08, on Part 1's comfort story: the "Explaining a Walking Comfort Score" card never appeared, whether
// he clicked next or scrolled. A wordless step sat just before it, and its empty words box hid the way on. The stories
// now scroll their words up over the map (flow-story.mjs; Bryan, 2026-12-11), with no Next button or counter, so for
// each story:
//   - every step with words gets its own panel, or one per "[n]" part, holding its words, and scrolling to it shows
//     those words, whole on screen;
//   - a step with no words makes no empty panel, but its map state still reaches the map as the scroll passes it,
//     after the step before it and before the step after it; a story that opens on one shows its map from the start.
// The framed map is a stand-in that says it is ready and keeps each state it is sent.
//
// Run: node tests/story-wordless-step-browser-test.mjs. Needs Playwright's Chromium.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { parseHTML } from "linkedom";
import { SITE } from "../scripts/lib/repo.mjs";

const { mdPages, renderPage } = await import(path.join(SITE, "src", "md-pages.mjs"));
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const page1 = mdPages().find((p) => p.path === "/transportation/safer-streets-whitepaper/part-1/transit");
if (!page1) throw new Error("no Part 1 transit section page");
// The site page, with a wordless step put in before its third, so the test
// holds the component to the case whatever the page's text does.
let siteHTML = renderPage(page1, { feedbackOn: false });
if (!/<div class="sm-step-card"><\/div>/.test(siteHTML)) {
  let n = 0;
  siteHTML = siteHTML.replace(/<div class="sm-step" data-step="\d+"/g, (m) => ++n !== 3 ? m :
    '<div class="sm-step" data-step="x" data-state="{&quot;mode&quot;:&quot;walk&quot;}"><div class="sm-step-card"></div></div>' + m);
}

const BOARD_STEPS = [["First", "Words one."], ["Second", "Words two."], [null, ""], ["Third", "Words three."], ["Fourth", "Words four."]];
// and one that opens on a wordless step, whose map shows from the start until the first panel comes in
const OPEN_STEPS = [[null, ""], ["First", "Words one."], ["Second", "Words two."]];
const boardHTML = (BOARD_STEPS) => `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<body style="margin:0;font-family:sans-serif"><div style="max-width:720px;margin:0 auto;padding:0 12px">
<h1>Board doc</h1>${"<p>Text before the story.</p>".repeat(8)}<div id="story"></div><p id="after">Text after the story.</p>${"<p>More text.</p>".repeat(30)}</div>
<script type="module">
import story from "/components/map-story.mjs";
import step from "/components/map-step.mjs";
const kids = ${JSON.stringify(BOARD_STEPS)}.map(([t, w], n) => { const d = document.createElement("div"); step(d, { state: { n }, children: t ? [document.createTextNode("**" + t + "**"), document.createTextNode(w)] : [] }); return d; });
story(document.getElementById("story"), { map: "crowding", children: kids });
window.__mounted = 1;
</script></body>`;
// The map's stand-in: it says it is ready in every story map's words, keeps each state, and answers that it has drawn it.
const STUB = `<!doctype html><title>map</title><script>
window.__states = [];
addEventListener("message", function (e) {
  if (!e.data || !/-state$/.test(e.data.type || "")) return;
  window.__states.push(e.data.state);
  parent.postMessage({ type: e.data.type.replace(/state$/, "idle"), n: window.__states.length }, "*");
});
["comfort", "cm", "cc", "ws", "sm"].forEach(function (k) { parent.postMessage({ type: "sfworks:" + k + "-ready" }, "*"); });
</script>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/site") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }), res.end(siteHTML);
  if (url.pathname === "/board") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }), res.end(boardHTML(BOARD_STEPS));
  if (url.pathname === "/board-open") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }), res.end(boardHTML(OPEN_STEPS));
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(url.pathname);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return res.writeHead(200, { "content-type": "text/javascript" }), res.end(fs.readFileSync(path.join(COMPONENTS, m[1])));
  res.writeHead(200, { "content-type": "text/html" }), res.end(STUB);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const canon = (v) => JSON.stringify((function c(x) { return Array.isArray(x) ? x.map(c) : x && typeof x === "object" ? Object.keys(x).sort().map((k) => [k, c(x[k])]) : x; })(v));

// The steps, each one's words (less a title line all in bold) and its map state: the site's from the page as served,
// since the story moves its cards' words into its panels, and the board's from what this test hands <MapStory>.
const stepsOf = (card, state) => {
  const kids = [...card.children], b = kids[0]?.querySelector("strong");
  return { words: kids.filter((c, i) => !(i === 0 && c.tagName === "P" && b && b.textContent.trim() === c.textContent.trim())).map((c) => c.textContent).join("").replace(/\s+/g, ""), state };
};
const SITE_STEPS = [...parseHTML(siteHTML).document.querySelector(".sm-story").querySelectorAll(".sm-step")].map((s) => stepsOf(s.querySelector(".sm-step-card"), JSON.parse(s.getAttribute("data-state") || "{}")));
const boardSteps = (list) => list.map(([, words], n) => ({ words: words.replace(/\s+/g, ""), state: { n } }));

const KINDS = {
  site: { url: "/site", box: ".sm-story", steps: SITE_STEPS, ready: () => !!document.querySelector(".sm-story.fl-on .fl-panel") },
  board: { url: "/board", box: ".ms-flow", steps: boardSteps(BOARD_STEPS), ready: () => window.__mounted === 1 && !!document.querySelector(".ms-flow.fl-on .fl-panel") },
  "board opening on a wordless step": { url: "/board-open", box: ".ms-flow", steps: boardSteps(OPEN_STEPS), ready: () => window.__mounted === 1 && !!document.querySelector(".ms-flow.fl-on .fl-panel") },
};

const browser = await chromium.launch();
try {
  for (const [w, h, mobile] of [[1366, 768, false], [390, 844, true]]) {
    for (const [kind, k] of Object.entries(KINDS)) {
      const tag = `${kind} ${w}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      await page.route("https://sf-works.org/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: STUB }));
      await page.goto(base + k.url, { waitUntil: "load" });
      const { ready, ...sel } = k;
      await page.waitForFunction(ready, null, { timeout: 30000 });
      // The steps (each one's words, less a title line all in bold, and its map state) and the panels, in order.
      const story = { steps: k.steps, panels: await page.evaluate((b) => [...document.querySelector(b).querySelectorAll(".fl-panel")].map((p) => ({ text: p.textContent.replace(/\s+/g, ""), h: p.getBoundingClientRect().height })), k.box) };
      const wordless = story.steps.map((s, i) => (s.words ? -1 : i)).filter((i) => i >= 0);
      check(wordless.length > 0, `${tag}: the story has a wordless step to test (${wordless.length} of ${story.steps.length})`);
      check(story.panels.every((p) => p.text && p.h > 0), `${tag}: no panel is empty (${story.panels.length} panels)`);
      // Each step with words takes the next panels until they hold its words, in order; the wordless steps take none.
      const firstPanel = [], left = [...story.panels];
      let at = 0, ok = true;
      story.steps.forEach((s, i) => {
        if (!s.words) return;
        firstPanel[i] = at;
        let got = "";
        while (got.length < s.words.length && at < story.panels.length) got += story.panels[at++].text;
        if (got !== s.words) { ok = false; check(false, `${tag}: step ${i + 1}'s words are in its own panels ("${s.words.slice(0, 40)}", got "${got.slice(0, 40)}")`); }
      });
      check(ok && at === story.panels.length, `${tag}: every step with words has its own panels, and no others are left (${at} of ${left.length})`);
      // Scrolling down through the story from its top, a quarter screen at a time, first thing after the page loads: the
      // map gets each wordless step's state after the step before it and before the step after it, and the state of one
      // the story opens on first of all.
      await page.evaluate((b) => { const y = document.querySelector(b).getBoundingClientRect().top + scrollY; window.scrollTo({ top: y, behavior: "instant" }); }, k.box);
      const framed = await page.waitForFunction((b) => document.querySelector(b + " iframe"), k.box, { timeout: 15000 }).then(() => true, () => false);
      const frame = framed && await (await page.$(k.box + " iframe")).contentFrame();
      check(!!frame, `${tag}: the story frames its map`);
      if (frame) {
        await frame.waitForFunction(() => window.__states && window.__states.length > 0, null, { timeout: 15000 }).catch(() => {});
        const end = await page.evaluate((b) => document.querySelector(b).getBoundingClientRect().bottom + scrollY, k.box);
        for (let y = await page.evaluate(() => scrollY); y < end; y += Math.round(h / 4)) {
          await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
          await page.waitForTimeout(120);
        }
        const sent = (await frame.evaluate(() => window.__states.slice())).map(canon);
        for (const i of wordless) {
          const before = story.steps.slice(0, i).reverse().find((s) => s.words), after = story.steps.slice(i + 1).find((s) => s.words);
          const me = sent.indexOf(canon(story.steps[i].state)), was = before ? sent.indexOf(canon(before.state)) : -1, next = after ? sent.indexOf(canon(after.state)) : sent.length;
          check(me >= 0 && me > was && me < (next < 0 ? sent.length : next), `${tag}: the wordless step ${i + 1}'s map state ${canon(story.steps[i].state)} ${before ? "arrives as the scroll passes the step before it, before the next step's" : "shows from the start, before the first step's"} (at ${me}, after ${was}, before ${next}, of ${sent.length} sent)`);
        }
      }
      // Scrolling to each step with words shows them, whole on screen.
      for (const [i, p] of firstPanel.entries()) {
        if (p == null) continue;
        await page.evaluate(([b, p]) => document.querySelector(b).sfStep(p), [k.box, p]);
        await page.waitForTimeout(300);
        const seen = await page.evaluate(([b, p]) => {
          const el = document.querySelector(b).querySelectorAll(".fl-panel")[p], r = el.getBoundingClientRect();
          return { text: el.textContent.replace(/\s+/g, ""), whole: r.top >= -1 && r.bottom <= innerHeight + 1 && r.height > 0, opacity: getComputedStyle(el).opacity };
        }, [k.box, p]);
        check(seen.whole && +seen.opacity > 0.5 && story.steps[i].words.startsWith(seen.text), `${tag}: scrolled to step ${i + 1}, its words show ("${seen.text.slice(0, 40)}")`);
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
