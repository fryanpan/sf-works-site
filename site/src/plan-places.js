// A street plan's corners and blocks outlined on a map, with one small label: the Street Safety map and the Comfort map
// both read it from plan= in their address. Without plan= nothing here runs or loads.
//
//   plan=<places>      c20220.20661.b7260.115-1
//
// The places are the city's street numbers (CNN), c before the first corner and b before the first block. Nearly every CNN
// ends in 000, so that is left off, and any other ending follows a dash (115-1 is 115001).
//
// The address is anyone's to write, so parse() takes only that form, up to MAX_LENGTH characters and MAX_PLACES places,
// and nothing written in it is ever shown. Links made before 25 December 2026 had a name and a * in front; it is dropped.
//
//   PlanPlaces.places(code)           the code with any old name dropped, or null
//   PlanPlaces.parse(code)            { corners: [cnn], blocks: [cnn] } or null
//   PlanPlaces.find(plan, data)       { features, bounds, hurt, missing, ... } from plan-places.json (tools/street-safety/plan-places.py)
//   PlanPlaces.attach(map, { basemap, url, color, halo, count, avoid, onClear })
//       .set(code, { fit, onShown, onFit })  outline that plan, or clear with null; fit: true frames it in the largest open
//                                     part of the map on screen, and again if the page's boxes change before the reader acts
//       .refresh()                    write and place the label again
//       .shown()                      whether an outline is on the map
//     count(years) says whether the map now shows everyone hurt in those years, the people the label counts. Without it
//     the label never gives a count. avoid() lists the page's elements the label and the framed plan keep clear of.
//
// A plain script with no imports, inlined into both pages and run in a vm by site/tests/plan-places-test.mjs.
(function (root) {
  var MAX_LENGTH = 2000, MAX_PLACES = 250,
    RUN = "\\d{1,6}(?:-\\d{1,3})?(?:\\.\\d{1,6}(?:-\\d{1,3})?)*", PLACES = new RegExp("^(?:c" + RUN + "(?:\\.b" + RUN + ")?|b" + RUN + ")$");

  function places(code) {
    if (typeof code !== "string" || code.length > MAX_LENGTH) return null;
    var p = code.slice(code.lastIndexOf("*") + 1);
    return PLACES.test(p) ? p : null;
  }
  function parse(code) {
    var p = places(code), out = { corners: [], blocks: [] }, on = null;
    if (!p) return null;
    p.split(".").forEach(function (p) {
      if (p[0] === "c" || p[0] === "b") { on = p[0] === "c" ? out.corners : out.blocks; p = p.slice(1); }
      var k = p.split("-"), id = Number(k[0]) * 1000 + Number(k[1] || 0);
      if (on && p && on.indexOf(id) < 0) on.push(id);
    });
    var n = out.corners.length + out.blocks.length;
    return n && n <= MAX_PLACES ? out : null;
  }

  function positions(ids) { var at = new Map(), id = 0; ids.forEach(function (g, i) { id += g; at.set(id, i); }); return at; }
  // Blocks that meet end to end, joined into runs, so only a run's own two ends are closed. Ends within about 10 feet are
  // the same corner. A run stops where three or more of the plan's blocks meet.
  function runs(lines) {
    var nodes = [], ends = lines.map(function (l) { return [l[0], l[l.length - 1]].map(node); }), at = {}, used = lines.map(function () { return false; }), out = [];
    function node(p) {
      for (var i = 0; i < nodes.length; i++) if (Math.hypot((nodes[i][0] - p[0]) * 0.79, nodes[i][1] - p[1]) < 3e-5) return i;
      return nodes.push(p) - 1;
    }
    ends.forEach(function (e, i) { e.forEach(function (n) { (at[n] = at[n] || []).push(i); }); });
    function walk(i, from) {
      var line = [];
      for (;;) {
        used[i] = true;
        var fwd = ends[i][0] === from, l = fwd ? lines[i] : lines[i].slice().reverse(), to = ends[i][fwd ? 1 : 0];
        line = line.concat(line.length ? l.slice(1) : l);
        var next = at[to].length === 2 ? at[to].filter(function (j) { return !used[j]; }) : [];
        if (!next.length) return line;
        i = next[0]; from = to;
      }
    }
    lines.forEach(function (_, i) { ends[i].forEach(function (n) { if (!used[i] && at[n].length !== 2) out.push(walk(i, n)); }); });
    lines.forEach(function (_, i) { if (!used[i]) out.push(walk(i, ends[i][0])); });   // a loop has no end to start from
    return out;
  }

  // `basemap` unpacks the file's points and lines (sfMap, site/src/maplibre.mjs).
  function find(plan, data, basemap) {
    var ci = positions(data.corners.ids), bi = positions(data.blocks.ids), pts = basemap.points(data.corners.d), lines = basemap.decode(data.blocks.lines);
    var out = { features: [], bounds: null, hurt: 0, missing: 0, corners: 0, blocks: 0 }, dots = [], segs = [];
    function add(kind, i, n, xy, to) { if (i === undefined) { out.missing++; return; } out.hurt += n[i]; out[kind]++; to.push(xy[i]); }
    plan.blocks.forEach(function (c) { add("blocks", bi.get(c), data.blocks.n, lines, segs); });
    plan.corners.forEach(function (c) { add("corners", ci.get(c), data.corners.n, pts, dots); });
    function feature(type) { return function (xy) { return { type: "Feature", properties: {}, geometry: { type: type, coordinates: xy } }; }; }
    out.features = runs(segs).map(feature("LineString")).concat(dots.map(feature("Point")));
    var all = dots.concat.apply(dots, segs);
    if (all.length) out.bounds = all.reduce(function (b, p) { return [[Math.min(b[0][0], p[0]), Math.min(b[0][1], p[1])], [Math.max(b[1][0], p[0]), Math.max(b[1][1], p[1])]]; }, [all[0], all[0]]);
    return out;
  }
  // The label's words. A street number the city has since retired leaves the count short, so then there is no count. A plan
  // of blocks alone leaves out everyone hurt at the corners its outline runs through, so its count says so.
  function words(found, count) {
    if (!found.bounds) return "We couldn't find this plan's streets";
    if (!count || found.missing) return "This plan";
    return "This plan: " + found.hurt.toLocaleString("en-US") + (found.hurt === 1 ? " person" : " people") + " hurt" + (found.corners ? "" : " between corners");
  }

  // Where the label goes: the nearest place to `want` that is inside the map and off every box in `boxes`. All in px from
  // the map's corner, boxes as [left, top, right, bottom]. It keeps off the outline's own boxes (`own`) too where it can.
  // Where nothing is free it still stays inside the map.
  function place(want, size, room, boxes, own) {
    own = own || [];
    var M = 6, x1 = Math.max(M, room[0] - size[0] - M), y1 = Math.max(M, room[1] - size[1] - M), best = null, bd = Infinity;
    function fit(v, hi) { return Math.min(Math.max(v, M), hi); }
    var xs = [fit(want[0], x1), M, x1], ys = [fit(want[1], y1), M, y1];
    var all = own.length ? [own.reduce(function (a, b) { return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; })] : [];
    boxes.concat(all).forEach(function (b) { xs.push(b[0] - size[0] - M, b[2] + M); ys.push(b[1] - size[1] - M, b[3] + M); });
    xs.forEach(function (x) { ys.forEach(function (y) {
      if (x < M || x > x1 || y < M || y > y1) return;
      var d = Math.hypot(x - want[0], y - want[1]);
      function over(b) { return x < b[2] && x + size[0] > b[0] && y < b[3] && y + size[1] > b[1]; }
      if (d < bd && !boxes.some(over) && !own.some(over)) { bd = d; best = [x, y]; }
    }); });
    return best || (own.length ? place(want, size, room, boxes) : [xs[0], ys[0]]);
  }

  // The padding that frames a plan in the open part of the map: of every clear rectangle between the boxes, the one that
  // shows the plan largest. `bounds` is the plan's, `size` the map's, `boxes` as in place(). Null where no part is open.
  var RIM = 26, LABEL = 56;   // room for the rings, and for the label above the plan
  function room(bounds, size, boxes) {
    function my(lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI) * 512; }
    var pw = Math.max(1e-9, (bounds[1][0] - bounds[0][0]) / 360 * 512), ph = Math.max(1e-9, my(bounds[1][1]) - my(bounds[0][1])), best = null, bz = -Infinity, ba = 0;
    var bs = boxes.map(function (b) { return [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(size[0], b[2]), Math.min(size[1], b[3])]; }).filter(function (b) { return b[2] > b[0] && b[3] > b[1]; });
    function edges(k, end) { return bs.map(function (b) { return b[k]; }).concat(end).filter(function (v, i, l) { return l.indexOf(v) === i; }); }
    var ls = edges(2, 0), rs = edges(0, size[0]), ts = edges(3, 0), bt = edges(1, size[1]);
    ls.forEach(function (l) { rs.forEach(function (r) {
      var w = r - l - 2 * RIM; if (w < 40) return;
      ts.forEach(function (t) { bt.forEach(function (b) {
        var h = b - t - 2 * RIM, top = h > LABEL + 40 ? LABEL : 0; if (h < 10) return;
        var z = Math.min(16, Math.log2(Math.min(w / pw, (h - top) / ph))), area = w * h;
        if (z < bz - 0.02 || (z < bz + 0.02 && area <= ba)) return;
        if (bs.some(function (q) { return q[0] < r && q[2] > l && q[1] < b && q[3] > t; })) return;
        bz = z; ba = area; best = { top: t + RIM + top, right: size[0] - r + RIM, bottom: size[1] - b + RIM, left: l + RIM };
      }); });
    }); });
    return best;
  }

  // Hollow on purpose: an outline along each side of a run of blocks, closed by a round end (a round line cap follows the
  // gap), and a ring around a corner, so the comfort lines and crash dots inside stay in view. A white edge each side keeps
  // the dark line clear of the heat map's dark end, and the line itself is clear of its pale end.
  var GAP = [11, 8, 14, 16, 17, 32], RING = [11, 6, 14, 12, 17, 24], LINE = 3, EDGE = 2.25;
  function grow(stops, add) { var e = ["interpolate", ["linear"], ["zoom"]]; for (var i = 0; i < stops.length; i += 2) e.push(stops[i], stops[i + 1] + (add || 0)); return e; }
  function layers(color, halo) {
    var line = ["==", ["geometry-type"], "LineString"], dot = ["==", ["geometry-type"], "Point"];
    return [["halo", halo, LINE + 2 * EDGE, EDGE], ["", color, LINE, 0]].reduce(function (out, r) {
      var id = "plan-places" + (r[0] ? "-" + r[0] : "");
      return out.concat([
        { id: id + "-blocks", type: "line", source: "plan-places", filter: line, layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": r[1], "line-width": r[2], "line-gap-width": grow(GAP, -2 * r[3]) } },
        { id: id + "-corners", type: "circle", source: "plan-places", filter: dot, paint: { "circle-radius": grow(RING, -r[3]), "circle-opacity": 0, "circle-color": r[1], "circle-stroke-width": r[2], "circle-stroke-color": r[1] } }]);
    }, []);
  }

  function attach(map, o) {
    var el = null, text = null, load = null, now = null, turn = 0, last = null, years = null, watch = null, framing = false, framed = null, onFit = null, timer = null;
    function clear() {
      if (watch) { watch.disconnect(); watch = null; }
      framing = false; framed = null; clearTimeout(timer);
      if (el) { el.remove(); el = text = null; map.off("render", put); }
      last = null;
      if (map.getSource("plan-places")) map.getSource("plan-places").setData(o.basemap.collection([]));
    }
    function boxes() { return Array.prototype.slice.call(o.avoid ? o.avoid() : []); }
    // The boxes in px from the map's corner, with any part of the map below or above the screen as one more (a phone on its
    // side shows only the top of the map), unless hardly any of the map is on screen.
    function covered(m) {
      var out = boxes().map(function (e) { return e.getBoundingClientRect(); }).filter(function (r) { return r.width && r.height; }).map(function (r) { return [r.left - m.left, r.top - m.top, r.right - m.left, r.bottom - m.top]; });
      var top = Math.max(0, -m.top), foot = Math.min(m.height, window.innerHeight - m.top);
      if (foot - top >= 120) { if (top > 0) out.push([0, 0, m.width, top]); if (foot < m.height) out.push([0, foot, m.width, m.height]); }
      return out;
    }
    // Frame the plan in the open part of the map. The page's title and buttons can arrive or wrap late and a phone can turn,
    // so it is framed again when a box or the map changes size, until the reader touches the page or the view is moved.
    function frame() {
      if (!framing || !api.shown()) return;
      var c = map.getCenter(), at = [c.lng, c.lat, map.getZoom()];
      if (framed && framed.some(function (v, i) { return Math.abs(v - at[i]) > 1e-4; })) { framing = false; return; }
      var m = map.getContainer().getBoundingClientRect(); if (m.width < 120 || m.height < 120) return;
      var p = room(last.bounds, [m.width, m.height], covered(m)) || RIM;
      map.fitBounds(last.bounds, { padding: p, maxZoom: 16, duration: 0, sfExact: true });
      c = map.getCenter(); framed = [c.lng, c.lat, map.getZoom()];
      if (onFit) onFit();
    }
    ["pointerdown", "wheel", "keydown"].forEach(function (k) { window.addEventListener(k, function () { framing = false; }, { capture: true, passive: true }); });
    function changed() { put(); if (framing) { clearTimeout(timer); timer = setTimeout(frame, 200); } }   // after MapLibre's own resize
    // The outline on the screen, as small boxes along it.
    function drawn(w, h) {
      var out = [], R = 16;
      function add(x, y) { if (x > -R && y > -R && x < w + R && y < h + R) out.push([x - R, y - R, x + R, y + R]); }
      last.features.forEach(function (f) {
        var g = f.geometry; if (g.type === "Point") { var c = map.project(g.coordinates); add(c.x, c.y); return; }
        g.coordinates.map(function (p) { return map.project(p); }).forEach(function (b, i, l) {
          var a = l[i - 1] || b, n = Math.min(400, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 24) || 1);
          for (var k = 1; k <= n; k++) add(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n);
        });
      });
      return out;
    }
    // Above the plan's middle, or the nearest open place to it on the map.
    function put() {
      if (!el) return;
      var m = map.getContainer().getBoundingClientRect(), size = [el.offsetWidth, el.offsetHeight], b = last.bounds;
      var a = b ? map.project([(b[0][0] + b[1][0]) / 2, b[1][1]]) : { x: m.width / 2, y: m.height / 2 };
      var at = place([a.x - size[0] / 2, a.y - 24 - size[1]], size, [m.width, m.height], covered(m), drawn(m.width, m.height));
      var t = "translate(" + Math.round(at[0]) + "px," + Math.round(at[1]) + "px)";
      if (el.style.transform !== t) el.style.transform = t;
    }
    function label() {
      var b = document.createElement("button");
      el = document.createElement("div"); text = document.createElement("span");
      el.className = "sf-plan-label"; el.setAttribute("role", "status");
      b.type = "button"; b.setAttribute("aria-label", "Clear the plan's outline"); b.textContent = "\u00d7";
      b.addEventListener("click", function () { api.set(null); if (o.onClear) o.onClear(); });
      el.addEventListener("click", function (e) { e.stopPropagation(); });   // not a tap on the map under it
      el.appendChild(text); el.appendChild(b); map.getCanvasContainer().appendChild(el);
      map.on("render", put);
      if (window.ResizeObserver) { watch = new ResizeObserver(changed); boxes().concat(map.getContainer()).forEach(function (e) { watch.observe(e); }); }
    }
    var api = {
      shown: function () { return !!(last && last.bounds); },
      refresh: function () {
        if (!el) return;
        var w = words(last, !!o.count && o.count(years));
        if (text.textContent !== w) text.textContent = w;
        put();
      },
      set: function (code, opt) {
        code = places(code);
        if (code === now) return Promise.resolve(null);
        now = code; clear();
        var plan = parse(code), mine = ++turn;
        if (!plan) return Promise.resolve(null);
        load = load || fetch(o.url).then(function (r) { if (!r.ok) throw new Error(o.url + " " + r.status); return r.json(); });
        return load.then(function (data) {
          var found = find(plan, data, o.basemap);
          if (mine !== turn) return null;
          last = found; years = data.years;
          label(); api.refresh();
          if (!found.bounds) return null;
          if (!map.getSource("plan-places")) {
            map.addSource("plan-places", { type: "geojson", data: o.basemap.collection([]) });
            layers(o.color, o.halo).forEach(function (l) { map.addLayer(l); });
          }
          map.getSource("plan-places").setData(o.basemap.collection(found.features));
          if (opt && opt.onShown) opt.onShown();
          if (opt && opt.fit) {   // at once, and again when the map has drawn and the page's own boxes have settled
            framing = true; onFit = opt.onFit; frame();
            map.once("idle", function () { if (mine === turn) { framed = null; frame(); } });
          }
          map.triggerRepaint();
          return found;
        }).catch(function (e) { load = null; console.error("plan outline:", e); return null; });
      },
    };
    return api;
  }
  root.PlanPlaces = { places: places, parse: parse, runs: runs, find: find, words: words, place: place, room: room, layers: layers, attach: attach };
})(this);
