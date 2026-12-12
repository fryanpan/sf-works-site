#!/usr/bin/env node
// The standard injury layer (src/map-layers/injuries.js) in a real browser, on each map that draws it: zoomed out a
// heat map and no icons, zoomed in one icon per person and no heat map, and one or the other at every zoom between.
// Bryan, 2026-12-10 (thread k29bdewduktq): "On all injury layers, when you zoom in, switch to showing people."
//
//   node tests/injury-layer-browser-test.mjs [map ...]     SHOTS=<folder> also writes a screenshot of each
//
// Needs Playwright's Chromium.
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const SHOTS = process.env.SHOTS || "";
// Each map: its page module, the address with the injuries on, the function giving its MapLibre map, the layer's id.
const MAPS = {
  comfort: { mod: "transportation-comfort-map", q: "?mode=walk&ctx=inj", map: () => document.getElementById("map")?.sfGL, id: "inj", modes: ["Walking"] },
  biking: { mod: "transportation-comfort-map", q: "?mode=bike&ctx=inj", map: () => document.getElementById("map")?.sfGL, id: "inj", modes: ["Biking"] },
  traffic: { mod: "transportation-side-street-traffic", q: "?inj=1", map: () => document.getElementById("map")?.sfGL, id: "inj" },
  injuries: { mod: "embed-injuries", at: "/embed/injuries/injury-map/", q: "", map: () => document.getElementById("map")?.sfGL, id: "inj" },
  school: { mod: "transportation-school-trips", q: "#city", map: () => document.querySelector("[data-city-map]")?.sfGL, id: "inj",
    prep: () => document.querySelectorAll("[data-heat]").forEach((x) => { if (!x.checked) x.click(); }) },
  // the Street Safety map's own layers, which the shared ones are lifted from
  safety: { mod: "transportation-street-safety", q: "", map: () => [...document.querySelectorAll("*")].find((e) => e.sfGL)?.sfGL, heat: "heat", people: "fan" },
};
const only = process.argv.slice(2);
const files = new Map();
const typeOf = (p) => (p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
const put = (p, body, type) => files.set(p, { body: Buffer.isBuffer(body) ? body : Buffer.from(body), type: type || typeOf(p) });
const server = http.createServer((req, res) => {
  const f = files.get(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": f.type, "cache-control": "no-store" });
  res.end(f.body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
let bad = 0;
const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (const [name, M] of Object.entries(MAPS)) {
    if (only.length && !only.includes(name)) continue;
    const mod = await import(`../src/pages/${M.mod}.mjs`);
    const heat = M.heat || M.id + "-heat", people = M.people || M.id + "-people", at0 = M.at || mod.path + "/";
    put(mod.path + "/", await mod.render(), "text/html; charset=utf-8");
    for (const pg of mod.pages ? await mod.pages() : []) put(pg.path, pg.html ?? pg.body ?? pg.content, typeOf(pg.path));
    for (const p of [...files.keys()]) if (files.get(p).type.startsWith("text/html") && !p.endsWith("/")) files.set(p + "/", files.get(p));
    for (const [w, h] of [[1366, 768], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
      const errors = []; page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}${at0}${M.q}`);
      const ready = `(${M.map})()?.getLayer(${JSON.stringify(people)})`;
      if (M.prep) { await page.waitForFunction(`(${M.map})()?.loaded()`, null, { timeout: 90000 }).catch(() => {}); await page.waitForTimeout(1500); await page.evaluate(M.prep); }
      await page.waitForFunction(ready, null, { timeout: 90000 }).catch(() => {});
      const has = await page.evaluate(`!!${ready}`);
      check(has, `${name} ${w}: the standard injury layer is on the map`);
      if (!has) { console.log(errors.slice(0, 3)); await page.close(); continue; }
      const at = (z) => page.evaluate(`(async () => {
        const map = (${M.map})(), heat = "${heat}", people = "${people}";
        map.jumpTo({ center: [-122.4170, 37.7680], zoom: ${z} });
        await Promise.race([new Promise((r) => { map.once("idle", r); map.triggerRepaint(); }), new Promise((r) => setTimeout(r, 20000))]);
        const s = map.getStyle().layers, H = s.find((l) => l.id === heat), P = s.find((l) => l.id === people), z = map.getZoom();
        const op = (e) => { if (typeof e === "number") return e; const [z0, a, z1, b] = e.slice(3); return z <= z0 ? a : z >= z1 ? b : a + (b - a) * (z - z0) / (z1 - z0); };
        const F = map.queryRenderedFeatures({ layers: [people] });
        return { heat: z < H.maxzoom ? op(H.paint["heatmap-opacity"]) : 0, people: z >= P.minzoom ? op(P.paint["icon-opacity"]) : 0, n: F.length,
          on: map.getLayoutProperty(heat, "visibility") !== "none" && map.getLayoutProperty(people, "visibility") !== "none",
          icons: [...new Set(F.map((f) => f.layer.layout["icon-image"]?.name || String(f.properties.sp)))], drawn: F.every((f) => map.hasImage(f.properties.sp)), u: [...new Set(F.map((f) => f.properties.u))], switchZ: P.minzoom };
      })()`);
      const shot = async (k) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `injury-${name}-${w}-${k}.png`) }); };
      let r = await at(12.6);
      check(r.on && r.heat > 0.5 && r.n === 0, `${name} ${w}: zoomed out, a heat map and no icons (heat ${r.heat}, ${r.n} icons)`);
      await shot("out");
      const Z = r.switchZ;   // where the icons start
      r = await at(15.6);
      check(r.heat === 0 && r.people === 1 && r.n > 0 && r.drawn, `${name} ${w}: zoomed in, an icon a person and no heat map (${r.n} icons: ${r.icons.join(" ")})`);
      if (M.modes) check(r.u.every((u) => M.modes.includes(u)), `${name} ${w}: only ${M.modes.join(", ")} (${r.u})`);
      await shot("in");
      const gaps = [];
      for (let z = Z - 0.5; z <= Z + 0.5; z += 0.1) { r = await at(+z.toFixed(2)); if (Math.max(r.heat, r.people) < 0.5) gaps.push(z.toFixed(2)); }
      check(!gaps.length, `${name} ${w}: heat or icons at every zoom near ${Z.toFixed(1)} (${gaps.join(" ")})`);
      check(!errors.length, `${name} ${w}: no script errors (${errors.slice(0, 2).join("; ")})`);
      await page.close();
    }
  }
} finally { await browser.close(); server.close(); }
if (bad) { console.error(`${bad} failed`); process.exit(1); }
