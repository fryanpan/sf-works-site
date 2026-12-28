// Every map on the site is drawn by MapLibre GL JS over a vector basemap
// (Bryan, 2026-09-30: "Let's switch to MapLibre GL" and "please stop rolling
// your own when we can use industry standard stuff").
//
// The library is not a build dependency: it is
// loaded by the browser from a pinned CDN address with a subresource
// integrity hash, so a changed file at that address is refused rather than
// run. The map data rides in each page as inert JSON, in longitude and
// latitude (WGS84), and the page script turns it into GeoJSON sources.
//
// This file holds the three things every map shares:
//
//   BASEMAP      the one setting that picks the tiles under the data
//   MAP_HEAD     the library, its stylesheet and the browser helpers below
//   encodeRuns   a compact encoding for lines and points, decoded in the page
//
// The browser helpers are window.sfMap: create(el, opts) makes a map with the
// site's controls; decode(enc) gives back the lines; grow(units, z0, s0) is the
// zoom expression that keeps a line's width honest as the reader zooms in; and
// token(name) reads a colour token from the page, so the --seq-* scale in
// layout.mjs stays the one source of every map colour.

import { CREDIT_CSS } from "./data-credits.mjs";
import fs from "node:fs";
import path from "node:path";

/** MapLibre GL JS, pinned. The hashes are of the files at these addresses (unpkg, 2026-12-18; the script also matches the npm package). */
const VERSION = "5.24.2";
export const CDN = `https://unpkg.com/maplibre-gl@${VERSION}/dist`;
export const JS_SRI = "sha384-X6kbdejl82fAIaiA17OIV7LfhWyT6rQvwuUjE6h1+vcrMM+DMjVkzy6lgHDrNksF";
export const CSS_SRI = "sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK";

/**
 * The basemap: one setting, chosen at build time, and quiet either way
 * (Bryan, 2026-09-30: "The base map needs to be a lot more quiet and
 * subdued. Maybe monochrome so that the data show through. And remove all
 * neighborhood and city labels and other labels that are getting in the way.
 * Street names we need! Schools, libraries and parks yes! Otherwise, don't
 * need it.").
 *
 * "google": Google's roadmap from the Map Tiles API, restyled by
 * GOOGLE_STYLES, when the build has GOOGLE_MAPS_KEY in its environment. The
 * key is a browser key restricted by HTTP referrer to the public site, so it
 * is written into the built page (site/dist, never tracked) and never into
 * the repo. The page asks createSession for a session, then draws the 2D
 * roadmap tiles as a raster layer under the data, with the Google Maps logo
 * bottom left and the copyright line from the viewport endpoint bottom
 * right, as Google's Map Tiles policies require. If createSession fails, as
 * it does wherever the referrer list does not include the page's address,
 * the page falls back to Positron without saying so.
 *
 * "vector": OpenFreeMap's Positron, free, with no key and no account, made
 * monochrome in the page with the same keep-and-hide list (quiet() below). It
 * is the basemap when the build has no key, and the fallback when it has one.
 */
const POSITRON = "https://tiles.openfreemap.org/styles/positron";
const GOOGLE_KEY = (process.env.GOOGLE_MAPS_KEY || "").trim();
export const BASEMAP = GOOGLE_KEY ? { kind: "google", key: GOOGLE_KEY, fallback: POSITRON } : { kind: "vector", fallback: POSITRON };
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
/**
 * Google's roadmap in light greys. Every label goes, then street names come
 * back in a mid grey, and schools, libraries and parks come back with their
 * icons greyed. Libraries are featureType poi.government: with every label
 * off but that one, a tile over Civic Center shows "San Francisco Main Public
 * Library" (checked 2026-09-30); the same type also names City Hall and post
 * offices. Neighbourhood, city, water and landform labels, every other point
 * of interest, transit and road shields stay off. Feature and element types
 * from the Map Tiles API style reference,
 * https://developers.google.com/maps/documentation/tile/style-reference
 * (read 2026-09-30); later entries override earlier ones.
 */
const QUIET_TEXT = "#8c8c8c";
/**
 * Schools, libraries and parks are named only from NEAR_ZOOM in, where a
 * reader is looking at a neighbourhood: at the city view Google prints its
 * large parks and campuses (Twin Peaks, McLaren Park, SF State) big enough to
 * compete with the data. Google's styles cannot vary by zoom, so the page
 * takes two sessions, one per style list, and draws each over its own range.
 * Positron's added layer starts at the same zoom.
 */
const NEAR_ZOOM = 14;
const GOOGLE_FAR = [
  { elementType: "geometry", stylers: [{ color: "#f4f4f4" }] },
  { elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "administrative", elementType: "geometry", stylers: [{ visibility: "off" }] },
  { featureType: "landscape.man_made", elementType: "geometry", stylers: [{ color: "#efefef" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#ffffff" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#e4e4e4" }] },
  { featureType: "transit", elementType: "geometry", stylers: [{ color: "#e8e8e8" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#e0e0e0" }] },
  { featureType: "poi", elementType: "geometry", stylers: [{ color: "#eeeeee" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#e7ece5" }] },
  { featureType: "road", elementType: "labels.text", stylers: [{ visibility: "on" }] },
  { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: QUIET_TEXT }] },
  { featureType: "road", elementType: "labels.text.stroke", stylers: [{ color: "#ffffff" }] },
];
const GOOGLE_NEAR = [
  ...GOOGLE_FAR,
  ...["poi.school", "poi.government", "poi.park"].flatMap((featureType) => [
    { featureType, elementType: "labels", stylers: [{ visibility: "on" }] },
    { featureType, elementType: "labels.text.fill", stylers: [{ color: QUIET_TEXT }] },
    { featureType, elementType: "labels.text.stroke", stylers: [{ color: "#ffffff" }] },
    { featureType, elementType: "labels.icon", stylers: [{ saturation: -100 }, { lightness: 35 }] },
  ]),
];
/** The official Google Maps logo, outlined for a busy background (Google_Maps_Attribution_Assets.zip, read 2026-09-30). */
export const GOOGLE_LOGO = GOOGLE_KEY
  ? "data:image/svg+xml;base64," + fs.readFileSync(path.join(import.meta.dirname, "google-maps-logo.svg")).toString("base64")
  : "";
/** Positron's attribution, written out for the fallback, where the page adds the style's layers itself. */
const POSITRON_CREDIT = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

// ---- Encoding -----------------------------------------------------------------
//
// A coordinate is kept as a whole number of 1e-5 degrees, the precision the
// data files carry (about a metre), and each point is written as its offset
// from the point before, which is one or two digits for a city block where
// the absolute value is eight. The page sums the offsets back to the same
// numbers. Lossless at the precision of the data.

const STEP = 1e5;
const q = (v) => Math.round(v * STEP);

/** Douglas-Peucker on integer points, dropping only vertices within `tol` steps of a straight line. */
function simplify(run, tol) {
  if (!tol || run.length < 3) return run;
  const keep = new Uint8Array(run.length);
  keep[0] = keep[run.length - 1] = 1;
  const stack = [[0, run.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = run[i], [bx, by] = run[j], L = Math.hypot(bx - ax, by - ay);
    let far = -1, at = -1;
    for (let m = i + 1; m < j; m++) {
      const off = L ? Math.abs((bx - ax) * (ay - run[m][1]) - (ax - run[m][0]) * (by - ay)) / L : Math.hypot(run[m][0] - ax, run[m][1] - ay);
      if (off > far) { far = off; at = m; }
    }
    if (far > tol) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return run.filter((_, k) => keep[k]);
}

/**
 * Lines ([[lon, lat], ...] each) as {n: [points per run], d: [offsets]}.
 * Consecutive repeats are dropped; a run left with one point stays, as a
 * run of one, which the page draws as a dot (a block too short to span a
 * metre, or an intersection). `tol` thins straight stretches, in steps.
 */
export function encodeRuns(runs, { tol = 0 } = {}) {
  const n = [], d = [];
  let cx = 0, cy = 0;
  for (const run of runs) {
    const pts = [];
    for (const c of run) {
      const p = [q(c[0]), q(c[1])], l = pts[pts.length - 1];
      if (!l || l[0] !== p[0] || l[1] !== p[1]) pts.push(p);
    }
    if (!pts.length) continue;
    const kept = simplify(pts, tol);
    n.push(kept.length);
    for (const [x, y] of kept) { d.push(x - cx, y - cy); cx = x; cy = y; }
  }
  return { n, d };
}

/** Points ([lon, lat] each) as one offset list. */
export const encodePoints = (pts) => encodeRuns(pts.map((p) => [p])).d;

/** Bounds [[west, south], [east, north]] of lines. */
export function boundsOf(runs) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const run of runs) for (const [x, y] of run) {
    if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
  }
  return [[w, s], [e, n]];
}

/** JSON for a <script type="application/json">: "<" escaped so nothing in it can close the element. */
export const inlineJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

// ---- The page side --------------------------------------------------------------

export const BROWSER = `
(function () {
  var STEP = ${STEP}, BASEMAP = ${JSON.stringify(BASEMAP)}, GLYPHS = ${JSON.stringify(GLYPHS)};
  var LOGO = ${JSON.stringify(GOOGLE_LOGO)}, GSTYLES = ${JSON.stringify({ far: GOOGLE_FAR, near: GOOGLE_NEAR })}, NEAR_ZOOM = ${NEAR_ZOOM}, QUIET_TEXT = ${JSON.stringify(QUIET_TEXT)}, POSITRON_CREDIT = ${JSON.stringify(POSITRON_CREDIT)};
  // A copy of a block mounted on another site carries its colours on .sfw
  // rather than :root (scripts/export-post.mjs), so read them there first.
  var css = getComputedStyle(document.querySelector(".sfw") || document.documentElement), memo = {};
  // A token from layout.mjs, read once: the site has one theme.
  function token(name) { return memo[name] || (memo[name] = css.getPropertyValue(name).trim()); }
  var GOOGLE = BASEMAP.kind === "google";
  // A map opens on an empty style, so the page script adds its data layers
  // at once; the basemap goes in beneath them when Google's session (or
  // Positron) arrives.
  function style() { return { version: 8, glyphs: GLYPHS, sources: {}, layers: [] }; }
  // ---- Google's Map Tiles API ----
  var API = "https://tile.googleapis.com", sessions = {}, positron = null;
  function json(r) { if (!r.ok) throw new Error(r.url.split("?")[0] + " " + r.status); return r.json(); }
  // One session per page: a session serves every map on it, for two weeks.
  function googleSession(which) {
    if (sessions[which]) return sessions[which];
    var hi = (window.devicePixelRatio || 1) > 1;
    sessions[which] = fetch(API + "/v1/createSession?key=" + encodeURIComponent(BASEMAP.key), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mapType: "roadmap", language: "en-US", region: "US", scale: hi ? "scaleFactor2x" : "scaleFactor1x", highDpi: hi, styles: GSTYLES[which] }),
    }).then(json).then(function (s) { if (!s.session) throw new Error("createSession: no session"); return s; });
    return sessions[which];
  }
  function ready(map, fn) { if (map.sfGone) return; if (map.sfLoaded) fn(); else map.once("load", function () { if (!map.sfGone) fn(); }); }
  function firstLayer(map) { var ls = map.getStyle().layers || []; return ls.length ? ls[0].id : undefined; }
  function googleBase(map, credit) {
    Promise.all([googleSession("far"), googleSession("near")]).then(function (both) {
      ready(map, function () {
        var key = "&key=" + encodeURIComponent(BASEMAP.key);
        var qs = both.map(function (s) { return "session=" + encodeURIComponent(s.session) + key; });
        var first = firstLayer(map);
        map.addSource("google-far", { type: "raster", tileSize: 256, maxzoom: 22, tiles: [API + "/v1/2dtiles/{z}/{x}/{y}?" + qs[0]] });
        map.addSource("google-near", { type: "raster", tileSize: 256, maxzoom: 22, tiles: [API + "/v1/2dtiles/{z}/{x}/{y}?" + qs[1]] });
        map.addLayer({ id: "google-far", type: "raster", source: "google-far", maxzoom: NEAR_ZOOM }, first);
        map.addLayer({ id: "google-near", type: "raster", source: "google-near", minzoom: NEAR_ZOOM }, first);
        var logo = document.createElement("div");
        logo.className = "maplibregl-ctrl sf-glogo";
        logo.innerHTML = '<img src="' + LOGO + '" alt="Google Maps" height="18">';
        map.addControl({ onAdd: function () { return logo; }, onRemove: function () { logo.remove(); } }, "bottom-left");
        // The copyright line for what is in view, from the viewport endpoint,
        // asked again when the reader stops moving the map.
        var asked = 0;
        function copyright() {
          var b = map.getBounds(), n = ++asked, q = qs[map.getZoom() >= NEAR_ZOOM ? 1 : 0];
          // A 256-pixel raster tile is drawn one zoom level above the map's own.
          var z = Math.max(0, Math.min(22, Math.round(map.getZoom()) + 1));
          fetch(API + "/tile/v1/viewport?" + q + "&zoom=" + z + "&north=" + b.getNorth() + "&south=" + b.getSouth() + "&east=" + b.getEast() + "&west=" + b.getWest())
            .then(json).then(function (v) { if (n === asked) credit.textContent = v.copyright || "Map data \u00a9 Google"; })
            .catch(function () { if (n === asked && !credit.textContent) credit.textContent = "Map data \u00a9 Google"; });
        }
        copyright();
        map.fire(new maplibregl.Event("sfbasemap"));
        map.on("moveend", copyright);
      });
    }).catch(function (e) {
      if (window.console) console.info("map: Google basemap unavailable here (" + (e && e.message) + "); using Positron");
      positronBase(map, credit);
    });
  }
  // Positron in greys: each colour to its own lightness, water and parks
  // set by hand, every label but street names dropped, and a layer added
  // for schools, libraries and parks.
  var ink = null;
  function grey(c) {
    ink = ink || document.createElement("canvas").getContext("2d");
    ink.fillStyle = "#000"; ink.fillStyle = c;
    var v = ink.fillStyle, m = v.charAt(0) === "#" ? [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 1] : v.match(/[\\d.]+/g).map(Number);
    var y = Math.round(0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]);
    return "rgba(" + y + "," + y + "," + y + "," + (m.length > 3 ? m[3] : 1) + ")";
  }
  function mono(v) {
    if (typeof v === "string" && /^(#|rgb|hsl)/.test(v)) return grey(v);
    return Array.isArray(v) ? v.map(mono) : v;
  }
  var SET = { background: "#f4f4f4", water: "#e0e0e0", park: "#e7ece5" };
  function quiet(st) {
    var layers = st.layers.filter(function (l) { return l.type !== "symbol" || /^highway-name-/.test(l.id); }).map(function (l) {
      l = JSON.parse(JSON.stringify(l));
      Object.keys(l.paint || {}).forEach(function (k) { if (/-color$/.test(k)) l.paint[k] = mono(l.paint[k]); });
      if (SET[l.id]) l.paint[l.type === "background" ? "background-color" : "fill-color"] = SET[l.id];
      if (l.type === "symbol") l.paint["text-color"] = QUIET_TEXT;
      return l;
    });
    layers.push({ id: "poi-quiet", type: "symbol", source: "openmaptiles", "source-layer": "poi", minzoom: NEAR_ZOOM,
      // By subclass: OpenMapTiles files bookshops under class "library" and preschools under "school".
      filter: ["match", ["get", "subclass"], ["school", "college", "university", "library", "park"], true, false],
      layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Italic"], "text-size": 11, "text-max-width": 8 },
      paint: { "text-color": QUIET_TEXT, "text-halo-color": "#ffffff", "text-halo-width": 1 } });
    return { sprite: st.sprite, sources: st.sources, layers: layers };
  }
  // Positron added under the data layers by hand, its street names above them.
  function positronBase(map, credit) {
    positron = positron || fetch(BASEMAP.fallback).then(json).then(quiet);
    positron.then(function (st) {
      ready(map, function () {
        if (st.sprite && map.setSprite) map.setSprite(st.sprite);
        var first = firstLayer(map);
        Object.keys(st.sources).forEach(function (k) { if (!map.getSource(k)) map.addSource(k, st.sources[k]); });
        st.layers.forEach(function (l) { map.addLayer(l, l.type === "symbol" ? undefined : first); });
        credit.innerHTML = POSITRON_CREDIT;
        map.fire(new maplibregl.Event("sfbasemap"));
      });
    }).catch(function (e) { if (window.console) console.warn("map: no basemap", e && e.message); });
  }
  function decode(enc) {
    var out = [], x = 0, y = 0, k = 0;
    for (var r = 0; r < enc.n.length; r++) {
      var run = [];
      for (var i = 0; i < enc.n[r]; i++, k += 2) { x += enc.d[k]; y += enc.d[k + 1]; run.push([x / STEP, y / STEP]); }
      out.push(run);
    }
    return out;
  }
  function points(d) {
    var out = [], x = 0, y = 0;
    for (var i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; out.push([x / STEP, y / STEP]); }
    return out;
  }
  // Runs as features: two or more points a line, one point a dot.
  function features(runs, props) {
    return runs.map(function (r) {
      return { type: "Feature", properties: props || {}, geometry: r.length > 1 ? { type: "LineString", coordinates: r } : { type: "Point", coordinates: r[0] } };
    });
  }
  function collection(f) { return { type: "FeatureCollection", features: f }; }
  // A width or radius given in the drawing's own units at the opening view
  // (s0 pixels per unit at zoom z0) that grows as the fourth root of the
  // zoom factor: zoomed in, the map's detail spreads apart rather than
  // swelling, as the SVG maps did (Bryan, 2026-09-28: zoomed in, lines
  // "shouldn't look super fat"). value may be an expression.
  function grow(value, z0, s0) {
    var lo = typeof value === "number" ? value * s0 * 0.5 : ["*", value, s0 * 0.5];
    var hi = typeof value === "number" ? value * s0 * 4 : ["*", value, s0 * 4];
    return ["interpolate", ["exponential", Math.pow(2, 0.25)], ["zoom"], z0 - 4, lo, z0 + 8, hi];
  }
  // The pixels per drawing unit a factor of 2^(zoom - z0) gives at the opening view.
  function growAt(z, z0) { return Math.pow(2, (z - z0) / 4); }
  function supported() { return !!(window.maplibregl && (!maplibregl.supported || maplibregl.supported({ failIfMajorPerformanceCaveat: false }))); }
  function fallback(el, why) {
    el.classList.add("glmap-off");
    el.innerHTML = '<p class="glmap-msg">' + (why || "This map needs a browser with WebGL. The figures beside it read the same without it.") + "</p>";
  }
  // The site's map: the basemap, a + / − / Reset group, visible attribution,
  // and, on a page that scrolls past it, the wheel left to the page unless
  // Ctrl or Cmd is held (a trackpad pinch sends Ctrl), so a reader scrolling
  // past is not caught zooming. On a phone one finger scrolls the page and two
  // move the map.
  //
  // Not on a tool page whose map fills the viewport, whose body element carries
  // data-map-tool (layout.mjs page({ mapTool }), travel-maps.mjs mapPage):
  // there the map is the page, and the
  // wheel zooms it (Bryan, 2026-12-06, on the Street Safety map: "Why doesn't
  // the mouse wheel zoom the map?"). A page may still pass cooperative: true
  // or false, as a scroll story or an embed of a tool does.
  //
  // Not in a frame a board doc draws (the board adds cw-embed=1 to its
  // address). That frame takes no touch until the reader taps "Tap to
  // interact", and it is as tall as its page, so a drag left to the page
  // there scrolls the doc out from under the reader and never moves the map.
  function gated() { return /[?&]cw-embed=1(&|$)/.test(location.search); }
  function toolPage() { var b = document.body; return !!(b && b.hasAttribute && b.hasAttribute("data-map-tool")); }
  function cooperative(opts) {
    if (gated()) return false;
    return typeof opts.cooperative === "boolean" ? opts.cooperative : !toolPage();
  }
  // The "my location" button (Bryan, 2026-12-08, on the comfort map: "can you let me show and zoom in on my current
  // location by tapping a button like in bike map?"): MapLibre's own GeolocateControl, one tap to show the reader's
  // dot and zoom to it, no following. Where the browser can't give a location (a frame that doesn't delegate
  // geolocation, an insecure page, or the reader said no), MapLibre disables the button and titles it "Location not
  // available"; we keep it tappable and say so in one short line over the map instead of a dead button.
  function locate(map, el, corner) {
    if (!maplibregl.GeolocateControl || !navigator.geolocation) return;
    var geo = new maplibregl.GeolocateControl({ trackUserLocation: false, showUserLocation: true, showAccuracyCircle: true,
      fitBoundsOptions: { maxZoom: 16 }, positionOptions: { enableHighAccuracy: true, timeout: 10000 } });
    map.addControl(geo, corner);
    map.sfLocate = geo;
    var msg = null, hide = 0;
    function framed() { try { return gated() || window.top !== window.self; } catch (e) { return true; } }
    function say() {
      if (!msg) { msg = document.createElement("div"); msg.className = "sf-locate-msg"; msg.setAttribute("role", "status"); el.appendChild(msg); }
      msg.textContent = framed() ? "Your location isn't available in this frame. Open the page in its own tab to use it." : "Your location isn't available. Check that this site may use it.";
      msg.hidden = false; clearTimeout(hide); hide = setTimeout(function () { msg.hidden = true; }, 5000);
    }
    geo.on("error", say);
    // A frame whose host doesn't delegate geolocation (allow="geolocation") can't have it, and Chrome logs an error
    // for every attempt, so the button there says so without asking. Browsers without a policy API ask and fail.
    var pp = document.permissionsPolicy || document.featurePolicy, off = false;
    try { off = !!(pp && pp.allowsFeature && !pp.allowsFeature("geolocation")); } catch (e) {}
    var b = el.querySelector(".maplibregl-ctrl-geolocate"), box = b && b.parentNode;
    if (!b) return;
    box.classList.add("sf-locate");
    if (off) b.classList.add("sf-locate-off");
    box.addEventListener("click", function (e) { if (off) { e.stopPropagation(); e.preventDefault(); say(); } }, true);
    // MapLibre disables the button when the browser refuses (the reader said no, or no location at all): keep it
    // tappable so the tap explains.
    var NA = map._getUIString ? map._getUIString("GeolocateControl.LocationNotAvailable") : "Location not available";
    new MutationObserver(function () {
      if (!b.disabled || b.title !== NA) return;
      off = true; b.disabled = false; b.classList.add("sf-locate-off");
    }).observe(b, { attributes: true, attributeFilter: ["title", "disabled"] });
  }
  // Only the full map gets the button (Bryan, 2026-12-08, on a map story: "Current location should not be shown on
  // these maps. Only make that available in the full map and default to off until the user decides they want to see
  // location."). So no button, and so no location, on a map story's frame (?story), in a frame a board doc draws
  // (cw-embed=1), on a page that isn't a tool page, or in a frame other than the board's own app view (cw-frame=1),
  // such as an article's embed. Where it shows, nothing asks for a location until the reader taps it.
  function locates(opts) {
    if (typeof opts.locate === "boolean") return opts.locate;
    if (gated() || !toolPage() || /[?&]story(=|&|$)/.test(location.search)) return false;
    var top = true; try { top = window.top === window.self; } catch (e) { top = false; }
    return top || /[?&]cw-frame=1(&|$)/.test(location.search);
  }
  function create(el, opts) {
    if (!supported()) { fallback(el); return null; }
    // a map with the site's title on it (MAP_CSS .map-title, in the map's box or a wrapper up to two levels up)
    for (var up = el.parentNode, k = 0; up && up.querySelector && k < 3; up = up.parentNode, k++)
      if (up.querySelector(".map-title")) { el.classList.add("sf-titled"); break; }
    // a map that opens on the whole city opens on San Francisco and Treasure Island at 90% of its room (cityFit)
    var opensCity = isCity(opts.bounds), pad0 = opts.padding ? opts.padding() : 0;
    var map = new maplibregl.Map({
      container: el, style: style(), bounds: opensCity ? CITY : opts.bounds,
      fitBoundsOptions: { padding: STORY ? storyPad(el.clientWidth, el.clientHeight) : opensCity ? toolPad(el.clientWidth, el.clientHeight, pad0, {}) : pad0 },
      attributionControl: false, cooperativeGestures: cooperative(opts),
      dragRotate: false, pitchWithRotate: false, touchPitch: false, maxZoom: opts.maxZoom || 18,
      interactive: opts.interactive !== false, fadeDuration: 0,
      // A phone's screen is 3 device pixels to the CSS pixel; the map draws at 2 at most, which still reads sharp and
      // is less than half the pixels to draw each frame (Bryan, 2026-12-05: "every interaction needs to feel smooth").
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    });
    el.sfGL = map; // for a page script or a test that needs the map behind an element
    cityFit(map);
    if (STORY) el.sfFocus = opensCity ? CITY : opts.bounds;   // the region the map opens on, its first fit
    // In a board doc's frame the plain wheel scrolls the doc: the frame is as tall as its page, so a wheel the map
    // took never reached the doc (Bryan, 2026-12-07: "Scroll is a bit broken when I try to scroll inside the map?").
    // Ctrl or Cmd with the wheel, and a trackpad pinch (which sends Ctrl), still zoom. Touch keeps the board's own
    // "Tap to interact" guard, so cooperativeGestures stays off there.
    if (gated() && el.addEventListener) el.addEventListener("wheel", function (e) {
      if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
    }, true);
    map.once("load", function () { map.sfLoaded = true; });
    var drop = map.remove; map.remove = function () { map.sfGone = true; return drop.apply(map, arguments); };
    // The credit line goes in before any other control, so it sits at the very foot.
    var att = document.createElement("div");
    att.className = "maplibregl-ctrl maplibregl-ctrl-attrib sf-gattrib";
    att.innerHTML = '<div class="maplibregl-ctrl-attrib-inner"></div>';
    // the sources of what the map draws, after the base map's own credit (src/data-credits.mjs)
    if (window.sfMapCredit) att.innerHTML += '<div class="sf-data-credit">' + window.sfMapCredit + "</div>";
    map.addControl({ onAdd: function () { return att; }, onRemove: function () { att.remove(); } }, "bottom-right");
    if (GOOGLE) googleBase(map, att.firstChild); else positronBase(map, att.firstChild);
    if (map.touchZoomRotate) map.touchZoomRotate.disableRotation();
    if (map.keyboard) map.keyboard.disableRotation();
    // A map story's frame (?story) takes no gestures at all: the story moves the map, and the reader's finger scrolls
    // the page. Its frame has pointer-events: none, but iPad and iPhone Safari still honour the touch-action: none
    // MapLibre sets on an interactive map's canvas inside the frame, so a one-finger drag over the map went nowhere
    // (Bryan, 2026-12-15, on Part 1.3's story on an iPad: "I tried to scroll with my finger dragging and it went
    // nowhere"). With every handler off, MapLibre leaves the canvas at touch-action: auto.
    if (STORY) ["dragPan", "touchZoomRotate", "touchPitch", "scrollZoom", "doubleClickZoom", "boxZoom", "dragRotate", "keyboard"]
      .forEach(function (h) { if (map[h] && map[h].disable) map[h].disable(); });
    if (opts.interactive !== false) {
      // the location button heads the stack, above + and −, as the bike map's sits above its zoom buttons
      if (locates(opts)) locate(map, el, opts.controls || "top-right");
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), opts.controls || "top-right");
      var home = function () { map.fitBounds(opts.bounds, { padding: opts.padding ? opts.padding() : 0, duration: 400 }); };
      map.addControl({
        onAdd: function () {
          var d = document.createElement("div"); d.className = "maplibregl-ctrl maplibregl-ctrl-group sf-reset";
          d.innerHTML = '<button type="button" aria-label="Show all of San Francisco">Reset</button>';
          // the page's own words for the button, opts.resetLabel: [its text, its label for a screen reader]
          if (opts.resetLabel) { d.firstChild.textContent = opts.resetLabel[0]; d.firstChild.setAttribute("aria-label", opts.resetLabel[1]); }
          d.firstChild.addEventListener("click", function () { home(); if (opts.onReset) opts.onReset(); });
          return d;
        }, onRemove: function () {},
      }, opts.controls || "top-right");
      map.sfHome = home;
    }
    map.on("error", function (e) { if (window.console) console.warn("map:", e && e.error && e.error.message); });
    return map;
  }
  // The first label layer of the basemap, so data draws under the street
  // names and the names stay readable over it.
  function under(map) {
    var ls = map.getStyle().layers || [];
    for (var i = 0; i < ls.length; i++) if (ls[i].type === "symbol") return ls[i].id;
    return undefined;
  }
  // Screen pixels per drawing unit at the opening view, from the bounds
  // that unit was defined against: width units across (west, east).
  function unitPx(map, bounds, widthUnits) {
    var a = map.project([bounds[0][0], (bounds[0][1] + bounds[1][1]) / 2]), b = map.project([bounds[1][0], (bounds[0][1] + bounds[1][1]) / 2]);
    return Math.abs(b.x - a.x) / widthUnits;
  }
  // Rendered features of the given layers near a point, searching outward to
  // about 12 pixels: a thin line is hard to hit with a finger.
  function near(map, pt, layers) {
    for (var r = 3; r <= 12; r += 3) {
      var f = map.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]], { layers: layers });
      if (f.length) return f;
    }
    return [];
  }
  // The screen box of a set of lines, relative to the map's container.
  function screenBox(map, runs) {
    var b = null;
    runs.forEach(function (run) { run.forEach(function (c) {
      var p = map.project(c);
      b = b ? { l: Math.min(b.l, p.x), r: Math.max(b.r, p.x), t: Math.min(b.t, p.y), b: Math.max(b.b, p.y) } : { l: p.x, r: p.x, t: p.y, b: p.y };
    }); });
    return b;
  }
  // The map's view in the page's address, so a shared link opens on the same streets (tool UX rule 18): lat, lng and z
  // in the query string, as the comfort and convenience maps write them. keepView(map, write) opens the map on the
  // view a link names, then calls write() after each move once the map has drawn; the tool's own address writer calls
  // viewTo(q, map) to add the view to its query. A view stays out of the address until the map has moved from its
  // opening frame, so an untouched map's link stays short. The view is read from the address the page opened at,
  // since a tool's own writer may rewrite the query before the map exists.
  var OPENED_AT = location.search;
  function viewFrom(q) {
    var lat = parseFloat(q.get("lat")), lng = parseFloat(q.get("lng")), z = parseFloat(q.get("z"));
    return isFinite(lat) && isFinite(lng) && isFinite(z) ? { center: [lng, lat], zoom: z } : null;
  }
  function viewTo(q, map) {
    ["lat", "lng", "z"].forEach(function (k) { q.delete(k); });
    if (!map || !map.sfMoved) return q;
    var c = map.getCenter();
    q.set("lat", c.lat.toFixed(5)); q.set("lng", c.lng.toFixed(5)); q.set("z", map.getZoom().toFixed(2));
    return q;
  }
  function keepView(map, write) {
    if (!map) return null;
    var v = viewFrom(new URLSearchParams(OPENED_AT));
    if (v) { map.sfMoved = true; map.jumpTo(v); }
    map.once("idle", function () {
      if (v) write();
      map.on("moveend", function () { map.sfMoved = true; write(); });
    });
    return v;
  }
  // San Francisco with Treasure Island and without the Farallones: what a citywide view frames, so the city fills the
  // room it has (Bryan, 2026-12-14, on the injury map story: "zoom in a lot more so that SF + Treasure Island take up
  // most of the available screen space on whatever device you're using (mobile, laptop, or desktop)").
  var CITY = [[-122.515, 37.705], [-122.355, 37.835]];
  // The story fit, the one rule every story map's camera follows (Bryan, 2026-12-14: "Please have all maps depend on a
  // component that zooms the region in focus to fill the screen as much as possible, and it's okay to be behind the
  // text boxes", and "you don't need to leave room for the text box"). In a story frame (?story in its address) every
  // fit, citywide or of a district, a school's trips or any other focus, frames its region at 90% of the whole frame,
  // across or down, whichever binds: 5% of the frame on each side, with no room kept for the words, a key or a chart.
  // cityPad, focusPad, fillPad and every fitBounds or cameraForBounds on a map made by create() give that padding,
  // less the map's own; a fit with { sfExact: true } is left as asked, and a camera set by zoom (the comfort story's
  // corner at zoom 17) is the step's own close-up. The map element's sfFocus is the region last fitted, for the tests.
  var STORY = /[?&]story(=|&|$)/.test(location.search);
  function storyPad(W, H, mp) {
    mp = mp || {};
    var x = Math.round(0.05 * W), y = Math.round(0.05 * H);
    return { top: Math.max(0, y - (mp.top || 0)), right: Math.max(0, x - (mp.right || 0)), bottom: Math.max(0, y - (mp.bottom || 0)), left: Math.max(0, x - (mp.left || 0)) };
  }
  // in a story, a fit is citywide only when its box takes in most of the city (a district's flows across half of it
  // stay a district's flows)
  function storyCity(b) {
    if (!isCity(b)) return false;
    if (b.toArray) b = b.toArray();
    var w = b.length === 4 ? b[2] - b[0] : Math.abs(b[1][0] - b[0][0]), h = b.length === 4 ? b[3] - b[1] : Math.abs(b[1][1] - b[0][1]);
    return w >= 0.13 && h >= 0.1;
  }
  // The camera padding for a citywide view. words: the room a story's words box takes; all: that and the room the
  // frame's own key or chart takes. The city's box fills 90% of the room left, across or down, whichever binds (Bryan,
  // 2026-12-14, on Part 1.3: "Please have SF + Treasure Island take up 90% of available space vertically and
  // horizontally (whatever fits)"). The room left is measured from the words' box itself: a side of the words padding
  // wider than 15% of the frame is the box, less the 30 px the story keeps between them (flow-story.mjs, pad()), and its
  // narrower sides are margins, which the 10% left over replaces. On a wide frame a key, chart or button pinned in a
  // corner may sit over the city's edge, and where the city has room to spare along one side it moves away from them as
  // far as that spare room goes, never closer to the words than their padding. On a phone (760 px or narrower) nothing
  // may cover the city (docs/product/tool-ux-guidelines.md, Fail Checks), so the room left there is also clear of the
  // key, chart and button across the frame's top.
  // Either way each pair of sides leaves the map 120 px, or MapLibre has no room to fit the view.
  function cityPad(map, words, all) {
    var c = map.getContainer();
    return cityPadAt(c.clientWidth, c.clientHeight, words, all, 30);
  }
  // cityPad for a W x H map; gap: what the words padding keeps between the map's room and the words' box
  // focusPad: the same for any focus area, box [[w, s], [e, n]] (a district, a neighborhood)
  function focusPad(map, box, words, all) {
    var c = map.getContainer();
    return cityPadAt(c.clientWidth, c.clientHeight, words, all, 30, box);
  }
  function cityPadAt(W, H, words, all, gap, box) {
    if (STORY) return storyPad(W, H);
    box = box || CITY;
    var fit = function (p) {
      var o = {}, two = function (a, b, room) {
        a = isFinite(p[a]) ? Math.max(0, p[a]) : 0; b = isFinite(p[b]) ? Math.max(0, p[b]) : 0;
        var f = a + b > room ? Math.max(0, room) / (a + b) : 1; return [Math.floor(a * f), Math.floor(b * f)];
      };
      var v = two("top", "bottom", H - 120), u = two("left", "right", W - 120);
      return { top: v[0], right: u[1], bottom: v[1], left: u[0] };
    };
    var y = function (lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); };
    var bw = (box[1][0] - box[0][0]) * Math.PI / 180, bh = y(box[1][1]) - y(box[0][1]);
    var a = fit(words || {}), b = fit(all || words || {}), phone = W <= 760, r = {};
    var box = function (k, D) { return a[k] > 0.15 * D ? Math.max(0, a[k] - gap) : 0; };
    r.left = box("left", W); r.right = box("right", W);
    r.top = phone ? b.top : box("top", H); r.bottom = phone ? b.bottom : box("bottom", H);
    var fw = W - r.left - r.right, fh = H - r.top - r.bottom, k = 0.9 * Math.min(fw / bw, fh / bh);
    var cw = Math.floor(k * bw), ch = Math.floor(k * bh), out = {};
    // along each axis the spare room is split evenly, then moved off a side the key or chart takes as far as the other
    // side keeps 12 px (or half the spare room, if that is less) from the words
    [["left", "right", fw - cw], ["top", "bottom", fh - ch]].forEach(function (x) {
      var s = x[2], e1 = s / 2, e2 = s / 2, min = Math.min(12, s / 2);
      var k1 = Math.max(min, Math.min(s, b[x[0]] - r[x[0]])), k2 = Math.max(min, Math.min(s, b[x[1]] - r[x[1]])), d;
      if (e2 < k2) { d = Math.min(k2 - e2, Math.max(0, e1 - k1)); e1 -= d; e2 += d; }
      if (e1 < k1) { d = Math.min(k1 - e1, Math.max(0, e2 - k2)); e2 -= d; e1 += d; }
      out[x[0]] = Math.floor(r[x[0]] + e1); out[x[1]] = Math.floor(r[x[1]] + e2);
    });
    return out;
  }
  // The padding that makes whatever a fit frames fill 90% of the room a padding leaves, across or down, whichever
  // binds: 5% of that room more on each side (the same rule as cityPad, for a district, a school's trips or any other
  // focus area). p: a number or { top, right, bottom, left }; the map's own padding counts as taken.
  function fillPad(map, p) {
    var c = map.getContainer();
    if (STORY) return storyPad(c.clientWidth, c.clientHeight, map.getPadding ? map.getPadding() : {});
    return growPad(c.clientWidth, c.clientHeight, p, map.getPadding ? map.getPadding() : {});
  }
  function growPad(W, H, p, mp) {
    var q = typeof p === "number" ? { top: p, right: p, bottom: p, left: p } : p || {};
    var g = function (k) { return Math.max(0, +q[k] || 0); };
    var fw = W - g("left") - g("right") - (mp.left || 0) - (mp.right || 0), fh = H - g("top") - g("bottom") - (mp.top || 0) - (mp.bottom || 0);
    var dx = Math.max(0, Math.floor(0.05 * fw)), dy = Math.max(0, Math.floor(0.05 * fh));
    return { top: g("top") + dy, right: g("right") + dx, bottom: g("bottom") + dy, left: g("left") + dx };
  }
  // Bounds that take in the whole city: a box at least 0.1 degrees across and 0.08 high, with the city's middle inside
  // it and no wider than the Bay's. Every map's fit to such a box frames San Francisco and Treasure Island instead, at
  // 90% of its room (Bryan, 2026-12-14: "please do this for all other city level maps. Map needs to be zoomed in so the
  // focus area (in this case all of SF) should take up 90% of the width or height, whichever comes first so that the
  // whole city is visible, but also it's as zoomed in as possible while achieving that"). A fit to sfMap.CITY itself
  // has had its padding made by cityPad or fillPad already, and a fit with { sfExact: true } is left as asked.
  function isCity(b) {
    if (!b) return false;
    if (b.toArray) b = b.toArray();
    var w, s, e, n;
    if (b.length === 4 && typeof b[0] === "number") { w = b[0]; s = b[1]; e = b[2]; n = b[3]; }
    else if (b.length === 2 && b[0] && b[1]) { w = Math.min(b[0][0], b[1][0]); e = Math.max(b[0][0], b[1][0]); s = Math.min(b[0][1], b[1][1]); n = Math.max(b[0][1], b[1][1]); }
    else return false;
    return e - w >= 0.1 && n - s >= 0.08 && e - w <= 0.8 && n - s <= 0.6 && w < -122.44 && e > -122.44 && s < 37.76 && n > 37.76;
  }
  // A tool's citywide fit: its padding read as cityPad reads a story's, a side wider than 15% of the map as a panel
  // and a narrower one as a margin (on a phone, its top and foot always count), with the map's own padding taken out
  // again, since MapLibre adds it to the fit's.
  function toolPad(W, H, p, mp) {
    var q = typeof p === "number" ? { top: p, right: p, bottom: p, left: p } : p || {}, all = {}, out;
    mp = mp || {};
    ["top", "right", "bottom", "left"].forEach(function (k) { all[k] = Math.max(0, +q[k] || 0) + (mp[k] || 0); });
    out = cityPadAt(W, H, all, all, 0);
    ["top", "right", "bottom", "left"].forEach(function (k) { out[k] = Math.max(0, out[k] - (mp[k] || 0)); });
    return out;
  }
  function cityFit(map) {
    ["fitBounds", "cameraForBounds"].forEach(function (k) {
      var own = map[k];
      map[k] = function (b, o) {
        var c = map.getContainer();
        if (STORY && !(o && o.sfExact)) {
          if (b !== CITY && storyCity(b)) b = CITY;
          o = Object.assign({}, o, { padding: storyPad(c.clientWidth, c.clientHeight, map.getPadding()) });
          var fb = b && b.toArray ? b.toArray() : b;
          if (k === "fitBounds") c.sfFocus = fb;
          else { var a0 = [].slice.call(arguments); a0[0] = b; a0[1] = o; var cam = own.apply(map, a0); map.sfCam = cam ? { cam: cam, b: fb } : null; return cam; }
        } else if (b !== CITY && !(o && o.sfExact) && isCity(b)) { b = CITY; o = Object.assign({}, o, { padding: toolPad(c.clientWidth, c.clientHeight, o && o.padding, map.getPadding()) }); }
        var a = [].slice.call(arguments); a[0] = b; a[1] = o;
        fitting++;
        try { return own.apply(map, a); } finally { fitting--; }
      };
    });
    // a camera a story sets by its zoom is its own close-up: no fitted region to hold to the rule
    var fitting = 0;
    if (STORY) ["jumpTo", "easeTo", "flyTo"].forEach(function (k) {
      var own = map[k];
      map[k] = function (o) {
        // a flight to the camera a story fit worked out (cameraForBounds, then flyTo) frames that fit's region
        if (!fitting && o && o.zoom != null) {
          var lc = map.sfCam, ce = o.center && (o.center.lng != null ? [o.center.lng, o.center.lat] : o.center), cc = lc && lc.cam.center;
          map.getContainer().sfFocus = lc && ce && cc && Math.abs(lc.cam.zoom - o.zoom) < 1e-6 && Math.abs(cc.lng - ce[0]) < 1e-9 && Math.abs(cc.lat - ce[1]) < 1e-9 ? lc.b : null;
        }
        return own.apply(map, arguments);
      };
    });
  }
  window.sfMap = { create: create, fillPad: fillPad, focusPad: focusPad, isCity: isCity, viewFrom: viewFrom, viewTo: viewTo, keepView: keepView, decode: decode, points: points, features: features, collection: collection, grow: grow, growAt: growAt,
    token: token, under: under, unitPx: unitPx, near: near, screenBox: screenBox, fallback: fallback, CITY: CITY, cityPad: cityPad, STORY: STORY, storyPad: storyPad };
  // A page-layout tool's title on its map (MAP_CSS .map-title with data-site-share): the h1 and the masthead's Share
  // go in one row, and the page's "Data updated" line, set right after the h1, follows it.
  function titleShare() {
    var box = document.querySelector(".map-title[data-site-share]"), h1 = box && box.querySelector("h1");
    if (!h1 || h1.parentNode.classList.contains("map-title-row")) return;
    var row = document.createElement("div"), sw = document.querySelector(".masthead .share-wrap");
    row.className = "map-title-row"; box.insertBefore(row, h1); row.appendChild(h1); if (sw) row.appendChild(sw);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", titleShare); else titleShare();
})();`;

/** The site's map controls and messages, over MapLibre's own stylesheet. */
export const MAP_CSS = `<style>
.glmap { position: relative; background: var(--raised); border-radius: 4px; overflow: hidden; }
.glmap .maplibregl-ctrl-group button { width: 32px; height: 32px; }
/* Reset is as wide as its word on every site map, .glmap or not (a narrower button clips it at the map's edge). */
.maplibregl-ctrl-group.sf-reset button, .glmap .sf-reset button { width: auto; padding: 0 9px; font: inherit; font-size: 0.85rem; font-weight: 600; color: var(--ink); }
.glmap .maplibregl-ctrl-attrib { font-size: 0.68rem; }
/* The "my location" line, shown for five seconds when the browser can't give a location (sfMap locate()). */
.sf-locate-msg { position: absolute; z-index: 4; left: 50%; bottom: 34px; transform: translateX(-50%); max-width: min(320px, calc(100% - 24px)); padding: 6px 10px; border-radius: 4px; background: rgba(255,255,255,0.95); box-shadow: 0 1px 4px rgba(0,0,0,0.25); font-size: 0.85rem; line-height: 1.3; color: var(--ink, #1d232b); text-align: center; pointer-events: none; }
.sf-locate-msg[hidden] { display: none; }
.maplibregl-ctrl button.sf-locate-off .maplibregl-ctrl-icon { opacity: 0.45; }
.glmap .maplibregl-cooperative-gesture-screen { font-size: 0.95rem; }
/* Phones: the + / − / Reset buttons in one small row, as the SVG maps had
   them, and the attribution on one short line, so both cover less map. */
@media (max-width: 700px) {
  .glmap .maplibregl-ctrl-top-right, .glmap .maplibregl-ctrl-bottom-right { display: flex; flex-direction: row-reverse; align-items: flex-end; }
  .glmap .maplibregl-ctrl-top-right { align-items: flex-start; }
  .glmap .maplibregl-ctrl-top-right .maplibregl-ctrl, .glmap .maplibregl-ctrl-bottom-right .maplibregl-ctrl-group { margin: 6px 6px 0 0; }
  .glmap .maplibregl-ctrl-group { display: flex; }
  .glmap .maplibregl-ctrl-group button { width: 28px; height: 28px; }
  .glmap .sf-reset button { width: auto; }
  .glmap .maplibregl-ctrl-group button + button { border-top: 0; border-left: 1px solid #ddd; }
  .glmap .maplibregl-ctrl-attrib { font-size: 0.58rem; }
  .glmap .maplibregl-ctrl-bottom-right .maplibregl-ctrl-attrib { margin: 0; }
}
/* Google's terms: the logo 16 to 19 px tall, with 10 px clear on the left,
   right and top and 5 px below, and the credit line in full. Both sit above
   anything a page lays over its map. */
.glmap .maplibregl-ctrl-bottom-left, .glmap .maplibregl-ctrl-bottom-right { z-index: 3; }
.glmap .sf-glogo { margin: 10px 10px 5px 10px !important; line-height: 0; pointer-events: none; }
${CREDIT_CSS}
.glmap .sf-glogo img { height: 18px; width: auto; display: block; }
/* A full-screen map tool's title, set on the map itself (Bryan, 2026-12-06: "move the 'Walking and Biking Comfort
   Map' to the top of the map -- make that standard for all maps to put the title bigger and in the map itself"): the
   h1 large with a white halo and no card, a line or two of subtitle under it, and Share in the map's top right
   corner (Bryan, same day: "move it to top right and move reset and +- controls to bottom right on desktop"), so the
   map's zoom and Reset buttons go to its bottom right (create() marks a map with a title sf-titled). The page places the
   .map-title box over its map (position it inside the map's positioned wrapper); drags pass through it except on
   Share and the label. Markup: mapTitle() below, or the same classes in a generator's template. */
.map-title { position: absolute; z-index: 3; top: 10px; left: 10px; right: 10px; pointer-events: none; color: var(--ink, #1d232b); }
.map-title-row { display: flex; flex-wrap: nowrap; align-items: flex-start; gap: 12px; }
.map-title-row > h1 { flex: 1 1 auto; min-width: 0; }
.map-title-row > .map-share, .map-title-row > .share-wrap { flex: none; margin-left: auto; }
/* the zoom and Reset buttons, at the bottom right above the credit line */
.sf-titled .maplibregl-ctrl-top-right { top: auto; bottom: 22px; }
/* Two rows, one 6 px gap: the h1 with its Early preview label, a small quiet pill on the same baseline; then one
   smaller grey line, the data date. A hint line has no place here. */
.map-title h1 { font: 700 26px/1.15 Archivo, system-ui, sans-serif; margin: 0; }
.map-title h1, .map-title p { text-shadow: 0 0 2px #fff, 0 0 3px #fff, 0 0 5px #fff, 0 0 8px #fff, 0 0 12px rgba(255,255,255,0.9); }
.map-title h1 .early-preview { vertical-align: baseline; margin-left: 10px; font-size: 11px; font-weight: 500; line-height: 1.5; padding: 0 7px; background: rgba(255,255,255,0.85); text-shadow: none; }
.map-title p { margin: 6px 0 0; font-size: 13px; line-height: 1.3; color: var(--muted, #59626f); }
.map-title .map-hint { display: none; }
.map-title .early-preview, .map-title button, .map-title a, .map-title .share-wrap { pointer-events: auto; }
.map-title .share-wrap { position: relative; display: flex; gap: 8px; }
/* The open Share popover is inside the title, so while it's open the title rises over the map's boxes (z-index 5 at
   most) and stays under a popup the reader opened on the map (7). */
.map-title:has(.share-pop:not([hidden])) { z-index: 6; }
.map-share { font: inherit; font-size: 13px; font-weight: 600; padding: 6px 12px; border: 1px solid var(--grey-dark, #4a4f57); border-radius: 6px; background: var(--paper, #fff); color: var(--ink, #1d232b); cursor: pointer; }
.map-share:focus-visible { outline: 3px solid var(--seq-3, #2f7d76); outline-offset: 2px; }
@media (max-width: 760px) {
  .map-title { top: 8px; left: 8px; right: 8px; }
  .map-title h1 { font-size: 20px; }
  .map-title h1 .early-preview { margin-left: 6px; }
  .map-title .map-share { padding: 3px 10px; font-size: 12px; }
  .map-title p { font-size: 12px; margin-top: 4px; }
}
.glmap-off { display: flex; align-items: center; justify-content: center; }
.glmap-msg { margin: 0; padding: 16px; max-width: 32em; text-align: center; color: var(--muted); font-size: 0.9rem; }
</style>`;

/**
 * A full-screen map tool's title over its map (MAP_CSS .map-title): the h1 (its HTML, label included), Share beside it
 * (`share`: the button's id, or "" for none) and each subtitle line (HTML; a line with `hint` true goes on a phone).
 */
export function mapTitle({ h1, share = "share", lines = [], attrs = "" }) {
  const p = lines.map((l) => (typeof l === "string" ? `<p>${l}</p>` : `<p class="${l.hint ? "map-hint" : ""}"${l.id ? ` id="${l.id}"` : ""}>${l.html}</p>`)).join("");
  return `<div class="map-title"${attrs}><div class="map-title-row"><h1>${h1}</h1>${share ? `<button type="button" class="map-share" id="${share}">Share</button>` : ""}</div>${p}</div>`;
}

/** The library, its stylesheet, the site's map styles and window.sfMap. Once per page, before any map script. */
export const MAP_HEAD = `<link rel="stylesheet" href="${CDN}/maplibre-gl.css" integrity="${CSS_SRI}" crossorigin="anonymous">
${MAP_CSS}
<script src="${CDN}/maplibre-gl.js" integrity="${JS_SRI}" crossorigin="anonymous"></script>
<script>${BROWSER}</script>`;
