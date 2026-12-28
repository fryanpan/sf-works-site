#!/usr/bin/env node
// Every Mermaid diagram on the site reads on a phone, and is drawn as before on a laptop (src/mermaid.mjs).
//
// A left-to-right flowchart ("Framework Outline" on Part 1's convenience section) was shrunk to the width of a 390px
// phone, which drew its words at 3.3px. So, for every page with a ```mermaid block in content/:
//   - at 390 wide every word on every diagram is 12px or more, each diagram fits its box with no sideways scroll inside
//     it, no word is cut, and the page doesn't scroll sideways;
//   - turning the phone or narrowing the window redraws the diagrams for the new width;
//   - at 1366 wide each diagram is exactly what Mermaid draws from the same source with the site's settings alone.
//
//   node tests/mermaid-phone-text-browser-test.mjs [--shots <dir>]
//
// Needs Playwright's Chromium, and Mermaid from its CDN, as a reader's browser does. Runs with no build.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { phoneSource } from "../src/mermaid.mjs";

const SITE = path.resolve(import.meta.dirname, "..");
const CONTENT = path.join(SITE, "content");
const MIN_PX = 12;
const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };

// The phone's source keeps every box's words and every arrow: inputs to one step become one list, and nothing else changes.
check(phoneSource("flowchart LR\n  A[One] --> D\n  B[Two, or more] --> D\n  C[Three] --> D\n  D[Step] --> E[End]")
  === 'flowchart TB\ninputs_D["• One<br>• Two, or more<br>• Three"] --> D\n  D[Step] --> E[End]', "three plain inputs to a step are listed in one box");
check(phoneSource("flowchart TD\n  A[One] --> D\n  B[Two] --> D\n  C[Three] --> D\n  A --> E").split("\n").length === 5, "a box with two arrows out stays its own box");
check(phoneSource('flowchart TD\n  A -->|"Stop sign or all-way stop"| B') === 'flowchart TD\n  A -->|"Stop sign or<br>all-way stop"| B', "a long arrow label breaks into lines");
check(phoneSource("sequenceDiagram\n  A->>B: hi") === "sequenceDiagram\n  A->>B: hi", "a diagram that isn't a flowchart is left alone");

// Every content file with a diagram, and the page that shows it: its own page, or the page module that reads it.
const { mdPages, renderPage } = await import("../src/md-pages.mjs");
const modules = fs.readdirSync(path.join(SITE, "src", "pages")).filter((f) => f.endsWith(".mjs"))
  .map((f) => [f, fs.readFileSync(path.join(SITE, "src", "pages", f), "utf8")]);
const pages = new Map(); // address -> { html, diagrams }
for (const src of fs.readdirSync(CONTENT, { recursive: true }).map((f) => f.split(path.sep).join("/")).filter((f) => /\.mdx?$/.test(f)).sort()) {
  const diagrams = (fs.readFileSync(path.join(CONTENT, src), "utf8").match(/^```mermaid[ \t]*$/gm) ?? []).length;
  if (!diagrams) continue;
  const own = mdPages().find((p) => p.src === src);
  if (own) {
    if (own.status !== "teaser") pages.set(own.path, { html: renderPage(own, { feedbackOn: false }), diagrams });
    continue;
  }
  if (/^---\r?\n/.test(fs.readFileSync(path.join(CONTENT, src), "utf8"))) continue; // a page this build leaves out, such as a draft
  const name = src.replace(/\.mdx?$/, "");
  const mod = modules.find(([, text]) => text.includes(`content("${name}"`));
  check(mod, `content/${src} has a diagram, and a page module shows it`);
  if (!mod) continue;
  const m = await import(`../src/pages/${mod[0]}`);
  pages.set(m.path, { html: await m.render(), diagrams });
}
check(pages.size >= 4, `found the pages with diagrams (${[...pages.keys()].join(", ")})`);

const server = http.createServer((req, res) => {
  const body = pages.get(new URL(req.url, "http://x").pathname)?.html;
  if (body == null) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const browser = await chromium.launch();

// A diagram is drawn once its SVG is in place and has stopped changing.
const drawn = async (page) => {
  await page.evaluate(() => { delete window.__last; });
  await page.waitForFunction(() => {
    const all = [...document.querySelectorAll("pre.mermaid")];
    const now = all.every((p) => p.querySelector("svg")) && all.map((p) => p.innerHTML).join("");
    if (!now || now !== window.__last) { window.__last = now; window.__since = Date.now(); return false; }
    return Date.now() - window.__since > 2000;
  }, null, { timeout: 60000, polling: 100 });
};
const open = async (w, at) => {
  const touch = w < 600;
  const page = await browser.newPage({ viewport: { width: w, height: touch ? 844 : 768 }, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 2 : 1 });
  await page.route(/userback\.io|googletagmanager|google-analytics/, (r) => r.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}${at}`, { waitUntil: "load" });
  await drawn(page);
  return page;
};
const measure = (page) => page.evaluate(() => ({
  over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  diagrams: [...document.querySelectorAll("pre.mermaid")].map((pre) => {
    const box = pre.closest("figure") ?? pre, svg = pre.querySelector("svg"), words = [], cut = [];
    const walk = document.createTreeWalker(svg, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      const el = t.parentElement;
      if (!t.textContent.trim() || el.closest("style, title, desc, defs")) continue;
      const g = el.closest("foreignObject, text"), r = document.createRange();
      r.selectNodeContents(t);
      const b = r.getBoundingClientRect(), s = svg.getBoundingClientRect(), f = g.getBoundingClientRect();
      if (!b.width) continue;
      words.push(parseFloat(getComputedStyle(el).fontSize) * g.getScreenCTM().a);
      if (b.left < s.left - 1 || b.right > s.right + 1 || b.top < s.top - 1 || b.bottom > s.bottom + 1
        || g.tagName === "foreignObject" && (b.right > f.right + 2 || b.left < f.left - 2 || b.bottom > f.bottom + 3)) cut.push(t.textContent.trim().slice(0, 30));
    }
    return { name: svg.textContent.replace(/[\s\S]*\}/, "").trim().slice(0, 30), n: words.length, min: Math.min(...words), cut, scrolls: box.scrollWidth - box.clientWidth, w: svg.getBoundingClientRect().width, h: svg.getBoundingClientRect().height };
  }),
}));
const readable = (m, w, at, want) => {
  check(m.over <= 0, `${w} ${at}: the page doesn't scroll sideways (${m.over}px over)`);
  check(m.diagrams.length === want, `${w} ${at}: all ${want} diagrams are drawn (${m.diagrams.length})`);
  m.diagrams.forEach((d, i) => {
    check(d.n > 0 && d.min >= MIN_PX - 0.01, `${w} ${at} diagram ${i + 1}: its smallest word is ${MIN_PX}px or more (${d.min.toFixed(1)}px; ${Math.round(d.w)} by ${Math.round(d.h)})`);
    check(d.scrolls <= 0 && !d.cut.length, `${w} ${at} diagram ${i + 1}: it fits its box, with no word cut (${d.scrolls}px over; cut: ${d.cut.join(", ") || "none"})`);
  });
};
const shoot = async (page, at, w) => {
  if (!SHOTS) return;
  const figs = page.locator("pre.mermaid");
  for (let i = 0; i < await figs.count(); i++) await figs.nth(i).screenshot({ path: path.join(SHOTS, `${at.split("/").pop()}-${i + 1}-${w}.png`) });
};

try {
  for (const [at, { diagrams }] of pages) {
    const phone = await open(390, at);
    readable(await measure(phone), 390, at, diagrams);
    await shoot(phone, at, 390);

    // turned sideways and back: drawn again for each width
    await phone.setViewportSize({ width: 844, height: 390 });
    await phone.waitForTimeout(600);
    await drawn(phone);
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.waitForTimeout(600);
    await drawn(phone);
    readable(await measure(phone), "390, after turning", at, diagrams);
    await phone.close();

    const laptop = await open(1366, at);
    const same = await laptop.evaluate(async () => {
      const { default: mermaid } = await import("https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs");
      mermaid.initialize({ startOnLoad: false, theme: "base", flowchart: { curve: "basis", useMaxWidth: true, wrappingWidth: 340 },
        themeVariables: { fontFamily: getComputedStyle(document.body).fontFamily, fontSize: "14px",
          primaryColor: "#ffffff", primaryBorderColor: "#4a5560", primaryTextColor: "#1d2a36", lineColor: "#7a8590" } });
      const html = await (await fetch(location.href)).text();
      const srcs = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("pre.mermaid")].map((p) => p.textContent);
      const out = [];
      for (const [i, pre] of [...document.querySelectorAll("pre.mermaid")].entries()) {
        const was = pre.querySelector("svg");
        const { svg } = await mermaid.render("same" + i, srcs[i]);
        const d = document.createElement("div");
        d.innerHTML = svg;
        const shape = (s) => [s.getAttribute("viewBox"), s.style.maxWidth, ...[...s.querySelectorAll("g.node, g.cluster, g.edgeLabel")].map((g) => g.getAttribute("transform") + g.textContent), ...[...s.querySelectorAll("path.flowchart-link")].map((p) => p.getAttribute("d"))].join("\n");
        out.push(shape(was) === shape(d.querySelector("svg")));
      }
      return out;
    });
    same.forEach((ok, i) => check(ok, `1366 ${at} diagram ${i + 1}: drawn as Mermaid draws it with the site's settings`));
    await shoot(laptop, at, 1366);
    await laptop.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log("mermaid-phone-text: ok");
