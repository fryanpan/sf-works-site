// The words, colours and panel of the trial layer that says how comfortable a corner is to ride through, in one place so
// every map that draws site/data/comfort-map/bike-corners.json (tools/travel/bike-corners.py) says the same thing.
// The two measures stay apart: a level (who a crossing with no signal suits, Furth 2026) and a share of people (signals
// with a design people rated on video, Portland State). Method and limits: lib/bike_corners.py.
//
// BIKE_CORNERS_JS puts window.bikeCorners on a page: { COLORS, LEVELS, mark(d, i), legendHtml(), panel(d, i, title), features(), addTo() }.
// The page also needs the range key's styles, SEQ_KEY_CSS (src/seq-key.mjs).

import { seqKeyHtml } from "./seq-key.mjs";

/** Plain browser code (ES5, no imports): it's turned into text for the page below. keyHtml: the site's range key. */
export function bikeCorners(keyHtml) {
  // One sequential blue ramp, the hardest crossing darkest, apart from the purple and orange of the streets' shares.
  // Every step, and the grey of a corner with no score, is at least 3:1 on the basemap (tests/map-contrast-test.mjs).
  var COLORS = ["#5a92ba", "#256a9e", "#144a78", "#0b2a4a"];
  var LEVELS = ["Children", "Most adults", "Confident riders", "Only the most assertive"];
  var SUITS = ["Suits children", "Suits most adults", "Suits confident riders", "Suits only the most assertive riders"];
  var NONE = "#868c93";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function share(s) { return s.alone === s.turning ? s.alone + "%" : Math.min(s.alone, s.turning) + " to " + Math.max(s.alone, s.turning) + "%"; }
  function why(d, i) { return d.why[i] < 0 ? null : d.why_codes[d.why[i]]; }

  function span(lo, hi) { return lo === hi ? String(lo) : lo + " to " + hi; }
  // A crossing row's levels at the low and high end of its traffic estimate; a counted street's are the same.
  function ends(x) { return x[11] || [x[1], x[1]]; }
  // What the map draws at corner i: { c: "level", "share", "ask" (a bike signal we can't read) or "none", v: the level
  // or 0, label: what the mark prints }. A level whose traffic nobody counted prints its range, "1 to 2".
  function mark(d, i) {
    var r = d.results[d.r[i]];
    if (r >= "1" && r <= "4") {
      var e = d.x[i].map(ends), lo = Math.max.apply(null, e.map(function (z) { return z[0]; })), hi = Math.max.apply(null, e.map(function (z) { return z[1]; }));
      return { c: "level", v: +r, lo: lo, hi: hi, label: span(lo, hi) };
    }
    if (r !== "none") return { c: "share", v: 0, label: share(d.meta.survey[r]) };
    return why(d, i) === "bike_signal" ? { c: "ask", v: 0, label: "?" } : { c: "none", v: 0, label: "" };
  }

  // The key: the levels on the site's range key, then the survey's share and the corners with no score under headings of
  // their own, since the two measures can't be compared.
  function legendHtml() {
    return '<h2 class="bc-h">Who a Crossing Suits <span class="bc-new">New and uncertain</span></h2>' +
      '<div class="seq-key bc-key" style="--n:4">' + keyHtml({ colors: COLORS, labels: ["", "", "", "", ""], titles: LEVELS.map(function (l, k) { return "Level " + (k + 1) + ": " + l; }), slider: false }) + "</div>" +
      '<ul class="bc-lv">' + LEVELS.map(function (l, k) { return "<li><b>" + (k + 1) + "</b> " + l + "</li>"; }).join("") + "</ul>" +
      '<p class="bc-note">Most crossings have no car count. Where our estimate could change the level, we show both, like 1 to 2.</p>' +
      '<h2 class="bc-h">Share Comfortable in a Survey</h2>' +
      '<ul class="bc-oth"><li><span class="bc-box">37%</span>A different measure. Don\'t compare it with the levels.</li></ul>' +
      '<h2 class="bc-h">Not Scored</h2>' +
      '<ul class="bc-oth"><li><span class="bc-dot" style="background:' + NONE + '"></span>Half of SF\'s corners aren\'t scored, mostly signals and all-way stops.</li><li><span class="bc-box">?</span>Bike signal, timing unknown</li></ul>';
  }
  // The same levels on one line, for a phone whose full key is behind a button.
  function stripHtml() {
    return '<b>Crossing level</b>' + COLORS.map(function (c, k) { return '<span class="bc-chip" title="' + LEVELS[k] + '" style="background:' + c + (k ? "" : ";color:#111") + '">' + (k + 1) + "</span>"; }).join("") +
      '<span>easy to hard</span><span class="bc-dot" style="background:' + NONE + '"></span><span>not scored</span>';
  }

  function link(u, t) { return '<a href="' + u + '" target="_blank" rel="noopener">' + t + "</a>"; }
  function dl(L) { return "<dl>" + L.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>"; }).join("") + "</dl>"; }
  var TRAFFIC = { count: "counted", carried: "carried over from a count on a nearby block", model: "estimated by the county's traffic model, 2019 or earlier", share: "estimated from the main street beside it", typical: "typical for this kind of street" };
  // Who goes first for a rider going along the crossed street, as far as the city's stop sign list says.
  function along(d, i, nm) {
    var top = d.x[i][0], st = nm(top[0]), cross = d.x[i].filter(function (x) { return x[3] === "stop" && x[0] !== top[0]; }).map(function (x) { return nm(x[0]); });
    if (top[3] === "first") return "This isn't about riding along " + st + ". There you go first: " + (cross.length ? cross.join(" and ") + (cross.length > 1 ? " have" : " has") : "the cross street has") + " the stop sign.";
    if (top[3] === "none") return "This isn't about riding along " + st + ". The city's list has no stop sign at this corner, so we can't say who goes first.";
    if (top[3] === "stop") return "This isn't about riding along " + st + ". There you have the stop sign.";
    return "This isn't about riding along " + st + ". The city's list has stop signs on only some sides of this corner, so we can't say who goes first.";
  }

  // One corner's panel: what it got, what that rests on, what we don't know. title(): the page's own street-name case.
  // { control, big, sub, html }: the caller puts its own heading above.
  function panel(d, i, title) {
    var m = mark(d, i), M = d.meta, nm = function (k) { return esc(title(d.names[k])); }, des = d.d[i] || [], unk = [], body = "";
    var control = ["No signal or stop signs on our list", "Stop signs on some streets", "All-way stop", "Signal"][d.control[i]];
    var out = { control: control, streets: d.s[i].map(nm) };
    if (m.c === "level") {
      var x = d.x[i], top = x[0];
      // the crossing that sets the corner is named, or its level reads as the comfort of riding along the street
      out.big = "Crossing " + nm(top[0]) + ": level " + m.label; out.color = COLORS[m.v - 1];
      out.sub = m.lo === m.hi ? SUITS[m.v - 1] : SUITS[m.lo - 1] + " at best, " + LEVELS[m.hi - 1].toLowerCase() + " at worst";
      body += "<p>" + along(d, i, nm) + "</p><p>The hardest crossing here sets the level. It comes from how long a rider waits for a safe gap: " + link(M.cite.level, "Peter Furth's 2026 crossing levels") + ".</p>";
      body += x.map(function (r, k) {
        var gap = r[2] === "gap";
        var rows = !gap ? [["Cars", "They have a stop sign, so you go first"]] : [["Lanes", r[4]], ["Cars a day", "About " + num(r[5]) + ", " + TRAFFIC[r[6]]],
          ["Speed", "85% of cars go " + r[7] + " mph or less, " + (r[8] === "count" ? "measured" : "estimated from the limit")]].concat(r[9] ? [["Island", "Yes, depth unknown"]] : []);
        return '<details class="xing' + (k === 0 ? " hard" : "") + '" data-x="' + esc(d.names[r[0]]) + '"' + (k === 0 ? " open" : "") + '><summary><span class="xn">Crossing ' + nm(r[0]) + '</span><span class="xv">Level ' + span(ends(r)[0], ends(r)[1]) + "</span></summary>" + dl(rows) + "</details>";
      }).join("");
      if (top[2] === "gap") {
        if (top[6] !== "count") unk.push("Nobody has counted cars on this block of " + nm(top[0]) + "." + (top[11] ? m.lo !== m.hi ? " Our estimate of " + num(top[5]) + " gives level " + top[1] + ", and its likely range runs from level " + m.lo + " to " + m.hi + "." : " It's level " + m.v + " across our estimate's likely range." : " We have no range for this figure."));
        if (top[10] && top[10] < top[1]) unk.push(nm(top[0]) + " is divided. If there's a 6 foot space to wait in the middle, this could be level " + top[10] + ".");
      }
      unk.push("The method is a draft. It hasn't been tested against what riders say.");
    } else if (m.c === "share") {
      var r = d.results[d.r[i]], s = M.survey[r], on = des.filter(function (q) { return q[0] === r && !q[3]; }).map(function (q) { return nm(q[1]); }).join(" and ");
      out.big = share(s); out.sub = "Comfortable in a survey"; out.color = "#444444";
      body += "<p>" + esc(s.label) + " on " + on + ". In a " + link(M.cite.share, "Portland State video survey") + ", this share felt very or somewhat comfortable riding through one.</p>" +
        dl([["No turning car to deal with", s.alone + "%"], ["A car turning right", s.turning + "%"]]);
      unk.push("The 277 people watched other cities' intersections, and they weren't a representative sample.");
      unk.push("It covers riders going straight on " + on + " only, and not left turning cars.");
    } else {
      out.big = "Not scored"; out.sub = ""; out.color = NONE;
      var w = why(d, i);
      var listed = des.filter(function (q) { return q[3] === "stale"; })[0];
      body += "<p>" + esc(w === "stale" && listed ? "The city's list predates the " + listed[4] + " rebuild here, so we don't know if this design is still there." : d.why_text[d.why[i]]) + "</p>";
      if (w === "posts") body += "<p>From " + link(M.cite.valencia, "SFMTA's plan for the 2025 rebuild") + ".</p>";
      if (w === "bike_signal") body += "<p>If they do, the share comfortable in the " + link(M.cite.share, "Portland State survey") + " is " + M.bike_signal_share + "%.</p>";
      if (w === "part") des.forEach(function (q) { if (q[0] === "corner" && q[2].length) body += "<p>Protected: " + q[2].join(", ") + " corner" + (q[2].length > 1 ? "s" : "") + ".</p>"; });
      if (w === "misfit") des.forEach(function (q) { if (q[3] === "no_lane") body += "<p>It has a " + esc((M.survey[q[0]] || {}).label || "").toLowerCase() + " on " + nm(q[1]) + ", but the city's map shows no one-way protected lane there.</p>"; });
    }
    if (unk.length) body += '<h2>What We Don\'t Know</h2><ul class="bc-unk"><li>' + unk.join("</li><li>") + "</li></ul>";
    out.html = body;
    return out;
  }

  // ---- the marks, drawn the same on every map: a disc with its level on it, a white box with its share (or "?" at a
  // bike signal we can't read), and a small grey dot for a corner with no score. Zoomed out a "?" is a grey dot too, so a square is always a share.
  var KIND = function (sfx) { return sfx === "-none" ? ["in", ["get", "c"], ["literal", ["none", "ask"]]] : sfx === "-box" ? ["in", ["get", "c"], ["literal", ["share", "ask"]]] : ["==", ["get", "c"], "level"]; };
  var SFX = ["-none", "", "-n", "-box"];
  // features(d, point(i), props(i)): one point per corner the map has. Props ride along.
  function features(d, point, props) {
    var F = [];
    d.r.forEach(function (_, i) {
      var at = point(i); if (!at) return;
      var m = mark(d, i), q = props ? props(i) : {}; q.c = m.c; q.v = m.v; q.t = m.label; q.u = m.c === "level" && m.lo !== m.hi ? 1 : 0;
      F.push({ type: "Feature", properties: q, geometry: { type: "Point", coordinates: at } });
    });
    return { type: "FeatureCollection", features: F };
  }
  // Adds source src and its layers (src + SFX), the discs and dots under layer `under` and the numbers on top. stops:
  // [[zoom, radius], ...] of a level's disc. numFrom: the zoom the numbers start at, 15 unless given.
  function addTo(map, src, data, under, stops, numFrom) {
    var n = 32, c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = n;
    g.fillStyle = "#ffffff"; g.strokeStyle = "#444444"; g.lineWidth = 3; g.fillRect(2, 2, n - 4, n - 4); g.strokeRect(2.5, 2.5, n - 5, n - 5);
    map.addImage(src + "-boximg", g.getImageData(0, 0, n, n), { pixelRatio: 2, stretchX: [[8, 24]], stretchY: [[8, 24]], content: [5, 4, 27, 28] });
    // zoomed out, a share is a small white square about the size of a disc
    var sm = document.createElement("canvas"), h = sm.getContext("2d"); sm.width = sm.height = 12;
    h.fillStyle = "#ffffff"; h.strokeStyle = "#444444"; h.lineWidth = 3; h.fillRect(1, 1, 10, 10); h.strokeRect(1.5, 1.5, 9, 9);
    map.addImage(src + "-boxsm", h.getImageData(0, 0, 12, 12), { pixelRatio: 2 });
    // Two corners too close for both numbers print the harder one's; the other keeps its disc until the map is closer.
    // a level with a range prints on a pill of its color, wide enough for "1 to 2"
    COLORS.forEach(function (col, k) {
      var pc = document.createElement("canvas"), q = pc.getContext("2d"); pc.width = pc.height = 36;
      q.fillStyle = "#ffffff"; q.beginPath(); q.arc(18, 18, 18, 0, 7); q.fill(); q.fillStyle = col; q.beginPath(); q.arc(18, 18, 15.5, 0, 7); q.fill();
      map.addImage(src + "-pill" + (k + 1), q.getImageData(0, 0, 36, 36), { pixelRatio: 2, stretchX: [[17, 19]], stretchY: [[17, 19]], content: [8, 5, 28, 31] });
    });
    map.addSource(src, { type: "geojson", data: data });
    var size = function (f) { return ["interpolate", ["linear"], ["zoom"]].concat(stops.reduce(function (e, z) { return e.concat([z[0], z[1] * f]); }, [])); };
    var ring = ["interpolate", ["linear"], ["zoom"], 11, 0.3, 14, 1, 17, 1.4], font = ["Noto Sans Bold"];
    map.addLayer({ id: src + "-none", type: "circle", source: src, filter: KIND("-none"), paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"]].concat(stops.reduce(function (e, z) { return e.concat([z[0], Math.max(1.5, z[1] * 0.6)]); }, [])), "circle-color": NONE, "circle-stroke-color": "#ffffff", "circle-stroke-width": ring } }, under);
    map.addLayer({ id: src, type: "circle", source: src, filter: KIND(""), layout: { "circle-sort-key": ["get", "v"] }, paint: { "circle-radius": size(1), "circle-color": ["match", ["get", "v"], 1, COLORS[0], 2, COLORS[1], 3, COLORS[2], COLORS[3]], "circle-stroke-color": "#ffffff", "circle-stroke-width": ring } }, under);
    map.addLayer({ id: src + "-n", type: "symbol", source: src, minzoom: numFrom || 15, filter: KIND("-n"), layout: { "text-field": ["get", "t"], "text-font": font, "text-size": 11, "text-padding": 0, "icon-padding": 0, "symbol-sort-key": ["-", 0, ["get", "v"]],
      "icon-image": ["case", ["==", ["get", "u"], 1], ["concat", src + "-pill", ["to-string", ["get", "v"]]], ""], "icon-text-fit": "both", "icon-text-fit-padding": [1, 2, 1, 2] }, paint: { "text-color": ["case", ["==", ["get", "v"], 1], "#111111", "#ffffff"] } });
    map.addLayer({ id: src + "-box", type: "symbol", source: src, filter: KIND("-box"), layout: { "icon-image": ["step", ["zoom"], src + "-boxsm", 14, src + "-boximg"], "icon-text-fit": "both", "icon-text-fit-padding": [1, 3, 1, 3], "icon-allow-overlap": true, "text-allow-overlap": true, "symbol-sort-key": ["case", ["==", ["get", "c"], "share"], 1, 0],
      "text-field": ["step", ["zoom"], "", 14, ["get", "t"]], "text-font": font, "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11, 17, 13] }, paint: { "text-color": "#1d1d1d", "icon-opacity": ["step", ["zoom"], ["case", ["==", ["get", "c"], "ask"], 0, 1], 14, 1] } });
    // The numbers and boxes stay over the basemap's street names, so a name that would run under one is left out
    // (the map places its top layers first) and the two never print on each other.
    var top = [src + "-n", src + "-box"];
    function lift() {
      var ls = map.getStyle().layers, last = 0; ls.forEach(function (l, k) { if (/^highway-name-/.test(l.id) || /^st-lab/.test(l.id)) last = k; });
      top.forEach(function (id) { if (map.getLayer(id) && ls.findIndex(function (l) { return l.id === id; }) < last) map.moveLayer(id); });
    }
    map.on("sfbasemap", lift); map.on("styledata", lift); lift();
  }
  return { COLORS: COLORS, NONE: NONE, LEVELS: LEVELS, SFX: SFX, KIND: KIND, mark: mark, legendHtml: legendHtml, stripHtml: stripHtml, panel: panel, features: features, addTo: addTo };
}

export const BIKE_CORNERS_CSS = `<style>
.bc-new { display: inline-block; font-size: 10.5px; font-weight: 600; text-transform: none; letter-spacing: 0; color: #444; border: 1px solid #8a9099; border-radius: 9px; padding: 1px 7px; margin-left: 4px; white-space: nowrap; }
.bc-lv, .bc-oth, .bc-unk { list-style: none; margin: 4px 0 8px; padding: 0; font-size: 12px; line-height: 1.3; }
.bc-lv { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; font-size: 11px; }
.bc-note { font-size: 12px; line-height: 1.35; color: #444; margin: 0 0 8px; }
.bc-key .sk-e { display: none; }
.seq-key + .bc-lv { margin-top: 3px; }
.bc-chip { display: inline-block; min-width: 18px; height: 18px; border-radius: 9px; color: #fff; font-size: 11px; font-weight: 700; line-height: 18px; text-align: center; }
.bc-lv b { display: block; }
.bc-body > dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 12px; margin: 8px 0 12px; font-size: 13px; }
.bc-body dt { color: #555; }
.bc-body dd { margin: 0; }
.bc-body > dl dd { font-weight: 700; }
.bc-oth li { display: flex; align-items: flex-start; gap: 7px; margin: 4px 0; }
.bc-box { box-sizing: border-box; min-width: 34px; text-align: center; font-weight: 700; font-size: 11px; line-height: 15px; background: #fff; color: #1d1d1d; border: 1.5px solid #444; border-radius: 3px; }
.bc-dot { width: 9px; height: 9px; border-radius: 50%; margin: 3px 12.5px 0; flex: none; }
.bc-unk { list-style: disc; padding-left: 18px; font-size: 13px; }
.bc-unk li { margin: 3px 0; }
</style>`;

export const BIKE_CORNERS_JS = `<script>window.bikeCorners = (${bikeCorners.toString()})(${seqKeyHtml.toString()});</script>`;
export const BIKE_CORNERS_HEAD = BIKE_CORNERS_CSS + BIKE_CORNERS_JS;
