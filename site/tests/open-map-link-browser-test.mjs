#!/usr/bin/env node
// The story map's Open Interactive Map button in a real browser (site/src/open-map-link.mjs; Bryan, 2026-12-16: "On
// all maps in stories, can we have a link that goes to the full map URL in the configuration that's on screen? ...
// Top left of screen on mobile and desktop"). Through the dev server's renderer, at 1366 x 768 and at 390 x 844:
//   - on Part 1.4's first crowding story the button sits at the top left of the pinned map, on screen, clear of Skip to
//     End, and points at the step on screen: it moves from the tract's work places (layer=dest) to its key lines
//     (layer=lines) as the reader scrolls;
// and opening addresses the stories give, at 1366 x 768:
//   - the comfort map at a corner (?corner=, from a step's point): walking, District 3, that corner picked, its panel
//     open, the step's camera;
//   - the comfort map framed by a step's bounds (?bounds=, which the map reads for the button): the camera inside them;
//   - the crowded trips map on a tract's key lines (?layer=lines&tract=): the lines layer, about that tract.
//
//   node tests/open-map-link-browser-test.mjs   [--shots <dir>] writes a screenshot of each
//
// Needs Playwright's Chromium and the network, for MapLibre and the basemap.
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
process.env.SITE_SHOW_HIDDEN = "1";
const devRender = await import("../scripts/dev-render.mjs");
const site = http.createServer(async (req, res) => {
  const r = await devRender.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h);
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const ORIGIN = `http://127.0.0.1:${site.address().port}`;

let failures = 0, passes = 0;
const check = (ok, what) => { if (ok) passes++; else { failures++; console.log(`  FAIL ${what}`); } };
const params = (href) => Object.fromEntries(new URL(href, ORIGIN).searchParams);

const browser = await chromium.launch();
try {
  // ---- the button on a story ----
  // This test's own server renders each page on request, and the first one, with its images, has taken over a minute on a
  // cold machine. Nothing here measures load speed, so page loads get three minutes and every check below still runs.
  const LOAD_MS = 180000;
  for (const vp of [{ w: 1366, h: 768 }, { w: 390, h: 844, touch: true }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: !!vp.touch, isMobile: !!vp.touch });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${ORIGIN}/transportation/safer-streets-whitepaper/part-1/transit/`, { waitUntil: "load", timeout: LOAD_MS });
    await page.evaluate(() => { const s = document.querySelector(".sm-story"); window.scrollTo(0, s.getBoundingClientRect().top + scrollY + 10); });
    const at = () => page.evaluate(() => {
      const a = document.querySelector(".sm-story .open-map"), r = a.getBoundingClientRect(), x = document.querySelector(".sm-story .fl-exit");
      const xr = x ? x.getBoundingClientRect() : null, top = document.elementFromPoint(r.left + 6, r.top + r.height / 2);
      return { href: a.getAttribute("href"), target: a.target, rel: a.rel, text: a.textContent, hidden: a.hidden, r: [r.left, r.top, r.right, r.bottom], exit: xr && [xr.left, xr.top, xr.right, xr.bottom], onTop: !!top && (top === a || a.contains(top)) };
    });
    // the story's first step: the tract's work places
    await page.waitForFunction(() => /layer=dest/.test(document.querySelector(".sm-story .open-map").getAttribute("href")), null, { timeout: 30000 }).catch(() => {});
    let b = await at();
    const tag = `${vp.w}px`;
    check(!b.hidden && b.text === "Open Interactive Map" && b.target === "_blank" && /noopener/.test(b.rel), `${tag}: the button shows, labelled, opening a new tab`);
    check(b.r[0] <= 16 && b.r[1] <= 16 && b.r[1] >= 0, `${tag}: at the top left of the screen (${b.r.map(Math.round)})`);
    check(b.onTop, `${tag}: nothing covers it as the story opens`);
    check(!b.exit || b.r[2] < b.exit[0], `${tag}: clear of Skip to End`);
    const p0 = params(b.href);
    check(new URL(b.href, ORIGIN).pathname === "/transportation/muni/crowded-trips/" && p0.layer === "dest" && p0.tract === "06075023400", `${tag}: the first step opens the crowded trips map on the tract's work places (${b.href})`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/story-${tag}-1.png` });
    // scroll on until the map shows the tract's key lines
    for (let k = 0; k < 12 && !/layer=lines/.test(b.href); k++) {
      await page.evaluate(() => window.scrollBy(0, Math.round(window.innerHeight * 0.6)));
      await page.waitForTimeout(900);
      b = await at();
    }
    const p1 = params(b.href);
    check(p1.layer === "lines" && p1.tract === "06075023400", `${tag}: a later step's address follows the map to the key lines (${b.href})`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/story-${tag}-2.png` });
    check(!errors.length, `${tag}: no page errors (${errors.join(" | ")})`);
    await ctx.close();
  }

  // ---- the addresses open their tools in the step's state ----
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // the comfort story's addresses, as its page is served (the flow story takes the steps out of the page once it runs)
  const html = await (await fetch(`${ORIGIN}/transportation/safer-streets-whitepaper/part-1/comfort/`)).text();
  const un = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const story = [...html.matchAll(/data-map-hrefs="([^"]*)"/g)].flatMap((m) => JSON.parse(un(m[1])));
  // the step that picks a corner by its point
  const corner = story.find((r) => JSON.parse(r[0]).corner && JSON.parse(r[0]).panel);
  check(!!corner, "the comfort story has a corner step with an address");
  if (corner) {
    await page.goto(ORIGIN + corner[1], { waitUntil: "load", timeout: LOAD_MS });
    await page.waitForFunction(() => window.comfortMap && window.__ready >= 2, null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const v = await page.evaluate(() => ({ st: window.comfortMap.getViewState(), panel: (document.getElementById("panel") || {}).innerText || "" }));
    const want = params(corner[1]);
    check(v.st.mode === "walk" && v.st.d === 3 && v.st.corner === +want.corner, `comfort: walking, District 3, corner ${want.corner} picked (${JSON.stringify(v.st)})`);
    check(v.st.camera && Math.abs(v.st.camera.center[0] - -122.40471) < 1e-4 && Math.abs(v.st.camera.zoom - 17) < 0.01, "comfort: at the step's camera");
    check(/Kearny/.test(v.panel) && /Walking grade/.test(v.panel), "comfort: the corner's panel open, as a click opens it");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tool-comfort-corner.png` });
  }
  // a camera framed by bounds
  {
    const u = "/transportation/comfort-map/?min=70&streets=17th%20St&bounds=-122.41260,37.76340,-122.39370,37.76600";
    await page.goto(ORIGIN + u, { waitUntil: "load", timeout: LOAD_MS });
    await page.waitForFunction(() => window.comfortMap && window.__ready >= 2, null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const st = await page.evaluate(() => window.comfortMap.getViewState());
    const c = st.camera && st.camera.center;
    check(st.min === 70 && (st.streets || []).join() === "17TH ST", `comfort bounds: the floor and the street (${JSON.stringify(st)})`);
    check(c && c[0] > -122.4126 && c[0] < -122.3937 && c[1] > 37.7634 && c[1] < 37.766 && st.camera.zoom > 14, "comfort bounds: the camera framed on the step's bounds");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tool-comfort-bounds.png` });
  }
  // the crowded trips map on a tract's key lines
  {
    await page.goto(`${ORIGIN}/transportation/muni/crowded-trips/?layer=lines&tract=06075023400`, { waitUntil: "load", timeout: LOAD_MS });
    await page.waitForFunction(() => document.querySelector("figure.cct[data-layer]"), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const v = await page.evaluate(() => ({ layer: document.querySelector("figure.cct").getAttribute("data-layer"), key: document.querySelector(".cct-key").innerText }));
    check(v.layer === "lines", `crowded trips: the key lines layer (${v.layer})`);
    check(/Tract 234/.test(v.key), `crowded trips: about Tract 234 (${v.key.slice(0, 80)})`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tool-crowding-lines.png` });
  }
  check(!errors.length, `the tools: no page errors (${errors.join(" | ")})`);
  await ctx.close();
} finally {
  await browser.close();
  site.close();
}
console.log(`open-map-link-browser-test: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
