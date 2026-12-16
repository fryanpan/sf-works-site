// The reusable map layers, one definition each (loader.js says what the fields mean). Style only: the data comes from
// the map that turns a layer on, as its `data` parameter, with the feature properties named in the comment.
(function (mapLayers) {
  var DOT = [0.6, 2], DASH = [1.6, 1.2];  // the only two dash patterns: painted bikeways dotted, planned projects dashed
  var LABEL = { "text-color": "#15181c", "text-halo-color": "#fff", "text-halo-width": 1.6 };
  var sf = function (id) { return { label: "DataSF " + id, url: "https://data.sfgov.org/d/" + id }; };
  function bike(p) { return { eyebrow: p.tier === "aaa" ? "Separated lane or path" : "Painted lane or route", title: p.name, fig: p.yr, cap: p.yr ? "installed" : "", more: p.cls }; }

  mapLayers.define({
    // ---- bikeways: tier "aaa" or "other", name, yr, cls
    "bike-aaa": {
      label: "Separated lane or path", swatch: '<i class="sw ln" style="background:{color}"></i>',
      params: { color: "#2f7a45" }, sources: { bike: ["param", "data"] }, source: sf("ygmz-vaxd"), card: bike,
      layers: [
        { id: "bike-aaa", type: "line", source: "bike", filter: ["==", ["get", "tier"], "aaa"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["param", "color"], "line-width": 2.8 } }],
    },
    "bike-other": {
      label: "Painted lane or route", swatch: '<i class="sw ln" style="height:3px;background:repeating-linear-gradient(90deg,{color} 0 3px,transparent 3px 6px)"></i>',
      params: { color: "#2f7a45" }, sources: { bike: ["param", "data"] }, source: sf("ygmz-vaxd"), card: bike,
      layers: [
        { id: "bike-other", type: "line", source: "bike", filter: ["==", ["get", "tier"], "other"], layout: { "line-cap": "round" }, paint: { "line-color": ["param", "color"], "line-width": 1.8, "line-dasharray": DOT, "line-opacity": 0.8 } }],
    },
    // name, yr, ext
    slow: {
      label: "Slow Streets", swatch: '<i class="sw ln" style="background:{color}"></i>',
      params: { color: "#efb118" }, sources: { slow: ["param", "data"] }, source: sf("hkz3-itiu"),
      card: function (p) { return { eyebrow: "Slow Street", title: p.name, cap: p.yr ? "Since " + p.yr : "", more: p.ext }; },
      layers: [
        { id: "slow", type: "line", source: "slow", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["param", "color"], "line-width": 3.4 } }],
    },

    // ---- transit. Muni lines: r (route), c, t (colours), y (GTFS route type); drawn by the site's muniRoutes, which
    // the page must carry (src/muni-routes.mjs, ROUTE_JS).
    muni: {
      label: "Muni lines", swatch: '<i class="sw ln" style="height:3px;background:linear-gradient(90deg,#005B95 50%,#B7272D 50%)"></i>',
      sources: { muni: ["param", "data"] }, click: ["routes"], source: { label: "SFMTA's published timetable", url: "https://www.sfmta.com/reports/gtfs-transit-data" },
      card: function (p) { return { eyebrow: +p.y === 0 ? "Muni Metro" : "Muni bus", title: (p.route || p.r) + (p.name ? " " + p.name : "") }; },
      draw: { routes: function (map, it, before) { muniRoutes.add(map, "muni", before); }, "route-badges": function (map, it, before) { muniRoutes.badges(map, "muni", before); } },
      layers: [{ id: "routes", type: "line", source: "muni" }, { id: "route-badges", type: "symbol", source: "muni" }],
    },
    // op (operator), name. Caltrain sits at the east edge, so its names go left of the mark.
    rail: {
      label: "BART and Caltrain", swatch: '<i class="sw dot" style="background:{color}"></i>',
      params: { color: "#15181c" }, sources: { rail: ["param", "data"] }, click: ["rail"],
      card: function (p) { return { eyebrow: p.op, title: p.name }; },
      layers: [
        { id: "rail", type: "circle", source: "rail", paint: { "circle-color": ["param", "color"], "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } },
        { id: "rail-lab", type: "symbol", source: "rail", layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": 11.5, "text-anchor": ["match", ["get", "op"], "Caltrain", "right", "left"], "text-offset": ["match", ["get", "op"], "Caltrain", ["literal", [-1, 0]], ["literal", [1, 0]]], "text-allow-overlap": true, "text-max-width": 9 }, paint: { "text-color": "#15181c", "text-halo-color": "#fff", "text-halo-width": 2 } }],
    },

    // ---- places. Schools: name, pub (Public or Private), grades, ft (feet from `from`)
    schools: {
      label: "Schools", swatch: '<i class="sw dot" style="background:#fff;border:2px solid {color}"></i>',
      params: { color: "#15181c", labelZoom: 15.3, from: "" }, sources: { schools: ["param", "data"] }, click: ["schools"], source: sf("7e7j-59qk"),
      card: function (p, it) { return Object.assign({ eyebrow: p.pub + " school", title: p.name }, it.params.from ? { fig: it.sig2(p.ft) + " ft", cap: "from " + it.params.from } : {}, { more: "Grades " + p.grades }); },
      layers: [
        { id: "schools", type: "circle", source: "schools", paint: { "circle-color": "#fff", "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 3.5, 15, 6], "circle-stroke-color": ["param", "color"], "circle-stroke-width": 2 } },
        { id: "school-lab", type: "symbol", source: "schools", minzoom: ["param", "labelZoom"], layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11, "text-anchor": "left", "text-offset": [0.8, 0], "text-max-width": 9 }, paint: LABEL }],
    },
    // Business corridors, in Google Maps' commercial-area yellow: name, rate (311 reports a mile a year); `labels`, points with a name.
    cor: {
      label: "Business corridors", swatch: '<i class="sw box" style="background:{color};border:1px solid {edge}"></i>',
      params: { color: "#fff1c2", edge: "#e3c770", labelZoom: 14, labels: { type: "FeatureCollection", features: [] } }, sources: { cor: ["param", "data"], corlab: ["param", "labels"] }, click: ["cor"], source: sf("3i4a-hu95"),
      card: function (p, it) { return Object.assign({ eyebrow: "Business corridor", title: p.name }, p.rate == null ? {} : { fig: it.sig2(p.rate), cap: "reports a mile a year" }); },
      layers: [
        { id: "cor", type: "fill", source: "cor", paint: { "fill-color": ["param", "color"], "fill-opacity": 0.75 } },
        { id: "cor-edge", type: "line", source: "cor", paint: { "line-color": ["param", "edge"], "line-width": 1 } },
        { id: "cor-lab", type: "symbol", source: "corlab", minzoom: ["param", "labelZoom"], layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Italic"], "text-size": 11 }, paint: { "text-color": "#4b5563", "text-halo-color": "#fff", "text-halo-width": 1.6 } }],
    },
    // People 65 and older per census tract: name, old, pop
    old: {
      label: "Seniors", swatch: '<i class="sw box" style="background:linear-gradient(90deg,{colors.0},{colors.4})"></i>',
      params: { colors: ["#bb91a2", "#956d7d", "#825366", "#733955", "#591f42"], breaks: [300, 450, 650, 850] }, sources: { old: ["param", "data"] }, click: ["old"],
      source: { label: "Census ACS table B01001", url: "https://data.census.gov/table/ACSDT5Y2024.B01001?g=050XX00US06075$1400000" },
      key: { title: "People 65 and older, per census tract", ramp: ["param", "colors"], ticks: ["param", "breaks"] },
      card: function (p, it) { return { eyebrow: "Seniors", title: p.name, fig: it.sig2(p.old), cap: "people 65 and older", more: Math.round(100 * p.old / p.pop) + "% of its residents" }; },
      layers: [
        { id: "old", type: "fill", source: "old", paint: { "fill-color": ["steps", ["get", "old"], ["param", "colors"], ["param", "breaks"]], "fill-opacity": 0.85 } },
        { id: "old-edge", type: "line", source: "old", paint: { "line-color": "#fff", "line-width": 1 } }],
    },
    // kind, name, n, unit
    snr: {
      label: "Senior housing, care homes", swatch: '<i class="sw dot" style="background:{color}"></i>',
      params: { color: "#85486a", labelZoom: 15.3 }, sources: { snr: ["param", "data"] }, click: ["snr"], source: sf("pyxv-n29e"),
      card: function (p) { return { eyebrow: p.kind, title: p.name, fig: String(p.n), cap: p.unit }; },
      layers: [
        { id: "snr", type: "circle", source: "snr", paint: { "circle-radius": 6, "circle-color": ["param", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } },
        { id: "snr-lab", type: "symbol", source: "snr", minzoom: ["param", "labelZoom"], layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 11, "text-anchor": "left", "text-offset": [0.8, 0], "text-optional": true }, paint: { "text-color": "#15181c", "text-halo-color": "#fff", "text-halo-width": 1.5 } }],
    },
    // name, trips (past year)
    bw: {
      label: "Bay Wheels stations", swatch: '<i class="sw dot" style="background:{color}"></i>',
      params: { color: "#4b5563" }, sources: { bw: ["param", "data"] }, source: { label: "Lyft's Bay Wheels trip files", url: "https://www.lyft.com/bikes/bay-wheels/system-data" },
      card: function (p, it) { return { eyebrow: "Bay Wheels", title: p.name, fig: it.sig2(p.trips), cap: "trips in the past year" }; },
      layers: [
        { id: "bw", type: "circle", source: "bw", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, ["interpolate", ["linear"], ["sqrt", ["get", "trips"]], 0, 2.5, 250, 5.5], 16, ["interpolate", ["linear"], ["sqrt", ["get", "trips"]], 0, 4, 250, 10]], "circle-color": ["param", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } }],
    },
    // Curb parking per block: name, lab, m (1 metered), census, metered, unmetered, nov (% full)
    pk: {
      label: "Parking", swatch: '<i class="sw ln" style="background:{color}"></i>',
      params: { color: "#2f7d76", off: "#686c73" }, sources: { pk: ["param", "data"] }, click: ["pk-off", "pk"],
      key: { rows: [[["param", "color"], "Has meters"], [["param", "off"], "No meters"]], note: "Labels: curb spaces per block" },
      card: function (p) { return { eyebrow: "Parking", title: p.name, fig: String(p.census), cap: "curb spaces", more: p.metered + " metered, " + p.unmetered + " unmetered" + (p.nov ? ". About " + Math.round(p.metered * (100 - p.nov) / 100) + " metered spaces free, weekdays noon to 3." : "") }; },
      layers: [
        { id: "pk-off", type: "line", source: "pk", filter: ["==", ["get", "m"], 0], paint: { "line-color": ["param", "off"], "line-width": 9, "line-opacity": 0.55, "line-offset": -7 } },
        { id: "pk", type: "line", source: "pk", filter: ["==", ["get", "m"], 1], paint: { "line-color": ["param", "color"], "line-width": 9, "line-offset": -7 } },
        { id: "pk-lab", type: "symbol", source: "pk", layout: { "text-field": ["get", "lab"], "text-font": ["Noto Sans Bold"], "text-size": 11, "symbol-placement": "line-center", "text-offset": [0, -1.5], "text-allow-overlap": true }, paint: { "text-color": ["param", "color"], "text-halo-color": "#fff", "text-halo-width": 2 } }],
    },

    // Public garages and lots: id, name, spaces, own (who owns it), free (spaces free, or null), lab (the count in words), yr (its year), old (the year of `spaces`, if old), url
    gar: {
      label: "Garages and lots", swatch: '<i class="sw dot" style="background:{color}"></i>', key: "<div>Labels: free spaces, if counted</div>",
      params: { color: "#2f5d8a" }, sources: { gar: ["param", "data"] }, click: ["gar"],
      card: function (q, it) {
        var p = it.params.data.features.filter(function (f) { return f.properties.id === q.id; })[0].properties;
        return { eyebrow: p.own === "SFMTA" ? "City garage or lot" : "Garage or lot", title: p.name, fig: p.spaces ? p.spaces.toLocaleString("en-US") : "", cap: p.spaces ? "spaces" + (p.old ? " (" + p.old + ")" : "") : "Space count unknown",
          more: p.free == null ? "No count of free spaces found" : p.lab.charAt(0).toUpperCase() + p.lab.slice(1), html: '<div class="pj links"><a href="' + it.esc(p.url) + '" target="_blank" rel="noopener">Source</a></div>' };
      },
      layers: [
        { id: "gar", type: "circle", source: "gar", paint: { "circle-radius": 8, "circle-color": ["param", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } },
        { id: "gar-p", type: "symbol", source: "gar", layout: { "text-field": "P", "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true }, paint: { "text-color": "#fff" } },
        { id: "gar-lab", type: "symbol", source: "gar", filter: ["!=", ["get", "free"], null], layout: { "text-field": ["case", ["==", ["get", "free"], 0], ["concat", "Full (", ["get", "yr"], ")"], ["concat", "About ", ["to-string", ["get", "free"]], " free (", ["get", "yr"], ")"]], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-anchor": "left", "text-offset": [1, 0], "text-optional": true }, paint: { "text-color": ["param", "color"], "text-halo-color": "#fff", "text-halo-width": 2 } }],
    },

    // ---- traffic: nm, cpm (cars a minute), use (share of capacity, -1 with no lane count), vph, l (lanes), r (rate), k (index into `kinds`)
    trf: {
      label: "Rush hour traffic", swatch: '<i class="sw ln" style="background:linear-gradient(90deg,{colors.0},{colors.4})"></i>',
      params: { colors: ["#b6a0d3", "#9080b2", "#77639d", "#5d4290", "#38206e"], breaks: [2, 5, 10, 20], kinds: [] }, sources: { traffic: ["param", "data"] },
      key: { title: "Cars a minute, 6 to 9 a.m.", ramp: ["param", "colors"], ticks: ["param", "breaks"] },
      card: function (p, it) { return { eyebrow: "Rush hour traffic", title: p.nm, fig: String(p.cpm), cap: "cars a minute, 6-9 am", more: "Source: " + it.params.kinds[p.k] }; },
      layers: [
        { id: "trf", type: "line", source: "traffic", layout: { "line-cap": "round" }, paint: { "line-color": ["steps", ["get", "cpm"], ["param", "colors"], ["param", "breaks"]], "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.5, 16, 4] } }],
    },
    cap: {
      label: "Rush hour use of capacity", swatch: '<i class="sw ln" style="background:linear-gradient(90deg,{colors.0},{colors.3})"></i>',
      params: { colors: ["#c3a57c", "#987951", "#805017", "#4b2800"], breaks: [0.5, 0.8, 1.0], kinds: [] }, sources: { traffic: ["param", "data"] },
      key: { title: "Share of estimated capacity", ramp: ["param", "colors"], ticks: ["param", "breaks"], percent: true },
      card: function (p, it) { return p.use < 0 ? { eyebrow: "Rush hour use of capacity", title: p.nm, cap: "No lane count" } :
        { eyebrow: "Rush hour use of capacity", title: p.nm, fig: Math.round(p.use * 100) + "%", cap: "of estimated capacity",
          more: "Estimate: " + it.sig2(p.vph) + " cars an hour over " + p.l + (p.l == 1 ? " lane" : " lanes") + " × " + p.r + " an hour each (our assumption). Traffic source: " + it.params.kinds[p.k] }; },
      layers: [
        { id: "cap", type: "line", source: "traffic", filter: [">=", ["get", "use"], 0], layout: { "line-cap": "round" }, paint: { "line-color": ["steps", ["get", "use"], ["param", "colors"], ["param", "breaks"]], "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.5, 16, 4] } }],
    },

    // ---- problems. 311 reports per hexagon: y (a year), top (the commonest kind)
    hex: {
      label: "311 reports", swatch: '<i class="sw box" style="background:linear-gradient(90deg,{colors.0},{colors.4})"></i>',
      params: { colors: ["#a097c1", "#77749c", "#5e5a82", "#48437c", "#322973"], breaks: [80, 200, 400, 600] }, sources: { hex: ["param", "data"] }, source: sf("vw6y-z8j6"),
      key: { title: "Reports a year, per block", ramp: ["param", "colors"], ticks: ["param", "breaks"] },
      card: function (p, it) { return { eyebrow: "311 reports", title: "Reports near here", fig: it.sig2(p.y), cap: "a year", more: "Most: " + p.top.toLowerCase() }; },
      layers: [
        { id: "hex", type: "fill", source: "hex", paint: { "fill-color": ["steps", ["get", "y"], ["param", "colors"], ["param", "breaks"]], "fill-opacity": 0.85 } }],
    },
    // Reports per spot as heat, the spots themselves up close: g (which kind; `group` picks one), k (count), kind
    "report-heat": {
      base: true, swatch: '<i class="sw box" style="background:linear-gradient(90deg,{colors.1},{colors.4})"></i>',
      params: { group: 0, max: 20, spotZoom: 15, colors: null, ramp: null }, sources: { spots: ["param", "data"] }, click: ["{id}-pt"], source: sf("vw6y-z8j6"),
      key: { title: "Reports nearby, two years", ramp: ["param", "ramp"], ends: ["1", "20+"] },
      card: function (p, it) { return { eyebrow: "311 reports", title: p.kind, fig: it.sig2(p.k), cap: p.k == 1 ? "report in two years" : "reports in two years" }; },
      layers: function (it) {
        var r = it.params.colors;
        return [
          { id: "{id}-heat", type: "heatmap", source: "spots", maxzoom: 17, filter: ["==", ["get", "g"], ["param", "group"]], paint: {
            "heatmap-weight": ["min", 1, ["/", ["get", "k"], ["param", "max"]]],
            "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 12, 1, 16, 2.5],
            "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 12, 10, 16, 28],
            "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, r[0], 0.08, r[1], 0.3, r[2], 0.6, r[3], 1, r[4]],
            "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 15, 0.85, 17, 0] } },
          { id: "{id}-pt", type: "circle", source: "spots", minzoom: ["param", "spotZoom"], filter: ["==", ["get", "g"], ["param", "group"]], paint: {
            "circle-radius": ["interpolate", ["linear"], ["sqrt", ["get", "k"]], 1, 3, 5, 9], "circle-color": r[4],
            "circle-opacity": ["interpolate", ["linear"], ["zoom"], 15, 0, 16.5, 0.9], "circle-stroke-color": "#fff", "circle-stroke-width": 1 } }];
      },
    },
    blocked: { extends: "report-heat", base: false, label: "Blocked bike lane reports", params: { group: 0, colors: ["rgba(0,0,0,0)", "#d3e6e4", "#8fc1bb", "#4f948c", "#2f6b64"], ramp: ["#d3e6e4", "#8fc1bb", "#4f948c", "#2f6b64"] } },
    dbl: { extends: "report-heat", base: false, label: "Double parking reports", params: { group: 1, colors: ["rgba(0,0,0,0)", "#f3e7d3", "#dcbb84", "#b98a45", "#8a5f2a"], ramp: ["#f3e7d3", "#dcbb84", "#b98a45", "#8a5f2a"] } },

    // Injuries as the Street Safety map draws them, by its own code (injuryDrawing, from src/safety-map/map.js): heat
    // zoomed out, an icon per person zoomed in. id (the spot), k (1 killed), sv (0 to 3, else from k), u (mode), i
    // (icon), mi (1 without its own icon), si and of (its place among the people at a spot), lab, when, where, what.
    inj: {
      label: "Injuries", swatch: '<i class="sw box" style="background:linear-gradient(90deg,#5ec962,#21918c,#3b528b,#440154)"></i>', key: "<div></div>",
      params: { note: "Severe or killed, since 2021", levels: [0, 1], screen: null }, click: ["inj-fan", "inj-minor-fan", "inj-minor"], source: sf("nwes-mmgh"),
      sources: { inj: ["param", "data"] },
      // Everyone hurt at the tapped spot, newest first (SFPD puts every crash at a corner on one point).
      card: function (p, it) {
        var ps = it.params.data.features.map(function (f) { return f.properties; }).filter(function (q) { return q.id === p.id; }).reverse();
        var sev = function (q) { return ["Killed", "Severe injury", "Visible injury", "Complaint of pain"][q.sv == null ? (q.k ? 0 : 1) : q.sv]; }, what = ps.filter(function (q) { return q.what; });
        var acc = what.map(function (q) { return (ps.length > 1 ? q.when + ": " : "") + q.what; }).filter(function (t, i, a) { return a.indexOf(t) === i; }).join("\n\n");
        var c = ps.length > 1 ? { title: ps.length + " people hurt here", cap: ps[0].where, more: ps.map(function (q) { return q.when + ": " + sev(q).toLowerCase() + ", " + q.u.toLowerCase(); }).join("\n") }
          : { title: sev(ps[0]) + ", " + ps[0].u.toLowerCase(), cap: ps[0].when, more: ps[0].where };
        c.eyebrow = "Injuries"; c.more += acc ? "\n\nPolice report. " + acc : "";
        return c;
      },
      layers: function (it) {
        // The icon zoom goes by the screen's width, not the map's, since a map can be one column of a page.
        var I = it.drawing = injuryDrawing(it.params.screen || document.documentElement);
        var F = { minor: ["==", ["get", "mi"], 1], "minor-fan": ["==", ["get", "mi"], 1], fan: ["!=", ["get", "mi"], 1], "fan-lab": ["all", ["!=", ["get", "mi"], 1], ["!=", ["get", "lab"], ""], ["==", ["get", "si"], ["-", ["get", "of"], 1]]] };
        it.sources.inj = Object.assign({}, it.sources.inj, { features: it.sources.inj.features.map(function (f) {
          var p = f.properties, o = Math.min(p.si, 4) * 3, sv = p.sv == null ? (p.k ? 0 : 1) : p.sv;
          return { type: "Feature", geometry: f.geometry, properties: Object.assign({}, p, { sv: sv, o: [o, -o], to: [o / 10, -o / 10 + 1.75], sp: (p.i || I.lightIcon[p.u] || "dot") + ["-k", "-s", "-v", "-p"][sv] }) };
        }) });
        return injuryLayer.crossfade(I.layers, I.zoom).map(function (l) { var o = Object.assign({}, l, { id: "inj-" + l.id, source: "inj" }); if (F[l.id]) o.filter = F[l.id]; return o; });
      },
      setup: function (map, it) {
        Object.keys(it.drawing.sprites).forEach(function (k) { if (!map.hasImage(k)) map.addImage(k, it.drawing.sprites[k].getContext("2d").getImageData(0, 0, 48, 48), { pixelRatio: 2 }); });
      },
      // The heat's scale follows the people in view, as on the site (densityPeak), and the key shows what is drawn.
      update: function (map, it, on) {
        var I = it.drawing, z = map.getZoom(), near = z >= I.zoom, key = it.keyEl && it.keyEl(), SEV = [["k", "Killed"], ["s", "Severe injury"], ["v", "Other visible injury"], ["p", "Complaint of pain"]];
        var row = function (k, t) { return '<div class="row"><img alt="" width="16" height="16" src="' + I.sprites[k].toDataURL() + '">' + it.esc(t) + "</div>"; };
        if (key) key.innerHTML = "<div>" + it.params.note + "</div>" + (near ? it.params.levels.map(function (v) { return row("walk-adult-" + SEV[v][0], SEV[v][1]); }).join("") + '<div class="wrap">' + I.modes.map(function (m) { return row(m[1] + "-n", m[2]); }).join("") + "</div>"
          : mapLayers.rampHtml(["#fde725", "#5ec962", "#21918c", "#3b528b", "#440154"], '<b style="left:0;transform:none">Fewer</b><b style="left:100%;transform:translateX(-100%)">More</b>') + "<div>Zoom in for each person</div>");
        if (near || !on) return;
        var b = map.getBounds(), dx = (b.getEast() - b.getWest()) / 2, dy = (b.getNorth() - b.getSouth()) / 2, pts = [], w = [];
        it.sources.inj.features.forEach(function (f) { var c = f.geometry.coordinates; if (c[0] >= b.getWest() - dx && c[0] <= b.getEast() + dx && c[1] >= b.getSouth() - dy && c[1] <= b.getNorth() + dy) { pts.push(c); w.push(f.properties.k ? 3 : 1); } });
        var z0 = Math.max(10, Math.min(15, Math.floor(z))), p0 = I.densityPeak(pts, w, I.radiusAt(z0), z0, 0.99), p1 = I.densityPeak(pts, w, I.radiusAt(z0 + 1), z0 + 1, 0.99);
        if (p0 && p1) map.setPaintProperty("inj-heat", "heatmap-intensity", ["interpolate", ["linear"], ["zoom"], z0, 1 / p0, z0 + 1, 1 / p1]);
      },
    },

    // ---- projects: n, t (type index), type, kind (line, point or area), name, built, status, agency, years, dates,
    // links, img, said; `labels`, one named point each; `color`, a MapLibre colour by type; `photos`, the photo folder.
    proj: {
      label: "Nearby projects", swatch: '<i class="sw ln" style="background:linear-gradient(90deg,#4269d0 33%,#b28201 33% 66%,#3f9986 66%)"></i>',
      params: { color: "#888", photos: "img", pavingType: 6, labels: { type: "FeatureCollection", features: [] } }, sources: { p: ["param", "data"], nums: ["param", "labels"] },
      click: ["p-pt", "p-name", "p-line", "p-line-plan", "p-paving", "p-area"], pick: { "p-name": "p" },
      // The map hands a clicked feature's lists back as text; the data's own copy is what the card reads.
      card: function (q, it) {
        var esc = it.esc, p = it.params.data.features.filter(function (f) { return f.properties.n === q.n; })[0].properties;
        return { eyebrow: p.type, title: p.name, fig: p.years, cap: p.status + ", " + p.agency, html: '<div class="pj">' +
          (p.img ? '<img src="' + it.params.photos + "/p" + p.n + '.jpg" alt="' + esc(p.name) + '"><div class="credit">Photo: SFMTA</div>' : "") +
          (p.said ? "<h4>What people said</h4>" + esc(p.said) : "") +
          "<h4>Key dates</h4><ul>" + p.dates.split(" · ").map(function (d) { return "<li>" + esc(d.replace(/\b(20\d\d)-(\d\d)(?!\d)/g, function (m, y, k) { return +k > 12 ? m : "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[k - 1] + " " + y; })) + "</li>"; }).join("") + "</ul>" +
          (p.links.length ? '<h4>Links</h4><div class="links">' + p.links.map(function (l) { return '<a href="' + esc(l[1]) + '" target="_blank" rel="noopener">' + esc(l[0]) + "</a>"; }).join("") + "</div>" : "") + "</div>" };
      },
      // Built projects solid; approved, in design, under study or under construction dashed and lighter.
      layers: [
        { id: "p-area", type: "fill", source: "p", filter: ["==", ["get", "kind"], "area"], paint: { "fill-color": ["param", "color"], "fill-opacity": 0.14 } },
        { id: "p-area-edge", type: "line", source: "p", filter: ["all", ["==", ["get", "kind"], "area"], ["get", "built"]], paint: { "line-color": ["param", "color"], "line-width": 1.5 } },
        { id: "p-area-edge-plan", type: "line", source: "p", filter: ["all", ["==", ["get", "kind"], "area"], ["!", ["get", "built"]]], paint: { "line-color": ["param", "color"], "line-width": 1.5, "line-dasharray": DASH } },
        { id: "p-paving", type: "line", source: "p", filter: ["all", ["==", ["get", "kind"], "line"], ["==", ["get", "t"], ["param", "pavingType"]]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["param", "color"], "line-width": 10, "line-opacity": 0.35 } },
        { id: "p-line", type: "line", source: "p", filter: ["all", ["==", ["get", "kind"], "line"], ["!=", ["get", "t"], ["param", "pavingType"]], ["get", "built"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["param", "color"], "line-width": 3.5 } },
        { id: "p-line-plan", type: "line", source: "p", filter: ["all", ["==", ["get", "kind"], "line"], ["!=", ["get", "t"], ["param", "pavingType"]], ["!", ["get", "built"]]], layout: { "line-join": "round" }, paint: { "line-color": ["param", "color"], "line-width": 3, "line-opacity": 0.7, "line-dasharray": DASH } },
        { id: "p-pt", type: "circle", source: "p", filter: ["==", ["get", "kind"], "point"], paint: { "circle-color": ["param", "color"], "circle-radius": 7, "circle-opacity": ["case", ["get", "built"], 1, 0.45], "circle-stroke-color": ["case", ["get", "built"], "#fff", ["param", "color"]], "circle-stroke-width": ["case", ["get", "built"], 1.5, 2] } },
        { id: "p-name", type: "symbol", source: "nums", layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": 11.5, "text-variable-anchor": ["bottom", "top", "left", "right"], "text-radial-offset": 1.1, "text-max-width": 8, "text-padding": 1, "symbol-sort-key": ["get", "n"] }, paint: { "text-color": "#15181c", "text-halo-color": "#fff", "text-halo-width": 2 } }],
    },
  });
})((typeof window === "undefined" ? globalThis : window).mapLayers);
