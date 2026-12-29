// Street Roles Map: every San Francisco street gets one job (through traffic, local trips or bikes), its bike
// traffic stress today and with those roles and the Biking and Rolling Plan network built, one stat row (commutes
// inside SF connected on low-stress streets, today and with the network), and how many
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
import { CLOSED, MET, WAY, DATA_UPDATED, OURS_DATE, mapDate, OFFICIAL, OFFICIAL_FILE, OFFICIAL_COLOURS, COMPARE_COLOURS, SUMMARY, COMFORT, STREETS_FILE, COMMUTES_FILE, COMFORT_FILE, SLOW_INDEX, SLOW_CARS, SLOW_SHARES, MARKET, ROLE_COLOURS, ROLE_LABELS, STRESS_BANDS, SOURCES, sig2, MODEL_SRC } from "../street-roles.mjs";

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
// A commute count's range, by how far a trip can go to reach a calm street (street-roles.py RANGE).
const span = ([lo, hi]) => `(${sig2(lo)} to ${sig2(hi)})`;
const Q0 = COMFORT.figures, NK = COMFORT.kinds.length, RES = COMFORT.residents;
// Expected residents comfortable, on average over the kinds of daily place, and their share of all residents.
const avg = (x) => x / NK;
const S0 = SUMMARY;
// Roles leave walking as it is, so its row gives one figure for both columns, unless the build ever has them differ.
const WALK = sig2(avg(Q0.walk.today)) === sig2(avg(Q0.walk.network)) ? `<td colspan="2">${sig2(avg(Q0.walk.today))}</td>`
  : `<td>${sig2(avg(Q0.walk.today))}</td><td>${sig2(avg(Q0.walk.network))}</td>`;
const VIEWS = [["roles", "Street roles"], ["today", "How bikeable today"], ["network", "How bikeable with our network"]];

const CSS = `<style>
.sr { width: min(1320px, 100vw - 32px); margin-left: calc(50% - min(660px, 50vw - 16px)); }
/* The title sits on the map, Share beside it (maplibre.mjs MAP_CSS .map-title, the site's standard for a map tool). */

.sr-lede { margin: 0; font-size: 0.86rem; line-height: 1.35; }
.sr-net { margin-top: -10px; }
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
.sr-edits .sr-total { margin: 6px 0 0; font-weight: 600; }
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
.sr-trips .sr-q { margin: 0 0 4px; }
.sr-q span { display: block; }
.sr-out .sr-note { margin: 0; font-size: 0.78rem; font-weight: 400; line-height: 1.35; color: var(--muted); }
.sr-trips th .sr-note { display: block; font-size: 0.74rem; }
.sr-trips table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.sr-trips th, .sr-trips td { padding: 2px 0 2px 6px; text-align: right; font-weight: 400; text-transform: none; letter-spacing: normal; font-size: 0.84rem; }
.sr-trips tbody th { white-space: nowrap; }
.sr-trips th[scope=row] { text-align: left; }
.sr-trips thead th { font-size: 0.76rem; color: var(--muted); }
.sr-trips th[scope=row] { padding-left: 0; }
.sr-trips tbody td { font-weight: 600; }
.sr-trips tbody td[colspan] { text-align: center; }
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
.sr-card { position: absolute; z-index: 4; width: 312px; background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.15); padding: 9px 12px 10px; font-size: 0.83rem; line-height: 1.4; }
.sr-card h3 { font-size: 0.95rem; margin: 0 22px 2px 0; }
.sr-card p { margin: 0 0 6px; }
.sr-card .sr-x { position: absolute; top: 4px; right: 6px; border: 0; background: none; font-size: 1.1rem; line-height: 1; cursor: pointer; color: var(--muted); padding: 2px 4px; }
.sr-card .sr-why { color: var(--muted); }
.sr-card .sr-pick { display: flex; gap: 4px; margin-top: 4px; }
.sr-card .sr-pick .sr-opt { flex: 1; text-align: center; padding: 4px 6px; }
.sr-stat.busy .big, .sr-stat.busy .pct { opacity: 0.35; }
.sr-card :is(.sr-fixed, .sr-more p) { margin: 6px 0 0; }
.sr-card :is(.sr-result, .sr-line, .sr-nobike, .sr-more) { margin: 4px 0 0; }
.sr-card .sr-nobike { color: var(--muted); }
.sr-card .sr-body.scrolls { overflow-y: auto; overscroll-behavior: contain; }   /* fit(): open details that don't have room scroll in the card. Its paper is the card's own: a scrolling box with one can blank the map behind it. */
.sr-card .sr-result { font-weight: 700; font-size: 0.92rem; line-height: 1.3; }
.sr-card .sr-more, .sr-card .sr-more[open] { border: 0; padding: 0; background: none; box-shadow: none; }
.sr-card .sr-more summary, .sr-card .sr-more[open] summary { cursor: pointer; color: var(--muted); width: fit-content; margin: 0; padding: 0; border: 0; }
/* an official map on its own says nothing about bikes, so our bike figures go */
.sr.alone .sr-net { visibility: hidden; }   /* hidden, not gone, so the controls under it stay put */
.sr-out.alone > :is(.sr-q, .sr-stats, .sr-trips) { display: none; }
.sr-hover { position: absolute; z-index: 5; pointer-events: none; padding: 2px 7px; border-radius: 4px; background: var(--ink); color: #fff; font-size: 0.8rem; line-height: 1.4; white-space: nowrap; }
.sr-hover[hidden] { display: none; }
@keyframes sr-pulse { from { background-color: #dce6f7; } to { background-color: transparent; } }
.sr-pulse { animation: sr-pulse 1.2s ease-out; }
@media (prefers-reduced-motion: reduce) { .sr-pulse { animation: none; outline: 2px solid var(--seq-3); } }
@media (max-width: 760px) {
  .sr-title { right: 8px; }
  /* the map's buttons go to its bottom right, clear of the title */
  .sr-stage .maplibregl-ctrl-top-right { top: auto; bottom: 22px; }
  .sr { grid-template-columns: minmax(0, 1fr); height: auto; gap: 10px; }
  .sr-ctl h2 { display: none; }
  .sr-views { flex-direction: row; gap: 4px; }
  .sr-opt, .sr-card .sr-pick .sr-opt { min-height: 44px; }
  .sr-views .sr-opt { flex: 1 1 auto; font-size: 0.78rem; line-height: 1.2; padding: 3px 7px; text-align: center; }
  .sr-stage .glmap .maplibregl-ctrl-group button, .sr-stage .glmap.sr-map .maplibregl-ctrl-group button { width: 44px; height: 44px; }
  .sr-stage .glmap.sr-map .sf-reset button { width: auto; }
  .sr-title .share-btn { min-width: 44px; min-height: 44px; justify-content: center; }
  .sr-off wa-select::part(combobox) { min-height: 44px; }
  .sr-edits { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; }
  .sr-edits .sr-total { flex: 1 0 100%; min-height: 0; }
  .sr-card .sr-more summary, .sr-card .sr-more[open] summary { min-height: 44px; line-height: 44px; width: auto; }
  .sr-off wa-option { min-height: 44px; }
  .sr-edits p { margin: 0; font-size: 0.78rem; flex: 1; }
  /* 44 px to tap: the (i) through its own box, which the heading's row is tall enough to hold, and the switch */
  .sr-ctl .sr-off h2 { display: flex; align-items: center; min-height: 44px; margin: 0; }
  .sr .ii { position: relative; z-index: 1; }   /* over the heading's own link, which would take half the taps */
  .sr .ii::after { content: ""; position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; transform: translate(-50%, -50%); }
  .sr-off wa-switch { margin-top: 0; }
  .sr-off wa-switch::part(switch) { min-height: 44px; }
  .sr-key b { margin-left: 0; }
  .sr { overflow-anchor: none; }   /* a change grows the card downward: the page must not scroll to make up for it */
  .sr-stage { height: auto; order: 0; }
  .sr-map { height: 50vh; }   /* short enough that the main figure is on the first screen */
  /* the map, its key, the picked street's card, the tap hint with Undo, the views, the commutes, what our
     network means, then the comfort figures. The list of official maps comes
     last, but moves up under the views while one shows, so it and Compare stay in view with the map. */
  .sr-ctl, .sr-out { display: contents; }
  .sr-out > .sr-key { order: 1; }
  .sr > .sr-card { order: 2; }
  .sr-ctl > .sr-edits { order: 3; }
  .sr-ctl > .sr-show { order: 4; }
  .sr-out > .sr-q { order: 5; }
  .sr-out > .sr-stats { order: 6; }
  .sr-ctl > .sr-net { order: 7; }
  .sr-out > .sr-trips { order: 9; }
  .sr-out > .sr-asof { order: 10; margin: 0; font-size: 0.84rem; }
  .sr-out > .sr-asof a { display: inline-block; padding: 14px 0; }
  .sr-ctl > .sr-off { order: 11; }
  .sr.official .sr-ctl > .sr-off { order: 4; }
  .sr.alone .sr-net { display: none; }
  /* one line over the map, so a first look says what a role is */
  .sr-ctl > .sr-one { order: -1; font-size: 0.82rem; }
  .sr-one span { display: none; }
  .sr-net { margin-top: 0; }
  .sr-off { min-height: 0; }
  .sr-off.ours wa-switch { display: none; }
  .sr-card { position: relative; width: auto; box-shadow: none; }   /* relative, so its close button sits in it */
  .sr-card h3 { margin-right: 40px; }
  .sr-card .sr-x { top: 0; right: 0; width: 44px; height: 44px; }
  /* room for the longest version's two lines, so nothing under it moves as the map changes */
  .sr-key { flex-direction: row; flex-wrap: wrap; align-content: flex-start; gap: 2px 9px; font-size: 0.74rem; min-height: 40px; }
  .sr-key li { gap: 5px; }
  .sr-key i { width: 13px; }
  .sr-stat .big { font-size: 1.5rem; }
}
</style>`;

const viewBtn = ([k, l]) => `<button type="button" class="sr-opt" data-view="${k}" aria-pressed="${k === "roles"}">${esc(l)}</button>`;
const roleKey = Object.keys(ROLE_LABELS).filter((r) => r !== "walk").map((r) => `<li><i style="background:${ROLE_COLOURS[r]}"></i>${ROLE_LABELS[r]}</li>`).join("");

const CONFIG = {
  colours: ROLE_COLOURS, labels: ROLE_LABELS, bands: STRESS_BANDS, total: S0.commuters_in_window,
  own: OFFICIAL_COLOURS, compare: COMPARE_COLOURS, official: OFFICIAL.map((o) => ({ id: o.id, name: o.name, date: mapDate(o), classes: o.classes })), oursDate: OURS_DATE(), closed: CLOSED, met: MET, way: WAY, slow: SLOW_INDEX, slowCars: SLOW_CARS, slowShares: SLOW_SHARES,
  network: S0.connected_network, residents: RES, range: S0.range.network, views: VIEWS.map((v) => v[0]), kinds: NK,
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
  var date0 = root.querySelector(".sr-title .data-updated"), DATE = date0.textContent;
  var KEY = "sfworks.street-roles.edits";
  var S = null, Cm = null, Q = null, model = null, modelP = null, map = null, runs = null, nodeBlocks = null, net = null, count = C.network, sel = [], comf = 0;
  var more = false;   // whether the card shows its details
  var O = null, officialP = null, official = null, ready = false, counting = false, layerKey = null, layerNow = null;
  var st = { view: "roles", edits: {}, map: "", cmp: false };   // map: the official map showing, or ours; cmp: compared with ours
  // On a phone the card goes below the map's key, which is outside the map's own box.
  function dock() { if (narrow.matches) stage.after(card); else stage.appendChild(card); }
  dock(); narrow.addEventListener("change", function () { dock(); place(); });
  if (!narrow.matches) {
    var top = root.getBoundingClientRect().top + window.scrollY;
    root.style.height = Math.max(520, window.innerHeight - top - 10) + "px";
  }
  function sig2(n) { if (!n) return "0"; return rounded(n).toLocaleString("en-US"); }
  // With the reader's changes the range moves as far as the count does (lib/tests/test_street_roles_rulings.py checks how close that is).
  function span(n) { return "(" + C.range.map(function (r) { return shown(r, n - C.network, C.total); }).join(" to ") + ")"; }
  // A citywide figure after the reader's changes: the published one plus the change, each rounded to 10,000, so a small
  // change can't tip a figure over a rounding line. The card gives the change itself.
  function rounded(n) { var p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(n) || 1)) - 1)); return Math.round(n / p) * p; }
  function shown(base, change, most) { return sig2(Math.max(0, Math.min(most, rounded(base) + Math.round(change / 1e4) * 1e4))); }
  // "09TH ST" as "9th St", "MARTIN LUTHER KING JR DR" as "Martin Luther King Jr Dr".
  // The two road tunnels take the names people use.
  var TUNNELS = { "ROBERT C LEVY TUNL": "Broadway Tunnel", "STOCKTON TUNL": "Stockton Tunnel" };
  function title(s) { return TUNNELS[s] || String(s || "").toLowerCase().replace(/(^|[ \\-\\/(])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); }).replace(/^0(?=\\d)/, ""); }
  // A block's name, with the way its traffic runs where only one side of the street is closed to cars.
  function label(i) { var c = S.blocks.cnn[i]; return (title(S.blocks.name[i]) || "Unnamed street") + (C.way[c] ? ", " + C.way[c] : ""); }
  function h(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
  // ---- state: the view and the changed blocks, in the address and in localStorage ----
  var ROLE_Q = { t: "through", l: "local", b: "bike" };
  // A saved change or a link's change to a street closed to cars is left out: the card doesn't offer one.
  function parseEdits(q) {
    var e = {};
    Object.keys(ROLE_Q).forEach(function (k) {
      (q.get(k) || "").split(".").forEach(function (s) { var c = parseInt(s, 36); if (c && !C.closed[c]) e[c] = ROLE_Q[k]; });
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
    if (!Object.keys(ROLE_Q).some(function (k) { return q.get(k); })) { try { e = parseEdits(new URLSearchParams(localStorage.getItem(KEY) || "")); } catch (x) { e = {}; } }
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
  function stressNow(i) { return M.edited(S, C.slow, st.edits, i); }
  function recount() {
    var B = S.blocks;
    net = B.cnn.map(function (_, i) { return stressNow(i); });
    $("[data-card=network]").classList.add("busy"); counting = true;
    model().then(function () {
      var was = [$("[data-net]").textContent, $("[data-trip=bike]").textContent], now = counts(st.edits);
      count = now[0]; comf = now[1];
      $("[data-card=network]").classList.remove("busy"); counting = false;
      figures(); controls();
      pulse($("[data-card=network]"), was[0] !== $("[data-net]").textContent);
      pulse($("[data-trip=bike]"), was[1] !== $("[data-trip=bike]").textContent);
      if (sel.length) resay();
      total();
    }, function () { $("[data-card=network]").classList.remove("busy"); $("[data-total]").textContent = ""; $("[data-edits]").textContent = "The street data did not load. Reload the page to try again."; });
  }
  // The two citywide counts with a set of changes: commutes connected, and residents comfortable biking beyond our
  // default roles' figure. Kept by the changes they're for.
  var held = {};
  function counts(edits) {
    var k = JSON.stringify(edits);
    if (k === "{}") return [C.network, 0];
    if (!held[k]) {
      var role = function (i) { return edits[S.blocks.cnn[i]] || S.roles[S.blocks.role[i]]; };
      var kept = S.blocks.cnn.map(function (_, i) { return M.edited(S, C.slow, edits, i); });
      held[k] = [M.connected(S, Cm, function (i) { return kept[i]; })[0], (M.comfortable(S, Q, "bike", role, C.slowShares) - Q.figures.bike.network) / C.kinds];
    }
    return held[k];
  }
  function changedCount() {
    var names = {}, B = S.blocks;
    if (!cnnIx) { cnnIx = {}; B.cnn.forEach(function (c, i) { cnnIx[c] = i; }); }
    Object.keys(st.edits).forEach(function (c) { var i = cnnIx[c]; if (i !== undefined) names[B.name[i]] = 1; });
    return Object.keys(names).length;
  }
  function streetsChanged() { var k = changedCount(); return k === 1 ? "1 street" : k + " streets"; }
  // All the changes counted together, in the panel, so the result outlives the card. While the card is open on the only
  // change, the card has it.
  function total() {
    var none = !S || !Object.keys(st.edits).length || (st.map && !st.cmp) || (sel.length && JSON.stringify(without(sel)) === "{}"), t = none || !Q || counting ? "" : moved(count - C.network);
    $("[data-total]").textContent = none ? "" : !t ? "Counting\u2026" : changedCount() > 1 ? "Together, " + t.charAt(0).toLowerCase() + t.slice(1) : t;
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
    $(".sr-out").classList.toggle("alone", !!st.map && !st.cmp);
    $(".sr-off").classList.toggle("ours", !st.map);
    root.classList.toggle("official", !!st.map); root.classList.toggle("alone", !!st.map && !st.cmp);
    if (ready) { mapSel.value = st.map || "ours"; cmpSw.checked = st.cmp; }
    var n = Object.keys(st.edits).length;
    $("[data-reset]").disabled = !n;
    total();
    $("[data-edits]").textContent = !n ? (st.map ? "Tap a colored street" : "Tap a street to edit") : !S ? "Loading your changes" : "You changed " + streetsChanged();
    title0.nodeValue = st.map ? "Through Streets: " + source().name + (st.cmp ? " and Ours" : "") + " " : TITLE;
    date0.textContent = st.map ? source().date + (st.cmp ? ". " + C.oursDate : "") : DATE;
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
  // On a phone the map is above the controls, and an open card pushes them further down, so a new view brings it back.
  function toMap() {
    if (narrow.matches && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function show(id, cmp) {
    var picked = id !== (st.map || "ours");
    st.map = id === "ours" ? "" : id; st.cmp = !!st.map && cmp;
    if (sel.length) pick(null);
    var draw = function () { controls(); paint(); };
    draw(); setUrl();
    if (picked) toMap();
    if (st.map && !O) official().then(draw, function () { show("ours", false); $("[data-edits]").textContent = "The official maps did not load. Try again."; });
  }
  function source() { return C.official.filter(function (o) { return o.id === st.map; })[0]; }
  // What each map calls a block, for its card; ours too, unless the role buttons under the list already show it.
  function says(i, buttons, why) {
    var row = function (a, b) { return "<li><span>" + h(a) + "</span><span>" + h(b) + "</span></li>"; };
    // the class that covers most of the stretch, and whether it covers all of it
    var most = function (o) {
      var by = [0, 0, 0], sum = 0, top = 0;
      sel.forEach(function (j) { by[+O.class[o.id].charAt(j)] += len1(j); sum += len1(j); });
      by.forEach(function (ft, k) { if (ft > by[top]) top = k; });
      var part = by[top] < 0.95 * sum;
      if (!top && part) top = by[2] > by[1] ? 2 : 1;
      return top ? (!part ? "" : by[top] > sum / 2 ? "Mostly " : "Partly ") + (part ? o.classes[top - 1].toLowerCase() : o.classes[top - 1]) : "Not marked";
    };
    var line = function (o) { return row(o.name, most(o)); }, list = function (l) { return '<ul class="sr-says">' + l.join("") + "</ul>"; };
    if (!buttons) return list([row("Our map", C.labels[roleOf(i)])].concat(C.official.map(line)));
    // compared, the card also has our roles to change, so our reason and the maps that aren't on screen wait behind their own line
    return list([line(source())]) + '<details class="sr-more sr-others"><summary>Our reason, other maps</summary><div class="sr-in"><p class="sr-why">' + h(why) + "</p>" + list(C.official.filter(function (o) { return o.id !== st.map; }).map(line)) + "</div></details>";
  }
  // What the picked street's role does to the two citywide counts, set against its default role with the reader's other
  // changes kept, in the words of the figures beside the map. only: it's all the changes there are.
  function without(ids) {
    var e = {}, own = {};
    ids.forEach(function (j) { own[S.blocks.cnn[j]] = 1; });
    Object.keys(st.edits).forEach(function (c) { if (!own[c]) e[c] = st.edits[c]; });
    return e;
  }
  function result() {
    var rest = without(sel);
    // A count takes a moment, so the card draws first and fills in.
    if (!counting && !(held[JSON.stringify(rest)] || JSON.stringify(rest) === "{}")) {
      setTimeout(function () { if (!counting) { counts(rest); if (sel.length && !card.hidden) resay(); total(); } }, 30);
      return null;
    }
    if (counting) return null;
    var b = counts(rest);
    return { commutes: Math.round(count - b[0]), people: Math.round(comf - b[1]), only: JSON.stringify(rest) === "{}" };
  }
  // Small counts are round ones, since the model isn't good to the person.
  function some(x) { var a = Math.abs(x); return a < 10 ? "Fewer than 10" : "About " + (a < 100 ? Math.round(a / 10) * 10 : sig2(a)); }
  function moved(c) {
    c = Math.round(c);
    return !c ? "The commute count doesn't change." : some(c) + (c > 0 ? " more commutes have a low-stress bike route." : " commutes lose their low-stress bike route.");
  }
  function people(r) {
    return !r ? "The count of residents comfortable biking doesn't change." : some(r) + (r > 0 ? " more residents would be comfortable biking." : " residents would no longer be comfortable biking.");
  }
  function sfMapToken(t) { return window.sfMap ? sfMap.token(t) : "var(" + t + ")"; }
  function figures() {
    $("[data-trip=bike]").textContent = shown(Q.figures.bike.network / C.kinds, comf, C.residents);
    $("[data-net]").textContent = shown(C.network, count - C.network, C.total);
    $("[data-net-span]").textContent = span(count);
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
    if (st.map) col = on ? ["match", ["get", "c"], 0, "#c9cdd2", 1, on.colours[0], 2, on.colours[1], on.colours[2] || on.colours[1]] : "#c9cdd2";
    else if (st.view === "roles") col = ["match", ["get", "r"], 0, C.colours.through, 1, C.colours.local, 2, C.colours.bike, C.colours.local];
    else col = ["match", ["get", st.view === "today" ? "s0" : "s1"], 0, sfMap.token("--seq-3"), 1, sfMap.token("--seq-2"), 2, sfMap.token("--seq-1"), "#c9cdd2"];
    map.setPaintProperty("sr-line", "line-color", col);
    if (map.getLayer("sr-selcol")) map.setPaintProperty("sr-selcol", "line-color", col);
    map.setFilter("sr-hit", st.map ? only : null);
    map.setFilter("sr-line", st.map ? only : st.view === "roles" ? null : ["!=", ["get", st.view === "today" ? "s0" : "s1"], -1]);
    map.setLayoutProperty("sr-mine", "visibility", !st.map ? "visible" : "none");
    light();
  }
  function light() {
    if (!map || !map.getSource("sr-sel")) return;
    var B = S.blocks, on = layer();
    map.getSource("sr-sel").setData(sfMap.collection(sel.map(function (i) {
      return { type: "Feature", properties: { r: S.roles.indexOf(roleOf(i)), s0: band(S.roles[B.role[i]] === "walk" ? null : B.today[i]), s1: band(net[i]), c: on ? on.of[i] : 0 }, geometry: { type: "LineString", coordinates: runs[i] } };
    })));
    // its name, along the line, and at the middle of its longest part for zooms where the line is shorter than the name
    var n = sel.length ? title(B.name[sel[0]]) : "", ls = joined(), big = ls.slice().sort(function (a, z) { return z.ft - a.ft; })[0], of = function (type, c, k) { return { type: "Feature", properties: { n: n, k: k }, geometry: { type: type, coordinates: c } }; };
    var fs = ls.map(function (l) { return of("LineString", l.at, 0); });
    if (big) { var p = big.at[(big.at.length - 1) >> 1], q = big.at[big.at.length >> 1]; fs.push(of("Point", [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], big.ft / n.length)); }
    map.getSource("sr-name").setData(sfMap.collection(fs));
  }
  // The picked blocks joined end to end into longer lines, since a name can't be written along one short block.
  function joined() {
    var B = S.blocks, left = sel.slice(), out = [];
    var ends = function (n) { return left.filter(function (j) { return B.a[j] === n || B.b[j] === n; }).length; };
    while (left.length) {
      // start at a loose end, if there is one
      var s = Math.max(0, left.findIndex(function (j) { return ends(B.a[j]) === 1 || ends(B.b[j]) === 1; })), j = left[s], back = ends(B.b[j]) === 1 && ends(B.a[j]) > 1;
      var l = back ? runs[j].slice().reverse() : runs[j].slice(), n = back ? B.a[j] : B.b[j], ft = B.ft[j];
      left.splice(s, 1);
      while ((s = left.findIndex(function (k) { return B.a[k] === n || B.b[k] === n; })) >= 0) {
        j = left.splice(s, 1)[0]; back = B.a[j] !== n;
        ft += B.ft[j]; l = l.concat((back ? runs[j].slice().reverse() : runs[j]).slice(1)); n = back ? B.a[j] : B.b[j];
      }
      out.push({ at: l, ft: ft });
    }
    return out;
  }
  // A street's stretch: the blocks of the same name joined end to end with the tapped one, that our map gives the same
  // role. A reader's own changes and the official map on screen don't alter it, so a street picked once is the same
  // stretch on every later tap, in a link and in every view. A block we added to a stretch ourselves ("-gap" in
  // rulings.json) stands alone, so its card gives its own reason, and blocks closed to cars stand apart from the open
  // ones, as does each side of a street closed one way.
  function stretch(i) {
    var B = S.blocks, name = B.name[i], role = B.role[i], seen = {}, out = [], todo = [i];
    var ours = function (k) { return (C.closed[B.cnn[k]] || "") + (C.way[B.cnn[k]] || "") + (/-gap$/.test(B.why[k]) ? B.why[k] : ""); }, own = ours(i);
    seen[i] = 1;
    while (todo.length) {
      var j = todo.pop(); out.push(j);
      [B.a[j], B.b[j]].forEach(function (n) { nodeBlocks[n].forEach(function (k) {
        if (!seen[k] && B.name[k] === name && B.role[k] === role && ours(k) === own) { seen[k] = 1; todo.push(k); }
      }); });
    }
    return out;
  }
  function len1(j) { return S.blocks.ft[j] / (S.half.charAt(j) === "1" ? 2 : 1); }
  function say() {
    // The card speaks for the reason that covers most of the stretch. A divided street's two sides count half each,
    // unless the card is about one side alone.
    var B = S.blocks, ft = 0, by = {}, i = sel[0];
    sel.forEach(function (j) { ft += C.way[B.cnn[j]] ? B.ft[j] : len1(j); by[B.why[j]] = (by[B.why[j]] || 0) + len1(j); });
    sel.forEach(function (j) { if (by[B.why[j]] > by[B.why[i]]) i = j; });
    var role = roleOf(i), def = S.roles[B.role[i]], shut = C.closed[B.cnn[i]], buttons = def !== "walk" && !shut && (!st.map || st.cmp);
    var size = ft < 1000 ? Math.round(ft / 10) * 10 + " ft" : (ft / 5280).toFixed(ft < 52800 ? 1 : 0) + " mi", len = size;
    var changed = sel.some(function (j) { return st.edits[B.cnn[j]]; }), slow = part(isSlow);
    len += slow > 0.9 ? ", a Slow Street today" : slow > 0.5 ? ", mostly a Slow Street today" : "";
    var way = C.way[B.cnn[i]], why = shut ? closed(i, role) : (way ? cap(way) + " is open to private cars. " + cap(OTHER[way]) + " is closed to them. " : "") + S.rules[B.why[i]];
    var nobike = role === "bike" || def === "bike" ? "" : noBike();
    var html = '<button type="button" class="sr-x" aria-label="Close">\\u00d7</button><div class="sr-body"><h3>' + h(label(i)) + "</h3>"
      + (layer() ? "<p>" + len + "</p>" + says(i, buttons, why) + (!buttons && (st.cmp || shut || way) ? '<p class="sr-why">' + h(why) + "</p>" : "") : "<p>" + len + ". <span class=\\"sr-why\\">" + h(why) + "</span></p>");
    // An official map on its own doesn't move with our roles, so its card has no buttons to change them.
    if (buttons) html += '<div class="sr-pick" role="group" aria-label="Role for this street">' + ["through", "local", "bike"].map(function (r) {
      return '<button type="button" class="sr-opt" data-role="' + r + '" aria-pressed="' + (r === role) + '"' + (r === "bike" && nobike ? ' disabled aria-describedby="sr-nobike"' : "") + ">" + C.labels[r] + "</button>";
    }).join("") + "</div>" + (nobike ? '<p class="sr-nobike" id="sr-nobike">' + h(nobike) + "</p>" : "");
    var res = changed ? result() : null;
    // What a change adds goes under the buttons, so they stay under the pointer for the next press: the commutes, one
    // line on why, for a street made local what the count leaves out, and the rest behind Details. The local line holds
    // for every block, since none rates worse local than in another role (site/tests/street-roles-official-test.mjs).
    if (changed) {
      var way1 = ride(size), one = !res ? "" : role === "bike" ? bikeAdds() : res.commutes ? way1 : noChange();
      html += '<p class="sr-result">' + (res ? h(moved(res.commutes)) : "Counting\u2026") + "</p>" + (res ? '<p class="sr-line">' + h(one) + "</p>" + (role === "local" ? '<p class="sr-line sr-moves">' + h(MOVES) + "</p>" : "") + '<details class="sr-more"' + (more ? " open" : "") + '><summary>Details</summary><div class="sr-in">'
        + [cars(def, role), one === way1 ? "" : way1, people(res.people), "Citywide figures are rounded to 10,000."].filter(Boolean).map(function (s) { return "<p>" + h(s) + "</p>"; }).join("") + "</div></details>" : "");
    }
    else if (shut && (!st.map || st.cmp)) html += '<p class="sr-fixed">' + (way ? "This side's" : "Its") + " role is fixed because it's closed to private cars.</p>";
    card.innerHTML = html + "</div>";
    // A changed street's reason is shorter. It keeps the default's height, so the buttons under it stay under the pointer.
    var reason = card.querySelector(".sr-why");
    if (reason && !shut && role !== def) {
      var p = reason.closest("p"); p.style.minHeight = p.getBoundingClientRect().height + "px";
      reason.textContent = theirs(why);
    }
  }
  var MOVES = "Our commute count leaves out cars moved to nearby streets, so Local never lowers it.";
  // The card's reason on a street closed to cars: which way it's closed, where only one is, then the role it keeps and
  // why. The two rules that end on the role say it themselves.
  var OTHER = { eastbound: "westbound", westbound: "eastbound", northbound: "southbound", southbound: "northbound" };
  function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); }
  function closed(i, role) {
    var c = S.blocks.cnn[i], k = S.blocks.why[i], way = C.way[c], bus = C.closed[c] === 2, says = k === "art-brp" || k === "par";
    return (way ? cap(way) + " is closed to private cars" : "Closed to private cars") + (bus ? ", though Muni, taxis and commercial vehicles still use it" : "")
      + (says ? "." : bus || way ? ". It stays a " + role + " street here." : ", so it stays a " + role + " street here.") + (way ? " " + cap(OTHER[way]) + " is open." : "")
      + (k === "carfree" ? " The city's street classification still lists it as a main street." : k === "loc" ? "" : k === "brp" && C.met[c]
        ? " It's already the kind of bike route the City's Biking and Rolling Plan calls for." : " " + S.rules[k]);
  }
  // The default role's reason with the reader's own role on the street: what the street is, without the job it no longer has.
  function theirs(t) {
    return t.replace(/, so (it|this one|this street|we) [^.]*\\./, ".").replace(/ (It carries through traffic, with bikes|Collectors space through streets).*$/, "");
  }
  // The share of the stretch that a test holds for, by length.
  function part(test) { var a = 0, b = 0; sel.forEach(function (j) { var ft = len1(j); b += ft; if (test(j)) a += ft; }); return a / b; }
  function isSlow(j) { return S.slow.charAt(j) === "1"; }
  // What a role does to one block's cars, by the build's own rule (street-roles.py role_effect()): a Slow Street today
  // keeps its traffic unless it goes through ("back"); diverters thin a local street's; the model moves no cars to the
  // streets beside it.
  function carsOn(role, j) {
    var B = S.blocks, p = B.plan[j];
    return role === "through" ? (isSlow(j) ? "back" : "through") : isSlow(j) ? "same" : role === "local" || !p || p === "U" ? "local"
      : p === "H" && !B.muni[j] && B.dir[j] < 2 && B.mph[j] <= 25 ? "slow" : "same";
  }
  function traffic(role) {
    var ft = {}, top = null;
    sel.forEach(function (j) {
      var k = carsOn(role, j);
      ft[k] = (ft[k] || 0) + len1(j);
      if (!top || ft[k] > ft[top]) top = k;
    });
    return top;
  }
  function cars(def, role) {
    var k = traffic(role), k0 = traffic(def), as0 = " " + { through: "a through", local: "a local", bike: "a bike" }[def] + " street";
    if (k === "back") {
      var c = C.slowCars[S.blocks.name[sel[0]]];
      return c && c[1] ? "This street gets busier. SFMTA counted about " + sig2(c[0]) + " cars a day before it was a Slow Street and " + sig2(c[1]) + " in 2023."
        : c ? "This street gets busier. SFMTA counted about " + sig2(c[0]) + " cars a day before it was a Slow Street."
        : "This street gets busier. We don't know how much traffic would return.";
    }
    // No street here has a count from before, so the card gives the direction and no percent.
    var now = k === "through" ? "This street gets busier; we can't say by how much."
      : k === "local" ? "This street gets calmer: diverters (barriers that make cars turn) keep through drivers out."
      : k === "slow" ? "This street gets calmer: it becomes a Slow Street."
      : "This street keeps the car traffic it has today.";
    if (k !== k0 && (k0 === "local" || k0 === "slow")) now += " As" + as0 + " it would have fewer cars.";
    // A street that's mostly a Slow Street today keeps its cars as a local street. Its other blocks, which the City's
    // plan would make a Slow Street, lose that, and residents' comfort drops there.
    var lost = k === "same" && k0 === "same" ? sum(function (j) { return carsOn(def, j) === "slow" && carsOn(role, j) !== "slow"; }) : 0;
    if (lost) now = "Most of this street keeps the car traffic it has today. The other " + dist(lost) + " wouldn't become a Slow Street, so it's less comfortable for biking.";
    return now;
  }
  function sum(test) { return sel.reduce(function (t, j) { return t + (test(j) ? len1(j) : 0); }, 0); }
  function dist(ft) { return ft < 1000 ? Math.round(ft / 10) * 10 + " ft" : (ft / 5280).toFixed(1) + " miles"; }
  // Where the bike role would do exactly or nearly what the local one does (the same rule, 95% of the length, as the
  // official maps' "mostly"), the card greys it out and says why.
  function likeLocal() { return part(function (j) { return carsOn("bike", j) === carsOn("local", j) && M.stress("bike", S.blocks, j) === M.stress("local", S.blocks, j); }); }
  function noBike() {
    return !sel.some(function (j) { return S.blocks.plan[j]; }) ? "Bike: the City plans no route here." : likeLocal() >= 0.95 ? "Bike would do the same as Local here." : "";
  }
  // What the bike role adds here over the local one, by the same rules.
  function bikeAdds() {
    var B = S.blocks, k = traffic("bike"), same = likeLocal();
    if (same > 0.5) return "Bike does the same as Local " + (same >= 0.95 ? "here: " : "on most of it: ") + (part(function (j) { return !B.plan[j]; }) > 0.5 ? "the City's plan has no bike route on most of it." : "the City hasn't picked the kind of bike route.");
    if (k === "slow") return "Bike makes this a Slow Street, with fewer cars than Local.";
    if (part(isSlow) > 0.5) return "Bike keeps it a Slow Street.";
    return part(function (j) { return /[SCP]/.test(B.plan[j]); }) > 0.5 ? "Bike keeps today's cars: the plan's separated bikeway keeps bikes apart from them."
      : "Bike keeps today's cars: it adds no diverters on busy streets or Muni lines.";
  }
  // Its bike rating with our network, each block as its own default role and as it is now.
  function rides() {
    var r = { now: [0, 0, 0], was: [0, 0, 0], up: 0, down: 0, won: 0, lost: 0, calm: 0 };
    sel.forEach(function (j) {
      var a = band(M.stress(S.roles[S.blocks.role[j]], S.blocks, j)), b = band(net[j]);
      if (a >= 0) r.was[a] += len1(j);
      if (b >= 0) r.now[b] += len1(j);
      if (b > a) r.up++;
      if (b < a) r.down++;
      if (a > 0 && !b) { r.won++; r.calm += len1(j); }
      if (!a && b > 0) r.lost++;
    });
    return r;
  }
  function ride(len) {
    var r = rides(), top = function (f) { return C.bands[f.indexOf(Math.max.apply(null, f))][1]; }, now = top(r.now), was = top(r.was);
    // The blocks that reach low stress are what opens a route, so the line names them where most of the street doesn't.
    var level = function (t) { return C.bands[1][1] === t ? "3" : "4"; };
    if (r.calm && !r.lost && r.now[0] < Math.max(r.now[1], r.now[2])) return "For biking, most of it " + (now !== was ? "goes from " + level(was) + " to " : "stays ") + level(now) + ", but " + dist(r.calm) + " reach low stress.";
    if (now !== was) return "For biking it goes from \u201c" + was + "\u201d to \u201c" + now + ".\u201d";
    return !r.up && !r.down ? "For biking it stays \u201c" + now + ".\u201d" : "For biking, most of its " + len.replace(/mi$/, "miles") + " stays \u201c" + now + ",\u201d and some blocks get "
      + (!r.down ? "more stressful." : !r.up ? "less stressful." : "more stressful, others less.");
  }
  // Why a change leaves the commute count where it was.
  function noChange() {
    var r = rides();
    if (r.won && r.lost) return "Some blocks open for biking and others close, and the commutes even out.";
    if (r.lost) return "Other low-stress streets connect the same trips.";
    if (r.won) return "Its calmer blocks complete no new route.";
    return !r.now[1] && !r.now[2] ? "It stays low stress for biking either way." : !r.now[0] ? "It's too stressful for biking either way." : r.down ? "Some blocks get calmer, but none reaches low stress." : r.up ? "The blocks that get more stressful weren't low stress before." : "The same blocks stay too stressful for biking.";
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
  // The card goes as near the street as it can without covering the street, the map's title and Share, or its buttons,
  // with room for what a change adds, or for less where that leaves no clear spot. Where nowhere is clear it covers as
  // little of the street as it can: the map never moves for the card. On a phone it sits under the map.
  var room = 0, ROOM = 175, OPEN = 48, GAP = 10, tight = false;   // about the most a change adds, and the least open details show, in pixels
  function walls() {
    var sr = stage.getBoundingClientRect();
    return Array.prototype.map.call(stage.querySelectorAll(".sr-title h1, .sr-title p, .sr-title .share-btn, .maplibregl-ctrl-group"), function (n) {
      var b = n.getBoundingClientRect(); return [b.left - sr.left - 8, b.top - sr.top - 8, b.right - sr.left + 8, b.bottom - sr.top + 8];
    });
  }
  // Points along the street, every few pixels, on screen.
  function line() {
    var W = stage.offsetWidth, H = el.offsetHeight, pts = [];
    sel.forEach(function (i) {
      var run = runs[i].map(function (c) { return map.project(c); });
      for (var k = 1; k < run.length; k++) {
        var a = run[k - 1], b = run[k], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8) || 1;
        for (var m = 0; m <= n; m++) { var x = a.x + (b.x - a.x) * m / n, y = a.y + (b.y - a.y) * m / n; if (x >= 0 && x <= W && y >= 0 && y <= H) pts.push([x, y]); }
      }
    });
    return pts;
  }
  // The best spot for a card ch tall: {l, t, clear}.
  function spot(ch, pts, keep) {
    var W = stage.offsetWidth, H = el.offsetHeight, cw = card.offsetWidth, x0 = W, x1 = 0, y0 = H, y1 = 0, best = null, low = Infinity;
    pts.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    if (!pts.length) { x0 = x1 = W / 2; y0 = y1 = H / 2; }
    for (var t = 8; t <= Math.max(8, H - ch - 8); t += 6) for (var l = 8; l <= Math.max(8, W - cw - 8); l += 12) {
      var cost = Math.hypot(l + cw / 2 - (x0 + x1) / 2, t + ch / 2 - (y0 + y1) / 2);
      if (cost >= low) continue;
      for (var q = 0; q < keep.length; q++) if (l < keep[q][2] && l + cw > keep[q][0] && t < keep[q][3] && t + ch > keep[q][1]) cost += 1e7;
      for (var g = 0; g < pts.length && cost < low; g++) if (pts[g][0] > l - GAP && pts[g][0] < l + cw + GAP && pts[g][1] > t - GAP && pts[g][1] < t + ch + GAP) cost += 1e4;
      if (cost < low) { low = cost; best = { l: l, t: t }; }
    }
    best.clear = low < 1e4 && ch + 16 <= H;
    return best;
  }
  function place() {
    if (narrow.matches || card.hidden) { card.style.left = card.style.top = ""; return; }
    free();
    var keep = walls(), pts = line(), ch = card.offsetHeight - Math.max(0, open() - OPEN), want = Math.max(ch, room), at = spot(want, pts, keep);
    while (!at.clear && want > ch) { want = Math.max(ch, want - 10); at = spot(want, pts, keep); }   // the most room there is
    card.style.left = at.l + "px"; card.style.top = at.t + "px";
    free(); tight = covers(open()); fit();   // nowhere is clear of the street, so the card's next words don't move it again
  }
  // Open details never move the card: where they'd grow over the street, a button or the map's edge, the card keeps the
  // height that's free, at least what it has with them closed, and scrolls inside.
  function open() { return Array.prototype.reduce.call(card.querySelectorAll("details[open] > .sr-in"), function (t, n) { return t + n.offsetHeight; }, 0); }
  function body() { return card.querySelector(".sr-body"); }
  function free() { body().style.maxHeight = ""; body().classList.remove("scrolls"); }
  function fit() {
    free();
    if (narrow.matches || card.hidden || !open()) return;
    var b = body(), px = b.offsetHeight, least = px - open();
    while (covers(0) && px > least) { px = Math.max(least, px - 10); b.style.maxHeight = px + "px"; b.classList.add("scrolls"); }
  }
  // Opened, their first lines show.
  function reveal(d) {
    var b = body(), box = b.getBoundingClientRect(), hid = d.getBoundingClientRect().bottom - box.bottom, shows = d.querySelector(".sr-in").offsetHeight - hid;
    if (b.classList.contains("scrolls") && shows < OPEN) b.scrollTop += Math.min(hid, d.getBoundingClientRect().top - box.top);
  }
  // Whether the card as it stands, less some of its height, is over its street, the title or a button, or past the map's edge.
  function covers(less) {
    var l = card.offsetLeft, t = card.offsetTop, r = l + card.offsetWidth, b = t + card.offsetHeight - less;
    return b > el.offsetHeight || walls().some(function (k) { return l < k[2] - 8 && r > k[0] + 8 && t < k[3] - 8 && b > k[1] + 8; })
      || line().some(function (p) { return p[0] > l - 4 && p[0] < r + 4 && p[1] > t - 4 && p[1] < b + 4; });
  }
  // The card's words changed: it stays where it is unless they, and not its open details, have grown over something.
  function resay() {
    say(); free();
    if (!narrow.matches && !card.hidden && !tight && covers(open())) place(); else fit();
  }
  function pick(i) {
    if (i === null) { sel = []; card.hidden = true; light(); controls(); setUrl(); return; }
    sel = stretch(i); card.hidden = false; say(); room = card.offsetHeight - Math.max(0, open() - OPEN) + (!card.querySelector(".sr-pick") ? 0 : (card.querySelector(".sr-result") ? 0 : ROOM) + (more ? 0 : OPEN)); light(); controls(); place(); setUrl();
    if (model) model();   // a picked street is a step from an edit, so the recount's figures start loading
    if (narrow.matches) {   // bring the card up with room under it for what a change adds, so the buttons can stay put
      // and with the street itself, or its part on the map, kept on screen
      var b = card.getBoundingClientRect(), up = Math.max(boxOf(sel).t + stage.getBoundingClientRect().top, el.getBoundingClientRect().top);
      var by = Math.min(b.top - 8, b.top + room + 8 - window.innerHeight, up - 12);
      if (by > 0 || b.top < 8) window.scrollBy({ top: b.top < 8 ? b.top - 8 : by, behavior: "smooth" });
    }
  }
  function setRole(r) {
    var B = S.blocks;
    sel.forEach(function (j) { var c = B.cnn[j]; if (S.roles[B.role[j]] === r) delete st.edits[c]; else st.edits[c] = r; });
    // That view shows today's streets, which a change doesn't touch, so a change moves to the one that shows it.
    if (st.view === "today" && !st.map && Object.keys(st.edits).length) st.view = "network";
    recount(); controls(); paint(); resay(); setUrl();
  }
  // Opened details stay open while the reader tries other roles.
  card.addEventListener("toggle", function (e) { if (!e.target.classList.contains("sr-others")) more = e.target.open; fit(); if (e.target.open) reveal(e.target); }, true);
  // On a laptop a figure's note opens to the left of the panel, over the map, so the figures it explains stay in view.
  root.addEventListener("click", function (e) {
    var b = e.target.closest(".sr-out .ii"), p = b && document.querySelector('wa-popover[for="' + b.id + '"]');
    if (!p) return;
    p.setAttribute("placement", narrow.matches ? "bottom-start" : "left-start");
    p.setAttribute("distance", narrow.matches ? 6 : Math.round(b.getBoundingClientRect().left - $(".sr-out").getBoundingClientRect().left + 8));
  }, true);
  root.addEventListener("click", function (e) {
    var v = e.target.closest("[data-view]");
    if (v) { st.view = v.dataset.view; if (st.map) show("ours", false); else { controls(); paint(); setUrl(); toMap(); } return; }
    var r = e.target.closest("[data-role]");
    if (r && S) { setRole(r.dataset.role); return; }
    if (e.target.closest(".sr-x")) { pick(null); return; }
    if (e.target.closest("[data-reset]") && S) { st.edits = {}; pick(null); recount(); controls(); paint(); setUrl(); }
  });
  // Escape closes the card, unless it's closing a list or a note that is open over it.
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !e.defaultPrevented && sel.length && !document.querySelector("wa-select[open], wa-popover[open], dialog[open]")) pick(null);
  }, true);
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
  map = sfMap.create(el, { bounds: [[-122.515, 37.708], [-122.357, 37.812]], padding: function () { var t = document.querySelector(".sr-title"); return { top: (t ? t.offsetTop + t.offsetHeight : 0) + 8, bottom: 8, left: 8, right: 8 }; }, maxZoom: 18,
    resetLabel: ["Whole City", "Show the whole city"], onReset: function () { pick(null); },
    // the wheel zooms this map (mapTool below); on a phone the page scrolls past it, so one finger stays with the page
    cooperative: narrow.matches || undefined, locate: false });
  if (!map) return;
  sfMap.keepView(map, setUrl);
  map.on("load", function () {
    dataP.then(function () {
      var before = sfMap.under(map);
      map.addSource("sr", { type: "geojson", data: sfMap.collection(features()) });
      map.addSource("sr-sel", { type: "geojson", data: sfMap.collection([]) });
      map.addSource("sr-name", { type: "geojson", data: sfMap.collection([]) });
      var w = ["interpolate", ["exponential", 1.6], ["zoom"], 11, 0.8, 14, 2.4, 17, 6];
      var w2 = ["interpolate", ["exponential", 1.6], ["zoom"], 11, 3, 14, 6, 17, 12];
      map.addLayer({ id: "sr-selline", type: "line", source: "sr-sel", layout: { "line-join": "round" }, paint: { "line-color": sfMap.token("--ink"), "line-width": 1.5, "line-gap-width": w2 } }, before);
      map.addLayer({ id: "sr-mine", type: "line", source: "sr", filter: ["==", ["get", "e"], 1], layout: { "line-cap": "round" }, paint: { "line-color": sfMap.token("--ink"), "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 11, 3, 14, 5.5, 17, 10] } }, before);
      map.addLayer({ id: "sr-line", type: "line", source: "sr", layout: { "line-cap": "round" }, paint: { "line-color": C.colours.local, "line-width": w } }, before);
      map.addLayer({ id: "sr-selcol", type: "line", source: "sr-sel", layout: { "line-join": "round" }, paint: { "line-color": C.colours.local, "line-width": w2 } }, before);
      map.addLayer({ id: "sr-hit", type: "line", source: "sr", paint: { "line-color": "#000", "line-opacity": 0, "line-width": 14 } });
      // The picked street's name, over its thick line at every zoom. The basemap names small streets only close in, and
      // its own names are too pale to read on the line, so ours goes above them when the basemap arrives.
      var named = { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 14 }, ink = { "text-color": sfMap.token("--ink"), "text-halo-color": "#fff", "text-halo-width": 2 };
      // On a line shorter than its name the name sits just above. The test is feet per letter against 11 px a letter, at
      // 203,000 feet a pixel at zoom 0 here; the wide padding keeps the two from both showing.
      map.addLayer({ id: "sr-name-short", type: "symbol", source: "sr-name", filter: ["all", ["==", ["geometry-type"], "Point"], ["<", ["*", ["get", "k"], ["^", 2, ["zoom"]]], 11 * 203000]], layout: Object.assign({ "text-offset": [0, -1.2], "text-padding": 24 }, named), paint: ink });
      map.addLayer({ id: "sr-name", type: "symbol", source: "sr-name", filter: ["==", ["geometry-type"], "LineString"], layout: Object.assign({ "symbol-placement": "line", "symbol-spacing": 300, "text-padding": 4 }, named), paint: ink });
      map.on("sfbasemap", function () { map.moveLayer("sr-name-short"); map.moveLayer("sr-name"); });
      paint();
      map.on("click", function (e) {
        pick(nearest(e.point));
        at = null; name();   // the card names the street now, so the name goes until the pointer moves
      });
      // The street a click would pick, by name, beside the pointer at every zoom. Touch has no pointer to follow.
      var tip = $(".sr-hover"), at = null, due = false;
      var name = function () {
        due = false;
        var i = at ? nearest(at) : null;
        map.getCanvas().style.cursor = i === null ? "" : "pointer";
        tip.hidden = i === null || !window.matchMedia("(hover: hover)").matches;
        if (tip.hidden) return;
        tip.textContent = label(i);
        tip.style.left = Math.min(at.x + 14, el.offsetWidth - tip.offsetWidth - 6) + "px";
        tip.style.top = Math.max(4, at.y - tip.offsetHeight - 8) + "px";
      };
      map.on("mousemove", function (e) { at = e.point; if (!due) { due = true; requestAnimationFrame(name); } });
      ["mouseout", "dragstart"].forEach(function (k) { map.on(k, function () { at = null; name(); }); });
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
    <p class="sr-lede sr-one">Each street gets one role: through<span> traffic</span>, local<span> trips</span>, or bike<span>s</span>.</p>
    <p class="sr-lede sr-net">With our network: barriers keep through cars off local streets, and the City's planned bike routes are built.</p>
    <div class="sr-show"><h2>Show</h2><div class="sr-views" role="group" aria-label="What the map shows">${VIEWS.map(viewBtn).join("")}</div></div>
    <div class="sr-off ours"><h2>Through streets on${infoButton("sr-off-i", "the official maps")}</h2>
      <wa-select size="small" value="ours" data-map aria-label="Whose through streets the map shows"><wa-option value="ours">Our map</wa-option>${OFFICIAL.map((o) => `<wa-option value="${o.id}">${esc(o.name)}</wa-option>`).join("")}</wa-select>
      <wa-switch size="small" data-cmp>Compare with ours</wa-switch></div>
    <div class="sr-edits"><h2>Your changes</h2><p data-edits>Tap a street to edit</p><button type="button" class="sr-opt" data-reset disabled>Undo My Changes</button><p class="sr-total" data-total aria-live="polite"></p></div>
  </div>
  <div class="sr-stage">
    <div class="map-title sr-title" data-site-share>
      <h1>Estimated Street Roles Map ${EARLY_PREVIEW}</h1>
    </div>
    <div class="glmap sr-map" id="sr-map" role="region" aria-label="Map of San Francisco streets colored by their role or by bike traffic stress"></div>
    <div class="sr-hover" hidden aria-hidden="true"></div>
    <div class="sr-card" hidden aria-live="polite"></div>
  </div>
  <div class="sr-out">
    <p class="sr-q">Commutes with low-stress biking${infoButton("sr-q-i", "commutes with low-stress biking")} <span class="sr-note">of about ${sig2(S0.commuters_in_window)} inside SF</span></p>
    <div class="sr-stats" aria-live="polite">
      <div class="sr-stat lead" data-card="network"><span class="when">With our network</span><span class="big" data-net>${sig2(S0.connected_network)}</span><span class="pct" data-net-span>${span(S0.range.network)}</span></div>
      <div class="sr-stat" data-card="today"><span class="when">Today</span><span class="big">${sig2(S0.connected_today)}</span><span class="pct">${span(S0.range.today)}</span></div>
    </div>
    <div class="sr-trips">
      <p class="sr-q">Residents comfortable reaching daily places${infoButton("sr-t-i", "residents comfortable reaching daily places")} <span class="sr-note">of about ${sig2(RES)}</span></p>
      <table>
        <thead><tr><td></td><th scope="col">Today</th><th scope="col">With our network</th></tr></thead>
        <tbody>
          <tr><th scope="row">Biking</th><td>${sig2(avg(Q0.bike.today))}</td><td data-trip="bike">${sig2(avg(Q0.bike.network))}</td></tr>
          <tr><th scope="row">Walking<span class="sr-note">roles don't change it</span></th>${WALK}</tr>
        </tbody>
      </table>
    </div>
    <ul class="sr-key" data-key></ul>
    <p class="sr-asof"><a href="${ABOUT}">How we measured</a></p>
  </div>
</div>
<ul class="cite" data-for="Street Roles Map" data-how="${ABOUT}"></ul>
<ul class="cite">
  <li><a href="https://data.sfgov.org/d/3psu-pn9h">DataSF street centerlines</a>, the city's street classification</li>
  <li><a href="https://www.sfmta.com/media/41810/download">Biking and Rolling Plan</a>, North Star network</li>
  <li><a href="https://lehd.ces.census.gov/data/lodes/LODES8/ca/od/">Census LODES 2023</a>, SF residents' jobs in SF</li>
  <li><a href="https://www.sfmta.com/media/36093/download?inline">SFMTA's 2023 survey</a> and <a href="https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf">Jensen's models</a>, the comfort score</li>
</ul>
${infoPopover("sr-off-i", OFFICIAL.map((o) => `<a href="${esc(o.url)}">${esc(o.name)}</a>: ${esc(o.when)}`)
    .concat(`The City calls its biggest streets arterials and the next size down collectors.`))}
${infoPopover("sr-q-i", [
    `A route is low stress when every block is rated 1 or 2 out of 4 for the stress of biking beside its cars.`,
    `We count commutes of half a mile to ${S0.bike_max_mi.toFixed(1)} miles.`,
    `The range shows how much rests on getting to a calm street at each end. The low end needs a calm street beside both the home and work blocks. The high end lets a trip go one more block on any street.`,
  ].concat(MARKET.today || []))}
${infoPopover("sr-t-i", [
    `Residents we estimate would be comfortable the whole way, up to ${COMFORT.params.short_min} minutes, to the nearest school, park, library or shops.`,
    `Commutes jump because one fixed block can open a route. Residents rise less: we estimate under half of adults are comfortable sharing quiet streets.`,
  ])}
${WA_HEAD}
${MAP_HEAD}
${SCRIPT}`;
  return page({
    title: "Street Roles Map",
    description: "Every San Francisco street given one role, through, local or bike, with its traffic stress today and with our network, how many commutes inside SF it connects, and how many residents would be comfortable walking or biking to daily places.",
    path,
    body,
    mapTool: true,
    sources: SOURCES,
    dataUpdated,
    monthFirst: true,
  });
}
