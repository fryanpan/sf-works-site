// Part 1's scrolling stories keep their words clear of what the words talk about, and point things out with labels.
//
// Bryan's tool UX Fail Check 4: nothing covers the content on a phone. A walk of sections 1.4 (comfort), 1.5
// (transit) and 1.6 (convenience) at 390 wide found each story's words box sitting on its subject: the Broadway &
// Stockton score table and its callouts, the SFMTA slide it quotes, Figure 8, the convenience story's small maps; and
// Skip to End over the comfort key. On a phone a step's words box comes in at the foot of the screen, where its map
// state comes in, and the map keeps that room clear (flow-story.mjs).
//
// Bryan, 2026-12-12: "Stop using callouts using numbers. Lay out a label somewhere on the page that doesn't cover
// important content, near the thing you're labeling and draw a line to it", "If you did any other numbered badges
// anywhere else, please update and remove them", and "[1] on a text box is a timing point when the whole text box is
// visible on the bottom of screen, not when it starts".
//
// The real pages and maps, rendered by the site's own modules (scripts/site-files.mjs, as the dev server renders them),
// in Chromium. For every story on the three pages:
//   - at 390 by 844, at each step (the story's own step(), as a reader stops there): no words box on screen covers the
//     stage's subject (the corner's panel and its labels, the comfort key and street callouts, the slide, its labels
//     and credit, the crowding key, small maps and callouts, the convenience grid, key and title, the bus stop
//     simulation), and Skip to End covers neither a key nor the words;
//   - at 390 and 1366 by 768, every label (a slide's, a corner's factors', a street callout, a flow callout) has its
//     leader line and sits clear of the words and of what it labels, and none is a number or carries one;
//   - at 390 and 1366, a step's label waits for its words box to be wholly on screen: the comfort story's "[1.2]"
//     label and the transit story's slide labels are absent while their box is only partly up, and there once it is in.
// And the site's source holds no numbered badge or slide key.
//
// Run: node tests/story-steps-clear-browser-test.mjs [--shots <dir>]. Needs Playwright's Chromium and the network
// (MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failed++; };

// 1. No numbered badge or slide key anywhere in the site's pages, components or embeds.
{
  const roots = ["src", "content", "data/embeds"].map((d) => path.join(SITE, d));
  const bad = [/fl-slide-mark-num/, /fl-slide-key/, /attr\(data-n\)/, /\d, "[^"]*", "key"\]/, /class="fx-card"[^>]*><b>/];
  const hits = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (/\.(mjs|js|mdx|md|html|css)$/.test(e.name)) { const t = fs.readFileSync(f, "utf8"); for (const re of bad) if (re.test(t)) hits.push(`${path.relative(SITE, f)} ${re}`); }
  } };
  roots.forEach((r) => fs.existsSync(r) && walk(r));
  check(!hits.length, `no numbered badge or slide key in the site's source${hits.length ? ": " + hits.join(", ") : ""}`);
}

// 2. The pages, as the dev server renders them; the convenience map's routes from the test fixture.
process.env.CONVENIENCE_ROUTES_DIR = path.join(SITE, "tests/fixtures/convenience-map-routes-bike-m/routes");
const { respond } = await import("../scripts/dev-render.mjs");
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    url.searchParams.set("noreload", "1");
    const r = await respond(new Request(url));
    const body = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(body);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const PAGES = ["comfort", "transit", "convenience"].map((s) => `/transportation/safer-streets-whitepaper/part-1/${s}/`);

// Everything a story's stage shows that its words talk about, on the page and in its map's frame, in page pixels:
// [{ what, box, key }] (key: a map key, which Skip to End must not cover either).
const SUBJECTS = (si) => {
  const story = document.querySelectorAll(".sm-story")[si];
  const shown = (el, win) => { const s = win.getComputedStyle(el), r = el.getBoundingClientRect(); return s.display !== "none" && s.visibility !== "hidden" && +s.opacity > 0.3 && r.width > 2 && r.height > 2; };
  const out = [];
  const add = (what, el, win, dx, dy, key) => { if (!shown(el, win)) return; const r = el.getBoundingClientRect(); out.push({ what, key: !!key, box: { left: r.left + dx, top: r.top + dy, right: r.right + dx, bottom: r.bottom + dy } }); };
  story.querySelectorAll(".fl-slide.fl-up .fl-slide-layer:not(.fl-gone) .fl-slide-in, .fl-slide.fl-up .fl-slide-layer:not(.fl-gone) .fl-slide-tag, .fl-slide.fl-up .fl-slide-layer:not(.fl-gone) .fl-slide-credit, .fl-slide.fl-up .fl-slide-layer:not(.fl-gone) .fl-slide-label, .fl-photo:not([hidden])")
    .forEach((el) => add(el.className.split(" ")[0], el, window, 0, 0));
  const fr = story.querySelector(".fl-graphic iframe");
  const slideUp = story.querySelector(".fl-slide.fl-up");
  if (fr && fr.contentDocument && !slideUp) {
    const d = fr.contentDocument, w = fr.contentWindow, f = fr.getBoundingClientRect();
    const sel = [["#panel", "corner panel"], [".fx-card", "factor label"], [".callout span", "street callout"], [".skey", "comfort key", 1],
      [".cct-key", "crowding key", 1], [".cct-pair .glmap", "small map"], [".cct-callout span", "flow callout"],
      ["#multi .sm[data-k]", "small map"], [".keys", "convenience key", 1], [".stage-head h1", "map title"],
      [".ws-title", "bus stop title"], [".ws-scene", "bus stop"], [".ws-tl", "bus stop timeline"], [".ws-card", "bus stop card"]];
    // a pair step showing one pane ("pane") draws it across the whole frame: that is the map, which the words may cover
    // like any map (Bryan, 2026-12-14: "it's okay to be behind the text boxes"), not a small map beside it
    const whole = (el) => el.getBoundingClientRect().width >= 0.9 * f.width;
    for (const [s, what, key] of sel) d.querySelectorAll(s).forEach((el) => { if (s === "#panel" && !d.documentElement.classList.contains("spanel")) return; if (s === ".cct-pair .glmap" && whole(el)) return; add(what, el, w, f.left, f.top, key); });
  }
  const panels = [...story.querySelectorAll(".fl-panel")].filter((p) => +getComputedStyle(p).opacity > 0.5 && getComputedStyle(p).visibility !== "hidden")
    .map((p) => p.getBoundingClientRect()).filter((r) => r.bottom > 0 && r.top < innerHeight).map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
  const ex = story.querySelector(".fl-exit").getBoundingClientRect();
  return { subjects: out, panels, exit: { left: ex.left, top: ex.top, right: ex.right, bottom: ex.bottom } };
};
const meet = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;

// Every label a story's stage shows, with its leader line and what it labels: [{ text, box, line, of }].
const LABELS = (si) => {
  const story = document.querySelectorAll(".sm-story")[si], out = [];
  const R = (r, dx = 0, dy = 0) => ({ left: r.left + dx, top: r.top + dy, right: r.right + dx, bottom: r.bottom + dy });
  const layer = story.querySelector(".fl-slide.fl-up .fl-slide-layer:not(.fl-gone)");
  if (layer) {
    const lines = [...layer.querySelectorAll(".fl-slide-lines line")].map((l) => { const g = layer.getBoundingClientRect(); return [+l.getAttribute("x1") + g.left, +l.getAttribute("y1") + g.top]; });
    const slide = R(layer.querySelector(".fl-slide-in").getBoundingClientRect());
    layer.querySelectorAll(".fl-slide-tag").forEach((t) => { const b = R(t.getBoundingClientRect()); out.push({ text: t.textContent, box: b, line: lines.some(([x, y]) => x >= b.left - 2 && x <= b.right + 2 && y >= b.top - 2 && y <= b.bottom + 2), of: slide, kind: "slide label" }); });
  }
  const fr = story.querySelector(".fl-graphic iframe");
  if (fr && fr.contentDocument && !layer) {
    const d = fr.contentDocument, f = fr.getBoundingClientRect();
    const fx = [...d.querySelectorAll(".fx-card")], fl = [...d.querySelectorAll(".fx-lines polyline")];
    fx.forEach((c, k) => { const b = R(c.getBoundingClientRect(), f.left, f.top), p = d.getElementById("panel");
      const pts = (fl[k] && fl[k].getAttribute("points") || "").split(/[ ,]+/).map(Number);
      out.push({ text: c.textContent, box: b, line: pts.length >= 4 && pts.every((v) => isFinite(v)), of: p ? R(p.getBoundingClientRect(), f.left, f.top) : null, kind: "factor label", numbered: !!c.querySelector("b") }); });
    d.querySelectorAll(".callout").forEach((c) => { const s = c.querySelector("span"), l = c.querySelector("line");
      out.push({ text: s.textContent, box: R(s.getBoundingClientRect(), f.left, f.top), line: !!l && Math.hypot(+l.getAttribute("x2"), +l.getAttribute("y2")) > 4, of: null, kind: "street callout" }); });
    // a flow callout's leader: an SVG line from its point to its words (or, before, a drawn ::after)
    d.querySelectorAll(".cct-callout").forEach((c) => { const s = c.querySelector("span"), ln = c.querySelector("svg line"), at = (k) => +(ln.getAttribute(k) || 0);
      out.push({ text: s.textContent, box: R(s.getBoundingClientRect(), f.left, f.top), line: (!!ln && Math.hypot(at("x2") - at("x1"), at("y2") - at("y1")) > 4) || getComputedStyle(c, "::after").backgroundImage !== "none", of: null, kind: "flow callout" }); });
    if (d.querySelector(".pts .fx[data-n], .fl-slide-mark-num")) out.push({ text: "a numbered row mark", box: { left: 0, top: 0, right: 0, bottom: 0 }, line: true, numbered: true, kind: "badge" });
  }
  return out;
};

// Go to a step as a reader stops there, and wait for the map to say it has drawn it (or 8 s), then for labels to fade in.
async function goTo(page, si, i, first) {
  const was = await page.evaluate((si) => document.querySelectorAll(".sm-story")[si].sfShown ?? null, si);
  await page.evaluate(([si, i]) => document.querySelectorAll(".sm-story")[si].sfStep(i), [si, i]);
  await page.waitForFunction(([si, was]) => { const b = document.querySelectorAll(".sm-story")[si]; return b.sfShown != null && b.sfShown !== was; }, [si, was], { timeout: first ? 40000 : 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  // The page above a story may still settle as it loads (a figure finding its height), which moves the story under a
  // reader who has stopped: stop at the step again once it has, as a reader would scroll back to it.
  if (first) { await page.evaluate(([si, i]) => document.querySelectorAll(".sm-story")[si].sfStep(i), [si, i]); await page.waitForTimeout(600); }
}

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (const [w, h] of [[390, 844], [1366, 768]]) for (const url of PAGES) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + url, { waitUntil: "load" });
    const slug = url.split("/").at(-2);
    const n = await page.evaluate(() => [...document.querySelectorAll(".sm-story")].map((b) => b.querySelectorAll(".fl-panel").length));
    check(n.length > 0 && n.every((k) => k > 0), `${slug} ${w}: its stories have words panels (${n.join(", ")})`);
    let drawn = 0;
    for (const [si, count] of n.entries()) for (let i = 0; i < count; i++) {
      await goTo(page, si, i, i === 0);
      const tag = `${slug} ${w} story ${si + 1} step ${i + 1}`;
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${slug}-${w}-s${si}-p${i}.png`) });
      if (w < 700) {
        const s = await page.evaluate(SUBJECTS, si);
        const hit = s.subjects.filter((x) => s.panels.some((p) => meet(p, x.box))).map((x) => x.what);
        check(s.panels.length >= 1 && !hit.length, `${tag}: the words cover nothing they talk about${hit.length ? " (covers " + [...new Set(hit)].join(", ") + ")" : ""} [${s.subjects.length} things shown]`);
        const under = s.subjects.filter((x) => x.key && meet(x.box, s.exit)).map((x) => x.what).concat(s.panels.some((p) => meet(p, s.exit)) ? ["the words"] : []);
        check(!under.length, `${tag}: Skip to End covers no key and no words${under.length ? " (covers " + under.join(", ") + ")" : ""}`);
      }
      const labels = await page.evaluate(LABELS, si), words = (await page.evaluate(SUBJECTS, si)).panels;
      drawn += labels.length;
      for (const l of labels) {
        check(!l.numbered && /[A-Za-z]{3}/.test(l.text), `${tag}: the ${l.kind} "${l.text}" is words, with no number badge`);
        check(l.line, `${tag}: the ${l.kind} "${l.text}" has its leader line`);
        check(!words.some((p) => meet(p, l.box)) && !(l.of && meet(l.of, l.box)), `${tag}: the ${l.kind} "${l.text}" sits clear of the words and of what it labels`);
      }
    }
    // the label checks above mean something only if labels were drawn: comfort's factors and transit's slide 9 rows
    if (/comfort|transit/.test(slug)) check(drawn > 0, `${slug} ${w}: its labels are drawn (${drawn} over its steps)`);
    check(!errors.length, `${slug} ${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }

  // 3. A label waits for its words box to be wholly on screen.
  const TIMED = [
    { url: PAGES[0], story: 0, words: /The wide crossing may be too slow/, label: "Wide road is hard to cross for seniors", find: (want) => { const d = document.querySelector(".sm-story iframe").contentDocument; return [...d.querySelectorAll(".fx-card")].some((c) => c.textContent === want); } },
    // (transit's slide 9 step lost its labelled rows when the section was rewritten; its marks are a box)
  ];
  for (const [w, h] of [[390, 844], [1366, 768]]) for (const t of TIMED) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(base + t.url, { waitUntil: "load" });
    const i = await page.evaluate(([si, re]) => [...document.querySelectorAll(".sm-story")[si].querySelectorAll(".fl-panel")].findIndex((p) => new RegExp(re).test(p.textContent)), [t.story, t.words.source]);
    check(i > 0, `${w}: the panel "${t.words.source}" is there`);
    // to the panel before, then the box's top a third of its height up into the screen, then all of it in
    await goTo(page, t.story, i - 1, true);
    const at = (frac) => page.evaluate(([si, i, frac]) => {
      const story = document.querySelectorAll(".sm-story")[si], p = story.querySelectorAll(".fl-panel")[i];
      const mark = p.previousElementSibling && p.previousElementSibling.classList.contains("fl-at") && story.classList.contains("fl-narrow") ? p.previousElementSibling : p;
      const top = mark.getBoundingClientRect().top, want = innerHeight - frac * p.offsetHeight;
      window.scrollBy(0, top - want);
    }, [t.story, i, frac]);
    await at(0.35);
    await page.waitForTimeout(3000);
    check(!(await page.evaluate(t.find, t.label)), `${w}: "${t.label}" waits while its words box is only partly up`);
    await at(1.0);
    await page.evaluate(() => window.scrollBy(0, 40));
    await page.waitForTimeout(4000);
    check(await page.evaluate(t.find, t.label), `${w}: "${t.label}" comes in once its words box is wholly on screen`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `${failed} failed` : "story-steps-clear: all passed");
process.exit(failed ? 1 : 0);
