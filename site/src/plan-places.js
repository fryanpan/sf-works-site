// A street plan's corners and blocks outlined on a map, named by one label with the people hurt there: the Street
// Safety map and the Comfort map both read it from plan= in their address. Without plan= nothing here runs or loads.
//
//   plan=<name>*<places>      Bayview_Pathway*c20220.20661.b7260.115-1
//
// The name has _ for a space. The places are the city's street numbers (CNN), c before the first corner and b before the
// first block. Nearly every CNN ends in 000, so that is left off, and any other ending follows a dash (115-1 is 115001).
//
// The address is anyone's to write, so parse() takes only that form, up to MAX_LENGTH characters and MAX_PLACES places,
// and the name is set as text. Anything else is no plan at all.
//
//   PlanPlaces.parse(code)            { name, corners: [cnn], blocks: [cnn] } or null
//   PlanPlaces.find(plan, data)       { features, bounds, hurt, missing } from plan-places.json (tools/street-safety/plan-places.py)
//   PlanPlaces.attach(map, { lib, basemap, url, colour, halo, onClear })
//       .set(code, { fit })           outline that plan, or clear with null; fit() gives the padding to frame it with
//
// A plain script with no imports, inlined into both pages and run in a vm by site/tests/plan-places-test.mjs.
(function (root) {
  var MAX_LENGTH = 2000, MAX_PLACES = 250, NAME = /^[A-Za-z0-9][A-Za-z0-9 .'-]{0,59}$/,
    RUN = "\\d{1,6}(?:-\\d{1,3})?(?:\\.\\d{1,6}(?:-\\d{1,3})?)*", PLACES = new RegExp("^(?:c" + RUN + "(?:\\.b" + RUN + ")?|b" + RUN + ")$");

  function parse(code) {
    if (typeof code !== "string" || code.length > MAX_LENGTH) return null;
    var at = code.indexOf("*"), name = code.slice(0, at).replace(/_/g, " "), places = code.slice(at + 1);
    if (at < 1 || !NAME.test(name) || !places || !PLACES.test(places)) return null;
    var out = { name: name, corners: [], blocks: [] }, on = null;
    places.split(".").forEach(function (p) {
      if (p[0] === "c" || p[0] === "b") { on = p[0] === "c" ? out.corners : out.blocks; p = p.slice(1); }
      var k = p.split("-"), id = Number(k[0]) * 1000 + Number(k[1] || 0);
      if (on && p && on.indexOf(id) < 0) on.push(id);
    });
    var n = out.corners.length + out.blocks.length;
    return n && n <= MAX_PLACES ? out : null;
  }

  function positions(ids) { var at = new Map(), id = 0; ids.forEach(function (g, i) { id += g; at.set(id, i); }); return at; }
  // `basemap` unpacks the file's points and lines (sfMap, site/src/maplibre.mjs).
  function find(plan, data, basemap) {
    var ci = positions(data.corners.ids), bi = positions(data.blocks.ids), pts = basemap.points(data.corners.d), lines = basemap.decode(data.blocks.lines);
    var out = { features: [], bounds: null, hurt: 0, missing: 0 }, all = [];
    function add(i, n, type, xy) {
      if (i === undefined) { out.missing++; return; }
      out.hurt += n[i]; out.features.push({ type: "Feature", properties: {}, geometry: { type: type, coordinates: xy[i] } });
      all = all.concat(type === "Point" ? [xy[i]] : xy[i]);
    }
    plan.blocks.forEach(function (c) { add(bi.get(c), data.blocks.n, "LineString", lines); });
    plan.corners.forEach(function (c) { add(ci.get(c), data.corners.n, "Point", pts); });
    if (all.length) out.bounds = all.reduce(function (b, p) { return [[Math.min(b[0][0], p[0]), Math.min(b[0][1], p[1])], [Math.max(b[1][0], p[0]), Math.max(b[1][1], p[1])]]; }, [all[0], all[0]]);
    return out;
  }
  // The label's words. A street number the city has since retired leaves the count short, so then the name stands alone.
  function words(plan, found, years) {
    return plan.name + (found.missing ? "" : ": " + found.hurt.toLocaleString("en-US") + (found.hurt === 1 ? " person" : " people") + " hurt, " + years[0] + " to " + years[1]);
  }

  // Hollow on purpose: a rail each side of a block and a ring around a corner, so the comfort lines and crash dots inside
  // stay in view.
  var GAP = [11, 7, 14, 14, 17, 30], RING = [11, 6, 14, 12, 17, 24];
  function grow(stops, add) { var e = ["interpolate", ["linear"], ["zoom"]]; for (var i = 0; i < stops.length; i += 2) e.push(stops[i], stops[i + 1] + (add || 0)); return e; }
  function layers(colour, halo) {
    var line = ["==", ["geometry-type"], "LineString"], dot = ["==", ["geometry-type"], "Point"];
    return [["halo", halo, 5, -1], ["", colour, 2.5, 0]].reduce(function (out, r) {
      var id = "plan-places" + (r[0] ? "-" + r[0] : "");
      return out.concat([
        { id: id + "-blocks", type: "line", source: "plan-places", filter: line, layout: { "line-join": "round" }, paint: { "line-color": r[1], "line-width": r[2], "line-gap-width": grow(GAP, r[3]) } },
        { id: id + "-corners", type: "circle", source: "plan-places", filter: dot, paint: { "circle-radius": grow(RING, r[3]), "circle-opacity": 0, "circle-color": r[1], "circle-stroke-width": r[2], "circle-stroke-color": r[1] } }]);
    }, []);
  }

  function attach(map, o) {
    var mark = null, load = null, now = null, turn = 0;
    function clear() {
      if (mark) { mark.remove(); mark = null; }
      if (map.getSource("plan-places")) map.getSource("plan-places").setData(o.basemap.collection([]));
    }
    function label(text, at) {
      var el = document.createElement("div"), b = document.createElement("button"), t = document.createElement("span");
      el.className = "sf-plan-label"; t.textContent = text;
      b.type = "button"; b.setAttribute("aria-label", "Clear the plan's outline"); b.textContent = "\u00d7";
      b.addEventListener("click", function (e) { e.stopPropagation(); api.set(null); if (o.onClear) o.onClear(); });
      el.appendChild(t); el.appendChild(b);
      mark = new o.lib.Marker({ element: el, anchor: "bottom", offset: [0, -20] }).setLngLat(at).addTo(map);
    }
    var api = {
      set: function (code, opt) {
        if (code === now) return Promise.resolve(null);
        now = code || null; clear();
        var plan = parse(code), mine = ++turn;
        if (!plan) return Promise.resolve(null);
        load = load || fetch(o.url).then(function (r) { if (!r.ok) throw new Error(o.url + " " + r.status); return r.json(); });
        return load.then(function (data) {
          var found = find(plan, data, o.basemap);
          if (mine !== turn || !found.bounds) return null;
          if (!map.getSource("plan-places")) {
            map.addSource("plan-places", { type: "geojson", data: o.basemap.collection([]) });
            layers(o.colour, o.halo).forEach(function (l) { map.addLayer(l); });
          }
          map.getSource("plan-places").setData(o.basemap.collection(found.features));
          var b = found.bounds;
          label(words(plan, found, data.years), [(b[0][0] + b[1][0]) / 2, b[1][1]]);
          if (!opt || !opt.fit) return found;
          return new Promise(function (ok) {   // once the page's own boxes have settled, so the plan lands clear of them
            map.once("idle", function () {
              if (mine === turn) {
                var p = opt.fit(); if (typeof p === "number") p = { top: p, right: p, bottom: p, left: p };
                p = { top: p.top + 60, right: p.right + 28, bottom: p.bottom + 28, left: p.left + 28 };   // room for the rings, and the label on top
                var box = map.getContainer(), sx = Math.min(1, (box.clientWidth - 120) / (p.left + p.right)), sy = Math.min(1, (box.clientHeight - 120) / (p.top + p.bottom));   // MapLibre skips a fit with no room left
                map.fitBounds(b, { padding: { top: p.top * sy, right: p.right * sx, bottom: p.bottom * sy, left: p.left * sx }, maxZoom: 16, duration: 0, sfExact: true });
              }
              ok(found);
            });
            map.triggerRepaint();
          });
        }).catch(function (e) { load = null; console.error("plan outline:", e); return null; });
      },
    };
    return api;
  }
  root.PlanPlaces = { parse: parse, find: find, words: words, layers: layers, attach: attach };
})(this);
