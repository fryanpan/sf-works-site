// The Street Safety map's second set of fixes from the usability pass of 18 December 2026, in a browser:
//   1. On a phone, "Where traffic comes and goes" with an area picked opens with its chart folded to its title row and
//      every circle in clear map. Show opens the bars and Hide folds them.
//   2. A picked district's headline is the count alone. The About page gives each district's and neighborhood's share of
//      the city's injuries and its injuries per mile of street, the same figures the map works out.
//   3. On Bike comfort the meaning of the 80 line is in the key alone.
//   4. On Crime the title names the years, and the headline is the count and the last day the reports run to.
//   5. The crash whose card is open has a ring around it on the map, and no crash has one once the card closes.
//   6. The crash card covers none of About the data, Feedback and Share.
//   7. On a phone the same traffic layer opens with the filters folded, and says where to pick an area.
// SHOTS=<folder> keeps a screenshot of each.
//
// Run: node tests/street-safety-clear-layers-browser-test.mjs. Needs Playwright's Chromium and the network.
// street-safety-phone-title-browser-test.mjs runs it, so the site's checks do too.
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";
import { contrast } from "./map-contrast-test.mjs";

const safety = await import("../src/pages/transportation-street-safety.mjs");
// The published page has a Feedback button beside Share. A stand-in token draws it; its script is never fetched.
const token = process.env.USERBACK_TOKEN;
process.env.USERBACK_TOKEN = "test";
const files = new Map([[safety.path + "/", safety.render()]]);
for (const p of await safety.pages()) files.set(p.path, p.html);
if (token == null) delete process.env.USERBACK_TOKEN; else process.env.USERBACK_TOKEN = token;
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p) ?? files.get(p.replace(/\/$/, ""));
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  r.end(body == null ? "" : body);
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
const browser = await chromium.launch();
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const shot = async (p, n) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/clear-${n}.png` }); };
const SETTLED = () => { const m = document.querySelector(".maplibregl-map"); return window.__ready === 2 && m && m.sfGL && m.sfGL.loaded() && !/Loading/.test(document.querySelector("[data-headline]").textContent); };
const open = async (w, h, hash = "") => {
  const touch = w < 1000, p = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  await p.route("https://static.userback.io/**", (q) => q.abort());
  await p.goto(`http://127.0.0.1:${server.address().port}${safety.path}/${hash}`);
  await p.waitForFunction(SETTLED, null, { timeout: 60000 });
  await p.waitForTimeout(1200);
  return p;
};
const headline = (p) => p.evaluate(() => document.querySelector("[data-headline]").innerText.replace(/\s+/g, " ").trim());

// ---- 1 and 7. Where traffic comes and goes, on a phone ----
// What shows of the chart and the filters, and the circles that a box covers or the map's edge cuts.
const traffic = (p) => p.evaluate(() => {
  const el = document.querySelector(".ss-map .maplibregl-map, .ss-map .sm-canvas"), m = el.sfGL, mr = el.getBoundingClientRect();
  const rect = (q) => { const e = document.querySelector(q); return e && e.getClientRects().length ? e.getBoundingClientRect() : null; };
  const boxes = ["[data-layer]", "[data-panel]", ".sm-legend", "[data-chart]", "[data-maptitle] .map-title-row", ".maplibregl-ctrl-top-right"].map((q) => [q, rect(q)]).filter((b) => b[1]);
  const seen = new Map();
  for (const f of m.queryRenderedFeatures({ layers: ["from-bubbles", "from-own"] })) seen.set(f.properties.g, f);
  const all = window.__ctl.fromPlaced(), bad = [];
  for (const f of all) {
    const q = m.project(f.geometry.coordinates), x = q.x + mr.left, y = q.y + mr.top, r = f.properties.r, name = f.properties.t3;
    if (x - r < mr.left || x + r > mr.right || y - r < mr.top || y + r > Math.min(mr.bottom, innerHeight)) bad.push(`${name} is cut by the map's edge`);
    for (const [s, b] of boxes) if (Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)) < r) bad.push(`${name} is under ${s}`);
  }
  const ch = rect("[data-chart]"), slot = rect("[data-chart] .sm-chart-slot"), body = rect(".ss-body"), fold = document.querySelector(".sm-chart-fold");
  return { n: all.length, bad, bars: !!slot && slot.height > 0, hits: [...document.querySelectorAll("[data-chart] .sm-hit")].filter((e) => e.getClientRects().length).length,
    word: fold.textContent, expanded: fold.getAttribute("aria-expanded"), chart: ch ? Math.round(ch.height) : 0, filters: !!body && body.height > 0, scroll: document.documentElement.scrollHeight > innerHeight + 120, vh: innerHeight };
});
for (const [w, h] of [[390, 844], [360, 740]]) {
  const L = `${w}x${h}`, p = await open(w, h, "#view=from");
  const a = await traffic(p); await shot(p, `${L}-from-open`);
  check(!a.filters, `${L}: "Where traffic comes and goes" opens with the filters folded`);
  check(/Filters/.test(await headline(p)), `${L}: and its line says where to pick an area ("${await headline(p)}")`);
  // choosing the layer from another one is the same
  await p.evaluate(() => window.__ctl.setState({ view: "injuries" })); await p.waitForTimeout(600);
  await p.evaluate(() => window.__ctl.setState({ view: "from", crash: null, chart: null })); await p.waitForTimeout(900);
  check(!(await traffic(p)).filters, `${L}: the filters stay folded when the layer is chosen`);
  for (const area of [{ district: 9 }, { district: 6 }, { hood: "Mission" }]) {
    const name = area.hood || `District ${area.district}`;
    await p.evaluate((a) => window.__ctl.setState({ filter: { area: a }, camera: null }), area);
    await p.waitForFunction(() => !/Loading/.test(document.querySelector("[data-headline]").textContent) && !document.querySelector("[data-chart]").hidden && window.__ctl.fromPlaced().length > 3, null, { timeout: 30000 });
    await p.waitForTimeout(1500);
    const c = await traffic(p); await shot(p, `${L}-from-${name.replace(/ /g, "-")}`);
    check(!c.bars && !c.hits && c.word === "Show" && c.expanded === "false", `${L}: with ${name} picked the chart is folded to its title row (${JSON.stringify({ bars: c.bars, word: c.word, height: c.chart })})`);
    check(c.n > 3 && !c.bad.length && !c.scroll, `${L}: and each of the ${c.n} circles is in clear map (${c.bad.slice(0, 4).join("; ") || "all are"})`);
  }
  await p.locator(".sm-chart-fold").tap(); await p.waitForTimeout(1500);
  const o = await traffic(p); await shot(p, `${L}-from-chart`);
  check(o.bars && o.hits > 5 && o.word === "Hide" && o.chart <= o.vh * 0.26, `${L}: Show opens the bars in a quarter of the screen (${o.hits} bars, ${o.chart} of ${o.vh} px)`);
  check(!o.bad.length, `${L}: with the bars open each circle is still in clear map (${o.bad.slice(0, 4).join("; ") || "all are"})`);
  await p.locator(".sm-chart-fold").tap(); await p.waitForTimeout(900);
  const z = await traffic(p);
  check(!z.bars && !z.hits && z.word === "Show", `${L}: Hide folds them again`);
  // a tapped circle's card leaves the circle in view
  const at = await p.evaluate(() => { const el = document.querySelector(".ss-map .sm-canvas"), r = el.getBoundingClientRect(), f = window.__ctl.fromPlaced().filter((x) => !x.properties.own && x.properties.g >= 0).sort((x, y) => y.geometry.coordinates[1] - x.geometry.coordinates[1]).pop(), q = el.sfGL.project(f.geometry.coordinates); return { x: q.x + r.left, y: q.y + r.top, c: f.geometry.coordinates }; });
  await p.touchscreen.tap(at.x, at.y); await p.waitForTimeout(1500); await shot(p, `${L}-from-card`);
  const card = await p.evaluate((c) => { const el = document.querySelector(".ss-map .sm-canvas"), r = el.getBoundingClientRect(), q = el.sfGL.project(c), s = document.querySelector("[data-sheet]"); return { open: !s.hidden, top: Math.round(s.getBoundingClientRect().top), x: Math.round(q.x + r.left), y: Math.round(q.y + r.top) }; }, at.c);
  // the circle's own pixels, as the screen shows them: blue, not the blank a solid sheet left over the map
  const png = (await p.screenshot({ clip: { x: card.x - 8, y: card.y - 8, width: 16, height: 16 } })).toString("base64");
  const blue = await p.evaluate(async (b) => { const i = new Image(); i.src = "data:image/png;base64," + b; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 2] - d[k] > 40) n++; return n / (d.length / 4); }, png);
  check(card.open && card.y < card.top && blue > 0.3, `${L}: a tapped circle shows above its card (circle at ${card.y}, card from ${card.top}, ${Math.round(100 * blue)}% of its middle is drawn)`);
  await p.close();
}

// ---- 2. A picked district's headline, and the About page's figures ----
const about = await browser.newPage({ viewport: { width: 1366, height: 768 } });
await about.goto(`http://127.0.0.1:${server.address().port}${safety.path}/about/`);
const rows = await about.evaluate(() => [...document.querySelectorAll("table.area-injuries tbody tr")].map((r) => [...r.cells].map((c) => c.textContent)));
for (const w of [1366, 390]) {
  await about.setViewportSize({ width: w, height: 800 });
  check(await about.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} px: the About page's area table fits the page`);
  if (process.env.SHOTS && rows.length) { await about.locator("#injuries-by-area").scrollIntoViewIfNeeded(); await shot(about, `about-${w}`); }
}
await about.close();
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const L = `${w}x${h}`, p = await open(w, h, "#district=6");
  const said = await headline(p); await shot(p, `${L}-district-6`);
  check(/^Showing [\d,]+ people injured, [\d,]+ killed$/.test(said), `${L}: with District 6 picked the headline is the count alone ("${said}")`);
  if (w > 1000) {
    const off = [];
    for (const r of rows) {
      const want = await p.evaluate(async (name) => {
        const d = /^District (\d+)$/.exec(name);
        await window.__ctl.setState({ filter: { area: d ? { district: +d[1] } : { hood: name } }, camera: null });
        const f = window.__ctl.figures(), A = window.__ctl.areaFigures(), pct = (100 * f.people) / A.cityPeople, dens = f.people / A.streetMi;
        return [name, f.people.toLocaleString("en-US"), (pct > 0 && pct < 1 ? "Under 1" : Math.round(pct)) + "%", A.streetMi < 0.1 ? "" : dens < 10 ? dens.toFixed(1) : String(Math.round(dens))];
      }, r[0]);
      if (want.join("|") !== r.join("|")) off.push(`${r.join(", ")}; the map has ${want.slice(1).join(", ")}`);
    }
    check(rows.length === 52 && !off.length, `the About page gives 11 districts and 41 neighborhoods the map's own figures (${rows.length} rows; ${off.slice(0, 3).join(" / ") || "all agree"}; ${(rows[5] || []).join(", ")})`);
  }
  await p.close();
}

// ---- 3 and 4. Bike comfort and crime ----
const CRIME_TO = new Date(JSON.parse(fs.readFileSync(new URL("../data/street-safety/crime.json", import.meta.url), "utf8")).to + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const L = `${w}x${h}`, p = await open(w, h, "#view=bike");
  const t = await p.evaluate(() => ({ chart: document.querySelector("[data-chart]").innerText, key: document.querySelector(".sm-legend [data-key]").innerText })), said = await headline(p); await shot(p, `${L}-bike`);
  check(/^[\d,]+ of [\d,]+ blocks score 80 or under on SFMTA's Bike Comfort Index$/.test(said), `${L}: the bike comfort headline ends at the index's name ("${said}")`);
  check(!/all ages/i.test(t.chart) && /Over 80/.test(t.key) && /all ages line/.test(t.key), `${L}: the key says what 80 means and the chart doesn't`);
  await p.evaluate(() => window.__ctl.setState({ view: "crime", chart: null })); await p.waitForFunction(SETTLED, null, { timeout: 60000 }); await p.waitForTimeout(900);
  const c = await headline(p), title = await p.locator("[data-title]").textContent(); await shot(p, `${L}-crime`);
  check(new RegExp(`^[\\d,]+ SFPD reports through ${CRIME_TO}$`).test(c) && /\(2018–2026\)/.test(title), `${L}: the crime headline is the count and the last day ("${c}"; "${title}")`);
  await p.evaluate(() => window.__ctl.setState({ filter: { crimeYears: [2020, 2021] } })); await p.waitForTimeout(500);
  check(/^[\d,]+ SFPD reports$/.test(await headline(p)), `${L}: with 2020 to 2021 picked, the title's years are the only ones ("${await headline(p)}")`);
  await p.close();
}

// ---- 5 and 6. The tapped crash and its card ----
const ring = (p) => p.evaluate(() => {
  const m = document.querySelector(".maplibregl-map").sfGL;
  if (!m.getLayer("crash-ring")) return { n: 0 };
  const f = m.queryRenderedFeatures({ layers: ["crash-ring"] }), q = f[0] && m.project(f[0].geometry.coordinates);
  return { n: f.length, color: m.getPaintProperty("crash-ring", "circle-stroke-color"), halo: m.getPaintProperty("crash-ring-halo", "circle-stroke-color"), at: q && [Math.round(q.x), Math.round(q.y)] };
});
const cardOpen = (p) => p.waitForFunction(() => document.querySelector("#cc-panel .cc"), null, { timeout: 20000 }).then(() => p.waitForTimeout(1300));
for (const [w, h] of [[1366, 768], [390, 844], [1920, 1080], [1024, 768], [820, 1180]]) {
  const L = `${w}x${h}`, p = await open(w, h, "#at=-122.43500,37.77003,15.59");
  check((await ring(p)).n === 0, `${L}: no crash has a ring before one is tapped`);
  // an icon in clear map
  const f = await p.evaluate(() => {
    const m = document.querySelector(".maplibregl-map"), r = m.getBoundingClientRect();
    return m.sfGL.queryRenderedFeatures({ layers: ["fan"] }).map((f) => { const q = m.sfGL.project(f.geometry.coordinates); return { c: f.geometry.coordinates, x: q.x + r.left, y: q.y + r.top }; })
      .filter((f) => { const e = document.elementFromPoint(f.x, f.y); return e && e.closest(".maplibregl-canvas-container"); }).sort((a, b) => Math.hypot(a.x - innerWidth / 2, a.y - innerHeight / 2) - Math.hypot(b.x - innerWidth / 2, b.y - innerHeight / 2))[0];
  });
  if (w < 1000) await p.touchscreen.tap(f.x, f.y); else await p.mouse.click(f.x, f.y);
  await cardOpen(p); await shot(p, `${L}-crash`);
  const g = await ring(p), now = await p.evaluate((c) => { const q = document.querySelector(".maplibregl-map").sfGL.project(c); return [Math.round(q.x), Math.round(q.y)]; }, f.c);
  check(g.n === 1 && Math.hypot(g.at[0] - now[0], g.at[1] - now[1]) < 8, `${L}: the tapped crash has the map's one ring (${JSON.stringify(g.at)}; tapped ${JSON.stringify(now)})`);
  // the same on a link to a crash that would sit where the card opens
  if (w > 760) {
    const id = await p.evaluate(() => window.__ctl.getState().crash), z = 15.59, dx = (360 * (w - 160 - w / 2)) / (512 * 2 ** z);
    const q = await open(w, h, `#at=${(f.c[0] - dx).toFixed(5)},${f.c[1]},${z}&crash=${id}`);
    await cardOpen(q); await shot(q, `${L}-crash-behind`);
    const s = await q.evaluate((c) => { const el = document.querySelector(".maplibregl-map"), r = el.getBoundingClientRect(), k = el.sfGL.project(c), x = k.x + r.left, y = k.y + r.top; return { x: Math.round(x), y: Math.round(y), clear: [[0, 0], [18, 0], [-18, 0], [0, 18], [0, -18]].every(([a, b]) => { const e = document.elementFromPoint(x + a, y + b); return e && e.closest(".maplibregl-canvas-container"); }) }; }, f.c);
    check(s.clear && (await ring(q)).n === 1, `${L}: a crash the card would cover moves out from under it, ring and all (at ${s.x}, ${s.y})`);
    await q.close();
  }
  if (g.n && w === 1366) {
    const [r, gr, b] = [1, 3, 5].map((i) => parseInt(g.color.slice(i, i + 2), 16));
    check(contrast(g.color) >= 3 && contrast(g.color, g.halo) >= 3 && !(r > 120 && r > 1.5 * gr && r > 1.5 * b), `the ring is ${contrast(g.color).toFixed(1)}:1 on the basemap and isn't red (${g.color})`);
  }
  if (w > 760) {
    const b = await p.evaluate(() => {
      const c = document.querySelector("#cc-panel").getBoundingClientRect(), out = [], seen = [];
      for (const e of document.querySelectorAll(".ss-maptitle .share-wrap a, .ss-maptitle .share-wrap button")) {
        const r = e.getBoundingClientRect(); if (!r.width || e.closest("#share-pop, .share-pop")) continue;
        const t = e.textContent.trim(), hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        seen.push(t); if ((r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top) || !e.contains(hit)) out.push(t);
      }
      const words = [...document.querySelectorAll(".ss-maptitle [data-title], .ss-maptitle .ss-count")].filter((e) => { const q = document.createRange(); q.selectNodeContents(e); return [...q.getClientRects()].some((r) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top); }).length;
      return { seen, out, words, card: [c.left, c.top, c.right, c.bottom].map(Math.round), vh: innerHeight };
    });
    check(b.seen.some((t) => /Feedback/.test(t)) && b.seen.some((t) => /Share/.test(t)) && !b.out.length, `${L}: the card covers none of ${b.seen.join(", ")} (${b.out.join(", ") || "clear"}; card ${b.card})`);
    check(!b.words && b.card[3] <= b.vh, `${L}: nor the title or the count, and it ends on screen`);
  }
  await p.evaluate(() => document.querySelector("#cc-panel .cc-x").click()); await p.waitForTimeout(500);
  check((await ring(p)).n === 0, `${L}: closing the card takes the ring away`);
  await p.close();
}
await browser.close(); server.close();
if (fail) { console.log(`${fail} failed`); process.exit(1); }
