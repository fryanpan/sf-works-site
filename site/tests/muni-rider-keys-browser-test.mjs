#!/usr/bin/env node
// The Muni dashboard's rider-map keys, in a real browser at 1366 and 390 wide. Bryan, 2026-12-15, on the "Total time
// on transit" key, which drew "SF avg 31.8 min 23 27 31 33 38 52 min": "Scale numbers are weird, the 3852 min looks like
// it's all jumbled together. Numbers should line up with the mark. Please also use common components that are well
// designed and tested". Every rider map's key (commuters and high schoolers, at every area level) is the site's stepped
// key (src/seq-key.mjs) with all of SF's figure as its mark, and on every one:
//   (a) no two text labels' boxes overlap;
//   (b) each number label but the two ends is centred within 2 px of its boundary (the edge between two colours);
//   (c) there is exactly one "SF avg" label, centred within 2 px of SF's tick, and the tick sits on the middle boundary;
//   (d) no number carries a unit: the unit is said once, in SF's label;
//   (e) the key is the shared component (docs/product/ui-components.md: a page-local stepped key is a defect).
//
//   node tests/muni-rider-keys-browser-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium).
import http from "node:http";
import { chromium } from "playwright";

const { withBase } = await import("../scripts/site-files.mjs");
const muni = await import("../src/pages/transportation-muni.mjs");
const html = withBase(muni.render());
const server = http.createServer((req, res) => {
  if (new URL(req.url, "http://x").pathname !== "/transportation/muni/") { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}/transportation/muni/`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const browser = await chromium.launch();
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    let total = 0;
    for (const area of ["tract", "hood", "district"]) {
      await page.goto(`${base}?area=${area}`);
      await page.waitForTimeout(300);
      // every visible key: its text labels, its colour swatches and its SF tick, read generically so the test reads any
      // key drawn as SVG text and rects or as the shared key's spans
      const keys = await page.evaluate(() => [...document.querySelectorAll(".mc-key")].filter((k) => k.getBoundingClientRect().width > 0).map((k) => {
        const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, x: (r.left + r.right) / 2 }; };
        const texts = [...k.querySelectorAll("text, span")].filter((e) => ![...e.children].length && e.textContent.trim()).map((e) => ({ s: e.textContent.trim(), ...box(e) }));
        const sw = [...k.querySelectorAll("rect, .sk-c")].map(box).sort((a, b) => a.l - b.l);
        const tick = k.querySelector(".sk-t, .mc-sf-tick");
        const title = k.closest(".mc-map")?.querySelector(".mc-h")?.textContent || "?";
        return { title, texts, sw, tick: tick ? box(tick) : null, shared: !!k.querySelector(".seq-key") };
      }));
      total += keys.length;
      for (const k of keys) {
        const tag = `${width} ${area} "${k.title}"`;
        const bad = [];
        // (a) no two labels overlap
        for (let i = 0; i < k.texts.length; i++) for (let j = i + 1; j < k.texts.length; j++) {
          const a = k.texts[i], b = k.texts[j];
          if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) bad.push(`"${a.s}" overlaps "${b.s}"`);
        }
        check(!bad.length, `${tag}: no labels overlap${bad.length ? ` (${bad.join("; ")})` : ""}`);
        // the boundaries: each swatch's left edge, the last one's right edge; between two swatches, their gap's middle
        const n = k.sw.length, xs = [k.sw[0].l];
        for (let i = 1; i < n; i++) xs.push((k.sw[i - 1].r + k.sw[i].l) / 2);
        xs.push(k.sw[n - 1].r);
        const sfs = k.texts.filter((t) => /^SF avg/.test(t.s)), nums = k.texts.filter((t) => !/^SF avg/.test(t.s)).sort((a, b) => a.x - b.x);
        // (c) one SF label on the tick, the tick on the middle boundary
        check(sfs.length === 1 && k.tick && Math.abs(sfs[0].x - k.tick.x) <= 2 && Math.abs(k.tick.x - xs[n / 2]) <= 2,
          `${tag}: one "SF avg" label (${sfs.map((s) => s.s).join(", ")}) on SF's tick at the middle boundary`);
        // (b) the numbers, one a boundary but SF's, each inner one centred on its boundary
        const want = xs.filter((_, i) => i !== n / 2);
        const off = nums.map((t, i) => (i === 0 || i === nums.length - 1 ? 0 : Math.abs(t.x - want[i])));
        check(nums.length === want.length && off.every((d) => d <= 2),
          `${tag}: ${nums.length} numbers for ${want.length} boundaries, inner ones within 2 px of theirs (off by ${off.map((d) => d.toFixed(1)).join(", ")})`);
        // (d) the unit once, in SF's label
        check(nums.every((t) => /^\d+(\.\d)?$/.test(t.s)), `${tag}: the numbers are bare (${nums.map((t) => t.s).join(" ")})`);
        // (e) the shared stepped key
        check(k.shared, `${tag}: the key is src/seq-key.mjs's`);
      }
    }
    // commuters 4 maps at 3 levels, high schoolers 3 at 2: 18 keys across the three loads, whatever each load shows
    check(total >= 18, `${width}: ${total} keys checked across the area levels`);
    check(!errors.length, `${width}: no page errors (${errors.join("; ")})`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`muni-rider-keys-browser-test: ${failed} failed`); process.exit(1); }
console.log("muni-rider-keys-browser-test: ok");
