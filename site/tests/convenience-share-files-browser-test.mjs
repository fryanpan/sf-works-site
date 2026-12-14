#!/usr/bin/env node
// The convenience map's page fetches Easy Car Access's and Expensive Paid Parking's figures only when the reader picks
// that choice (coordinator, 2026-12-13: "load the Easy and Paid blocks on demand, the same way the other share files
// load"; the page budget, Bryan, 2026-12-05: "Every page on site must work quickly on mobile"). The page opens on
// Typical and carries only its figures (src/convenience-lite.mjs); tshare/1.1.json and tshare/2.4.json, each with its
// choice's shares and block, arrive on the pick (tools/travel/convenience-map.html, needShare()).
//
// Checks, in Chromium over the dev server's page (scripts/dev-render.mjs):
//   (a) opening the map fetches no tshare/ file, and the page holds only a stub of Easy's and Paid's blocks;
//   (b) picking Easy Car Access fetches tshare/1.1.json once, carrying its shares and block, and the citywide figure
//       and the link follow the pick;
//   (c) picking Expensive Paid Parking fetches tshare/2.4.json once, likewise;
//   (d) going back to Typical, then to Easy Car Access again, fetches nothing more;
//   (e) the page carries Typical's all-modes share alone, and unchecking a mode fetches Typical's sets of modes
//       (tshare/<typical>.json) once: the box stays unchecked while it loads, the figure follows, and checking the
//       box again fetches nothing more.
//
//   node tests/convenience-share-files-browser-test.mjs
// Needs Playwright's Chromium (npx playwright install chromium) and the network, for MapLibre and the basemap.
import http from "node:http";
import { chromium } from "playwright";

const devRender = await import("../scripts/dev-render.mjs");
const site = http.createServer(async (req, res) => {
  const r = await devRender.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h);
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const SITE = `http://127.0.0.1:${site.address().port}/transportation/convenience-map/?kind=work`;

let failures = 0, passes = 0;
const check = (ok, what) => { if (ok) { passes++; console.log(`  ok ${what}`); } else { failures++; console.log(`  FAIL ${what}`); } };

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [], got = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => { const m = /\/tshare\/([^/?]+)\.json/.exec(r.url()); if (m) got.push(m[1]); });
  const dataResp = page.waitForResponse((r) => /\/convenience-map\/data\.json/.test(r.url()), { timeout: 120000 });
  await page.goto(SITE, { waitUntil: "load" });
  const doc = await (await dataResp).text();   // the page's own data (src/pages/transportation-convenience-map.mjs)
  await page.waitForSelector("#car", { timeout: 120000 });
  const FIG = () => ["sub", "title"].map((id) => (document.getElementById(id) || {}).innerText || "").join(" | ");
  await page.waitForFunction((f) => /\d+%/.test(eval(f)()), FIG.toString(), { timeout: 60000 });
  await page.waitForTimeout(1500);
  check(got.length === 0, `(a) opening the map fetches no tshare/ file (${got.join(", ") || "none"})`);
  for (const c of ["1.1", "2.4"]) {
    check(doc.includes(`"cut${c}":{"cut":${c},"deferred":true}`) && !new RegExp(`"cut${c.replace(".", "\\.")}":\\{"cut":${c.replace(".", "\\.")},"high_share"`).test(doc),
      `(a) the page carries only a stub of cut${c}, not its figures`);
  }
  const fig = () => page.evaluate(FIG);
  const typical = await fig();

  for (const [v, c, name] of [["1", "1.1", "Easy Car Access"], ["2.4", "2.4", "Expensive Paid Parking"]]) {
    const before = got.length;
    const resp = page.waitForResponse((r) => r.url().includes(`/tshare/${c}.json`), { timeout: 30000 });
    await page.selectOption("#car", v);
    const r = await resp.catch(() => null);
    check(!!r && r.ok(), `${name}: tshare/${c}.json fetched on the pick (${r ? r.status() : "no request"})`);
    const body = r && r.ok() ? await r.json() : {};
    check(!!(body.tshare && body.alt && +body.alt.cut === +c && body.alt.high_share), `${name}: the file carries the choice's shares and its block`);
    await page.waitForFunction((want) => new URLSearchParams(location.search).get("car") === want, v, { timeout: 15000 }).catch(() => {});
    const now = await fig();
    check(new URLSearchParams(new URL(page.url()).search).get("car") === v, `${name}: the link carries car=${v}`);
    check(now !== typical, `${name}: the citywide figure moves off Typical's ("${typical.slice(0, 60)}" -> "${now.slice(0, 60)}")`);
    check(got.length - before === 1, `${name}: one file fetched (${got.slice(before).join(", ")})`);
  }
  const before = got.length;
  await page.selectOption("#car", "");
  await page.waitForTimeout(800);
  await page.selectOption("#car", "1");
  await page.waitForTimeout(1500);
  check(got.length === before, `(d) back to Typical and to Easy Car Access again fetches nothing more (${got.slice(before).join(", ") || "none"})`);
  // (e) Typical's sets of modes, on a trip type counted by tshare (work counts by its own subsets)
  await page.selectOption("#car", "");
  await page.selectOption("#kind", "grocery");
  await page.waitForTimeout(1500);
  const allModes = await fig(), b0 = got.length;
  const typ = String(JSON.parse(doc).params.competitive);
  check(/"tshare":\{"[0-9.]+":\{"[a-z0-9_]+":\[(null|\d+),/.test(doc) && JSON.parse(doc).tshare_modes === typ,
    `(e) the page carries Typical's all-modes share alone (tshare_modes ${JSON.parse(doc).tshare_modes})`);
  const mresp = page.waitForResponse((r) => r.url().includes(`/tshare/${typ}.json`), { timeout: 30000 });
  await page.click('#modes-w input[value="2"]');
  check(!(await page.isChecked('#modes-w input[value="2"]')), "(e) the unchecked box stays unchecked while the file loads");
  const mr = await mresp.catch(() => null);
  check(!!mr && mr.ok(), `(e) unchecking Bike fetches tshare/${typ}.json (${mr ? mr.status() : "no request"})`);
  await page.waitForFunction((w) => new URLSearchParams(location.search).get("modes") != null, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const noBike = await fig();
  check(noBike !== allModes && /\d+%/.test(noBike), `(e) the figure follows the boxes ("${allModes.slice(0, 50)}" -> "${noBike.slice(0, 50)}")`);
  check(!(await page.isChecked('#modes-w input[value="2"]')), "(e) the box is still unchecked once the file lands");
  await page.click('#modes-w input[value="2"]');
  await page.waitForTimeout(1200);
  check(await fig() === allModes, "(e) checking the box again restores the all-modes figure");
  check(got.length - b0 === 1, `(e) one file fetched for the sets of modes (${got.slice(b0).join(", ")})`);
  check(!errors.length, `no page errors (${errors.slice(0, 2).join(" | ")})`);
  await page.close();
} finally {
  await browser.close();
  site.close();
}
console.log(`convenience share files: ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
