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
    // The competitive cuts. By default school trips (elementary, middle, high) count within 2x the car and every other
    // trip within 1.5x (Bryan, 2026-12-03: "Okay, let's use 2x for school trips"); Advanced
    // options can put every trip at 1.5x or at 2x (Bryan, 2026-12-02), or at 1.1x (Bryan, 2026-12-03:
    // "can we make it possible to change the switching threshold to 1.1?"). The build writes the figures at 1.5x at the
    // top of map.json and at each other cut in its own block ("cut2", "cut1.1"), held in ALTS by cut. C.CUT is the cut
    // for trips other than school and C.SCUT for school trips, C.alt and C.altS the ALTS block each reads (null for
    // 1.5x); all are read live, since C.setCut changes them. C.cutMode: "" the default, else "1.1", "1.5" or "2" for every trip.
    // The "Resident has easy access to a car" switch (C.car, Bryan, 2026-12-03: "add a slider that says whether family already
    // owns a car? If so, make all of the places that have a 1.5x multiplier 1.1x") applies on top of the cutoff picked:
    // whichever trips the pick puts at 1.5x count at 1.1x instead, and trips on another cut keep it (school stays at 2x).
    var ALTS = {};
    Object.keys(D).forEach(function (k) { if (/^cut[0-9.]+$/.test(k) && D[k] && D[k].cut) ALTS[String(D[k].cut)] = D[k]; });
    var A2 = D.cut2 || null;   // the default's school cut
    var CAR_CUT = 1.1, HAS_CAR = !!ALTS[String(CAR_CUT)];   // the switch shows only over a build with the 1.1x figures
    var SCHOOL_KINDS = C.SCHOOL_KINDS = { elementary: 1, middle: 1, high: 1 };
    C.car = false;
    C.cutMode = A2 ? "" : String(P.competitive); C.CUT = P.competitive; C.SCUT = A2 ? A2.cut : P.competitive; C.alt = null; C.altS = A2;
    C.cutFor = function (k) { return SCHOOL_KINDS[k] ? C.SCUT : C.CUT; };
    var GROUPS = C.GROUPS = [["Work", ["work"]], ["School", ["elementary", "middle", "high"]], ["Errands", ["grocery", "major", "pharmacy", "clinic", "commercial", "post", "laundry", "hardware", "restaurant", "pizza", "coffee"]], ["Leisure", ["park", "park50", "ggp", "library"]], ["Train stations", ["bart", "caltrain"]]];
    (function () { var seen = {}; GROUPS.forEach(function (g) { g[1].forEach(function (k) { seen[k] = 1; }); }); var rest = KINDS.filter(function (k) { return !seen[k]; }); if (rest.length) GROUPS.push(["Other", rest]); })();
    var ORDER = C.ORDER = [], GROUP_OF = C.GROUP_OF = {};
    GROUPS.forEach(function (g) { g[1].forEach(function (k) { if (LABEL[k]) { ORDER.push(k); GROUP_OF[k] = g[0]; } }); });
    // ColorBrewer YlGnBu, a single sequential ramp: lightness carries the order, so it reads under every colour-vision type.
    // Count of trip types: 7, 6, 5, then 4 or fewer, so the classes people actually fall in look different.
    var NT = C.NT = D.kinds.length;
    var RAMP8 = C.RAMP8 = []; for (var c = 0; c <= NT; c++) RAMP8.push(c === NT ? "#0c2c84" : c === NT - 1 ? "#41b6c4" : c === NT - 2 ? "#c7e9b4" : "#ffffd9");
    C.CBANDS = [[NT, NT, "All " + NT], [NT - 1, NT - 1, (NT - 1) + " of " + NT], [NT - 2, NT - 2, (NT - 2) + " of " + NT], [0, NT - 3, (NT - 3) + " or fewer"]];
    // The bands are fixed whatever the cutoff. The dark blue is 1.1x car time or less, "about as fast as driving", and the
    // ramp's biggest lightness step sits just above it (Bryan, 2026-12-03: "change the color scheme so the hue split
    // happens above 1.1x and 1.1x and below is 'about as fast as driving' and keeps the dark blue color"). The next step
    // down is at 1.5x, the default cutoff for trips other than school, so the default's competitive band (1.1x to 1.5x)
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
    // School trips count students (Bryan, 2026-12-02): a block's share of students whose trip by the mode is within
    // CUT x the drop-off drive. High school from the build's per-block shares; elementary and middle are one trip per block, so 0 or 1.
    var SCH = C.SCH = D.school ? { high: 1, elementary: 1, middle: 1 } : {};   // a preview over a build without student counts shades schools as before
    var SBANDS = C.SBANDS = [[0, "#ffffd9", "None"], [0.25, "#c7e9b4", "Up to a quarter"], [0.5, "#7fcdbb", "Up to half"], [0.75, "#1d91c0", "Up to three quarters"], [1, "#0c2c84", "More than three quarters"]];
    function schShare(i, k, m) {
      if (!cell(i, k)) return null;
      if (k === "high" && m === "best" && C.mask !== 7 && D.subsets) { var s = (C.altS ? C.altS.subsets : D.subsets).high[i]; return s ? s[C.mask - 1] / 1000 : null; }
      if (k === "high") { var a = C.altS ? C.altS.high_share[m] : D.school && D.school.high.share[m]; return a ? a[i] : null; }
      var r = ratioOf(i, k, m); return r != null && r <= C.cutFor(k) + 1e-9 ? 1 : 0;
    }
    function schWeight(i, k) { return k === "high" ? (D.school.high.students[i] || 0) : D.pop[i]; }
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
    // a bike trip dropped because its comfortable route walks the bike for most of the way
    var BIKEW = C.BIKEW = "#e4ddd1";
    function bikeWalked(i, k) { return !!(D.bike_walked && (D.bike_walked[i] >> KINDS.indexOf(k)) & 1); }
    C.bikeWalked = bikeWalked;
    function colorFor(i, k, m) {
      if (!cell(i, k)) return NODATA;
      if (SCH[k]) return scolor(schShare(i, k, m));
      var r = ratioOf(i, k, m);
      if (r == null && m === "bike_c" && walkQuicker(i, k)) return WALKQ;
      if (r == null && m === "bike_c" && bikeWalked(i, k)) return BIKEW;
      return rcolor(r, C.cutFor(k));
    }
    C.cell = cell; C.ratioOf = ratioOf; C.schShare = schShare; C.schWeight = schWeight; C.scolor = scolor; C.rcolor = rcolor; C.colorFor = colorFor;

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
    // each block's count of competitive trip types among the checked modes (the build's D.count with all three)
    function counts() {
      // the build's counts hold one cut for every trip, so the default's mixed cuts are counted here
      if (C.mask === 7 && C.alt === C.altS) return C.alt ? C.alt.count : D.count;
      return D.pop.map(function (p, i) {
        var n = 0;
        KINDS.forEach(function (k, ki) {
          var x = D.rows[i][ki]; if (!x) return;
          if (k === "work") n += workShare(i, x) >= 0.5;
          else if (k === "high" && D.subsets) n += schShare(i, k, "best") >= 0.5;
          else { var r = ratioOf(i, k, "best"); n += r != null && r <= C.cutFor(k) + 1e-9; }
        });
        return n;
      });
    }
    function recount() {
      var IN = C.IN, POP = C.POP = D.pop.map(function (p, i) { return IN[i] ? p : 0; });
      var byCount = C.byCount = RAMP8.map(function () { return 0; });
      var COUNT = C.COUNT = counts();
      COUNT.forEach(function (c, i) { byCount[c] += POP[i]; });
      var perKind = C.perKind = {};
      KINDS.forEach(function (k) {
        var y = 0, n = 0;
        if (SCH[k]) { POP.forEach(function (p, i) { if (!IN[i] || !cell(i, k)) return; var wgt = schWeight(i, k); n += wgt; y += wgt * schShare(i, k, "best"); }); perKind[k] = [y, n]; return; }
        POP.forEach(function (p, i) { var r = ratioOf(i, k, "best"); if (cell(i, k)) { n += p; if (r != null && r <= C.cutFor(k) + 1e-9) y += p; } }); perKind[k] = [y, n];
      });
      if (!C.district && C.mask === 7) { C.WS = C.alt ? C.alt.work_commuter_share : D.work_commuter_share; C.WC = D.commuters; return; }
      var seen = {}, wy = 0, wn = 0, kw = KINDS.indexOf("work");
      for (var i = 0; i < D.pop.length; i++) { var x = IN[i] && D.rows[i][kw], g = D.geoid[i].slice(0, 12); if (!x || seen[g]) continue; seen[g] = 1; wn += x[BEST + 1]; wy += x[BEST + 1] * workShare(i, x); }
      C.WS = wn ? wy / wn : 0; C.WC = wn;
    }
    C.setDistrict = function (d) { C.district = d || 0; C.IN = DIST.map(function (x) { return !C.district || x === C.district; }); recount(); };
    C.setDistrict(0);
    C.setModes = function (m) { C.mask = m || 7; recount(); };
    // the Advanced options' choices: [value, label]; "" is the default and leaves no cut= in the URL
    // then one choice per cut, smallest first
    // With the car switch on, a cut of 1.5x reads as 1.1x
    function eff(c) { return C.car && c === P.competitive ? CAR_CUT : c; }
    function cutsLabel(o, s) { return o === s ? o + "× for all trips" : "School " + s + "×, others " + o + "×"; }
    var CUTS = !A2 ? [] : [""].concat([P.competitive].concat(Object.keys(ALTS).map(Number)).sort(function (a, b) { return a - b; }).map(String));
    // the Cutoff select's choices, [value, label], as the switch leaves them: with it on, "1.5x for all trips" would be the
    // same as "1.1x for all trips", so it isn't offered, and the default reads "School 2x, others 1.1x"
    C.cutChoices = function () {
      return CUTS.filter(function (v) { return !(C.car && v === String(P.competitive)); }).map(function (v) {
        var o = v === "" ? P.competitive : +v, s = v === "" ? A2.cut : +v; return [v, cutsLabel(eff(o), eff(s))];
      });
    };
    C.cuts = C.cutChoices();
    function applyCut() {
      var o = C.cutMode === "" ? P.competitive : +C.cutMode, s = C.cutMode === "" && A2 ? A2.cut : o;
      C.CUT = eff(o); C.SCUT = eff(s);
      C.alt = C.CUT === P.competitive ? null : ALTS[String(C.CUT)];
      C.altS = C.SCUT === P.competitive ? null : ALTS[String(C.SCUT)];
      recount();
    }
    C.setCut = function (v) {
      v = v == null ? "" : String(v);
      C.cutMode = !A2 ? String(P.competitive) : (v === String(P.competitive) || ALTS[v]) ? v : "";
      applyCut();
    };
    C.parseCut = function (v) { return v == null ? "" : String(+v); };
    C.cutParam = function () { return A2 && C.cutMode !== "" ? C.cutMode : null; };
    // the cuts in use, as the select, its summary and About name them
    C.cutLabel = function () { return cutsLabel(C.CUT, C.SCUT); };
    // The switch: on, every trip the cutoff puts at 1.5x counts at 1.1x. The cutoff picked is kept, so turning the switch
    // off returns to it, and the select shows the cut actually in use (a picked 1.5x for all trips shows as 1.1x).
    C.hasCar = HAS_CAR;
    C.setCar = function (on) { C.car = !!on && HAS_CAR; applyCut(); };
    C.parseCar = function (v) { return v === "1"; };
    C.carParam = function () { return C.car ? "1" : null; };
    C.selValue = function () { return C.car && C.cutMode === String(P.competitive) ? String(CAR_CUT) : C.cutMode; };
    C.workShare = workShare;
    C.shareText = function (k) {
      var pk = C.perKind[k], pc = pk[1] ? Math.round(100 * pk[0] / pk[1]) : 0;
      return k === "work" ? Math.round(100 * C.WS) + "%</b> of commuters" : pc + "%</b> of " + (k === "high" ? "students" : "residents");
    };

    // the overview: one small map per trip type, the blocks drawn on a canvas with no basemap, plus the colour key.
    // opts.tile(k) gives a tile's tag ("button" or an <a> with its href); opts.hint is the key's last line.
    C.grid = function (box, opts) {
      if (!box.dataset.built) {
        box.innerHTML = (opts.kinds || ORDER).map(function (k) {   // opts.kinds: a subset, in the order given
          var open = opts.href ? '<a class="sm" data-k="' + k + '" href="' + esc(opts.href(k)) + '" target="_self">' : '<button type="button" class="sm" data-k="' + k + '">';
          return open + '<p class="g">' + esc(GROUP_OF[k]) + '</p><h3>' + esc(LABEL[k]) + '</h3><p class="n"></p><div class="cw"><canvas></canvas></div>' + (opts.href ? "</a>" : "</button>");
        }).join("") + '<div class="sm key-cell"><h3>Best comfortable option vs. car</h3><ul class="key"></ul><p class="kn"></p><p class="hint">' + esc(opts.hint) + "</p></div>";
        box.dataset.built = 1;
        if (opts.onPick) box.addEventListener("click", function (e) { var b = e.target.closest(".sm[data-k]"); if (b) opts.onPick(b.dataset.k); });
      }
      box.querySelector(".key-cell .key").innerHTML = RBANDS.filter(function (b) { return !(b[0] === 1.5 && C.CUT < 1.5); }).map(function (b) { return '<li><span class="sw" style="background:' + b[1] + '"></span>' + esc(b[0] === 2.0 && C.CUT < 1.5 ? C.CUT + "× to 2×" : b[2]) + "</li>"; }).join("") + '<li><span class="sw" style="background:' + NONE + '"></span>No trip within ' + P.limit_min + " min</li>"
      var kn = box.querySelector(".key-cell .kn"); if (kn) kn.textContent = C.CAR_NOTE;
      Array.prototype.forEach.call(box.querySelectorAll(".sm[data-k]"), function (el) {
        el.querySelector(".n").innerHTML = "<b>" + C.shareText(el.dataset.k) + " free to not drive";   // Bryan's wording, 2026-12-02
        if (opts.href) el.setAttribute("href", opts.href(el.dataset.k));
      });
      Array.prototype.forEach.call(box.querySelectorAll(".sm[data-k] canvas"), function (cv) {
        var k = cv.closest(".sm").dataset.k, dpr = Math.min(2, window.devicePixelRatio || 1);
        var w = Math.min(800, cv.parentNode.clientWidth), h = Math.min(800, cv.parentNode.clientHeight); if (!w || !h) return;
        var key = w + "x" + h + "x" + dpr + "x" + (C.district || 0) + "x" + C.mask + "x" + C.CUT + "x" + C.SCUT; if (cv.dataset.key === key) return; cv.dataset.key = key;
        cv.width = w * dpr; cv.height = h * dpr;
        var ctx = cv.getContext("2d"); ctx.scale(dpr, dpr);
        var bb = C.district && DBOX[C.district], x0 = bb ? bb[0] : minX, y0 = bb ? bb[1] : minY, x1 = bb ? bb[2] : mX1, y1 = bb ? bb[3] : mY1;   // the district fills the tile
        var kx = Math.cos(37.76 * Math.PI / 180), sx = (x1 - x0) * kx, sy = y1 - y0, s = Math.min(w / sx, h / sy) * 0.98;
        var ox = (w - sx * s) / 2, oy = (h - sy * s) / 2;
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
    // Advanced options: a closed disclosure under the controls holding only the cutoff select (Bryan, 2026-12-02); its
    // open state and the cut ride in the URL. onChange(cut) on a pick; onToggle() when it opens or closes.
    C.advanced = function (box, open, onChange, onToggle) {
      if (C.cuts.length < 2) { box.style.display = "none"; return; }
      box.innerHTML = '<details class="adv"' + (open ? " open" : "") + '><summary>Advanced options</summary><div class="adv-row"><label for="cut">Cutoff</label><select id="cut"></select></div></details>';
      var d = box.querySelector("details"), sel = box.querySelector("select"), sm = box.querySelector("summary");
      // the choices and the summary as the car switch leaves them; a closed box still says when a non-default cut is
      // on, so a shared cut= link doesn't read as the default
      function sync() {
        sel.innerHTML = C.cutChoices().map(function (c) { return '<option value="' + c[0] + '">' + esc(c[1]) + "</option>"; }).join("");
        sel.value = C.selValue();
        sm.textContent = "Advanced options" + (C.cutMode !== "" ? " (" + C.cutLabel() + ")" : "");
      }
      sync();
      sel.addEventListener("change", function () { onChange(sel.value); sync(); });
      d.addEventListener("toggle", function () { if (onToggle) onToggle(d.open); });
      C.syncAdvanced = sync;
      return d;
    };
    // The "Resident has easy access to a car" switch beside the mode checkboxes; onChange(on) on a flip. Hidden over a build
    // without the 1.1x figures. A flip also refreshes the Cutoff select, whose choices it changes.
    C.carPicker = function (box, onChange) {
      if (!HAS_CAR || !A2) { box.style.display = "none"; return; }
      box.innerHTML = '<span class="pick" id="car-l">Car Ownership</span><label class="car"><input type="checkbox" role="switch" id="car" aria-describedby="car-l"><span class="tg" aria-hidden="true"></span> Resident has easy access to a car</label>';
      var c = box.querySelector("input");
      c.checked = C.car;
      c.addEventListener("change", function () { onChange(c.checked); if (C.syncAdvanced) C.syncAdvanced(); });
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
