// Part 1's "SFMTA's Equity Analysis" step, slide 9's labels, in a real browser at 1366 by 768 and as a phone at 390 by
// 844, through the board's <MapStory> (content/transportation/safer-streets-whitepaper/components/map-story.mjs and
// flow-story.mjs, drawSlide), with the step's own state and words from transit.mdx.
//
// Bryan, 2026-12-12: "Stop using callouts using numbers. Lay out a label somewhere on the page that
// doesn't cover important content, near the thing you're labeling and draw a line to it." And 2026-12-14, on the same
// slide: "you didn't fix the callouts on the Muni Equity crowding slide -- please fix". The step's [2], where
// "10 bus lines" and "1 bus line: the 28" came in, was cut from Bryan's story page on 2026-12-14; what stays:
//   - no numbered badge and no numbered key: no .fl-slide-mark-num, no .fl-slide-key;
//   - and Bryan, 2026-12-14, on the long lines from over and under the slide: "put both of the callouts closer to where
//     they're pointing to ... just above the gray box that says 'Muni Equity route crowding is similar or better' ...
//     use the same orange color that you used for the outline in the callout label as a background". So each label
//     sits on the slide in the clear room above the grey box and left of the table, covering none of the slide's
//     words, on the outline's own orange with dark text, and a short line runs from it to the left edge of its own
//     row, the two lines apart;
//   - at [1] the slide comes in with no labels at all, and it doesn't move between [1] and [2].
//
// Run: node tests/equity-slide-labels-browser-test.mjs. Needs Playwright's Chromium. COMPONENTS=<dir> runs it on another
// checkout's components (to show an older one fail).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const PART = process.env.PART || path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1");
const COMPONENTS = process.env.COMPONENTS || path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const src = fs.readFileSync(path.join(PART, "transit.mdx"), "utf8");
const block = src.split(/\n(?=<MapStep )/).find((b) => b.includes("**SFMTA's Equity Analysis**"));
if (!block) throw new Error("transit.mdx has no SFMTA's Equity Analysis step");
const state = JSON.parse(block.match(/state=\{(\{.*?\})\} states=/s)[1]);
const states = JSON.parse(block.match(/states=\{(\{.*?\})\}>/s)[1]);
const lines = block.slice(block.indexOf("}}>") + 3, block.indexOf("</MapStep>")).split("\n").map((t) => t.trim()).filter(Boolean);
const SHOTS = process.env.SHOTS;   // a folder to keep a screenshot of [2] at each width in

const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<body style="margin:0;font-family:sans-serif"><div style="max-width:720px;margin:0 auto;padding:0 12px">
<h1>Board doc</h1>${"<p>Text before the story.</p>".repeat(8)}<div id="story"></div>${"<p>More text.</p>".repeat(40)}</div>
<script type="module">
import story from "/components/map-story.mjs";
import step from "/components/map-step.mjs";
const d = document.createElement("div");
step(d, { state: ${JSON.stringify(state)}, states: ${JSON.stringify(states)}, children: ${JSON.stringify(lines)}.map((t) => document.createTextNode(t)) });
story(document.getElementById("story"), { map: "crowding", children: [d] });
window.__mounted = 1;
</script></body>`;
const STUB = `<!doctype html><title>map</title><script>
addEventListener("message", function (e) { if (e.data && /-state$/.test(e.data.type || "")) parent.postMessage({ type: e.data.type.replace(/state$/, "idle"), n: 1 }, "*"); });
["cc", "comfort", "cm", "ws", "sm"].forEach(function (k) { parent.postMessage({ type: "sfworks:" + k + "-ready" }, "*"); });
</script>`;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/board") return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }), res.end(html);
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(url.pathname);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return res.writeHead(200, { "content-type": "text/javascript" }), res.end(fs.readFileSync(path.join(COMPONENTS, m[1])));
  const im = /^\/images\/([\w.-]+\.webp)$/.exec(url.pathname);
  if (im && fs.existsSync(path.join(PART, "images", im[1]))) return res.writeHead(200, { "content-type": "image/webp" }), res.end(fs.readFileSync(path.join(PART, "images", im[1])));
  res.writeHead(200, { "content-type": "text/html" }), res.end(STUB);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

// scroll so the panel holding `text` sits whole at the screen's foot, then a little more, and let the slide settle
async function at(page, text) {
  await page.evaluate((t) => {
    const el = [...document.querySelectorAll(".fl-panel")].find((e) => e.textContent.includes(t));
    const r = el.getBoundingClientRect();
    window.scrollBy({ top: r.bottom - innerHeight + 40, behavior: "instant" });
  }, text);
  await page.waitForTimeout(1500);
  return page.evaluate(() => {
    const layer = [...document.querySelectorAll(".fl-slide.fl-up .fl-slide-layer")].filter((l) => !l.classList.contains("fl-gone")).pop();
    if (!layer) return null;
    const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    return {
      slide: box(layer.querySelector(".fl-slide-in")),
      marks: [...layer.querySelectorAll(".fl-slide-mark")].map(box),
      badges: document.querySelectorAll(".fl-slide-mark-num").length,
      key: [...document.querySelectorAll(".fl-slide-key")].filter((k) => !k.hidden && k.textContent.trim()).length,
      tags: [...layer.querySelectorAll(".fl-slide-tag, .fl-slide-mark-label")].map((t) => ({ text: t.textContent.trim(), bg: getComputedStyle(t).backgroundColor, fg: getComputedStyle(t).color, ...box(t) })),
      markColor: (layer.querySelector(".fl-slide-mark") && getComputedStyle(layer.querySelector(".fl-slide-mark")).borderTopColor) || "",
      leaders: [...layer.querySelectorAll(".fl-slide-lines line")].map((l) => { const o = layer.querySelector(".fl-slide-lines").getBoundingClientRect(); return { x1: +l.getAttribute("x1") + o.left, y1: +l.getAttribute("y1") + o.top, x2: +l.getAttribute("x2") + o.left, y2: +l.getAttribute("y2") + o.top }; }),
      W: innerWidth, H: innerHeight,
    };
  });
}

const browser = await chromium.launch();
try {
  for (const [w, h, mobile] of [[1366, 768, false], [390, 844, true]]) {
    const tag = `${w}`;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.route("https://sf-works.org/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: STUB }));
    await page.goto(base + "/board", { waitUntil: "load" });
    await page.waitForFunction(() => window.__mounted === 1 && !!document.querySelector(".ms-flow.fl-on .fl-panel"), null, { timeout: 30000 });
    await page.evaluate(() => window.scrollTo({ top: document.querySelector(".ms-flow").getBoundingClientRect().top + scrollY, behavior: "instant" }));
    await page.waitForTimeout(500);

    const one = await at(page, "In March 2026");
    check(!!one, `${tag}: at [1] the slide is up`);
    if (one) check(one.tags.length === 0 && one.badges === 0 && one.key === 0, `${tag}: at [1] the slide comes in with no labels, badges or key (${one.tags.length} labels, ${one.badges} badges)`);

    // Bryan cut the step's [2], with its "10 bus lines" and "1 bus line: the 28" labels, on 2026-12-14; the step ends at
    // [1] and its 1.2, so no label, badge or key comes in at all.
    check(Object.keys(states).every((k) => parseFloat(k) < 2), `${tag}: the step has no state from [2] on (${Object.keys(states)})`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `eq-1-${tag}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`equity slide labels: ${failed} failed`); process.exit(1); }
console.log("equity slide labels: ok");
