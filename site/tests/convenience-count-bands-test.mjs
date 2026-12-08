// The convenience map's count overview ("overview": "count", how many trip types each block has a safe and convenient
// car-free trip to) spreads blocks across its classes (Bryan, 2026-12-07: "why does this graph lump everything into 18
// or fewer? This doesn't show anything useful?"). Over the page's own data and core: no class holds more than 40% of
// populated blocks, the classes run in order from the lowest count to the highest with no gap, the top class reaches
// the most trip types, and each class's colour is a step darker than the one below it. Then, after "Too much
// resolution up top on competitive trip types, we want to summarize the bottom of the scale" (Bryan, 2026-12-07): no
// class above 12 is a single count, and the lowest class stops at 10.
//
// Run: node tests/convenience-count-bands-test.mjs

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { SITE } from "../scripts/lib/repo.mjs";
import { liteData } from "../src/convenience-lite.mjs";

const DIR = path.join(SITE, "data/convenience-map");
const html = fs.readFileSync(path.join(DIR, "page.html"), "utf8");
const a = html.indexOf("window.CMCore = function"), start = html.lastIndexOf("<script>", a), end = html.indexOf("</script>", a);
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(html.slice(start + "<script>".length, end), ctx);
const D = liteData(JSON.parse(fs.readFileSync(path.join(DIR, "data.json"), "utf8")), { chunked: false }).data;
const C = ctx.window.CMCore(D);

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };
const counts = C.COUNT.filter((_, i) => D.pop[i] > 0);
const bands = [...C.CBANDS].reverse();   // lowest first
const share = bands.map((b) => counts.filter((c) => c >= b[0] && c <= b[1]).length / counts.length);
console.log(bands.map((b, j) => `${b[2]}: ${(share[j] * 100).toFixed(1)}%`).join(", "));
check(bands.length >= 4, `at least four classes (${bands.length})`);
check(Math.max(...share) <= 0.4, `no class holds more than 40% of populated blocks (largest ${(Math.max(...share) * 100).toFixed(1)}%)`);
check(bands[0][0] === 0 && bands.at(-1)[1] === C.NT && bands.every((b, j) => !j || b[0] === bands[j - 1][1] + 1), "the classes cover every count from 0 to the number of trip types, in order, with no gap");
check(bands.every((b) => b[0] <= 12 || b[1] > b[0]), "no class above 12 trip types covers a single count, so the top of the scale is summarized");
check(bands[0][1] <= 10, `the lowest class stops at 10 or fewer (${bands[0][2]})`);
const lum = (hex) => { const v = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const cols = bands.map((b) => C.RAMP8[b[1]]);
check(cols.every((c, j) => !j || lum(c) < lum(cols[j - 1])), `each class is darker than the one below it (${cols.join(" ")})`);
console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
process.exit(failures.length ? 1 : 0);
