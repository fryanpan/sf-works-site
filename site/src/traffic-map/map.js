// Rush-Hour Traffic on San Francisco Streets as a component a scroll story steps through (story.mjs). It draws the
// full map's layers (tools/street-safety/side-street-traffic.py writes that page's template) from the same data.json,
// in the same colours, and takes its state from each step:
//
//   view       "residential" (default) or "counted", the full map's two views
//   requests   true to show the speed hump request dots
//   injuries   true to show the people hurt since 2021, the site's standard injury layer (src/map-layers/injuries.js)
//   focus      "busy" to fade every block at 2 cars a minute or under, so the busy ones carry the picture; the key
//              fades the classes under 2 a minute the same way. "busy4" does the same at 4 a minute, for a step
//              about the blocks over 4.
//   mark       "hurt" or "request": of the busy blocks, keep only those with someone hurt mid-block since 2021 (p[3],
//              the full map's mid-block rule) or with a speed hump request, and fade the rest
//   street     a street name ("Laguna St"): its blocks drawn over a wide pale halo, named in the key
//   camera     {center: [lng, lat], zoom}; without it the step frames the whole city
//
// A state is laid over these defaults, never over the step before, so scrolling back lands on the same map. The
// colours are the full map's, and tests/traffic-story-test.mjs fails if they drift apart.
//
// The cars-a-minute key is the site's sequential key with no slider (src/seq-key.mjs, window.seqKey, which a page
// with this map loads first; story.mjs): a number at each boundary between the classes, ends included, over one bar
// of their colours. Bryan, 2026-12-12, on the white paper's maps: "make ... a standard range legend with sequential
// categorical colors. The current legend is hard to read. Please make sure all legends comply with this".
//
// Defines window.TrafficMap = { create(el, opts) } -> { setState(state, {duration}), ready, map() }.
(function () {
  // Ordered classes of cars a minute from one sequential ramp (ColorBrewer Purples), darkest over 2 a minute.
  var VC = ["#dadaeb", "#9e9ac8", "#6a51a3", "#4a1486", "#24003d"], VL = ["Under 1", "1 to 2", "2 to 4", "4 to 10", "10 or more"];
  var VE = ["0", "1", "2", "4", "10"];   // the boundaries under each class; the top one is the busiest block drawn (top())
  var GREY = "#cfd3d8";
  // Request status: built against not built, Observable 10's first two colours; not reviewed is a ring.
  var RC = ["#4269d0", "#efb118", "#efb118"], RL = ["Built", "Accepted, not built", "Not yet reviewed"];
  var HALO = "#9fd3c7";   // a calm teal, apart from the purple ramp, the request dots and the heat map
  var DEFAULTS = { view: "residential", requests: false, injuries: false, focus: null, mark: null, street: null, camera: null };
  var MARKS = { hurt: "Faded: nobody hurt mid-block", request: "Faded: no hump request" };

  function merge(s) {
    var o = {};
    Object.keys(DEFAULTS).forEach(function (k) { o[k] = s && s[k] !== undefined ? s[k] : DEFAULTS[k]; });
    return o;
  }

  // The lowest class a focus keeps at full strength: 2 (over 2 a minute) for "busy", 3 (over 4) for "busy4", else 0.
  function floor(cur) { return cur.focus === "busy4" ? 3 : cur.focus === "busy" ? 2 : 0; }
  // The key's top number: the busiest block the view draws, in cars a minute rounded up (p[1] is cars an hour; a
  // block's class is p[0] in the residential view, p[7] in the counted one). Empty until the data is in.
  function top(cur, D) {
    if (!D) return "";
    var res = cur.view !== "counted", m = 10;
    D.p.forEach(function (p) { if ((res ? p[0] : p[7]) === 4) m = Math.max(m, p[1] / 60); });
    return String(Math.ceil(m));
  }
  // The key for a state: the traffic classes as the sequential key, then each layer that is on. Plain HTML, so a
  // phone can carry it in a card. D, the map's data, gives the key its top number.
  function keyHtml(cur, D) {
    // In busy focus the quiet classes are faded on the key as on the map, and the dashed estimates and the grey
    // streets, faded traces then, are left out, so the key keeps to what the step is showing.
    var res = cur.view !== "counted", lo = floor(cur), busy = lo > 0;
    var h = '<p class="tm-key-h">Rush-hour cars a minute</p><div class="seq-key" style="--n:' + VC.length + '">' +
      window.seqKey.html({ colors: VC, labels: VE.concat([top(cur, D)]), titles: VL.map(function (l) { return l + " a minute"; }), level: lo, slider: false }) + "</div>";
    if (res && !busy) h += '<p class="tm-key-n"><i class="tm-dash"></i>Dashed: our estimate</p><p class="tm-key-n"><i class="tm-sw" style="background:' + GREY + '"></i>Grey: bus or main street</p>';
    if (MARKS[cur.mark]) h += '<p class="tm-key-n"><i class="tm-sw" style="background:' + VC[3] + ';opacity:0.22"></i>' + MARKS[cur.mark] + "</p>";
    if (cur.street) h += '<p class="tm-key-n"><i class="tm-halo"></i>' + String(cur.street).replace(/[&<>"]/g, "") + "</p>";
    if (cur.requests) h += '<ul class="tm-dots">' + RL.map(function (l, i) {
      return '<li><i style="' + (i < 2 ? "background:" + RC[i] : "background:#fff;border:2px solid " + RC[i] + ";width:7px;height:7px") + '"></i>' + l + "</li>";
    }).join("") + "</ul>";
    return h;
  }

  function create(el, opts) {
    var cur = merge(opts.initial), map = null, inj = null, D = null, done, failed;
    var ready = new Promise(function (y, n) { done = y; failed = n; });
    var narrow = function () { return window.matchMedia("(max-width: 760px)").matches; };
    function key() {
      if (!opts.key) return;
      opts.key.innerHTML = keyHtml(cur, D);
      var sk = opts.key.querySelector(".seq-key");
      if (sk && window.seqKey.fit) window.seqKey.fit(sk);
    }
    key();
    // The step cards sit over the map: a column on the left on a wide screen, the lower part of a phone. The camera
    // frames what is left.
    function pad() {
      var w = el.clientWidth, h = el.clientHeight;
      return narrow() ? { top: 8, right: 8, left: 8, bottom: Math.round(h * 0.42) } : { top: 8, right: 8, bottom: 8, left: Math.min(Math.round(w * 0.45), Math.max(16, w / 2 - 640) + 360) };
    }
    function camera(ms) {
      map.setPadding(pad());
      var c = cur.camera;
      if (c && c.center) map.flyTo({ center: c.center, zoom: c.zoom, duration: ms, essential: true });
      else map.fitBounds(D.bounds, { padding: 4, duration: ms });
    }
    function paint() {
      var res = cur.view !== "counted", k = ["get", res ? "c" : "a"], lo = floor(cur), busy = lo > 0;
      map.setFilter("st", res ? ["all", [">=", k, 0], ["==", ["get", "m"], 0]] : [">=", k, 0]);
      map.setLayoutProperty("st-mod", "visibility", res ? "visible" : "none");
      map.setLayoutProperty("st-grey", "visibility", res ? "visible" : "none");
      map.setLayoutProperty("st", "line-sort-key", k);
      map.setPaintProperty("st", "line-color", ["match", k, 0, VC[0], 1, VC[1], 2, VC[2], 3, VC[3], VC[4]]);
      map.setPaintProperty("st", "line-width", ["interpolate", ["linear"], ["zoom"], 11, ["match", k, 0, 0.8, 1, 1, 4, 2.4, 1.8], 14, ["match", k, 0, 1.6, 1, 2, 4, 4, 3.2], 17, ["match", k, 0, 4, 1, 5, 4, 9, 7]]);
      // Busy: the blocks at 2 a minute or under fade to a trace, and so does every modelled block, which no total counts.
      var mk = MARKS[cur.mark] ? (cur.mark === "hurt" ? "h" : "r") : null;
      map.setPaintProperty("st", "line-opacity", !busy ? 1 : mk ? ["case", ["all", [">=", k, lo], ["==", ["get", mk], 1]], 1, [">=", k, lo], 0.22, 0.1] : ["case", [">=", k, lo], 1, 0.18]);
      map.setPaintProperty("st-mod", "line-opacity", busy ? 0.15 : 0.8);
      map.setPaintProperty("st-grey", "line-opacity", busy ? 0.5 : 1);
      map.setLayoutProperty("req", "visibility", cur.requests ? "visible" : "none");
      inj.show(cur.injuries);
      var sid = cur.street ? D.names.indexOf(cur.street) : -1;
      if (cur.street && sid < 0 && window.console) console.warn("traffic map: no street named " + cur.street);
      map.setFilter("sel", ["==", ["get", "n"], sid]);
      key();
    }
    function setState(s, o) {
      cur = merge(s);
      if (!map || !map.sfLoaded || !D) { key(); return; }
      paint();
      camera(o && o.duration !== undefined ? o.duration : 1200);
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
          f.properties = { i: i, c: D.p[i][0], a: D.p[i][7], m: D.p[i][2] === 4 ? 1 : 0, n: D.p[i][6][0], h: D.p[i][3] > 0 ? 1 : 0, r: asked[i] || 0 }; return f; })) });
        map.addLayer({ id: "st-grey", type: "line", source: "st", filter: ["all", ["<", ["get", "c"], 0], [">=", ["get", "c"], -2]], paint: { "line-color": GREY, "line-width": w(0.6, 1.2, 3) } }, b);
        map.addLayer({ id: "st-mod", type: "line", source: "st", filter: ["all", ["==", ["get", "m"], 1], [">=", ["get", "c"], 0]],
          paint: { "line-color": ["match", ["get", "c"], 0, VC[0], 1, VC[1], 2, VC[2], 3, VC[3], VC[4]], "line-opacity": 0.8, "line-dasharray": [1.6, 1.1],
            "line-width": ["interpolate", ["linear"], ["zoom"], 11, ["match", ["get", "c"], 0, 0.8, 1, 1, 1.4], 14, ["match", ["get", "c"], 0, 1.6, 1, 2, 2.6], 17, ["match", ["get", "c"], 0, 4, 1, 5, 6]] } }, b);
        map.addLayer({ id: "st", type: "line", source: "st", filter: [">=", ["get", "c"], 0], layout: { "line-cap": "round" } }, b);
        map.addSource("req", { type: "geojson", data: sfMap.collection(D.req.map(function (r, i) { return { type: "Feature", properties: { i: i, s: r[2] }, geometry: { type: "Point", coordinates: [r[0] / 1e5, r[1] / 1e5] } }; })) });
        map.addLayer({ id: "req", type: "circle", source: "req", layout: { visibility: "none" }, paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2.2, 14, 4, 17, 7],
          "circle-color": ["match", ["get", "s"], 0, RC[0], 1, RC[1], "#ffffff"], "circle-stroke-color": ["match", ["get", "s"], 2, RC[2], "#ffffff"],
          "circle-stroke-width": ["match", ["get", "s"], 2, 1.8, 0.7] } });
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
    return { setState: setState, ready: ready, map: function () { return map; }, state: function () { return cur; } };
  }

  window.TrafficMap = { create: create, keyHtml: keyHtml, DEFAULTS: DEFAULTS, MARKS: MARKS, colours: { VC: VC, GREY: GREY, RC: RC } };
})();
