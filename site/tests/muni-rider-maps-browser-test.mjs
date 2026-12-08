#!/usr/bin/env node
// The Muni dashboard front page's riders figures (src/muni-community.mjs districtMaps), in a real browser. Bryan,
// 2026-12-08, on the commuters' figure: "Change this instead to a small multiple map where if you highlight a
// district, you get the same district highlighted in other maps. One row of three charts, full width ... Show
// ridership in bubble size, and the KPI using colors."
//   - each riders figure (commuters, high schoolers) draws three maps, one per measure, each with all 11 districts;
//   - at 1366 wide the three sit in one row, wider than the text column; at 390 they stack and fit the width;
//   - hovering a district in one map highlights the same district in the other two and prints its values;
//   - tapping a district does the same, and leaving puts the city's figures back;
//   - the readout gives the share of ride minutes on rail and cable car, which send no crowding readings.
//
//   node tests/muni-rider-maps-browser-test.mjs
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
const url = `http://127.0.0.1:${server.address().port}/transportation/muni/`;

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const browser = await chromium.launch();
try {
  for (const id of ["commute-riders", "school-riders"]) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    // the figure right after the section's heading
    const figSel = `h4#${id} ~ figure.mc-maps-fig`;
    const fig = page.locator(figSel).first();
    const nFig = await page.locator(figSel).count();
    check(nFig > 0, `${id}: a small-multiple map figure follows the heading`);
    if (!nFig) { await page.close(); continue; }
    const maps = fig.locator(".mc-map");
    check(await maps.count() === 3, `${id}: three maps (got ${await maps.count()})`);
    for (let i = 0; i < 3; i++) {
      const ds = await maps.nth(i).locator("svg.mc-map-svg path[data-d]").evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("data-d")))].sort((a, b) => a - b));
      check(ds.length === 11, `${id}: map ${i + 1} draws all 11 districts (got ${ds.join(",")})`);
      const bubbles = await maps.nth(i).locator("svg.mc-map-svg circle[data-d]").count();
      check(bubbles === 11, `${id}: map ${i + 1} has a bubble per district (got ${bubbles})`);
    }
    // one row, wider than the text column
    const boxes = await maps.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.left), Math.round(r.width)]));
    const col = await page.locator("h4#" + id).evaluate((e) => e.getBoundingClientRect().width);
    check(new Set(boxes.map((b) => b[0])).size === 1, `${id}: at 1366 the three maps share a row (tops ${boxes.map((b) => b[0]).join(",")})`);
    const row = await fig.locator(".mc-maps").evaluate((e) => e.getBoundingClientRect().width);
    check(row > col + 100, `${id}: the row (${Math.round(row)}px) breaks out of the text column (${Math.round(col)}px)`);

    // hover District 5's bubble in the first map: the same district lights up in all three, and its figures print
    await maps.nth(0).locator('circle[data-d="5"]').hover();
    const lit = await fig.evaluate((f) => [...f.querySelectorAll(".mc-map")].map((m) => [...m.querySelectorAll(".hl[data-d]")].map((e) => e.getAttribute("data-d"))));
    for (let i = 0; i < 3; i++) check(lit[i].length > 0 && lit[i].every((d) => d === "5"), `${id}: hovering District 5 in map 1 highlights District 5 in map ${i + 1} (got ${JSON.stringify(lit[i])})`);
    const info = await fig.locator(".mc-info").textContent();
    check(/District 5/.test(info), `${id}: the info line names District 5 on hover ("${info.trim().slice(0, 80)}")`);
    // Bryan asked about rail legs: the readout says what share of ride minutes is on rail, which crowding leaves out
    check(/\d+% of ride minutes on rail and cable car, which send no crowding readings/.test(info), `${id}: the readout gives District 5's rail share and says crowding leaves it out`);
    // hover District 11 in the third map: the highlight moves in the first
    await maps.nth(2).locator('path[data-d="11"]').first().hover({ force: true }); // its own bubble may sit on the middle: either is District 11
    const lit2 = await maps.nth(0).evaluate((m) => [...m.querySelectorAll(".hl[data-d]")].map((e) => e.getAttribute("data-d")));
    check(lit2.length > 0 && lit2.every((d) => d === "11"), `${id}: hovering District 11 in map 3 moves the highlight in map 1 (got ${JSON.stringify(lit2)})`);
    await page.mouse.move(5, 5);
    const back = await fig.locator(".mc-info").textContent();
    check(/All of SF/.test(back) && await fig.locator(".hl[data-d]").count() === 0, `${id}: leaving the maps clears the highlight and shows the city`);
    check(errors.length === 0, `${id}: no page errors ${errors.join("; ")}`);
    await page.close();

    // a phone: stacked, nothing wider than the page; a tap highlights across maps
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await phone.goto(url);
    const pf = phone.locator(figSel).first();
    const pb = await pf.locator(".mc-map").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.right)]));
    check(pb[0][0] < pb[1][0] && pb[1][0] < pb[2][0], `${id}: at 390 the maps stack (tops ${pb.map((b) => b[0]).join(",")})`);
    check(pb.every((b) => b[1] <= 390), `${id}: at 390 every map fits the width (rights ${pb.map((b) => b[1]).join(",")})`);
    const sw = await phone.evaluate(() => document.documentElement.scrollWidth);
    check(sw <= 390, `${id}: at 390 the page doesn't scroll sideways (scrollWidth ${sw})`);
    await pf.locator('.mc-map').nth(1).locator('circle[data-d="9"]').tap();
    const tl = await pf.evaluate((f) => [...f.querySelectorAll(".mc-map")].map((m) => [...m.querySelectorAll(".hl[data-d]")].map((e) => e.getAttribute("data-d"))));
    check(tl.every((l) => l.length > 0 && l.every((d) => d === "9")), `${id}: a tap on District 9 in map 2 highlights it in all three (got ${JSON.stringify(tl)})`);
    await phone.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`muni-rider-maps-browser-test: ${failed} failed`); process.exit(1); }
console.log("muni-rider-maps-browser-test: ok");
