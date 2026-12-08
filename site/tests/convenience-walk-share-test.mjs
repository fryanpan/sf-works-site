#!/usr/bin/env node
// The convenience map's walk panel says which share belongs to which route. Bryan, 2026-12-07, on block 0107011004's
// hardware trip with Walk checked: "How come 90% are free to not drive, but the mode chosen is walking and there's a
// crossing where only 56% are comfortable? What does that mean?"
//
// The block's share is the comfort level of its most comfortable competitive route (convenience-map.py tier_share(),
// SHARE_RULE "route_level"): 59% means a walk within 1.5x the drive whose least comfortable spot 59% of people find
// comfortable, so the walk earns the share at its own level, not at "the share minus 10". The route file carries the
// shortest walk (8 min, a crossing 45% comfortable) and the 70% level's walk, which this trip doesn't have, so the walk
// that earns the 59% is not on the map: only the shortest walk is drawn, grey and dashed.
//
// Checks, on the deep link ?district=3&modes=walk&kind=hardware&block=0107011004:
//   (a) the map draws the route file's 70% walk (walk_c) as the trip where the file has one, and no solid walk where
//       it doesn't;
//   (b) the panel names the drawn walk's own least comfortable spot where one is drawn, and no such line where not;
//   (c) the panel says what the trip counts for (the block's walk share, the map's own figure) and that the comfort
//       level earning it is that same share, and says when the counted walk is not drawn or is not the one drawn;
//   (d) every percentage in the route notes is one of those, or the shortest walk's worst spot on its own line.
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
const BLOCK = 164, GEOID = "0107011004", KIND = "hardware";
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
const URL0 = `http://127.0.0.1:${site.address().port}/transportation/convenience-map/?district=3&modes=walk&kind=${KIND}&block=${GEOID}`;

const file = unpack(JSON.parse(fs.readFileSync(nodePath.join(FIX, BLOCK + ".json"), "utf8")))[KIND];
const pct = (s) => Math.round(100 * s);
let failures = 0, passes = 0;
const check = (ok, what) => { if (ok) { passes++; console.log("  ok " + what); } else { failures++; console.log("  FAIL " + what); } };

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await page.goto(URL0, { waitUntil: "load" });
  await page.waitForFunction(() => { const m = document.getElementById("map"); return m && m.sfGL && m.sfGL.sfLoaded && window.__cmMap; }, null, { timeout: 120000 });
  await page.waitForFunction(() => { const t = document.getElementById("panel").innerText; return /\bmin\b/.test(t) && !/Loading/.test(t) && document.querySelector("#panel tr.rt"); }, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const s = await page.evaluate(async () => {
    const fc = await window.__cmMap.getSource("rtl").getData();
    const R = 20902231, rad = Math.PI / 180;
    const len = (c) => { let t = 0; for (let k = 1; k < c.length; k++) { const [a, b] = [c[k - 1], c[k]], la = (a[1] + b[1]) / 2 * rad; t += Math.hypot((b[0] - a[0]) * rad * Math.cos(la), (b[1] - a[1]) * rad) * R; } return t; };
    return {
      ft: fc.features.filter((f) => f.geometry.type === "LineString" && (f.properties.t === "go" || f.properties.t === "walk")).reduce((a, f) => a + len(f.geometry.coordinates), 0),
      on: [...document.querySelectorAll("#panel tr.rt")].map((t) => t.dataset.rm),
      sub: document.getElementById("sub").innerText,
      notes: [...document.querySelectorAll("#panel p.route")].map((p) => p.innerText.replace(/\s+/g, " ").trim()),
    };
  });
  console.log("  subtitle: " + s.sub);
  s.notes.forEach((n) => console.log("  note: " + n));

  // (a) the walk drawn as the trip: the file's 70% walk, or none where the file has none
  const fileFt = (r) => r.l.filter((seg) => seg[0] !== 2).reduce((a, seg) => a + lineFt(seg.slice(1)), 0);
  check(s.on[0] === "walk_c", `(a) the walk row is the one drawn (${s.on.join(", ")})`);
  if (file.walk_c) check(Math.abs(s.ft - fileFt(file.walk_c)) <= 0.01 * fileFt(file.walk_c) + 5, `(a) the walk drawn is the 70% walk (${Math.round(s.ft)} ft drawn, walk_c ${Math.round(fileFt(file.walk_c))} ft)`);
  else check(s.ft === 0, `(a) the file has no 70% walk, and no solid walk is drawn (${Math.round(s.ft)} ft drawn, shortest ${Math.round(fileFt(file.walk))} ft dashed)`);

  // (b) the drawn walk's own share, only where a walk is drawn
  const drawn = file.walk_c ? pct(file.walk_c.w.s) : null, shortest = pct(file.walk.w.s);
  const own = s.notes.filter((n) => /this walk/i.test(n));
  check(drawn == null ? own.length === 0 : own.length === 1 && own[0].includes(drawn + "%"),
    `(b) the panel names the drawn walk's own worst-point share (${drawn == null ? "none drawn" : drawn + "%"}) and no other (${JSON.stringify(own)})`);

  // (c) what the trip counts for: the walk share, earned at that same comfort level
  CMC.mask = 4;
  const counted = pct(CMC.tierShare(BLOCK, KIND, "walk_c"));
  check(s.sub.includes(counted + "%"), `(c) the subtitle's share is the walk's counted share, ${counted}% (${s.sub})`);
  const cl = s.notes.filter((n) => /^Counts for/.test(n));
  check(cl.length === 1 && cl[0].startsWith("Counts for " + counted + "%") && cl[0].includes("at least " + counted + "% of people"),
    `(c) the panel says the trip counts for ${counted}%, earned by a walk on streets at least ${counted}% comfortable (${JSON.stringify(cl)})`);
  const say = drawn == null ? "the map doesn't draw" : drawn < counted ? "not the one drawn" : null;
  check(say ? (cl[0] || "").includes(say) : !/not the one drawn|doesn't draw/.test(cl[0] || ""),
    `(c) the panel says ${say ? "\"" + say + "\"" : "nothing about another walk"}, since ${drawn == null ? "no walk is drawn" : "the drawn walk is " + drawn + "%"} against ${counted}%`);

  // (d) no stray share
  const ok = new Set([counted].concat(drawn == null ? [] : [drawn]));
  const stray = s.notes.flatMap((n) => [...n.matchAll(/(\d+)%/g)].map((m) => [n, +m[1]])).filter(([n, v]) => !ok.has(v) && !(v === shortest && /^Shortest walk/.test(n)));
  check(!stray.length, `(d) every share in the route notes is the counted one, the drawn walk's or the shortest walk's on its own line (${JSON.stringify(stray)})`);

  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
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
