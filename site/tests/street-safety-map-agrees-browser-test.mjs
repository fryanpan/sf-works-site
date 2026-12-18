// The Street Safety map's fixes from the usability pass of 18 December 2026, in a browser:
//   1. On a phone held upright, a tapped crash ends up in clear map, between the controls at the top and its card,
//      wherever on the screen it was tapped, with the filters folded or open.
//   2. The line "Injuries through <date>" shows on the Injuries layer only, and so does the date on a downloaded image.
//   3. Resting the pointer on a chart bar changes the map and the count above it together, and leaving it changes both
//      back: for injuries, for an drawn area's share of the city's injuries, and for crime.
//   4. The injuries charts say what they count, the folded chart on a phone stays one row, and the killed-only map says
//      so. The bars under the label add up to the count above the map.
//   5. The Area list opens whole on a phone's screen, with the filters scrolled to any place, before and after Biking.
// SHOTS=<folder> keeps a screenshot of each.
//
// Run: node tests/street-safety-map-agrees-browser-test.mjs. Needs Playwright's Chromium and the network.
// street-safety-phone-title-browser-test.mjs runs it, so the site's checks do too.
import http from "node:http";
import { chromium } from "playwright";

const safety = await import("../src/pages/transportation-street-safety.mjs");
// The published page has a Feedback button beside Share, which wraps the title onto more lines on a phone, so the
// controls reach further down the map. A stand-in token draws the button; its script is never fetched.
const token = process.env.USERBACK_TOKEN;
process.env.USERBACK_TOKEN = "test";
const files = new Map([[safety.path + "/", safety.render()]]);
for (const p of await safety.pages()) files.set(p.path, p.html);
if (token == null) delete process.env.USERBACK_TOKEN; else process.env.USERBACK_TOKEN = token;
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p);
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  r.end(body == null ? "" : body);
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
const browser = await chromium.launch();
let fail = 0;
const t0 = Date.now();
const check = (ok, msg) => { if (!ok) fail++; if (process.env.TIMES) msg += ` [${Math.round((Date.now() - t0) / 1000)} s]`; console.log((ok ? "ok   " : "FAIL ") + msg); };
const shot = async (p, n) => { if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); };
const open = async (w, h, hash = "", touch = true) => {
  const p = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  await p.route("https://static.userback.io/**", (q) => q.abort());
  await p.goto(`http://127.0.0.1:${server.address().port}${safety.path}/${hash}`);
  await p.waitForFunction(() => { const c = document.querySelector("[data-chart]"), m = document.querySelector(".maplibregl-map"); return c && (!c.hidden || window.__ctl.getState().crash) && m && m.sfGL && m.sfGL.loaded() && window.__ready === 2; }, null, { timeout: 60000 });
  await p.waitForTimeout(800);
  return p;
};
const visible = (p, sel) => p.evaluate((q) => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }, sel);

// ---- 1. The tapped crash ----
// The crash icons on screen that a finger can reach, each with its place on the screen.
const icons = (p) => p.evaluate(() => {
  const m = document.querySelector(".maplibregl-map"), r = m.getBoundingClientRect(), seen = new Set();
  return m.sfGL.queryRenderedFeatures({ layers: ["fan", "minor"].filter((l) => m.sfGL.getLayer(l)) }).map((f) => {
    const q = m.sfGL.project(f.geometry.coordinates); return { c: f.geometry.coordinates, x: q.x + r.left, y: q.y + r.top };
  }).filter((f) => { const k = f.c.join(); if (seen.has(k)) return false; seen.add(k); const e = document.elementFromPoint(f.x, f.y); return f.x > 2 && f.x < innerWidth - 2 && e && e.closest(".maplibregl-canvas-container"); });
});
// Where the crash at `c` is now: its gap to the nearest box over the map (the controls, the map's buttons, the card) and
// to the map's own edges. Under 14 px, half an icon's width, part of it is hidden.
const gap = (p, c) => p.evaluate((c) => {
  const m = document.querySelector(".maplibregl-map"), r = m.getBoundingClientRect(), q = m.sfGL.project(c), x = q.x + r.left, y = q.y + r.top;
  let near = Math.min(x - r.left, r.right - x, y - r.top, Math.min(r.bottom, innerHeight) - y), by = "the map's edge";
  for (const s of [".ss-maptitle .map-title-row", ".ss-maptitle .ss-count", "[data-layer]", "[data-panel]", "[data-card]", "[data-sheet]", ".maplibregl-ctrl-zoom-in", ".sf-reset"]) {
    const e = document.querySelector(s); if (!e || !e.getClientRects().length) continue;
    const b = e.getBoundingClientRect(), d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
    if (d < near) { near = d; by = s; }
  }
  return { x: Math.round(x), y: Math.round(y), near: Math.round(near), by };
}, c);
const cardOpen = (p) => p.waitForFunction(() => [...document.querySelectorAll("#cc-panel, [data-sheet]")].some((e) => e.getClientRects().length), null, { timeout: 20000 }).then(() => p.waitForTimeout(1300));
const closeCard = async (p) => { await p.evaluate(() => { const e = document.querySelector("#cc-panel .cc-x") || document.querySelector("[data-sheet]:not([hidden]) .sm-x"); e.click(); }); await p.waitForTimeout(600); };
const WALLER = "#at=-122.43500,37.77003,15.59";
for (const [w, h] of [[390, 844], [360, 740]]) {   // the smaller phone taps the one at Waller and Pierce only
  const L = `${w}x${h}`, p = await open(w, h, WALLER);
  const tap = async (f, what) => {
    await p.touchscreen.tap(f.x, f.y); await cardOpen(p);
    const g = await gap(p, f.c);
    check(g.near >= 14, `${L}: a crash tapped ${what} (${Math.round(f.x)}, ${Math.round(f.y)}) is in clear map with its card open (at ${g.x}, ${g.y}, ${g.near} px from ${g.by})`);
  };
  const all = await icons(p), pierce = all.slice().sort((a, b) => Math.hypot(a.c[0] + 122.4337, a.c[1] - 37.7709) - Math.hypot(b.c[0] + 122.4337, b.c[1] - 37.7709))[0];
  check(!!pierce, `${L}: the map at Waller and Pierce shows crash icons to tap (${all.length})`);
  await tap(pierce, "at Waller and Pierce"); await shot(p, `${L}-waller-pierce`);
  await closeCard(p);
  if (w === 360) { await p.close(); continue; }
  // one near each edge of the screen, from the same view each time
  for (const [edge, key] of [["near the left edge", (f) => f.x], ["near the right edge", (f) => -f.x], ["near the bottom edge", (f) => -f.y], ["high under the controls", (f) => f.y]]) {
    await p.evaluate(() => document.querySelector(".maplibregl-map").sfGL.jumpTo({ center: [-122.42, 37.776], zoom: 15.3 }));
    await p.waitForTimeout(1500);
    const f = (await icons(p)).sort((a, b) => key(a) - key(b))[0];
    if (!f) { check(false, `${L}: a crash icon ${edge}`); continue; }
    await tap(f, edge); await shot(p, `${L}-${edge.replace(/ /g, "-")}`);
    await closeCard(p);
  }
  // with the filters open they fold, so there is map to show the crash in
  await p.evaluate(() => document.querySelector(".maplibregl-map").sfGL.jumpTo({ center: [-122.42, 37.776], zoom: 15.3 })); await p.waitForTimeout(800);
  await p.locator("[data-toggle]").tap(); await p.waitForTimeout(600);
  const low = (await icons(p)).sort((a, b) => b.y - a.y)[0];
  await tap(low, "with the filters open");
  await closeCard(p);
  await p.close();
}
// The city's edges: the crashes furthest west and south, opened from a link, as a shared crash is.
{
  const p = await open(390, 844, WALLER);
  const ends = await p.evaluate(() => {
    const ps = window.__ctl.figures().rows.filter((x) => x.c && x.cs && x.c[0] < -122.38 && x.c[1] < 37.809), by = (f) => ps.slice().sort((a, b) => f(a) - f(b))[0];
    return [["west", by((x) => x.c[0])], ["south", by((x) => x.c[1])]].map(([n, x]) => ({ n, c: x.c, cs: x.cs }));
  });
  await p.close();
  for (const e of ends) {
    const q = await open(390, 844, `#at=${e.c[0]},${e.c[1]},15.5&crash=${e.cs}`);
    await cardOpen(q);
    const g = await gap(q, e.c);
    check(g.near >= 14, `390x844: a link to the city's furthest ${e.n} crash opens with it in clear map (at ${g.x}, ${g.y}, ${g.near} px from ${g.by})`);
    await q.close();
  }
}

// ---- 2. The date line ----
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const L = `${w}x${h}`, p = await open(w, h, "", w < 760);
  check(await visible(p, ".ss-maptitle .data-updated"), `${L}: the Injuries layer says how current the injuries are`);
  for (const v of ["crime", "stress", "through", "bike", "from"]) {
    await p.evaluate((v) => window.__ctl.setState({ view: v, crash: null, chart: null }), v);
    await p.waitForFunction(() => !/Loading/.test(document.querySelector("[data-headline]").textContent), null, { timeout: 60000 });
    await p.waitForTimeout(500); await shot(p, `${L}-layer-${v}`);
    const t = await p.evaluate(() => {
      const b = document.querySelector(".ss-maptitle .early-preview").getBoundingClientRect(), r = document.createRange(), c = document.querySelector(".ss-maptitle .ss-count"); r.selectNodeContents(c);
      return { words: document.querySelector("[data-maptitle]").innerText, over: [...r.getClientRects()].some((q) => q.width && q.left < b.right && q.right > b.left && q.top < b.bottom - 0.5 && q.bottom > b.top + 0.5) };
    });
    check(!/Injuries through/.test(t.words), `${L}: the ${v} layer's title has no injuries date (${JSON.stringify(t.words.replace(/\s+/g, " "))})`);
    check(!t.over, `${L}: on the ${v} layer the Early preview badge is clear of the line over it`);
  }
  await p.evaluate(() => window.__ctl.setState({ view: "injuries", chart: null }));
  await p.waitForTimeout(400);
  check(await visible(p, ".ss-maptitle .data-updated"), `${L}: back on Injuries the date is back`);
  await p.close();
}
{
  // the words drawn on the downloaded image
  const p = await open(1366, 768, "", false);
  const drawn = (v) => p.evaluate(async (v) => {
    window.__ctl.setState({ view: v, chart: null }); await new Promise((f) => setTimeout(f, 2500));
    const own = CanvasRenderingContext2D.prototype.fillText, out = []; CanvasRenderingContext2D.prototype.fillText = function (t) { out.push(String(t)); return own.apply(this, arguments); };
    const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () {};
    try { await window.__snapshot(); } finally { CanvasRenderingContext2D.prototype.fillText = own; HTMLAnchorElement.prototype.click = click; }
    return out.filter((t) => /data:/.test(t)).join(" ");
  }, v);
  const inj = await drawn("injuries"), cr = await drawn("crime");
  check(/injuries through/.test(inj) && cr && !/injuries through/.test(cr), `the downloaded image dates the injuries on the Injuries layer only (${JSON.stringify([inj, cr])})`);
  await p.close();
}

// ---- 3 and 4. The chart, the map and the count ----
const nums = (t) => [...t.matchAll(/[\d,]+(?= people injured| killed| SFPD)/g)].map((x) => Number(x[0].replace(/,/g, "")));
const total = async (p) => nums(await p.locator("[data-headline]").innerText()).reduce((a, b) => a + b, 0);
// the people or reports the map draws: the heat map's own filter over its source, or the crime source's figures
const onMap = (p) => p.evaluate(() => {
  const m = document.querySelector(".maplibregl-map").sfGL, s = window.__ctl.getState();
  if (s.view === "crime") return m.getSource("crime").serialize().data.features.reduce((a, f) => a + f.properties.s, 0);
  return JSON.stringify(m.getFilter("heat"));
});
const bar = (p, key) => p.locator(`[data-chart] .sm-hit[data-key="${key}"]`);
const barFigure = async (p, key) => Number(/: ([\d,]+)/.exec(await bar(p, key).getAttribute("aria-label"))[1].replace(/,/g, ""));
{
  const p = await open(1366, 768, "", false), L = "1366x768";
  await p.waitForFunction(() => document.querySelectorAll("[data-chart] .sm-hit").length > 3, null, { timeout: 30000 });
  const label = () => p.evaluate(() => { const e = document.querySelector("[data-chart] .sm-chart-counts"); return e && e.getClientRects().length ? e.innerText.trim() : ""; });
  await bar(p, "2023").click(); await p.mouse.move(700, 500); await p.waitForTimeout(700); await shot(p, `${L}-2023-picked`);
  const all = await total(p), fig = await barFigure(p, "2023");
  check(all === fig, `${L}: with 2023 picked, the count (${all}) equals its bar (${fig})`);
  check(/people injured or killed/i.test(await label()), `${L}: the year chart says what it counts ("${await label()}")`);
  await p.locator(".sm-chart-pick").selectOption("by-user"); await p.waitForTimeout(700);
  check(/people injured or killed/i.test(await label()), `${L}: so does the travel mode chart ("${await label()}")`);
  const before = await onMap(p), want = await barFigure(p, "Biking");
  await bar(p, "Biking").hover(); await p.waitForTimeout(500); await shot(p, `${L}-2023-biking-hovered`);
  const during = await onMap(p), shown = await total(p);
  check(during !== before && shown === want && want < all, `${L}: with the pointer on Biking the map shows only people biking and the count says so (${shown}; the bar says ${want}, everyone is ${all})`);
  await p.mouse.move(700, 500); await p.waitForTimeout(500);
  check((await onMap(p)) === before && (await total(p)) === all, `${L}: with the pointer off the bar both are back to everyone (${await total(p)})`);
  // a drawn area's share of the city's injuries is the hovered people's share, not theirs over everyone's
  await p.evaluate(() => window.__ctl.setState({ filter: { area: { polygon: [[-122.42, 37.765], [-122.385, 37.765], [-122.385, 37.795], [-122.42, 37.795]] }, years: [2021, 2026] }, camera: null })); await p.waitForTimeout(1500);
  await bar(p, "Biking").hover(); await p.waitForTimeout(500);
  const share = await p.evaluate(() => { const f = window.__ctl.getState().filter, city = window.__ctl.figures().rows; const t = /(\d+)% of injuries/.exec(document.querySelector("[data-headline]").innerText); window.__ctl.chartHover(null); window.__ctl.setState({ filter: { area: null } }); const n = window.__ctl.figures().rows.filter((x) => x.u === "Biking").length; return { said: t && +t[1], want: Math.round((100 * city.filter((x) => x.u === "Biking").length) / n), area: f.area }; });
  check(share.said === share.want, `${L}: in a drawn area the hovered people's share is of the city's people biking (${share.said}%, ${share.want}% by count)`);
  // killed only
  await p.evaluate(() => window.__ctl.setState({ filter: { severity: "killed", years: [2021, 2026] } })); await p.waitForTimeout(600);
  check(/^people killed$/i.test(await label()), `${L}: a map of deaths alone has a chart of people killed ("${await label()}")`);
  // crime
  await p.mouse.move(700, 500);
  await p.evaluate(() => window.__ctl.setState({ view: "crime", chart: null })); await p.waitForFunction(() => document.querySelectorAll("[data-chart] .sm-hit").length > 3 && !/Loading/.test(document.querySelector("[data-headline]").textContent), null, { timeout: 60000 }); await p.waitForTimeout(800);
  check((await label()) === "", `${L}: the crime chart doesn't say it counts people`);
  for (const id of ["crime-groups", "crime-by-year", "crime-by-day", "crime-by-time"]) {
    await p.locator(".sm-chart-pick").selectOption(id); await p.waitForTimeout(600);
    const every = await total(p), key = await p.evaluate(() => document.querySelectorAll("[data-chart] .sm-hit")[1].dataset.key), b = await barFigure(p, key);
    await bar(p, key).hover(); await p.waitForTimeout(700);
    const n = await total(p), drawn = await onMap(p), words = await p.locator("[data-headline]").innerText();
    check(n === b && drawn === b && b < every, `${L}: on the ${id} chart the pointer on "${key}" sets the count (${n}) and the map (${drawn}) to its bar (${b})`);
    if (id === "crime-by-year") check(new RegExp(`, ${key}$`).test(words.trim()), `${L}: and the count names that year ("${words}")`);
    await p.mouse.move(700, 500); await p.waitForTimeout(500);
    check((await total(p)) === every, `${L}: and the count goes back after`);
  }
  await p.close();
  const q = await open(390, 844);
  check(!(await visible(q, "[data-chart] .sm-chart-counts")), "390x844: the folded chart is still its title row alone");
  await q.locator(".sm-chart-fold").tap(); await q.waitForTimeout(900);
  check(await visible(q, "[data-chart] .sm-chart-counts"), "390x844: the open chart says what it counts"); await shot(q, "390x844-chart");
  await q.close();
}

// ---- 5. The Area list ----
for (const [w, h] of [[390, 844], [360, 740]]) {
  const L = `${w}x${h}`;
  for (const biking of [false, true]) {
    const p = await open(w, h);
    if (biking) { await p.evaluate(() => window.__ctl.setState({ filter: { user: ["Biking"] } })); await p.waitForTimeout(500); }
    await p.locator("[data-toggle]").tap(); await p.waitForTimeout(600);
    const out = [];
    let n = 0;
    for (const frac of [0, 0.5, 1]) {
      // the Area field at the bottom, the middle and the top of the filters' box
      await p.evaluate((f) => { const b = document.querySelector(".ss-body"), a = document.querySelector("#ss-area-btn"), d = a.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop; b.scrollTop = Math.max(0, d - (1 - f) * (b.clientHeight - a.offsetHeight - 4)); }, frac);
      await p.locator("#ss-area-btn").tap(); await p.waitForTimeout(700);
      const r = await p.evaluate(() => { const pop = document.querySelector(".ss-area-pop"), b = pop.shadowRoot.querySelector('[part~="body"]').getBoundingClientRect(), f = document.querySelector("#ss-area-find").getBoundingClientRect(); return { open: pop.open, top: Math.round(b.top), bottom: Math.round(b.bottom), find: Math.round(f.top), vh: innerHeight }; });
      if (r.open) n++;
      if (!r.open || r.top < 0 || r.bottom > r.vh || r.find < 0) out.push(JSON.stringify(r));
      if (biking && frac === 0) await shot(p, `${L}-area-after-biking`);
      await p.evaluate(() => { document.querySelector(".ss-area-pop").open = false; }); await p.waitForTimeout(400);
    }
    check(!out.length && n === 3, `${L}: the Area list opens whole on the screen${biking ? " after choosing Biking" : ""} (${out.join("; ") || "all three places"})`);
    await p.close();
  }
}
await browser.close(); server.close();
if (fail) { console.log(`${fail} failed`); process.exit(1); }
