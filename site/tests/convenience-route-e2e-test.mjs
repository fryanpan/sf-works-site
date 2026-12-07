#!/usr/bin/env node
// The convenience map's tap-to-route, end to end in Chromium, through the dev server's renderer
// (scripts/dev-render.mjs), which is what the board's staging copy runs. Bryan, 2026-12-07, the second time it broke
// there: "I clicked on census tracts. They were not highlighted. I expected to see a highlight and routes appear,
// including the new routing rules". The board shows the dev server in a sandboxed frame with an opaque ("null")
// origin, where every fetch the page makes is cross-origin: without the dev server's
// Access-Control-Allow-Origin the page in a bare sandboxed frame cannot load its data at all.
//
// Two runs (the script runs itself again for the second):
//   - direct: the page at the site's root, as sf-works.org and the dev server's own address serve it;
//   - board: built with SITE_BASE_PATH, served only under that prefix, and opened inside a sandboxed iframe on
//     another origin, as the board's app door shows it.
// Each run opens the deep link ?kind=caltrain&block=0171022002, then clicks block 0303013002 on the map canvas at
// its projected centre, and checks that:
//   (a) the clicked block is the one outlined (the b-sel layer's source holds it) and marked Home;
//   (b) the walk, bike and Muni rows each draw a route with features on the route layers;
//   (c) the panel lists the modes as button rows and opens on the mode that works for the most of the block's
//       people (Bryan, 2026-12-06: "highlight at first the mode that's convenient enough and works for the most
//       people"; the per-trip-type table went the same day: "The 'Trip from here' table is not useful. Remove it");
//   (d) the bike route drawn is the file's most comfortable ride (bike_m), and it is at most 1.25x the shortest ride
//       (Bryan, 2026-12-06: "no more than 25% longer than the direct route");
//   (e) no script or console errors.
// The route files are two blocks from a real build that carries bike_m
// (tests/fixtures/convenience-map-routes-bike-m/), stamped as the page's own build.
//
//   node tests/convenience-route-e2e-test.mjs
//
// Needs Playwright's Chromium (npx playwright install chromium) and the network, for MapLibre and the basemap.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import nodePath from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { chromium } from "playwright";

const SELF = fileURLToPath(import.meta.url);
const HERE = nodePath.dirname(SELF);
const BOARD_BASE = "/workspaces/test-board/apps/test-app";
// the page's core over the full data, in node, for each mode's share of the block's people (convenience-map-test.mjs's way)
const CMC = (() => {
  const step = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(nodePath.join(HERE, "..", "src", "maplibre.mjs"), "utf8"))[1];
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(nodePath.join(HERE, "..", "..", "tools", "travel", "convenience-map-core.js"), "utf8").replace("__STEP__", step), ctx);
  return ctx.window.CMCore(JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "data.json"), "utf8")));
})();

// the first run does the direct page, then runs itself again as the board's copy
if (!process.env.SITE_BASE_PATH && !process.env.CM_E2E_CHILD) {
  const direct = await run("direct", "");
  const child = spawnSync(process.execPath, [SELF], { stdio: "inherit", env: { ...process.env, SITE_BASE_PATH: BOARD_BASE, CM_E2E_CHILD: "1" } });
  process.exit(direct || child.status ? 1 : 0);
} else {
  process.exit(await run("board (base path, sandboxed frame)", (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "")));
}

async function run(label, BASE) {
  const PAGE = "/transportation/convenience-map/";
  const DEEP = 1259, DEEP_GEOID = "0171022002", TAP = 3261, TAP_GEOID = "0303013002";

  // the route files, stamped as the page's build so the page takes them as current
  const FIX = nodePath.join(HERE, "fixtures", "convenience-map-routes-bike-m", "routes");
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "cm-e2e-routes-"));
  for (const f of fs.readdirSync(FIX)) fs.copyFileSync(nodePath.join(FIX, f), nodePath.join(dir, f));
  const V = JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "routes.json"), "utf8")).v;
  fs.writeFileSync(nodePath.join(dir, "version.json"), JSON.stringify({ v: V }));
  process.env.CONVENIENCE_ROUTES_DIR = dir;
  const devRender = await import("../scripts/dev-render.mjs");

  // the site, every header as the renderer gives it
  const site = http.createServer(async (req, res) => {
    const r = await devRender.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(r.status, h);
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
  const SITE = `http://127.0.0.1:${site.address().port}${BASE}${PAGE}`;
  const board = !!BASE;
  // the board's door: the page in a sandboxed frame (no allow-same-origin) on another origin
  const host = http.createServer((req, res) => {
    const src = SITE + "?kind=caltrain&block=" + DEEP_GEOID;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(
      `<!doctype html><body style="margin:0"><iframe id="app" sandbox="allow-scripts allow-popups allow-forms allow-downloads" src="${src}" style="border:0;width:1366px;height:768px;display:block"></iframe></body>`);
  });
  await new Promise((ok) => host.listen(0, "127.0.0.1", ok));

  let failures = 0, passes = 0;
  const check = (ok, what) => { if (ok) passes++; else { failures++; console.log(`  FAIL ${label}: ${what}`); } };

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // the basemap's Google tiles refuse a local or sandboxed referrer and the map falls back on its own; nothing else
    page.on("console", (m) => { if (m.type() === "error" && !/googleapis|status of 403/.test(m.text() + (m.location().url || ""))) errors.push(m.text()); });
    const refused = [];
    // the site's own files (a basemap tile cancelled by a zoom is not a refusal)
    page.on("requestfailed", (r) => { if (r.url().startsWith("http://127.0.0.1:")) refused.push(r.url().replace(/^.*\/convenience-map\//, "") + " " + (r.failure() || {}).errorText); });

    if (board) await page.goto(`http://127.0.0.1:${host.address().port}/`, { waitUntil: "load" });
    else await page.goto(SITE + "?kind=caltrain&block=" + DEEP_GEOID, { waitUntil: "load" });
    const fr = board ? await (await page.waitForSelector("#app")).contentFrame() : page.mainFrame();
    const loaded = await fr.waitForFunction(() => { const m = document.getElementById("map"); return m && m.sfGL && m.sfGL.sfLoaded && window.__cmMap; }, null, { timeout: 120000 }).then(() => true, () => false);
    check(loaded, `the map loads (${refused.slice(0, 3).join("; ") || errors.slice(0, 2).join("; ")})`);
    if (!loaded) throw new Error("skip");

    const routeIn = (geoid) => fr.waitForFunction((g) => { const t = document.getElementById("panel").innerText; return t.includes(g) && /\bmin\b/.test(t) && !/Loading/.test(t); }, geoid, { timeout: 20000 }).catch(() => {});
    const idle = () => fr.evaluate(() => new Promise((ok) => { const m = window.__cmMap; if (m.loaded()) ok(); else m.once("idle", ok); }));
    const settle = async () => { await page.waitForTimeout(700); await idle(); };
    // the map's state: the outlined block, the rendered route and Home features, the drawn route lines' length
    const state = () => fr.evaluate(async () => {
      const m = window.__cmMap;
      const n = (ls) => { const ids = ls.flatMap((l) => [l, l + "-b"]).filter((l) => m.getLayer(l)); return ids.length ? m.queryRenderedFeatures({ layers: ids }).length : 0; };
      const sel = await m.getSource("bsel").getData();
      // the route on show (the page keeps the current features in "rtl" as well as the cross-fading copy)
      const fc = await m.getSource("rtl").getData();
      const R = 20902231, rad = Math.PI / 180;   // feet
      const len = (c) => { let s = 0; for (let k = 1; k < c.length; k++) { const [a, b] = [c[k - 1], c[k]], la = (a[1] + b[1]) / 2 * rad; s += Math.hypot((b[0] - a[0]) * rad * Math.cos(la), (b[1] - a[1]) * rad) * R; } return s; };
      // the drawn trip's own line: ridden ("go") and walked pieces, not the grey shortest route or the gaps
      const ft = fc.features.filter((f) => f.geometry.type === "LineString" && (f.properties.t === "go" || f.properties.t === "walk")).reduce((s, f) => s + len(f.geometry.coordinates), 0);
      return { sel: sel.features.filter((f) => f.geometry.type !== "Point").map((f) => f.properties.i), home: n(["rt-home"]), route: n(["rt-line", "rt-walk", "rt-alt", "rt-gap"]), lineFt: ft,
        rows: [...document.querySelectorAll("#panel tr[data-rm]")].map((t) => ({ m: t.dataset.rm, role: t.getAttribute("role"), on: t.classList.contains("rt") })),
        panel: document.getElementById("panel").innerText.replace(/\s+/g, " ").slice(0, 120), url: location.search };
    });

    // -- the deep link ---------------------------------------------------------------------------------------
    await routeIn(DEEP_GEOID); await settle();
    let s = await state();
    check(s.sel.length === 1 && s.sel[0] === DEEP, `the deep link's block ${DEEP_GEOID} is outlined (b-sel holds ${JSON.stringify(s.sel)})`);
    check(s.home > 0, `the deep link's block is marked Home`);
    check(!/didn't load|updated since/.test(s.panel), `the deep link's route loads (${s.panel})`);
    check(s.route > 0, `the deep link draws its route (${s.route} route features)`);
    check(s.rows.some((r) => /^bike/.test(r.m) && r.on) && s.lineFt > 0, `the deep link's Caltrain trip opens on the bike route and draws it (${JSON.stringify(s.rows)})`);

    // -- a click on another block, at its projected centre ----------------------------------------------------
    let KIND = "grocery";
    await fr.selectOption("#kind", KIND);
    await settle();
    const pt = await fr.evaluate(async (i) => {
      const m = window.__cmMap;
      m.jumpTo({ center: [-122.44, 37.76], zoom: 11.5 }); await new Promise((ok) => m.once("idle", ok));
      const f = m.querySourceFeatures("b", { filter: ["==", ["get", "i"], i] })[0];
      if (!f) return null;
      const ring = f.geometry.type === "Polygon" ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
      let x = 0, y = 0; ring.forEach((p) => { x += p[0]; y += p[1]; }); x /= ring.length; y /= ring.length;
      m.jumpTo({ center: [x, y], zoom: 16 }); await new Promise((ok) => m.once("idle", ok));
      const r = m.getCanvas().getBoundingClientRect(), p = m.project([x, y]);
      return { x: r.left + p.x, y: r.top + p.y, hit: document.elementFromPoint(r.left + p.x, r.top + p.y) === m.getCanvas() };
    }, TAP);
    check(pt && pt.hit, `block ${TAP_GEOID}'s centre is on the map canvas, uncovered (${JSON.stringify(pt)})`);
    if (pt) {
      // in the frame the page's pixels are the frame's; the frame sits at the page's top left
      const off = board ? await page.$eval("#app", (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top }; }) : { x: 0, y: 0 };
      await page.mouse.click(off.x + pt.x, off.y + pt.y);
      await routeIn(TAP_GEOID); await settle();
      s = await state();
      check(s.sel.length === 1 && s.sel[0] === TAP, `(a) the clicked block ${TAP_GEOID} is outlined (b-sel holds ${JSON.stringify(s.sel)})`);
      check(s.home > 0, `(a) the clicked block is marked Home`);
      // plain at city zoom: a light wash, a white halo and a dark outline of at least 2.5 px, each on exactly the
      // picked block (Bryan, 2026-12-07: "I expected to see a highlight")
      const hl = await fr.evaluate(async () => {
        const m = window.__cmMap;
        m.jumpTo({ center: [-122.44, 37.76], zoom: 11.5 }); await new Promise((ok) => m.once("idle", ok));
        const on = (id) => (m.getLayer(id) ? [...new Set(m.queryRenderedFeatures({ layers: [id] }).map((f) => f.properties.i))] : null);
        const w = (id) => (m.getLayer(id) ? m.getPaintProperty(id, "line-width") : null);
        return { line: on("b-sel"), halo: on("b-sel-halo"), fill: on("b-sel-fill"), w: w("b-sel"), hw: w("b-sel-halo"),
          fo: m.getLayer("b-sel-fill") ? m.getPaintProperty("b-sel-fill", "fill-opacity") : null,
          ring: on("b-sel-ring"), rr: m.getLayer("b-sel-ring") ? m.getPaintProperty("b-sel-ring", "circle-radius") : null };
      });
      check(JSON.stringify(hl.line) === JSON.stringify([TAP]) && typeof hl.w === "number" && hl.w >= 2.5, `(a) at city zoom the outline is on exactly the clicked block, at least 2.5 px (${JSON.stringify(hl)})`);
      check(JSON.stringify(hl.halo) === JSON.stringify([TAP]) && hl.hw > hl.w, `(a) a white halo wider than the outline sits under it on the clicked block (${JSON.stringify(hl)})`);
      // a block is a few pixels across at city zoom and the Home marker sits on it, so a ring circles it too
      check(JSON.stringify(hl.ring) === JSON.stringify([TAP]) && hl.rr >= 12, `(a) at city zoom a ring at least 12 px across circles the clicked block (${JSON.stringify(hl.ring)}, radius ${hl.rr})`);
      check(JSON.stringify(hl.fill) === JSON.stringify([TAP]) && hl.fo > 0 && hl.fo <= 0.4, `(a) a light wash on the clicked block leaves its colour showing (fill opacity ${hl.fo})`);
      check(new URLSearchParams(s.url).get("block") === TAP_GEOID, `the address names the clicked block (${s.url})`);
      check(!/didn't load|updated since/.test(s.panel), `the clicked block's route loads (${s.panel})`);
      check(s.route > 0, `the clicked block draws its route on opening`);
      // a trip type whose panel offers walk, bike and Muni rows (a Muni trip slower than walking has no row)
      const file0 = unpack(JSON.parse(fs.readFileSync(nodePath.join(FIX, TAP + ".json"), "utf8")));
      for (const k of await fr.$$eval("#kind option", (o) => o.map((x) => x.value))) {
        if (!file0[k] || !file0[k].bike_m || !file0[k].transit) continue;
        await fr.selectOption("#kind", k); await routeIn(TAP_GEOID); await settle();
        const r = (await state()).rows.map((x) => x.m);
        if (r.includes("transit") && r.some((m) => /^walk/.test(m)) && r.some((m) => /^bike/.test(m))) { KIND = k; break; }
      }
      s = await state();

      // (c) mode rows as buttons, the opened one the mode for the most people
      const modes = s.rows.map((r) => r.m);
      check(s.rows.length >= 3 && s.rows.every((r) => r.role === "button"), `(c) the panel lists the modes as button rows (${modes.join(", ")})`);
      const best = ["transit", "walk_c", "bike_c"].map((m) => [m, CMC.shareOf(TAP, KIND, m) || 0]);
      const on = s.rows.filter((r) => r.on).map((r) => r.m);
      check(on.length === 1, `(c) one row opens first (${on.join(", ")})`);
      {
        const top = Math.max(...best.filter(([m]) => modes.includes(m)).map(([, v]) => v));
        check(best.some(([m, v]) => m === on[0] && v === top), `(c) ${on[0]} opens first, the mode for the most people (${best.map((b) => b.join(" ")).join(", ")})`);
      }

      // (b) walk, bike and Muni each draw
      for (const want of [/^walk/, /^bike/, /^transit$/]) {
        const m = modes.find((x) => want.test(x));
        check(m, `(b) the panel offers a ${want.source.replace(/[\^$]/g, "")} row (${modes.join(", ")})`);
        if (!m) continue;
        await fr.click(`#panel tr[data-rm="${m}"]`);
        await settle();
        const t = await state();
        check(t.rows.some((r) => r.m === m && r.on), `(b) clicking ${m} marks its row as drawn`);
        check(t.route > 0 && t.lineFt > 0, `(b) ${KIND}: ${m} draws a route (${t.route} features, ${Math.round(t.lineFt)} ft)`);
        if (m === "bike_c") s = t;
      }

      // (d) the ride drawn is the file's bike_m, at most 1.25x the shortest ride
      const file = file0[KIND];
      const bm = typeof file.bike_m === "string" ? file[file.bike_m] : file.bike_m;
      const lenOf = (r) => r.l.reduce((a, seg) => a + lineFt(seg.slice(1)), 0);
      const shortest = lenOf(file.bike), most = lenOf(bm);
      check(most <= 1.25 * shortest + 1, `(d) the file's most comfortable ride is within 25% of the shortest (${Math.round(most)} ft vs ${Math.round(shortest)} ft)`);
      // the drawn line drops the "gap" pieces (seg[0] === 2), as does this sum of the drawn features
      const drawnWant = bm.l.filter((seg) => seg[0] !== 2).reduce((a, seg) => a + lineFt(seg.slice(1)), 0);
      check(Math.abs(s.lineFt - drawnWant) <= 0.01 * drawnWant + 5, `(d) ${KIND}: the bike route drawn is the most comfortable ride (${Math.round(s.lineFt)} ft drawn, bike_m ${Math.round(drawnWant)} ft)`);
      check(s.lineFt > 0 && s.lineFt <= 1.25 * shortest + 5, `(d) ${KIND}: the bike route drawn is within 25% of the shortest ride (${Math.round(s.lineFt)} ft vs ${Math.round(shortest)} ft)`);
    }
    // -- BART, zoomed in, nothing picked (Bryan, 2026-12-07: "When I zoom in to BART, there should be no right panel
    // at first?", and "No routes showing up and if I'm in a census tract and select a travel mode, the right panel
    // goes blank?": a hovered block's preview offered mode rows that blanked when the pointer went to them) -------
    {
      const BART = SITE + "?kind=bart&lat=37.74292&lng=-122.44422&z=13.05";
      let f2 = fr;
      if (board) { await page.$eval("#app", (e, u) => { e.src = u; }, BART); await page.waitForTimeout(500); f2 = await (await page.waitForSelector("#app")).contentFrame(); }
      else await page.goto(BART, { waitUntil: "load" });
      const ok = await f2.waitForFunction(() => { const m = document.getElementById("map"); return m && m.sfGL && m.sfGL.sfLoaded && window.__cmMap; }, null, { timeout: 120000 }).then(() => true, () => false);
      check(ok, "BART: the map loads");
      if (ok) {
        await page.waitForTimeout(800);
        const off2 = board ? await page.$eval("#app", (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top }; }) : { x: 0, y: 0 };
        const look = () => f2.evaluate(async () => {
          const m = window.__cmMap, p = document.getElementById("panel");
          return { hidden: getComputedStyle(p).display === "none", text: p.innerText.replace(/\s+/g, " ").slice(0, 100), mapW: Math.round(m.getCanvas().getBoundingClientRect().width),
            boxW: Math.round(document.getElementById("map").getBoundingClientRect().width), rt: (await m.getSource("rtl").getData()).features.length,
            rows: [...p.querySelectorAll("tr[data-rm]")].map((t) => t.dataset.rm) };
        });
        let v = await look();
        const w0 = v.mapW;
        check(v.hidden, `BART: with no block picked there is no right panel (${v.text})`);
        check(Math.abs(v.mapW - v.boxW) <= 2, `BART: the map's canvas fills its wider box (${v.mapW} of ${v.boxW} px)`);
        const bp = await f2.evaluate(async (i) => {
          const m = window.__cmMap;
          const f = m.querySourceFeatures("b", { filter: ["==", ["get", "i"], i] })[0];
          if (!f) { m.jumpTo({ center: [-122.44, 37.76], zoom: 11.5 }); await new Promise((ok) => m.once("idle", ok)); }
          const g = (f || m.querySourceFeatures("b", { filter: ["==", ["get", "i"], i] })[0]); if (!g) return null;
          const ring = g.geometry.type === "Polygon" ? g.geometry.coordinates[0] : g.geometry.coordinates[0][0];
          let x = 0, y = 0; ring.forEach((p) => { x += p[0]; y += p[1]; }); x /= ring.length; y /= ring.length;
          m.jumpTo({ center: [x, y], zoom: 15 }); await new Promise((ok) => m.once("idle", ok));
          const r = m.getCanvas().getBoundingClientRect(), p = m.project([x, y]);
          return { x: r.left + p.x, y: r.top + p.y };
        }, TAP);
        check(bp, `BART: block ${TAP_GEOID} is on the map`);
        if (bp) {
          // a hover, then the pointer over to the controls: still no panel, nothing half-shown
          await page.mouse.move(off2.x + bp.x, off2.y + bp.y, { steps: 4 }); await page.waitForTimeout(400);
          v = await look();
          check(v.hidden, `BART: hovering a block does not open the panel (${v.text})`);
          await page.mouse.click(off2.x + bp.x, off2.y + bp.y);
          await f2.waitForFunction((g) => document.getElementById("panel").innerText.includes(g) && !/Loading/.test(document.getElementById("panel").innerText), TAP_GEOID, { timeout: 20000 }).catch(() => {});
          await page.waitForTimeout(900);
          v = await look();
          check(!v.hidden && v.text.includes(TAP_GEOID), `BART: a click opens the panel on the block (${v.text})`);
          check(v.mapW < w0 && Math.abs(v.mapW - v.boxW) <= 2, `BART: the map gives the panel its width and resizes (${w0} to ${v.mapW} px, box ${v.boxW})`);
          check(v.rt > 0, `BART: the clicked block's route draws (${v.rt} features)`);
          for (const m of v.rows) {
            await f2.click(`#panel tr[data-rm="${m}"]`); await page.waitForTimeout(700);
            const t = await look();
            check(!t.hidden && t.text.includes(TAP_GEOID) && t.rt > 0, `BART: the ${m} row keeps the panel filled and draws (${t.text.slice(0, 60)}; ${t.rt} features)`);
          }
          const boxes = f2.locator("#modes-w input[type=checkbox], #car-w input[type=checkbox]");
          const nbx = await boxes.count();
          check(nbx >= 3, `BART: the mode checkboxes and car switch are there (${nbx})`);
          for (let k = 0; k < nbx; k++) {
            const bx = boxes.nth(k), lab = await bx.evaluate((e) => (e.closest("label") || e.parentNode).innerText.trim());
            for (const pass of ["off", "back"]) {
              await bx.click({ force: true }); await page.waitForTimeout(700);
              const t = await look();
              check(!t.hidden && t.text.includes(TAP_GEOID) && t.rt > 0, `BART: ${lab} ${pass} keeps the panel filled and a route drawn (${t.text.slice(0, 60)}; ${t.rt} features)`);
            }
          }
          await f2.click("#home"); await page.waitForTimeout(900);
          v = await look();
          check(v.hidden, `BART: Back to citywide hides the panel again`);
        }
      }
    }
    if (board) await page.screenshot({ path: nodePath.join(os.tmpdir(), "cm-e2e-board.png") });
    check(!errors.length, `(e) no script or console errors (${errors.slice(0, 3).join("; ")})`);
    check(!refused.length, `no request refused (${refused.slice(0, 3).join("; ")})`);
    await page.close();
  } catch (e) {
    if (e.message !== "skip") { failures++; console.log(`  FAIL ${label}: ${e.message.split("\n")[0]}`); }
  } finally {
    await browser.close();
    site.close(); host.close();
  }
  console.log(`${label}: ${passes} passed, ${failures} failed`);
  return failures ? 1 : 0;
}

// a packed route file's number strings (tools/travel/convenience-routes-pack.py), decoded as the page does
function unpackStr(s) {
  const v = []; let i = 1;
  while (i < s.length) {
    let res = 0, mul = 1, c;
    do { c = s.charCodeAt(i++) - 63; res += (c % 32) * mul; mul *= 32; } while (c >= 32);
    const d = res % 2 ? -(res + 1) / 2 : res / 2, k = v.length;
    v.push(d + (k >= 2 ? v[k - 2] : 0));
  }
  return v.map((x) => x / 1e5);
}
function unpack(o) {
  if (typeof o === "string") return o.charAt(0) === "~" ? unpackStr(o) : o;
  if (Array.isArray(o)) return o.map(unpack);
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, unpack(v)]));
  return o;
}
// feet along a flat [lon, lat, lon, lat, ...] line
function lineFt(c) {
  const R = 20902231, rad = Math.PI / 180; let s = 0;
  for (let k = 2; k + 1 < c.length; k += 2) { const la = (c[k - 1] + c[k + 1]) / 2 * rad; s += Math.hypot((c[k] - c[k - 2]) * rad * Math.cos(la), (c[k + 1] - c[k - 1]) * rad) * R; }
  return s;
}
