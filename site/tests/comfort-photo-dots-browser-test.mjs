// The comfort map's photo dots leave with their corner.
//
// Bryan, 2026-12-09, on Part 1.6: "Please update all maps and get them working well". In Part
// 1.4's story, the blue dot marking where a corner's street photo was taken stayed on the map through the biking steps
// after the Stockton and Broadway card closed.
//
// In Chromium, the comfort map in its story, sent the card's step and then a biking step by its parent, as the story
// does: the card draws its photo's dot, and the next step draws none. The same for a closed panel on the map itself.
//
// Run: node tests/comfort-photo-dots-browser-test.mjs. Needs Playwright's Chromium and the network (the basemap).
import http from "node:http";
import { chromium } from "playwright";

const comfort = await import("../src/pages/transportation-comfort-map.mjs");
const files = new Map([[comfort.path + "/", await comfort.render()]]);
for (const p of await comfort.pages()) files.set(p.path, p.html ?? p.body ?? p.content);
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = p === "/frame/" ? `<body style="margin:0"><iframe id="f" src="${comfort.path}/?story" style="border:0;width:100vw;height:100vh;display:block"></iframe>` : files.get(p);
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  r.end(body ?? "");
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const PT = [-122.40864, 37.79766];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
await page.goto(`http://127.0.0.1:${server.address().port}/frame/`);
const fr = await (await page.waitForSelector("#f")).contentFrame();
await fr.waitForFunction(() => window.__ready === 2, null, { timeout: 90000 });
const send = async (state) => {
  await page.evaluate((state) => document.getElementById("f").contentWindow.postMessage({ type: "sfworks:comfort-state", state, pad: { top: 70, right: 20, bottom: 24, left: 360 }, cover: null, duration: 0 }, "*"), state);
  await page.waitForTimeout(4000);
};
const dots = () => fr.evaluate(() => document.querySelector(".maplibregl-map").sfGL.querySourceFeatures("views").length);
await send({ mode: "walk", d: 3, corner: PT, panel: true, camera: { center: PT, zoom: 17 } });
check(await dots() > 0, `the Stockton and Broadway card marks its photos (${await dots()})`);
for (const st of [{ mode: "bike", lay: "streets" }, { mode: "bike", lay: "streets", camera: { center: PT, zoom: 16 } }]) {
  await send(st);
  check(await dots() === 0, `a biking step after the card shows no photo dot (${await dots()})`);
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "comfort-photo-dots: all passed");
process.exit(fail ? 1 : 0);
