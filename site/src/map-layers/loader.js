// The reusable map layers' loader: turns a layer definition (definitions.js) and a map's parameters into MapLibre
// sources and layers, a panel swatch, a key and a tap card. Plain MapLibre style JSON throughout (ADR 0002). Plain
// browser JavaScript, no page globals and no fetch, so a page and an inlined board frame can both carry it.
//
// A definition:
//   label, swatch            the panel's words and its icon ("{color}", "{colors.0}" read the parameters)
//   params                   the parameters and their defaults; a map overrides any of them
//   sources                  { source id: data }, usually ["param", "data"]
//   layers                   MapLibre layers, bottom first; ["param", "x"] anywhere is replaced by the parameter, and
//                            ["steps", value, colours, breaks] becomes a MapLibre step expression
//   key                      HTML, or { title, ramp, ticks | ends, percent }, or { rows: [[colour, words]], note }
//   card(p, item)            the tap card for a feature's properties: { eyebrow, title, fig, cap, more, html }
//   click                    the layers a tap answers on (else every layer, if there is a card)
//   pick                     { layer id: source id } where a tapped layer's full data is another source's
//   source, about            { label, url } and the sentence for a page's About the data
//   extends                  another definition to start from; "{id}" in a layer id is this layer's id
//   setup(map, item)         run once before the layers go on (icons, derived data)
//   draw                     { layer id: function (map, item) } for a layer other site code draws
//   update(map, item, on)    run when the view or the switches change
//
// Parameters every layer takes: data (GeoJSON), bounds [w, s, e, n] (keeps the features that touch it; inline data
// only), where (a MapLibre filter, for a subset), on (at start), label, key, asOf (the data's date), color or colors,
// labelZoom where it has labels, and any paint or layout override as paint: { layer id: { property: value } }.
//
//   var item = mapLayers.item("schools", { data: geojson, on: true });
//   mapLayers.add(map, [item, ...], { order: [layer ids, bottom first], before: layer id });
//   mapLayers.show(map, item, true);  mapLayers.cardFor(items, layerId, properties);  mapLayers.about(items);
(function (root) {
  var DEFS = {};
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function sig2(n) { n = Number(n); if (!isFinite(n)) return ""; if (Math.abs(n) < 100) return String(Math.round(n)); var p = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - 1); return (Math.round(n / p) * p).toLocaleString("en-US"); }
  function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }

  function define(defs) { Object.keys(defs).forEach(function (id) { if (DEFS[id]) throw new Error("map layer defined twice: " + id); DEFS[id] = defs[id]; }); }
  function inherit(def, seen) {
    if (!def.extends) return def;
    var base = DEFS[def.extends];
    if (!base || (seen || []).indexOf(def.extends) >= 0) throw new Error("map layer extends " + def.extends);
    base = inherit(base, (seen || []).concat(def.extends));
    return Object.assign({}, base, def, { params: Object.assign({}, base.params, def.params) });
  }
  // "{id}" and "{colors.0}" in a string; a name that isn't a parameter stays as written (MapLibre's own "{name}").
  function fill(s, P) {
    return s.replace(/\{(\w+)(?:\.(\d+))?\}/g, function (m, k, i) { if (!(k in P)) return m; return i === undefined ? P[k] : P[k][+i]; });
  }
  function resolve(v, P) {
    if (Array.isArray(v)) {
      if (v[0] === "param" && v.length === 2) { if (!(v[1] in P)) throw new Error("map layer " + P.id + " has no parameter " + v[1]); return P[v[1]]; }
      v = v.map(function (x) { return resolve(x, P); });
      if (v[0] === "steps" && v.length === 4) { var e = ["step", v[1], v[2][0]]; v[3].forEach(function (b, i) { e.push(b, v[2][i + 1]); }); return e; }
      return v;
    }
    if (isObj(v)) { var o = {}; Object.keys(v).forEach(function (k) { o[k] = resolve(v[k], P); }); return o; }
    return v;
  }
  function rampHtml(cols, inner) { return '<div class="ramp">' + cols.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join("") + inner + "</div>"; }
  function keyHtml(k, P) {
    if (k == null) return "";
    if (typeof k === "string") return fill(k, P);
    k = resolve(k, P);
    var h = k.title ? "<div>" + k.title + "</div>" : "";
    if (k.ramp) h += rampHtml(k.ramp, k.ends ? '<b style="left:0;transform:none">' + k.ends[0] + '</b><b style="left:100%;transform:translateX(-100%)">' + k.ends[1] + "</b>"
      : (k.ticks || []).map(function (b, i) { return '<b style="left:' + (100 * (i + 1) / k.ramp.length) + '%">' + (k.percent ? Math.round(b * 100) + "%" : b) + "</b>"; }).join(""));
    if (k.rows) h += k.rows.map(function (r) { return '<div class="row"><i class="sw ln" style="background:' + r[0] + '"></i>' + r[1] + "</div>"; }).join("");
    return h + (k.note ? "<div>" + k.note + "</div>" : "");
  }
  function touches(g, b) {
    var w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    (function walk(c) {
      if (typeof c[0] === "number") { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(walk);
    })(g.coordinates);
    return e >= b[0] && w <= b[2] && n >= b[1] && s <= b[3];
  }
  function clip(d, b) {
    if (!b || !d || typeof d === "string" || typeof d === "function") return d;
    return Object.assign({}, d, { features: d.features.filter(function (f) { return touches(f.geometry, b); }) });
  }

  // A layer ready for one map. `what` is a definition's id, or a definition object for a map's own layer.
  function item(what, params) {
    var own = typeof what !== "string", def = own ? what : DEFS[what];
    if (!def) throw new Error("no map layer named " + what);
    def = inherit(def);
    var P = Object.assign({}, def.params, params || {}); P.id = own ? what.id : what;
    var it = { id: P.id, params: P, on: !!P.on, label: fill(P.label || def.label || "", P), swatch: fill(def.swatch || "", P), keyHtml: keyHtml("key" in P ? P.key : def.key, P), source: def.source || null, about: def.about ? fill(def.about, P) : "", asOf: P.asOf || "",
      setup: def.setup, draw: def.draw || {}, update: def.update, pick: def.pick || {}, sources: {}, esc: esc, sig2: sig2 };
    Object.keys(def.sources || {}).forEach(function (s) { it.sources[s] = clip(resolve(def.sources[s], P), P.bounds); });
    it.layers = (typeof def.layers === "function" ? def.layers(it) : def.layers || []).map(function (l) {
      l = resolve(l, P); l.id = fill(l.id, P);
      if (P.where && l.source) l.filter = l.filter ? ["all", l.filter, P.where] : P.where;
      var over = (P.paint || {})[l.id];
      if (over) Object.keys(over).forEach(function (k) { var g = /^(text|icon|symbol)-(field|font|size|anchor|offset|image|placement|spacing)/.test(k) || k === "visibility" || /cap$|join$/.test(k) ? "layout" : "paint"; l[g] = Object.assign({}, l[g]); l[g][k] = over[k]; });
      return l;
    });
    it.layerIds = it.layers.map(function (l) { return l.id; });
    it.click = def.click ? def.click.map(function (c) { return fill(c, P); }) : def.card ? it.layerIds : [];
    if (P.card === false) it.card = null;
    else if (def.card) it.card = function (p, layerId) { return def.card(p, it, layerId); };
    return it;
  }
  var SLOT = { background: 0, fill: 1, heatmap: 2, raster: 2, line: 3, circle: 4, symbol: 5 };
  // Puts every item's sources and layers on the map. `order` lists layer ids bottom first; without it areas go under
  // heat, heat under lines, lines under points and points under labels, each in the items' own order.
  function add(map, items, opts) {
    opts = opts || {};
    var all = [];
    items.forEach(function (it, n) {
      if (it.setup) it.setup(map, it);
      Object.keys(it.sources).forEach(function (s) { var d = it.sources[s]; if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: typeof d === "function" ? d() : d }); });
      it.layers.forEach(function (l, m) { all.push({ l: l, it: it, n: n, m: m }); });
    });
    var ids = all.map(function (x) { return x.l.id; });
    ids.forEach(function (id, i) { if (ids.indexOf(id) !== i) throw new Error("two map layers called " + id); });
    if (opts.order) {
      var lost = ids.filter(function (id) { return opts.order.indexOf(id) < 0; }), extra = opts.order.filter(function (id) { return ids.indexOf(id) < 0; });
      if (lost.length || extra.length) throw new Error("map layer order: not listed " + lost.join(", ") + "; not a layer " + extra.join(", "));
      all.sort(function (a, b) { return opts.order.indexOf(a.l.id) - opts.order.indexOf(b.l.id); });
    } else all.sort(function (a, b) { return (SLOT[a.l.type] - SLOT[b.l.type]) || a.n - b.n || a.m - b.m; });
    all.forEach(function (x) {
      if (x.it.draw[x.l.id]) x.it.draw[x.l.id](map, x.it, opts.before);
      else map.addLayer(x.l, opts.before);
    });
  }
  function show(map, it, on) { it.layerIds.forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); }); }
  function owner(items, layerId) { return items.filter(function (it) { return it.layerIds.indexOf(layerId) >= 0; })[0] || null; }
  function cardFor(items, layerId, p) { var it = owner(items, layerId); return it && it.card && it.click.indexOf(layerId) >= 0 ? it.card(p, layerId) : null; }
  // A tapped layer's whole data, for a map that highlights every part of what was tapped.
  function dataFor(items, layerId) {
    var it = owner(items, layerId); if (!it) return null;
    var l = it.layers.filter(function (x) { return x.id === layerId; })[0], d = it.sources[it.pick[layerId] || l.source];
    return typeof d === "function" ? d() : d || null;
  }
  function update(map, items, isOn) { items.forEach(function (it) { if (it.update) it.update(map, it, isOn ? isOn(it) : it.on); }); }
  // One list row per layer for a page's About the data, with its source and date.
  function about(items) {
    return items.filter(function (it) { return it.about || it.source; }).map(function (it) {
      return "<li>" + esc(it.label) + ": " + it.about + (it.source ? (it.about ? " " : "") + '<a href="' + esc(it.source.url) + '" target="_blank" rel="noopener">' + esc(it.source.label) + "</a>" + (it.asOf ? ", " + esc(it.asOf) : "") + "." : "") + "</li>";
    }).join("");
  }
  root.mapLayers = { define: define, ids: function () { return Object.keys(DEFS).filter(function (id) { return !DEFS[id].base; }); }, item: item, add: add, show: show, cardFor: cardFor, dataFor: dataFor, update: update, about: about, rampHtml: rampHtml, esc: esc, sig2: sig2 };
})(typeof window === "undefined" ? globalThis : window);
