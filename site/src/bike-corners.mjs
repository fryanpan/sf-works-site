// The words, colours and panel of the trial layer that says how comfortable a corner is to ride through, in one place so
// every map that draws site/data/comfort-map/bike-corners.json (tools/travel/bike-corners.py) says the same thing.
// The two measures stay apart: a level (who a crossing with no signal suits, Furth 2026) and a share of people (signals
// with a design people rated on video, Portland State). Method and limits: lib/bike_corners.py.
//
// BIKE_CORNERS_JS puts window.bikeCorners on a page: { COLORS, LEVELS, mark(d, i), legendHtml(), panel(d, i, title), features(), addTo() }.

/** Plain browser code (ES5, no imports): it's turned into text for the page below. */
export function bikeCorners() {
  // One sequential blue ramp, the hardest crossing darkest, apart from the purple and orange of the streets' shares.
  var COLORS = ["#6fa3c7", "#3a7fb0", "#1d5a8c", "#0b2a4a"];
  var LEVELS = ["Children", "Most adults", "Confident riders", "Only the most assertive"];
  var SUITS = ["Suits children", "Suits most adults", "Suits confident riders", "Suits only the most assertive riders"];
  var NONE = "#9aa1a9";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function share(s) { return s.alone === s.turning ? s.alone + "%" : Math.min(s.alone, s.turning) + " to " + Math.max(s.alone, s.turning) + "%"; }
  function why(d, i) { return d.why[i] < 0 ? null : d.why_codes[d.why[i]]; }

  // What the map draws at corner i: { c: "level", "share", "ask" (a bike signal we can't read) or "none", v: the level
  // or 0, label: what the mark prints }.
  function mark(d, i) {
    var r = d.results[d.r[i]];
    if (r >= "1" && r <= "4") return { c: "level", v: +r, label: r };
    if (r !== "none") return { c: "share", v: 0, label: share(d.meta.survey[r]) };
    return why(d, i) === "bike_signal" ? { c: "ask", v: 0, label: "?" } : { c: "none", v: 0, label: "" };
  }

  function legendHtml() {
    return '<h2 class="bc-h">Who a Crossing Suits <span class="bc-new">New and uncertain</span></h2>' +
      '<ul class="bc-lv">' + LEVELS.map(function (l, k) { return '<li><span class="sw" style="background:' + COLORS[k] + '"></span><b>' + (k + 1) + "</b> " + l + "</li>"; }).join("") + "</ul>" +
      '<ul class="bc-oth"><li><span class="bc-box">63%</span>Share comfortable in a survey</li><li><span class="bc-box">?</span>Bike signal, timing unknown</li><li><span class="bc-dot" style="background:' + NONE + '"></span>Not scored</li></ul>';
  }

  function link(u, t) { return '<a href="' + u + '" target="_blank" rel="noopener">' + t + "</a>"; }
  function dl(L) { return "<dl>" + L.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>"; }).join("") + "</dl>"; }
  var TRAFFIC = { count: "counted", estimate: "estimated", typical: "typical for this kind of street" };

  // One corner's panel: what it got, what that rests on, what we don't know. title(): the page's own street-name case.
  // { control, big, sub, html }: the caller puts its own heading above.
  function panel(d, i, title) {
    var m = mark(d, i), M = d.meta, nm = function (k) { return esc(title(d.names[k])); }, des = d.d[i] || [], unk = [], body = "";
    var control = ["No signal or stop signs on our list", "Stop signs on some streets", "All-way stop", "Signal"][d.control[i]];
    var out = { control: control, streets: d.s[i].map(nm) };
    if (m.c === "level") {
      var x = d.x[i], top = x[0];
      out.big = "Level " + m.v; out.sub = SUITS[m.v - 1]; out.color = COLORS[m.v - 1];
      body += "<p>The hardest crossing here sets the level. It comes from how long a rider waits for a safe gap: " + link(M.cite.level, "Peter Furth's 2026 crossing levels") + ".</p>";
      body += x.map(function (r, k) {
        var gap = r[2] === "gap";
        var rows = !gap ? [["Cars", "They have a stop sign, so you go first"]] : [["Lanes", r[3]], ["Cars a day", "About " + num(r[4]) + ", " + TRAFFIC[r[5]]],
          ["Speed", "85% of cars go " + r[6] + " mph or less, " + (r[7] === "count" ? "measured" : "estimated from the limit")]].concat(r[8] ? [["Island", "Yes, depth unknown"]] : []);
        return '<details class="xing' + (k === 0 ? " hard" : "") + '" data-x="' + esc(d.names[r[0]]) + '"' + (k === 0 ? " open" : "") + '><summary><span class="xn">Crossing ' + nm(r[0]) + '</span><span class="xv">Level ' + r[1] + "</span></summary>" + dl(rows) + "</details>";
      }).join("");
      if (top[2] === "gap") {
        if (top[5] !== "count") unk.push("Nobody has counted cars on this block" + (top[10] && top[10][0] !== top[10][1] ? ". Across our estimate's range it's level " + top[10][0] + " to " + top[10][1] : "") + ".");
        if (top[9] && top[9] < top[1]) unk.push(nm(top[0]) + " is divided. If there's a 6 foot space to wait in the middle, this is level " + top[9] + ".");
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
      body += "<p>" + esc(d.why_text[d.why[i]]) + "</p>";
      if (w === "bike_signal") body += "<p>If they do, the share comfortable in the " + link(M.cite.share, "Portland State survey") + " is " + M.bike_signal_share + "%.</p>";
      if (w === "part") des.forEach(function (q) { if (q[0] === "corner" && q[2].length) body += "<p>Protected: " + q[2].join(", ") + " corner" + (q[2].length > 1 ? "s" : "") + ".</p>"; });
      if (w === "misfit") des.forEach(function (q) { if (q[3] === "no_lane") body += "<p>It has a " + esc((M.survey[q[0]] || {}).label || "").toLowerCase() + " on " + nm(q[1]) + ", but the city's map shows no one-way protected lane there.</p>"; });
    }
    if (unk.length) body += '<h2>What We Don\'t Know</h2><ul class="bc-unk"><li>' + unk.join("</li><li>") + "</li></ul>";
    out.html = body;
    return out;
  }

  // ---- the marks, drawn the same on every map: a disc with its level on it, a white box with its share (or "?" at a
  // bike signal we can't read), and a small grey dot for a corner with no score.
  var KIND = function (sfx) { return sfx === "-none" ? ["==", ["get", "c"], "none"] : sfx === "-box" ? ["in", ["get", "c"], ["literal", ["share", "ask"]]] : ["==", ["get", "c"], "level"]; };
  var SFX = ["-none", "", "-n", "-box"];
  // features(d, point(i), props(i)): one point per corner the map has. Props ride along.
  function features(d, point, props) {
    var F = [];
    d.r.forEach(function (_, i) {
      var at = point(i); if (!at) return;
      var m = mark(d, i), q = props ? props(i) : {}; q.c = m.c; q.v = m.v; q.t = m.label;
      F.push({ type: "Feature", properties: q, geometry: { type: "Point", coordinates: at } });
    });
    return { type: "FeatureCollection", features: F };
  }
  // Adds source src and its layers (src + SFX) under layer `under`. stops: [[zoom, radius], ...] of a level's disc.
  function addTo(map, src, data, under, stops) {
    var n = 32, c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = n;
    g.fillStyle = "#ffffff"; g.strokeStyle = "#444444"; g.lineWidth = 3; g.fillRect(2, 2, n - 4, n - 4); g.strokeRect(2.5, 2.5, n - 5, n - 5);
    map.addImage(src + "-boximg", g.getImageData(0, 0, n, n), { pixelRatio: 2, stretchX: [[8, 24]], stretchY: [[8, 24]], content: [5, 4, 27, 28] });
    // zoomed out, a share is a small white square about the size of a disc
    var sm = document.createElement("canvas"), h = sm.getContext("2d"); sm.width = sm.height = 12;
    h.fillStyle = "#ffffff"; h.strokeStyle = "#444444"; h.lineWidth = 3; h.fillRect(1, 1, 10, 10); h.strokeRect(1.5, 1.5, 9, 9);
    map.addImage(src + "-boxsm", h.getImageData(0, 0, 12, 12), { pixelRatio: 2 });
    map.addSource(src, { type: "geojson", data: data });
    var size = function (f) { return ["interpolate", ["linear"], ["zoom"]].concat(stops.reduce(function (e, z) { return e.concat([z[0], z[1] * f]); }, [])); };
    var ring = ["interpolate", ["linear"], ["zoom"], 11, 0.3, 14, 1, 17, 1.4], font = ["Noto Sans Bold"];
    map.addLayer({ id: src + "-none", type: "circle", source: src, minzoom: 13, filter: KIND("-none"), paint: { "circle-radius": size(0.6), "circle-color": NONE, "circle-stroke-color": "#ffffff", "circle-stroke-width": ring } }, under);
    map.addLayer({ id: src, type: "circle", source: src, filter: KIND(""), layout: { "circle-sort-key": ["get", "v"] }, paint: { "circle-radius": size(1), "circle-color": ["match", ["get", "v"], 1, COLORS[0], 2, COLORS[1], 3, COLORS[2], COLORS[3]], "circle-stroke-color": "#ffffff", "circle-stroke-width": ring } }, under);
    map.addLayer({ id: src + "-n", type: "symbol", source: src, minzoom: 15, filter: KIND("-n"), layout: { "text-field": ["get", "t"], "text-font": font, "text-size": 11, "text-allow-overlap": true }, paint: { "text-color": ["case", ["==", ["get", "v"], 1], "#111111", "#ffffff"] } }, under);
    map.addLayer({ id: src + "-box", type: "symbol", source: src, filter: KIND("-box"), layout: { "icon-image": ["step", ["zoom"], src + "-boxsm", 14, src + "-boximg"], "icon-text-fit": "both", "icon-text-fit-padding": [1, 3, 1, 3], "icon-allow-overlap": true, "text-allow-overlap": true, "symbol-sort-key": ["case", ["==", ["get", "c"], "share"], 1, 0],
      "text-field": ["step", ["zoom"], "", 14, ["get", "t"]], "text-font": font, "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11, 17, 13] }, paint: { "text-color": "#1d1d1d", "icon-opacity": ["step", ["zoom"], ["case", ["==", ["get", "c"], "ask"], 0, 1], 13, 1] } }, under);
  }
  return { COLORS: COLORS, NONE: NONE, LEVELS: LEVELS, SFX: SFX, KIND: KIND, mark: mark, legendHtml: legendHtml, panel: panel, features: features, addTo: addTo };
}

export const BIKE_CORNERS_CSS = `<style>
.bc-new { display: inline-block; font-size: 10.5px; font-weight: 600; text-transform: none; letter-spacing: 0; color: #444; border: 1px solid #8a9099; border-radius: 9px; padding: 1px 7px; margin-left: 4px; white-space: nowrap; }
.bc-lv, .bc-oth, .bc-unk { list-style: none; margin: 4px 0 8px; padding: 0; font-size: 12px; line-height: 1.3; }
.bc-lv { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; }
.bc-lv .sw { display: block; width: auto; height: 12px; border-radius: 2px; margin: 0 0 3px; }
.bc-lv b { display: block; }
.bc-body > dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 12px; margin: 8px 0 12px; font-size: 13px; }
.bc-body dt { color: #555; }
.bc-body dd { margin: 0; }
.bc-body > dl dd { font-weight: 700; }
.bc-oth li { display: flex; align-items: center; gap: 7px; margin: 4px 0; }
.bc-box { box-sizing: border-box; min-width: 34px; text-align: center; font-weight: 700; font-size: 11px; line-height: 15px; background: #fff; color: #1d1d1d; border: 1.5px solid #444; border-radius: 3px; }
.bc-dot { width: 9px; height: 9px; border-radius: 50%; margin: 0 12.5px; flex: none; }
.bc-unk { list-style: disc; padding-left: 18px; font-size: 13px; }
.bc-unk li { margin: 3px 0; }
</style>`;

export const BIKE_CORNERS_JS = `<script>window.bikeCorners = (${bikeCorners.toString()})();</script>`;
export const BIKE_CORNERS_HEAD = BIKE_CORNERS_CSS + BIKE_CORNERS_JS;
