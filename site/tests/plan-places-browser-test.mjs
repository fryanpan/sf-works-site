#!/usr/bin/env node
// A link that outlines a street plan (plan=, src/plan-places.js) in a real browser, on the Street Safety and Comfort maps:
// its corners and blocks are outlined, closed at their ends and framed; one label says "This plan", with the count on the
// injury map only while the map shows the people it counts; the label and its button stay on the map and uncovered through
// Reset view, a pan and a tapped corner; the button clears it all; the city's total says it is the city's; a plan the city
// has no streets for says so; a bad value draws nothing; and without plan= the maps load nothing extra.
//
//   node tests/plan-places-browser-test.mjs        SHOTS=<folder> also writes a screenshot of each
//
// Needs Playwright's Chromium.
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";
import { PLAN_PLACES_LOOK } from "../src/plan-places.mjs";

const SHOTS = process.env.SHOTS || "", files = new Map(), T = "/transportation";
const PLAN = "c20708.20730.20824.23534.23535.23611.b2467.2468.2469.2470.2471.2472.2473", P17 = "b786.791.792.793.794.795.796.797.798.799.800.801.802.803.804.806.807.808.809.810", OLD_NAME = "Any_Words_Here*", NOWHERE = "c999999.b999998";
const EXTRA = SHOTS ? { bayview: ["c20203.20204.20205.20208.20209.20210.20215.20220.20232.20483.20484.20486.20490.20492.20497.20501.20502.20503.20506.20507.20661.b7260.7261.7496.7893.8922.8954.8955.8956.8957.9551", "-122.38773,37.73505,13.55", "-122.39235,37.72622,-122.38312,37.74388"] } : {};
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
  const r = l && l.getBoundingClientRect(), x = l && l.querySelector("button").getBoundingClientRect(), hit = (b) => { const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!e && l.contains(e); };
  const dots = f.filter((q) => q.geometry.type === "Point").map((q) => { const p = map.project(q.geometry.coordinates); return [p.x + m.left, p.y + m.top]; });
  return { off: !!r && !dots.some(([a, b]) => a > r.left && a < r.right && b > r.top && b < r.bottom), drawn: JSON.stringify(f), label: l && l.querySelector("span").textContent, labels: document.querySelectorAll(".sf-plan-label").length, points: f.filter((q) => q.geometry.type === "Point").length, lines: f.filter((q) => q.geometry.type === "LineString").length,
    total: (document.querySelector("[data-headline]") || {}).textContent, inside: at.every(([a, b]) => a >= m.left && a <= m.right && b >= m.top && b <= Math.min(m.bottom, innerHeight)), span: at.length ? Math.max(...at.map((p) => p[0])) - Math.min(...at.map((p) => p[0])) : 0, width: m.width, onTop: !!r && hit(r) && hit(x), inMap: !!r && r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom,
    onScreen: !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, button: x && [x.width, x.height], url: location.search + location.hash, sideways: document.documentElement.scrollWidth > innerWidth, hollow: ["plan-places-corners"].every((id) => !map.getLayer(id) || map.getPaintProperty(id, "circle-opacity") === 0) };
});
const clearOf = (s) => s.labels === 1 && s.inMap && s.onTop;
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
// How far past the end of each run its dark line still shows, straight ahead, or null: the closed end.
async function ends(page, color) {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async ([b64, want]) => {
    const im = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob()), c = new OffscreenCanvas(im.width, im.height), g = c.getContext("2d"), k = im.width / innerWidth; g.drawImage(im, 0, 0);
    const map = [...document.querySelectorAll("*")].find((e) => e.sfGL).sfGL, m = map.getContainer().getBoundingClientRect(), at = (p) => { const q = map.project(p); return [q.x + m.left, q.y + m.top]; };
    const px = (x, y) => [...g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data].slice(0, 3);
    return map.getSource("plan-places").serialize().data.features.filter((f) => f.geometry.type === "LineString").flatMap((f) => { const l = f.geometry.coordinates; return [[l[0], l[1]], [l.at(-1), l.at(-2)]]; }).map(([e, n]) => {
      const a = at(e), b = at(n), d = Math.hypot(a[0] - b[0], a[1] - b[1]), u = [(a[0] - b[0]) / d, (a[1] - b[1]) / d];
      for (let s = 1; s < 24; s += 0.5) { const q = px(a[0] + u[0] * s, a[1] + u[1] * s); if (Math.hypot(...q.map((v, i) => v - want[i])) < 40) return s; } return null;
    });
  }, [png, color.match(/\w\w/g).map((h) => parseInt(h, 16))]);
}
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
        for (const [name, url] of [["safety", safety(PLAN)], ["comfort", comfort(PLAN)], ["comfort-walk", comfort(PLAN, undefined, "walk")]]) {
      const { page, errors } = await open(url, w, h), s = await look(page), t = `${name} ${w}`, count = name === "safety" ? "This plan: 89 people hurt" : "This plan";
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `cesar-${name}-${w}.png`) });
      check(s.points === 6 && s.lines === 1, `${t}: 6 corners, and the blocks as one run (${s.points}, ${s.lines})`);
      check(s.labels === 1 && s.label === count, `${t}: one label, "${s.label}"`);
      check(s.inside && s.span > 0.25 * s.width, `${t}: the plan is framed (${Math.round(s.span)} of ${s.width} px)`);
      if (name === "safety") check(/killed in all of SF$/.test(s.total), `${t}: the total says whose it is, "${s.total}"`);
      check(s.onScreen && clearOf(s) && !s.sideways, `${t}: the label is on screen and nothing covers it`);
      check(w > 760 || (s.button[0] >= 44 && s.button[1] >= 44), `${t}: the clear button is a full touch size`);
      check(/plan=/.test(s.url) && !/fit=1|bounds=/.test(s.url), `${t}: the address keeps the plan, and now holds the view on screen`);
      // Reset view, a pan far off the plan, and a tapped corner: the label stays on the map, uncovered, with its button
      const cam = await page.evaluate(() => { const map = [...document.querySelectorAll("*")].find((e) => e.sfGL).sfGL; return { center: map.getCenter().toArray(), zoom: map.getZoom() }; });
      const back = () => page.evaluate((c) => { [...document.querySelectorAll("*")].find((e) => e.sfGL).sfGL.jumpTo(c); }, cam);
      const corner = await page.evaluate(() => { const map = [...document.querySelectorAll("*")].find((e) => e.sfGL).sfGL, m = map.getContainer().getBoundingClientRect(), f = map.getSource("plan-places").serialize().data.features.find((x) => x.geometry.type === "Point"), p = map.project(f.geometry.coordinates); return [p.x + m.left, p.y + m.top]; });
      await page.mouse.click(...corner); await page.waitForTimeout(2500); const tapped = await look(page); await shot(page, `cesar-${name}-tapped-${w}`); check(clearOf(tapped) && tapped.off, `${t}: a tapped corner, label on the map, uncovered and off the plan's corners`);
      await page.keyboard.press("Escape"); await back(); await page.waitForTimeout(700);
      for (const [dx, dy] of [[600, 0], [-600, 0], [0, 700], [0, -700]]) { await page.evaluate((d) => { [...document.querySelectorAll("*")].find((e) => e.sfGL).sfGL.panBy(d, { duration: 0 }); }, [dx, dy]); await page.waitForTimeout(500); const p = await look(page); check(clearOf(p), `${t}: panned ${dx}, ${dy}, label on the map and uncovered`); await back(); }
      await page.locator(".maplibregl-ctrl button", { hasText: /^Reset( view)?$/ }).first().click(); await page.waitForTimeout(2500);
      const rv = await look(page); await shot(page, `cesar-${name}-resetview-${w}`); check(clearOf(rv), `${t}: Reset view, label on the map and uncovered`);
      if (name === "safety") {   // the count is for the filters in the link, and nothing else
        await page.evaluate(() => document.querySelector("[data-reset-filters]").click()); await page.waitForTimeout(1500);
        const rf = await look(page); await shot(page, `cesar-${name}-resetfilters-${w}`); check(rf.label === "This plan" && rf.points === 6, `${t}: Reset filters, no count, "${rf.label}"`);
        for (const [f, want] of [["years=2018-2025&severity=pain", count], ["years=2018-2025&severity=pain&user=Biking", "This plan"], ["years=2019-2025&severity=pain", "This plan"], ["years=2018-2025&severity=pain", count]]) {
          await page.evaluate((h) => { location.hash = h; }, `#at=-122.39432,37.74986,14.22&${f}&plan=${PLAN}`); await page.waitForTimeout(1500); const q = await look(page); check(q.label === want, `${t}: ${f}, "${q.label}"`);
        }
      }
      await page.click(".sf-plan-label button"); await page.waitForTimeout(900);
      const c = await look(page); check(!c.label && !c.points && !c.lines && !/plan=/.test(c.url) && !/all of SF/.test(c.total || ""), `${t}: cleared, from the map and the address`);
      check(!errors.length, `${t}: no page errors ${errors.slice(0, 2).join("; ")}`); await page.close();
    }
    // both forms of link, the places alone and an old one with a name in front, give one outline and one label
    for (const [name, link] of [["safety", safety], ["comfort", comfort]]) {
      const got = []; for (const plan of [PLAN, OLD_NAME + PLAN]) { const { page } = await open(link(plan), w, h); got.push({ ...(await look(page)), text: await page.evaluate(() => document.documentElement.innerHTML + location.href) }); await page.close(); }
      check(got[0].drawn === got[1].drawn && got[0].points === 6 && got[0].label === got[1].label && got[0].label.startsWith("This plan"), `${name} ${w}: a new and an old link draw the same plan, "${got[1].label}"`);
      check(!/Any[_ ]Words/.test(got[1].text), `${name} ${w}: an old link's name reaches neither the page nor the address`);
    }
    // a plan of blocks alone: its count says it leaves the corners out, and every run is closed at both ends
    for (const [name, url] of [["safety", safety(OLD_NAME + P17, "-122.42131,37.76352,13.38")], ["comfort", comfort(OLD_NAME + P17, "-122.43519,37.76255,-122.40742,37.76449")]]) {
      const { page, errors } = await open(url, w, h), s = await look(page), t = `17th ${name} ${w}`, e = await ends(page, PLAN_PLACES_LOOK.color); await shot(page, `17th-${name}-${w}`);
      check(name === "safety" ? /^This plan: \d+ people hurt between corners$/.test(s.label) : s.label === "This plan", `${t}: "${s.label}"`);
      check(e.length === 2 * s.lines && e.every((x) => x != null), `${t}: ${s.lines} runs, closed at both ends (${e.join(", ")} px past)`);
      check(!errors.length, `${t}: no page errors`); await page.close();
    }
    for (const [name, url] of [["safety", safety(NOWHERE)], ["comfort", comfort(NOWHERE)]]) {
      const { page, errors } = await open(url, w, h), s = await look(page), t = `${name} ${w} with no such streets`; await shot(page, `nowhere-${name}-${w}`);
      check(s.label === "We couldn't find this plan's streets" && clearOf(s) && !s.points && !s.lines && !errors.length && !/all of SF/.test(s.total || ""), `${t}: "${s.label}"`);
      await page.click(".sf-plan-label button"); await page.waitForTimeout(700); check(!(await look(page)).label, `${t}: cleared`); await page.close();
    }
    for (const [name, url] of [["safety", safety("%3Cimg_src%3Dx%3E")], ["comfort", comfort("%3Cimg_src%3Dx%3E")], ["safety", safety(null)], ["comfort", comfort(null)]]) {
      const { page, errors } = await open(url, w, h), s = await look(page), t = `${name} ${w} with ${/plan=/.test(url) ? "a bad plan" : "no plan"}`;
      check(!s.label && !s.points && !s.lines && !errors.length && !asked.some((p) => p.endsWith("plan-places.json")), `${t}: nothing drawn, nothing fetched`); await page.close();
    }
    for (const [name, [plan, at, box]] of Object.entries(EXTRA)) for (const [k, url] of [["safety", safety(plan, at)], ["comfort", comfort(plan, box)]]) {
      const { page } = await open(url, w, h), s = await look(page); await page.screenshot({ path: path.join(SHOTS, `${name}-${k}-${w}.png`) }); check(s.inside && s.onScreen, `${name} ${k} ${w}: framed, "${s.label}"`); await page.close();
    }
  }
} finally { await browser.close(); server.close(); }
console.log(bad ? `plan-places-browser-test: ${bad} failed` : "plan-places-browser-test: ok"); process.exit(bad ? 1 : 0);
