// Every slide a Part 1 story shows over its map fills the room the story's words leave (Bryan, 2026-12-14, on 1.4's
// SFMTA slides: "Slide should also take up more space on screen. Have it take up 90% of available screen space too.").
//
// In Chromium against the live staging site, at each screen size: scroll each story panel's words onto the screen in
// turn, and wherever a slide is up, measure it. The room is the story's stage less the words box: right of the box
// when the story is wide, above it on a phone. The slide image must reach at least 88% of the room's width or of its
// height, whichever binds (flow-story.mjs aims at 90%), keep its own shape, stay out from under the words, and leave
// its credit line on screen and clear of the words too.
//
// Run: [STORY_SHOTS=dir] node tests/story-slide-fill-browser-test.mjs [base], base defaulting to
// http://127.0.0.1:8765 (or STORY_BASE).

import { chromium } from "playwright";

const BASE = (process.argv[2] || process.env.STORY_BASE || "http://127.0.0.1:8765").replace(/\/$/, "");
const PAGES = ["transit"];
const SIZES = [[1366, 768], [1024, 768], [390, 844]];
const MIN = 0.88, SLACK = 4;

const browser = await chromium.launch();
let fail = 0, seen = 0;
for (const [W, H] of SIZES) for (const page of PAGES) {
  const p = await browser.newPage({ viewport: { width: W, height: H } });
  await p.goto(`${BASE}/transportation/safer-streets-whitepaper/part-1/${page}/`, { waitUntil: "load", timeout: 120000 });
  await p.waitForFunction(() => document.querySelector(".fl-on .fl-panel"), null, { timeout: 20000 });
  const done = new Set();
  const panels = await p.evaluate(() => [...document.querySelectorAll(".fl-on")].map((st) => st.querySelectorAll(".fl-panel").length));
  // each panel at five points of its way up the screen, so a card's later parts ("[2]", "[3]") and their labels come in
  for (let s = 0; s < panels.length; s++) for (let i = 0; i < panels[s]; i++) for (let k = 0; k < 5; k++) {
    const ok = await p.evaluate(([s, i, k]) => {
      const st = document.querySelectorAll(".fl-on")[s], pn = st.querySelectorAll(".fl-panel")[i];
      const at = pn.previousElementSibling && pn.previousElementSibling.classList.contains("fl-at") && st.classList.contains("fl-narrow") ? pn.previousElementSibling : pn;
      const sc = (function up(e) { for (; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e; } return document.scrollingElement; })(st);
      const top = at.getBoundingClientRect().top, h = pn.getBoundingClientRect().height, view = sc === document.scrollingElement ? innerHeight : sc.getBoundingClientRect().bottom;
      // from its foot just on the screen (k 0) to its top just leaving it (k 4)
      const start = view - h - 16, end = 8;
      sc.scrollBy(0, top - (start + (end - start) * k / 4));
      return true;
    }, [s, i, k]);
    if (!ok) continue;
    await p.waitForTimeout(1400);   // the slide fades in over half a second, and lays out once its image is in
    const r = await p.evaluate(([s, i]) => {
      const tags = document.querySelectorAll(".fl-on")[s].querySelectorAll(".fl-slide-layer:not(.fl-gone) .fl-slide-tag").length;
      const st = document.querySelectorAll(".fl-on")[s], pn = st.querySelectorAll(".fl-panel")[i].getBoundingClientRect();
      const box = st.querySelector(".fl-slide.fl-up");
      if (!box) return null;
      const layer = [...box.querySelectorAll(".fl-slide-layer")].filter((l) => !l.classList.contains("fl-gone")).pop();
      if (!layer) return null;
      const g = st.querySelector(".fl-graphic").getBoundingClientRect(), img = layer.querySelector(".fl-slide-in img"), q = layer.querySelector(".fl-slide-in").getBoundingClientRect();
      const cr = layer.querySelector(".fl-slide-credit"), c = cr ? cr.getBoundingClientRect() : null;
      const narrow = st.classList.contains("fl-narrow");
      const vt = Math.max(g.top, 0), vb = Math.min(g.bottom, innerHeight), vl = Math.max(g.left, 0), vr = Math.min(g.right, innerWidth);
      const room = narrow ? { l: vl, t: vt, r: vr, b: Math.min(vb, pn.top) } : { l: Math.max(vl, pn.right), t: vt, r: vr, b: vb };
      return { narrow, room, img: { l: q.left, t: q.top, r: q.right, b: q.bottom }, ratio: img && img.naturalWidth ? img.naturalWidth / img.naturalHeight : null,
        credit: c && c.height ? { l: c.left, t: c.top, r: c.right, b: c.bottom } : null, src: (img && img.getAttribute("src") || "").split("/").pop().slice(0, 50), words: st.querySelectorAll(".fl-panel")[i].textContent.slice(0, 40), tags };
    }, [s, i]);
    if (!r) continue;
    const key = `${s}.${i} ${r.src} ${r.tags}`;
    if (done.has(key)) continue;
    done.add(key);
    seen++;
    const rw = r.room.r - r.room.l, rh = r.room.b - r.room.t, iw = r.img.r - r.img.l, ih = r.img.b - r.img.t, fill = Math.max(iw / rw, ih / rh);
    const bad = [];
    if (fill < MIN) bad.push(`fills ${Math.round(fill * 100)}%`);
    const inRoom = (b) => b.l >= r.room.l - SLACK && b.t >= r.room.t - SLACK && b.r <= r.room.r + SLACK && b.b <= r.room.b + SLACK;
    if (!inRoom(r.img)) bad.push("runs under the words or off the stage");
    if (!r.credit) bad.push("no credit line shows");
    else if (!inRoom(r.credit)) bad.push(`credit line ${JSON.stringify(Object.fromEntries(Object.entries(r.credit).map(([k, v]) => [k, Math.round(v)])))} is off the room`);
    if (r.ratio && Math.abs(iw / ih - r.ratio) / r.ratio > 0.03) bad.push(`drawn ${(iw / ih).toFixed(2)}:1, the image is ${r.ratio.toFixed(2)}:1`);
    if (bad.length) fail++;
    console.log(`${bad.length ? "FAIL" : "ok  "} ${page}#${s}.${i} ${W}x${H}${r.narrow ? " (narrow)" : ""} ${r.src} (${r.tags} labels): slide ${Math.round(iw)}x${Math.round(ih)} in room ${Math.round(rw)}x${Math.round(rh)}, ${Math.round(fill * 100)}%${bad.length ? " - " + bad.join("; ") : ""}`);
    if (process.env.STORY_SHOTS) await p.screenshot({ path: `${process.env.STORY_SHOTS}/slide-${page}-${s}-${i}-${r.tags}-${W}x${H}.png` });
  }
  await p.close();
}
await browser.close();
if (!seen) { console.log("FAIL no slide came up"); process.exit(1); }
console.log(fail ? `${fail} failed` : `all ${seen} slide views fill their room`);
process.exit(fail ? 1 : 0);
