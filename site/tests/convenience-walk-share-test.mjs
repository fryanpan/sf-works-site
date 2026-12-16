#!/usr/bin/env node
// The convenience map's walk panel says what a walk counts for, under the rule that walks count by time alone (Bryan,
// 2026-12-08: "I think we were overreaching by using walking comfort scores to remove convenient routes"). It first
// answered his question on block 0107011004's hardware trip with Walk checked (2026-12-07: "How come 90% are free to
// not drive, but the mode chosen is walking and there's a crossing where only 56% are comfortable? What does that
// mean?"), so no walking comfort share may come back beside a walk that counts for everyone.
//
// Checks, on the deep link ?district=3&modes=walk&block=0107011004 for two trips whose route file, from before that
// rule, has no comfortable walk (hardware) and has one 800 ft longer than the shortest (clinic):
//   (a) the map draws the shortest walk, the one the panel's minutes time;
//   (b) the panel names no least comfortable spot, and the map marks none;
//   (c) the walk counts by its time alone, and the tapped walk row's "<ratio>× the drive = N% competitive" gives that score;
//   (d) no other percentage shows in the route notes.
//
//   node tests/convenience-walk-share-test.mjs [screenshot.png]
//
// Needs Playwright's Chromium and the network, for MapLibre and the basemap.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { chromium } from "playwright";

const HERE = nodePath.dirname(fileURLToPath(import.meta.url));
const BLOCK = 164, GEOID = "0107011004", TRIPS = ["hardware", "clinic"];
const CMC = (() => {
  const step = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(nodePath.join(HERE, "..", "src", "maplibre.mjs"), "utf8"))[1];
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(nodePath.join(HERE, "..", "..", "tools", "travel", "convenience-map-core.js"), "utf8").replace("__STEP__", step), ctx);
  return ctx.window.CMCore(JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "data.json"), "utf8")));
})();

const FIX = nodePath.join(HERE, "fixtures", "convenience-map-routes-bike-m", "routes");
const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "cm-walk-share-"));
for (const f of fs.readdirSync(FIX)) fs.copyFileSync(nodePath.join(FIX, f), nodePath.join(dir, f));
const V = JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "routes.json"), "utf8")).v;
fs.writeFileSync(nodePath.join(dir, "version.json"), JSON.stringify({ v: V }));
process.env.CONVENIENCE_ROUTES_DIR = dir;
const devRender = await import("../scripts/dev-render.mjs");
const site = http.createServer(async (req, res) => {
  const r = await devRender.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h);
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => site.listen(0, "127.0.0.1", ok));
const urlFor = (kind) => `http://127.0.0.1:${site.address().port}/transportation/convenience-map/?district=3&modes=walk&kind=${kind}&block=${GEOID}`;

const files = unpack(JSON.parse(fs.readFileSync(nodePath.join(FIX, BLOCK + ".json"), "utf8")));
let failures = 0, passes = 0;
const check = (ok, what) => { if (ok) { passes++; console.log("  ok " + what); } else { failures++; console.log("  FAIL " + what); } };

const browser = await chromium.launch();
try {
  for (const KIND of TRIPS) {
  const file = files[KIND];
  console.log(KIND);
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(urlFor(KIND), { waitUntil: "load" });
  await page.waitForFunction(() => { const m = document.getElementById("map"); return m && m.sfGL && m.sfGL.sfLoaded && window.__cmMap; }, null, { timeout: 120000 });
  await page.waitForFunction(() => { const t = document.getElementById("panel").innerText; return /\bmin\b/.test(t) && !/Loading/.test(t) && document.querySelector("#panel tr.rt"); }, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const s = await page.evaluate(async () => {
    const fc = await window.__cmMap.getSource("rtl").getData();
    const R = 20902231, rad = Math.PI / 180;
    const len = (c) => { let t = 0; for (let k = 1; k < c.length; k++) { const [a, b] = [c[k - 1], c[k]], la = (a[1] + b[1]) / 2 * rad; t += Math.hypot((b[0] - a[0]) * rad * Math.cos(la), (b[1] - a[1]) * rad) * R; } return t; };
    return {
      ft: fc.features.filter((f) => f.geometry.type === "LineString" && (f.properties.t === "go" || f.properties.t === "walk")).reduce((a, f) => a + len(f.geometry.coordinates), 0),
      spot: fc.features.filter((f) => /^worst/.test(f.properties.t)).length,
      on: [...document.querySelectorAll("#panel tr.rt")].map((t) => t.dataset.rm),
      sub: document.getElementById("sub").innerText,
      notes: [...document.querySelectorAll("#panel p.route")].map((p) => p.innerText.replace(/\s+/g, " ").trim()),
    };
  });
  console.log("  subtitle: " + s.sub);
  s.notes.forEach((n) => console.log("  note: " + n));

  const fileFt = (r) => r.l.filter((seg) => seg[0] !== 2).reduce((a, seg) => a + lineFt(seg.slice(1)), 0);
  check(s.on[0] === "walk_c", `(a) the walk row is the one drawn (${s.on.join(", ")})`);
  check(Math.abs(s.ft - fileFt(file.walk)) <= 0.01 * fileFt(file.walk) + 5, `(a) the walk drawn is the shortest (${Math.round(s.ft)} ft drawn, shortest ${Math.round(fileFt(file.walk))} ft${file.walk_c ? `, the file's comfortable walk ${Math.round(fileFt(file.walk_c))} ft` : ""})`);
  check(!s.spot && !s.notes.some((n) => /comfortable/i.test(n)), `(b) no comfort spot is marked or named on a walk (${s.spot} marked; ${JSON.stringify(s.notes)})`);
  CMC.mask = 4;
  const counted = CMC.tierShare(BLOCK, KIND, "walk_c");
  // a walk counts by its time alone: the curve with the walk alone on offer (Bryan, 2026-12-13)
  const cx = CMC.cell(BLOCK, KIND), byTime = CMC.pTrip(BLOCK, KIND, { walk: cx[CMC.MI.walk] }, cx[CMC.MI.car]);
  // the line under the title leads with the count (Bryan, 2026-12-14): "321 of 391 residents have a competitive option"
  const cn = /^([\d,]+) of ([\d,]+) /.exec(s.sub), num = (v) => +v.replace(/,/g, "");
  check(Math.abs(counted - byTime) <= 0.011 && cn && num(cn[1]) === Math.round(counted * num(cn[2])), `(c) the walk counts by its time alone (${counted} against ${byTime}; ${s.sub})`);
  // the tapped walk row gives its ratio's score and nothing else (Bryan, 2026-12-14: "give me extra details like 1.5x =
  // 50% competitive"), and that score is the walk's by time alone
  const rn = s.notes.map((n) => /^[\d.]+× the drive = (\d+)% competitive$/.exec(n)).filter(Boolean);
  check(rn.length === 1 && Math.abs(+rn[0][1] - Math.round(100 * byTime)) <= 1, `(c) the panel scores the walk by its time (${JSON.stringify(s.notes)}; by time ${Math.round(100 * byTime)}%)`);
  check(s.notes.filter((n) => /%/.test(n)).length === 1, `(d) no other share in the route notes (${JSON.stringify(s.notes)})`);

  if (process.argv[2] && KIND === TRIPS[0]) await page.screenshot({ path: process.argv[2] });
  await page.close();
  }
} catch (e) {
  failures++; console.log("  FAIL " + e.message.split("\n")[0]);
} finally {
  await browser.close();
  site.close();
}
console.log(`walk share: ${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);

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
function lineFt(c) {
  const R = 20902231, rad = Math.PI / 180; let s = 0;
  for (let k = 2; k + 1 < c.length; k += 2) { const la = (c[k - 1] + c[k + 1]) / 2 * rad; s += Math.hypot((c[k] - c[k - 2]) * rad * Math.cos(la), (c[k + 1] - c[k - 1]) * rad) * R; }
  return s;
}
