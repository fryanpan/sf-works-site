// Street Roles Map: every San Francisco street gets one job (through traffic, local trips or bikes), its bike
// traffic stress today and with those roles and the Biking and Rolling Plan network built, one stat row (SF
// residents' short commutes connected on streets most adults will bike, today and with the network), and how many
// residents would be comfortable walking or biking to daily places, today and with the network (lib/comfort.py, the
// comfort score How Residents Travel uses, on its trips: tools/street-roles/street-roles.py comfort).
//
// Bryan, on the preview, 2026-11-28: "we should be assessing traffic stress metrics somehow to summarize impact on
// pedestrians on common trips and bikers", so the trip table. And "Where are these walking-specific streets? Local
// streets become more safe for biking and walking": stairways and paths (170 blocks, 7 miles) draw as local
// streets, with no legend entry of their own, and aren't ridden.
//
// Bryan, approving v0 on 2026-11-27: "v0 is a citywide map of roles and LTS, plus one stat row: short commute
// trips connected at LTS 2 today and with the network." And by voice: "Build both and let me edit which streets
// get picked for local vs through traffic. Ideally don't pick BRP network segments for through traffic unless
// there's a separated bikeway in the plans." So a tap on a street opens its card with its role, the rule's reason
// and buttons to make it through or local; the change recounts the stat row in the browser with the same rules
// tools/street-roles/street-roles.py builds the defaults with (site/src/street-roles.mjs, model()). Changes live
// in the address (?t=&l=&b=, CNNs in base 36) and in localStorage, and one Undo My Changes button clears them.
//
// Not listed in the site's directory (no `listing` export): the tool's name isn't settled.
//
// Bryan, 2026-12-28, on the City's maps of through streets: "show each layer as its own map. Only compare with our map
// if we toggle". So a list picks our roles, which the page opens on, or one of five official maps, drawn alone; the
// Compare with ours switch, off until turned on, draws through on both, only on theirs and only on ours, against the
// roles as the reader has them (site/src/street-roles.mjs official()).
//
// Controls left, map middle, figures right, on one 1366x768 screen (tool UX rule 6). A card about the tapped
// street sits beside it on the map, never over it (rule 21), and under the map on a phone.

import fs from "node:fs";
import nodePath from "node:path";
import { page, EARLY_PREVIEW } from "../layout.mjs";
import { MAP_HEAD, inlineJson } from "../maplibre.mjs";
import { WA_HEAD, INFO_ICON_CSS, infoButton, infoPopover } from "../info-icon.mjs";
import { DATA_UPDATED, OFFICIAL, OFFICIAL_FILE, OFFICIAL_COLOURS, COMPARE_COLOURS, SUMMARY, COMFORT, STREETS_FILE, COMMUTES_FILE, COMFORT_FILE, ROLE_COLOURS, ROLE_LABELS, STRESS_BANDS, SOURCES, sig2, MODEL_SRC } from "../street-roles.mjs";

export const path = "/transportation/street-roles";
export const file = "transportation/street-roles/index.html";
const ABOUT = `${path}/about`;
const STREETS_PATH = `${path}/streets.json`;
const COMMUTES_PATH = `${path}/commutes.json`;
const COMFORT_PATH = `${path}/comfort.json`;
const OFFICIAL_PATH = `${path}/official-sources.json`;
const ROOT = nodePath.resolve(import.meta.dirname, "..", "..", "..");

export const dataUpdated = DATA_UPDATED;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = (n, d) => `${Math.round((100 * n) / d)}%`;
const share = (x) => `${Math.round(100 * x)}%`;
const Q0 = COMFORT.figures, NK = COMFORT.kinds.length, RES = COMFORT.residents;
// Expected residents comfortable, on average over the kinds of daily place, and their share of all residents.
const avg = (x) => x / NK;
const S0 = SUMMARY;
const VIEWS = [["roles", "Street roles"], ["today", "How bikeable today"], ["network", "How bikeable with our network"]];

const CSS = `<style>
.sr { width: min(1320px, 100vw - 32px); margin-left: calc(50% - min(660px, 50vw - 16px)); }
/* The title sits on the map, Share beside it (maplibre.mjs MAP_CSS .map-title, the site's standard for a map tool). */

.sr-lede { margin: 0; font-size: 0.86rem; line-height: 1.35; }
.sr { display: grid; grid-template-columns: 210px minmax(0, 1fr) 280px; gap: 16px; height: max(520px, calc(100dvh - 120px)); }
.sr h2 { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin: 0 0 5px; font-weight: 600; font-family: inherit; }
.sr-ctl { display: flex; flex-direction: column; gap: 16px; min-height: 0; }
.sr-views { display: flex; flex-direction: column; gap: 3px; }
.sr-opt { font: inherit; font-size: 0.86rem; text-align: left; border: 1px solid var(--rule); background: var(--paper); color: var(--ink); border-radius: 6px; padding: 4px 9px; cursor: pointer; line-height: 1.3; }
.sr-opt:hover:not(:disabled):not([aria-pressed="true"]) { background: var(--raised); }
.sr-opt[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: #fff; font-weight: 600; }
.sr-opt:disabled { color: var(--grey-light); cursor: default; }
.sr-opt:focus-visible { outline: 2px solid var(--seq-3); outline-offset: 2px; }
.sr-edits p { margin: 0 0 6px; font-size: 0.84rem; line-height: 1.35; min-height: 1.35em; }
.sr-stage { position: relative; min-height: 0; height: 100%; }
.sr-map { height: 100%; }
.sr-out { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.sr-q { margin: 0; font-size: 0.92rem; font-weight: 600; line-height: 1.3; }
.sr-stats { display: grid; grid-template-columns: 1fr; gap: 6px; }
.sr-stat { border: 1px solid var(--rule); border-radius: 8px; padding: 6px 10px 7px; }
.sr-stat.lead { border-color: var(--ink); }
.sr-stat .when { display: block; font-size: 0.76rem; color: var(--muted); }
.sr-stat .big { font-family: Archivo, sans-serif; font-weight: 700; font-size: 1.9rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
.sr-stat[data-card=today] .big { font-size: 1.3rem; }
.sr-stat .pct { margin-left: 6px; }
.sr-stat .pct { font-size: 0.84rem; color: var(--muted); }
.sr-trips { font-size: 0.84rem; }
.sr-trips p { margin: 0 0 4px; font-weight: 600; line-height: 1.3; }
.sr-trips table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.sr-trips th, .sr-trips td { padding: 2px 0 2px 6px; text-align: right; font-weight: 400; text-transform: none; letter-spacing: normal; font-size: 0.84rem; }
.sr-trips tbody th { white-space: nowrap; }
.sr-trips th[scope=row] { text-align: left; }
.sr-trips thead th { font-size: 0.76rem; color: var(--muted); }
.sr-trips th[scope=row] { padding-left: 0; }
.sr-trips td.net { font-weight: 700; }
.sr-trips td .p { display: block; font-size: 0.72rem; color: var(--muted); font-weight: 400; }
.sr-trips td.to { width: 1.4em; text-align: center; color: var(--muted); }
/* The list and the switch keep their height until Web Awesome draws them, and the switch keeps its place while our own
   map shows, so nothing under them moves. */
.sr-off { min-height: 86px; }
.sr-off wa-select { width: 100%; }
.sr-off wa-select:not(:defined) { visibility: hidden; display: block; height: 34px; overflow: hidden; }
.sr-off wa-switch { display: block; margin-top: 8px; font-size: 0.86rem; }
.sr-off wa-switch::part(switch) { display: flex; width: 100%; }
.sr-off wa-switch:not(:defined) { visibility: hidden; }
.sr-off.ours wa-switch { visibility: hidden; }
.sr-key b { margin-left: auto; font-weight: 400; font-variant-numeric: tabular-nums; }
.sr-card .sr-says { list-style: none; margin: 0 0 6px; padding: 0; }
.sr-card .sr-says li { display: flex; justify-content: space-between; gap: 8px; }
.sr-card .sr-says span:last-child { text-align: right; }
${INFO_ICON_CSS}
.sr-key { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; font-size: 0.84rem; }
.sr-key li { display: flex; align-items: center; gap: 7px; }
.sr-key i { width: 18px; height: 4px; border-radius: 2px; flex: none; }
.sr-key li.mine i { height: 8px; background: transparent; border: 2px solid var(--ink); border-radius: 3px; }
.sr-asof { margin: auto 0 0; font-size: 0.76rem; color: var(--muted); line-height: 1.35; }
.sr-card { position: absolute; z-index: 4; width: 270px; background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.15); padding: 9px 12px 10px; font-size: 0.83rem; line-height: 1.4; }
.sr-card h3 { font-size: 0.95rem; margin: 0 22px 2px 0; }
.sr-card p { margin: 0 0 6px; }
.sr-card .sr-x { position: absolute; top: 4px; right: 6px; border: 0; background: none; font-size: 1.1rem; line-height: 1; cursor: pointer; color: var(--muted); padding: 2px 4px; }
.sr-card .sr-why { color: var(--muted); }
.sr-card .sr-pick { display: flex; gap: 4px; margin-top: 4px; }
.sr-card .sr-pick .sr-opt { flex: 1; text-align: center; padding: 4px 6px; }
.sr-stat.busy .big, .sr-stat.busy .pct { opacity: 0.35; }
.sr-card .sr-effect { margin: 6px 0 0; }
/* room for three lines, the longest result, so the card keeps its size when the count lands */
.sr-card .sr-result { margin: 6px 0 0; min-height: 4.2em; font-weight: 600; }
@keyframes sr-pulse { from { background-color: #dce6f7; } to { background-color: transparent; } }
.sr-pulse { animation: sr-pulse 1.2s ease-out; }
@media (prefers-reduced-motion: reduce) { .sr-pulse { animation: none; outline: 2px solid var(--seq-3); } }
@media (max-width: 760px) {
  .sr-title { right: 8px; }
  /* the map's buttons go to its bottom right, clear of the title */
  .sr-stage .maplibregl-ctrl-top-right { top: auto; bottom: 22px; }
  .sr { grid-template-columns: minmax(0, 1fr); height: auto; gap: 10px; }
  .sr-ctl { gap: 8px; }
  .sr-ctl h2 { display: none; }
  .sr-views { flex-direction: row; flex-wrap: wrap; gap: 4px; }
  .sr-views .sr-opt { font-size: 0.78rem; padding: 3px 9px; min-height: 44px; }
  .sr-edits { display: flex; align-items: center; gap: 8px; }
  .sr-edits p { margin: 0; font-size: 0.78rem; flex: 1; }
  /* 44 px to tap: the (i) through its own box, which the heading's row is tall enough to hold, and the switch */
  .sr-ctl .sr-off h2 { display: flex; align-items: center; min-height: 44px; margin: 0; }
  .sr-off .ii { position: relative; }
  .sr-off .ii::after { content: ""; position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; transform: translate(-50%, -50%); }
  .sr-off wa-switch { margin-top: 0; }
  .sr-off wa-switch::part(switch) { min-height: 44px; }
  .sr-key b { margin-left: 0; }
  .sr-stage { height: auto; order: 0; }
  .sr-map { height: 58vh; }
  .sr-ctl { order: 1; }
  .sr-out { display: contents; }
  .sr-out > * { order: 2; }
  .sr-asof { display: none; }
  .sr-card { position: relative; width: auto; box-shadow: none; margin-top: 8px; }   /* relative, so its close button sits in it */
  .sr-card h3 { margin-right: 40px; }
  .sr-card .sr-x { top: 0; right: 0; width: 44px; height: 44px; }
  /* the key goes right under the map, with room for its longest version, so the controls below it stay put */
  .sr-key { flex-direction: row; flex-wrap: wrap; align-content: flex-start; gap: 2px 12px; font-size: 0.78rem; min-height: 44px; }
  .sr-out > .sr-key { order: 0; }
  .sr-stat .big { font-size: 1.5rem; }
}
</style>`;

const viewBtn = ([k, l]) => `<button type="button" class="sr-opt" data-view="${k}" aria-pressed="${k === "roles"}">${esc(l)}</button>`;
const roleKey = Object.keys(ROLE_LABELS).filter((r) => r !== "walk").map((r) => `<li><i style="background:${ROLE_COLOURS[r]}"></i>${ROLE_LABELS[r]}</li>`).join("");

const CONFIG = {
  colours: ROLE_COLOURS, labels: ROLE_LABELS, bands: STRESS_BANDS, total: S0.commuters_in_window,
  own: OFFICIAL_COLOURS, compare: COMPARE_COLOURS, official: OFFICIAL.map((o) => ({ id: o.id, name: o.name, classes: o.classes })),
  today: S0.connected_today, network: S0.connected_network, views: VIEWS.map((v) => v[0]), kinds: NK, residents: RES,
};

const SCRIPT = `<script type="application/json" id="sr-config">${inlineJson(CONFIG)}</script>
<script>
(function () {
  var C = JSON.parse(document.getElementById("sr-config").textContent);
  var M = ${MODEL_SRC};
  var root = document.querySelector("[data-sr]"), el = document.getElementById("sr-map"), stage = root.querySelector(".sr-stage");
  var card = root.querySelector(".sr-card"), narrow = window.matchMedia("(max-width: 760px)");
  var $ = function (s) { return root.querySelector(s); }, $$ = function (s) { return Array.prototype.slice.call(root.querySelectorAll(s)); };
  var title0 = root.querySelector(".sr-title h1").firstChild, TITLE = title0.nodeValue;   // the title's words, before its tag
  var KEY = "sfworks.street-roles.edits";
  var S = null, Cm = null, Q = null, model = null, modelP = null, map = null, runs = null, nodeBlocks = null, net = null, count = C.network, sel = [], comf = { bike: 0, walk: 0 };
  var O = null, officialP = null, official = null, ready = false, counting = false, layerKey = null, layerNow = null;
  var st = { view: "roles", edits: {}, map: "", cmp: false };   // map: the official map showing, or ours; cmp: compared with ours
  if (!narrow.matches) {
    var top = root.getBoundingClientRect().top + window.scrollY;
    root.style.height = Math.max(520, window.innerHeight - top - 10) + "px";
  }
  function sig2(n) { if (!n) return "0"; var p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(n))) - 1)); return (Math.round(n / p) * p).toLocaleString("en-US"); }
  function pct(n) { return Math.round(100 * n / C.total) + "%"; }
  // "09TH ST" as "9th St", "MARTIN LUTHER KING JR DR" as "Martin Luther King Jr Dr".
  function title(s) { return String(s || "").toLowerCase().replace(/(^|[ \\-\\/(])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }).replace(/^0(?=\\d)/, ""); }
  function h(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
  // ---- state: the view and the changed blocks, in the address and in localStorage ----
  var ROLE_Q = { t: "through", l: "local", b: "bike" };
  function parseEdits(q) {
    var e = {};
    Object.keys(ROLE_Q).forEach(function (k) {
      (q.get(k) || "").split(".").forEach(function (s) { if (s) e[parseInt(s, 36)] = ROLE_Q[k]; });
    });
    return e;
  }
  function editQuery() {
    var q = new URLSearchParams();
    Object.keys(ROLE_Q).forEach(function (k) {
      var ids = Object.keys(st.edits).filter(function (c) { return st.edits[c] === ROLE_Q[k]; }).map(Number).sort(function (a, b) { return a - b; });
      if (ids.length) q.set(k, ids.map(function (c) { return c.toString(36); }).join("."));
    });
    return q;
  }
  (function fromUrl() {
    var q = new URLSearchParams(location.search);
    if (C.views.indexOf(q.get("view")) >= 0) st.view = q.get("view");
    if (C.official.some(function (o) { return o.id === q.get("map"); })) { st.map = q.get("map"); st.cmp = q.get("compare") === "1"; }
    var e = parseEdits(q);
    if (!Object.keys(e).length) { try { e = parseEdits(new URLSearchParams(localStorage.getItem(KEY) || "")); } catch (x) { e = {}; } }
    st.edits = e;
  })();
  function setUrl() {
    var q = editQuery(), s = q.toString();
    try { if (s) localStorage.setItem(KEY, s); else localStorage.removeItem(KEY); } catch (x) {}
    if (st.view !== "roles") q.set("view", st.view);
    if (st.map) { q.set("map", st.map); if (st.cmp) q.set("compare", "1"); }
    if (sel.length && S) q.set("sel", S.blocks.cnn[sel[0]]);   // the street whose card is open
    sfMap.viewTo(q, map);
    s = q.toString() ? "?" + q.toString() : "";
    history.replaceState(null, "", location.pathname + s + location.hash);
    window.dispatchEvent(new CustomEvent("sfworks:state", { detail: s }));
  }
  // ---- the model ----
  var cnnIx = null;
  function roleOf(i) { var e = st.edits[S.blocks.cnn[i]]; return e || S.roles[S.blocks.role[i]]; }
  function band(s) { return s === null ? -1 : s <= 2 ? 0 : s === 3 ? 1 : 2; }
  function stressNow(i) { return M.stress(roleOf(i), S.blocks, i); }
  function recount() {
    var B = S.blocks;
    net = B.cnn.map(function (_, i) { return stressNow(i); });
    $("[data-card=network]").classList.add("busy"); counting = true;
    model().then(function () {
      var was = [count, $("[data-trip=bike]").textContent, $("[data-trip=walk]").textContent];
      count = M.connected(S, Cm, function (i) { return net[i]; })[0];
      trips();
      $("[data-card=network]").classList.remove("busy"); counting = false;
      figures(); controls();
      pulse($("[data-card=network]"), was[0] !== count);
      pulse($("[data-trip=bike]"), was[1] !== $("[data-trip=bike]").textContent);
      pulse($("[data-trip=walk]"), was[2] !== $("[data-trip=walk]").textContent);
      if (sel.length) say();
    }, function () { $("[data-card=network]").classList.remove("busy"); $("[data-edits]").textContent = "The street data did not load. Reload the page to try again."; });
  }
  function streetsChanged() {
    var names = {}, B = S.blocks;
    if (!cnnIx) { cnnIx = {}; B.cnn.forEach(function (c, i) { cnnIx[c] = i; }); }
    Object.keys(st.edits).forEach(function (c) { var i = cnnIx[c]; if (i !== undefined) names[B.name[i]] = 1; });
    var k = Object.keys(names).length;
    return k === 1 ? "1 street" : k + " streets";
  }
  // A brief tint on a figure that just changed, so a reader sees the recount land.
  function pulse(node, moved) {
    if (!moved) return;
    node.classList.remove("sr-pulse"); void node.offsetWidth; node.classList.add("sr-pulse");
  }
  // ---- the page around the map ----
  function controls() {
    $$("[data-view]").forEach(function (b) { b.setAttribute("aria-pressed", String(!st.map && b.dataset.view === st.view)); });
    var on = layer();
    $(".sr-off").classList.toggle("ours", !st.map);
    if (ready) { mapSel.value = st.map || "ours"; cmpSw.checked = st.cmp; }
    var n = Object.keys(st.edits).length;
    $("[data-reset]").disabled = !n;
    $("[data-edits]").textContent = !n ? (st.map ? "Tap a colored street" : "Tap a street to edit") : !S ? "Loading your changes" : "You changed " + streetsChanged();
    title0.nodeValue = st.map ? "Through Streets: " + source().name + (st.cmp ? " and Ours" : "") + " " : TITLE;
    var mine = n ? '<li class="mine"><i></i>Changed by you</li>' : "";
    $("[data-key]").innerHTML = st.map ? (on ? on.names.map(function (t, i) {
        return '<li><i style="background:' + on.colours[i] + '"></i>' + h(t) + "<b>" + Math.round(on.miles[i + 1]) + " mi</b></li>"; }).join("") : "")
      : st.view === "roles" ? ${JSON.stringify(roleKey)} + mine
      : C.bands.map(function (b) { return '<li><i style="background:' + sfMapToken(b[2]) + '"></i>' + h(b[1]) + "</li>"; }).join("") + mine;
  }
  // ---- the official maps ----
  // The official map on screen, alone or compared with the roles as they stand: each block's class (0 not drawn), and
  // the classes' names, colours and miles. Null while our own map shows, or while the file loads.
  function layer() {
    if (!st.map || !S || !O) return null;
    var k = [st.map, st.cmp, JSON.stringify(st.edits)].join(" ");
    if (layerKey === k) return layerNow;
    var s = source(), r = M.official(S, O, st.map, roleOf);
    layerKey = k;
    layerNow = st.cmp ? { of: r.of, miles: r.ofMiles, names: ["Through on both", "Only on theirs", "Only on ours"], colours: C.compare }
      : { of: r.own, miles: r.ownMiles, names: s.classes, colours: C.own };
    return layerNow;
  }
  function show(id, cmp) {
    st.map = id === "ours" ? "" : id; st.cmp = !!st.map && cmp;
    if (sel.length) pick(null);
    var draw = function () { controls(); paint(); };
    draw(); setUrl();
    if (st.map && !O) official().then(draw, function () { show("ours", false); $("[data-edits]").textContent = "The official maps did not load. Try again."; });
  }
  function source() { return C.official.filter(function (o) { return o.id === st.map; })[0]; }
  // What each map calls a block, for its card; ours too, unless the role buttons under the list already show it.
  function says(i, buttons) {
    var row = function (a, b) { return "<li><span>" + h(a) + "</span><span>" + h(b) + "</span></li>"; };
    return '<ul class="sr-says">' + (buttons ? "" : row("Our map", C.labels[roleOf(i)])) + C.official.map(function (o) {
      var k = +O.class[o.id].charAt(i);
      return row(o.name, k ? o.classes[k - 1] : "Not marked");
    }).join("") + "</ul>";
  }
  // What every change so far does to the counts, in the card beside the button that made it.
  function result() {
    if (counting) return "Counting\u2026";
    var d = count - C.network, parts = [], cb = Math.round(comf.bike), cw = Math.round(comf.walk);
    var more = function (x) { return x > 0 ? sig2(x) + " more" : sig2(-x) + " fewer"; };
    if (d) parts.push(more(d) + " commutes connected");
    if (cb) parts.push(more(cb) + " residents comfortable biking");
    if (cw) parts.push(cb ? more(cw) + " walking" : more(cw) + " residents comfortable walking");
    var one = streetsChanged() === "1 street";
    return (one ? "With our network: " : "All your changes, with our network: ") + (parts.join(", ") || "no change in the counts") + ".";
  }
  function sfMapToken(t) { return window.sfMap ? sfMap.token(t) : "var(" + t + ")"; }
  // The trip table's "with our network" column: residents expected to be comfortable, on average over the kinds of
  // daily place, on the roles as they stand.
  function trips() {
    ["bike", "walk"].forEach(function (m) {
      var x = M.comfortable(S, Q, m, roleOf) / C.kinds;
      comf[m] = x - Q.figures[m].network / C.kinds;
      $("[data-trip=" + m + "]").innerHTML = sig2(x) + '<span class="p">' + Math.round(100 * x / C.residents) + "%</span>";
    });
  }
  function figures() {
    $("[data-net]").textContent = sig2(count);
    $("[data-net-pct]").textContent = pct(count);
  }
  // ---- the map ----
  function features() {
    var B = S.blocks, on = layer();
    return runs.map(function (r, i) {
      return { type: "Feature", id: i, properties: { i: i, r: S.roles.indexOf(roleOf(i)), s0: band(S.roles[B.role[i]] === "walk" ? null : B.today[i]), s1: band(net[i]), e: st.edits[B.cnn[i]] ? 1 : 0, c: on ? on.of[i] : 0 },
        geometry: { type: "LineString", coordinates: r } };
    });
  }
  function paint() {
    if (!map || !map.getSource("sr")) return;
    map.getSource("sr").setData(sfMap.collection(features()));
    // With an official map on, only its streets draw, and only they can be tapped. While its file loads, none do.
    var col, on = layer(), only = ["!=", ["get", "c"], 0];
    if (st.map) col = on ? ["match", ["get", "c"], 1, on.colours[0], 2, on.colours[1], on.colours[2] || on.colours[1]] : "#c9cdd2";
    else if (st.view === "roles") col = ["match", ["get", "r"], 0, C.colours.through, 1, C.colours.local, 2, C.colours.bike, C.colours.local];
    else col = ["match", ["get", st.view === "today" ? "s0" : "s1"], 0, sfMap.token("--seq-3"), 1, sfMap.token("--seq-2"), 2, sfMap.token("--seq-1"), "#c9cdd2"];
    map.setPaintProperty("sr-line", "line-color", col);
    if (map.getLayer("sr-selcol")) map.setPaintProperty("sr-selcol", "line-color", col);
    map.setFilter("sr-hit", st.map ? only : null);
    map.setFilter("sr-line", st.map ? only : st.view === "roles" ? null : ["!=", ["get", st.view === "today" ? "s0" : "s1"], -1]);
    map.setLayoutProperty("sr-mine", "visibility", !st.map && st.view === "roles" ? "visible" : "none");
    light();
  }
  function light() {
    if (!map || !map.getSource("sr-sel")) return;
    var B = S.blocks, on = layer();
    map.getSource("sr-sel").setData(sfMap.collection(sel.map(function (i) {
      return { type: "Feature", properties: { r: S.roles.indexOf(roleOf(i)), s0: band(S.roles[B.role[i]] === "walk" ? null : B.today[i]), s1: band(net[i]), c: on ? on.of[i] : 0 }, geometry: { type: "LineString", coordinates: runs[i] } };
    })));
  }
  // A street's stretch: the blocks of the same name and role joined end to end with the tapped one. With an official map
  // on, every official map must also call them the same, since the card says what each one calls the stretch.
  function stretch(i) {
    var on = layer(), codes = function (k) { return on ? C.official.map(function (o) { return O.class[o.id].charAt(k); }).join("") : ""; };
    var B = S.blocks, name = B.name[i], role = roleOf(i), called = codes(i), seen = {}, out = [], todo = [i];
    seen[i] = 1;
    while (todo.length) {
      var j = todo.pop(); out.push(j);
      [B.a[j], B.b[j]].forEach(function (n) { nodeBlocks[n].forEach(function (k) {
        if (!seen[k] && B.name[k] === name && roleOf(k) === role && codes(k) === called) { seen[k] = 1; todo.push(k); }
      }); });
    }
    return out;
  }
  function say() {
    // The card speaks for the reason that covers most of the stretch. A divided street's two sides count half each.
    var B = S.blocks, ft = 0, by = {}, i = sel[0];
    var len1 = function (j) { return B.ft[j] / (S.half.charAt(j) === "1" ? 2 : 1); };
    sel.forEach(function (j) { ft += len1(j); by[B.why[j]] = (by[B.why[j]] || 0) + len1(j); });
    sel.forEach(function (j) { if (by[B.why[j]] > by[B.why[i]]) i = j; });
    var role = roleOf(i), def = S.roles[B.role[i]], buttons = def !== "walk" && (!st.map || st.cmp);
    var len = ft < 1000 ? Math.round(ft / 10) * 10 + " ft" : (ft / 5280).toFixed(ft < 52800 ? 1 : 0) + " mi";
    var changed = !!st.edits[B.cnn[i]];
    var why = changed ? "Our default is " + C.labels[def].toLowerCase() + ": " + S.rules[B.why[i]].charAt(0).toLowerCase() + S.rules[B.why[i]].slice(1)
      : S.rules[B.why[i]];
    var plan = sel.some(function (j) { return B.plan[j]; });
    var picks = ["through", "local"].concat(plan ? ["bike"] : []);
    var html = '<button type="button" class="sr-x" aria-label="Close">\\u00d7</button><h3>' + h(title(B.name[i]) || "Unnamed street") + "</h3>"
      + (layer() ? "<p>" + len + "</p>" + says(i, buttons) : "<p>" + len + ". <span class=\\"sr-why\\">" + h(why) + "</span></p>");
    // An official map on its own doesn't move with our roles, so its card has no buttons to change them.
    if (buttons) html += '<div class="sr-pick" role="group" aria-label="Role for this street">' + picks.map(function (r) {
      return '<button type="button" class="sr-opt" data-role="' + r + '" aria-pressed="' + (r === role) + '">' + C.labels[r] + "</button>";
    }).join("") + "</div>";
    if (changed) html += '<p class="sr-effect">' + h(effect(def, role)) + '</p><p class="sr-result">' + h(result()) + "</p>";
    card.innerHTML = html;
  }
  // What the change did to this stretch with our network: its rating as the new role against its default role.
  // When no block crosses the low-stress line, no commute's connection can change, and the card says so.
  function effect(def, role) {
    var B = S.blocks, ft = [0, 0, 0], ft0 = [0, 0, 0], cross = false;
    sel.forEach(function (j) {
      var a = band(M.stress(def, B, j)), b = band(net[j]);
      if (a >= 0) ft0[a] += B.ft[j];
      if (b >= 0) ft[b] += B.ft[j];
      if ((a === 0) !== (b === 0)) cross = true;
    });
    var top = function (f) { return f.indexOf(Math.max.apply(null, f)); };
    var now = C.bands[top(ft)][1], before = C.bands[top(ft0)][1], as = "As a " + C.labels[role].toLowerCase() + " street";
    if (!cross) return as + " it still rates \u201c" + now + "\u201d with our network, so the commute count can't change.";
    if (now === before) return as + " most of it still rates \u201c" + now + "\u201d with our network, and some blocks change.";
    return as + " it rates \u201c" + now + "\u201d with our network, against \u201c" + before + "\u201d as " + (def === "through" ? "a through" : def === "bike" ? "a bike" : "a local") + " street.";
  }
  function boxOf(ids) {
    var b = sfMap.screenBox(map, ids.map(function (i) { return runs[i]; }));
    var sr = stage.getBoundingClientRect(), gr = el.getBoundingClientRect();
    return { l: b.l + gr.left - sr.left, r: b.r + gr.left - sr.left, t: b.t + gr.top - sr.top, b: b.b + gr.top - sr.top };
  }
  // The street nearest the tap, in pixels on screen. Zoomed out, several streets lie under one finger, and the map
  // lists them in drawing order. Streets within a pixel and a half of the closest are a tie, and the bigger one by the
  // city's class takes it, so an alley beside 7th Street doesn't.
  function nearest(pt) {
    var found = [], low = Infinity;
    sfMap.near(map, pt, ["sr-hit"]).forEach(function (f) {
      var i = f.properties.i, run = runs[i].map(function (c) { return map.project(c); }), near = Infinity;
      for (var k = 1; k < run.length; k++) {
        var a = run[k - 1], x = run[k].x - a.x, y = run[k].y - a.y, n = x * x + y * y;
        var t = n ? Math.max(0, Math.min(1, ((pt.x - a.x) * x + (pt.y - a.y) * y) / n)) : 0;
        near = Math.min(near, Math.hypot(pt.x - a.x - t * x, pt.y - a.y - t * y));
      }
      found.push([i, near]); low = Math.min(low, near);
    });
    var tied = found.filter(function (f) { return f[1] <= low + 1.5; });
    tied.sort(function (a, z) { return (S.blocks.cls[a[0]] || 9) - (S.blocks.cls[z[0]] || 9) || a[1] - z[1]; });
    return tied.length ? tied[0][0] : null;
  }
  // The card goes on whichever side of the street has room, so it never covers it. On a phone it sits under the map.
  function place() {
    if (narrow.matches || card.hidden) { card.style.left = card.style.top = ""; return; }
    var sr = stage.getBoundingClientRect(), W = sr.width, H = el.offsetHeight, gap = 12;
    var cw = card.offsetWidth, ch = card.offsetHeight, bx = boxOf(sel);
    var room = { right: W - bx.r - gap, left: bx.l - gap, below: H - bx.b - gap, above: bx.t - gap };
    var order = ["right", "left", "below", "above"];
    var side = order.filter(function (k) { return room[k] >= (k === "right" || k === "left" ? cw : ch); })[0]
      || order.sort(function (a, z) { return room[z] / (z === "right" || z === "left" ? cw : ch) - room[a] / (a === "right" || a === "left" ? cw : ch); })[0];
    var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(v, hi)); };
    var cy = (bx.t + bx.b) / 2, cx = (bx.l + bx.r) / 2, left, top;
    if (side === "right") { left = bx.r + gap; top = cy - ch / 2; }
    else if (side === "left") { left = bx.l - gap - cw; top = cy - ch / 2; }
    else if (side === "below") { top = bx.b + gap; left = cx - cw / 2; }
    else { top = bx.t - gap - ch; left = cx - cw / 2; }
    card.style.left = clamp(left, 8, Math.max(8, W - cw - 8)) + "px";
    card.style.top = clamp(top, 8, Math.max(8, H - ch - 8)) + "px";
  }
  function pick(i) {
    if (i === null) { sel = []; card.hidden = true; light(); setUrl(); return; }
    sel = stretch(i); say(); card.hidden = false; light(); place(); setUrl();
    if (model) model();   // a picked street is a step from an edit, so the recount's figures start loading
    if (narrow.matches) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function setRole(r) {
    var B = S.blocks;
    sel.forEach(function (j) { var c = B.cnn[j]; if (S.roles[B.role[j]] === r) delete st.edits[c]; else st.edits[c] = r; });
    recount(); controls(); paint(); say(); place(); setUrl();
  }
  root.addEventListener("click", function (e) {
    var v = e.target.closest("[data-view]");
    if (v) { st.view = v.dataset.view; if (st.map) show("ours", false); else { controls(); paint(); setUrl(); } return; }
    var r = e.target.closest("[data-role]");
    if (r && S) { setRole(r.dataset.role); return; }
    if (e.target.closest(".sr-x")) { pick(null); return; }
    if (e.target.closest("[data-reset]") && S) { st.edits = {}; pick(null); recount(); controls(); paint(); setUrl(); }
  });
  var mapSel = $("[data-map]"), cmpSw = $("[data-cmp]");
  mapSel.addEventListener("change", function () { if ((st.map || "ours") !== mapSel.value) show(mapSel.value, st.cmp); });
  cmpSw.addEventListener("change", function () { if (st.map && st.cmp !== cmpSw.checked) show(st.map, cmpSw.checked); });
  Promise.all([customElements.whenDefined("wa-select"), customElements.whenDefined("wa-switch")]).then(function () { ready = true; controls(); });
  var picked0 = new URLSearchParams(location.search).get("sel");   // a link's open street, before setUrl() rewrites the address
  controls(); setUrl();

  var load = function (p) { return fetch(p).then(function (r) { if (!r.ok) throw new Error(p + " " + r.status); return r.json(); }); };
  // <link> hrefs, not data- attributes, so a SITE_BASE_PATH build prefixes them like every other href.
  var href = function (k) { return document.querySelector("link[rel=sr-" + k + "]").href; };
  // The map draws from streets.json alone. The commutes and the comfort figures (about 900 KB compressed) are read
  // only to recount a reader's edits, so they load at the first tap on a street or with a link that carries edits.
  // Bryan, 2026-12-05: "Every page on site must work quickly on mobile."
  model = function () {
    if (!modelP) { modelP = Promise.all([load(href("commutes")), load(href("comfort"))]).then(function (d) { Cm = d[0]; Q = d[1]; }); modelP.catch(function () { modelP = null; }); }
    return modelP;
  };
  official = function () {
    if (!officialP) { officialP = load(href("official")).then(function (d) { O = d; }); officialP.catch(function () { officialP = null; }); }
    return officialP;
  };
  var dataP = (st.map ? Promise.all([load(href("streets")), official()]).then(function (d) { return d[0]; }) : load(href("streets"))).then(function (d) {
    S = d;
    runs = sfMap.decode(S.lines);
    var B = S.blocks;
    nodeBlocks = []; for (var n = 0; n < S.nodes; n++) nodeBlocks.push([]);
    for (var i = 0; i < B.cnn.length; i++) { nodeBlocks[B.a[i]].push(i); nodeBlocks[B.b[i]].push(i); }
    net = B.cnn.map(function (_, i) { return stressNow(i); });
    if (Object.keys(st.edits).length) recount();
    controls();
  });
  dataP.catch(function (e) { if (window.console) console.warn("street roles:", e && e.message); $("[data-edits]").textContent = "The street data did not load. Reload the page to try again."; });
  map = sfMap.create(el, { bounds: [[-122.515, 37.708], [-122.357, 37.812]], padding: function () { var t = document.querySelector(".sr-title"); return { top: (t ? t.offsetTop + t.offsetHeight : 0) + 8, bottom: 8, left: 8, right: 8 }; }, maxZoom: 18, onReset: function () { pick(null); } });
  if (!map) return;
  sfMap.keepView(map, setUrl);
  map.on("load", function () {
    dataP.then(function () {
      var before = sfMap.under(map);
      map.addSource("sr", { type: "geojson", data: sfMap.collection(features()) });
      map.addSource("sr-sel", { type: "geojson", data: sfMap.collection([]) });
      var w = ["interpolate", ["exponential", 1.6], ["zoom"], 11, 0.8, 14, 2.4, 17, 6];
      var w2 = ["interpolate", ["exponential", 1.6], ["zoom"], 11, 3, 14, 6, 17, 12];
      map.addLayer({ id: "sr-selline", type: "line", source: "sr-sel", layout: { "line-join": "round" }, paint: { "line-color": sfMap.token("--ink"), "line-width": 1.5, "line-gap-width": w2 } }, before);
      map.addLayer({ id: "sr-mine", type: "line", source: "sr", filter: ["==", ["get", "e"], 1], layout: { "line-cap": "round" }, paint: { "line-color": sfMap.token("--ink"), "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 11, 3, 14, 5.5, 17, 10] } }, before);
      map.addLayer({ id: "sr-line", type: "line", source: "sr", layout: { "line-cap": "round" }, paint: { "line-color": C.colours.local, "line-width": w } }, before);
      map.addLayer({ id: "sr-selcol", type: "line", source: "sr-sel", layout: { "line-join": "round" }, paint: { "line-color": C.colours.local, "line-width": w2 } }, before);
      map.addLayer({ id: "sr-hit", type: "line", source: "sr", paint: { "line-color": "#000", "line-opacity": 0, "line-width": 14 } });
      paint();
      map.on("click", function (e) {
        pick(nearest(e.point));
      });
      map.on("mousemove", function (e) { map.getCanvas().style.cursor = sfMap.near(map, e.point, ["sr-hit"]).length ? "pointer" : ""; });
      map.on("move", function () { if (sel.length && !card.hidden) place(); });
      var i0 = !picked0 ? -1 : S.blocks.cnn.map(String).indexOf(picked0);
      if (i0 >= 0) pick(i0);
    }).catch(function () {});
  });
})();
</script>`;

export function pages() {
  const raw = (f) => fs.readFileSync(nodePath.join(ROOT, f));
  return [
    { path: STREETS_PATH, file: STREETS_PATH.slice(1), html: raw(STREETS_FILE), sitemap: false },
    { path: COMMUTES_PATH, file: COMMUTES_PATH.slice(1), html: raw(COMMUTES_FILE), sitemap: false },
    { path: COMFORT_PATH, file: COMFORT_PATH.slice(1), html: raw(COMFORT_FILE), sitemap: false },
    { path: OFFICIAL_PATH, file: OFFICIAL_PATH.slice(1), html: raw(OFFICIAL_FILE), sitemap: false },
  ];
}

export function render() {
  const body = `${CSS}
<link rel="sr-streets" href="${STREETS_PATH}"><link rel="sr-commutes" href="${COMMUTES_PATH}"><link rel="sr-comfort" href="${COMFORT_PATH}"><link rel="sr-official" href="${OFFICIAL_PATH}">
<div class="sr" data-sr>
  <div class="sr-ctl">
    <p class="sr-lede">Each street gets one role: through traffic, local trips, or bikes. With our network: these roles plus the full Biking and Rolling Plan.</p>
    <div><h2>Show</h2><div class="sr-views" role="group" aria-label="What the map shows">${VIEWS.map(viewBtn).join("")}</div></div>
    <div class="sr-off ours"><h2>Through streets on${infoButton("sr-off-i", "the official maps")}</h2>
      <wa-select size="small" value="ours" data-map aria-label="Whose through streets the map shows"><wa-option value="ours">Our map</wa-option>${OFFICIAL.map((o) => `<wa-option value="${o.id}">${esc(o.name)}</wa-option>`).join("")}</wa-select>
      <wa-switch size="small" data-cmp>Compare with ours</wa-switch></div>
    <div class="sr-edits"><h2>Your changes</h2><p data-edits>Tap a street to edit</p><button type="button" class="sr-opt" data-reset disabled>Undo My Changes</button></div>
  </div>
  <div class="sr-stage">
    <div class="map-title sr-title" data-site-share>
      <h1>Estimated Street Roles Map ${EARLY_PREVIEW}</h1>
    </div>
    <div class="glmap sr-map" id="sr-map" role="region" aria-label="Map of San Francisco streets colored by their role or by bike traffic stress"></div>
    <div class="sr-card" hidden aria-live="polite"></div>
  </div>
  <div class="sr-out">
    <p class="sr-q">Of about ${sig2(S0.commuters_in_window)} SF residents with a short commute in SF, how many could bike it on streets most adults will ride?</p>
    <div class="sr-stats" aria-live="polite">
      <div class="sr-stat lead" data-card="network"><span class="when">With our network</span><span class="big" data-net>${sig2(S0.connected_network)}</span><span class="pct" data-net-pct>${pct(S0.connected_network, S0.commuters_in_window)}</span></div>
      <div class="sr-stat" data-card="today"><span class="when">Today</span><span class="big">${sig2(S0.connected_today)}</span><span class="pct">${pct(S0.connected_today, S0.commuters_in_window)}</span></div>
    </div>
    <div class="sr-trips">
      <p>Of ${sig2(RES)} residents, how many would be comfortable walking or biking up to ${COMFORT.params.short_min} minutes to a daily place?</p>
      <table>
        <tbody>
          ${["bike", "walk"].map((m) => `<tr><th scope="row">${m === "bike" ? "Biking" : "Walking"}</th><td>${sig2(avg(Q0[m].today))}<span class="p">${share(avg(Q0[m].today) / RES)}</span></td><td class="to" aria-label="with our network">\u2192</td><td class="net" data-trip="${m}">${sig2(avg(Q0[m].network))}<span class="p">${share(avg(Q0[m].network) / RES)}</span></td></tr>`).join("\n          ")}
        </tbody>
      </table>
    </div>
    <ul class="sr-key" data-key></ul>
    <p class="sr-asof"><a href="${ABOUT}">How we measured</a></p>
  </div>
</div>
<ul class="cite" data-for="Street Roles Map" data-how="${ABOUT}">
  <li><a href="https://data.sfgov.org/d/3psu-pn9h">DataSF street centerlines</a>, the city's street classification</li>
  <li><a href="https://www.sfmta.com/media/41810/download">Biking and Rolling Plan</a>, North Star network</li>
  <li><a href="https://lehd.ces.census.gov/data/lodes/LODES8/ca/od/">Census LODES 2023</a>, where residents work</li>
  <li><a href="https://www.sfmta.com/media/36093/download?inline">SFMTA's 2023 survey</a> and <a href="https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf">Jensen's models</a>, the comfort score</li>
</ul>
${infoPopover("sr-off-i", OFFICIAL.map((o) => `<a href="${esc(o.url)}">${esc(o.name)}</a>: ${esc(o.when)}`))}
${WA_HEAD}
${MAP_HEAD}
${SCRIPT}`;
  return page({
    title: "Street Roles Map",
    description: "Every San Francisco street given one role, through, local or bike, with its traffic stress today and with our network, how many short commutes it connects, and how many residents would be comfortable walking or biking to daily places.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
