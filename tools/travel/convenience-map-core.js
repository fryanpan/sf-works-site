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
  // one formatter, made once: toLocaleString() builds a new one per call, and a block's panel formats dozens of numbers
  var NF0 = new Intl.NumberFormat("en-US");
  function n0(x) { return NF0.format(Math.round(x)); }

  window.CMCore = function (D) {
    var C = { D: D, esc: esc, n0: n0 };
    var KINDS = C.KINDS = D.kinds.map(function (k) { return k[0]; }), LABEL = C.LABEL = {};
    D.kinds.forEach(function (k) { LABEL[k[0]] = k[1]; });
    var MI = C.MI = {}; D.modes.forEach(function (m, i) { MI[m] = i; });
    var BEST = C.BEST = D.modes.length;       // index of the best comfortable option's ratio in a row cell
    MI.bt_c = BEST + 3; MI.btb_c = BEST + 4;   // work only, after its commuters and share: bike to transit, bike at both ends
    var P = C.P = D.params;
    // A trip's share of people free to not drive it (convenience-map.py p_noncar()): a smooth curve on its time ratio,
    // the quickest walk, bike or Muni minutes on offer (t: {walk, bike, transit}) over the drive, 1 / (1 + (r / centre)
    // ^ slope), half at the centre (Bryan, 2026-12-13: "Smooth 1.5x curve"). The build's params.mode_choice carries the
    // slope and the centres: a cut of 1.1 is Easy Car Access, 2.4 Expensive Paid Parking, anything else Typical, and
    // high school takes its own centre (2) under every choice. C.pAt is the step a build from before the curve counts
    // by, which has no mode_choice and no D.tshare.
    var MC = P.mode_choice || null;
    C.pAt = function (r, cut) { return r != null && isFinite(r) && r <= cut + 1e-9 ? 1 : 0; };
    C.optionOf = function (cut) { return cut === 1.1 ? "easy" : cut === 2.4 ? "paid" : "typical"; };
    C.pCurve = function (r, centre) { return r <= 0 ? 1 : 1 / (1 + Math.pow(r / centre, MC.slope)); };
    C.pTrip = function (i, k, t, car) {
      if (!MC || !car) return 0;
      var ts = [t.walk, t.bike, t.transit].filter(function (v) { return v != null; });
      if (!ts.length) return 0;
      var c = MC.high_kinds.indexOf(k) >= 0 ? MC.centres.high : MC.centres[C.optionOf(C.cutFor(k))];
      return C.pCurve(Math.max(Math.min.apply(null, ts), 0) / car, c);
    };
    C.MCAT = { walk: "walk", walk_c: "walk", bike: "bike", bike_c: "bike", transit: "transit", bt_c: "transit", btb_c: "transit" };
    // The competitive cuts, now the ratio curve's centres (p_noncar()). High school trips are centred at 2x the car and
    // every other trip, elementary and middle school included, at 1.5x (Bryan, 2026-12-04: "Sounds good, let's keep it at 1.5x for elementary and 2x for high
    // school", answering 1.5x for elementary and middle; the 2026-12-03 ruling had put every school trip at 2x). There is
    // no control to change them (2026-12-04). The build writes the figures at 1.5x at the top of map.json and at each other
    // cut in its own block ("cut2", "cut1.1"), held in ALTS by cut. C.CUT is the cut for every trip but high school and
    // C.SCUT for high school, C.alt and C.altS the ALTS block each reads (null for 1.5x); the driving selector changes them (applyCut).
    // The driving selector (C.car: null typical, else a CARS value) applies on top of the cuts: whichever trips count at
    // 1.5x count at its cut instead, and trips on another cut keep it (high school stays at 2x). Easy car access is 1.1x
    // (Bryan, 2026-12-03: "add a slider that says whether family already owns a car? If so, make all of the places that
    // have a 1.5x multiplier 1.1x"), and the three choices are his, 2026-12-10: "add a 2.2x threshold on the other
    // side and change the selector to "Expensive paid parking (2.2x)" "Typical (1.5x)" "Easy Access to Car (1.1x)"", with
    // the first moved to 2.4x the same day: our run of MTC's model crosses 50% not driving at 2.44x, for work trips to
    // priced parking. The picker is "What Is Competitive?". Since each choice is now the centre of a smooth curve, not a
    // cutoff, the choices carry plain names with no multiplier (Bryan, 2026-12-13, choosing "Plain + 1-hr parking":
    // "Typical, Easy Car Access, Expensive Paid Parking"); the cuts stay only as the keys a link's car= carries.
    // The values are what a link's car= carries; "1" is from when this was an on/off switch.
    var ALTS = {};
    Object.keys(D).forEach(function (k) { if (/^cut[0-9.]+$/.test(k) && D[k] && D[k].cut) ALTS[String(D[k].cut)] = D[k]; });
    var A2 = D.cut2 || null;   // the default's high school cut
    var CAR_CUT = 1.1;
    var CARS = [["2.4", 2.4, "Expensive Paid Parking"], ["", null, "Typical Scenario"], ["1", CAR_CUT, "Easy Car Access"]];
    function hasCut(v) { var q = CARS.filter(function (x) { return x[0] === v; })[0]; return !!q && (q[1] == null || !!ALTS[String(q[1])]); }   // a choice shows only over a build with its figures
    var SCUT_KINDS = C.SCUT_KINDS = { high: 1 };   // the trips on C.SCUT
    C.car = null;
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
    // Five fixed classes, over every block in the city whatever the district (so a district's map reads on the city's scale). Bryan, 2026-12-07, on the near-equal classes: "Too much
    // resolution up top on competitive trip types, we want to summarize the bottom of the scale." The cuts are set so no
    // class holds more than 40% of blocks: with every trip counted on the ratio curve, half the blocks reach 14 trip
    // types or more and almost none more than 18, so the classes step by two from 10. The arrays change in place,
    // since the page keeps references to them.
    function bands(COUNT) {
      var cuts = [10, 12, 14, 16], out = [], lo = 0;
      cuts.forEach(function (c) { if (c < NT) { out.push([lo, c]); lo = c + 1; } });
      out.push([lo, NT]);
      C.CBANDS.length = 0;
      out.forEach(function (b, j) {
        var col = YLGNBU7[out.length === 1 ? 6 : Math.round(j * 6 / (out.length - 1))];
        for (var c = b[0]; c <= b[1]; c++) RAMP8[c] = col;
        var label = j === 0 ? b[1] + " or fewer" : j === out.length - 1 ? b[0] + " or more" : b[0] + (b[1] - b[0] > 1 ? " to " : " or ") + b[1];
        C.CBANDS.unshift([b[0], b[1], label + " of " + NT]);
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
    C.CAR_NOTE = "In households with a car for every driver, half of trips still go without a car at 1.1× car time, in our run of MTC's travel model.";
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
    // expected share of residents with a competitive comfortable trip, in percent, for each subset of the modes 1..7
    // (bits 1 Muni, 2 bike, 4 walk; convenience-map.py best_share()): each person takes the best of the routes they're
    // comfortable on, so a subset's share is its own, not the largest of its modes'. A build from before the curve
    // holds [Muni, walk, bike] and takes the largest of the checked ones.
    var TS = D.tshare || null, TIX = { transit: 0, walk_c: 1, bike_c: 2 }, TBIT = { transit: 1, bike_c: 2, walk_c: 4 };
    function tierShare(i, k, m) {
      var a = TS && TS[String(C.cutFor(k))], v = a && a[k] ? a[k][i] : null;
      if (v == null) return null;
      // the public page's light data carries the typical choice's all-modes value alone until needModes() brings the sets
      if (typeof v === "number") return m === "best" && C.mask === 7 ? v / 100 : null;
      if (v.length === 7) { var mk = m === "best" ? C.mask : TBIT[m]; return mk ? v[mk - 1] / 100 : null; }
      if (m === "best") { var b = 0; Object.keys(TIX).forEach(function (q) { if (allowed(q) && v[TIX[q]] > b) b = v[TIX[q]]; }); return b / 100; }
      return TIX[m] != null ? v[TIX[m]] / 100 : null;
    }
    C.tierShare = tierShare;
    // School trips count students (Bryan, 2026-12-02): a block's expected share of students with a competitive trip
    // by the mode. High school from the build's per-block shares; elementary and middle from D.tshare.
    var SCH = C.SCH = D.school ? { high: 1, elementary: 1, middle: 1 } : {};   // a preview over a build without student counts shades schools as before
    // The share's scale: eight even steps of 12.5 points, diverging at 50% on ColorBrewer PuOr (Bryan, 2026-12-14:
    // "Please switch back to using a more diverging scale, that's still color blind friendly, and has a bigger
    // discontinuity around 50"). Below 50% the steps are oranges that darken toward 0%, so the places with less than
    // half stand out; above it they are purples that darken toward 100%. Orange against purple holds under
    // protanopia, deuteranopia and tritanopia, and lightness carries the order on each side. The two steps either side
    // of 50% are the calm middle (tests/map-contrast-test.mjs). Each step is [upper bound, colour, label]; v <= the
    // bound takes the step, so 0% sits in the first.
    var SRAMP = C.SRAMP = ["#4f2009", "#7f3b08", "#b35806", "#d97a17", "#9e9ac8", "#8073ac", "#542788", "#2d004b"];
    var SBANDS = C.SBANDS = SRAMP.map(function (c, j) { return [(j + 1) / 8, c, (j * 12.5) + "–" + ((j + 1) * 12.5) + "%"]; });
    C.SCALE_TITLE = "% of people with a competitive option";   // Bryan, 2026-12-14, with the headline
    // what the share counts, said once under its key (pre-send review, 2026-12-13): a weighted score, not a head count
    C.shareNote = function () { return "Each person counts by how competitive their best trip is: a trip at " + C.CUT + "× the drive counts half, a quicker one more."; };
    // A binned key is the site's sequential key (site/src/seq-key.mjs, window.seqKey, whose style and script the page
    // carries): a number at every boundary between steps, ends included, over one bar of the steps' colours, and no
    // slider (Bryan, 2026-12-12: "make the Average wait time per day a standard range legend with sequential categorical
    // colors. The current legend is hard to read. Please make sure all legends comply with this").
    function rangeKey(colors, labels, titles, aria) {
      return '<div class="seq-key" style="--n:' + colors.length + '" role="img" aria-label="' + esc(aria) + '">' +
        window.seqKey.html({ colors: colors, labels: labels, titles: titles, slider: false }) + "</div>";
    }
    // the share's scale: its eight steps, 0 to 100% at every 12.5 points
    C.scaleHTML = function () {
      return rangeKey(SRAMP, [0].concat(SBANDS.map(function (b) { return b[0]; })).map(function (v, j) { return (v * 100) + (j === SBANDS.length ? "%" : ""); }),
        SBANDS.map(function (b) { return b[2]; }), C.SCALE_TITLE + ": four orange steps from 0% (dark) to 50%, then four purple steps to 100% (dark)");
    };
    // the count overview's classes (bands() above), fewest trip types first; each boundary is the first count of the
    // class to its right, and the last is every trip type. A class's people are in its title, not on the key.
    C.COUNT_TITLE = "Competitive trip types, of " + NT;
    C.countKeyHTML = function () {
      var bs = C.CBANDS.slice().reverse();
      return rangeKey(bs.map(function (b) { return RAMP8[b[1]]; }), bs.map(function (b) { return String(b[0]); }).concat(String(NT)),
        bs.map(function (b) { var n = 0; for (var c = b[0]; c <= b[1]; c++) n += C.byCount ? C.byCount[c] : 0; return b[2] + " trip types: " + n0(n) + " people"; }),
        C.COUNT_TITLE + ": " + bs.length + " steps from 0 (pale yellow) to " + NT + " (dark blue)");
    };
    function schShare(i, k, m) {
      if (!cell(i, k)) return null;
      if (k === "high" && m === "best" && C.mask !== 7 && D.subsets) { var s = (C.altS ? C.altS.subsets : D.subsets).high[i]; return s ? s[C.mask - 1] / 1000 : null; }
      if (k === "high") { var a = C.altS ? C.altS.high_share[m] : D.school && D.school.high.share[m]; return a ? a[i] : null; }
      if (TS) return tierShare(i, k, m) || 0;
      return C.pAt(ratioOf(i, k, m), C.cutFor(k));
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
    function rcolor(r) {   // the ratio's own band: trips count on a curve, so no band reads as in or out
      if (r == null) return NONE;
      for (var j = 0; j < RBANDS.length; j++) if (r <= RBANDS[j][0] + 1e-9) return RBANDS[j][1];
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
      return rcolor(r);
    }
    // A story step can pick out the blocks under a share (C.under, 0 when off; Bryan, 2026-12-09: "highlight areas under
    // 50% and fade slightly the rest"): on the grid, every block at or over it is drawn 70% of the way to white.
    C.under = 0;
    function tileFill(i, k) {
      var c = colorFor(i, k, "best"), v = C.under && SHARE[k] && cell(i, k) ? shareOf(i, k, "best") : null;
      if (!C.under || (v != null && v < C.under) || !/^#[0-9a-f]{6}$/i.test(c)) return c;
      return "#" + [1, 3, 5].map(function (j) { var x = parseInt(c.slice(j, j + 2), 16); return Math.round(x + (255 - x) * 0.7).toString(16).padStart(2, "0"); }).join("");
    }
    C.tileFill = tileFill;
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
    // The Equity Priority regions (Bryan, 2026-12-09: "Make those the first group. Heading 'Equity Priority'"): MTC's
    // Equity Priority Communities, San Francisco's 78 tracts of its Plan Bay Area 2050+ list, the ACS 2018-2022 and
    // 2014-2018 vintages MTC consolidates (tools/travel/convenience-epc.py writes the list; read 2026-12-13), and the nine
    // neighborhoods of SFMTA's Muni Service Equity Strategy, as SFMTA's map layer MTA.equitystrategy_nhoods draws them.
    // Read 2026-12-09.
    var REGIONS = C.REGIONS = [{"id":"epc","name":"MTC Equity Priority Communities","t":"010101 010102 010600 010701 010702 011300 011700 011800 011902 012001 012002 012202 012203 012204 012301 012302 012403 012404 012405 012406 012502 012503 012504 015500 015600 015801 015900 016000 016101 016102 017602 017603 017604 017700 017801 017803 017804 017903 020101 020102 020900 022802 022901 022902 023001 023102 023103 023200 023300 023400 025702 026001 026004 026201 026202 026301 026401 026402 026403 026404 031202 031301 031401 031402 033201 033203 033204 042700 060502 060702 061000 061101 061102 061200 061502 061507 980501 980600"},{"id":"bayview","name":"Bayview","c":[[[[-122.3828,37.7518],[-122.3761,37.7522],[-122.3758,37.7487],[-122.3849,37.7481],[-122.3847,37.7483],[-122.3873,37.7476],[-122.3878,37.7479],[-122.3904,37.7477],[-122.3929,37.7485],[-122.393,37.7476],[-122.3905,37.7467],[-122.3875,37.7471],[-122.3761,37.7471],[-122.375,37.7467],[-122.3748,37.7464],[-122.3749,37.7458],[-122.3741,37.745],[-122.3728,37.7455],[-122.3676,37.7401],[-122.3683,37.7398],[-122.374,37.7396],[-122.3736,37.7388],[-122.3726,37.7383],[-122.3674,37.7382],[-122.3713,37.7371],[-122.3729,37.737],[-122.3755,37.7383],[-122.3763,37.7384],[-122.376,37.738],[-122.3752,37.7378],[-122.3749,37.7373],[-122.3752,37.7362],[-122.376,37.7358],[-122.3759,37.735],[-122.3753,37.7354],[-122.3749,37.7349],[-122.3751,37.7346],[-122.3749,37.7344],[-122.375,37.7339],[-122.3757,37.7329],[-122.3746,37.7329],[-122.3748,37.7325],[-122.3742,37.7326],[-122.3719,37.7342],[-122.3692,37.732],[-122.3687,37.732],[-122.3684,37.7323],[-122.3675,37.7319],[-122.3667,37.7322],[-122.3653,37.7338],[-122.3665,37.7322],[-122.3653,37.733],[-122.3662,37.7319],[-122.365,37.7328],[-122.3658,37.7317],[-122.3648,37.7325],[-122.3651,37.7321],[-122.3637,37.7313],[-122.3629,37.7321],[-122.3626,37.732],[-122.3634,37.7311],[-122.3629,37.7308],[-122.3621,37.7317],[-122.3618,37.7315],[-122.3626,37.7306],[-122.3619,37.7301],[-122.3609,37.7299],[-122.3607,37.7302],[-122.3599,37.7303],[-122.3588,37.7298],[-122.3623,37.7285],[-122.3577,37.7294],[-122.3575,37.7292],[-122.3604,37.7282],[-122.357,37.7287],[-122.3577,37.7263],[-122.3616,37.7252],[-122.3613,37.7242],[-122.358,37.7249],[-122.3578,37.7246],[-122.3615,37.7238],[-122.3649,37.7257],[-122.3653,37.7255],[-122.3624,37.7237],[-122.3628,37.7233],[-122.36,37.7216],[-122.3602,37.7214],[-122.363,37.723],[-122.3638,37.7221],[-122.3591,37.7193],[-122.36,37.7185],[-122.3627,37.7201],[-122.3637,37.7191],[-122.3586,37.7159],[-122.3626,37.718],[-122.3639,37.7167],[-122.36,37.7143],[-122.364,37.7166],[-122.3652,37.7154],[-122.3652,37.7152],[-122.3611,37.7129],[-122.3612,37.7128],[-122.3654,37.7152],[-122.3644,37.7163],[-122.3646,37.7165],[-122.3655,37.716],[-122.3678,37.7177],[-122.3695,37.7178],[-122.3705,37.7187],[-122.3722,37.719],[-122.374,37.7189],[-122.3745,37.7198],[-122.3756,37.7205],[-122.376,37.7227],[-122.3771,37.7242],[-122.3789,37.7238],[-122.38,37.7222],[-122.3808,37.7218],[-122.3829,37.7226],[-122.385,37.7241],[-122.3865,37.7245],[-122.3869,37.7242],[-122.3828,37.7219],[-122.3828,37.7214],[-122.3834,37.7205],[-122.3832,37.7201],[-122.3818,37.7194],[-122.3813,37.7188],[-122.3804,37.7187],[-122.3761,37.7161],[-122.3773,37.7144],[-122.3789,37.7131],[-122.38,37.7116],[-122.3801,37.7106],[-122.379,37.71],[-122.3779,37.7086],[-122.3769,37.7089],[-122.3761,37.7097],[-122.3746,37.7091],[-122.3744,37.7087],[-122.3756,37.7084],[-122.3794,37.7084],[-122.3845,37.7093],[-122.386,37.71],[-122.3868,37.7098],[-122.3881,37.7087],[-122.3897,37.7096],[-122.3905,37.7092],[-122.3915,37.7097],[-122.3932,37.7084],[-122.395,37.7084],[-122.3957,37.7115],[-122.3969,37.7138],[-122.3986,37.7157],[-122.4,37.7211],[-122.4035,37.7305],[-122.4063,37.7348],[-122.4075,37.7358],[-122.4081,37.7383],[-122.4073,37.7421],[-122.4049,37.7453],[-122.4036,37.7494],[-122.3825,37.7506],[-122.3828,37.7518]]]]},{"id":"chinatown","name":"Chinatown","c":[[[[-122.4088,37.7902],[-122.4103,37.7974],[-122.4055,37.798],[-122.404,37.7908],[-122.4088,37.7902]]]]},{"id":"mission","name":"Mission","c":[[[[-122.4248,37.7478],[-122.4268,37.7696],[-122.4263,37.7696],[-122.4233,37.7721],[-122.4227,37.7706],[-122.4212,37.7702],[-122.4088,37.7692],[-122.407,37.7689],[-122.4053,37.7679],[-122.405,37.7647],[-122.4055,37.7625],[-122.4063,37.7609],[-122.4062,37.7595],[-122.4039,37.7578],[-122.4033,37.7567],[-122.4029,37.7545],[-122.403,37.7511],[-122.4036,37.7494],[-122.4058,37.7491],[-122.4076,37.7484],[-122.4248,37.7478]]]]},{"id":"oceanview-ingleside","name":"Oceanview/Ingleside","c":[[[[-122.4531,37.7233],[-122.4483,37.7214],[-122.4487,37.7178],[-122.4525,37.7137],[-122.4544,37.7126],[-122.4591,37.7082],[-122.4711,37.7083],[-122.4712,37.7126],[-122.4726,37.7179],[-122.4626,37.7179],[-122.4626,37.7182],[-122.4622,37.7182],[-122.4622,37.7253],[-122.4531,37.7233]]]]},{"id":"outer-mission","name":"Outer Mission/Excelsior","c":[[[[-122.4337,37.7131],[-122.435,37.7083],[-122.4538,37.7082],[-122.4484,37.7104],[-122.4455,37.7119],[-122.4437,37.7136],[-122.4487,37.7174],[-122.4481,37.723],[-122.4353,37.724],[-122.428,37.732],[-122.4246,37.7314],[-122.4235,37.7317],[-122.4228,37.7314],[-122.4217,37.7318],[-122.4155,37.7322],[-122.4145,37.7275],[-122.4204,37.7259],[-122.4176,37.7202],[-122.4235,37.719],[-122.4234,37.7198],[-122.4255,37.7202],[-122.4264,37.7186],[-122.4258,37.7183],[-122.4264,37.7167],[-122.4261,37.7157],[-122.4312,37.7166],[-122.4337,37.7131]]]]},{"id":"tenderloin-soma","name":"Tenderloin/SoMa","c":[[[[-122.422,37.7885],[-122.4072,37.7904],[-122.4062,37.7857],[-122.4059,37.7858],[-122.4027,37.7833],[-122.4156,37.7731],[-122.4187,37.7756],[-122.4222,37.7729],[-122.4243,37.7834],[-122.421,37.7839],[-122.422,37.7885]]]]},{"id":"treasure-island","name":"Treasure Island","c":[[[[-122.3731,37.8323],[-122.3686,37.8311],[-122.3628,37.8226],[-122.3636,37.8209],[-122.3605,37.8201],[-122.3606,37.8198],[-122.3636,37.8205],[-122.3643,37.8189],[-122.3648,37.8184],[-122.365,37.8185],[-122.3711,37.816],[-122.3698,37.8134],[-122.3676,37.8123],[-122.3667,37.8124],[-122.364,37.814],[-122.3621,37.8141],[-122.3595,37.815],[-122.3589,37.8148],[-122.3593,37.8134],[-122.3611,37.8125],[-122.3612,37.8102],[-122.3607,37.8103],[-122.3602,37.8109],[-122.3605,37.8102],[-122.3611,37.8101],[-122.361,37.8081],[-122.3617,37.8077],[-122.3619,37.8071],[-122.3652,37.8076],[-122.3673,37.8074],[-122.3678,37.8079],[-122.3703,37.8086],[-122.3717,37.8095],[-122.3728,37.8108],[-122.3728,37.8112],[-122.3722,37.8114],[-122.3716,37.813],[-122.3718,37.8136],[-122.3714,37.8136],[-122.3712,37.8144],[-122.3715,37.8153],[-122.3748,37.8202],[-122.3754,37.8196],[-122.3748,37.8203],[-122.3791,37.8268],[-122.3777,37.8304],[-122.3734,37.8323],[-122.373,37.833],[-122.3725,37.8333],[-122.3731,37.8323]]]]},{"id":"visitacion-valley","name":"Visitacion Valley","c":[[[[-122.395,37.7084],[-122.4209,37.7083],[-122.4238,37.7095],[-122.4265,37.7112],[-122.4311,37.7128],[-122.4335,37.7133],[-122.4327,37.7149],[-122.4311,37.7166],[-122.4261,37.7157],[-122.4264,37.7167],[-122.4261,37.7184],[-122.4265,37.7186],[-122.4258,37.7194],[-122.4257,37.7202],[-122.4234,37.7198],[-122.4235,37.719],[-122.411,37.7217],[-122.4011,37.7243],[-122.3986,37.7157],[-122.3969,37.7138],[-122.3957,37.7115],[-122.395,37.7084]]]]},{"id":"western-addition","name":"Western Addition","c":[[[[-122.4222,37.7729],[-122.4263,37.7696],[-122.4314,37.7693],[-122.4332,37.7775],[-122.4398,37.7766],[-122.4404,37.7794],[-122.441,37.7794],[-122.4417,37.7822],[-122.4428,37.7829],[-122.4438,37.7876],[-122.4223,37.7903],[-122.421,37.7839],[-122.4243,37.7834],[-122.4222,37.7729]]]]}];
    // and, after the districts, the rest of the city's neighborhoods (Bryan, 2026-12-09: "Add 'Other Neighborhoods' after
    // districts"): DataSF's Analysis Neighborhoods (j2bu-swwd), less the ones above and the three parks, marked o: 1
    REGIONS = C.REGIONS = REGIONS.concat([{"id":"bernal-heights","name":"Bernal Heights","o":1,"c":[[[[-122.4036,37.7493],[-122.4039,37.7484],[-122.4036,37.7478],[-122.4043,37.7459],[-122.4042,37.7452],[-122.4046,37.7441],[-122.4069,37.7408],[-122.4069,37.738],[-122.4082,37.7376],[-122.4087,37.736],[-122.41,37.7347],[-122.4138,37.7327],[-122.4159,37.7321],[-122.4204,37.732],[-122.4246,37.7315],[-122.428,37.732],[-122.4261,37.734],[-122.4286,37.7351],[-122.4256,37.7373],[-122.4247,37.7384],[-122.4223,37.7455],[-122.4213,37.7474],[-122.4214,37.7481],[-122.4079,37.7484],[-122.4036,37.7493]]]]},{"id":"castro-upper-market","name":"Castro/Upper Market","o":1,"c":[[[[-122.4263,37.7696],[-122.4269,37.7692],[-122.4267,37.769],[-122.4256,37.7566],[-122.4378,37.7559],[-122.4378,37.7555],[-122.4389,37.7554],[-122.4392,37.759],[-122.4422,37.7589],[-122.4422,37.7566],[-122.443,37.7562],[-122.445,37.7573],[-122.4451,37.757],[-122.4444,37.7564],[-122.4469,37.7565],[-122.4479,37.7576],[-122.4464,37.7589],[-122.4464,37.7611],[-122.4468,37.7618],[-122.4464,37.7618],[-122.4464,37.7622],[-122.4457,37.7623],[-122.4447,37.7633],[-122.444,37.765],[-122.4426,37.7659],[-122.4419,37.766],[-122.4406,37.767],[-122.4401,37.7678],[-122.4388,37.7684],[-122.4383,37.769],[-122.4263,37.7696]]]]},{"id":"financial-district-south-beach","name":"Financial District/South Beach","o":1,"c":[[[[-122.4006,37.806],[-122.4008,37.8034],[-122.3985,37.8046],[-122.3982,37.8043],[-122.4,37.8032],[-122.3996,37.8028],[-122.3978,37.8038],[-122.3975,37.8035],[-122.3996,37.8023],[-122.3994,37.8018],[-122.3971,37.803],[-122.3961,37.802],[-122.3984,37.8007],[-122.398,37.8002],[-122.3958,37.8015],[-122.3954,37.8012],[-122.3976,37.7998],[-122.3973,37.7994],[-122.3969,37.7996],[-122.3973,37.7994],[-122.3967,37.7988],[-122.3944,37.8002],[-122.3943,37.8001],[-122.3966,37.7987],[-122.3959,37.7979],[-122.3938,37.7989],[-122.3936,37.7987],[-122.3955,37.7975],[-122.395,37.7973],[-122.3952,37.7971],[-122.3932,37.7982],[-122.3929,37.798],[-122.3947,37.7966],[-122.3932,37.7975],[-122.3941,37.7969],[-122.393,37.7956],[-122.3916,37.7962],[-122.3912,37.7958],[-122.3924,37.7948],[-122.3916,37.7945],[-122.392,37.7939],[-122.3917,37.7934],[-122.3888,37.791],[-122.3886,37.7903],[-122.388,37.7905],[-122.3884,37.7903],[-122.3882,37.79],[-122.3857,37.791],[-122.3855,37.7905],[-122.3876,37.7898],[-122.3873,37.7893],[-122.3853,37.7898],[-122.3851,37.7892],[-122.3872,37.7888],[-122.387,37.7882],[-122.3853,37.7885],[-122.3851,37.7881],[-122.3874,37.7877],[-122.3874,37.7872],[-122.3845,37.7874],[-122.3844,37.7857],[-122.3876,37.7854],[-122.3876,37.7849],[-122.3855,37.785],[-122.3854,37.7846],[-122.3877,37.7844],[-122.3877,37.7839],[-122.3863,37.784],[-122.3862,37.7834],[-122.3878,37.7832],[-122.3876,37.7828],[-122.3881,37.7824],[-122.3881,37.7819],[-122.3894,37.7815],[-122.3927,37.7789],[-122.4005,37.785],[-122.4027,37.7833],[-122.4058,37.7857],[-122.4073,37.7846],[-122.4077,37.7847],[-122.4088,37.7902],[-122.4071,37.7904],[-122.4075,37.7922],[-122.4044,37.7926],[-122.4046,37.7936],[-122.4001,37.7941],[-122.4009,37.7977],[-122.402,37.7975],[-122.4032,37.8031],[-122.4048,37.8029],[-122.4052,37.8048],[-122.4023,37.8051],[-122.4006,37.806]]]]},{"id":"glen-park","name":"Glen Park","o":1,"c":[[[[-122.4474,37.7465],[-122.4473,37.7461],[-122.4469,37.7461],[-122.446,37.7451],[-122.4454,37.7438],[-122.4439,37.7433],[-122.4429,37.7438],[-122.4426,37.7443],[-122.4417,37.7446],[-122.4413,37.7452],[-122.4401,37.7453],[-122.4365,37.7429],[-122.4356,37.7415],[-122.4354,37.7419],[-122.4356,37.7432],[-122.4333,37.7433],[-122.4333,37.7419],[-122.4324,37.7418],[-122.4233,37.7423],[-122.4247,37.7384],[-122.4256,37.7373],[-122.4286,37.7351],[-122.4324,37.7332],[-122.4407,37.7351],[-122.4417,37.736],[-122.4433,37.7357],[-122.4437,37.7359],[-122.4437,37.7364],[-122.4424,37.7374],[-122.4426,37.7395],[-122.4439,37.7401],[-122.4447,37.7408],[-122.4459,37.7411],[-122.4467,37.7424],[-122.4491,37.7428],[-122.4499,37.7433],[-122.4516,37.7455],[-122.4474,37.7465]]]]},{"id":"haight-ashbury","name":"Haight Ashbury","o":1,"c":[[[[-122.4325,37.7738],[-122.4316,37.7693],[-122.4383,37.769],[-122.4388,37.7684],[-122.4401,37.7678],[-122.4406,37.767],[-122.4419,37.766],[-122.4426,37.7659],[-122.444,37.765],[-122.4447,37.7633],[-122.4457,37.7623],[-122.4464,37.7622],[-122.4464,37.7618],[-122.452,37.7615],[-122.4539,37.7711],[-122.4325,37.7738]]]]},{"id":"hayes-valley","name":"Hayes Valley","o":1,"c":[[[[-122.4193,37.7751],[-122.4263,37.7696],[-122.4316,37.7693],[-122.4325,37.7738],[-122.4407,37.7727],[-122.4415,37.7764],[-122.4234,37.7787],[-122.4235,37.7797],[-122.4202,37.7801],[-122.4193,37.7751]]]]},{"id":"inner-richmond","name":"Inner Richmond","o":1,"c":[[[[-122.4595,37.7897],[-122.4584,37.7743],[-122.4653,37.7734],[-122.4718,37.7731],[-122.4726,37.7844],[-122.4724,37.7872],[-122.4709,37.7872],[-122.4595,37.7897]]]]},{"id":"inner-sunset","name":"Inner Sunset","o":1,"c":[[[[-122.4529,37.7664],[-122.452,37.7615],[-122.4468,37.7618],[-122.4464,37.7611],[-122.4464,37.7589],[-122.4473,37.7579],[-122.4479,37.7576],[-122.4485,37.759],[-122.4509,37.7587],[-122.4533,37.7578],[-122.454,37.7572],[-122.4551,37.7551],[-122.4552,37.7543],[-122.456,37.7529],[-122.4561,37.7518],[-122.4564,37.7515],[-122.459,37.7519],[-122.4615,37.7515],[-122.4634,37.753],[-122.4645,37.7529],[-122.4644,37.7523],[-122.4638,37.752],[-122.4634,37.7512],[-122.4643,37.751],[-122.4642,37.7507],[-122.4649,37.751],[-122.4665,37.7509],[-122.4663,37.7491],[-122.476,37.7486],[-122.4773,37.7654],[-122.4589,37.7663],[-122.4569,37.7659],[-122.4529,37.7664]]]]},{"id":"japantown","name":"Japantown","o":1,"c":[[[[-122.4247,37.7853],[-122.438,37.7838],[-122.4428,37.7829],[-122.4432,37.7848],[-122.425,37.7871],[-122.4247,37.7853]]]]},{"id":"lakeshore","name":"Lakeshore","o":1,"c":[[[[-122.5085,37.7354],[-122.5012,37.7353],[-122.4992,37.7343],[-122.4966,37.7338],[-122.4991,37.7316],[-122.498,37.7313],[-122.4972,37.7295],[-122.4964,37.729],[-122.4935,37.7296],[-122.4923,37.7288],[-122.4914,37.7289],[-122.4899,37.7302],[-122.4892,37.7303],[-122.4866,37.7296],[-122.4862,37.7309],[-122.4819,37.7312],[-122.4749,37.7311],[-122.4746,37.7289],[-122.475,37.7212],[-122.4753,37.7203],[-122.4749,37.7194],[-122.4726,37.7172],[-122.4713,37.7127],[-122.4713,37.7083],[-122.5028,37.7081],[-122.5036,37.7118],[-122.504,37.7121],[-122.506,37.7191],[-122.5061,37.7207],[-122.508,37.7298],[-122.508,37.7316],[-122.5084,37.7329],[-122.5083,37.7348],[-122.5085,37.7354]]]]},{"id":"lone-mountain-usf","name":"Lone Mountain/USF","o":1,"c":[[[[-122.4428,37.7829],[-122.4415,37.7821],[-122.441,37.7794],[-122.4421,37.7792],[-122.4409,37.7736],[-122.4541,37.7719],[-122.4547,37.7748],[-122.4584,37.7743],[-122.4587,37.7813],[-122.4555,37.7814],[-122.4474,37.7826],[-122.4428,37.7829]]]]},{"id":"marina","name":"Marina","o":1,"c":[[[[-122.4266,37.8097],[-122.4265,37.8077],[-122.4255,37.806],[-122.4236,37.7967],[-122.4368,37.795],[-122.437,37.7959],[-122.4467,37.7947],[-122.4478,37.8016],[-122.4488,37.8018],[-122.4496,37.8028],[-122.4494,37.8037],[-122.4482,37.8045],[-122.4485,37.8061],[-122.4481,37.8064],[-122.4481,37.8069],[-122.4472,37.8075],[-122.441,37.8082],[-122.44,37.8088],[-122.4404,37.8082],[-122.4418,37.808],[-122.4415,37.8079],[-122.4414,37.8078],[-122.4416,37.8078],[-122.4423,37.8079],[-122.4424,37.8078],[-122.4423,37.8078],[-122.442,37.8079],[-122.442,37.8077],[-122.4427,37.8076],[-122.4428,37.8078],[-122.4427,37.8075],[-122.4429,37.8075],[-122.4429,37.8078],[-122.4433,37.8077],[-122.4431,37.8074],[-122.4434,37.8074],[-122.4433,37.8077],[-122.4439,37.8072],[-122.4453,37.8071],[-122.4446,37.8069],[-122.4452,37.807],[-122.4453,37.8067],[-122.4456,37.8069],[-122.4455,37.8067],[-122.4456,37.8069],[-122.4464,37.8067],[-122.446,37.8068],[-122.4457,37.8065],[-122.447,37.8065],[-122.4467,37.806],[-122.4469,37.806],[-122.4467,37.8059],[-122.4468,37.8054],[-122.4457,37.8058],[-122.4425,37.806],[-122.4426,37.8066],[-122.4431,37.8065],[-122.4426,37.8065],[-122.4426,37.8064],[-122.4456,37.8061],[-122.444,37.8064],[-122.4442,37.8068],[-122.4439,37.8068],[-122.444,37.8065],[-122.4439,37.8065],[-122.4436,37.8066],[-122.4436,37.8069],[-122.4436,37.8069],[-122.4429,37.8071],[-122.4436,37.8069],[-122.4436,37.8066],[-122.4425,37.8067],[-122.4425,37.8071],[-122.4423,37.8068],[-122.4423,37.8072],[-122.4426,37.8072],[-122.441,37.8075],[-122.4423,37.8071],[-122.4422,37.8068],[-122.4358,37.8076],[-122.4359,37.8077],[-122.4339,37.8079],[-122.4338,37.8079],[-122.4336,37.8082],[-122.4329,37.8079],[-122.4336,37.8082],[-122.4338,37.8079],[-122.4339,37.8079],[-122.4358,37.8077],[-122.4339,37.8079],[-122.4358,37.8076],[-122.4357,37.8073],[-122.4336,37.8076],[-122.4357,37.8072],[-122.4356,37.8069],[-122.4331,37.8073],[-122.4344,37.807],[-122.434,37.8067],[-122.4329,37.807],[-122.434,37.8067],[-122.434,37.8064],[-122.4329,37.8066],[-122.434,37.8064],[-122.4339,37.8061],[-122.4328,37.8063],[-122.4339,37.8061],[-122.4339,37.8058],[-122.4328,37.806],[-122.4339,37.8058],[-122.4336,37.8056],[-122.4327,37.8057],[-122.4324,37.806],[-122.4326,37.8059],[-122.4324,37.8061],[-122.4325,37.8066],[-122.4323,37.8061],[-122.4324,37.806],[-122.4322,37.8061],[-122.4326,37.8085],[-122.4323,37.8085],[-122.4321,37.8072],[-122.4314,37.8073],[-122.4317,37.809],[-122.4313,37.8091],[-122.4309,37.8073],[-122.4303,37.8075],[-122.4306,37.8092],[-122.4301,37.8092],[-122.4298,37.8078],[-122.4282,37.8084],[-122.427,37.8081],[-122.4275,37.8086],[-122.428,37.8086],[-122.4275,37.8088],[-122.4267,37.8082],[-122.4268,37.809],[-122.4268,37.8094],[-122.4267,37.8096],[-122.4266,37.8097]]]]},{"id":"mission-bay","name":"Mission Bay","o":1,"c":[[[[-122.3847,37.7829],[-122.3847,37.7825],[-122.3878,37.7823],[-122.3878,37.7818],[-122.3849,37.7818],[-122.3876,37.7815],[-122.3876,37.781],[-122.3848,37.7813],[-122.3848,37.781],[-122.3876,37.7809],[-122.3875,37.7805],[-122.3848,37.7808],[-122.3848,37.7805],[-122.3875,37.7805],[-122.3875,37.78],[-122.3848,37.7803],[-122.3848,37.7801],[-122.3875,37.78],[-122.3875,37.7797],[-122.3848,37.7799],[-122.3848,37.7797],[-122.3874,37.7796],[-122.3874,37.7793],[-122.3847,37.7795],[-122.3847,37.7793],[-122.3874,37.7793],[-122.3874,37.7789],[-122.3848,37.7792],[-122.3848,37.779],[-122.3874,37.7789],[-122.3874,37.7786],[-122.3851,37.7788],[-122.3851,37.7786],[-122.3874,37.7786],[-122.3873,37.7784],[-122.3853,37.7785],[-122.3877,37.7783],[-122.3904,37.7771],[-122.3899,37.7765],[-122.3876,37.7767],[-122.3871,37.7761],[-122.385,37.7763],[-122.3849,37.7753],[-122.387,37.7751],[-122.3869,37.7743],[-122.3818,37.7746],[-122.3815,37.7719],[-122.3847,37.7734],[-122.3868,37.7733],[-122.3864,37.7715],[-122.3858,37.7707],[-122.3856,37.7722],[-122.3857,37.7714],[-122.3853,37.7716],[-122.3857,37.7706],[-122.3832,37.7697],[-122.3834,37.7693],[-122.3856,37.7702],[-122.3848,37.7687],[-122.3851,37.7681],[-122.3824,37.7677],[-122.3858,37.7673],[-122.3866,37.7657],[-122.3879,37.7644],[-122.3882,37.767],[-122.394,37.7666],[-122.3938,37.7653],[-122.4045,37.7647],[-122.405,37.7697],[-122.4039,37.7701],[-122.3994,37.7736],[-122.401,37.7748],[-122.3988,37.7766],[-122.3972,37.7753],[-122.3894,37.7815],[-122.3881,37.7819],[-122.3881,37.7824],[-122.3876,37.7828],[-122.3847,37.7829]]]]},{"id":"nob-hill","name":"Nob Hill","o":1,"c":[[[[-122.4123,37.7991],[-122.4114,37.7945],[-122.4097,37.7947],[-122.4092,37.792],[-122.4075,37.7922],[-122.4071,37.7904],[-122.4088,37.7902],[-122.4084,37.7883],[-122.4217,37.7867],[-122.4227,37.7922],[-122.4161,37.793],[-122.4172,37.7985],[-122.4123,37.7991]]]]},{"id":"noe-valley","name":"Noe Valley","o":1,"c":[[[[-122.4255,37.7565],[-122.4249,37.7479],[-122.4214,37.7481],[-122.4213,37.7474],[-122.4233,37.7423],[-122.4324,37.7418],[-122.4333,37.7419],[-122.4333,37.7433],[-122.4356,37.7432],[-122.4354,37.7419],[-122.4356,37.7415],[-122.4365,37.7429],[-122.4401,37.7453],[-122.4413,37.7452],[-122.4417,37.7446],[-122.4441,37.7433],[-122.4456,37.7439],[-122.446,37.7451],[-122.4469,37.7461],[-122.4473,37.7461],[-122.4474,37.7466],[-122.4451,37.747],[-122.4446,37.7467],[-122.4448,37.747],[-122.4442,37.7476],[-122.4443,37.7484],[-122.4436,37.7494],[-122.4428,37.7524],[-122.4425,37.7524],[-122.4403,37.7552],[-122.4378,37.7555],[-122.4378,37.7559],[-122.4255,37.7565]]]]},{"id":"north-beach","name":"North Beach","o":1,"c":[[[[-122.4199,37.8116],[-122.4197,37.8111],[-122.419,37.8108],[-122.4195,37.8114],[-122.4188,37.8115],[-122.4154,37.8092],[-122.4152,37.8092],[-122.4154,37.8094],[-122.4149,37.8092],[-122.4152,37.8095],[-122.4148,37.8093],[-122.4153,37.8098],[-122.4134,37.8092],[-122.4143,37.8099],[-122.414,37.8101],[-122.4126,37.8091],[-122.4124,37.8092],[-122.4126,37.8094],[-122.4121,37.8093],[-122.4123,37.8096],[-122.412,37.8093],[-122.4129,37.8105],[-122.4115,37.8112],[-122.4127,37.8106],[-122.4112,37.8089],[-122.4113,37.8091],[-122.4105,37.8088],[-122.4104,37.8093],[-122.4105,37.8088],[-122.4104,37.8093],[-122.4106,37.8097],[-122.4111,37.8094],[-122.4112,37.8097],[-122.4106,37.8097],[-122.4109,37.8102],[-122.4117,37.8097],[-122.4119,37.81],[-122.4109,37.8102],[-122.4112,37.8108],[-122.4121,37.8104],[-122.412,37.8103],[-122.4121,37.8105],[-122.4112,37.8108],[-122.4112,37.8111],[-122.4101,37.8115],[-122.4085,37.8113],[-122.4076,37.8088],[-122.4085,37.8113],[-122.4102,37.8115],[-122.4104,37.8114],[-122.41,37.8114],[-122.4086,37.8112],[-122.4102,37.8113],[-122.41,37.8109],[-122.4086,37.8107],[-122.41,37.8109],[-122.4101,37.8104],[-122.4084,37.8101],[-122.4101,37.8104],[-122.4101,37.8099],[-122.4082,37.8098],[-122.4083,37.8096],[-122.4101,37.8099],[-122.4098,37.8094],[-122.4098,37.8096],[-122.408,37.8093],[-122.4096,37.8095],[-122.4096,37.8091],[-122.4079,37.8089],[-122.4096,37.809],[-122.4094,37.8087],[-122.4083,37.8085],[-122.4082,37.8083],[-122.4081,37.8085],[-122.408,37.8082],[-122.4079,37.8084],[-122.4079,37.8081],[-122.4078,37.8084],[-122.4079,37.8081],[-122.4079,37.8081],[-122.4076,37.8084],[-122.4075,37.8079],[-122.4066,37.8078],[-122.4068,37.81],[-122.4062,37.8101],[-122.4059,37.8072],[-122.4053,37.8069],[-122.4044,37.8089],[-122.4039,37.8087],[-122.4047,37.807],[-122.404,37.8066],[-122.4028,37.808],[-122.4023,37.8078],[-122.4034,37.8065],[-122.4028,37.806],[-122.4009,37.8076],[-122.4004,37.8073],[-122.4006,37.806],[-122.4018,37.8053],[-122.4052,37.8048],[-122.4048,37.8029],[-122.4032,37.8031],[-122.402,37.7975],[-122.4055,37.7971],[-122.4168,37.8049],[-122.4169,37.8052],[-122.4187,37.8059],[-122.4192,37.8085],[-122.4179,37.8086],[-122.4179,37.8088],[-122.4199,37.8089],[-122.4199,37.8091],[-122.4183,37.8091],[-122.4189,37.8094],[-122.4179,37.809],[-122.4173,37.8081],[-122.4163,37.8083],[-122.4163,37.8085],[-122.4172,37.8085],[-122.4162,37.8085],[-122.4162,37.8089],[-122.4174,37.8089],[-122.4174,37.8092],[-122.4206,37.8113],[-122.4204,37.8115],[-122.4198,37.8113],[-122.4199,37.8116]]]]},{"id":"outer-richmond","name":"Outer Richmond","o":1,"c":[[[[-122.4726,37.7863],[-122.4718,37.7731],[-122.5111,37.7713],[-122.5131,37.7708],[-122.5134,37.7773],[-122.5146,37.7785],[-122.5145,37.7792],[-122.5149,37.7797],[-122.5146,37.7799],[-122.5145,37.7804],[-122.5147,37.7811],[-122.5138,37.7815],[-122.5135,37.7827],[-122.5131,37.7828],[-122.5125,37.7837],[-122.5127,37.7841],[-122.5121,37.7838],[-122.5119,37.7843],[-122.5099,37.7848],[-122.5098,37.784],[-122.5075,37.7822],[-122.5108,37.7821],[-122.5099,37.7806],[-122.493,37.7816],[-122.4935,37.7835],[-122.4872,37.7838],[-122.4873,37.7856],[-122.4726,37.7863]]]]},{"id":"pacific-heights","name":"Pacific Heights","o":1,"c":[[[[-122.4236,37.7967],[-122.4223,37.7904],[-122.4256,37.79],[-122.425,37.7871],[-122.4432,37.7848],[-122.4438,37.7876],[-122.4454,37.7874],[-122.4467,37.7947],[-122.437,37.7959],[-122.4368,37.795],[-122.4236,37.7967]]]]},{"id":"portola","name":"Portola","o":1,"c":[[[[-122.4047,37.7329],[-122.4022,37.7281],[-122.4012,37.7246],[-122.3991,37.7197],[-122.3989,37.7187],[-122.3997,37.7162],[-122.4004,37.7192],[-122.4036,37.7183],[-122.4039,37.7188],[-122.4061,37.7198],[-122.4067,37.7192],[-122.4071,37.7201],[-122.411,37.7191],[-122.413,37.7239],[-122.4159,37.7231],[-122.4156,37.7222],[-122.4166,37.7222],[-122.4169,37.7228],[-122.4179,37.7226],[-122.4184,37.7238],[-122.4194,37.7235],[-122.4199,37.7247],[-122.4179,37.7252],[-122.4184,37.7264],[-122.4145,37.7275],[-122.4152,37.7292],[-122.4169,37.7288],[-122.4195,37.729],[-122.4194,37.7314],[-122.4218,37.7311],[-122.4217,37.7318],[-122.4159,37.7321],[-122.4144,37.7324],[-122.4095,37.735],[-122.4085,37.7363],[-122.4082,37.7376],[-122.4071,37.738],[-122.4065,37.7355],[-122.4047,37.7329]]]]},{"id":"potrero-hill","name":"Potrero Hill","o":1,"c":[[[[-122.3849,37.7672],[-122.3848,37.767],[-122.3829,37.7671],[-122.3828,37.7668],[-122.3859,37.7666],[-122.3865,37.7654],[-122.3866,37.7639],[-122.3872,37.7635],[-122.3863,37.7631],[-122.3852,37.7634],[-122.3851,37.7623],[-122.3843,37.7621],[-122.3843,37.7641],[-122.3841,37.7623],[-122.3834,37.7623],[-122.3837,37.7625],[-122.3839,37.7641],[-122.3836,37.7643],[-122.3833,37.7641],[-122.3831,37.7623],[-122.3823,37.7624],[-122.3823,37.7646],[-122.3821,37.7624],[-122.3817,37.7624],[-122.3817,37.7647],[-122.3812,37.7649],[-122.381,37.7622],[-122.3833,37.7621],[-122.382,37.7606],[-122.3817,37.7606],[-122.3818,37.7621],[-122.3813,37.7621],[-122.3811,37.7602],[-122.3806,37.7602],[-122.3809,37.7633],[-122.3807,37.7633],[-122.3804,37.7602],[-122.3795,37.7603],[-122.3798,37.7635],[-122.3795,37.7635],[-122.3792,37.7599],[-122.3815,37.7596],[-122.3812,37.7583],[-122.3814,37.7564],[-122.3808,37.7552],[-122.3841,37.7549],[-122.384,37.7546],[-122.383,37.7546],[-122.3827,37.7534],[-122.3817,37.7532],[-122.3965,37.7523],[-122.3964,37.7512],[-122.4026,37.7506],[-122.4029,37.7495],[-122.4038,37.7494],[-122.403,37.7528],[-122.4033,37.7562],[-122.4038,37.7571],[-122.4059,37.7589],[-122.4065,37.7603],[-122.4063,37.7614],[-122.4052,37.7635],[-122.4051,37.7646],[-122.3938,37.7653],[-122.394,37.7666],[-122.3882,37.767],[-122.3879,37.7644],[-122.3866,37.7657],[-122.3858,37.7673],[-122.3849,37.7672]]]]},{"id":"presidio","name":"Presidio","o":1,"c":[[[[-122.4481,37.8069],[-122.4481,37.8064],[-122.4485,37.8061],[-122.4482,37.8045],[-122.4494,37.8037],[-122.4496,37.8028],[-122.4488,37.8018],[-122.4478,37.8016],[-122.4463,37.7919],[-122.4494,37.7916],[-122.4709,37.7872],[-122.4755,37.7868],[-122.4798,37.7868],[-122.4838,37.7877],[-122.4845,37.7892],[-122.484,37.7898],[-122.4843,37.7901],[-122.4844,37.7896],[-122.485,37.7895],[-122.4859,37.7908],[-122.4836,37.794],[-122.4821,37.7985],[-122.4819,37.7988],[-122.4816,37.7987],[-122.4802,37.8014],[-122.4799,37.8029],[-122.4787,37.8055],[-122.4784,37.8081],[-122.4779,37.8084],[-122.478,37.8105],[-122.4777,37.8106],[-122.4777,37.8109],[-122.4765,37.8108],[-122.476,37.8096],[-122.4748,37.8092],[-122.4706,37.8086],[-122.47,37.8094],[-122.4699,37.8094],[-122.4694,37.8091],[-122.47,37.8093],[-122.4705,37.8086],[-122.4688,37.807],[-122.4681,37.807],[-122.4682,37.8067],[-122.4667,37.8058],[-122.4661,37.8064],[-122.4659,37.8063],[-122.4667,37.8058],[-122.4636,37.8049],[-122.4584,37.8055],[-122.4545,37.8065],[-122.4524,37.8063],[-122.4481,37.8069]]]]},{"id":"presidio-heights","name":"Presidio Heights","o":1,"c":[[[[-122.4463,37.7919],[-122.4454,37.7874],[-122.4438,37.7876],[-122.4428,37.7829],[-122.4589,37.7813],[-122.4595,37.7897],[-122.4494,37.7916],[-122.4463,37.7919]]]]},{"id":"russian-hill","name":"Russian Hill","o":1,"c":[[[[-122.4228,37.8103],[-122.4209,37.8088],[-122.4208,37.8091],[-122.4204,37.809],[-122.4207,37.809],[-122.4205,37.8083],[-122.4192,37.8085],[-122.4187,37.8059],[-122.4169,37.8052],[-122.4168,37.8049],[-122.4129,37.8022],[-122.4123,37.7991],[-122.4172,37.7985],[-122.4161,37.793],[-122.4228,37.7923],[-122.4255,37.806],[-122.4263,37.8072],[-122.4266,37.8082],[-122.4263,37.8075],[-122.426,37.8077],[-122.4258,37.8074],[-122.4261,37.8074],[-122.4251,37.8068],[-122.424,37.8066],[-122.423,37.807],[-122.4215,37.8081],[-122.4218,37.8084],[-122.4213,37.8083],[-122.4216,37.8085],[-122.4213,37.8083],[-122.4211,37.8086],[-122.4228,37.8103]]]]},{"id":"seacliff","name":"Seacliff","o":1,"c":[[[[-122.4724,37.7872],[-122.4726,37.7863],[-122.4873,37.7856],[-122.4872,37.7838],[-122.4935,37.7835],[-122.4933,37.7874],[-122.493,37.7877],[-122.4913,37.7883],[-122.4898,37.7895],[-122.4874,37.7894],[-122.4859,37.7908],[-122.485,37.7895],[-122.4844,37.7896],[-122.4843,37.7901],[-122.484,37.7898],[-122.4845,37.7892],[-122.4838,37.7877],[-122.4819,37.7872],[-122.4798,37.7868],[-122.4755,37.7868],[-122.4724,37.7872]]]]},{"id":"south-of-market","name":"South of Market","o":1,"c":[[[[-122.406,37.7857],[-122.4027,37.7833],[-122.4005,37.785],[-122.3927,37.7789],[-122.3972,37.7753],[-122.3988,37.7766],[-122.401,37.7748],[-122.3994,37.7736],[-122.4044,37.7698],[-122.4062,37.7695],[-122.407,37.7701],[-122.408,37.7692],[-122.4084,37.7693],[-122.4097,37.7703],[-122.4109,37.7694],[-122.4187,37.7756],[-122.406,37.7857]]]]},{"id":"sunset-parkside","name":"Sunset/Parkside","o":1,"c":[[[[-122.4773,37.7654],[-122.4749,37.7311],[-122.4819,37.7312],[-122.4862,37.7309],[-122.4866,37.7296],[-122.4892,37.7303],[-122.4899,37.7302],[-122.4914,37.7289],[-122.4923,37.7288],[-122.4935,37.7296],[-122.4964,37.729],[-122.4972,37.7295],[-122.498,37.7313],[-122.4991,37.7316],[-122.4966,37.7338],[-122.4992,37.7343],[-122.5005,37.7351],[-122.502,37.7355],[-122.5085,37.7354],[-122.5089,37.739],[-122.5087,37.7403],[-122.5092,37.7413],[-122.5091,37.7425],[-122.5097,37.7444],[-122.5093,37.7459],[-122.5098,37.7477],[-122.5097,37.7491],[-122.5104,37.7503],[-122.5105,37.7516],[-122.511,37.7525],[-122.5113,37.7543],[-122.5111,37.7552],[-122.512,37.7598],[-122.5119,37.7609],[-122.5125,37.7625],[-122.5124,37.7636],[-122.5102,37.7641],[-122.4773,37.7654]]]]},{"id":"twin-peaks","name":"Twin Peaks","o":1,"c":[[[[-122.4469,37.7565],[-122.4444,37.7564],[-122.4451,37.757],[-122.445,37.7573],[-122.443,37.7562],[-122.4422,37.7566],[-122.4422,37.7589],[-122.4392,37.759],[-122.4389,37.7554],[-122.4403,37.7552],[-122.4425,37.7524],[-122.4428,37.7524],[-122.4436,37.7494],[-122.4443,37.7484],[-122.4442,37.7476],[-122.4448,37.747],[-122.4446,37.7467],[-122.4451,37.747],[-122.4462,37.7468],[-122.4516,37.7455],[-122.4539,37.7457],[-122.4567,37.7467],[-122.4587,37.7468],[-122.4592,37.7473],[-122.4587,37.7476],[-122.4587,37.748],[-122.4604,37.7498],[-122.4615,37.7515],[-122.459,37.7519],[-122.4564,37.7515],[-122.4561,37.7518],[-122.456,37.7529],[-122.454,37.7572],[-122.4528,37.7581],[-122.4509,37.7587],[-122.4485,37.759],[-122.4482,37.7578],[-122.4469,37.7565]]]]},{"id":"west-of-twin-peaks","name":"West of Twin Peaks","o":1,"c":[[[[-122.461,37.751],[-122.4606,37.7499],[-122.4587,37.748],[-122.4587,37.7476],[-122.4592,37.7473],[-122.4587,37.7468],[-122.4567,37.7467],[-122.4539,37.7457],[-122.4518,37.7457],[-122.4499,37.7433],[-122.4491,37.7428],[-122.4467,37.7424],[-122.4459,37.7411],[-122.4447,37.7408],[-122.4439,37.7401],[-122.4427,37.7397],[-122.4424,37.7374],[-122.4437,37.7364],[-122.4437,37.7358],[-122.4417,37.736],[-122.4407,37.7351],[-122.4324,37.7332],[-122.4438,37.7282],[-122.4463,37.726],[-122.4479,37.723],[-122.4523,37.7231],[-122.4622,37.7253],[-122.4623,37.7217],[-122.4723,37.7216],[-122.4726,37.7172],[-122.4749,37.7194],[-122.4753,37.7203],[-122.475,37.7212],[-122.4746,37.7289],[-122.4761,37.7485],[-122.4663,37.7491],[-122.4665,37.7509],[-122.4649,37.751],[-122.4642,37.7507],[-122.4643,37.751],[-122.4634,37.7512],[-122.4638,37.752],[-122.4644,37.7523],[-122.4645,37.7529],[-122.4634,37.753],[-122.461,37.751]]]]}]);
    var RNAME = {}, RIN = {}; REGIONS.forEach(function (r) { RNAME[r.id] = r.name; RIN[r.id] = []; });
    var DIST = C.DIST = [], DBOX = C.DBOX = {};
    polys.forEach(function (ps) {
      var ring = ps[0][0], x = 0, y = 0; ring.forEach(function (p) { x += p[0]; y += p[1]; }); x /= ring.length; y /= ring.length;
      var hit = null; (D.districts || []).forEach(function (d) { if (hit == null && inMulti(x, y, d.c)) hit = d.d; });
      DIST.push(hit);
      var bi = DIST.length - 1;
      REGIONS.forEach(function (r) {
        var inIt = RIN[r.id][bi] = r.t ? (" " + r.t + " ").indexOf(" " + D.geoid[bi].slice(5, 11) + " ") >= 0 : inMulti(x, y, r.c);
        if (!inIt || (ISLAND[bi] && r.id === "epc")) return;   // the tracts' extent leaves out Treasure Island, so the mainland fills the frame
        var b = DBOX[r.id] || (DBOX[r.id] = [1e9, 1e9, -1e9, -1e9]); ps.forEach(function (poly) { poly[0].forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); });
      });
      // a district's extent is its populated blocks' (District 4's boundary takes in the Farallon Islands)
      if (hit != null) { var b = DBOX[hit] || (DBOX[hit] = [1e9, 1e9, -1e9, -1e9]); ps.forEach(function (poly) { poly[0].forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }); }); }
    });
    C.districtOptions = function () { return '<option value="0">All of SF</option><optgroup label="Equity Priority">' + regionOptions(0) + '</optgroup><optgroup label="Supervisor Districts">' + (D.districts || []).map(function (d) { return '<option value="' + d.d + '">District ' + d.d + "</option>"; }).join("") + '</optgroup><optgroup label="Other Neighborhoods">' + regionOptions(1) + "</optgroup>"; };
    function regionOptions(o) { return REGIONS.filter(function (r) { return !!r.o === !!o; }).map(function (r) { return '<option value="' + r.id + '">' + esc(r.name) + "</option>"; }).join(""); }
    // a district's number, an Equity Priority region's id, or 0 for all of SF
    C.parseDistrict = function (v) { return RNAME[v] ? v : /^([1-9]|1[01])$/.test(v || "") ? +v : 0; };
    C.placeName = function (d) { return d === "epc" ? "Equity Priority Communities" : RNAME[d] || "District " + d; };
    function inPlace(i, d) { return RIN[d] ? RIN[d][i] : DIST[i] === d; }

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
          else n += C.pAt(ratioOf(i, k, "best"), C.cutFor(k));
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
          y += p * C.pAt(ratioOf(i, k, "best"), C.cutFor(k));
        }); perKind[k] = [y, n];
      });
      if (!C.district && C.mask === 7) { C.WS = C.alt ? C.alt.work_commuter_share : D.work_commuter_share; C.WC = D.commuters; return; }
      var seen = {}, wy = 0, wn = 0, kw = KINDS.indexOf("work");
      for (var i = 0; i < D.pop.length; i++) { var x = IN[i] && D.rows[i][kw], g = D.geoid[i].slice(0, 12); if (!x || seen[g]) continue; seen[g] = 1; wn += x[BEST + 1]; wy += x[BEST + 1] * workShare(i, x); }
      C.WS = wn ? wy / wn : 0; C.WC = wn;
    }
    C.setDistrict = function (d) { C.district = d || 0; C.IN = DIST.map(function (x, i) { return !C.district || inPlace(i, C.district); }); recount(); };
    C.setDistrict(0);
    C.setModes = function (m) { C.mask = m || 7; recount(); };
    // With the driving selector off typical, a cut of 1.5x reads as the cut it names
    function eff(c) { var q = CARS.filter(function (x) { return x[0] && x[0] === C.car; })[0]; return q && c === P.competitive ? q[1] : c; }
    // the driving choice in words, for the notes: "on a smooth curve, at typical car access"
    var OPT_WORD = { typical: "typical car access", easy: "easy car access", paid: "expensive paid parking" };
    function cutsLabel(o, s) { return MC ? "on a smooth curve, at " + OPT_WORD[C.optionOf(o)] : "within " + o + "× the drive" + (o === s ? "" : " (" + s + "× for high school)"); }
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
    // The driving selector's choices this build has figures for, and its value: setCar("2.4", "1" or null; true is "1",
    // as the old switch had it); parseCar() reads a link's car=.
    C.carChoices = function () { return CARS.filter(function (x) { return hasCut(x[0]); }).map(function (x) { return [x[0], x[2]]; }); };
    C.parseCar = function (v) { v = String(v == null ? "" : v); return v && hasCut(v) ? v : null; };
    C.hasCar = hasCut("1");
    C.setCar = function (v) { C.car = C.parseCar(v === true ? "1" : v); C.pendingCar = undefined; applyCut(); };
    // On the public site the page carries only the typical choice's shares; each other driving choice's are a file
    // beside it (D.tshare_files, site/src/convenience-lite.mjs) that the page fetches when the reader picks it. Until
    // it lands the map keeps the choice it shows, and C.pendingCar is the one picked, for the selector and the link.
    // needsShare(v): the cut whose shares choice v needs and the page's own data lacks, or null; addShare() files them.
    // A choice's own block (ALTS) may be a stub too ({cut, deferred: true}); its file then carries { tshare, alt }.
    var TS0 = D.tshare || null, FILES0 = D.tshare_files || [];
    // the cut whose mode sets the page's data holds only as all-modes values (D.tshare_modes), until addShare() files them
    var MLITE = D.tshare_modes != null ? String(D.tshare_modes) : null;
    C.needsModes = function () { return TS0 && MLITE && FILES0.indexOf(MLITE) >= 0 ? MLITE : null; };
    // a rows file's sets of modes for its blocks, from block i0 on (site/src/convenience-lite.mjs): a block's panel reads them
    C.addModeRows = function (i0, ts) {
      var a = MLITE && TS0 && TS0[MLITE]; if (!a || !ts) return;
      Object.keys(ts).forEach(function (k) { if (a[k]) ts[k].forEach(function (v, j) { if (v != null) a[k][i0 + j] = v; }); });
    };
    C.pendingCar = undefined;
    C.needsShare = function (v) {
      var q = CARS.filter(function (x) { return x[0] && x[0] === v; })[0], c = String(q ? q[1] : P.competitive);
      var stub = ALTS[c] && ALTS[c].deferred;
      return TS0 && (!TS0[c] || stub) && (D.tshare_files || []).indexOf(c) >= 0 ? c : null;
    };
    C.addShare = function (c, x) {
      if (!TS0) return;
      var both = x && x.tshare && x.alt;
      TS0[c] = both ? x.tshare : x;
      if (c === MLITE) MLITE = null;
      if (!both) return;
      var k = "cut" + c;   // under another time of day the page's own block waits in BASE (setPeriodData())
      if (Object.prototype.hasOwnProperty.call(BASE, k)) BASE[k] = x.alt;
      else { D[k] = x.alt; ALTS[c] = x.alt; }
    };
    C.carParam = function () { return C.pendingCar !== undefined ? C.pendingCar : C.car; };
    C.workShare = workShare;
    // a trip type's headline, people first (Bryan, 2026-10-08), as HTML for the line above the map and as short words
    // for the phone's control bar: "412,000 residents (52%) have a competitive option", and "412,000 (52%)"
    C.figure = function (k) {
      var pk = k === "work" ? [C.WS * C.WC, C.WC] : C.perKind[k], pc = pk[1] ? Math.round(100 * pk[0] / pk[1]) : 0;
      var who = k === "work" ? "commuters" : k === "high" ? "students" : "residents";
      return { html: "<b>" + n0(pk[0]) + "</b> " + who + ' <span class="pc">(' + pc + "%)</span> have a competitive option", say: n0(pk[0]) + " (" + pc + "%)" };
    };
    // a trip type's share free to not drive, in whole percent
    C.pct = function (k) { var pk = k === "work" ? [C.WS, 1] : C.perKind[k]; return pk[1] ? Math.round(100 * pk[0] / pk[1]) : 0; };
    // a tile's short name (Bryan, 2026-12-06: "Large parks (no need for > 50 acres)"), and a few more cut to fit one
    // line on a narrow tile
    var SHORT = { park50: "Large parks", grocery: "Any grocery", major: "Supermarket", elementary: "Elementary", middle: "Middle school", commercial: "Shops", clinic: "Doctor", coffee: "Coffee", ggp: "GG Park", hardware: "Hardware", bart: "BART", caltrain: "Caltrain" };
    C.short = function (k) { return SHORT[k] || LABEL[k]; };
    // the single map's title, "Who has a Safe and Convenient Way to <destination>" (Bryan, 2026-12-06),
    // each destination as it reads after "Way to"
    var TO = C.TO = { work: "Work", elementary: "Elementary School", middle: "Middle School", high: "High School", grocery: "a Grocery Store",
      major: "a Major Grocery Store", pharmacy: "a Pharmacy", clinic: "a Doctor or Clinic", commercial: "Shops and Services", post: "a Post Office",
      laundry: "a Laundromat", hardware: "a Hardware Store", restaurant: "a Restaurant", pizza: "Get Pizza", coffee: "a Coffee Shop", park: "a Park",
      park50: "a Large Park", ggp: "Golden Gate Park", library: "a Library", bart: "BART", caltrain: "Caltrain" };
    C.wayTitle = function (k) { return "Who has a Safe and Convenient Way to " + (TO[k] || LABEL[k]) + (C.district ? " from " + C.placeName(C.district) : ""); };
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
        }).join("") + (opts.compact ? "" : '<div class="sm key-cell"><h3>' + (TS ? "Share with a competitive option" : "Best comfortable option vs. car") + '</h3><ul class="key"></ul><p class="kn"></p><p class="hint">' + esc(opts.hint) + "</p></div>");
        box.dataset.built = 1;
        if (opts.onPick) box.addEventListener("click", function (e) { var b = e.target.closest(".sm[data-k]"); if (b) opts.onPick(b.dataset.k); });
      }
      var kc = box.querySelector(".key-cell .key");
      if (kc) kc.innerHTML = TS ? '<li class="srow-wide">' + C.scaleHTML() + "</li>" : RBANDS.map(function (b) { return '<li><span class="sw" style="background:' + b[1] + '"></span>' + esc(b[2]) + "</li>"; }).join("") + '<li><span class="sw" style="background:' + NONE + '"></span>No trip within ' + P.limit_min + " min</li>"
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
        else el.querySelector(".n").innerHTML = "<b>" + C.pct(el.dataset.k) + "%</b> have a competitive option";   // Bryan's wording, 2026-12-14; the tile names the trip, so no "of residents"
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
          if (grey) { if (inPlace(i, grey)) continue; x.fillStyle = OUTSIDE; } else x.fillStyle = tileFill(i, k);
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
        var key = w + "x" + h + "x" + dpr + "x" + (C.district || 0) + "x" + C.mask + "x" + C.CUT + "x" + C.SCUT + "x" + C.under; if (cv.dataset.key === key) return;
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
          ctx.fillStyle = !C.IN[i] ? OUTSIDE : tileFill(i, k); ctx.beginPath();
          polys[i].forEach(function (poly) { poly.forEach(function (ring) { ring.forEach(function (p, j) { var x = ox + (p[0] - x0) * kx * s, y = oy + (y1 - p[1]) * s; if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); }); });
          ctx.fill();
        }
        ctx.restore();
      });
    };
    // the page title names the place in view (Bryan, 2026-12-02: "Change it to 'from District <x>' when district is selected")
    C.title = function () { return "Estimated Residents " + (C.district ? "in " + C.placeName(C.district) + " " : "") + "with Competitive Alternatives to Driving"; };
    // the Where picker with an × that clears it, the × always in the layout and only visible with a district picked, so
    // picking or clearing a district moves nothing. onChange(d) runs on either.
    C.wherePicker = function (sel, onChange) {
      var w = document.createElement("span"); w.className = "where-w";
      sel.parentNode.insertBefore(w, sel); w.appendChild(sel);
      var x = document.createElement("button"); x.type = "button"; x.className = "where-x"; x.textContent = "\u00d7"; x.setAttribute("aria-label", "Clear the region: all of SF");
      w.appendChild(x);
      sel.innerHTML = C.districtOptions();
      function sync() { sel.value = C.district; x.classList.toggle("on", !!C.district); }
      sel.addEventListener("change", function () { onChange(C.parseDistrict(sel.value)); sync(); });
      x.addEventListener("click", function () { onChange(0); sync(); sel.focus(); });
      sync();
      return sync;
    };
    // the mode checkboxes, all checked by default; the last checked box can't be cleared. onChange(mask) on any change.
    C.modesPicker = function (box, onChange) {
      box.innerHTML = '<span class="pick" id="modes-l">Available Modes</span><div class="modes" role="group" aria-labelledby="modes-l">' + MBITS.map(function (b) { return '<label><input type="checkbox" value="' + b[1] + '"> ' + esc(b[2]) + "</label>"; }).join("") + "</div>";
      var boxes = Array.prototype.slice.call(box.querySelectorAll("input"));
      function sync() { var M = C.pendingMask || C.mask; boxes.forEach(function (c) { c.checked = !!(M & +c.value); }); var one = boxes.filter(function (o) { return o.checked; }).length === 1; boxes.forEach(function (c) { c.disabled = one && c.checked; }); }
      boxes.forEach(function (c) { c.addEventListener("change", function () { var m = 0; boxes.forEach(function (o) { if (o.checked) m |= +o.value; }); if (!m) { sync(); return; } onChange(m); sync(); }); });
      sync();
      return sync;
    };
    // The driving selector, under the mode checkboxes; onChange(value) on a pick, null for typical. Hidden over a build
    // with the typical figures only. Returns a function that shows the value in use.
    C.carPicker = function (box, onChange) {
      var cs = C.carChoices();
      if (cs.length < 2 || !A2) { box.style.display = "none"; return function () {}; }
      box.innerHTML = '<label class="pick" for="car">What Is Competitive?</label><select id="car">' + cs.map(function (c) { return '<option value="' + c[0] + '">' + esc(c[1]) + "</option>"; }).join("") + "</select>";
      var sel = box.querySelector("select");
      function sync() { sel.value = C.carParam() || ""; }
      sel.addEventListener("change", function () { onChange(sel.value || null); sync(); });
      sync();
      return sync;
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
