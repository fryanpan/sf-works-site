// Street Roles Map: every San Francisco street gets one job (through traffic, local trips or bikes), its bike
// traffic stress today and with those roles and the Biking and Rolling Plan network built, one stat row (commutes
// inside SF connected on low-stress streets, today and with the network), and how many
// residents would be comfortable biking to daily places, today and with the network (lib/comfort.py, the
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
import { CLOSED, MET, WAY, DATA_UPDATED, OURS_DATE, mapDate, OFFICIAL, OFFICIAL_FILE, OFFICIAL_COLOURS, COMPARE_COLOURS, SUMMARY, COMFORT, STREETS_FILE, COMMUTES_FILE, SLOW_INDEX, SLOW_CARS, SLOW_SHARES, MARKET, ROLE_COLOURS, ROLE_LABELS, STRESS_BANDS, SOURCES, sig2, MODEL_SRC } from "../street-roles.mjs";
import { CARD_SRC } from "../street-roles-card.mjs";
import { WORKER_SRC } from "../street-roles-residents.mjs";

export const path = "/transportation/street-roles";
export const file = "transportation/street-roles/index.html";
const ABOUT = `${path}/about`;
const STREETS_PATH = `${path}/streets.json`;
const COMMUTES_PATH = `${path}/commutes.json`;
const RESIDENTS_PATH = `${path}/residents.json`, RESIDENTS_FILE = "site/data/street-roles/residents.json";
const OFFICIAL_PATH = `${path}/official-sources.json`;
const ROOT = nodePath.resolve(import.meta.dirname, "..", "..", "..");

export const dataUpdated = DATA_UPDATED;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// A commute count's range, by how far a trip can go to reach a calm street (street-roles.py RANGE).
const span = ([lo, hi]) => `(${sig2(lo)} to ${sig2(hi)})`;
const Q0 = COMFORT.figures, RES = COMFORT.residents;
const S0 = SUMMARY;
// No walking row: the build counts every walk within the time limit as comfortable, so its walking figure says how many
// residents have places nearby, not how many are comfortable walking to them.
// Beside a figure a change is too small to move, since each is rounded to 10,000.
const SMALL = "Small changes don't show", ROUNDED = "We round each figure to 10,000, so a change under 5,000 doesn't move it.";
const ROUNDED_OURS = "We round the figures with our network to 10,000, so a change under 5,000 doesn't move them.";   // today's commutes are finer
const MOVED = "Rerouted cars aren't counted";   // beside the figure it limits, and nowhere else
const VIEWS = [["roles", "Street roles"], ["today", "How bikeable today"], ["network", "How bikeable with our network"]];

const CSS = `<style>
.sr { width: min(1320px, 100vw - 32px); margin-left: calc(50% - min(660px, 50vw - 16px)); }
/* The title sits on the map, Share beside it (maplibre.mjs MAP_CSS .map-title, the site's standard for a map tool). */

.sr-lede { margin: 0; font-size: 0.86rem; line-height: 1.35; }
.sr-net { margin-top: -10px; }
.sr { display: grid; grid-template-columns: 210px minmax(0, 1fr) 280px; gap: 16px; height: max(520px, calc(100dvh - 120px)); }
.sr h2 { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin: 0 0 5px; font-weight: 600; font-family: inherit; }
.sr-ctl { display: flex; flex-direction: column; gap: 16px; min-height: 0; }
/* The view, role and Undo buttons are Web Awesome's (wa-button, in a wa-button-group), as on the Street Safety map. The
   page gives them their look and size, before Web Awesome draws them too, so nothing moves when it does. A group's buttons
   stand apart, each with its own corners. */
.sr-views, .sr-views::part(base) { display: flex; flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: 3px; }
.sr-views::part(base), .sr-pick::part(base) { flex: 1; min-width: 0; }
.sr-opt { display: block; position: relative; margin: 0; font: inherit; font-size: 0.86rem; font-weight: 400; line-height: 1.3; cursor: pointer; }
.sr-opt:not(:defined), .sr-opt::part(base) { box-sizing: border-box; width: 100%; height: 100%; min-height: 0; padding: 4px 9px; justify-content: flex-start; font: inherit; text-align: left; white-space: normal; border: 1px solid var(--rule); border-radius: 6px; background: var(--paper); color: var(--ink); box-shadow: none; transition: none; cursor: inherit; }
.sr-opt::part(label) { flex: 1; }
.sr-opt:hover:not([disabled]):not([aria-pressed="true"])::part(base) { background: var(--raised); }
.sr-opt[aria-pressed="true"] { font-weight: 600; }
.sr-opt[aria-pressed="true"]:not(:defined), .sr-opt[aria-pressed="true"]::part(base) { background: var(--ink); border-color: var(--ink); color: #fff; }
.sr-opt[disabled] { cursor: default; opacity: 1; }
.sr-opt[disabled]:not(:defined), .sr-opt[disabled]::part(base) { color: var(--grey-light); opacity: 1; }
.sr-opt::part(base):focus-visible { outline: 2px solid var(--seq-3); outline-offset: 2px; }
.sr-edits .sr-opt { width: fit-content; }
.sr-edits p { margin: 0 0 6px; font-size: 0.84rem; line-height: 1.35; min-height: 1.35em; }
.sr-edits .sr-total { margin: 6px 0 0; font-weight: 600; }
.sr-edits .sr-names { margin: 6px 0 0; min-height: 0; color: var(--muted); }
.sr-edits .sr-names:empty { display: none; }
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
.sr-stat .pct { font-size: 0.72rem; color: var(--muted); }
.sr-trips { font-size: 0.84rem; }
.sr-trips .sr-q { margin: 0 0 4px; }
.sr-q span { display: block; }
.sr-out .sr-note { margin: 0; font-size: 0.78rem; font-weight: 400; line-height: 1.35; color: var(--muted); }
.sr-out .sr-trips [data-small] { margin-top: 3px; font-size: 0.74rem; }
.sr-trips table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.sr-trips th, .sr-trips td { padding: 2px 0 2px 6px; text-align: right; font-weight: 400; text-transform: none; letter-spacing: normal; font-size: 0.84rem; }
.sr-trips tbody th { white-space: nowrap; }
.sr-trips th[scope=row] { text-align: left; }
.sr-trips thead th { font-size: 0.76rem; color: var(--muted); }
.sr-trips th[scope=row] { padding-left: 0; }
.sr-trips tbody td { font-weight: 600; }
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
.sr-card { position: absolute; z-index: 4; width: 344px; background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.15); padding: 9px 12px 10px; font-size: 0.83rem; line-height: 1.4; }
.sr-card h3 { font-size: 0.95rem; margin: 0 22px 2px 0; }
.sr-card p { margin: 0 0 6px; }
.sr-card .sr-x { position: absolute; z-index: 1; /* over the words, which come later and may scroll */ top: 4px; right: 6px; border: 0; background: none; font-size: 1.1rem; line-height: 1; cursor: pointer; color: var(--muted); padding: 2px 4px; }
.sr-card .sr-why { color: var(--muted); }
.sr-card .sr-lane { color: var(--ink); }
/* its height is set, since the card is measured before Web Awesome draws the buttons in it */
.sr-card .sr-pick, .sr-card .sr-pick::part(base) { display: flex; align-items: stretch; gap: 4px; height: 28px; }
.sr-card .sr-pick { margin-top: 4px; }
.sr-card .sr-pick .sr-opt { flex: 1; min-width: 0; }
.sr-card .sr-pick .sr-opt:not(:defined), .sr-card .sr-pick .sr-opt::part(base) { padding: 4px 6px; justify-content: center; text-align: center; }
/* the street's original role, on the button's edge so its word stays put */
.sr-card .sr-ours { position: absolute; top: -8px; right: 5px; padding: 0 4px; border-radius: 3px; background: var(--paper); color: var(--muted); font-size: 0.7rem; line-height: 1.3; }
.sr-stat.busy .big, .sr-stat.busy .pct, td.busy { opacity: 0.35; }
/* why a figure didn't move, once for both, in room kept for it so nothing shifts */
[data-small]:not(.on) { visibility: hidden; }
.sr-stat .when { display: flex; justify-content: space-between; gap: 6px; white-space: nowrap; }
.sr-card :is(.sr-fixed, .sr-more p) { margin: 6px 0 0; }
.sr-card :is(.sr-result, .sr-line, .sr-nobike, .sr-more, .sr-rate) { margin: 4px 0 0; }
.sr-card .sr-nobike { color: var(--muted); }
.sr-card :is(.sr-in, .sr-rest, .sr-lines) { display: flow-root; }
.sr-card .scrolls { position: relative; overflow-y: auto; overscroll-behavior: contain; }   /* fit(): what doesn't have room scrolls. The box has no paper of its own: one that does can blank the map behind it. */
/* the last line of what scrolls fades while there's more under it (cue()) */
.sr-card .sr-fade { display: none; position: relative; height: 0; }
.sr-card .sr-fade.on { display: block; }
.sr-card .sr-fade::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 26px; background: linear-gradient(to bottom, rgba(255,255,255,0), var(--paper)); pointer-events: none; }
.sr-card .sr-result { font-weight: 700; font-size: 0.92rem; line-height: 1.3; }
.sr-card .sr-more, .sr-card .sr-more[open] { border: 0; padding: 0; background: none; box-shadow: none; }
.sr-card .sr-more summary, .sr-card .sr-more[open] summary { cursor: pointer; color: var(--muted); width: fit-content; margin: 0; padding: 0; border: 0; }
/* an official map on its own says nothing about bikes, so our bike figures go */
.sr.alone :is(.sr-net, .sr-one) { visibility: hidden; }   /* nor does it give streets our roles. Hidden, not gone, so the controls under them stay put */
.sr-out.alone > :is(.sr-q, .sr-stats, .sr-trips) { display: none; }
.sr-hover { position: absolute; z-index: 5; pointer-events: none; padding: 2px 7px; border-radius: 4px; background: var(--ink); color: #fff; font-size: 0.8rem; line-height: 1.4; white-space: nowrap; }
.sr-hover[hidden] { display: none; }
@keyframes sr-pulse { from { background-color: #dce6f7; } to { background-color: transparent; } }
.sr-pulse { animation: sr-pulse 1.2s ease-out; }
@media (prefers-reduced-motion: reduce) { .sr-pulse { animation: none; outline: 2px solid var(--seq-3); } }
@media (max-width: 760px) {
  .sr-title { right: 8px; }
  /* over the bay, between the piers and Hunters Point, not over the city's southeast. Whole City shows once there's
     somewhere to come back from. */
  .sr-stage .glmap .maplibregl-ctrl-top-right { top: auto; bottom: 28%; }
  .sr-stage .glmap .maplibregl-ctrl-top-right .maplibregl-ctrl-group:not(.sf-reset) { flex-direction: column; }
  .sr-stage .glmap .maplibregl-ctrl-top-right .maplibregl-ctrl-group:not(.sf-reset) button + button { border-left: 0; border-top: 1px solid #ddd; }
  .sr-stage .glmap .sf-reset { position: absolute; right: 0; top: 100%; margin-top: 0; }
  .sr-stage .glmap.home .sf-reset { visibility: hidden; }
  .sr { grid-template-columns: minmax(0, 1fr); height: auto; gap: 10px; }
  .sr-ctl h2 { display: none; }
  .sr-views, .sr-views::part(base) { flex-direction: row; gap: 4px; }
  .sr-opt, .sr-opt::part(base) { min-height: 44px; }
  .sr-card .sr-pick, .sr-card .sr-pick::part(base) { height: 44px; }
  .sr-views .sr-opt { flex: 1 1 auto; font-size: 0.78rem; line-height: 1.2; }
  .sr-views .sr-opt:not(:defined), .sr-views .sr-opt::part(base) { padding: 3px 7px; justify-content: center; text-align: center; }
  .sr-stage .glmap .maplibregl-ctrl-group button, .sr-stage .glmap.sr-map .maplibregl-ctrl-group button { width: 44px; height: 44px; }
  .sr-stage .glmap.sr-map .sf-reset button { width: auto; }
  .sr-title .share-btn { min-width: 44px; min-height: 44px; justify-content: center; }
  .sr-off wa-select::part(combobox) { min-height: 44px; }
  .sr-edits { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; }
  .sr-edits .sr-total { flex: 1 0 100%; min-height: 0; }
  .sr-edits .sr-names { display: none; }   /* no room for them here */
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
  .sr-map { height: 45vh; }   /* short enough that the main figure is on the first screen */
  /* the map, its key, the picked street's card, the tap hint with Undo, what our network means, the views, the
     commutes, then the comfort figures. The list of official maps comes
     last, but moves up under the views while one shows, so it and Compare stay in view with the map. */
  .sr-ctl, .sr-out { display: contents; }
  .sr-out > .sr-key { order: 1; }
  .sr > .sr-card { order: 2; }
  .sr-ctl > .sr-edits { order: 3; }
  .sr-ctl > .sr-net { order: 4; }
  .sr-ctl > .sr-show { order: 5; }
  .sr-out > .sr-q { order: 6; }
  .sr-out > .sr-stats { order: 7; }
  .sr-q .sr-note > span { display: inline; }
  .sr-q .sr-moved::before { content: "· "; }
  /* the commutes' note keeps every note a phone shows; How we measured has the length of a commute */
  wa-popover[for=sr-q-i] li:last-child { display: none; }
  .sr-out > .sr-trips { order: 9; }
  .sr-out > .sr-asof { order: 10; margin: 0; font-size: 0.84rem; }
  .sr-out > .sr-asof a { display: inline-block; padding: 14px 0; }
  .sr-ctl > .sr-off { order: 11; }
  .sr.official .sr-ctl > .sr-off { order: 5; }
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
  .sr-stat .big { font-size: 1.8rem; }
}
</style>`;

// Words that name our network until the reader changes a street, and their changes after.
const YOURS = (t) => t.replace("our network", "your changes"), yours = (t) => `data-ours="${esc(t)}" data-yours="${esc(YOURS(t))}"`;
const viewBtn = ([k, l]) => `<wa-button size="small" appearance="outlined" class="sr-opt" data-view="${k}"${k === "network" ? " " + yours(l) : ""} aria-pressed="${k === "roles"}">${esc(l)}</wa-button>`;
const roleKey = Object.keys(ROLE_LABELS).filter((r) => r !== "walk").map((r) => `<li><i style="background:${ROLE_COLOURS[r]}"></i>${ROLE_LABELS[r]}</li>`).join("");

const CONFIG = {
  colours: ROLE_COLOURS, labels: ROLE_LABELS, bands: STRESS_BANDS, total: S0.commuters_in_window,
  own: OFFICIAL_COLOURS, compare: COMPARE_COLOURS, official: OFFICIAL.map((o) => ({ id: o.id, name: o.name, date: mapDate(o), classes: o.classes })), oursDate: OURS_DATE(), closed: CLOSED, met: MET, way: WAY, slow: SLOW_INDEX, slowCars: SLOW_CARS, slowShares: SLOW_SHARES, busier: Math.round(100 * (COMFORT.factor_basis.through - 1)),
  network: S0.connected_network, residents: RES, biking: Q0.bike.network, range: S0.range.network, views: VIEWS.map((v) => v[0]),
};

const SCRIPT = `<script type="application/json" id="sr-config">${inlineJson(CONFIG)}</script>
<script type="text/plain" id="sr-worker">${WORKER_SRC}</script>
<script>
(function () {
  var C = JSON.parse(document.getElementById("sr-config").textContent);
  var M = ${MODEL_SRC}, words = null;
  var root = document.querySelector("[data-sr]"), el = document.getElementById("sr-map"), stage = root.querySelector(".sr-stage");
  var card = root.querySelector(".sr-card"), narrow = window.matchMedia("(max-width: 760px)");
  var $ = function (s) { return root.querySelector(s); }, $$ = function (s) { return Array.prototype.slice.call(root.querySelectorAll(s)); };
  var title0 = root.querySelector(".sr-title h1").firstChild, TITLE = title0.nodeValue;   // the title's words, before its tag
  var date0 = root.querySelector(".sr-title .data-updated"), DATE = date0.textContent;
  var KEY = "sfworks.street-roles.edits";
  var S = null, W = null, model = null, modelP = null, map = null, runs = null, nodeBlocks = null, net = null, count = C.network, sel = [], comf = 0, late = 0;
  var more = false;   // whether the card shows its details
  var undone = null;   // the changes Undo took off, which the same button puts back until the next change
  var O = null, officialP = null, official = null, ready = false, counting = false, layerKey = null, layerNow = null;
  var st = { view: "roles", edits: {}, map: "", cmp: false };   // map: the official map showing, or ours; cmp: compared with ours
  // On a phone the card goes below the map's key, which is outside the map's own box.
  function dock() { if (narrow.matches) stage.after(card); else stage.appendChild(card); }
  dock(); narrow.addEventListener("change", function () { dock(); controls(); place(); });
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
    net = S.blocks.cnn.map(function (_, i) { return stressNow(i); });
    counting = true; land();
    if (!counting) return;
    $$("[data-card=network], [data-trip=bike]").forEach(function (n) { n.classList.add("busy"); });
    // a count that takes a moment says so in its place, so no figure from before the change stays up
    clearTimeout(late); late = setTimeout(function () {
      if (counting) { $("[data-net]").textContent = $("[data-trip=bike]").textContent = "Counting\u2026"; $("[data-net-span]").textContent = ""; small(); }
    }, 300);
  }
  // The counts for the changes as they stand are in: the figures, the card and the panel take them together.
  function land() {
    var now = counts(st.edits);
    if (!now || !counting) return;
    clearTimeout(late); count = now[0]; comf = now[1]; counting = false;
    $$(".busy").forEach(function (n) { n.classList.remove("busy"); });
    figures(); controls();
    if (sel.length) resay();
  }
  // The two citywide counts with a set of changes: commutes connected, and residents comfortable biking beyond our
  // default roles' figure. Kept by the changes they're for, and null while the worker is at it.
  var held = {}, asked = {};
  function counts(edits) {
    var k = JSON.stringify(edits);
    if (k === "{}") return [C.network, 0];
    if (!held[k] && !asked[k]) {
      asked[k] = true;
      model().then(function () { W.postMessage({ key: k, edits: edits }); }, function () {
        asked = {}; $$(".busy").forEach(function (n) { n.classList.remove("busy"); }); clearTimeout(late); figures();
        $("[data-total]").textContent = ""; $("[data-edits]").textContent = "The street data did not load. Reload the page to try again.";
      });
    }
    return held[k] || null;
  }
  function counted(e) {
    var d = e.data;
    delete asked[d.key]; held[d.key] = [d.commutes, d.residents, d.moves];
    if (counting) land(); else if (sel.length && !card.hidden) resay();
    total();
  }
  function changedNames() {
    var names = {}, B = S.blocks;
    if (!cnnIx) { cnnIx = {}; B.cnn.forEach(function (c, i) { cnnIx[c] = i; }); }
    Object.keys(st.edits).forEach(function (c) { var i = cnnIx[c]; if (i !== undefined) names[title(B.name[i]) || "Unnamed street"] = 1; });
    return Object.keys(names).sort(function (a, b) { return a.localeCompare(b, "en", { numeric: true }); });
  }
  function changedCount() { return changedNames().length; }
  // The first five by name, then how many more.
  function named() { var l = changedNames(); return l.slice(0, 5).join(", ") + (l.length > 5 ? " and " + (l.length - 5) + " more" : ""); }
  function streetsChanged() { var k = changedCount(); return k === 1 ? "1 street" : k + " streets"; }
  // All the changes counted together, in the panel, so the result outlives the card. While the card is open on the only
  // change, the card has it.
  function total() {
    var none = !S || !Object.keys(st.edits).length || (st.map && !st.cmp) || (sel.length && JSON.stringify(without(sel)) === "{}"), t = none || counting ? "" : words.total(Math.round(count - C.network), comf, changedCount() > 1);
    // with another change made, but the open card's street behind nearly all of it, the panel says that and not the
    // card's figures again
    var own = t && sel.length && result(), same = own && words.total(own.commutes, own.people, false) === words.total(Math.round(count - C.network), comf, false);
    if (same) t = own.commutes || own.people ? "Nearly all from " + label(sel[0]) + "." : "";
    $("[data-total]").textContent = none || same && !t ? "" : t || "Counting\u2026";
  }
  // A brief tint on a figure that just changed, so a reader sees the recount land.
  function pulse(node, moved) {
    if (!moved) return;
    node.classList.remove("sr-pulse"); void node.offsetWidth; node.classList.add("sr-pulse");
  }
  // Web Awesome doesn't pass a button's pressed state, or why it's off, to the real button inside it, which is the one a
  // screen reader meets.
  function pressed(box) {
    Array.prototype.forEach.call(box.querySelectorAll("wa-button[aria-pressed]"), function (b) {
      customElements.whenDefined("wa-button").then(function () { return b.updateComplete; }).then(function () {
        var real = b.shadowRoot && b.shadowRoot.querySelector("button"); if (!real) return;
        real.setAttribute("aria-pressed", b.getAttribute("aria-pressed"));
        var why = b.hasAttribute("disabled") && card.querySelector(".sr-nobike"); if (why) real.setAttribute("aria-description", why.textContent);
      });
    });
  }
  // ---- the page around the map ----
  function controls() {
    $$("[data-view]").forEach(function (b) { b.setAttribute("aria-pressed", String(!st.map && b.dataset.view === st.view)); });
    pressed(root);
    var on = layer();
    $(".sr-out").classList.toggle("alone", !!st.map && !st.cmp);
    $(".sr-off").classList.toggle("ours", !st.map);
    root.classList.toggle("official", !!st.map); root.classList.toggle("alone", !!st.map && !st.cmp);
    if (ready) { mapSel.value = st.map || "ours"; cmpSw.checked = st.cmp; }
    var n = Object.keys(st.edits).length;
    $("[data-reset]").toggleAttribute("disabled", !n && !undone); $("[data-reset]").textContent = !n && undone ? "Restore" : "Undo My Changes";
    $("[data-names]").textContent = n && S ? named() : "";
    $$("[data-yours]").forEach(function (b) { var t = n ? b.dataset.yours : b.dataset.ours; if (b.textContent !== t) b.textContent = t; });
    total();
    $("[data-edits]").textContent = !n ? (!st.map ? (narrow.matches ? "Zoom in, tap a street" : "Tap a street to edit") : st.cmp ? "Tap a colored street" : "Compare with ours to edit") : !S ? "Loading your changes" : "You changed " + streetsChanged();
    title0.nodeValue = st.map ? "Through Streets: " + source().name + (st.cmp ? " and Ours" : "") + " " : TITLE;
    date0.textContent = st.map ? source().date + (st.cmp ? ". " + C.oursDate : "") : DATE;
    var mine = n ? '<li class="mine"><i></i>' + (st.view === "today" && !st.map ? "Your changes, not included" : "Changed by you") + "</li>" : "";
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
  var FADE = '<div class="sr-fade"></div>';   // follows each part of the card that can scroll
  // What each map calls a block, for its card; ours too, unless the role buttons under the list already show it.
  function says(i, buttons, why) {
    var row = function (a, b) { return "<li><span>" + h(a) + "</span><span>" + h(b) + "</span></li>"; };
    // the class that covers most of the stretch, and whether it covers all of it
    var most = function (o) {
      var by = [0, 0, 0], sum = 0, top = 0;
      sel.forEach(function (j) { by[+O.class[o.id].charAt(j)] += words.len1(j); sum += words.len1(j); });
      by.forEach(function (ft, k) { if (ft > by[top]) top = k; });
      var part = by[top] < 0.95 * sum;
      if (!top && part) top = by[2] > by[1] ? 2 : 1;
      return top ? (!part ? "" : by[top] > sum / 2 ? "Mostly " : "Partly ") + (part ? o.classes[top - 1].toLowerCase() : o.classes[top - 1]) : "Not marked";
    };
    var line = function (o) { return row(o.name, most(o)); }, list = function (l) { return '<ul class="sr-says">' + l.join("") + "</ul>"; };
    if (!buttons) return list([row("Our map", C.labels[roleOf(i)])].concat(C.official.map(line)));
    // compared, the card also has our roles to change, so our reason and the maps that aren't on screen wait behind their own line
    return list([line(source())]) + '<details class="sr-more sr-others"><summary>Our reason, other maps</summary><div class="sr-in"><p class="sr-why">' + h(why) + "</p>" + list(C.official.filter(function (o) { return o.id !== st.map; }).map(line)) + "</div>" + FADE + "</details>";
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
    var rest = without(sel), b = counts(rest);
    if (counting || !b) return null;
    return { commutes: Math.round(count - b[0]), people: words.residents(comf - b[1]), only: JSON.stringify(rest) === "{}", moves: (counts(st.edits) || [])[2] };
  }
  function sfMapToken(t) { return window.sfMap ? sfMap.token(t) : "var(" + t + ")"; }
  function figures() {
    [["[data-trip=bike]", shown(C.biking, comf, C.residents)], ["[data-net]", shown(C.network, count - C.network, C.total)]].forEach(function (f, i) {
      var n = $(f[0]), was = figs[i]; n.textContent = figs[i] = f[1];
      pulse(i ? n.closest(".sr-stat") : n, was !== f[1]);
    });
    $("[data-net-span]").textContent = span(count);
    small();
  }
  var figs = [shown(C.biking, 0, C.residents), shown(C.network, 0, C.total)];
  // Under both citywide figures, why one that a change is too small to move didn't.
  function small() {
    $("[data-small]").classList.toggle("on", !counting && [words ? words.residents(comf) : 0, count - C.network].some(function (n) { n = Math.round(n); return !!n && !(Math.round(n / 1e4) * 1e4); }));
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
    names();
  }
  // The picked street's name, written on its line wherever there's room, by our own hand: the map's own way needs one
  // unbroken line that hardly bends, and a street drawn as two sides, or with a kink, never gave it one. Each name sits
  // on a part of the street that shows, turned the way the street runs there, clear of the card, the title and the
  // buttons. A street too short on screen for its name gets it beside its end.
  function names() {
    if (!map || !map.getSource("sr-name") || map.isMoving()) return;   // moveend writes them once the map stops
    var n = sel.length ? title(S.blocks.name[sel[0]]) : "", out = [];
    if (n) {
      var W = el.offsetWidth, H = el.offsetHeight, wide = 8.6 * n.length + 8, half = wide / 2, pts = line(6), keep = walls(2);
      if (!narrow.matches && !card.hidden) keep.push([card.offsetLeft - 2, card.offsetTop - 2, card.offsetLeft + card.offsetWidth + 2, card.offsetTop + card.offsetHeight + 2]);
      var gr = el.getBoundingClientRect(), credit = el.querySelector(".maplibregl-ctrl-attrib"), cr = credit && credit.getBoundingClientRect();
      if (cr) keep.push([cr.left - gr.left - 2, cr.top - gr.top - 2, cr.right - gr.left + 2, cr.bottom - gr.top + 2]);   // the map's credits, along its foot
      // whether a name centred at x, y and turned by a lies on the map and clear of everything over it
      var clear = function (x, y, a) {
        var c = Math.cos(a), s = Math.sin(a);
        for (var t = -4; t <= 4; t++) for (var v = -1; v <= 1; v++) {
          var px = x + t / 4 * half * c - v * 9 * s, py = y + t / 4 * half * s + v * 9 * c;
          if (px < 2 || py < 2 || px > W - 2 || py > H - 2 || keep.some(function (k) { return px > k[0] && px < k[2] && py > k[1] && py < k[3]; })) return false;
        }
        return true;
      };
      var found = [];
      pts.forEach(function (p, i) {
        if (i % 2) return;
        // the street within half a name of here: its middle, the way it runs and how far it strays from straight
        var mx = 0, my = 0, xx = 0, xy = 0, yy = 0, near = pts.filter(function (q) { return Math.abs(q[0] - p[0]) <= half && Math.hypot(q[0] - p[0], q[1] - p[1]) <= half; }), k = near.length;
        near.forEach(function (q) { mx += q[0] / k; my += q[1] / k; });
        near.forEach(function (q) { var x = q[0] - mx, y = q[1] - my; xx += x * x; xy += x * y; yy += y * y; });
        var a = Math.atan2(2 * xy, xx - yy) / 2, c = Math.cos(a), s = Math.sin(a), lo = 0, hi = 0, off = 0;
        near.forEach(function (q) { var x = q[0] - p[0], y = q[1] - p[1], u = x * c + y * s; lo = Math.min(lo, u); hi = Math.max(hi, u); off += Math.abs((q[1] - my) * c - (q[0] - mx) * s) / k; });
        if (hi < 0.8 * half || lo > -0.8 * half) return;
        var d = (my - p[1]) * c - (mx - p[0]) * s, x = p[0] - d * s, y = p[1] + d * c;   // midway between a divided street's sides
        if (clear(x, y, a)) found.push([off, x, y, a]);
      });
      // on a street the name would hide half of or more, it goes beside the line instead, where there's room
      var xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; }), long = pts.length ? Math.hypot(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys)) : 0;
      if (long < 2 * wide) found = found.map(function (f) {
        var nx = -17 * Math.sin(f[3]), ny = 17 * Math.cos(f[3]);
        return [[f[0], f[1] - nx, f[2] - ny, f[3]], [f[0], f[1] + nx, f[2] + ny, f[3]]].filter(function (g) { return clear(g[1], g[2], g[3]); })[0] || f;
      });
      found.sort(function (a, z) { return a[0] - z[0]; });
      found.forEach(function (f) { if (out.length < 6 && !out.some(function (o) { return Math.hypot(o[1] - f[1], o[2] - f[2]) < Math.max(300, wide + 60); })) out.push(f); });
      if (!out.length && pts.length) {
        var by = function (k, w) { return pts.reduce(function (a, b) { return (b[k] - a[k]) * w > 0 ? b : a; }); }, up = by(1, -1), down = by(1, 1), left = by(0, -1), right = by(0, 1), mid = pts[pts.length >> 1];
        [[up[0], up[1] - 17], [down[0], down[1] + 17], [right[0] + half + 9, right[1]], [left[0] - half - 9, left[1]], [mid[0] + half + 12, mid[1]], [mid[0] - half - 12, mid[1]], [mid[0], mid[1] - 17], [mid[0], mid[1] + 17], [down[0], down[1] + 34], [left[0] - half - 40, left[1]], [down[0], down[1] + 60], [up[0], up[1] - 40]].concat(pts.map(function (p) { return [p[0], p[1] - 17]; }), pts).some(function (p) {
          // a name wider than the room beside the street slides along until it's on the map
          var x = Math.max(half + 3, Math.min(W - half - 3, p[0])); return clear(x, p[1], 0) && out.push([0, x, p[1], 0]);
        });
      }
    }
    map.getSource("sr-name").setData(sfMap.collection(out.map(function (o) {
      var at = map.unproject([o[1], o[2]]); return { type: "Feature", properties: { n: n, a: o[3] * 180 / Math.PI }, geometry: { type: "Point", coordinates: [at.lng, at.lat] } };
    })));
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
  // S.rules gives each role's reason. The plan's routes don't say what follows from being one.
  function rule(k) { return k === "brp" ? S.rules[k].replace(/\\.$/, ", so it's a bike street.") : S.rules[k]; }
  // The card's words, written into the card, or into another box of its width to measure what a change could add (fake).
  function say(to, fake) {
    to = to || card;
    // The card speaks for the reason that covers most of the stretch. A divided street's two sides count half each,
    // unless the card is about one side alone.
    var B = S.blocks, ft = 0, by = {}, i = sel[0];
    sel.forEach(function (j) { ft += C.way[B.cnn[j]] ? B.ft[j] : words.len1(j); by[B.why[j]] = (by[B.why[j]] || 0) + words.len1(j); });
    sel.forEach(function (j) { if (by[B.why[j]] > by[B.why[i]]) i = j; });
    var role = roleOf(i), def = S.roles[B.role[i]], shut = C.closed[B.cnn[i]], buttons = def !== "walk" && !shut && (!st.map || st.cmp);
    var size = ft < 1000 ? Math.round(ft / 10) * 10 + " ft" : (ft / 5280).toFixed(ft < 52800 ? 1 : 0) + " mi", len = size;
    var changed = sel.some(function (j) { return st.edits[B.cnn[j]]; }), slow = words.part(sel, words.isSlow);
    len += slow > 0.9 ? ", a Slow Street today" : slow > 0.5 ? ", mostly a Slow Street today" : "";
    var way = C.way[B.cnn[i]], why = shut ? closed(i, role) : (way ? words.cap(way) + " is open to private cars. " + words.cap(OTHER[way]) + " is closed to them. " : "") + rule(B.why[i]), plans = shut || def === "walk" ? "" : words.plans(sel, why);
    if (plans) why = why.replace(/ Collectors space through streets .*$/, "");   // the bikeway takes that sentence's room, so the card still fits beside its street
    var nobike = role === "bike" || def === "bike" ? "" : words.noBike(sel);
    var html = '<button type="button" class="sr-x" aria-label="Close">\\u00d7</button><div class="sr-body"><h3>' + h(label(i)) + "</h3>"
      + (st.map && O ? "<p>" + len + "</p>" + says(i, buttons, why + plans) + (!buttons && (st.cmp || shut || way) ? '<p class="sr-why">' + h(why + plans) + "</p>" : "") : "<p>" + len + ". <span class=\\"sr-why\\">" + h(why + plans) + "</span></p>");
    // An official map on its own doesn't move with our roles, so its card has no buttons to change them.
    if (buttons) html += '<wa-button-group class="sr-pick" label="Role for this street">' + ["through", "local", "bike"].map(function (r) {
      var ours = changed && r === def, face = C.labels[r] + (ours ? '<span class="sr-ours">Ours</span>' : "");
      return '<wa-button size="small" appearance="outlined" class="sr-opt" data-role="' + r + '" aria-pressed="' + (r === role) + '"' + (r === "bike" && nobike ? " disabled" : "") + (ours ? ' title="Our role. Press to undo this street."' : "") + ">" + face + "</wa-button>";
    }).join("") + "</wa-button-group>";
    // Why Bike is greyed out, under the buttons, or in Details once there's a result to read first.
    var res = changed ? fake || result() : null, off = nobike && buttons ? '<p class="sr-nobike" id="sr-nobike">' + h(nobike) + "</p>" : "";
    // In the two bike views, the street's own rating there. It's under the buttons, so changing the view never moves them.
    if (fake || (!st.map && st.view !== "roles")) html += '<p class="sr-rate">' + h(words.rating(sel, function (j) { return def === "walk" ? null : st.view === "today" ? B.today[j] : stressNow(j); }, st.view === "today" ? "today" : Object.keys(st.edits).length ? "with your changes" : "with our network")) + "</p>";
    if (!res) html += off;
    // What a change adds goes under the buttons, so they stay under the pointer for the next press: the larger of the
    // two counts, the other one, why, and the rest behind Details (street-roles-card.mjs).
    if (changed) {
      var w = res && words.change(sel, role, res), p = function (t, c) { return "<p" + (c ? ' class="' + c + '"' : "") + ">" + h(t) + "</p>"; };
      html += !w ? p("Counting\u2026", "sr-result") : p(w.lead, "sr-result") + '<div class="sr-rest"><div class="sr-lines">' + w.lines.concat(st.map && words.bikeway(sel) || []).map(function (t) { return p(t, "sr-line"); }).join("")
        + "</div>" + FADE + '<details class="sr-more"' + (more || fake ? " open" : "") + '><summary>Details</summary><div class="sr-in">' + w.details.map(function (t) { return p(t); }).join("") + off + "</div></details></div>";
    }
    else if (shut && (!st.map || st.cmp)) html += '<p class="sr-fixed">' + (way ? "This side's" : "Its") + " role is fixed because it's closed to private cars.</p>";
    to.innerHTML = html + "</div>" + FADE;
    if (!fake) pressed(to);
    // A changed street's reason leaves out the job it no longer has, and says the plan's separated bikeway comes with any
    // role. It has the height of the longer of the two, so the buttons under it stay under the pointer.
    var reason = to.querySelector(".sr-why"), lane = shut || def === "walk" ? "" : words.bikeway(sel);
    if (reason && !shut && (role !== def || lane)) {
      var p = reason.closest("p"), was = reason.innerHTML, tall = p.getBoundingClientRect().height;
      reason.innerHTML = h(theirs(why)) + (lane && !st.map ? ' <span class="sr-lane">' + h(lane) + "</span>" : "");
      p.style.minHeight = Math.max(tall, p.getBoundingClientRect().height) + "px";
      if (role === def) reason.innerHTML = was;
    }
  }
  // The card's reason on a street closed to cars: which way it's closed, where only one is, then the role it keeps and
  // why. The two rules that end on the role say it themselves.
  var OTHER = { eastbound: "westbound", westbound: "eastbound", northbound: "southbound", southbound: "northbound" };
  function closed(i, role) {
    var c = S.blocks.cnn[i], k = S.blocks.why[i], way = C.way[c], bus = C.closed[c] === 2, says = k === "art-brp" || k === "par";
    return (way ? words.cap(way) + " is closed to private cars" : "Closed to private cars") + (bus ? ", though Muni, taxis and commercial vehicles still use it" : "")
      + (says ? "." : bus || way ? ". It stays a " + role + " street here." : ", so it stays a " + role + " street here.") + (way ? " " + words.cap(OTHER[way]) + " is open." : "")
      + (k === "carfree" ? " The city's street classification still lists it as a main street." : k === "loc" ? "" : k === "brp" && C.met[c]
        ? " It's already the kind of bike route the City's Biking and Rolling Plan calls for." : " " + S.rules[k]);
  }
  // The default role's reason with the reader's own role on the street: what the street is, without the job it no longer has.
  function theirs(t) {
    return t.replace(/^\\w+ Street, [\\w ]+ away, carries the through traffic[^.]*\\. /, "").replace(/, so (it|this one|this street|we|South Van Ness Avenue,)('s)? [^.]*\\./, ".").replace(/ Diverters, .*$/, "").replace(/, and diverters, .*$/, ".").replace(/ (It carries through traffic, with bikes|Collectors space through streets).*$/, "");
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
  // with room for the most it can say in any role with its details open, or for the most there is where that leaves no
  // clear spot. So it's placed once: a role, a count or Details never moves it. Where nowhere is clear it covers as
  // little of the street as it can: the map never moves for the card. On a phone it sits under the map.
  var room = 0, ROOM = 215, OPEN = 48, REST = 66, GAP = 10;   // about the most a change adds on a phone, the least open details show, and the least that's left under a result, in pixels
  // The card's height at its tallest: every role the street can take, whichever way the two counts go.
  function tallest() {
    var B = S.blocks, def = S.roles[B.role[sel[0]]], had = st.edits, rest = without(sel), only = JSON.stringify(rest) === "{}", most = card.offsetHeight - spare(), box = card.cloneNode(false);
    if (!card.querySelector(".sr-pick")) return most;
    // every changed block's comfort score, or most of them, falling, falling to today's, or rising
    var moves = function (m, most) { var o = {}; sel.forEach(function (j, k) { if (!most || k % 4) o[B.cnn[j]] = m; }); return o; };
    var LESS = [[9, 7, 5], [9, 5, 5]].reduce(function (l, m) { return l.concat(moves(m), moves(m, true)); }, []), SAME = [moves([5, 5, 5])], MORE = [moves([5, 9, 5]), moves([5, 9, 5], true)];
    box.removeAttribute("aria-live"); box.style.visibility = "hidden"; stage.appendChild(box);
    ["through", "local", "bike"].forEach(function (r) {
      if (r === def || (r === "bike" && words.noBike(sel))) return;
      st.edits = Object.assign({}, rest); sel.forEach(function (j) { st.edits[B.cnn[j]] = r; });
      (r === "through" ? [-1] : [1, -1]).forEach(function (way) {
        [[6400, 0], [0, 400], [210, 400], [4000, 400], [0, 0]].forEach(function (n) {
          (!n[1] ? SAME : way < 0 ? LESS : MORE).forEach(function (moves) {
            say(box, { commutes: way * n[0], people: way * n[1], only: only, moves: moves }); most = Math.max(most, box.offsetHeight);
          });
        });
      });
    });
    st.edits = had; box.remove();
    return most;
  }
  function walls(gap) {
    if (gap === undefined) gap = 8;
    var sr = stage.getBoundingClientRect();
    return Array.prototype.map.call(stage.querySelectorAll(".sr-title h1, .sr-title p, .sr-title .share-btn, .maplibregl-ctrl-group"), function (n) {
      var b = n.getBoundingClientRect(); return [b.left - sr.left - gap, b.top - sr.top - gap, b.right - sr.left + gap, b.bottom - sr.top + gap];
    });
  }
  // Points along the street, every few pixels, on screen.
  function line(step) {
    var W = stage.offsetWidth, H = el.offsetHeight, pts = [];
    sel.forEach(function (i) {
      var run = runs[i].map(function (c) { return map.project(c); });
      for (var k = 1; k < run.length; k++) {
        var a = run[k - 1], b = run[k], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (step || 8)) || 1;
        for (var m = 0; m <= n; m++) { var x = a.x + (b.x - a.x) * m / n, y = a.y + (b.y - a.y) * m / n; if (x >= 0 && x <= W && y >= 0 && y <= H) pts.push([x, y]); }
      }
    });
    return pts;
  }
  // The best spot for a card ch tall, with this much more of the map under it: {l, t, clear}.
  function spot(ch, pts, keep, under) {
    var W = stage.offsetWidth, H = el.offsetHeight - (under || 0), cw = card.offsetWidth, x0 = W, x1 = 0, y0 = H, y1 = 0, best = null, low = Infinity;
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
    var keep = walls(), pts = line(), ch = card.offsetHeight - spare(), want = Math.max(ch, room), at = spot(want, pts, keep);
    if (!at.clear && want > ch) {   // the most room there is
      at = spot(ch, pts, keep);
      for (var lo = ch, hi = want; at.clear && hi - lo > 6;) { var mid = (lo + hi) / 2, s = spot(mid, pts, keep); if (s.clear) { lo = mid; at = s; } else hi = mid; }
    }
    // No room for what details need when opened: clear of the street without them, on the map with
    // them if that can be.
    if (!at.clear && spare() < 0) { at = spot(ch + spare(), pts, keep, -spare()); if (!at.clear) at = spot(ch + spare(), pts, keep); }
    card.style.left = at.l + "px"; card.style.top = at.t + "px";
    fit(); names();
  }
  // Open details never move the card: where they'd grow over the street, a button or the map's edge they take the height
  // that's free, at least their first lines, and scroll inside it, so the street's name and its buttons stay in view.
  // On a changed street what scrolls is what's under the result, from its top, so the reason still shows: the lines alone
  // while Details is closed, so its own line always shows, and all of it once it's open.
  function ins() { return Array.prototype.slice.call(card.querySelectorAll("details[open] > .sr-in")); }
  function open() { return ins().reduce(function (t, n) { return t + n.offsetHeight; }, 0); }
  // The height the card could give up with its details open, or, below zero, what they'd need at least once opened.
  function box(n) { return n.closest(".sr-rest") || n; }
  function spare() { return open() ? Math.max(0, open() - OPEN) : card.querySelector(".sr-more") ? -OPEN : 0; }
  function free() { Array.prototype.forEach.call(card.querySelectorAll(".sr-in, .sr-lines, .sr-rest, .sr-body"), function (n) { n.style.maxHeight = ""; n.classList.remove("scrolls"); }); }
  // Fades the end of each part that scrolls while there's more under it.
  function cue() {
    Array.prototype.forEach.call(card.querySelectorAll(".sr-fade"), function (f) {
      var n = f.previousElementSibling, kept = n.querySelector(".sr-rest.scrolls"), s = n.classList.contains("scrolls") ? n : n.classList.contains("sr-body") && kept;
      f.classList.toggle("on", !!s && s.scrollHeight - s.scrollTop - s.clientHeight > 3);
    });
  }
  function fit() { trim(); cue(); }
  function trim() {
    free();
    if (narrow.matches || card.hidden) return;
    var less = 0, most = Math.max(0, spare());
    while (less < most && covers(less)) less = Math.min(most, less + 10);
    ins().forEach(function (n) {
      var b = box(n), px = b.offsetHeight;
      if (!less) return;
      b.style.maxHeight = px - less + "px"; b.classList.add("scrolls"); b.tabIndex = 0; less = 0;
    });
    // Still over the street, details or not: what's under the result scrolls too, where that clears it.
    var rest = card.querySelector(".sr-rest"), under = rest && (rest.querySelector("details[open]") ? rest : rest.querySelector(".sr-lines")), had = under && under.offsetHeight;
    var least = under && REST - (rest.offsetHeight - had);   // with Details' own line, never less than REST
    if (under && covers(0)) {
      for (less = 0; had - less > least && covers(less);) less = Math.min(had - least, less + 10);
      if (!covers(less)) { under.style.maxHeight = had - less + "px"; under.classList.add("scrolls"); under.tabIndex = 0; }
    }
    // Past the map's edge all the same: what's under the result gives up the rest, so the title and the buttons stay whole.
    var body = card.querySelector(".sr-body"), by = card.offsetTop + card.offsetHeight + 1 - el.offsetHeight;
    if (by > 0 && under && under.offsetHeight > least) {
      under.style.maxHeight = Math.max(least, under.offsetHeight - by) + "px"; under.classList.add("scrolls"); under.tabIndex = 0;
      by = card.offsetTop + card.offsetHeight + 1 - el.offsetHeight;
    }
    if (by > 0) { body.style.maxHeight = body.offsetHeight - by + "px"; body.classList.add("scrolls"); body.tabIndex = 0; }
  }
  // Whether the card as it stands, less some of its height, is over its street, the title or a button, or past the map's edge.
  function covers(less) {
    var l = card.offsetLeft, t = card.offsetTop, r = l + card.offsetWidth, b = t + card.offsetHeight - less;
    return b > el.offsetHeight || walls().some(function (k) { return l < k[2] - 8 && r > k[0] + 8 && t < k[3] - 8 && b > k[1] + 8; })
      || line().some(function (p) { return p[0] > l - 4 && p[0] < r + 4 && p[1] > t - 4 && p[1] < b + 4; });
  }
  // The card's words changed: it stays where it is.
  function resay() { say(); fit(); names(); }
  function pick(i) {
    if (i === null) { sel = []; card.hidden = true; light(); controls(); setUrl(); return; }
    sel = stretch(i); card.hidden = false; say(); room = !narrow.matches ? tallest() : card.offsetHeight - spare() + (card.querySelector(".sr-pick") && !card.querySelector(".sr-result") ? ROOM : 0); light(); controls(); place(); setUrl();
    if (model) model();   // a picked street is a step from an edit, so the recount's figures start loading
    if (narrow.matches) {   // bring the card up with room under it for what a change adds, so the buttons can stay put
      // and with the street itself, or its part on the map, kept on screen
      var b = card.getBoundingClientRect(), up = Math.max(boxOf(sel).t + stage.getBoundingClientRect().top, el.getBoundingClientRect().top);
      var by = Math.min(b.top - 8, b.top + room + 8 - window.innerHeight, up - 12);
      if (by > 0 || b.top < 8) window.scrollBy({ top: b.top < 8 ? b.top - 8 : by, behavior: "smooth" });
    }
  }
  function setRole(r) {
    var B = S.blocks; undone = null;
    sel.forEach(function (j) { var c = B.cnn[j]; if (S.roles[B.role[j]] === r) delete st.edits[c]; else st.edits[c] = r; });
    // That view shows today's streets, which a change doesn't touch, so a change moves to the one that shows it.
    if (st.view === "today" && !st.map && Object.keys(st.edits).length) st.view = "network";
    recount(); controls(); paint(); resay(); setUrl();
  }
  // Opened details stay open while the reader tries other roles. Opening them where the card is short of room scrolls
  // to their first lines, and closing them puts everything back at its top.
  card.addEventListener("toggle", function (e) {
    var d = e.target, was = more, body = card.querySelector(".sr-body");
    if (!d.classList.contains("sr-others")) more = d.open;
    fit(); names();
    var b = d.closest(".sr-rest"); body.scrollTop = 0;
    if (!b) return;
    b.scrollTop = 0;
    // the least that shows two lines of them, to the top of a sentence, so none is cut
    var need = !d.open || was ? 0 : d.offsetTop + d.querySelector("summary").offsetHeight + Math.min(44, d.querySelector(".sr-in").offsetHeight) - b.clientHeight;
    if (need > 0) b.scrollTop = Array.prototype.map.call(b.querySelectorAll(".sr-line, .sr-more"), function (n) { return n.offsetTop; }).filter(function (t) { return t >= need; })[0] || d.offsetTop;
    cue();
  }, true);
  card.addEventListener("scroll", cue, true);
  var NOTE = 380;   // room for the longest note on a phone, in pixels
  // On a laptop a figure's note opens to the left of the panel, over the map, so the figures it explains stay in view.
  root.addEventListener("click", function (e) {
    var b = e.target.closest(".sr-out .ii"), p = b && document.querySelector('wa-popover[for="' + b.id + '"]');
    if (!p) return;
    var at = b.getBoundingClientRect();
    p.setAttribute("placement", narrow.matches ? "bottom-start" : "left-start");
    if (!narrow.matches) { p.setAttribute("distance", Math.round(at.left - $(".sr-out").getBoundingClientRect().left + 8)); return; }
    // On a phone it opens under the figures it explains, with the page brought up first where there's no room there.
    var figs = $(b.id === "sr-t-i" ? ".sr-trips" : ".sr-stats").getBoundingClientRect(), by = Math.min(figs.bottom + NOTE - window.innerHeight, at.top - 12);
    if (by > 0) window.scrollBy({ top: by, behavior: "instant" });
    p.setAttribute("distance", Math.round(figs.bottom - at.bottom + 6));
  }, true);
  root.addEventListener("click", function (e) {
    var v = e.target.closest("[data-view]");
    if (v) { st.view = v.dataset.view; if (st.map) show("ours", false); else { controls(); paint(); if (sel.length) resay(); setUrl(); toMap(); } return; }
    var r = e.target.closest("[data-role]");
    if (r && S) { setRole(r.dataset.role); return; }
    if (e.target.closest(".sr-x")) { pick(null); return; }
    if (e.target.closest("[data-reset]") && S) {
      var back = undone; undone = Object.keys(st.edits).length ? st.edits : null; st.edits = undone ? {} : back || {};
      pick(null); recount(); controls(); paint(); setUrl();
    }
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
  // The map draws from streets.json alone. The commutes and the residents (about 610 KB compressed) are read only to
  // recount a reader's edits, so they load at the first tap on a street or with a link that carries edits, and a worker
  // reads and counts them, so the map never waits for a count.
  // Bryan, 2026-12-05: "Every page on site must work quickly on mobile."
  model = function () {
    if (!modelP) {
      var text = function (k) { return fetch(href(k)).then(function (r) { if (!r.ok) throw new Error(k + " " + r.status); return r.text(); }); };
      modelP = Promise.all([text("commutes"), text("residents"), dataP]).then(function (d) {
        W = new Worker(URL.createObjectURL(new Blob([document.getElementById("sr-worker").textContent], { type: "text/javascript" })));
        W.onmessage = counted;
        W.postMessage({ S: { blocks: S.blocks, nodes: S.nodes, roles: S.roles }, commutes: d[0], residents: d[1], slow: C.slow, shares: C.slowShares, network: C.network });
      });
      modelP.catch(function () { modelP = null; });
    }
    return modelP;
  };
  official = function () {
    if (!officialP) { officialP = load(href("official")).then(function (d) { O = d; }); officialP.catch(function () { officialP = null; }); }
    return officialP;
  };
  var dataP = (st.map ? Promise.all([load(href("streets")), official()]).then(function (d) { return d[0]; }) : load(href("streets"))).then(function (d) {
    S = d; words = (${CARD_SRC})(S, C, M);
    runs = sfMap.decode(S.lines);
    var B = S.blocks;
    nodeBlocks = []; for (var n = 0; n < S.nodes; n++) nodeBlocks.push([]);
    for (var i = 0; i < B.cnn.length; i++) { nodeBlocks[B.a[i]].push(i); nodeBlocks[B.b[i]].push(i); }
    net = B.cnn.map(function (_, i) { return stressNow(i); });
    if (Object.keys(st.edits).length) recount();
    controls();
  });
  dataP.catch(function (e) { if (window.console) console.warn("street roles:", e && e.message); $("[data-edits]").textContent = "The street data did not load. Reload the page to try again."; });
  var CITY = [[-122.515, 37.708], [-122.357, 37.812]], pad = function () { var t = document.querySelector(".sr-title"); return { top: (t ? t.offsetTop + t.offsetHeight : 0) + 8, bottom: 8, left: 8, right: 8 }; };
  map = sfMap.create(el, { bounds: CITY, padding: pad, maxZoom: 18,
    resetLabel: ["Whole City", "Show the whole city"], onReset: function () { pick(null); },
    // the wheel zooms this map (mapTool below); on a phone the page scrolls past it, so one finger stays with the page
    cooperative: narrow.matches || undefined, locate: false });
  if (!map) return;
  sfMap.keepView(map, setUrl);
  // whether the whole city is what shows
  var atHome = function () {
    var c = map.cameraForBounds(CITY, { padding: pad() }), a = c && map.project(c.center), b = map.project(map.getCenter());
    el.classList.toggle("home", !!c && Math.abs(c.zoom - map.getZoom()) < 0.05 && Math.hypot(a.x - b.x, a.y - b.y) < 6);
  };
  map.on("moveend", atHome); map.on("resize", atHome); atHome();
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
      // The picked street's name (names()). The basemap names small streets only close in, and its own names are too pale
      // to read on the line, so ours goes above them when the basemap arrives.
      map.addLayer({ id: "sr-name", type: "symbol", source: "sr-name", layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Bold"], "text-size": 14, "text-max-width": 99, "text-rotate": ["get", "a"], "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": sfMap.token("--ink"), "text-halo-color": "#fff", "text-halo-width": 2 } });
      map.on("sfbasemap", function () { map.moveLayer("sr-name"); });
      map.on("moveend", names); map.on("resize", names);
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
      el.srPick = function (cnn) { pick(S.blocks.cnn.indexOf(cnn)); };   // for the test that names every street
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
    { path: RESIDENTS_PATH, file: RESIDENTS_PATH.slice(1), html: raw(RESIDENTS_FILE), sitemap: false },
    { path: OFFICIAL_PATH, file: OFFICIAL_PATH.slice(1), html: raw(OFFICIAL_FILE), sitemap: false },
  ];
}

export function render() {
  const body = `${CSS}
<link rel="sr-streets" href="${STREETS_PATH}"><link rel="sr-commutes" href="${COMMUTES_PATH}"><link rel="sr-residents" href="${RESIDENTS_PATH}"><link rel="sr-official" href="${OFFICIAL_PATH}">
<div class="sr" data-sr>
  <div class="sr-ctl">
    <p class="sr-lede sr-one">Each street gets one role: through<span> traffic</span>, local<span> trips</span>, or bike<span>s</span>.</p>
    <p class="sr-lede sr-net">With our network: barriers keep through cars off local streets, and the City's planned bike routes are built.</p>
    <div class="sr-show"><h2>Show</h2><wa-button-group class="sr-views" orientation="vertical" label="What the map shows">${VIEWS.map(viewBtn).join("")}</wa-button-group></div>
    <div class="sr-off ours"><h2>Through streets on${infoButton("sr-off-i", "the official maps")}</h2>
      <wa-select size="small" value="ours" data-map aria-label="Whose through streets the map shows"><wa-option value="ours">Our map</wa-option>${OFFICIAL.map((o) => `<wa-option value="${o.id}">${esc(o.name)}</wa-option>`).join("")}</wa-select>
      <wa-switch size="small" data-cmp>Compare with ours</wa-switch></div>
    <div class="sr-edits"><h2>Your changes</h2><p data-edits>Tap a street to edit</p><wa-button size="small" appearance="outlined" class="sr-opt" data-reset disabled>Undo My Changes</wa-button><p class="sr-names" data-names></p><p class="sr-total" data-total aria-live="polite"></p></div>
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
    <p class="sr-q">Commutes with low-stress biking${infoButton("sr-q-i", "commutes with low-stress biking")} <span class="sr-note"><span>of about ${sig2(S0.commuters_in_window)} inside SF</span> <span class="sr-moved">${MOVED}</span></span></p>
    <div class="sr-stats" aria-live="polite">
      <div class="sr-stat lead" data-card="network"><span class="when"><span ${yours("With our network")}>With our network</span></span><span class="big" data-net>${sig2(S0.connected_network)}</span><span class="pct" data-net-span>${span(S0.range.network)}</span></div>
      <div class="sr-stat" data-card="today"><span class="when"><span>Today</span><span>${MARKET.range}</span></span><span class="big">${sig2(S0.connected_today)}</span><span class="pct">${span(S0.range.today)}</span></div>
    </div>
    <div class="sr-trips">
      <p class="sr-q">Residents comfortable reaching daily places${infoButton("sr-t-i", "residents comfortable reaching daily places")} <span class="sr-note">of about ${sig2(RES)}</span></p>
      <table>
        <thead><tr><td></td><th scope="col">Today</th><th scope="col" ${yours("With our network")}>With our network</th></tr></thead>
        <tbody>
          <tr><th scope="row">Biking</th><td>${sig2(Q0.bike.today)}</td><td data-trip="bike">${sig2(Q0.bike.network)}</td></tr>
        </tbody>
      </table>
      <p class="sr-note" data-small>${SMALL}</p>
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
    `The low end of the range needs a calm street beside both home and work. The high end lets a trip go one more block on any street.`,
    `Barriers on local streets would move some cars to nearby streets. We don't count those cars, so these figures may run high.`,
  ].concat(MARKET.today || [], ROUNDED_OURS, `We count commutes of half a mile to ${S0.bike_max_mi.toFixed(1)} miles.`))}
${infoPopover("sr-t-i", [
    `Residents we estimate would be comfortable the whole way, up to ${COMFORT.params.short_min} minutes, to the nearest grocery store, shopping street, park, library, elementary school or high school. It's an average over these six kinds of place, each counted by how often people go.`,
    `Commutes jump because one fixed block can open a route. Residents rise less: we estimate under half of adults are comfortable sharing quiet streets.`,
    `The two counts follow different rules, so one can move without the other. A commute needs every block to be low stress. Residents count by the comfort of their route's least comfortable block.`,
    ROUNDED,
  ])}
${WA_HEAD}
${MAP_HEAD}
${SCRIPT}`;
  return page({
    title: "Street Roles Map",
    description: "Every San Francisco street given one role, through, local or bike, with its traffic stress today and with our network, how many commutes inside SF it connects, and how many residents would be comfortable biking to daily places.",
    path,
    body,
    mapTool: true,
    sources: SOURCES,
    dataUpdated,
    monthFirst: true,
  });
}
