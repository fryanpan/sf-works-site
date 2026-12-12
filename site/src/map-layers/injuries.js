// The standard injury layer, the one every map on the site uses: a heat map zoomed out and, past the Street Safety
// map's icon zoom, one icon per injured person (Bryan, 2026-12-10, thread k29bdewduktq: "On all injury layers, when you
// zoom in, switch to showing people. Make that the standard injury layer with a shared implementation for that layer.
// Heat map at a high level and individual injuries with icons at a lower level (no need to show legend)."). The icons,
// colours, heat ramp and zoom are the Street Safety map's own (window.injuryDrawing, index.mjs). Plain browser
// JavaScript with no fetch, so a page and an inlined board frame can both carry it.
//
//   var layer = injuryLayer.add(map, people, { id: "inj", on: true, heatBefore: "vph", before: "labels", modes: ["Walking"] });
//   people        [{ c: [lng, lat], sv: 0 killed .. 3 complaint of pain, u: "Walking" | "Biking" | "Motorcycle or moped" |
//                 "Scooter or board" | "Car or truck" | "Other", icon: (an icon's own name, else from sv and u) }]
//   layer.ids     the MapLibre layers, "<id>-heat" and "<id>-people"
//   layer.show(on)   layer.modes(["Biking"] or null for everyone)   layer.set(people)
//   injuryLayer.decode(points, codes)   people from points and one letter each (people.mjs, side-street-traffic.py)
(function (root) {
  // How far either side of the icon zoom the two fade. The icons are full at that zoom and the heat is half gone, so
  // one or the other always shows, and the fade is short (Bryan, 2026-11-20: "i start seeing fuzzy heat map blobs
  // mid-transition").
  var IN = 0.2, OUT = 0.1;
  var LEVELS = ["k", "s", "v", "p"];
  function crossfade(layers, z) {
    return layers.map(function (l) {
      var o = Object.assign({}, l, { paint: Object.assign({}, l.paint) });
      if (l.type === "heatmap") {
        o.maxzoom = z + OUT;
        o.paint["heatmap-opacity"] = ["interpolate", ["linear"], ["zoom"], z - OUT, l.paint["heatmap-opacity"], z + OUT, 0];
      } else if (l.type === "symbol" && l.minzoom === z) {
        o.minzoom = z - IN;
        o.paint["icon-opacity"] = ["interpolate", ["linear"], ["zoom"], z - IN, 0, z, l.paint["icon-opacity"]];
      }
      return o;
    });
  }
  // People as points. Police reports put everyone hurt at a corner on one point, so each spot's icons step up and to
  // the right like the Street Safety map's, the worst hurt on top.
  function features(people, icons) {
    var spots = {};
    var out = people.map(function (p) {
      var f = { type: "Feature", properties: { u: p.u, sv: p.sv, k: p.sv === 0 ? 1 : 0, sp: p.icon || (icons[p.u] || "dot") + "-" + LEVELS[p.sv] }, geometry: { type: "Point", coordinates: p.c } };
      var k = p.c[0].toFixed(5) + "," + p.c[1].toFixed(5) + "," + p.u;
      (spots[k] = spots[k] || []).push(f);
      return f;
    });
    Object.keys(spots).forEach(function (k) {
      spots[k].sort(function (a, b) { return b.properties.sv - a.properties.sv; }).forEach(function (f, i) {
        var o = Math.min(i, 4) * 3;
        f.properties.si = i; f.properties.o = [o, -o];
      });
    });
    return out;
  }
  // The road users, in the Street Safety map's order (map.json light.users).
  var USERS = ["Walking", "Biking", "Motorcycle or moped", "Scooter or board", "Car or truck", "Other"];
  // A letter is "a" + 4 * the road user's place in USERS + the severity.
  function decode(points, codes) {
    return points.map(function (c, i) { var n = codes.charCodeAt(i) - 97; return { c: c, sv: n % 4, u: USERS[n >> 2] }; });
  }
  function add(map, people, opts) {
    opts = opts || {};
    var id = opts.id || "inj", I = root.injuryDrawing(document.documentElement), Z = I.zoom, on = !!opts.on, modes = opts.modes || null;
    var ids = [id + "-heat", id + "-people"], F = features(people, I.lightIcon);
    var spec = function (n) { return I.layers.filter(function (l) { return l.id === n; })[0]; };
    var L = crossfade([spec("heat"), spec("fan")], Z);
    var expr = function () { return modes ? ["in", ["get", "u"], ["literal", modes]] : null; };
    Object.keys(I.sprites).forEach(function (k) { if (!map.hasImage(k)) map.addImage(k, I.sprites[k].getContext("2d").getImageData(0, 0, 48, 48), { pixelRatio: 2 }); });
    map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: F } });
    L.forEach(function (l, i) {
      var o = Object.assign({}, l, { id: ids[i], source: id, layout: Object.assign({}, l.layout, { visibility: on ? "visible" : "none" }) });
      if (expr()) o.filter = expr();
      map.addLayer(o, i ? opts.before : opts.heatBefore || opts.before);
    });
    // The heat's scale follows the people in view, as on the Street Safety map.
    var key = "";
    function rescale() {
      var z = map.getZoom();
      if (!on || z >= Z + OUT || !map.getLayer(ids[0])) return;
      var b = map.getBounds(), dx = (b.getEast() - b.getWest()) / 2, dy = (b.getNorth() - b.getSouth()) / 2, pts = [], w = [];
      F.forEach(function (f) {
        var c = f.geometry.coordinates, p = f.properties;
        if ((!modes || modes.indexOf(p.u) >= 0) && c[0] >= b.getWest() - dx && c[0] <= b.getEast() + dx && c[1] >= b.getSouth() - dy && c[1] <= b.getNorth() + dy) { pts.push(c); w.push(p.k ? 3 : 1); }
      });
      var z0 = Math.max(10, Math.min(15, Math.floor(z))), p0 = I.densityPeak(pts, w, I.radiusAt(z0), z0, 0.99), p1 = I.densityPeak(pts, w, I.radiusAt(z0 + 1), z0 + 1, 0.99);
      var k = [z0, p0, p1].join();
      if (!p0 || !p1 || k === key) return;
      key = k;
      map.setPaintProperty(ids[0], "heatmap-intensity", ["interpolate", ["linear"], ["zoom"], z0, 1 / p0, z0 + 1, 1 / p1]);
    }
    map.on("moveend", rescale);
    rescale();
    return {
      ids: ids, zoom: Z, rescale: rescale,
      show: function (v) { on = !!v; ids.forEach(function (x) { map.setLayoutProperty(x, "visibility", on ? "visible" : "none"); }); rescale(); },
      modes: function (m) { modes = m || null; ids.forEach(function (x) { map.setFilter(x, expr()); }); rescale(); },
      set: function (list) { F = features(list, I.lightIcon); map.getSource(id).setData({ type: "FeatureCollection", features: F }); key = ""; rescale(); },
    };
  }
  // The heat ramp as a CSS background, for the swatch beside a map's switch for the layer.
  var SWATCH = "linear-gradient(90deg,#5ec962,#21918c,#3b528b,#440154)";
  root.injuryLayer = { swatch: SWATCH, add: add, features: features, crossfade: crossfade, decode: decode, USERS: USERS };
})(typeof window === "undefined" ? globalThis : window);
