// The picked street on the Street Roles map: every named through street, and every other named street of half a mile or
// more, has its name written on it, clear of everything
// over the map, at the opening zoom and at 12 to 16, on a laptop and a phone. A street drawn as two sides once had no
// name at most of them. And the map keeps drawing above the card when the card scrolls: a scrolling card once left a
// grey block there that only the pixels showed.
//
// Run: node tests/street-roles-picked-browser-test.mjs [--shots DIR] [--all: every named street]. Needs Playwright's Chromium and the network.
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";
const roles = await import("../src/pages/transportation-street-roles.mjs");
const files = new Map([[roles.path + "/", await roles.render()]]);
for (const p of roles.pages()) files.set(p.path, p.html);
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p);
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : "text/html; charset=utf-8");
  r.end(body ?? "");
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
// every stretch the names are checked on, and the middle of the block nearest its middle
const { STRETCHES, S, B, roleOf } = await import("./lib/street-roles-data.mjs"), mid = []; { let k = 0, x = 0, y = 0; for (const n of S.lines.n) { const l = []; for (let j = 0; j < n; j++, k += 2) l.push([(x += S.lines.d[k]) / 1e5, (y += S.lines.d[k + 1]) / 1e5]); mid.push(l[l.length >> 1]); } }
const NAMED = STRETCHES.filter((s) => B.name[s[0]] && (roleOf[s[0]] === "through" || process.argv.includes("--all") || s.reduce((t, j) => t + B.ft[j] / (S.half[j] === "1" ? 2 : 1), 0) >= 2640)).map((s) => { const c = [0, 1].map((d) => s.reduce((t, j) => t + mid[j][d], 0) / s.length), far = (j) => Math.hypot(mid[j][0] - c[0], mid[j][1] - c[1]); const j = s.reduce((a, b) => (far(b) < far(a) ? b : a)); return [B.cnn[j], B.name[j], ...mid[j]]; });
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : "";
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const url = `http://127.0.0.1:${server.address().port}${roles.path}/`;
  // open a link, and wait for the streets and the basemap under them
  const open = async (q) => {
    await page.goto(url + q);
    await page.waitForFunction(() => { const m = document.getElementById("sr-map").sfGL; return customElements.get("wa-switch") && m && m.getLayer && m.getLayer("sr-line") && Object.keys(m.getStyle().sources).some((k) => !/^sr/.test(k)) && m.isStyleLoaded(); }, null, { timeout: 90000 });
    await page.waitForTimeout(2500);
  };
  // The names drawn over the picked line where nothing covers the map, and whether they're above every other label.
  const named = () => page.evaluate(() => {
    const el = document.getElementById("sr-map"), m = el.sfGL, g = el.getBoundingClientRect(), z = m.getZoom().toFixed(1), top = m.getStyle().layers.at(-1).id;
    if (!m.getLayer("sr-name")) return { z, top, names: [], ids: [], spots: 0 };
    const names = new Set(), ids = new Set(); let spots = 0;
    for (let x = 4; x < g.width; x += 8) for (let y = 4; y < g.height; y += 8) {
      if (document.elementFromPoint(g.left + x, g.top + y) !== m.getCanvas()) continue;
      const f = m.queryRenderedFeatures([x, y], { layers: ["sr-name"] }); if (f.length) { spots++; f.forEach((n) => { names.add(n.properties.n); ids.add(n.layer.id); }); }
    }
    return { z, top, names: [...names], ids: [...ids], spots };
  });
  await open("");
  const got = await page.evaluate(async (all) => {
    const el = document.getElementById("sr-map"), m = el.sfGL, z0 = m.getZoom(), c0 = m.getCenter(), out = [], frame = () => new Promise((f) => requestAnimationFrame(f));
    // only the picked street and its name need to draw
    m.getStyle().layers.forEach((l) => { if (!/^sr-(sel|name)/.test(l.id)) m.setLayoutProperty(l.id, "visibility", "none"); });
    for (const [cnn, name, lng, lat] of all) {
      el.srPick(cnn);
      for (const z of [0, 12, 13, 14, 15, 16]) {
        m.jumpTo(z ? { center: [lng, lat], zoom: z } : { center: c0, zoom: z0 });
        window.scrollTo(0, 0);
        const g = el.getBoundingClientRect(), want = document.querySelector(".sr-card h3").textContent.replace(/, \w+bound$/, "");
        const free = (x, y) => document.elementFromPoint(g.left + x, g.top + y) === m.getCanvas();
        let clear = 0, drawn = [], t = performance.now();
        // drawn: the name's own box on screen, its middle and both ends with nothing over them
        do {
          await frame();
          drawn = m.queryRenderedFeatures({ layers: ["sr-name"] });
          clear = drawn.filter((f) => { const p = m.project(f.geometry.coordinates), a = f.properties.a * Math.PI / 180, w = f.properties.n.length * 3.6; return f.properties.n === want && [-1, 0, 1].every((k) => free(p.x + k * w * Math.cos(a), p.y + k * w * Math.sin(a))); }).length;
        } while (!clear && performance.now() - t < 2500);
        if (!clear) out.push([name, cnn, z || "opening", drawn.length].join(" "));
      }
    }
    return { out, top: m.getStyle().layers.at(-1).id };
  }, NAMED);
  check(NAMED.length > 200 && !got.out.length && got.top === "sr-name", `${w}: all ${NAMED.length} stretches of named streets have their name at six zooms (${got.out.length} missing: ${got.out.slice(0, 12).join("; ")}; top layer ${got.top})`);
  // and in pixels, on the streets a review found bare
  for (const n of ["GEARY BLVD", "VAN NESS AVE", "19TH AVE", "DOLORES ST", "SUNSET BLVD", "PARK PRESIDIO BLVD"]) for (const z of ["", 13, 14, 15]) {
    const [cnn,, x, y] = NAMED.find((t) => t[1] === n); await open("?sel=" + cnn + (z ? `&lat=${y}&lng=${x}&z=${z}` : ""));
    const f = await named(); if (shots) await page.screenshot({ path: `${shots}/${n.slice(0, 5).trim()}-${z || "open"}-${w}.png` });
    check(f.names.length === 1 && f.spots >= 5 && f.top === "sr-name", `${w}: ${n} is named at zoom ${f.z} (${JSON.stringify(f)})`);
  }
  await page.click(".sr-x"); await page.waitForTimeout(800);
  const gone = await named(); check(!gone.spots, `${w}: the name goes when the card closes (${gone.spots})`);

  // The map's own empty background, #f4f6f8, in the screenshot. Any 40 px square of nothing else is a hole in the map.
  await open("?sel=3566000&lat=37.7815&lng=-122.476&z=13.6");
  await page.click(".sr-card [data-role=local]");
  await page.waitForFunction(() => { const r = document.querySelector(".sr-result"); return r && !document.querySelector(".busy"); }, null, { timeout: 60000 });
  await page.click(".sr-more summary"); await page.waitForTimeout(1500);
  const png = await page.screenshot(shots ? { path: `${shots}/scrolled-${w}.png` } : {});
  const holes = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "image/png" })), cv = new OffscreenCanvas(img.width, img.height), c = cv.getContext("2d"); c.drawImage(img, 0, 0);
    const el = document.getElementById("sr-map"), g = el.getBoundingClientRect(), canvas = el.sfGL.getCanvas(), out = []; let looked = 0;
    for (let x = Math.ceil(g.left); x + 40 <= Math.min(g.right, img.width); x += 40) for (let y = Math.max(0, Math.ceil(g.top)); y + 40 <= Math.min(g.bottom, img.height); y += 40) {
      if (![[1, 1], [39, 1], [1, 39], [39, 39], [20, 20]].every(([a, b]) => document.elementFromPoint(x + a, y + b) === canvas)) continue;
      looked++; const d = c.getImageData(x, y, 40, 40).data; let flat = true;
      for (let i = 0; flat && i < d.length; i += 4) flat = d[i] === 0xf4 && d[i + 1] === 0xf6 && d[i + 2] === 0xf8;
      if (flat) out.push([x, y]);
    }
    return { looked, out };
  }, png.toString("base64"));
  check(holes.looked >= 20 && !holes.out.length, `${w}: the map is drawn all round the open card (${holes.out.length} of ${holes.looked} squares empty${holes.out.length ? ", first at " + holes.out[0] : ""})`);
  check(!errors.length, `${w}: no script errors ${errors.slice(0, 3).join("; ")}`);
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "all passed");
process.exit(fail ? 1 : 0);
