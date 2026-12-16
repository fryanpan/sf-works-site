// Bryan, 2026-12-09 on the crowding story step text: "Drop the percent labels for the sankey flow…too noisy",
// then "Put the rider count on the line labels". Branch labels print riders only, and each top line's badge carries its
// riders, on the SVG district maps (the story and dashboard) and on the MapLibre crowding map.
import { RIDERS_JS } from "../src/muni-riders.mjs";
let failed = 0;
const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) failed++; };
const js = RIDERS_JS.split("<script>").find((x) => x.includes("window.sfRiders")).replace(/<\/script>[\s\S]*$/, "");
// just enough DOM for svgShow: elements with attributes, children and text
const mk = (tag) => ({ tag, at: {}, kids: [], textContent: "", setAttribute(k, v) { this.at[k] = String(v); }, getAttribute(k) { return this.at[k]; },
  appendChild(c) { this.kids.push(c); c.parentNode = this; return c; }, removeChild(c) { this.kids = this.kids.filter((x) => x !== c); },
  querySelector() { return null; }, addEventListener() {} });   // the map's hover listens on its line group
const doc = { createElementNS: (ns, tag) => mk(tag) };
const w = {};
new Function("window", "document", js)(w, doc);
const R = w.sfRiders;
// a two-line area, encoded as decode() reads it: deltas of lon/lat in 1e-5 degrees
const e = (co) => { let x = 0, y = 0; return co.flatMap(([lo, la]) => { const a = Math.round(lo * 1e5) - x, b = Math.round(la * 1e5) - y; x += a; y += b; return [a, b]; }); };
const entry = { name: "Test", badges: { "14R": ["#B8232F", "#FFFFFF", 3], "49": ["#005B95", "#FFFFFF", 3] },
  commute: { n: 1394, lines: [["14R", 1295], ["49", 99]], br: [[-122.41, 37.76, 99]],
    f: [["14R", e([[-122.42, 37.75], [-122.41, 37.76]]), 0.2, 1295], ["49", e([[-122.41, 37.76], [-122.40, 37.77]]), 0.1, 99]] } };
const F = R.features(entry, "commute");
check(F.br.features.every((f) => !/%/.test(f.properties.t)) && F.br.features[0].properties.t === "99", `branch labels print riders only (${F.br.features.map((f) => f.properties.t)})`);
const n14 = F.fc.features.find((f) => f.properties.l === "14R").properties.n;
check(n14 === "1,295", `the crowding map's 14R badge carries its riders (${n14})`);
check(/"text-field": \["get", "n"\]/.test(js), "the crowding map's badge layer prints that count");
const svg = mk("svg"); svg.setAttribute("data-proj", "100000 0 0");
R.svgShow(svg, entry, "commute", []);
const texts = (n) => n.kids.flatMap((k) => (k.tag === "text" ? [k.textContent] : texts(k)));
const labels = texts(svg);
check(labels.includes("14R") && labels.includes("1,295") && labels.includes("49") && labels.includes("99"), `the district map's badges carry each line's riders (${labels.join(", ")})`);
check(!/riders and share/.test(js) && !labels.some((t) => /%/.test(t)), "no percent on the map and no comment promising a share");
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
