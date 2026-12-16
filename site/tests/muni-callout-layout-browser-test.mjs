#!/usr/bin/env node
// The crowding story's callouts, labels, bubbles and arrows keep off what the step is about (src/muni-crowded-trips.mjs).
// Bryan, 2026-12-15, on 1.4's "Crowding on the Commutes" for Bayview tract 234: "Labels and callouts are hard to read.
// Any time you add callouts, please do layout to try and avoid covering key areas (i.e. don't overlap the routes you're
// trying to talk about, or labels for the key routes, or the tract we're focusing on)". And on the step before it, where
// the tract's riders work: "please make bubble size proportional to number of people going there, and draw a few arrows
// to indicate where people go".
//
// In Chromium, at 1366x768 and 390x844, on the story frame (?story=1&flow), with the padding the whitepaper's story sends:
//   - lines [1.5] (callout "riders", compare "T") and [2] (callout "crowd"): no callout box covers the core of the tract's
//     outline (its bounding box less a fifth each side), a sampled point of a key line (one with a badge), a key line's
//     badge, another callout, the key, or the step's words; each stays inside the frame;
//   - lines [1]: no key line's badge covers the core of the tract's outline;
//   - dest: every work neighborhood's bubble area is proportional to its riders within 5%; 3 to 5 arrows, to the
//     biggest destinations by riders outside the tract's own neighborhood; none starts inside the tract's outline or
//     crosses another bubble's middle.
//   - the wait overview by tract with the step's "callouts" (Bryan, 2026-12-15: "Use callouts (and please lay them out to
//     avoid hiding things). Highlight 2 equity priority tracts in distinct neighborhoods that are quite bad. Highlight
//     where things are also better"): each callout drawn with the step's words, its leader ending inside its tract,
//     and no callout covering any callout tract, the key or the words;
//   - the wait callouts read legibly (Bryan, 2026-12-15: "Please make sure callouts are laid out more legibly"): no
//     two callout boxes touch, none crosses the words box, leaders don't cross, the words are 13 px or more on white;
//   - Lincoln High's step 2: the 48's note keeps its line break, its leader starts at the 48's badge, and the step's
//     line is picked out: the 48 drawn 1.6 times as wide and its badge 1.35 times as big (Bryan, 2026-12-15:
//     hovering a line highlights it, and a step can do the same); on the tract's lines step, hovering the 29 does the
//     same and leaving it undoes it;
//   - the all-high-schools step: every school named, no two names overlapping, every minutes figure inside its bubble;
//   - District 9's neighborhoods by home, school trips: Treasure Island, Golden Gate Park and Lincoln Park too few;
//   - no blink: from the frame's first paint until 1.5 s after the dest step's state arrives, sampled every animation
//     frame, the map never holds the neighborhood or district bubbles, nor any work bubbles but the tract's (Bryan,
//     2026-12-15: "How come the neighborhood level bubble chart appeared for a split second? That should be gone").
//
//   node tests/muni-callout-layout-browser-test.mjs [--shots <dir>]
//
// Needs Chrome (system Chrome if present, else Playwright's Chromium) and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };

const ID = "06075023400";
const C = JSON.parse(fs.readFileSync(new URL("../data/muni-crowded-commutes.json", import.meta.url), "utf8"));
const tract = C.tracts.find((t) => t.id === ID);
const STEPS = {
  dest: { layer: "dest", tract: ID, box: "top-left" },
  lines: { layer: "lines", metric: "crowd", tract: ID, box: "top-left" },
  riders: { layer: "lines", metric: "crowd", tract: ID, box: "top-left", callout: "riders", compare: "T" },
  crowd: { layer: "lines", metric: "crowd", tract: ID, box: "top-left", callout: "crowd" },
};

// the wait overview step, as the whitepaper has it, and the tracts' shapes the map draws
const MDX = fs.readFileSync(new URL("../content/transportation/safer-streets-whitepaper/part-1/transit.mdx", import.meta.url), "utf8");
const WAIT = MDX.split("\n").map((l) => /^<MapStep state=\{(\{.*?\})\}(?: states=|>)/.exec(l)).filter(Boolean).map((x) => JSON.parse(x[1])).find((x) => x.layer === "areas" && x.measure === "wait" && x.callouts);
if (!WAIT) { console.error("FAIL the wait overview step has no callouts in transit.mdx"); process.exit(1); }
const { tripsData } = await import("../src/muni-crowded-trips.mjs");
// a story's step states, by the first step's text: { "1": state, "2": state, ... }
const stepsOf = (needle) => {
  const line = MDX.split("\n").find((l) => l.startsWith("<MapStep state={") && l.includes(needle));
  const one = JSON.parse(/^<MapStep state=\{(\{.*?\})\}(?: states=|>)/.exec(line)[1]), more = /states=\{(\{.*\})\}>/.exec(line);
  return { 1: one, ...(more ? JSON.parse(more[1]) : {}) };
};
const LINCOLN = stepsOf('"school": "Lincoln High"'), D9 = stepsOf('"district": 9');
const PAIR = LINCOLN["3"], NOTE = LINCOLN["2"], D9AREAS = Object.values(D9).find((x) => x.layer === "areas");
const SHAPES = new Map(tripsData().tractMap.shapes.map(([id, mp]) => [id, mp]));

const ct = await import("../src/pages/transportation-muni-crowded-trips.mjs");
const files = new Map([[ct.path + "/", ct.render()]]);
for (const f of typeof ct.pages === "function" ? ct.pages() : []) files.set(f.path, f.html);
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname, body = files.get(u);
  if (body == null) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": u.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
const SYS = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch(fs.existsSync(SYS) ? { executablePath: SYS } : {});

// everything the checks need, in the map's pixels
const look = () => {
  const e = document.querySelector(".cct-map"), m = e.sfGL, mr = e.getBoundingClientRect();
  const data = (id) => { const s = m.getSource(id); if (!s) return null; return s._data && s._data.geojson ? s._data.geojson : s._data; };
  const P = (c) => { const q = m.project(c); return [q.x, q.y]; };
  const rel = (r) => [r.left - mr.left, r.top - mr.top, r.right - mr.left, r.bottom - mr.top];
  const outline = ((data("cc-district") || {}).geometry || { coordinates: [] }).coordinates.map((ring) => ring.map(P));
  const lb = m.getLayoutProperty("rf-label", "visibility") === "none" ? [] : ((data("rf-lb") || {}).features || []);
  const keys = new Set(lb.map((f) => f.properties.l));
  // the key lines' stretches, a point every 3 px
  const pts = [];
  ((data("rf") || {}).features || []).forEach((f) => {
    if (!keys.has(f.properties.l)) return;
    const c = f.geometry.coordinates.map(P);
    for (let i = 1; i < c.length; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]) / 3));
      for (let j = 0; j <= n; j++) pts.push([c[i - 1][0] + (c[i][0] - c[i - 1][0]) * j / n, c[i - 1][1] + (c[i][1] - c[i - 1][1]) * j / n, f.properties.l]);
    }
  });
  // the badges MapLibre drew, each its badge image's size (src/muni-routes.mjs: 17 px high, 8 + 7 px a character wide)
  const drawn = new Set(m.queryRenderedFeatures({ layers: ["rf-label"] }).map((f) => f.properties.l));
  const badges = lb.filter((f) => drawn.has(f.properties.l)).map((f) => {
    const [x, y] = P(f.geometry.coordinates), w = f.properties.by === 0 ? 17 : Math.max(17, 8 + 7 * String(f.properties.l).length);
    return { l: f.properties.l, b: [x - w / 2, y - 8.5, x + w / 2, y + 8.5] };
  });
  const callouts = [...document.querySelectorAll(".cct-callout span")].map((s) => ({ k: s.closest(".cct-callout").getAttribute("data-k"), b: rel(s.getBoundingClientRect()) }));
  const key = document.querySelector(".cct-key"), kr = key && key.offsetParent && key.innerHTML ? rel(key.getBoundingClientRect()) : null;
  // the destination bubbles: each one's radius as MapLibre paints it at this zoom
  const L = m.style && m.style.getLayer("cc-dest"), dest = m.getLayoutProperty("cc-dest", "visibility") === "none" ? [] : ((data("cc-dest") || {}).features || []).map((f) => {
    let r = null;
    try { r = L.paint.get("circle-radius").evaluate({ type: "Point", properties: f.properties }, {}, null, []); } catch (err) { r = null; }
    return { name: f.properties.name, n: f.properties.n, r, at: P(f.geometry.coordinates) };
  });
  const arrows = ((data("cc-flow") || {}).features || []).filter((f) => !f.properties.head).map((f) => ({ n: f.properties.n, to: f.properties.to, pts: f.geometry.coordinates.map(P) }));
  return { W: e.clientWidth, H: e.clientHeight, outline, pts, badges, callouts, key: kr, dest, arrows };
};

const hit = (a, b, g = 0) => a[0] < b[2] - g && b[0] < a[2] - g && a[1] < b[3] - g && b[1] < a[3] - g;
const inPoly = (rings, p) => { let c = false; rings.forEach((r) => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } }); return c; };
const core = (rings) => {
  const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
  const [l, t, r, b] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], dx = (r - l) / 5, dy = (b - t) / 5;
  return [l + dx, t + dy, r - dx, b - dy];
};

// every animation frame, what the map shows: the areas layer's bubbles and the dest layer's work bubbles
const SAMPLER = () => {
  window.__samples = [];
  const tick = () => {
    const e = document.querySelector(".cct-map"), m = e && e.sfGL;
    if (m && m.getLayer && m.getLayer("cc") && m.getLayer("cc-dest")) {
      const vis = (id) => m.getLayoutProperty(id, "visibility") !== "none";
      // what each layer holds while it is shown, which is what the frame paints (rendered-feature queries lag a frame
      // or more behind in a slow headless browser)
      const data = (id) => { const x = m.getSource(id); const d = x && x._data && (x._data.geojson || x._data); return (d && d.features) || []; };
      const cc = vis("cc") ? data("cc").length : 0;
      const dest = vis("cc-dest") ? data("cc-dest").map((f) => f.properties.name + ":" + f.properties.n) : [];
      window.__samples.push({ t: performance.now(), cc, dest });
    }
    if (performance.now() < 30000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    // the story's first step on a fresh frame, as the whitepaper sends it once the frame says it's ready
    {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.addInitScript(SAMPLER);
      await page.addInitScript(() => window.addEventListener("message", (e) => { if (e.data && e.data.type === "sfworks:cc-state") window.__sentAt = performance.now(); }));
      await page.goto(base + ct.path + "/?story=1&flow");
      await page.waitForFunction(() => window.ccSetState && document.querySelector(".cct-map") && document.querySelector(".cct-map").sfGL && document.querySelector(".cct-map").sfGL.loaded(), null, { timeout: 30000 });
      const pad = w > 760 ? { top: 72, right: 24, bottom: 30, left: 454 } : { top: 64, right: 12, bottom: 233, left: 12 };
      await page.evaluate(([x, pad]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0, pad }, "*"), [STEPS.dest, pad]);
      await page.waitForTimeout(1500);
      // then until the tract's bubbles are all drawn, up to 5 s more, still sampling
      await page.waitForFunction((n) => { const s = window.__samples; return s.length && s[s.length - 1].dest.length === n; }, tract.dest.length, { timeout: 5000 }).catch(() => {});
      const sm = await page.evaluate(() => ({ s: window.__samples, sent: window.__sentAt }));
      const own = new Set(tract.dest.map(([n, k]) => `${n}:${k}`));
      const bad = sm.s.filter((x) => x.cc > 0 || x.dest.some((d) => !own.has(d)));
      const last = sm.s[sm.s.length - 1], drawn = last && last.dest.length === tract.dest.length;
      check(sm.s.length > 10 && !bad.length && drawn, `dest @${w}, first paint: ${sm.s.length} frames sampled, ${bad.length} with other bubbles than the tract's${bad.length ? ` (first at ${Math.round(bad[0].t - sm.sent)} ms from the state: ${bad[0].cc} area bubbles, work bubbles ${bad[0].dest.slice(0, 3)})` : ""}${drawn ? "" : `, the tract's bubbles not all drawn (${last && last.dest.length} of ${tract.dest.length})`}`);
      await page.close();
    }
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + ct.path + "/?story=1&flow");
    await page.waitForFunction(() => window.ccSetState && document.querySelector(".cct-map") && document.querySelector(".cct-map").sfGL, null, { timeout: 30000 });
    // the padding the whitepaper's story sends at this width (map-story.mjs pad()): its words box at the left on a laptop,
    // across the foot on a phone
    const pad = w > 760 ? { top: 72, right: 24, bottom: 30, left: 454 } : { top: 64, right: 12, bottom: 233, left: 12 };
    const words = w > 760 ? [0, 0, pad.left - 24, h] : [0, h - pad.bottom + 24, w, h];
    for (const [k, s] of Object.entries(STEPS)) {
      const tag = `${k} @${w}`;
      await page.evaluate(([x, pad]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0, pad }, "*"), [s, pad]);
      await page.waitForTimeout(3500);
      const r = await page.evaluate(look);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `callout-layout-${k}-${w}.png`) });
      const cr = r.outline.length ? core(r.outline) : null;
      if (k === "riders" || k === "crowd") {
        check(r.callouts.length === 2, `${tag}: two callouts (${r.callouts.map((c) => c.k)})`);
        r.callouts.forEach((c, i) => {
          const bad = [];
          if (cr && hit(c.b, cr)) bad.push("the tract");
          const on = [...new Set(r.pts.filter((p) => p[0] > c.b[0] + 1 && p[0] < c.b[2] - 1 && p[1] > c.b[1] + 1 && p[1] < c.b[3] - 1).map((p) => p[2]))];
          if (on.length) bad.push(`key line ${on}`);
          const bs = r.badges.filter((b) => hit(c.b, b.b, 1)).map((b) => b.l);
          if (bs.length) bad.push(`badge ${bs}`);
          if (r.callouts.some((o, j) => j !== i && hit(c.b, o.b))) bad.push("another callout");
          if (r.key && hit(c.b, r.key)) bad.push("the key");
          if (hit(c.b, words)) bad.push("the words");
          if (c.b[0] < 0 || c.b[1] < 0 || c.b[2] > r.W || c.b[3] > r.H) bad.push("off the frame");
          check(!bad.length, `${tag}: the "${c.k}" callout covers nothing it shouldn't${bad.length ? ` (covers ${bad.join(", ")})` : ""}`);
        });
      }
      if (k === "lines") {
        const bs = cr ? r.badges.filter((b) => hit(b.b, cr)).map((b) => b.l) : [];
        check(r.badges.length > 0 && !bs.length, `${tag}: ${r.badges.length} badges, none on the tract (${bs})`);
      }
      if (k === "dest") {
        const k2 = r.dest.filter((d) => d.r != null).map((d) => (d.r * d.r) / d.n), mid = k2.slice().sort((a, b) => a - b)[Math.floor(k2.length / 2)];
        const off = r.dest.filter((d) => d.r == null || Math.abs((d.r * d.r) / d.n / mid - 1) > 0.05);
        check(r.dest.length === tract.dest.length && !off.length, `${tag}: ${r.dest.length} bubbles, each one's area proportional to its riders within 5%${off.length ? ` (off: ${off.slice(0, 5).map((d) => `${d.name} ${d.n} r ${d.r && d.r.toFixed(1)}`).join("; ")})` : ""}`);
        // the biggest destinations by riders, the tract's own neighborhood aside
        const want = tract.dest.filter(([n]) => n !== tract.hood).slice(0, r.arrows.length).map(([n]) => n);
        const to = r.arrows.map((a) => a.to);
        check(r.arrows.length >= 3 && r.arrows.length <= 5 && want.every((n) => to.includes(n)), `${tag}: ${r.arrows.length} arrows, to the top destinations by riders (${to.join(", ")}; want ${want.join(", ")})`);
        const bad = [];
        r.arrows.forEach((a) => {
          if (a.pts.some((p) => inPoly(r.outline, p))) bad.push(`${a.to} starts inside the tract`);
          const over = r.dest.filter((d) => d.r && a.pts.some((p) => Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) < 0.7 * d.r)).map((d) => d.name);
          if (over.length) bad.push(`${a.to} crosses ${over}`);
        });
        check(r.arrows.length && !bad.length, `${tag}: the arrows keep off the tract's outline and the bubbles${bad.length ? ` (${bad.join("; ")})` : ""}`);
      }
    }
    // the wait overview's callouts, read from the whitepaper's own step
    {
      const tag = `wait callouts @${w}`;
      await page.evaluate(([x, pad]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0, pad }, "*"), [WAIT, pad]);
      await page.waitForTimeout(3500);
      const r = await page.evaluate((ids) => {
        const e = document.querySelector(".cct-map"), m = e.sfGL, mr = e.getBoundingClientRect();
        const rel = (r) => [r.left - mr.left, r.top - mr.top, r.right - mr.left, r.bottom - mr.top];
        const key = document.querySelector(".cct-key"), kr = key && key.offsetParent && key.innerHTML ? rel(key.getBoundingClientRect()) : null;
        const callouts = [...document.querySelectorAll(".cct-callout")].map((c) => {
          const a = c.getBoundingClientRect();
          return { k: c.getAttribute("data-k"), text: c.textContent.trim(), at: [a.left - mr.left, a.top - mr.top], b: rel(c.querySelector("span").getBoundingClientRect()) };
        });
        return { W: e.clientWidth, H: e.clientHeight, key: kr, callouts, proj: ids.map(([id, polys]) => [id, polys.map((poly) => poly.map((ring) => ring.map((c) => { const q = m.project(c); return [q.x, q.y]; })))]) };
      }, WAIT.callouts.map((c) => [c.tract, SHAPES.get(c.tract)]));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `callout-layout-wait-${w}.png`) });
      const texts = r.callouts.map((c) => c.text);
      check(r.callouts.length === WAIT.callouts.length && WAIT.callouts.every((c) => texts.includes(c.text)), `${tag}: ${r.callouts.length} callouts with the step's words (${texts.join(" | ")})`);
      const polys = new Map(r.proj);
      // a box meets a tract where a corner of one lies in the other or their edges cross
      const cross = (p, q, a, b) => { const d = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]); return d(p, q, a) * d(p, q, b) < 0 && d(a, b, p) * d(a, b, q) < 0; };
      const meets = (b, mp) => {
        const corners = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]], edges = corners.map((c, i) => [c, corners[(i + 1) % 4]]);
        return mp.some((poly) => corners.some((c) => inPoly(poly, c)) || poly.some((ring) => ring.some((p, i) => (p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]) ||
          (i > 0 && edges.some(([u, v]) => cross(u, v, ring[i - 1], p))))));
      };
      WAIT.callouts.forEach((c) => {
        const el = r.callouts.find((x) => x.text === c.text), bad = [];
        if (!el) return;
        if (!polys.get(c.tract).some((poly) => inPoly(poly, el.at))) bad.push("its leader ends outside its tract");
        const over = WAIT.callouts.filter((o) => meets(el.b, polys.get(o.tract))).map((o) => o.tract);
        if (over.length) bad.push(`covers tract ${over}`);
        if (r.key && hit(el.b, r.key)) bad.push("covers the key");
        if (hit(el.b, words)) bad.push("covers the words");
        if (r.callouts.some((o) => o !== el && hit(el.b, o.b))) bad.push("covers another callout");
        if (el.b[0] < 0 || el.b[1] < 0 || el.b[2] > r.W || el.b[3] > r.H) bad.push("off the frame");
        check(!bad.length, `${tag}: "${c.text}" ${bad.length ? bad.join(", ") : "points into its tract and covers nothing it shouldn't"}`);
      });
    }
    // the wait callouts' legibility
    {
      const r = await page.evaluate(() => [...document.querySelectorAll(".cct-callout")].map((c) => {
        const sp = c.querySelector("span"), a = c.getBoundingClientRect(), b = sp.getBoundingClientRect(), ln = c.querySelector("line"), cs = getComputedStyle(sp);
        const x = (n) => Number(ln.getAttribute(n) || 0);
        return { b: [b.left, b.top, b.right, b.bottom], lead: [[a.left + x("x1"), a.top + x("y1")], [a.left + x("x2"), a.top + x("y2")]], size: parseFloat(cs.fontSize), bg: cs.backgroundColor };
      }));
      const cross = (p, q, a, b) => { const d = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]); return d(p, q, a) * d(p, q, b) < 0 && d(a, b, p) * d(a, b, q) < 0; };
      const bad = [];
      r.forEach((c, i) => r.forEach((o, j) => { if (j > i && hit(c.b, o.b, -2)) bad.push(`boxes ${i} and ${j} touch`); if (j > i && cross(c.lead[0], c.lead[1], o.lead[0], o.lead[1])) bad.push(`leaders ${i} and ${j} cross`); }));
      r.forEach((c, i) => { if (hit(c.b, words)) bad.push(`box ${i} on the words`); if (c.size < 13) bad.push(`box ${i} at ${c.size}px`); if (!/255, 255, 255/.test(c.bg)) bad.push(`box ${i} on ${c.bg}`); });
      check(r.length === 3 && !bad.length, `wait callouts @${w}: legible, ${r.length} boxes apart, leaders uncrossed, 13 px on white${bad.length ? ` (${bad.join("; ")})` : ""}`);
    }
    // Lincoln High's step 2: the 48 picked out and its note on its badge
    {
      const tag = `Lincoln [2] @${w}`;
      await page.evaluate(([x, pad]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0, pad }, "*"), [NOTE, pad]);
      await page.waitForFunction(() => document.querySelector(".cct-callout[data-k=note]"), null, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const r = await page.evaluate((line) => {
        const e = document.querySelector(".cct-map"), m = e.sfGL, mr = e.getBoundingClientRect();
        const data = (id) => { const s = m.getSource(id); const d = s && s._data && (s._data.geojson || s._data); return (d && d.features) || []; };
        const L = m.style.getLayer("rf-line"), B = m.style.getLayer("rf-label");
        const ev = (layer, kind, prop, f) => { try { return layer[kind].get(prop).evaluate({ type: f.geometry.type, properties: f.properties }, {}, null, []); } catch (err) { return null; } };
        const own = data("rf").filter((f) => String(f.properties.l) === line), other = data("rf").filter((f) => String(f.properties.l) !== line && f.properties.r === own[0].properties.r)[0];
        const badge = data("rf-lb").find((f) => String(f.properties.l) === line);
        const c = document.querySelector(".cct-callout[data-k=note]"), a = c && c.getBoundingClientRect(), ln = c && c.querySelector("line");
        const q = badge && m.project(badge.geometry.coordinates);
        return {
          html: c ? c.querySelector("span").innerHTML : "", text: c ? c.textContent : "",
          start: c ? [a.left - mr.left + Number(ln.getAttribute("x1")), a.top - mr.top + Number(ln.getAttribute("y1"))] : null,
          badge: q ? [q.x, q.y] : null, bw: badge ? (badge.properties.by === 0 ? 17 : Math.max(17, 8 + 7 * line.length)) : 0,
          w: own.length ? ev(L, "paint", "line-width", own[0]) : null, w0: own.length ? ev(L, "paint", "line-width", { geometry: own[0].geometry, properties: { ...own[0].properties, l: "__none__" } }) : null,
          icon: badge ? ev(B, "layout", "icon-size", badge) : null,
        };
      }, String(NOTE.calloutLine));
      const lines = String(NOTE.calloutText).split("\n");
      check(lines.length > 1 && r.html.split("<br>").length === lines.length, `${tag}: the note keeps its line break (${JSON.stringify(r.html.slice(0, 80))})`);
      const sx = r.start && r.badge ? Math.abs(r.start[0] - r.badge[0]) : 99, sy = r.start && r.badge ? Math.abs(r.start[1] - r.badge[1]) : 99;
      check(r.badge && sx <= (1.35 * r.bw) / 2 + 4 && sy <= (1.35 * 17) / 2 + 4, `${tag}: its leader starts at the ${NOTE.calloutLine}'s badge (${sx.toFixed(1)}, ${sy.toFixed(1)} px from its middle)`);
      check(r.w && r.w0 && Math.abs(r.w / r.w0 - 1.6) < 0.05 && Math.abs((r.icon || 0) - 1.35) < 0.03, `${tag}: the ${NOTE.calloutLine} picked out (width x${r.w && r.w0 ? (r.w / r.w0).toFixed(2) : "?"}, badge x${r.icon})`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `callout-layout-lincoln-2-${w}.png`) });
    }
    // hovering the tract's 29 picks it out, and leaving it puts it back
    {
      const tag = `hover @${w}`;
      await page.evaluate(([x, pad]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0, pad }, "*"), [STEPS.lines, pad]);
      await page.waitForTimeout(3000);
      const probe = () => page.evaluate(() => {
        const m = document.querySelector(".cct-map").sfGL, L = m.style.getLayer("rf-line"), B = m.style.getLayer("rf-label");
        const d = (id) => { const s = m.getSource(id); const x = s && s._data && (s._data.geojson || s._data); return (x && x.features) || []; };
        const f = d("rf").filter((x) => String(x.properties.l) === "29").sort((a, b) => b.properties.r - a.properties.r)[0], badge = d("rf-lb").find((x) => String(x.properties.l) === "29");
        const ev = (layer, kind, prop, g) => layer[kind].get(prop).evaluate({ type: g.geometry.type, properties: g.properties }, {}, null, []);
        const co = f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)], q = m.project(co), r = m.getContainer().getBoundingClientRect();
        return { at: [r.left + q.x, r.top + q.y], k: ev(L, "paint", "line-width", f) / ev(L, "paint", "line-width", { geometry: f.geometry, properties: { ...f.properties, l: "__none__" } }), icon: badge ? ev(B, "layout", "icon-size", badge) : null };
      });
      const r0 = await probe();
      await page.mouse.move(r0.at[0], r0.at[1]);
      await page.waitForTimeout(600);
      const r1 = await probe();
      await page.mouse.move(5, h / 2);
      await page.waitForTimeout(600);
      const r2 = await probe();
      check(Math.abs(r0.k - 1) < 0.01 && Math.abs(r1.k - 1.6) < 0.05 && Math.abs((r1.icon || 0) - 1.35) < 0.03 && Math.abs(r2.k - 1) < 0.01,
        `${tag}: the 29 widens x${r1.k.toFixed(2)} with its badge x${r1.icon} under the pointer, and goes back to x${r2.k.toFixed(2)} (from x${r0.k.toFixed(2)})`);
    }
    // the all-high-schools step: names and minutes
    {
      const tag = `all schools @${w}`;
      await page.evaluate(([x, pad]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0, pad }, "*"), [PAIR, pad]);
      // until the small map has laid out its labels (slow on a loaded runner), then a beat for the last redraw
      await page.waitForFunction(() => { const e = document.querySelector('[data-pair="school"]'); return !!(e && e.sfGL && e.sfGL.__pairLabels); }, null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1000);
      const r = await page.evaluate(() => {
        const e = document.querySelector('[data-pair="school"]'), m = e && e.sfGL, L = m && m.__pairLabels;
        if (!L) return null;
        const ctx = document.createElement("canvas").getContext("2d"); ctx.font = "bold 10.5px sans-serif";
        // where each bubble is drawn, from the layer's own data (not the layout's record of it)
        const fs = m.getSource("p")._data.features || m.getSource("p")._data.geojson.features;
        const drawn = fs.map((f) => { const q = m.project(f.geometry.coordinates); return { name: f.properties.name, x: q.x, y: q.y, r: f.properties.rad, label: f.properties.label }; });
        return { n: fs.length, labels: L.labels, spread: L.spread, drawn,
          bubbles: L.bubbles.map((b) => ({ ...b, tw: Math.max(0, ...String(b.label).split("\n").map((t) => ctx.measureText(t).width)), th: 10.5 * String(b.label).split("\n").length })) };
      });
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `callout-layout-schools-${w}.png`) });
      if (!r) { check(false, `${tag}: no school labels laid out`); } else {
        const over = [];
        r.labels.forEach((a, i) => r.labels.forEach((b, j) => { if (j > i && hit(a.box, b.box)) over.push(`${a.name} / ${b.name}`); }));
        const out = r.bubbles.filter((b) => b.label && Math.hypot(b.tw / 2, b.th / 2) > b.r).map((b) => `${b.name} r ${b.r.toFixed(1)}`);
        check(r.labels.length === r.n && r.labels.every((l) => l.name) && !over.length, `${tag}: ${r.labels.length} of ${r.n} schools named, none overlapping${over.length ? ` (${over.join("; ")})` : ""}`);
        check(!out.length, `${tag}: every minutes figure inside its bubble${out.length ? ` (not: ${out.join("; ")})` : ""}`);
        // Bryan, on the same step: no overlap. Each bubble's minutes (a box round the figure, centred where the bubble is
        // drawn) must not touch another bubble's minutes, another bubble or any school's name, so no figure is hidden.
        const ctxW = Object.fromEntries(r.bubbles.map((b) => [b.name, b]));
        const tb = r.drawn.filter((d) => d.label).map((d) => { const b = ctxW[d.name]; return { name: d.name, box: [d.x - b.tw / 2, d.y - b.th / 2, d.x + b.tw / 2, d.y + b.th / 2] }; });
        const inCircle = (bx, c) => { const nx = Math.max(bx[0], Math.min(c.x, bx[2])), ny = Math.max(bx[1], Math.min(c.y, bx[3])); return Math.hypot(nx - c.x, ny - c.y) < c.r; };
        const hidden = [];
        tb.forEach((a, i) => {
          tb.forEach((b, j) => { if (j > i && hit(a.box, b.box)) hidden.push(`${a.name} minutes / ${b.name} minutes`); });
          r.drawn.forEach((c) => { if (c.name !== a.name && inCircle(a.box, c)) hidden.push(`${a.name} minutes under ${c.name}'s bubble`); });
          r.labels.forEach((l) => { if (hit(a.box, l.box)) hidden.push(`${a.name} minutes under the name ${l.name}`); });
        });
        check(!hidden.length, `${tag}: every bubble's minutes in the clear${hidden.length ? ` (not: ${hidden.join("; ")})` : ""}`);
        // and no two leaders cross: the names' leaders, and those from a bubble eased off its school back to it
        const sd = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        const crosses = (p, q) => sd(p.slice(0, 2), p.slice(2), q.slice(0, 2)) * sd(p.slice(0, 2), p.slice(2), q.slice(2)) < 0 && sd(q.slice(0, 2), q.slice(2), p.slice(0, 2)) * sd(q.slice(0, 2), q.slice(2), p.slice(2)) < 0;
        const ld = [...r.labels.filter((l) => l.lead), ...(r.spread || []).map((g, i) => ({ name: `eased bubble ${i + 1}`, lead: g }))], xs = [];
        ld.forEach((a, i) => ld.forEach((b, j) => { if (j > i && crosses(a.lead, b.lead)) xs.push(`${a.name} / ${b.name}`); }));
        // nor does a name's leader run across another school's bubble (grazing its 1 px white rim is allowed)
        const acr = [];
        r.labels.filter((l) => l.lead).forEach((l) => r.drawn.forEach((c) => {
          if (c.name === l.name) return;
          const g = l.lead, vx = g[2] - g[0], vy = g[3] - g[1], t = Math.max(0, Math.min(1, ((c.x - g[0]) * vx + (c.y - g[1]) * vy) / (vx * vx + vy * vy || 1)));
          if (Math.hypot(g[0] + vx * t - c.x, g[1] + vy * t - c.y) < c.r - 1) acr.push(`${l.name} across ${c.name}`);
        }));
        check(!acr.length, `${tag}: no name's leader runs across another bubble${acr.length ? ` (${acr.join("; ")})` : ""}`);
        check(!xs.length, `${tag}: no two leaders cross (${ld.length} leaders${xs.length ? `; crossing: ${xs.join("; ")}` : ""})`);
      }
    }
    // District 9's step 3: neighborhoods, the ones with too few students in grey with no figure
    if (w > 760) {
      await page.evaluate(([x, pad]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0, pad }, "*"), [D9AREAS, pad]);
      await page.waitForTimeout(3500);
      const r = await page.evaluate(() => { const m = document.querySelector(".cct-map").sfGL, s = m.getSource("cc"), d = s._data.geojson || s._data; return (d.features || []).map((f) => [f.properties.name, f.properties.label, f.properties.fill]); });
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `callout-layout-d9-schools-${w}.png`) });
      const few = ["Treasure Island", "Golden Gate Park", "Lincoln Park"].map((n) => r.find((x) => x[0] === n));
      check(D9AREAS.by === "hood" && r.length > 30 && few.every((x) => x && !x[1]), `D9 schools by neighborhood @${w}: ${r.length} neighborhoods, too few shown for ${few.map((x) => x ? `${x[0]} "${x[1]}"` : "?").join(", ")}`);
    }
    check(errors.length === 0, `@${w}: no page errors (${errors.join("; ")})`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log("all checks passed");
