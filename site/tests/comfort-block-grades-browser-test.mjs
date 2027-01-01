#!/usr/bin/env node
// The walking map's blocks in a real browser, at 1366x768 and on a 390 px phone: every block draws with its grade beside the
// corners, a tap gives the grade, the sidewalk's width and the City plan's minimum, a sidewalk 3 feet or more under loses its
// A and one 2 feet under keeps it, an unknown width says so, and a
// block below an A names its main cause beside the letter. Biking and the stories draw as they did.
//
//   node tests/comfort-block-grades-browser-test.mjs            # needs Playwright's Chromium
//   SHOTS=/some/folder node tests/comfort-block-grades-browser-test.mjs   # also writes screenshots
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const SHOTS = process.env.SHOTS || "", comfort = await import("../src/pages/transportation-comfort-map.mjs");
const files = new Map([[comfort.path + "/", await comfort.render()]]);
for (const pg of await comfort.pages()) files.set(pg.path, pg.html ?? pg.body ?? pg.content);
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname), f = files.get(p);
  if (f == null) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": p.endsWith(".json") ? "application/json" : "text/html; charset=utf-8" }); res.end(f);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const URL0 = "http://127.0.0.1:" + server.address().port + comfort.path + "/?";
const J = (f) => JSON.parse(files.get(comfort.path + "/" + f)), W = J("sidewalks.json"), G = J("block-grades.json");
const least = (i) => (W.k[i] ? W.kinds[W.k[i] - 1][1] : 0), one = (ok) => W.w.findIndex((w, i) => W.f[i] >= 0 && ok(w, i, G.hcm.am[i]));
const both = (i) => W.from[W.f[i]] === "both";
const short5 = one((w, i, h) => h === "A" && both(i) && w > 0 && least(i) - w === 5), short3 = one((w, i, h) => h === "A" && both(i) && w > 0 && least(i) - w === 3);
const short2 = one((w, i, h) => h === "A" && both(i) && w > 0 && least(i) - w === 2), fine = one((w, i, h) => h === "A" && both(i) && least(i) && w > least(i)), dashed = one((w, i, h) => h === "A" && w == null && least(i) && W.from[W.f[i]] === "disagree");

const busy = W.w.findIndex((w, i) => "CDEF".includes(G.hcm.am[i]) && G.cause.am[i] === "H" && w > 0 && least(i) > w), closed = W.f.findIndex((f, i) => f >= 0 && G.hcm.am[i] === "-");
let failures = 0;
const check = (ok, what) => { if (!ok) failures++; console.log((ok ? "  ok   " : "  FAIL ") + what); };
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
for (const [w, h, o] of [[1366, 768, {}], [390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce", ...o }), errs = [], got = [];
  page.on("pageerror", (e) => errs.push(e.message)); page.on("request", (r) => got.push(r.url()));
  const idle = () => page.evaluate(() => new Promise((ok) => { const m = document.getElementById("map").sfGL; m.once("idle", ok); m.triggerRepaint(); setTimeout(ok, 15000); }));
  const open = async (q) => { await page.goto(URL0 + q); await page.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 }); await idle(); };
  const drawn = (id) => page.evaluate((id) => { const m = document.getElementById("map").sfGL; return m.getLayer(id) ? new Set(m.queryRenderedFeatures({ layers: [id] }).map((f) => f.properties.i ?? f.properties.k)).size : 0; }, id);
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `bg-${n}-${w}.png`) }); };

  await open("mode=walk");
  check(await drawn("walk") > 14000, `${w}: every block with a sidewalk draws (${await drawn("walk")})`);
  check(await drawn("corners") > 3000, `${w}: and the corners with them (${await drawn("corners")})`);
  check(await drawn("walk-gap") > 3000, `${w}: a block with no known width is dashed (${await drawn("walk-gap")})`);
  const key = await page.evaluate(() => ({ uk: document.getElementById("leg-uk").innerText, hint: (document.getElementById("mt-hint") || {}).textContent, side: document.documentElement.scrollWidth - innerWidth }));
  check(/Sidewalk width not known/.test(key.uk), `${w}: the legend names the dashes`);
  check(!key.hint || /^Tap a block or an intersection/.test(key.hint), `${w}: the hint names both (${key.hint})`);
  check(key.side <= 0, `${w}: no sideways scroll`);
  await shot("city");
  await open("mode=walk&z=15&lat=37.7955&lng=-122.4080"); await shot("hood");

  const panel = async (i) => { await open(`mode=walk&block=${i}`); await page.waitForSelector("#panel .wkl", { timeout: 30000 }); return page.evaluate(() => ({ g: document.querySelector("#panel .wgrade").innerText, l: [...document.querySelectorAll("#panel .wkl")].map((e) => e.innerText), why: document.querySelector("#panel .wkc")?.innerText ?? null, link: Math.round(document.querySelector("#panel .wkc a")?.getBoundingClientRect().height ?? 0), chart: !!document.getElementById("tchart"), top: document.querySelector("#panel .wkc")?.getBoundingClientRect().top < document.querySelector("#panel .wkl").getBoundingClientRect().top, a: [...document.querySelectorAll("#panel .wkc a")].map((e) => e.getAttribute("href")), all: document.getElementById("panel").innerText })); };
  let p = await panel(short5);
  check(p.g === "B" && p.l[0] === `Sidewalk ${W.w[short5]} feet, minimum ${least(short5)}` && p.l[1] === "Width may be 2 feet off" && p.why === "Narrow sidewalk, by our rule" && p.a[0] === "about/#sidewalks", `${w}: 5 feet under loses its A and says why (${p.g} | ${p.why} | ${p.l.join(" | ")})`);
  check(p.link >= (w < 700 ? 40 : 24), `${w}: the rule's link is easy to tap (${p.link} px tall)`);
  check(!/%/.test(p.l.join()), `${w}: no percent on a walking panel`);
  await shot("under-5");
  p = await panel(short3);
  check(p.g === "B" && /by our rule$/.test(p.why) && p.l.includes("Width may be 2 feet off"), `${w}: 3 feet under loses its A, and says the width may be off (${p.g} | ${p.l.join(" | ")})`);
  p = await panel(short2);
  check(p.g === "A" && p.why === null && p.l.join() === `Sidewalk ${W.w[short2]} feet, minimum ${least(short2)}`, `${w}: 2 feet under keeps its A and still shows both widths (${p.g} | ${p.l.join(" | ")})`);
  await shot("under-2");
  p = await panel(fine);
  check(p.g === "A" && p.why === null, `${w}: a wide enough sidewalk says nothing about a gap (${p.g} | ${p.l.join(" | ")})`);
  p = await panel(dashed);
  check(p.g === "A" && /^Sidewalk width not known/.test(p.l[0]) && p.l.includes("City sources disagree"), `${w}: an unknown width says so (${p.g} | ${p.l.join(" | ")})`);
  await shot("dashed");
  p = await panel(busy);
  check(/[C-F]/.test(p.g) && p.why === "Main cause: heavy traffic" && p.top, `${w}: a busy block under the minimum names traffic, above the sidewalk line (${p.g} | ${p.why} | ${p.l.join(" | ")})`);
  await shot("busy");
  p = await panel(closed);
  check(p.g === "No grade" && p.why === "Closed to cars, so no grade" && !p.chart, `${w}: a block closed to cars says so first, with no cars chart (${p.g} | ${p.why} | ${p.l.join(" | ")})`);

  // real taps on a short block between two corners: its middle opens the block, its end opens the corner
  const sm = await page.evaluate(async () => {
    const b = await (await fetch("blocks.json")).json(), c = await (await fetch("corners.json")).json(), runs = sfMap.decode(b.lines), key = (p) => p.map((v) => v.toFixed(5)).join(), dots = new Set(sfMap.points(c.pts).map(key));
    const len = (p, q) => Math.hypot((p[0] - q[0]) * 288200, (p[1] - q[1]) * 364600);   // feet
    const i = runs.findIndex((r) => r.length === 2 && len(r[0], r[1]) > 80 && len(r[0], r[1]) < 95 && r.every((p) => dots.has(key(p))));
    return { i, r: runs[i], ft: i < 0 ? 0 : Math.round(len(runs[i][0], runs[i][1])) };
  });
  check(sm.i >= 0, `${w}: there is a short block to tap`);
  const mid = sm.r[0].map((v, k) => (v + sm.r[1][k]) / 2), near = `mode=walk&z=16&lat=${mid[1]}&lng=${mid[0]}`;
  await open(near);
  const at = (c) => page.evaluate((c) => { const m = document.getElementById("map").sfGL, p = m.project(c), r = m.getCanvas().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }, c);
  const tap = async (c) => { const [x, y] = await at(c); await (o.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)); await page.waitForFunction(() => /[?&](block|corner)=/.test(location.search), null, { timeout: 20000 }).catch(() => {}); return page.evaluate(() => location.search); };
  let to = await tap(mid);
  check(to.includes(`block=${sm.i}`), `${w}: a tap on the middle of a ${sm.ft} foot block opens it (${to})`);
  await open(near);
  to = await tap(sm.r[0]);
  check(/corner=/.test(to), `${w}: a tap on its corner opens the corner (${to})`);
  // at a city zoom, taps on the middle of blocks between two A or B corners open the blocks
  const far = await page.evaluate(async () => {
    const b = await (await fetch("blocks.json")).json(), c = await (await fetch("corners.json")).json(), s = await (await fetch("sidewalks.json")).json(), runs = sfMap.decode(b.lines), key = (p) => p.map((v) => v.toFixed(5)).join(), calm = new Set(sfMap.points(c.pts).filter((p, k) => c.walk[k] === 0 || c.walk[k] === 1).map(key));
    const len = (p, q) => Math.hypot((p[0] - q[0]) * 288200, (p[1] - q[1]) * 364600);
    return runs.map((r, i) => ({ i, r })).filter(({ r, i }) => s.f[i] >= 0 && r.length === 2 && len(r[0], r[1]) > 550 && r.every((p) => calm.has(key(p)))).filter((x, n) => n % 60 === 0).slice(0, 6);
  });
  let opened = 0;
  for (const { i, r } of far) { const m = r[0].map((v, k) => (v + r[1][k]) / 2); await open(`mode=walk&z=12&lat=${m[1]}&lng=${m[0]}`); opened += (await tap(m)).includes(`block=${i}`); }
  check(far.length === 6 && opened >= 5, `${w}: at zoom 12, ${opened} of ${far.length} taps on the middle of a block open it`);
  await open("mode=walk&z=12&lat=37.776&lng=-122.44"); await shot("z12");
  // About's walking section links back to the walking view
  await open("mode=walk");
  check(await page.evaluate(() => new URLSearchParams(location.search).get("mode")) === "walk" && await drawn("walk") > 1000, `${w}: ?mode=walk opens the walking view`);
  await open("mode=walk&wmin=B"); await shot("filter-B");

  await open("mode=bike");
  check(await drawn("walk") === 0 && await drawn("walk-gap") === 0 && await drawn("bike") > 1000, `${w}: biking draws its own blocks`);
  got.length = 0;
  await open("mode=walk&story");
  await page.evaluate(() => window.comfortMap.setViewState({ mode: "walk" }, { merge: true, animate: false })); await idle();   // as a story's step sets it
  check(!got.some((u) => /\/(sidewalks|block-grades)\.json/.test(u)), `${w}: a story doesn't load the blocks' files`);
  // a story fades a hidden layer to opacity 0 (sfShown) rather than setting its visibility
  const shown = await page.evaluate(() => { const m = document.getElementById("map").sfGL; return ["walk", "walk-gap", "corners"].map((id) => m.sfShown(id)); });
  check(String(shown) === "false,false,true", `${w}: and keeps the corners alone (${shown})`);
  check(!errs.length, `${w}: no script errors ${errs.join("; ")}`);
  await page.close();
}
await browser.close(); server.close();
console.log(failures ? `comfort-block-grades-browser-test: ${failures} failed` : "comfort-block-grades-browser-test: ok");
process.exit(failures ? 1 : 0);
