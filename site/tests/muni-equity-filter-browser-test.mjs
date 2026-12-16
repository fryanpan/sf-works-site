#!/usr/bin/env node
// The Region Size switch and its equity filter on the Muni dashboard, in a real browser (src/muni-community.mjs
// areaSwitch, AREA_JS). Bryan, 2026-12-15: "associate this under commutes instead of floating it above ... put it right
// above the charts, and give it a label 'Region Size'. And add another toggle beside it for census tract to filter on
// MTC Equity Priority only (but still compare vs. SF wide averages). And if I choose neighborhoods, toggle to SFMTA
// Equity Priority".
//   - the switch sits under the commuters' subtitle and right above their maps, labelled Region Size;
//   - the filter reads "MTC Equity Priority only" on tracts, "SFMTA Equity Priority only" on neighborhoods, and hides
//     on districts;
//   - ticked, every tract off MTC's list goes grey and can't be picked, every listed tract keeps its colour; same for
//     neighborhoods' bubbles;
//   - the keys' breaks and SF marks are the same ticked or not;
//   - it survives a level switch and a reload.
// SHOTS=<dir> also saves the commuters' section at 1366 and 390 wide, filter off and on.
//
//   node tests/muni-equity-filter-browser-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium).
import http from "node:http";
import { chromium } from "playwright";

const { withBase } = await import("../scripts/site-files.mjs");
const muni = await import("../src/pages/transportation-muni.mjs");
const C = await import("../src/muni-community.mjs");
const html = withBase(muni.render());
const server = http.createServer((req, res) => {
  if (new URL(req.url, "http://x").pathname !== "/transportation/muni/") { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/transportation/muni/`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const GREY = "rgb(244, 244, 244)";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  const bar = page.locator('.mc-area-bar[data-for="commute"]');
  const order = await page.evaluate(() => {
    const h4 = document.getElementById("commute-riders"), b = document.querySelector('.mc-area-bar[data-for="commute"]'), m = b.nextElementSibling;
    return { afterSub: h4.nextElementSibling === b, mapsNext: m && m.classList.contains("mc-area"), y: [h4.getBoundingClientRect().bottom, b.getBoundingClientRect().top, b.getBoundingClientRect().bottom, m.getBoundingClientRect().top] };
  });
  check(order.afterSub && order.mapsNext && order.y[0] <= order.y[1] && order.y[2] <= order.y[3], "the switch sits under the commuters' subtitle, right above their maps");
  check((await bar.locator(".mc-area-lbl").textContent()) === "Region Size", "labelled Region Size");
  const eqText = async () => (await bar.locator(".mc-eq").isVisible()) ? (await bar.locator(".mc-eq").innerText()).trim() : null;
  check(await eqText() === "MTC Equity Priority only", `tracts: "MTC Equity Priority only" (got ${await eqText()})`);

  const keys = () => page.evaluate(() => [...document.querySelectorAll(".mc-unit:not([hidden]) .mc-key .mc-scale")].map((k) => k.getAttribute("data-b") + "|" + (k.querySelector(".sk-ml") || {}).textContent));
  const tracts = () => page.evaluate(() => {
    const m = document.querySelector('.mc-area .mc-unit[data-level="tract"] .mc-map svg.mc-map-svg');
    return [...m.querySelectorAll("path[data-d]")].map((p) => ({ eq: p.hasAttribute("data-eq"), fill: getComputedStyle(p).fill, pe: getComputedStyle(p).pointerEvents, attr: p.getAttribute("fill") }));
  });
  const k0 = await keys(), t0 = await tracts();
  if (process.env.SHOTS) {
    for (const [w, h] of [[1366, 900], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.locator('section, h3#commute').first().scrollIntoViewIfNeeded();
      await page.evaluate(() => document.getElementById("commute").scrollIntoView());
      await page.screenshot({ path: `${process.env.SHOTS}/equity-off-${w}.png`, fullPage: false });
    }
    await page.setViewportSize({ width: 1366, height: 900 });
  }
  await bar.locator(".mc-eq-box").check();
  await page.waitForTimeout(400);   // the fill's 0.12 s transition
  const t1 = await tracts(), k1 = await keys();
  const off = t1.filter((t) => !t.eq), on = t1.filter((t) => t.eq);
  check(on.length === C.EQUITY.tract.size && off.length === 241 - on.length, `${on.length} EPC tracts, ${off.length} others`);
  check(off.every((t) => t.fill === GREY && t.pe === "none"), "every tract off the list is grey and can't be picked");
  check(on.every((t, i) => t.pe !== "none" && t.fill === t0.filter((x) => x.eq)[i].fill) && on.some((t) => t.fill !== GREY), "every EPC tract keeps its colour (its own fill, too-few ones their missing-data fill)");
  check(JSON.stringify(k1) === JSON.stringify(k0) && k0.length === 7, "the keys' breaks and SF marks are unchanged with the filter on");
  check(/[?&]eq=1/.test(page.url()), "the address carries ?eq=1");
  if (process.env.SHOTS) {
    for (const [w, h] of [[1366, 900], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => document.getElementById("commute").scrollIntoView());
      await page.screenshot({ path: `${process.env.SHOTS}/equity-on-${w}.png`, fullPage: false });
    }
    await page.setViewportSize({ width: 1366, height: 900 });
  }

  await bar.locator('button[data-area="hood"]').click();
  check(await eqText() === "SFMTA Equity Priority only", `neighborhoods: "SFMTA Equity Priority only" (got ${await eqText()})`);
  check(await bar.locator(".mc-eq-box").isChecked(), "the filter stays on across the level switch");
  const dots = await page.evaluate(() => [...document.querySelector('.mc-area .mc-unit[data-level="hood"] .mc-map svg.mc-map-svg').querySelectorAll("circle[data-d]")].map((c) => ({ eq: c.hasAttribute("data-eq"), fill: getComputedStyle(c).fill, pe: getComputedStyle(c).pointerEvents })));
  check(dots.filter((d) => !d.eq).every((d) => d.fill === "rgb(227, 230, 234)" && d.pe === "none") && dots.filter((d) => d.eq).every((d) => d.pe !== "none" && d.fill !== "rgb(227, 230, 234)"), "neighborhoods: bubbles off SFMTA's list grey, the listed ones coloured");
  if (process.env.SHOTS) {
    await page.evaluate(() => document.getElementById("commute").scrollIntoView());
    await page.screenshot({ path: `${process.env.SHOTS}/equity-on-hood-1366.png`, fullPage: false });
  }
  await bar.locator('button[data-area="district"]').click();
  check(await eqText() === null, "districts: the filter is hidden");
  await page.reload();
  check(await bar.locator(".mc-eq-box").isChecked() && (await page.getAttribute(".mc-area", "data-eq-on")) === "", "the filter survives a reload");
  check(!errors.length, `no page errors (${errors.join("; ")})`);
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`muni-equity-filter-browser-test: ${failed} failed`); process.exit(1); }
console.log("muni-equity-filter-browser-test: ok");
