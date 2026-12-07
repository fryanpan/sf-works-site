// The board's <MapStory> and <MapStep> (content/transportation/safer-streets-whitepaper/components/) in a real
// browser, at a laptop and a phone.
//
// Bryan, 2026-12-07, on the comfort map story in Part 1's board doc: "the scrolling story looks totally broken". The
// board drew the <MapStory> block as its raw text, since nothing on the board drew the tag. The two components draw it
// in the doc the way the site does: the map pinned with position: sticky, the steps scrolling over it as cards, and
// Scrollama saying which step is being read. So, in a stand-in for the board's doc page (a header, then a scrolling
// column, with the map framed from another origin as the board's app door frames it), at 1366 by 768 and 390 by 844:
//   - each step's words are on screen, whole, when that step is being read, and only that step is marked active;
//   - the map frame gets that step's state, as the story's own markdown gives it;
//   - the map stays pinned to the top of the column while the steps scroll, and fills it;
//   - no card overlaps another, and nothing is wider than the screen.
// Then that the comfort map's story mode takes a state from a parent of another origin, which a board frame always is.
//
// The steps are the comfort story's (content/transportation/comfort-map/story.md). Run: node tests/board-map-story-browser-test.mjs.
// Needs Playwright's Chromium (npx playwright install chromium) and the network, for Scrollama from esm.sh.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";

const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const story = fs.readFileSync(path.join(SITE, "content/transportation/comfort-map/story.md"), "utf8");
const block = /^<MapStory map="comfort">\n([\s\S]*?)^<\/MapStory>/m.exec(story);
if (!block) throw new Error("comfort-map/story.md has no <MapStory map=\"comfort\"> block");
const steps = parseSteps(block[1], "comfort-map/story.md");
const plain = (md) => md.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\s+/g, " ").trim();

// The board compiles the tag as JSX: each step's markdown reaches <MapStep> as text nodes, and each function tag is
// mounted into a div of its own, inner tags first. This page does the same with the two modules.
const HOST = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html, body { margin: 0; height: 100%; overflow: hidden; font: 16px/1.5 Georgia, serif; }
header { height: 80px; background: #eee; }
.prose { position: absolute; top: 80px; bottom: 0; left: 0; right: 0; overflow-y: auto; padding: 24px 16px; box-sizing: border-box; }
.col { max-width: 1010px; margin: 0 auto; }
.filler { height: 900px; }
</style></head><body><header></header><div class="prose"><div class="col">
<p class="filler">Text above the story.</p><div id="host"></div><p class="filler">Text below the story.</p>
</div></div>
<script type="module">
import MapStory from "/components/map-story.mjs";
import MapStep from "/components/map-step.mjs";
const steps = ${JSON.stringify(steps.map((s) => ({ state: s.state, md: s.md })))};
const tag = (fn, props, children) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }); return el; };
const kids = steps.map((s) => tag(MapStep, { state: s.state }, [document.createTextNode("\\n" + s.md + "\\n")]));
document.getElementById("host").append(tag(MapStory, { map: "comfort" }, kids));
</script></body></html>`;

// The map, from another origin: it says it is ready, and keeps each state it is sent.
const MAP = `<!doctype html><html><body style="margin:0;background:#cde"><script>
window.states = [];
addEventListener("message", (e) => {
  if (e.source !== parent || !e.data || e.data.type !== "sfworks:comfort-state") return;
  window.states.push(e.data.state);
  document.body.dataset.state = JSON.stringify(e.data.state);
  parent.postMessage({ type: "sfworks:comfort-idle", n: window.states.length }, "*");
});
parent.postMessage({ type: "sfworks:comfort-ready" }, "*");
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(HOST);
  }
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) {
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
    return res.end(fs.readFileSync(path.join(COMPONENTS, m[1])));
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // The map's own origin, as the board's app door or sf-works.org would serve it.
    await page.route("https://sf-works.org/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: MAP }));
    await page.goto(url, { waitUntil: "load" });
    const drawn = await page.waitForFunction(() => document.querySelectorAll(".ms-step .ms-card").length && document.querySelector(".ms-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(drawn, `${w}: the story draws its cards and frames the map`);
    if (!drawn) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().startsWith("https://sf-works.org/"));
    for (let i = 0; i < steps.length; i++) {
      await page.evaluate((i) => {
        const card = document.querySelectorAll(".ms-card")[i], sc = document.querySelector(".prose");
        const r = card.getBoundingClientRect(), s = sc.getBoundingClientRect();
        sc.scrollTop += r.top + r.height / 2 - (s.top + s.height / 2);
      }, i);
      await page.waitForTimeout(700);
      const at = await page.evaluate((i) => {
        const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };
        const sc = document.querySelector(".prose"), cs = getComputedStyle(sc);
        const cards = [...document.querySelectorAll(".ms-card")];
        return {
          active: [...document.querySelectorAll(".ms-step")].map((s, k) => (s.classList.contains("is-active") ? k : -1)).filter((k) => k >= 0),
          text: cards[i].textContent.replace(/\s+/g, " ").trim(),
          card: box(cards[i]),
          others: cards.map(box).filter((_, k) => k !== i),
          graphic: box(document.querySelector(".ms-graphic")),
          view: { top: box(sc).top + parseFloat(cs.paddingTop), bottom: box(sc).bottom - parseFloat(cs.paddingBottom) },
          vw: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
        };
      }, i);
      const sent = await frame()?.evaluate(() => document.body.dataset.state || null);
      const n = i + 1;
      check(at.active.length === 1 && at.active[0] === i, `${w}: step ${n} is the one marked active (got ${at.active})`);
      check(at.text === plain(steps[i].md), `${w}: step ${n} shows its words: "${at.text.slice(0, 50)}..."`);
      check(at.card.top >= at.view.top - 1 && at.card.bottom <= at.view.bottom + 1 && at.card.right <= at.vw, `${w}: step ${n}'s card is whole on screen`);
      check(sent === JSON.stringify(steps[i].state), `${w}: the map got step ${n}'s state (${sent})`);
      check(Math.abs(at.graphic.top - at.view.top) <= 2 && Math.abs(at.graphic.bottom - at.view.bottom) <= 2, `${w}: step ${n}: the map is pinned and fills the column (top ${Math.round(at.graphic.top)} vs ${Math.round(at.view.top)}, bottom ${Math.round(at.graphic.bottom)} vs ${Math.round(at.view.bottom)})`);
      check(at.others.every((o) => o.bottom <= at.card.top || o.top >= at.card.bottom), `${w}: step ${n}'s card overlaps no other card`);
      check(at.scrollWidth <= at.vw, `${w}: step ${n}: nothing is wider than the screen`);
    }
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}

// The comfort map's story mode, framed by a board doc, sits in a sandboxed frame whose origin is opaque, so it must
// take a state from its parent whatever the parent's origin, and answer to any origin.
const map = fs.readFileSync(path.join(SITE, "data/comfort-map/page.html"), "utf8");
const listener = /addEventListener\("message", function \(e\) \{[\s\S]*?sfworks:comfort-state[\s\S]*?\n {4}\}\);/.exec(map)?.[0] ?? "";
check(listener.includes("e.source !== window.parent") && !/e\.origin/.test(listener), "the comfort map's story mode takes a state from its parent, whatever its origin");
check(!/postMessage\(\{ type: "sfworks:comfort-(ready|idle)"[^)]*\}, location\.origin\)/.test(map), "the comfort map answers its parent at any origin");

if (failures.length) {
  console.error(`\n${failures.length} failed`);
  process.exit(1);
}
console.log("\nall passed");
