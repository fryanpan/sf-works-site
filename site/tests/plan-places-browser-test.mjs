#!/usr/bin/env node
// A link that names a street plan (plan=, src/plan-places.js) in a real browser, on the Street Safety and Comfort maps:
// its corners and blocks are outlined and framed, one label names it with its count, the count is the same on both maps,
// the label's button clears it, a bad value draws nothing, and without plan= the maps load nothing extra.
//
//   node tests/plan-places-browser-test.mjs        SHOTS=<folder> also writes a screenshot of each
//
// Needs Playwright's Chromium.
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const SHOTS = process.env.SHOTS || "", files = new Map(), T = "/transportation";
const PLAN = "Cesar_Chavez_Bikeway*c20708.20730.20824.23534.23535.23611.b2467.2468.2469.2470.2471.2472";
const EXTRA = SHOTS ? { bayview: ["Bayview_Pathway*c20203.20204.20205.20208.20209.20210.20215.20220.20232.20483.20484.20486.20490.20492.20497.20501.20502.20503.20506.20507.20661.b7260.7261.7496.7893.8922.8954.8955.8956.8957.9551", "-122.38773,37.73505,13.55", "-122.39235,37.72622,-122.38312,37.74388"],
  "17th": ["17th_St_Bikeway*b786.791.792.793.794.795.796.797.798.799.800.801.802.803.804.806.807.808.809.810", "-122.42131,37.76352,13.38", "-122.43519,37.76255,-122.40742,37.76449"] } : {};
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
for (const m of ["transportation-street-safety", "transportation-comfort-map"]) {
  const mod = await import(`../src/pages/${m}.mjs`); files.set(mod.path + "/", [await mod.render(), "text/html; charset=utf-8"]);
  for (const p of await mod.pages()) files.set(p.path, [p.html, typeOf(p.path)]);
}
let asked = [];
const server = http.createServer((req, res) => { const p = decodeURIComponent(new URL(req.url, "http://x").pathname), f = files.get(p); asked.push(p); if (!f) { res.writeHead(404); res.end(); return; } res.writeHead(200, { "content-type": f[1], "cache-control": "no-store" }); res.end(f[0]); });
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
let bad = 0; const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const safety = (plan, at = "-122.39432,37.74986,14.22") => `${T}/street-safety/#at=${at}&years=2018-2025&severity=pain${plan ? `&plan=${plan}&fit=1` : ""}`;
const comfort = (plan, box = "-122.40206,37.74940,-122.38657,37.75033", mode = "bike") => `${T}/comfort-map/?${mode === "walk" ? "mode=walk&" : ""}bounds=${box}${plan ? `&plan=${plan}` : ""}`;

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
async function open(url, w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 }), errors = []; page.on("pageerror", (e) => errors.push(e.message)); asked = [];
  await page.goto(base + url); await page.waitForFunction(() => [...document.querySelectorAll("*")].some((e) => e.sfGL && e.sfGL.loaded()), null, { timeout: 90000 }).catch(() => {}); await page.waitForTimeout(4000);
  return { page, errors };
}
const look = (page) => page.evaluate(() => {
  const map = [...document.querySelectorAll("*")].find((e) => e.sfGL).sfGL, l = document.querySelector(".sf-plan-label"), src = map.getSource("plan-places"), m = map.getContainer().getBoundingClientRect();
  const f = src ? src.serialize().data.features : [], at = f.flatMap((x) => (x.geometry.type === "Point" ? [x.geometry.coordinates] : x.geometry.coordinates)).map((c) => { const p = map.project(c); return [p.x + m.left, p.y + m.top]; });
  const r = l && l.getBoundingClientRect(), under = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), x = l && l.querySelector("button").getBoundingClientRect();
  return { label: l && l.querySelector("span").textContent, labels: document.querySelectorAll(".sf-plan-label").length, points: f.filter((q) => q.geometry.type === "Point").length, lines: f.filter((q) => q.geometry.type === "LineString").length,
    inside: at.every(([a, b]) => a >= m.left && a <= m.right && b >= m.top && b <= Math.min(m.bottom, innerHeight)), span: at.length ? Math.max(...at.map((p) => p[0])) - Math.min(...at.map((p) => p[0])) : 0, width: m.width, onTop: !!(under && l.contains(under)),
    onScreen: !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, button: x && [x.width, x.height], url: location.search + location.hash, sideways: document.documentElement.scrollWidth > innerWidth, hollow: ["plan-places-corners"].every((id) => !map.getLayer(id) || map.getPaintProperty(id, "circle-opacity") === 0) };
});
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    const said = [];
    for (const [name, url] of [["safety", safety(PLAN)], ["comfort", comfort(PLAN)], ["comfort-walk", comfort(PLAN, undefined, "walk")]]) {
      const { page, errors } = await open(url, w, h), s = await look(page), t = `${name} ${w}`; said.push(s.label);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `cesar-${name}-${w}.png`) });
      check(s.points === 6 && s.lines === 6, `${t}: 6 corners and 6 blocks outlined (${s.points}, ${s.lines})`);
      check(s.labels === 1 && /^Cesar Chavez Bikeway: \d+ people hurt, 2018 to 2025$/.test(s.label), `${t}: one label, "${s.label}"`);
      check(s.inside && s.span > 0.25 * s.width, `${t}: the plan is framed (${Math.round(s.span)} of ${s.width} px)`);
      check(s.onScreen && s.onTop && !s.sideways, `${t}: the label is on screen and nothing covers it`);
      check(w > 760 || (s.button[0] >= 44 && s.button[1] >= 44), `${t}: the clear button is a full touch size`);
      check(/plan=/.test(s.url) && !/fit=1|bounds=/.test(s.url), `${t}: the address keeps the plan, and now holds the view on screen`);
      await page.click(".sf-plan-label button"); await page.waitForTimeout(900);
      const c = await look(page); check(!c.label && !c.points && !c.lines && !/plan=/.test(c.url), `${t}: cleared, from the map and the address`);
      check(!errors.length, `${t}: no page errors ${errors.slice(0, 2).join("; ")}`); await page.close();
    }
    check(new Set(said).size === 1, `${w}: every map prints the same count`);
    for (const [name, url] of [["safety", safety("%3Cimg_src%3Dx%3E*c20708")], ["comfort", comfort("%3Cimg_src%3Dx%3E*c20708")], ["safety", safety(null)], ["comfort", comfort(null)]]) {
      const { page, errors } = await open(url, w, h), s = await look(page), t = `${name} ${w} with ${/plan=/.test(url) ? "a bad plan" : "no plan"}`;
      check(!s.label && !s.points && !s.lines && !errors.length && !asked.some((p) => p.endsWith("plan-places.json")), `${t}: nothing drawn, nothing fetched`); await page.close();
    }
    for (const [name, [plan, at, box]] of Object.entries(EXTRA)) for (const [k, url] of [["safety", safety(plan, at)], ["comfort", comfort(plan, box)]]) {
      const { page } = await open(url, w, h), s = await look(page); await page.screenshot({ path: path.join(SHOTS, `${name}-${k}-${w}.png`) }); check(s.inside && s.onScreen, `${name} ${k} ${w}: framed, "${s.label}"`); await page.close();
    }
  }
} finally { await browser.close(); server.close(); }
console.log(bad ? `plan-places-browser-test: ${bad} failed` : "plan-places-browser-test: ok"); process.exit(bad ? 1 : 0);
