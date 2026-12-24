// The words, colours and panel of the trial layer that says who a corner suits when someone bikes across it, in one place
// so every map that draws site/data/comfort-map/bike-corners.json (tools/travel/bike-corners.py) says the same thing.
// Three classes, from Peter Furth's 2026 crossing levels. Method and limits: lib/bike_corners.py.
//
// BIKE_CORNERS_JS puts window.bikeCorners on a page: { COLORS, NONE, CLASSES, SFX, KIND, levelColor(), mark(d, i),
// legendHtml(), panel(d, i, title), features(), addTo() }. The page also needs the range key's styles, SEQ_KEY_CSS
// (src/seq-key.mjs).

import { seqKeyHtml } from "./seq-key.mjs";

/** Plain browser code (ES5, no imports): it's turned into text for the page below. keyHtml: the site's range key. */
export function bikeCorners(keyHtml) {
  // One sequential blue ramp, apart from the purple and orange of the streets' shares. The first is a calm class, since
  // most corners are in it and the layer is about the other two (tests/map-contrast-test.mjs).
  var COLORS = ["#86b2d3", "#1f639c", "#0b2a4a"];
  var CLASSES = ["fine", "confident", "assertive"];
  var WORDS = ["Fine for most adults", "Confident riders only", "Only the most assertive riders"];
  var NONE = "#868c93";
  var RING_ZOOM = 13;   // the rings start here: across all of SF they'd add marks that say nothing
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function link(u, t) { return '<a href="' + u + '" target="_blank" rel="noopener">' + t + "</a>"; }

  // Furth's level, 1 to 4, as a class: 0 for levels 1 and 2, then 1 and 2.
  function classOf(level) { return level < 3 ? 0 : level - 2; }
  function levelColor(level) { return COLORS[classOf(level)]; }

  // What the map draws at corner i: { c: a class, "none" (not rated), "empty" (nothing to cross) or "off" (not a corner,
  // so no mark), v: 1 to 3 from easiest to hardest, or 0 }.
  function mark(d, i) {
    var c = d.results[d.r[i]];
    return { c: c, v: CLASSES.indexOf(c) + 1 };
  }

  // The key: a title, the three classes on the site's range key, the grey dot and the hollow ring.
  function legendHtml() {
    return '<h2 class="bc-h">Biking Across <span class="bc-new">New and uncertain</span></h2>' +
      '<div class="seq-key bc-key" style="--n:3">' + keyHtml({ colors: COLORS, labels: ["", "", "", ""], titles: WORDS, slider: false }) + "</div>" +
      '<ul class="bc-lv">' + WORDS.map(function (w) { return "<li>" + w.replace("assertive riders", "assertive") + "</li>"; }).join("") + "</ul>" +
      '<ul class="bc-oth"><li><span class="bc-dot" style="background:' + NONE + '"></span>Not rated</li><li><span class="bc-dot bc-ring" style="border-color:' + NONE + '"></span>Nothing to cross</li></ul>';
  }

  // One corner's panel: what its colour means, the street that's hard to cross and why, and what we assumed.
  // title(): the page's own street-name case. { control, streets, big, sub, color, html }: the caller puts its own
  // heading above.
  function panel(d, i, title) {
    var m = mark(d, i), M = d.meta, nm = function (k) { return esc(title(d.names[k])); }, why = d.why_codes[d.why[i]];
    var out = { control: ["No signal or stop signs on our list", "Stop signs on some streets", "All-way stop", "Signal"][d.control[i]], streets: d.s[i].map(nm), sub: "" };
    var furth = "<p>" + link(M.cite.level, "How the rating works") + "</p>", say = [];
    out.color = m.v ? COLORS[m.v - 1] : NONE;
    out.big = m.v ? WORDS[m.v - 1] : m.c === "empty" || m.c === "off" ? "Nothing to cross" : "Not rated";
    if (why === "signal" || why === "pending") {
      out.sub = why === "pending" ? "Assumed, because the city planned a signal here" : "Assumed, because it has a signal";
      if (why === "pending") say.push("It was planned in 2024. We assume it's working now.");
      else say.push("We assume cars turn right at 22 mph or less. Faster turns would make this corner one for confident riders only.");
    } else if (why === "all_way") {
      out.sub = "Assumed, because every car stops";
      say.push("Our method doesn't cover all-way stops, so we follow " + link(M.cite.all_way, "PeopleForBikes' ratings") + ".");
      furth = "";
    } else if (why === "crossing") {
      var x = d.x[i], top = x[0], st = nm(top[0]);
      if (top[2] === "priority") {
        out.sub = "Crossing " + st;
        say.push("Cars on " + x.map(function (r) { return nm(r[0]); }).join(" and ") + " have a stop sign, so you go first.");
      } else {
        out.sub = "Crossing " + st + (x.length < 2 ? "" : m.v === 1 ? " is the harder one" : " is the hard one");
        say.push("Cars on " + st + " don't have to stop. It has " + top[3] + (top[3] === 1 ? " lane" : " lanes") + " and about " + num(top[4]) + " cars a day" + (top[6] > 38 ? ", and many go over 38 mph" : "") + ".");
        // the assumption: traffic nobody counted, said with the class it could move to
        if (top[5] !== "count") {
          var lo = 0, hi = 0;
          x.forEach(function (r) { var e = r[9] || [r[1], r[1]]; lo = Math.max(lo, classOf(e[0])); hi = Math.max(hi, classOf(e[1])); });
          var other = hi > m.v - 1 ? hi : lo < m.v - 1 ? lo : -1;
          say.push("Nobody has counted the cars on this block, so that's " + (top[9] ? "the middle of our estimate" : "our estimate") + "." + (other < 0 ? "" : " The " + (hi > m.v - 1 ? "high" : "low") + " end would make this corner " + ["fine for most adults", "one for confident riders only", "one for only the most assertive riders"][other] + "."));
        }
        if (top[8] && classOf(top[8]) < m.v - 1) say.push("We assume there's no safe place to wait in the median.");
      }
    } else if (why === "stop_missing") {
      say.push("Every street here has a stop sign on the city's list, but one side is missing. We can't tell who goes first."); furth = "";
    } else if (why === "lists_disagree") {
      out.control = "Stop sign on the city's list";
      say.push("The city's stop sign and one-way lists disagree here."); furth = "";
    } else if (why === "ramp") {
      say.push("It meets a freeway ramp, which we can't rate yet."); furth = "";
    } else {
      say.push("There's no street here that a bike has to cross."); furth = "";
    }
    out.html = say.map(function (s) { return "<p>" + s + "</p>"; }).join("") + furth;
    return out;
  }

  // ---- the marks, drawn the same on every map: small pale discs where most adults are fine, larger dark ones where they
  // aren't, on top, a small grey dot for a corner that isn't rated, and a small hollow ring where there's nothing to
  // cross. The "-off" layer draws nothing: it lets a tap on a spot with no mark open that spot, not a corner next to it.
  var SFX = ["-off", "-empty", "-none", ""];
  var KIND = function (sfx) { return sfx ? ["==", ["get", "c"], sfx.slice(1)] : [">", ["get", "v"], 0]; };
  // features(d, point(i), props(i)): one point per place on our list. Props ride along.
  function features(d, point, props) {
    var F = [];
    d.r.forEach(function (_, i) {
      var m = mark(d, i), at = point(i); if (!at) return;
      var q = props ? props(i) : {}; q.c = m.c; q.v = m.v;
      F.push({ type: "Feature", properties: q, geometry: { type: "Point", coordinates: at } });
    });
    return { type: "FeatureCollection", features: F };
  }
  // Adds source src and its layers (src + SFX) under layer `under`. stops: [[zoom, radius], ...].
  function addTo(map, src, data, under, stops) {
    map.addSource(src, { type: "geojson", data: data });
    var size = function (f) { return ["interpolate", ["linear"], ["zoom"]].concat(stops.reduce(function (e, z) { return e.concat([z[0], f(z[1])]); }, [])); };
    var ring = ["interpolate", ["linear"], ["zoom"], 11, 0.3, 14, 1, 17, 1.4];
    var small = size(function (r) { return Math.max(1.2, r * 0.5); });
    map.addLayer({ id: src + "-off", type: "circle", source: src, minzoom: RING_ZOOM, filter: KIND("-off"), paint: { "circle-radius": small, "circle-opacity": 0 } }, under);
    map.addLayer({ id: src + "-empty", type: "circle", source: src, minzoom: RING_ZOOM, filter: KIND("-empty"), paint: { "circle-radius": small, "circle-color": "rgba(255,255,255,0)", "circle-stroke-color": NONE, "circle-stroke-width": 1.5 } }, under);
    map.addLayer({ id: src + "-none", type: "circle", source: src, filter: KIND("-none"), paint: { "circle-radius": small, "circle-color": NONE, "circle-stroke-color": "#ffffff", "circle-stroke-width": ring } }, under);
    map.addLayer({ id: src, type: "circle", source: src, filter: KIND(""), layout: { "circle-sort-key": ["get", "v"] }, paint: { "circle-radius": size(function (r) { return ["match", ["get", "v"], 1, r * 0.7, 2, r * (r < 5 ? 1.3 : 1), r * (r < 5 ? 1.5 : 1.15)]; }), "circle-color": ["match", ["get", "v"], 1, COLORS[0], 2, COLORS[1], COLORS[2]], "circle-stroke-color": "#ffffff", "circle-stroke-width": ring } }, under);
  }
  return { COLORS: COLORS, NONE: NONE, CLASSES: CLASSES, WORDS: WORDS, SFX: SFX, KIND: KIND, levelColor: levelColor, mark: mark, legendHtml: legendHtml, panel: panel, features: features, addTo: addTo };
}

/** About's sentences on how many places carry each mark, from the file's own counts (meta.counts). */
export function countsText({ corners, by_result: r }) {
  const n = (x) => x.toLocaleString("en-US");
  return `Of the ${n(corners)} places on our list, ${n(r.fine + r.confident + r.assertive)} have a color, ${n(r.none)} have a grey dot and ${n(r.empty)} have a hollow ring, because there's nothing to cross. The rings show once you zoom in. The other ${n(r.off)} have no mark: there, a street meets only stairs or a path, changes its name or ends.`;
}

export const BIKE_CORNERS_CSS = `<style>
.bc-new { display: inline-block; font-size: 10.5px; font-weight: 600; text-transform: none; letter-spacing: 0; color: #444; border: 1px solid #8a9099; border-radius: 9px; padding: 1px 7px; margin-left: 4px; white-space: nowrap; }
.bc-key .sk-e { display: none; }
.bc-lv { list-style: none; margin: 4px 0 6px; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; font-size: 12px; line-height: 1.25; }
.bc-oth { list-style: none; display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0 0 8px; padding: 0; font-size: 12px; }
.bc-oth li { display: flex; align-items: center; gap: 7px; }
.bc-ring { box-sizing: border-box; width: 9px; height: 9px; border: 1.5px solid; }
.bc-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.bc-body p { margin: 0 0 8px; }
</style>`;

export const BIKE_CORNERS_JS = `<script>window.bikeCorners = (${bikeCorners.toString()})(${seqKeyHtml.toString()});</script>`;
export const BIKE_CORNERS_HEAD = BIKE_CORNERS_CSS + BIKE_CORNERS_JS;
