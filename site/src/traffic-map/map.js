// Rush-Hour Traffic on San Francisco Streets as a component a scroll story steps through (story.mjs). It draws the
// full map's layers (tools/street-safety/side-street-traffic.py writes that page's template) from the same data.json,
// in the same colours, and takes its state from each step:
//
//   view       "residential" (default) or "counted", the full map's two views
//   requests   true to show the speed hump request dots
//   injuries   true to show the people hurt since 2021, the site's standard injury layer (src/map-layers/injuries.js)
//   focus      "busy" to fade every block at 2 cars a minute or under (by its own figure, p[1]), so the busy ones carry
//              the picture; the key then starts at the class holding 2 a minute. "busy4" does the same at 4 a minute,
//              for a step about the blocks over 4.
//   mark       "hurt" or "request": of the busy blocks, keep only those with someone hurt mid-block since 2021 (p[3],
//              the full map's mid-block rule) or with a speed hump request, and fade the rest
//   street     a street name ("Laguna St"): its blocks drawn over a wide pale halo, named in the key
//   camera     {center: [lng, lat], zoom}; without it the step frames the whole city (or its area)
//   types      the street types drawn, as indexes into STYPES (data.json's stypes): [0] for residential streets
//              only. Null draws every type. The key then shows the full map's Street type boxes, ticked as drawn.
//   area       a neighborhood ("Mission") or a district ("District 3"): the map fades everything outside it, as the
//              full map's Region picker does, frames it, and names it in a label with a leader line
//   labels     "requests": a label beside one speed hump request of each status, in that status's colours, with a
//              leader line to its dot (the request on the busiest block of that status)
//   clicks     what the step acts out with a pointer (src/story-pointer.mjs) after its map arrives: "type1" to "type3"
//              untick that street type, "over15" picks the key's 1.5 to 3 class as the lowest shown. The map starts
//              from before(state), the step's state with those clicks undone, and each click then applies its change.
//   sources    "counts" to draw only the blocks with a count (SFMTA, Slow Streets 2023, Telraam) on every street type,
//              or "champ" to add SF-CHAMP's figures; each block coloured by its own figure, the key subtitled with what
//              is shown. Null (the default) is the full map's view with every source.
//
// A state is laid over these defaults, never over the step before, so scrolling back lands on the same map. The
// colours are the full map's, and tests/traffic-story-test.mjs fails if they drift apart.
//
// Defines window.TrafficMap = { create(el, opts) } -> { setState(state, {duration}), ready, map() }.
(function () {
  // The full map's diverging scale (side-street-traffic.py): under 1.5 a minute, SFMTA's Slow Streets level, in teal;
  // each busier class, 1.5 a minute and doublings to 12 then 21, darker from strong amber through rust to deep plum.
  var VC = ["#66aa9f", "#a47600", "#9c4510", "#6c2632", "#3a1640", "#08040c"], VL = ["Under 1.5 (Slow Street level)", "1.5 to 3", "3 to 6", "6 to 12", "12 to 21", "21 or more"];
  var EDGES = [90, 180, 360, 720, 1260];   // cars an hour at each class boundary
  var KL = ["0", "1.5", "3", "6", "12", "21", ""];   // the key's number at each boundary, cars a minute
  var GREY = "#cfd3d8";
  // Request status: built against not built, Observable 10's first two colours; not reviewed is a ring.
  var RC = ["#4269d0", "#efb118", "#efb118"], RL = ["Built", "Accepted, not built", "Not yet reviewed"];
  var HALO = "#c5cce6";   // a pale periwinkle, apart from the teal-to-plum scale, the request dots and the heat map
  var DEFAULTS = { view: "residential", requests: false, injuries: false, focus: null, mark: null, street: null, camera: null, sources: null, types: null, area: null, labels: null, clicks: null };
  // The full map's street types (data.json stypes, tests/traffic-story-test.mjs checks they match), in its order.
  var STYPES = ["Residential", "Through-route", "Collector", "Arterial or major street"];
  var MARKS = { hurt: "Faded: nobody hurt mid-block", request: "Faded: no hump request" };
  // A sources step's block kinds (data.json p[2]: 0 a count, 1 SF-CHAMP) and the subtitle its key carries.
  var SOURCES = { counts: { kinds: [0], sub: "Showing actual counts only" }, champ: { kinds: [0, 1], sub: "Showing actual counts and SF-CHAMP modeled traffic" },
    // 2 is a figure carried from a count further along the same street; our block model's guesses (4) stay off.
    ours: { kinds: [0, 1, 2], sub: "Showing actual counts, SF-CHAMP estimates, and our estimates" } };
  // "over15" is the 1.5 a minute (90 an hour) line, about SFMTA's Slow Streets level.
  var FOCUS = { busy: 120, busy4: 240, over15: 90 };

  function merge(s) {
    var o = {};
    Object.keys(DEFAULTS).forEach(function (k) { o[k] = s && s[k] !== undefined ? s[k] : DEFAULTS[k]; });
    return o;
  }

  // The figure a focus fades at or under, in cars an hour: 120 (2 a minute) for "busy", 240 (4) for "busy4", else 0;
  // and the class holding it, where the key starts.
  function floorV(cur) { return FOCUS[cur.focus] || 0; }
  function floor(cur) { var v = floorV(cur); return EDGES.filter(function (e) { return v >= e; }).length; }
  // The range key with no slider; the 1.5 to 3 class carries data-click="over15", the swatch a step's pointer picks as
  // the lowest class shown.
  function skHtml(level) {
    var nth = 0;
    return window.seqKey.html({ colors: VC, labels: KL, titles: VL, level: level, slider: false }).replace(/<span class="sk-c[^"]*"/g, function (m) { return nth++ === 1 ? m + ' data-click="over15"' : m; });
  }
  // The key for a state: the traffic ramp, then each layer that is on. Plain HTML, so a phone can carry it in a card.
  function keyHtml(cur) {
    // In busy focus the quiet classes, the dashed estimates and the grey streets are faded traces, so the key leaves
    // them out and keeps to what the step is showing.
    var src = SOURCES[cur.sources], res = cur.view !== "counted" && !src, lo = floor(cur), busy = lo > 0, from = lo;
    // The site's range key (src/seq-key.mjs, window.seqKey) with no slider, as a story map takes no controls; the classes
    // under the step's focus are greyed, the standard key's way of showing the part of the range in play.
    var h = (src ? '<p class="tm-key-sub">' + src.sub + "</p>" : "") + '<p class="tm-key-h">Rush-hour cars a minute</p><div class="seq-key tm-seq" style="--n:' + VC.length + '">' +
      skHtml(from) + "</div>";
    if (res && !busy) h += '<p class="tm-key-n"><i class="tm-dash"></i>Dashed: our estimate</p><p class="tm-key-n"><i class="tm-sw" style="background:' + GREY + '"></i>Grey: bus or main street</p>';
    if (MARKS[cur.mark]) h += '<p class="tm-key-n"><i class="tm-sw" style="background:' + VC[3] + ';opacity:0.22"></i>' + MARKS[cur.mark] + "</p>";
    if (cur.street) h += '<p class="tm-key-n"><i class="tm-halo"></i>' + String(cur.street).replace(/[&<>"]/g, "") + "</p>";
    // The full map's Street type boxes, ticked as the step draws them; a step's pointer clicks them (data-click).
    if (cur.types || clickTypes(cur).length) h += '<p class="tm-key-h tm-types-h">Street type</p><ul class="tm-types">' + STYPES.map(function (t, k) {
      return '<li data-click="type' + k + '"><i class="tm-box' + (!cur.types || cur.types.indexOf(k) >= 0 ? " on" : "") + '"></i>' + t + "</li>";
    }).join("") + "</ul>";
    // A step that labels one request of each status beside its dot needs no key for the dots too.
    if (cur.requests && cur.labels !== "requests") h += '<ul class="tm-dots">' + RL.map(function (l, i) {
      return '<li><i style="' + (i < 2 ? "background:" + RC[i] : "background:#fff;border:2px solid " + RC[i] + ";width:7px;height:7px") + '"></i>' + l + "</li>";
    }).join("") + "</ul>";
    return h;
  }

  // The street types a step's clicks untick.
  function clickTypes(cur) { return (cur.clicks || []).filter(function (c) { return /^type[1-9]$/.test(c); }).map(function (c) { return +c.slice(4); }); }
  // A state with its first n clicks applied (all of them when n is left out): before(state, 0) is the map the step opens on.
  function applied(s, n) {
    var o = merge(s), cs = o.clicks || [], k = n === undefined ? cs.length : n, later = cs.slice(k);
    var gone = later.filter(function (c) { return /^type[1-9]$/.test(c); }).map(function (c) { return +c.slice(4); });
    if (gone.length) o.types = STYPES.map(function (t, i) { return i; }).filter(function (i) { return !o.types || o.types.indexOf(i) >= 0 || gone.indexOf(i) >= 0; });
    if (o.types && o.types.length === STYPES.length) o.types = null;
    if (later.indexOf("over15") >= 0) o.focus = null;
    return o;
  }
  function before(s) { return applied(s, 0); }
  // One request of each status (built, accepted, not yet reviewed), the one on the busiest block, for a labels step.
  function pickRequests(D) {
    return [0, 1, 2].map(function (st) {
      var best = -1;
      D.req.forEach(function (r, i) { if (r[2] === st && r[5] >= 0 && (best < 0 || D.p[r[5]][1] > D.p[D.req[best][5]][1])) best = i; });
      return best;
    });
  }
  // An area's outline from data.json's regions (rg): a district's or a neighborhood's polygons, or null.
  function areaShape(D, a) {
    if (!a) return null;
    var d = /^District (\d+)$/.exec(a);
    if (d) return D.rg.dgeo[d[1]] || null;
    var h = D.rg.hoods.indexOf(a);
    return h < 0 ? null : D.rg.hgeo[h];
  }
  function create(el, opts) {
    var cur = merge(opts.initial), map = null, inj = null, D = null, done, failed, callouts = null, picked = [];
    var ready = new Promise(function (y, n) { done = y; failed = n; });
    var narrow = function () { return window.matchMedia("(max-width: 760px)").matches; };
    function key() { if (!opts.key) return; opts.key.innerHTML = keyHtml(cur); var k = opts.key.querySelector(".seq-key"); if (k) window.seqKey.bind(k, {});
 }
    key();
    // The step cards sit over the map: a column on the left on a wide screen, the lower part of a phone. The camera
    // frames what is left.
    function pad() {
      // a framed story (src/pages/embed-side-street-traffic-story.mjs) says itself what room its words and key take
      if (opts.pad) return opts.pad();
      var w = el.clientWidth, h = el.clientHeight;
      return narrow() ? { top: 8, right: 8, left: 8, bottom: Math.round(h * 0.42) } : { top: 8, right: 8, bottom: 8, left: Math.min(Math.round(w * 0.45), Math.max(16, w / 2 - 640) + 360) };
    }
    function camera(ms) {
      map.setPadding(pad());
      var c = cur.camera;
      var g = areaShape(D, cur.area);
      if (c && c.center) map.flyTo({ center: c.center, zoom: c.zoom, duration: ms, essential: true });
      else if (g) {
        var b = [180, 90, -180, -90];
        g.forEach(function (poly) { poly[0].forEach(function (q) { b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }); });
        // a framed story's area fills 90% of the room its words and key leave (sfMap.fillPad; Bryan, 2026-12-14, on 1.7:
        // "This needs to zoom in a lot more for the Mission and District 3")
        var box = [[b[0], b[1]], [b[2], b[3]]], focus = opts.words && window.sfMap.focusPad;
        if (focus) map.setPadding(window.sfMap.focusPad(map, box, opts.words(), pad()));
        map.fitBounds(box, { padding: focus ? 0 : { top: 48, right: 48, bottom: 48, left: 48 }, duration: ms, essential: true });
      } else if (opts.words) {
        // a framed story's citywide view: San Francisco and Treasure Island, filling the room its words leave
        map.setPadding(window.sfMap.cityPad(map, opts.words(), pad()));
        map.fitBounds(window.sfMap.CITY, { padding: 4, duration: ms });
      } else map.fitBounds(D.bounds, { padding: 4, duration: ms });
    }
    function paint() {
      var src = SOURCES[cur.sources], res = cur.view !== "counted" && !src, lo = floor(cur), busy = lo > 0, hot = [">", ["get", "v"], floorV(cur)];
      // A sources step colours each block by its own figure, with the full map's rule that a figure on a boundary
      // takes the class below it (EDGES nudged up, as "step" puts a value on a stop in the class above).
      var k = src ? ["step", ["get", "v"], 0].concat(EDGES.reduce(function (a, e, i) { return a.concat([e + 1e-6, i + 1]); }, [])) : ["get", res ? "c" : "a"];
      // A step's street types narrow every street layer alike, as the full map's Street type boxes do.
      var ty = cur.types ? [["in", ["get", "t"], ["literal", cur.types]]] : [];
      map.setFilter("st", ["all"].concat(src ? [["in", ["get", "s"], ["literal", src.kinds]], [">=", ["get", "v"], 0]] : res ? [[">=", k, 0], ["==", ["get", "m"], 0]] : [[">=", k, 0]], ty));
      map.setFilter("st-grey", ["all", ["<", ["get", "c"], 0], [">=", ["get", "c"], -2]].concat(ty));
      map.setFilter("st-mod", ["all", ["==", ["get", "m"], 1], [">=", ["get", "c"], 0]].concat(ty));
      map.setLayoutProperty("st-mod", "visibility", res ? "visible" : "none");
      map.setLayoutProperty("st-grey", "visibility", res ? "visible" : "none");
      map.setLayoutProperty("st", "line-sort-key", k);
      map.setPaintProperty("st", "line-color", ["match", k, 0, VC[0], 1, VC[1], 2, VC[2], 3, VC[3], 4, VC[4], VC[5]]);
      map.setPaintProperty("st", "line-width", ["interpolate", ["linear"], ["zoom"], 11, ["match", k, 0, 0.8, 1, 1, 4, 2.4, 5, 2.4, 1.8], 14, ["match", k, 0, 1.6, 1, 2, 4, 4, 5, 4, 3.2], 17, ["match", k, 0, 4, 1, 5, 4, 9, 5, 9, 7]]);
      // Busy: the blocks at 2 (or 4) a minute or under fade to a trace, and so does every modelled block, which no total counts.
      var mk = MARKS[cur.mark] ? (cur.mark === "hurt" ? "h" : "r") : null;
      map.setPaintProperty("st", "line-opacity", !busy ? 1 : mk ? ["case", ["all", hot, ["==", ["get", mk], 1]], 1, hot, 0.22, 0.1] : ["case", hot, 1, 0.18]);
      map.setPaintProperty("st-mod", "line-opacity", busy ? 0.15 : 0.8);
      map.setPaintProperty("st-grey", "line-opacity", busy ? 0.5 : 1);
      map.setLayoutProperty("req", "visibility", cur.requests ? "visible" : "none");
      inj.show(cur.injuries);
      var sid = cur.street ? D.names.indexOf(cur.street) : -1;
      if (cur.street && sid < 0 && window.console) console.warn("traffic map: no street named " + cur.street);
      map.setFilter("sel", ["==", ["get", "n"], sid]);
      // An area: everything outside it fades under white, as the full map's Region picker does, and a label names it.
      var g = areaShape(D, cur.area);
      if (cur.area && !g && window.console) console.warn("traffic map: no area named " + cur.area);
      map.getSource("mask").setData(sfMap.collection(g ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]].concat(g.map(function (poly) { return poly[0]; })) } }] : []));
      map.setFilter("req-hi", ["in", ["get", "i"], ["literal", cur.requests && cur.labels === "requests" ? picked : []]]);
      var lab = [];
      if (g) {
        // the label names the area from its edge, its northernmost corner first, then its east, west and south ones,
        // whichever leaves the label whole on the visible map (map-callouts.mjs)
        var ex = [null, null, null, null];   // north, east, west, south
        g.forEach(function (poly) { poly[0].forEach(function (q) {
          if (!ex[0] || q[1] > ex[0][1]) ex[0] = q; if (!ex[1] || q[0] > ex[1][0]) ex[1] = q;
          if (!ex[2] || q[0] < ex[2][0]) ex[2] = q; if (!ex[3] || q[1] < ex[3][1]) ex[3] = q; }); });
        lab.push({ at: ex[0], ats: ex.slice(1), text: cur.area });
      }
      if (cur.requests && cur.labels === "requests") picked.forEach(function (i, st) {
        if (i >= 0) lab.push({ at: [D.req[i][0] / 1e5, D.req[i][1] / 1e5], text: RL[st], bg: st === 0 ? RC[0] : st === 1 ? RC[1] : "#fff", fg: st === 0 ? "#fff" : "#15181c", border: RC[st] });
      });
      callouts.set(lab);
      key();
    }
    function setState(s, o) {
      cur = merge(s);
      if (!map || !map.sfLoaded || !D) { key(); return; }
      paint();
      // a click's change keeps the camera where the step put it (o.camera false)
      if (!o || o.camera !== false) camera(o && o.duration !== undefined ? o.duration : 1200);
    }
    function start() {
      // The steps set the camera, so the map takes no gestures and shows no zoom buttons: a finger or a wheel on it
      // scrolls the page. The full map is one link away for a reader who wants to move around.
      map = sfMap.create(el, { bounds: D.bounds, padding: function () { return 4; }, cooperative: false, interactive: false });
      if (!map) { failed(new Error("no WebGL")); return; }
      map.on("load", function () {
        var b = sfMap.under(map), runs = sfMap.decode(D.lines), asked = {};
        D.req.forEach(function (r) { if (r[5] >= 0) asked[r[5]] = 1; });
        var w = function (a, c, d) { return ["interpolate", ["linear"], ["zoom"], 11, a, 14, c, 17, d]; };
        map.addSource("st", { type: "geojson", data: sfMap.collection(sfMap.features(runs).map(function (f, i) {
          f.properties = { i: i, t: D.sc[i], c: D.p[i][0], v: D.p[i][1], s: D.p[i][2], a: D.p[i][7], m: D.p[i][2] === 4 ? 1 : 0, n: D.p[i][6][0], h: D.p[i][3] > 0 ? 1 : 0, r: asked[i] || 0 }; return f; })) });
        map.addLayer({ id: "st-grey", type: "line", source: "st", filter: ["all", ["<", ["get", "c"], 0], [">=", ["get", "c"], -2]], paint: { "line-color": GREY, "line-width": w(0.6, 1.2, 3) } }, b);
        map.addLayer({ id: "st-mod", type: "line", source: "st", filter: ["all", ["==", ["get", "m"], 1], [">=", ["get", "c"], 0]],
          paint: { "line-color": ["match", ["get", "c"], 0, VC[0], 1, VC[1], 2, VC[2], 3, VC[3], 4, VC[4], VC[5]], "line-opacity": 0.8, "line-dasharray": [1.6, 1.1],
            "line-width": ["interpolate", ["linear"], ["zoom"], 11, ["match", ["get", "c"], 0, 0.8, 1, 1, 1.4], 14, ["match", ["get", "c"], 0, 1.6, 1, 2, 2.6], 17, ["match", ["get", "c"], 0, 4, 1, 5, 6]] } }, b);
        map.addLayer({ id: "st", type: "line", source: "st", filter: [">=", ["get", "c"], 0], layout: { "line-cap": "round" } }, b);
        map.addSource("req", { type: "geojson", data: sfMap.collection(D.req.map(function (r, i) { return { type: "Feature", properties: { i: i, s: r[2] }, geometry: { type: "Point", coordinates: [r[0] / 1e5, r[1] / 1e5] } }; })) });
        map.addLayer({ id: "req", type: "circle", source: "req", layout: { visibility: "none" }, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2.2, 14, 4, 17, 7],
          "circle-color": ["match", ["get", "s"], 0, RC[0], 1, RC[1], "#ffffff"], "circle-stroke-color": ["match", ["get", "s"], 2, RC[2], "#ffffff"],
          "circle-stroke-width": ["match", ["get", "s"], 2, 1.8, 0.7] } });
        // a labelled request's dot gets a ring, so the label's leader lands on something a reader can see at city scale
        map.addLayer({ id: "req-hi", type: "circle", source: "req", filter: ["in", ["get", "i"], ["literal", []]], paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 6, 14, 8, 17, 11],
          "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#15181c", "circle-stroke-width": 1.6 } }, "req");
        picked = pickRequests(D);
        // the area mask: white over everything outside the area, and its edge
        map.addSource("mask", { type: "geojson", data: sfMap.collection([]) });
        map.addLayer({ id: "mask", type: "fill", source: "mask", paint: { "fill-color": "#ffffff", "fill-opacity": 0.6 } }, b);
        map.addLayer({ id: "mask-edge", type: "line", source: "mask", paint: { "line-color": "#4b5563", "line-width": 1.2 } }, b);
        // no label covers the key or the step's words box
        callouts = window.sfCallouts(map, { avoid: function () { return [opts.key].concat([].slice.call(document.querySelectorAll(".sm-step.is-active .sm-step-card"))); } });
        inj = injuryLayer.add(map, injuryLayer.decode(sfMap.points(D.inj.pts), D.inj.who), { id: "inj", heatBefore: "st-grey", before: "req" });
        // A named street: a wide pale halo under its own traffic colours, so the highlight never reads as a traffic class.
        map.addLayer({ id: "sel", type: "line", source: "st", filter: ["==", ["get", "n"], -1], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": HALO, "line-width": w(7, 12, 22), "line-opacity": 0.55 } }, "st-grey");
        map.sfLoaded = true;
        paint();
        camera(0);
        map.once("idle", function () { done(); });
      });
      // A frame that changes size (a phone's toolbar, a rotated screen) keeps the step's framing.
      map.on("resize", function () { if (map.sfLoaded && !map.isMoving()) camera(0); });
    }
    var inline = window.__tmInline;
    (inline ? Promise.resolve(inline) : fetch(opts.dataUrl).then(function (r) { if (!r.ok) throw new Error(opts.dataUrl + " " + r.status); return r.json(); }))
      .then(function (d) { D = d; start(); }, function (e) { if (window.console) console.warn("traffic map:", e.message); failed(e); });
    // A step's state, as a story shows it: a step with clicks opens on its map before them, then a pointer
    // (src/story-pointer.mjs) clicks each control in the key and the map takes that click's change in place, keeping
    // the camera. A newer step, or o.duration 0 (a story that isn't moving: reduced motion, a jump), skips the pointer.
    // Resolves once the last click has landed.
    var seq = 0, wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    function show(st, o) {
      var n = ++seq, cs = (st && st.clicks) || [], ms = o && o.duration !== undefined ? o.duration : 1400;
      if (window.sfPointer) sfPointer.hide();
      if (!cs.length || !ms || !window.sfPointer || !opts.key) { setState(st, { duration: ms }); return Promise.resolve(); }
      setState(before(st), { duration: ms });
      var p = Promise.all([ready, wait(ms + 200)]);
      cs.forEach(function (c, k) {
        p = p.then(function () { if (n === seq) return sfPointer.click(opts.key.querySelector('[data-click="' + c + '"]')); })
          .then(function () { if (n === seq) setState(applied(st, k + 1), { camera: false }); return wait(250); });
      });
      return p.then(function () { if (n === seq) sfPointer.hide(); });
    }
    return { setState: setState, show: show, ready: ready, map: function () { return map; }, state: function () { return cur; }, labels: function () { return callouts ? callouts.count() : 0; } };
  }

  window.TrafficMap = { create: create, keyHtml: keyHtml, DEFAULTS: DEFAULTS, MARKS: MARKS, SOURCES: SOURCES, FOCUS: FOCUS, STYPES: STYPES, applied: applied, before: before,
    pickRequests: pickRequests, areaShape: areaShape, colours: { VC: VC, GREY: GREY, RC: RC } };
})();
