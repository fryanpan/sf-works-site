// The reusable map layers for a page: any map, on the site or built by a Python script for the board, turns one on by
// its id. The definitions are in definitions.js, what their fields mean in loader.js, and the reasons in
// docs/decisions/adr/0002-map-layers.md.
//
//   MAP_LAYERS_JS   the <script> a page carries after MapLibre, and after ROUTE_JS (src/muni-routes.mjs) if it draws Muni
//   INJURY_LAYER_JS the <script> for the standard injury layer alone (injuries.js): heat, then an icon per person
//   MAP_LAYERS_CSS  the <style> for swatches and keys, for a page without its own .sw, .ramp and .row
//   LAYER_IDS       the layers there are
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { transformSync } from "esbuild";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(HERE, f), "utf8");

// The Street Safety map's own injury drawing, lifted from src/safety-map/map.js so no other map can drift from it:
// colours, icons, heat ramp and scale, the zoom where heat gives way to icons, and the layers. Moving that code here
// for both to import would end the lifting.
export function injuryDrawing(src = read("../safety-map/map.js")) {
  const one = (re) => {
    const m = [...src.matchAll(new RegExp(re, "gms"))];
    if (m.length !== 1) throw new Error(`safety-map/map.js changed shape: ${re} matches ${m.length} times`);
    return m[0][0] + "\n";
  };
  const js = [
    one("^  var COLOURS = \\{.*?^  \\};"), one("^  var HEAT = [^\\n]*"), one("^  var ICONS = [^\\n]*"), one("^  var LIGHT_ICON = [^\\n]*"),
    ...["dotSprite", "sprite", "densityPeak"].map((f) => one(`^  function ${f}\\(.*?^  \\}$`)), one("^  function radiusAt\\([^\\n]*"),
    "  function col(n) { return COLOURS[n]; }\n", one("^    function iconZoom\\(.*?^    \\}$"), "    var ICON_Z = iconZoom();\n", one("^    function iconSize\\([^\\n]*"),
    '    var SPR = {}, DARK = col("--sm-outline"), inten = 1, b, layers = [];\n    function add(l) { layers.push(l); }\n',
    one('^      ICONS\\.forEach\\(function \\(k\\) \\{ \\[\\["s"[^\\n]*'), one('^      \\[\\["s", col\\("--sm-severe"\\)\\][^\\n]*'),
    one('^      ICONS\\.concat\\(\\["dot"\\]\\)[^\\n]*'), one('^      ICONS\\.forEach\\(function \\(k\\) \\{ SPR\\[k \\+ "-n"\\][^\\n]*'),
    ...["heat", "minor", "minor-fan", "fan", "fan-lab"].map((i) => one(`^      add\\(\\{ id: "${i}".*?\\} \\}(?:, [^\\n)]*)?\\);$`)),
    one("^    var MODE_KEY = [^\\n]*"),
  ].join("");
  if (js.includes("fetch(")) throw new Error("the injury drawing must not fetch");
  return `window.injuryDrawing = function (el) {\n${js}    return { colours: COLOURS, heat: HEAT, zoom: ICON_Z, sprites: SPR, layers: layers, modes: MODE_KEY, lightIcon: LIGHT_ICON, densityPeak: densityPeak, radiusAt: radiusAt };\n};\n`;
}

// The standard injury layer on its own (injuries.js), for a page that needs only that: <script> after MapLibre.
const INJURIES = `${injuryDrawing()}${read("injuries.js")}`;
export const INJURY_LAYER_JS = `<script>\n${transformSync(INJURIES, { minifyWhitespace: true, legalComments: "none" }).code.replace(/<\/(script)/gi, "<\\/$1")}</script>`;

const LIBRARY = `${read("loader.js")}\n${read("definitions.js")}`;
export const MAP_LAYERS_JS = `<script>\n// The reusable map layers (site/src/map-layers).\n${INJURIES}${LIBRARY.replace(/<\/(script)/gi, "<\\/$1")}\n</script>`;

export const MAP_LAYERS_CSS = `<style>
.sw{display:inline-block;width:18px;flex:none}
.sw.ln{height:4px;border-radius:2px}
.sw.dot{width:11px;height:11px;border-radius:50%;margin:0 3.5px}
.sw.box{height:11px;border-radius:2px}
.key .row{display:flex;align-items:center;gap:6px;padding:1px 0}
.key .wrap{display:flex;flex-wrap:wrap;column-gap:10px}
.ramp{display:flex;margin-top:12px;position:relative;height:10px}
.ramp i{flex:1;height:10px}
.ramp b{position:absolute;top:-13px;font-weight:400;font-size:11px;transform:translateX(-50%)}
</style>`;

export const LAYER_IDS = (() => { const ctx = {}; vm.createContext(ctx); vm.runInContext(LIBRARY, ctx); return [...ctx.mapLayers.ids()]; })();
