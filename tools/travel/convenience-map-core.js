// The convenience map's shared core: the trip types and colour scales, each block's
// verdict, the supervisor-district filter and its recounted shares, and the overview grid of small maps. The full map
// (convenience-map/index.html) and the overview embed (convenience-overview/index.html) both load this file, written
// next to the map by tools/travel/convenience-map.py from tools/travel/convenience-map-core.js.
(function () {
  var STEP = __STEP__;   // site/src/maplibre.mjs's outline coordinate step, so this decodes without MapLibre
  function decode(enc) {
    var out = [], x = 0, y = 0, k = 0;
    for (var r = 0; r < enc.n.length; r++) {
      var run = [];
      for (var i = 0; i < enc.n[r]; i++, k += 2) { x += enc.d[k]; y += enc.d[k + 1]; run.push([x / STEP, y / STEP]); }
      out.push(run);
    }
    return out;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function n0(x) { return Math.round(x).toLocaleString("en-US"); }

  window.CMCore = function (D) {
    var C = { D: D, esc: esc, n0: n0 };
    var KINDS = C.KINDS = D.kinds.map(function (k) { return k[0]; }), LABEL = C.LABEL = {};
    D.kinds.forEach(function (k) { LABEL[k[0]] = k[1]; });
    var MI = C.MI = {}; D.modes.forEach(function (m, i) { MI[m] = i; });
    var BEST = C.BEST = D.modes.length;       // index of the best comfortable option's ratio in a row cell
    MI.bt_c = BEST + 3; MI.btb_c = BEST + 4;   // work only, after its commuters and share: bike to transit, bike at both ends
    var P = C.P = D.params;
    // The competitive cuts. High school trips count within 2x the car and every other trip, elementary and middle
    // school included, within 1.5x (Bryan, 2026-12-04: "Sounds good, let's keep it at 1.5x for elementary and 2x for high
    // school", answering 1.5x for elementary and middle; the 2026-12-03 ruling had put every school trip at 2x). There is
    // no control to change them (2026-12-04). The build writes the figures at 1.5x at the top of map.json and at each other
    // cut in its own block ("cut2", "cut1.1"), held in ALTS by cut. C.CUT is the cut for every trip but high school and
    // C.SCUT for high school, C.alt and C.altS the ALTS block each reads (null for 1.5x); the car switch changes them (applyCut).
    // The "Resident has easy access to a car" switch (C.car, Bryan, 2026-12-03: "add a slider that says whether family already
    // owns a car? If so, make all of the places that have a 1.5x multiplier 1.1x") applies on top of the cuts:
    // whichever trips count at 1.5x count at 1.1x instead, and trips on another cut keep it (high school stays at 2x).
    var ALTS = {};
    Object.keys(D).forEach(function (k) { if (/^cut[0-9.]+$/.test(k) && D[k] && D[k].cut) ALTS[String(D[k].cut)] = D[k]; });
    var A2 = D.cut2 || null;   // the default's high school cut
    var CAR_CUT = 1.1, HAS_CAR = !!ALTS[String(CAR_CUT)];   // the switch shows only over a build with the 1.1x figures
    var SCUT_KINDS = C.SCUT_KINDS = { high: 1 };   // the trips on C.SCUT
    C.car = false;
    C.cutMode = A2 ? "" : String(P.competitive); C.CUT = P.competitive; C.SCUT = A2 ? A2.cut : P.competitive; C.alt = null; C.altS = A2;
    C.cutFor = function (k) { return SCUT_KINDS[k] ? C.SCUT : C.CUT; };
    var GROUPS = C.GROUPS = [["Work", ["work"]], ["School", ["elementary", "middle", "high"]], ["Errands", ["grocery", "major", "pharmacy", "clinic", "commercial", "post", "laundry", "hardware", "restaurant", "pizza", "coffee"]], ["Leisure", ["park", "park50", "ggp", "library"]], ["Train stations", ["bart", "caltrain"]]];
    (function () { var seen = {}; GROUPS.forEach(function (g) { g[1].forEach(function (k) { seen[k] = 1; }); }); var rest = KINDS.filter(function (k) { return !seen[k]; }); if (rest.length) GROUPS.push(["Other", rest]); })();
    var ORDER = C.ORDER = [], GROUP_OF = C.GROUP_OF = {};
    GROUPS.forEach(function (g) { g[1].forEach(function (k) { if (LABEL[k]) { ORDER.push(k); GROUP_OF[k] = g[0]; } }); });
    // The count overview's classes come from the data (bands() below), so blocks spread across them. They were fixed
    // as all, all but one, all but two and the rest, which fit seven trip types; with 21 no block reaches all of them and
    // nearly every block fell in the last class (Bryan, 2026-12-07: "why does this graph lump everything into 18 or
    // fewer? This doesn't show anything useful?"). Each class's colour is sampled from ColorBrewer YlGnBu, the ramp the
    // map's other keys use, so lightness carries the order and it reads under every colour-vision type.
    var NT = C.NT = D.kinds.length;
    var RAMP8 = C.RAMP8 = []; for (var c = 0; c <= NT; c++) RAMP8.push("#ffffcc");   // the colour for each count, set by bands()
    C.CBANDS = [];   // [low, high, label], highest first, set by bands()
    var YLGNBU7 = ["#ffffcc", "#c7e9b4", "#7fcdbb", "#41b6c4", "#1d91c0", "#225ea8", "#0c2c84"];
    // Up to seven classes of near-equal numbers of populated blocks, each a run of whole counts, over every block in the
    // city whatever the district (so a district's map reads on the city's scale). The arrays change in place, since the
    // page keeps references to them.
    function bands(COUNT) {
      var hist = RAMP8.map(function () { return 0; }), T = 0;
      COUNT.forEach(function (c, i) { if (D.pop[i] > 0) { hist[c]++; T++; } });
      var out = [], lo = -1, acc = 0, K = Math.min(7, hist.filter(function (h) { return h; }).length) || 1;
      for (var c = 0; c <= NT; c++) {
        if (!hist[c]) continue;
        if (lo < 0) lo = c;
        acc += hist[c];
        var rest = 0; for (var c2 = c + 1; c2 <= NT; c2++) rest += hist[c2];
        if (acc >= T * (out.length + 1) / K - 1e-9 || !rest) { out.push([lo, c]); lo = -1; }
      }
      C.CBANDS.length = 0;
      out.forEach(function (b, j) {
        var col = YLGNBU7[out.length === 1 ? 6 : Math.round(j * 6 / (out.length - 1))];
        for (var c = (j ? out[j - 1][1] + 1 : 0); c <= (j === out.length - 1 ? NT : b[1]); c++) RAMP8[c] = col;
        C.CBANDS.unshift([j ? out[j - 1][1] + 1 : 0, j === out.length - 1 ? NT : b[1], (b[0] === b[1] ? b[0] : b[0] + " to " + b[1]) + " of " + NT]);
      });
    }
    // The bands are fixed whatever the cutoff. The dark blue is 1.1x car time or less, "about as fast as driving", and the
    // ramp's biggest lightness step sits just above it (Bryan, 2026-12-03: "change the color scheme so the hue split
    // happens above 1.1x and 1.1x and below is 'about as fast as driving' and keeps the dark blue color"). The next step
    // down is at 1.5x, the cutoff for every trip but high school, so the default's competitive band (1.1x to 1.5x)
    // still reads apart from the paler ones above it; past that, lightness keeps the order. YlGnBu throughout.
    var RBANDS = C.RBANDS = [[CAR_CUT, "#0c2c84", "About as fast as driving"], [1.5, "#41b6c4", "Up to 1.5× car time"], [2.0, "#c7e9b4", "Up to 2×"],
                             [3.0, "#edf8b1", "Up to 3×"], [Infinity, "#ffffd9", "More than 3×"]];
    // the legend's line on the dark blue (Bryan, 2026-12-03, on the 1.1x threshold: what research shows it takes to shift a
    // member of a household where everyone who travels has a car)
    C.CAR_NOTE = "Research shows it takes 1.1× car time or less to shift someone in a household where everyone who travels has a car.";
    var NONE = C.NONE = "#a9a9a9";
    var NODATA = C.NODATA = "#ececec";   // work or high school with no trips in the source data
    C.NODATA_TXT = { work: "No commute data", high: "No SFUSD students counted" };
    var OUTSIDE = C.OUTSIDE = "#ececec";   // blocks outside the picked district
    // The mode checkboxes (Muni, Bike, Walk) as a bitmask, the build's subset bits: 1 Muni, 2 Bike, 4 Walk. Bike + transit
    // counts only with both checked. "best" is then the best comfortable option among the checked modes.
    var MBITS = C.MBITS = [["muni", 1, "Muni"], ["bike", 2, "Bike"], ["walk", 4, "Walk"]];
    var BEST_MODES = ["transit", "walk_c", "bike_c", "bt_c", "btb_c"];
    C.mask = 7;
    function allowed(m) { var M = C.mask; return m === "transit" ? !!(M & 1) : m === "bike_c" ? !!(M & 2) : m === "walk_c" ? !!(M & 4) : (m === "bt_c" || m === "btb_c") ? (M & 3) === 3 : true; }
    C.allowed = allowed;
    C.parseModes = function (v) { if (!v) return 7; var m = 0; String(v).split(",").forEach(function (t) { MBITS.forEach(function (b) { if (b[0] === t) m |= b[1]; }); }); return m || 7; };
    C.modesParam = function () { return C.mask === 7 ? null : MBITS.filter(function (b) { return C.mask & b[1]; }).map(function (b) { return b[0]; }).join(","); };

    function cell(i, k) { return D.rows[i][KINDS.indexOf(k)]; }
    function ratioOf(i, k, m) {
      var x = cell(i, k); if (!x) return null;
      if (m === "best") {
        if (C.mask === 7) return x[BEST];
        var sr = D.subset_ratio && D.subset_ratio[k];   // a spread trip: its middle trip's ratio among the checked modes
        if (sr) return sr[i] ? sr[i][C.mask - 1] : null;
        var c0 = x[MI.car], b = null; if (!c0) return null;
        BEST_MODES.forEach(function (q) { if (!allowed(q)) return; var v0 = x[MI[q]]; if (v0 != null && (b == null || v0 < b)) b = v0; });
        return b == null ? null : b / c0;
      }
      var c = x[MI.car], v = x[MI[m]];
      return v == null || !c ? null : v / c;
    }
    // A trip counts by its share (Bryan, 2026-12-04): the build's D.tshare holds, per cut, trip type and block, the
    // expected share of residents with a competitive comfortable trip by Muni, walk and bike, in percent (each tenth of
    // residents on the looser route of its band, any street for the most confident, up to 100%: convenience-map.py
    // BANDS and tier_share()). With several modes checked the share is the largest of theirs: under the step rule a
    // mode's competitive bands run from the loosest up, so the union is the longest run.
    var TS = D.tshare || null, TIX = { transit: 0, walk_c: 1, bike_c: 2 };
    function tierShare(i, k, m) {
      var a = TS && TS[String(C.cutFor(k))], v = a && a[k] ? a[k][i] : null;
      if (!v) return null;
      if (m === "best") { var b = 0; Object.keys(TIX).forEach(function (q) { if (allowed(q) && v[TIX[q]] > b) b = v[TIX[q]]; }); return b / 100; }
      return TIX[m] != null ? v[TIX[m]] / 100 : null;
    }
    C.tierShare = tierShare;
    // School trips count students (Bryan, 2026-12-02): a block's expected share of students with a competitive trip
    // by the mode. High school from the build's per-block shares; elementary and middle from D.tshare.
    var SCH = C.SCH = D.school ? { high: 1, elementary: 1, middle: 1 } : {};   // a preview over a build without student counts shades schools as before
    // The share's scale: eight even steps of 12.5 points, viridis reversed (Bryan, 2026-12-06:
    // "a sequential scale with about 8 steps, with clear hue shifts in the 50, 75% ranges. And make it work for color
    // blind folks"). Lightness falls step by step from pale yellow to dark purple, so the order reads under protanopia,
    // deuteranopia and tritanopia alike; the hue turns green to teal at 50% and blue to purple at 75%. Each step is
    // [upper bound, colour, label]; v <= the bound takes the step, so 0% sits in the first.
    var SRAMP = C.SRAMP = ["#f1e51d", "#95d840", "#44bf70", "#1f9f88", "#287d8e", "#375a8c", "#46307e", "#440154"];
    var SBANDS = C.SBANDS = SRAMP.map(function (c, j) { return [(j + 1) / 8, c, (j * 12.5) + "–" + ((j + 1) * 12.5) + "%"]; });
    C.SCALE_TITLE = "% of people free to not drive";
    // the scale as one horizontal bar of its eight steps, with 0, 25, 50, 75 and 100% under the step edges
    C.scaleHTML = function () {
      return '<div class="sbar" role="img" aria-label="' + esc(C.SCALE_TITLE + ": eight steps from 0% (pale yellow) to 100% (dark purple)") + '">' +
        SBANDS.map(function (b) { return '<span style="background:' + b[1] + '" title="' + esc(b[2]) + '"></span>'; }).join("") + '</div><div class="sticks">' +
        [0, 25, 50, 75, 100].map(function (v) { return '<span style="left:' + v + '%">' + v + "%</span>"; }).join("") + "</div>";
    };
    function schShare(i, k, m) {
      if (!cell(i, k)) return null;
      if (k === "high" && m === "best" && C.mask !== 7 && D.subsets) { var s = (C.altS ? C.altS.subsets : D.subsets).high[i]; return s ? s[C.mask - 1] / 1000 : null; }
      if (k === "high") { var a = C.altS ? C.altS.high_share[m] : D.school && D.school.high.share[m]; return a ? a[i] : null; }
      if (TS) return tierShare(i, k, m) || 0;
      var r = ratioOf(i, k, m); return r != null && r <= C.cutFor(k) + 1e-9 ? 1 : 0;
    }
    function schWeight(i, k) { return k === "high" ? (D.school.high.students[i] || 0) : D.pop[i]; }
    // a colour dark enough for text on white (contrast 4.5:1 or more), kept in its hue by scaling all three channels
    C.textOn = function (hex) {
      var c = [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); });
      function lum(rgb) { return rgb.map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }).reduce(function (s, x, i) { return s + x * [0.2126, 0.7152, 0.0722][i]; }, 0); }
      for (var f = 1; f > 0.2 && 1.05 / (lum(c.map(function (x) { return x * f; })) + 0.05) < 4.5; f -= 0.02);
      return "#" + c.map(function (x) { return ("0" + Math.round(x * f).toString(16)).slice(-2); }).join("");
    };
    function scolor(v) { if (v == null) return NODATA; for (var j = 0; j < SBANDS.length; j++) if (v <= SBANDS[j][0] + 1e-9) return SBANDS[j][1]; return SBANDS[SBANDS.length - 1][1]; }
    function rcolor(r, cut) {   // cut: the trip's cutoff in use; a block past it never takes a counted shade, so the car switch moves the map
      if (r == null) return NONE;
      for (var j = 0; j < RBANDS.length; j++) if (r <= RBANDS[j][0] + 1e-9) return cut != null && r > cut + 1e-9 && RBANDS[j][0] <= 1.5 ? RBANDS[2][1] : RBANDS[j][1];
      return NONE;
    }
    // a bike trip dropped because the comfortable walk is as quick (the build's bike_rule): its own shade and legend
    // line, so the map doesn't read it as "no trip"
    var WALKQ = C.WALKQ = "#d6dde4";
    function walkQuicker(i, k) { return !!(D.walk_quicker && (D.walk_quicker[i] >> KINDS.indexOf(k)) & 1); }
    C.walkQuicker = walkQuicker;
    // Work is shaded like school: by the share of the block group's commuters whose own commute is competitive, from the
    // spread of commutes (LODES), not by one middle commute's ratio, which read "No trip within 60 min" for a block where
    // most commuters can't bike to work but four in ten can (Bryan, 2026-12-04: "I thought work was taking into account
    // distribution of work trips from each location"). SHARE: the trip types shaded by a share.
    var SHARE = C.SHARE = { work: 1 }; Object.keys(SCH).forEach(function (k) { SHARE[k] = 1; });
    // Every trip type is shaded by its share once the build carries D.tshare (Bryan, 2026-12-04: "don't have a 70%
    // cutoff for comfort"): a block's colour is the share of its residents free to not drive, each counted by how
    // comfortable their own route is, not the 70% route's time against the car.
    if (TS) KINDS.forEach(function (k) { SHARE[k] = 1; });
    var MODE_BIT = { transit: 1, bike_c: 2, walk_c: 4 };
    // a block's share of its trips that are competitive by mode m ("best": the best comfortable option among the checked
    // modes). For work, one mode alone is the subset holding only it, so "best" with one box checked equals that mode.
    function shareOf(i, k, m) {
      if (k !== "work") return schShare(i, k, m);
      var x = cell(i, k); if (!x) return null;
      if (m === "best") return workShare(i, x);
      var s = (C.alt ? C.alt.subsets : D.subsets), b = MODE_BIT[m];
      return s && b && s.work[i] ? s.work[i][b - 1] / 1000 : null;
    }
    // the block's weight in a share: students for high school, commuters for work (its block group's), else residents
    function shareWeight(i, k) { var x = cell(i, k); return k === "work" ? (x ? x[BEST + 1] : 0) : schWeight(i, k); }
    // with Bike checked, a block whose ride the walk beats says so under "best" as under the bike alone, so one checked
    // box draws the same map either way
    function bikeWhy(m) { return m === "bike_c" || (m === "best" && allowed("bike_c")); }
    function colorFor(i, k, m) {
      if (!cell(i, k)) return NODATA;
      if (SHARE[k]) return scolor(shareOf(i, k, m));
      var r = ratioOf(i, k, m);
      if (r == null && bikeWhy(m) && walkQuicker(i, k)) return WALKQ;
      return rcolor(r, C.cutFor(k));
    }
    C.cell = cell; C.ratioOf = ratioOf; C.schShare = schShare; C.schWeight = schWeight; C.scolor = scolor; C.rcolor = rcolor; C.colorFor = colorFor;
    C.shareOf = shareOf; C.shareWeight = shareWeight; C.bikeWhy = bikeWhy;

    // block outlines, the city's extent, and the mainland extent the thumbnails frame
    var runs = C.runs = decode({ n: D.outlines.n, d: D.outlines.d }), polys = C.polys = [], k0 = 0;
    for (var i = 0; i < D.pop.length; i++) {
      polys.push(D.outlines.shape[i].map(function (rings) { var p = runs.slice(k0, k0 + rings); k0 += rings; return p; }));
    }
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    runs.forEach(function (r) { r.forEach(function (p) { if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }); });
    C.BOUNDS = [[minX, minY], [maxX, maxY]];
    // The thumbnails frame the mainland only: Treasure and Yerba Buena Islands (north of 37.80, east of -122.38, where the
    // mainland's shore is farther west) would take a sixth of each.
    function island(p) { return p[1] > 37.80 && p[0] > -122.38; }
    var mX1 = -1e9, mY1 = -1e9, ISLAND = polys.map(function (ps) { return island(ps[0][0][0]); });
    runs.forEach(function (r) { r.forEach(function (p) { if (island(p)) return; if (p[0] > mX1) mX1 = p[0]; if (p[1] > mY1) mY1 = p[1]; }); });

    // each block's supervisor district, by the centre of its outline
    function inRing(x, y, ring) { var c = false; for (var a = 0, b = ring.length - 1; a < ring.length; b = a++) { var p = ring[a], o = ring[b]; if ((p[1] > y) !== (o[1] > y) && x < (o[0] - p[0]) * (y - p[1]) / (o[1] - p[1]) + p[0]) c = !c; } return c; }
    function inMulti(x, y, mp) { return mp.some(function (poly) { if (!inRing(x, y, poly[0])) return false; for (var h = 1; h < poly.length; h++) if (inRing(x, y, poly[h])) return false; return true; }); }
    var DIST = C.DIST = [], DBOX = C.DBOX = {};
    polys.forEach(function (ps) {
      var ring = ps[0][0], x = 0, y = 0; ring.forEach(function (p) { x += p[0]; y += p[1]; }); x /= ring.length; y /= ring.length;
      var hit = null; (D.districts || []).forEach(function (d) { if (hit == null && inMulti(x, y, d.c)) hit = d.d; });
      DIST.push(hit);
      // a district's extent is its populated blocks' (District 4's boundary takes in the Farallon Islands)
      if (hit != null) { var b = DBOX[hit] || (DBOX[hit] = [1e9, 1e9, -1e9, -1e9]); ps.forEach(function (poly) { poly[0].forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); }); }
    });
    C.districtOptions = function () { return '<option value="0">All of SF</option>' + (D.districts || []).map(function (d) { return '<option value="' + d.d + '">District ' + d.d + "</option>"; }).join(""); };
    C.parseDistrict = function (v) { return /^([1-9]|1[01])$/.test(v || "") ? +v : 0; };

    // headline counts. Every count is over the residents in view: all of SF, or the blocks whose centre is in the picked
    // district (C.IN). Work is counted by commuter: each home block group once, its commuters and the share of them with
    // a competitive option.
    C.district = 0;
    // a work block group's share of commuters with a competitive option among the checked modes
    function workShare(i, x) {
      if (C.mask === 7 || !D.subsets) return C.alt ? C.alt.work_share[i] : x[BEST + 2];
      var s = (C.alt ? C.alt.subsets : D.subsets).work[i]; return s ? s[C.mask - 1] / 1000 : 0;
    }
    // each block's expected count of trip types with a competitive comfortable trip among the checked modes: the sum
    // of its shares, rounded to a whole number for the shading
    function counts() {
      return D.pop.map(function (p, i) {
        var n = 0;
        KINDS.forEach(function (k, ki) {
          var x = D.rows[i][ki]; if (!x) return;
          if (k === "work") n += workShare(i, x) || 0;
          else if (SCH[k]) n += schShare(i, k, "best") || 0;
          else if (TS) n += tierShare(i, k, "best") || 0;
          else { var r = ratioOf(i, k, "best"); n += r != null && r <= C.cutFor(k) + 1e-9 ? 1 : 0; }
        });
        return Math.round(n);
      });
    }
    function recount() {
      var IN = C.IN, POP = C.POP = D.pop.map(function (p, i) { return IN[i] ? p : 0; });
      var byCount = C.byCount = RAMP8.map(function () { return 0; });
      var COUNT = C.COUNT = counts();
      bands(COUNT);
      COUNT.forEach(function (c, i) { byCount[c] += POP[i]; });
      var perKind = C.perKind = {};
      KINDS.forEach(function (k) {
        var y = 0, n = 0;
        if (SCH[k]) { POP.forEach(function (p, i) { if (!IN[i] || !cell(i, k)) return; var wgt = schWeight(i, k); n += wgt; y += wgt * schShare(i, k, "best"); }); perKind[k] = [y, n]; return; }
        POP.forEach(function (p, i) {
          if (!cell(i, k)) return; n += p;
          if (TS) { y += p * (tierShare(i, k, "best") || 0); return; }
          var r = ratioOf(i, k, "best"); if (r != null && r <= C.cutFor(k) + 1e-9) y += p;
        }); perKind[k] = [y, n];
      });
      if (!C.district && C.mask === 7) { C.WS = C.alt ? C.alt.work_commuter_share : D.work_commuter_share; C.WC = D.commuters; return; }
      var seen = {}, wy = 0, wn = 0, kw = KINDS.indexOf("work");
      for (var i = 0; i < D.pop.length; i++) { var x = IN[i] && D.rows[i][kw], g = D.geoid[i].slice(0, 12); if (!x || seen[g]) continue; seen[g] = 1; wn += x[BEST + 1]; wy += x[BEST + 1] * workShare(i, x); }
      C.WS = wn ? wy / wn : 0; C.WC = wn;
    }
    C.setDistrict = function (d) { C.district = d || 0; C.IN = DIST.map(function (x) { return !C.district || x === C.district; }); recount(); };
    C.setDistrict(0);
    C.setModes = function (m) { C.mask = m || 7; recount(); };
    // With the car switch on, a cut of 1.5x reads as 1.1x
    function eff(c) { return C.car && c === P.competitive ? CAR_CUT : c; }
    function cutsLabel(o, s) { return o === s ? o + "× for all trips" : "High school " + s + "×, others " + o + "×"; }
    function applyCut() {
      var o = C.cutMode === "" ? P.competitive : +C.cutMode, s = C.cutMode === "" && A2 ? A2.cut : o;
      C.CUT = eff(o); C.SCUT = eff(s);
      C.alt = C.CUT === P.competitive ? null : ALTS[String(C.CUT)];
      C.altS = C.SCUT === P.competitive ? null : ALTS[String(C.SCUT)];
      recount();
    }
    // The cuts are fixed: high school 2x, every other trip 1.5x. There is no cutoff select (Bryan, 2026-12-04: "Never asked
    // for an advanced cutoff option that works like this. Remove this."), and an old link's cut= or adv= is ignored.
    applyCut();
    // the cuts in use, as About names them
    C.cutLabel = function () { return cutsLabel(C.CUT, C.SCUT); };
    // The switch: on, every trip the cutoff puts at 1.5x counts at 1.1x. The cutoff picked is kept, so turning the switch
    // off returns to it, and the select shows the cut actually in use (a picked 1.5x for all trips shows as 1.1x).
    C.hasCar = HAS_CAR;
    C.setCar = function (on) { C.car = !!on && HAS_CAR; applyCut(); };
    C.parseCar = function (v) { return v === "1"; };
    C.carParam = function () { return C.car ? "1" : null; };
    C.workShare = workShare;
    // a trip type's headline, people first (Bryan, 2026-10-08), as HTML for the line above the map and as short words
    // for the phone's control bar: "412,000 residents (52%) free to not drive", and "412,000 (52%)"
    C.figure = function (k) {
      var pk = k === "work" ? [C.WS * C.WC, C.WC] : C.perKind[k], pc = pk[1] ? Math.round(100 * pk[0] / pk[1]) : 0;
      var who = k === "work" ? "commuters" : k === "high" ? "students" : "residents";
      return { html: "<b>" + n0(pk[0]) + "</b> " + who + ' <span class="pc">(' + pc + "%)</span> free to not drive", say: n0(pk[0]) + " (" + pc + "%)" };
    };
    // a trip type's share free to not drive, in whole percent
    C.pct = function (k) { var pk = k === "work" ? [C.WS, 1] : C.perKind[k]; return pk[1] ? Math.round(100 * pk[0] / pk[1]) : 0; };
    // a tile's short name (Bryan, 2026-12-06: "Large parks (no need for > 50 acres)"), and a few more cut to fit one
    // line on a narrow tile
    var SHORT = { park50: "Large parks", grocery: "Any grocery", major: "Supermarket", elementary: "Elementary", middle: "Middle", commercial: "Shops", clinic: "Doctor", coffee: "Coffee", ggp: "GG Park", hardware: "Hardware", bart: "BART", caltrain: "Caltrain" };
    C.short = function (k) { return SHORT[k] || LABEL[k]; };
    // the single map's title, "Who has a Safe and Convenient Way to <destination>" (Bryan, 2026-12-06),
    // each destination as it reads after "Way to"
    var TO = C.TO = { work: "Work", elementary: "Elementary School", middle: "Middle School", high: "High School", grocery: "a Grocery Store",
      major: "a Major Grocery Store", pharmacy: "a Pharmacy", clinic: "a Doctor or Clinic", commercial: "Shops and Services", post: "a Post Office",
      laundry: "a Laundromat", hardware: "a Hardware Store", restaurant: "a Restaurant", pizza: "Get Pizza", coffee: "a Coffee Shop", park: "a Park",
      park50: "a Large Park", ggp: "Golden Gate Park", library: "a Library", bart: "BART", caltrain: "Caltrain" };
    C.wayTitle = function (k) { return "Who has a Safe and Convenient Way to " + (TO[k] || LABEL[k]) + (C.district ? " from District " + C.district : ""); };
    C.shareText = function (k) {
      var pk = C.perKind[k], pc = pk[1] ? Math.round(100 * pk[0] / pk[1]) : 0;
      return k === "work" ? Math.round(100 * C.WS) + "%</b> of commuters" : pc + "%</b> of " + (k === "high" ? "students" : "residents");
    };

    // the overview: one small map per trip type, the blocks drawn on a canvas with no basemap, plus the colour key.
    // opts.tile(k) gives a tile's tag ("button" or an <a> with its href); opts.hint is the key's last line.
    C.grid = function (box, opts) {
      // opts.compact: each tile labelled "Work" left and "56%" right over a 0-100% share bar, no group name, no key cell (the full map's grid,
      // whose key sits in its side column: Bryan, 2026-12-06)
      if (!box.dataset.built) {
        box.innerHTML = (opts.kinds || ORDER).map(function (k) {   // opts.kinds: a subset, in the order given
          var open = opts.href ? '<a class="sm" data-k="' + k + '" href="' + esc(opts.href(k)) + '" target="_self">' : '<button type="button" class="sm" data-k="' + k + '">';
          var head = opts.compact ? '<h3 class="one"><span class="nm">' + esc(C.short(k)) + '</span><span class="pc"></span></h3><div class="pbar"><i></i></div>' : '<p class="g">' + esc(GROUP_OF[k]) + '</p><h3>' + esc(LABEL[k]) + '</h3><p class="n"></p>';
          return open + head + '<div class="cw"><canvas></canvas></div>' + (opts.href ? "</a>" : "</button>");
        }).join("") + (opts.compact ? "" : '<div class="sm key-cell"><h3>' + (TS ? "Share free to not drive" : "Best comfortable option vs. car") + '</h3><ul class="key"></ul><p class="kn"></p><p class="hint">' + esc(opts.hint) + "</p></div>");
        box.dataset.built = 1;
        if (opts.onPick) box.addEventListener("click", function (e) { var b = e.target.closest(".sm[data-k]"); if (b) opts.onPick(b.dataset.k); });
      }
      var kc = box.querySelector(".key-cell .key");
      if (kc) kc.innerHTML = TS ? '<li class="srow-wide">' + C.scaleHTML() + "</li>" : RBANDS.filter(function (b) { return !(b[0] === 1.5 && C.CUT < 1.5); }).map(function (b) { return '<li><span class="sw" style="background:' + b[1] + '"></span>' + esc(b[0] === 2.0 && C.CUT < 1.5 ? C.CUT + "× to 2×" : b[2]) + "</li>"; }).join("") + '<li><span class="sw" style="background:' + NONE + '"></span>No trip within ' + P.limit_min + " min</li>"
        // without the shares, the time-vs-car key, then the share tiles' scale (work and school)
        + '<li class="kh">Work and school: share</li><li class="srow-wide">' + C.scaleHTML() + "</li>";
      var kn = box.querySelector(".key-cell .kn"); if (kn) kn.textContent = C.CAR_NOTE;
      Array.prototype.forEach.call(box.querySelectorAll(".sm[data-k]"), function (el) {
        if (opts.compact) {
          // the share's number and bar take the map key's colour for that share (C.scolor), the text darkened in the same
          // hue where the key's step is too pale to read on white (Bryan, 2026-12-06: "same color scale")
          var pc = C.pct(el.dataset.k), col = C.scolor(pc / 100), pce = el.querySelector(".pc"), fill = el.querySelector(".pbar i");
          pce.textContent = pc + "%"; pce.style.color = C.textOn(col); fill.style.width = Math.max(0, Math.min(100, pc)) + "%"; fill.style.background = col;
          // a name too long for its tile steps down to 10 px rather than lose its end (the tile's width and the font
          // vary by screen and system)
          var h3 = el.querySelector("h3"), nm = el.querySelector(".nm"); h3.style.fontSize = "";
          for (var fz = 11.5; nm.scrollWidth > nm.clientWidth + 1 && fz >= 10; fz -= 0.5) h3.style.fontSize = fz + "px";
        }
        else el.querySelector(".n").innerHTML = "<b>" + C.shareText(el.dataset.k) + " free to not drive";   // Bryan's wording, 2026-12-02
        if (opts.href) el.setAttribute("href", opts.href(el.dataset.k));
      });
      // opts.animate (ms): a change of district zooms each tile from the old frame to the new one (Bryan, 2026-12-07, on
      // the scroll story: "in the grid-view, zoom in to District 3"). The move is drawn on two layers that each cover the
      // whole of every frame the move passes, so no frame shows a canvas's edge: the blocks in their full colours, and over
      // them the blocks outside a district in grey, which fades in as a district is picked and out as it is cleared. So
      // the rest of the city fades to grey in the district's own shape (Bryan, 2026-12-07: "What I expect is the rest of
      // the city to fade out to grey, and not for the grey area to suddenly appear as a square in the selected region").
      // From one district to another the tile zooms out to the city and back in as one move, the first district's grey
      // fading out on the way out and the second's fading in on the way in ("the transition between District 3 and D10
      // should happen in one go"). The tile's own canvas, drawn sharp for the new frame, shows once the move ends.
      var kx = Math.cos(37.76 * Math.PI / 180);
      var frameOf = function (w, h, d) {
        var bb = d && DBOX[d], x0 = bb ? bb[0] : minX, y0 = bb ? bb[1] : minY, x1 = bb ? bb[2] : mX1, y1 = bb ? bb[3] : mY1;   // the district fills the tile
        var sx = (x1 - x0) * kx, sy = y1 - y0, s = Math.min(w / sx, h / sy) * 0.98;
        return { x0: x0, y1: y1, s: s, ox: (w - sx * s) / 2, oy: (h - sy * s) / 2, bb: !!bb, d: d || 0 };
      };
      // one layer of the move: the blocks (each in its colour, or only those outside district `grey`, in grey) in world
      // coordinates over the lon/lat box E, at S CSS pixels per degree of latitude
      var layer = function (cell, k, E, S, grey, islands) {
        var c = document.createElement("canvas"); c.className = "ghost";
        var W = Math.ceil((E[2] - E[0]) * kx * S), H = Math.ceil((E[3] - E[1]) * S);
        c.width = W; c.height = H;
        c.style.cssText = "position:absolute;left:0;top:0;right:auto;bottom:auto;width:" + W + "px;height:" + H + "px;transform-origin:0 0;z-index:" + (grey ? 2 : 1);
        var x = c.getContext("2d");
        for (var i = 0; i < polys.length; i++) {
          if (!islands && ISLAND[i]) continue;
          if (grey) { if (DIST[i] === grey) continue; x.fillStyle = OUTSIDE; } else x.fillStyle = colorFor(i, k, "best");
          x.beginPath();
          polys[i].forEach(function (poly) { poly.forEach(function (ring) { ring.forEach(function (p, j) { var px = (p[0] - E[0]) * kx * S, py = (E[3] - p[1]) * S; if (j) x.lineTo(px, py); else x.moveTo(px, py); }); x.closePath(); }); });
          x.fill();
        }
        cell.appendChild(c);
        return c;
      };
      // where a frame puts the world layer: x = ox + (lon - x0) kx s = ox + (x0w - x0) kx s + (s / S) xw
      var place = function (Fr, E, S) { return "translate(" + (Fr.ox + (E[0] - Fr.x0) * kx * Fr.s) + "px," + (Fr.oy + (Fr.y1 - E[3]) * Fr.s) + "px) scale(" + (Fr.s / S) + ")"; };
      var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches, ms = still ? 0 : opts.animate || 0;
      Array.prototype.forEach.call(box.querySelectorAll(".sm[data-k] canvas:not(.ghost)"), function (cv) {
        var k = cv.closest(".sm").dataset.k, dpr = Math.min(2, window.devicePixelRatio || 1);
        var w = Math.min(800, cv.parentNode.clientWidth), h = Math.min(800, cv.parentNode.clientHeight); if (!w || !h) return;
        var key = w + "x" + h + "x" + dpr + "x" + (C.district || 0) + "x" + C.mask + "x" + C.CUT + "x" + C.SCUT; if (cv.dataset.key === key) return;
        var A = cv.sfFrame, Fr = frameOf(w, h, C.district), zoom = ms && A && cv.width && cv.dataset.w === String(w) && (A.x0 !== Fr.x0 || A.y1 !== Fr.y1 || A.s !== Fr.s);
        var cell = cv.parentNode;
        clearTimeout(cv.sfT); [].forEach.call(cell.querySelectorAll("canvas.ghost"), function (g) { g.remove(); }); cv.style.visibility = "";
        if (zoom) {
          var seq = A.d && Fr.d && A.d !== Fr.d ? [A, frameOf(w, h, 0), Fr] : [A, Fr];
          var E = [1e9, 1e9, -1e9, -1e9], smax = 0;   // the lon/lat box every frame of the move shows
          seq.forEach(function (f) {
            E[0] = Math.min(E[0], f.x0 - f.ox / (kx * f.s)); E[2] = Math.max(E[2], f.x0 + (w - f.ox) / (kx * f.s));
            E[3] = Math.max(E[3], f.y1 + f.oy / f.s); E[1] = Math.min(E[1], f.y1 - (h - f.oy) / f.s); smax = Math.max(smax, f.s);
          });
          var S = Math.min(smax, 1100 / ((E[2] - E[0]) * kx), 1100 / (E[3] - E[1]));   // a layer at most 1100 px a side
          var isl = seq.some(function (f) { return f.d; });
          cell.style.overflow = "hidden";
          var offs = seq.length === 3 ? [0, 0.5, 1] : [0, 1], frames = seq.map(function (f, j) { return { transform: place(f, E, S), offset: offs[j] }; });
          var ease = { duration: ms, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" };
          var col = layer(cell, k, E, S, 0, isl); col.animate(frames, ease);
          // each district's grey: the old one fades out over the move (to the city, when the move goes through it), the
          // new one fades in (from the city)
          if (A.d) layer(cell, k, E, S, A.d, isl).animate(seq.length === 3 ? frames.map(function (f, j) { return { transform: f.transform, offset: f.offset, opacity: j ? 0 : 1 }; })
            : frames.map(function (f, j) { return { transform: f.transform, offset: f.offset, opacity: Fr.d === A.d ? 1 : 1 - j }; }), ease);
          if (Fr.d && Fr.d !== A.d) layer(cell, k, E, S, Fr.d, isl).animate(frames.map(function (f, j) { return { transform: f.transform, offset: f.offset, opacity: j === frames.length - 1 ? 1 : 0 }; }), ease);
          cv.style.visibility = "hidden";
          cv.sfT = setTimeout(function () { [].forEach.call(cell.querySelectorAll("canvas.ghost"), function (g) { g.remove(); }); cv.style.visibility = ""; }, ms + 30);
        }
        cv.dataset.key = key; cv.dataset.w = String(w); cv.sfFrame = Fr;
        cv.width = w * dpr; cv.height = h * dpr;
        var ctx = cv.getContext("2d"); ctx.scale(dpr, dpr);
        var x0 = Fr.x0, y1 = Fr.y1, s = Fr.s, ox = Fr.ox, oy = Fr.oy, bb = Fr.bb;
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
        for (var i = 0; i < polys.length; i++) {
          if (!bb && ISLAND[i]) continue;   // the citywide tile frames the mainland, so the islands aren't drawn into its corner
          ctx.fillStyle = !C.IN[i] ? OUTSIDE : colorFor(i, k, "best"); ctx.beginPath();
          polys[i].forEach(function (poly) { poly.forEach(function (ring) { ring.forEach(function (p, j) { var x = ox + (p[0] - x0) * kx * s, y = oy + (y1 - p[1]) * s; if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); }); });
          ctx.fill();
        }
        ctx.restore();
      });
    };
    // the page title names the place in view (Bryan, 2026-12-02: "Change it to 'from District <x>' when district is selected")
    C.title = function () { return "Safe and Convenient Trips from " + (C.district ? "District " + C.district : "Each Community"); };
    // the Where picker with an × that clears it, the × always in the layout and only visible with a district picked, so
    // picking or clearing a district moves nothing. onChange(d) runs on either.
    C.wherePicker = function (sel, onChange) {
      var w = document.createElement("span"); w.className = "where-w";
      sel.parentNode.insertBefore(w, sel); w.appendChild(sel);
      var x = document.createElement("button"); x.type = "button"; x.className = "where-x"; x.textContent = "\u00d7"; x.setAttribute("aria-label", "Clear the district: all of SF");
      w.appendChild(x);
      sel.innerHTML = C.districtOptions();
      function sync() { sel.value = C.district; x.classList.toggle("on", !!C.district); }
      sel.addEventListener("change", function () { onChange(+sel.value); sync(); });
      x.addEventListener("click", function () { onChange(0); sync(); sel.focus(); });
      sync();
      return sync;
    };
    // the mode checkboxes, all checked by default; the last checked box can't be cleared. onChange(mask) on any change.
    C.modesPicker = function (box, onChange) {
      box.innerHTML = '<span class="pick" id="modes-l">Available Modes</span><div class="modes" role="group" aria-labelledby="modes-l">' + MBITS.map(function (b) { return '<label><input type="checkbox" value="' + b[1] + '"> ' + esc(b[2]) + "</label>"; }).join("") + "</div>";
      var boxes = Array.prototype.slice.call(box.querySelectorAll("input"));
      function sync() { boxes.forEach(function (c) { c.checked = !!(C.mask & +c.value); }); var one = boxes.filter(function (o) { return o.checked; }).length === 1; boxes.forEach(function (c) { c.disabled = one && c.checked; }); }
      boxes.forEach(function (c) { c.addEventListener("change", function () { var m = 0; boxes.forEach(function (o) { if (o.checked) m |= +o.value; }); if (!m) { sync(); return; } onChange(m); sync(); }); });
      sync();
      return sync;
    };
    // The "Resident has easy access to a car" switch beside the mode checkboxes; onChange(on) on a flip. Hidden over a build
    // without the 1.1x figures. A flip also refreshes the Cutoff select, whose choices it changes.
    C.carPicker = function (box, onChange) {
      if (!HAS_CAR || !A2) { box.style.display = "none"; return; }
      box.innerHTML = '<span class="pick" id="car-l">Car Ownership</span><label class="car"><input type="checkbox" role="switch" id="car" aria-describedby="car-l"><span class="tg" aria-hidden="true"></span> Resident has easy access to a car</label>';
      var c = box.querySelector("input");
      c.checked = C.car;
      c.addEventListener("change", function () { onChange(c.checked); });
    };
    // Another time of day (Bryan, approved 2026-12-05: "update convenience map to
    // use different times of day (i.e. AM peak, PM peak, etc.)"). convenience-map.py write_html() writes each period's
    // keys that differ from the page's own; setPeriodData(over) swaps them into D, keeping the page's own values to
    // swap back (over null: the page's own period), and recounts every figure.
    var BASE = {};
    C.setPeriodData = function (over) {
      Object.keys(BASE).forEach(function (k) { D[k] = BASE[k]; });
      BASE = {};
      if (over) Object.keys(over).forEach(function (k) { BASE[k] = D[k]; D[k] = over[k]; });
      P = C.P = D.params; TS = D.tshare || null; A2 = D.cut2 || null;
      ALTS = {}; Object.keys(D).forEach(function (k) { if (/^cut[0-9.]+$/.test(k) && D[k] && D[k].cut) ALTS[String(D[k].cut)] = D[k]; });
      applyCut();
    };
    // the Time of Day picker, shown when the build carries more than one period (D.periods: [[id, label]], the page's
    // own first). onChange(id) on a pick.
    C.periodPicker = function (box, value, onChange) {
      var ps = D.periods || [];
      if (ps.length < 2) { box.style.display = "none"; return function () {}; }
      box.innerHTML = '<label class="pick" for="period">Time of Day</label><select id="period">' + ps.map(function (q) { return '<option value="' + esc(q[0]) + '">' + esc(q[1]) + "</option>"; }).join("") + "</select>";
      var sel = box.querySelector("select");
      sel.value = value;
      sel.addEventListener("change", function () { onChange(sel.value); });
      return function (v, busy) { sel.value = v; sel.disabled = !!busy; };
    };
    // The controls on a phone (Bryan, 2026-12-05: "Keep these controls available fixed up top and try to condense them on
    // mobile when I scroll down. Want to have easy access and know what I'm looking at"). Once the controls (ctl) start
    // to scroll off the top, a 40 px bar fixed at the top (bar) names the current choices; a tap opens the full
    // controls under it, and a marker just after them (end) takes their height so the page doesn't move. An
    // IntersectionObserver on the controls, no scroll handler. An element with data-say gives the bar its own short
    // words. The bar is CSS-hidden above 760 px, where the controls sit in the side column.
    // Twin: tools/travel/comfort-map.html compactControls().
    C.compactControls = function (ctl, end, bar) {
      if (!window.IntersectionObserver) return;
      var txt = bar.querySelector(".cbar-t");
      function said() {
        var parts = [];
        ctl.querySelectorAll('button[aria-pressed="true"], select, [data-say]').forEach(function (el) {
          if (!el.getClientRects().length) return;   // a picker the build hides
          var t = el.dataset.say != null ? el.dataset.say : el.tagName === "SELECT" ? (el.options[el.selectedIndex] || {}).text : el.textContent;
          if (t && t.trim()) parts.push(t.trim());
        });
        txt.textContent = parts.join(" · ");
      }
      function open(on) {
        end.style.height = on ? ctl.offsetHeight + "px" : "";
        document.body.classList.toggle("ctl-open", on);
        bar.setAttribute("aria-expanded", on ? "true" : "false");
      }
      new IntersectionObserver(function (es) {
        if (document.body.classList.contains("ctl-open")) return;   // opened, the controls sit fixed under the bar
        var e = es[es.length - 1], past = e.boundingClientRect.top < 0 && e.intersectionRatio < 1;
        if (past) said();
        bar.hidden = !past;
      }, { threshold: [0, 1] }).observe(ctl);
      bar.addEventListener("click", function () {
        var on = !document.body.classList.contains("ctl-open");
        said(); open(on);
        if (!on && ctl.getBoundingClientRect().top >= 0) bar.hidden = true;   // closed back in view
      });
      ctl.addEventListener("change", said);
      ctl.addEventListener("click", function () { setTimeout(said, 0); });
    };
    // the Share button: the phone's share sheet, else the clipboard
    C.shareButton = function (b) {
      b.addEventListener("click", function () {
        var url = location.href, done = function (t) { b.textContent = t; setTimeout(function () { b.textContent = "Share"; }, 1800); };
        var phone = window.matchMedia("(max-width: 760px)").matches;
        if (phone && navigator.share) { navigator.share({ title: document.title, url: url }).catch(function () {}); return; }
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(function () { done("Link copied"); }, function () { window.prompt("Copy this link", url); });
        else window.prompt("Copy this link", url);
      });
    };
    return C;
  };
})();
