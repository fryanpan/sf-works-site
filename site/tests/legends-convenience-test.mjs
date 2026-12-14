// Every binned legend on the convenience map, which Part 1.6 of the white paper frames in its scroll story, is the
// site's sequential key (src/seq-key.mjs): one bar of adjoining colour cells, a number at every boundary between them
// with both ends included (N + 1 numbers for N cells), and colours whose lightness carries the order. Bryan,
// 2026-12-12: "make the Average wait time per day a standard range legend with sequential categorical colors. The
// current legend is hard to read. Please make sure all legends comply with this".
//
// The story's steps draw two such keys: the share free to not drive (the grid of small maps, and one trip type's map:
// work, the district views, the controls step) and the count overview's competitive trip types. Both are built by the
// map's core (C.scaleHTML, C.countKeyHTML), which this test runs over the page's own data, with the browser's
// window.seqKey.html standing in as the site's seqKeyHtml. The "no data" swatch stays a small item beside the bar.
//
// Run: node tests/legends-convenience-test.mjs

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { SITE } from "../scripts/lib/repo.mjs";
import { liteData } from "../src/convenience-lite.mjs";
import { seqKeyHtml } from "../src/seq-key.mjs";

const DIR = path.join(SITE, "data/convenience-map");
const html = fs.readFileSync(path.join(DIR, "page.html"), "utf8");
const a = html.indexOf("window.CMCore = function"), start = html.lastIndexOf("<script>", a), end = html.indexOf("</script>", a);
const ctx = { window: { seqKey: { html: seqKeyHtml } } };
vm.createContext(ctx);
vm.runInContext(html.slice(start + "<script>".length, end), ctx);
const D = liteData(JSON.parse(fs.readFileSync(path.join(DIR, "data.json"), "utf8")), { chunked: false }).data;
const C = ctx.window.CMCore(D);

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };
const lum = (hex) => { const v = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };

/** One key's markup: a seq-key wrapper, N cells, N + 1 boundary numbers, no slider, lightness falling cell by cell (or, given mid, rising to the break and falling after). */
function isSeqKey(name, h, mid) {
  if (typeof h !== "string") { check(false, `${name}: the core draws it (${typeof h})`); return; }
  const cells = [...h.matchAll(/<span class="sk-c[^"]*" style="background:(#[0-9a-f]{6})"/gi)].map((m) => m[1]);
  const labels = [...h.matchAll(/<span class="sk-l[^"]*"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
  check(/class="seq-key"/.test(h) && new RegExp(`--n:\\s*${cells.length}\\b`).test(h), `${name}: it is the site's sequential key (class seq-key, --n the cell count)`);
  check(cells.length >= 3, `${name}: one bar of colour cells (${cells.length})`);
  check(labels.length === cells.length + 1 && labels.every((l) => /\d/.test(l)), `${name}: a number at every boundary, ends included (${labels.length} for ${cells.length} cells: ${labels.join(" ")})`);
  check(!/<input/.test(h), `${name}: no slider in the map's key (the story takes no controls)`);
  check(!/class="sw"|class="sbar"|class="sticks"/.test(h), `${name}: no swatch-per-line list or old bar left`);
  const L = cells.map(lum);
  if (mid == null) check(L.every((x, j) => !j || x < L[j - 1]), `${name}: lightness falls cell by cell, so the order reads in any colour vision (${cells.join(" ")})`);
  // a diverging key (Bryan, 2026-12-14: "a more diverging scale ... with a bigger discontinuity around 50"): lightness
  // rises cell by cell to the break and falls after it, so each side's order reads in any colour vision
  else check(L.every((x, j) => !j || (j < mid ? x > L[j - 1] : j === mid || x < L[j - 1])), `${name}: lightness rises to the break at cell ${mid} and falls after it (${cells.join(" ")})`);
}

// the share free to not drive: the grid's key, and one trip type's (work, a district, the controls step)
isSeqKey("share key (C.scaleHTML)", C.scaleHTML && C.scaleHTML(), 4);
// the count overview: how many trip types each block has a competitive trip to
isSeqKey("count key (C.countKeyHTML)", C.countKeyHTML && C.countKeyHTML());
if (C.countKeyHTML) {
  const h = C.countKeyHTML(), labels = [...h.matchAll(/<span class="sk-l[^"]*"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
  check(labels[0] === "0" && labels.at(-1) === String(C.NT), `count key: runs from 0 to the ${C.NT} trip types (${labels[0]}, ${labels.at(-1)})`);
}

// the page draws them: legend() takes both keys from the core, and keeps the "no data" swatch as its own small item
const fnStart = html.indexOf("function scaleKey("), fnEnd = html.indexOf("function spDest(");
const keyFns = html.slice(fnStart, fnEnd);
check(fnStart > 0 && /C\.scaleHTML\(\)/.test(keyFns), "the page's share key is C.scaleHTML()");
check(/C\.countKeyHTML\(\)/.test(keyFns), "the page's count key is C.countKeyHTML()");
check(!/CBANDS\.forEach\(function \(b\) \{[^}]*class="sw"/.test(keyFns), "the count overview no longer lists one swatch line per class");
check(/NODATA_TXT\[sk\]/.test(keyFns.slice(0, keyFns.indexOf("function legend("))), "the share key keeps its no-data swatch beside the bar");
check(/window\.seqKey\.fit\(/.test(keyFns), "the page fits the key's numbers on one row once drawn (seqKey.fit)");

// the site's page carries the key's style and script, which the template takes at __SEQ_KEY__
check(html.split("__SEQ_KEY__").length === 2, "page.html leaves one __SEQ_KEY__, in its head, for the site to fill (a second, in a comment, would get the key's script)");
const page = fs.readFileSync(path.join(SITE, "src/pages/transportation-convenience-map.mjs"), "utf8");
check(/__SEQ_KEY__["']?\s*:\s*SEQ_KEY_HEAD/.test(page) && /import \{[^}]*SEQ_KEY_HEAD[^}]*\} from "\.\.\/seq-key\.mjs"/.test(page), "the site page fills __SEQ_KEY__ with SEQ_KEY_HEAD");

console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
process.exit(failures.length ? 1 : 0);
