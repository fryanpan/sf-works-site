// The picked street on the Street Roles map: its name reads on its thick line at every zoom, or just above a line too short for it, and the map keeps drawing
// above the card when the card scrolls. A scrolling card once left a grey block there that only the pixels showed.
//
// Run: node tests/street-roles-picked-browser-test.mjs [--shots DIR]. Needs Playwright's Chromium and the network.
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
// where a street's block starts, from the page's own data
const ST = JSON.parse(fs.readFileSync(new URL("../data/street-roles/streets.json", import.meta.url), "utf8"));
const start = (cnn) => { let x = 0, y = 0, k = 0; const i = ST.blocks.cnn.indexOf(cnn); for (let r = 0; r <= i; r++) for (let p = 0; p < ST.lines.n[r]; p++, k += 2) { x += ST.lines.d[k]; y += ST.lines.d[k + 1]; } return [y / 1e5, x / 1e5]; };
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : "";
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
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
      const f = m.queryRenderedFeatures([x, y], { layers: ["sr-name", "sr-name-short"] }); if (f.length) { spots++; f.forEach((n) => { names.add(n.properties.n); ids.add(n.layer.id); }); }
    }
    return { z, top, names: [...names], ids: [...ids], spots };
  });
  for (const [cnn, name, lat, lng] of [["8020000", "Lake St", 37.7862, -122.472], ["10170000", "Page St", 37.7722, -122.44], ["19563000", "Moraga Ave"]]) for (const z of ["", 13, 13.6, 14, 15, 16]) {
    const [y, x] = lat ? [lat, lng] : start(cnn); await open("?sel=" + cnn + (z ? `&lat=${y}&lng=${x}&z=${z}` : ""));
    const n = await named(); if (shots) await page.screenshot({ path: `${shots}/${name.slice(0, 4)}-${z || "open"}-${w}.png` });
    check(n.names.join() === name && n.ids.length === 1 && n.spots >= 5 && n.top === "sr-name", `${w}: ${name} is named by its line, one way only, at zoom ${n.z} (${JSON.stringify(n)})`);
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
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "all passed");
process.exit(fail ? 1 : 0);
