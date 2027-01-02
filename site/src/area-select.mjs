// The Region selector the site's maps share: All of San Francisco, then the 11 Supervisor districts in number order,
// then the 41 analysis neighborhoods A to Z (Bryan, 2026-12-04: "Sort areas by showing all first, then districts, then
// neighborhoods"), in a Web Awesome popover that opens with a box filtering the list as you type. First written for the
// Street Safety map (transportation-street-safety.mjs); the side-street traffic map uses it too (Bryan, 2026-12-13:
// "replace it with a 'Region' selector like the other maps that let you pick district and neighborhood or all of SF").
//
// API:
//   areaControl({ draw, label })   the control's markup: a field button (#ss-area-btn) opening the popover, whose
//                                  options are .ss-opt with data-value "all", "district:<n>" or the neighborhood's name
//                                  with spaces as "_", and data-label the name shown. draw adds "An area you draw on
//                                  the map" (the Street Safety map only). label is the field's label, "Area" by default.
//   areaOptions()                  the same choices as data: [{ value, label, group }] with group "all", "district" or
//                                  "hood", for a page that scopes its own data to one.
//   AREA_CSS                       styles for a page without the Street Safety panel's own (which scope them to .ss-panel)
//   AREA_JS                        a script defining areaPicker(onPick): wires the options and the type-to-filter box,
//                                  closes the popover on a pick and calls onPick(value, label). The Street Safety map
//                                  keeps its own, which also handles drawing an area.
//   AREA_FILTER_JS                 a script defining areaFilter(opts, q, labelOf, offered), which every copy of the type-to-filter
//                                  box uses (it's inside AREA_JS). It knows the everyday names an area holds, such as Dogpatch in
//                                  Potrero Hill (area-names.json, tools/neighborhoods/area-names.py), and says which option Enter can
//                                  pick: the only one left, or the one whose name was typed in full. Otherwise Enter only goes to the
//                                  first of the choices, so "sunset" picks neither Inner Sunset nor Sunset/Parkside by itself.
// The districts and neighborhoods are the Street Safety map's own data (safety-map/index.mjs districtsData(),
// hoodNames()).

import fs from "node:fs";
import { districtsData, hoodNames } from "./safety-map/index.mjs";

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// The two long lists, Area and Cause, open with a box that filters them as you type (Bryan, 2026-11-19, thread
// eoy1gx0chxho). Web Awesome 3.14 has no combobox, so it is a text input at the top of the dropdown: it matches anywhere
// in a name, ignoring case; up and down move through what's left, Enter picks, Escape closes.
export const findBox = (id, list, label) => `<input type="search" class="ss-find" id="${id}" role="combobox" aria-controls="${list}" aria-expanded="true" aria-autocomplete="list" autocomplete="off" spellcheck="false" enterkeyhint="done" placeholder="${label}" aria-label="${label}">`;
const areaOpt = (v, l) => `<div role="option" class="ss-opt" id="ss-area-o-${String(v).replace(/[^A-Za-z0-9]/g, "_")}" data-value="${esc(String(v).replace(/ /g, "_"))}" data-label="${esc(l)}" aria-selected="false">${esc(l)}</div>`;

export function areaOptions() {
  return [{ value: "all", label: "All of San Francisco", group: "all" }]
    .concat(districtsData().map((d) => +d.district).sort((a, b) => a - b).map((n) => ({ value: `district:${n}`, label: `District ${n}`, group: "district" })))
    .concat(hoodNames().slice().sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n.replace(/ /g, "_"), label: n, group: "hood" })));
}

export function areaControl({ draw = false, label = "Area" } = {}) {
  return `<div class="ss-area-field"><p class="ss-lab" id="ss-area-lab">${esc(label)}</p>
    <div class="ss-area-row"><button type="button" class="ss-field-open" id="ss-area-btn" aria-describedby="ss-area-lab" aria-haspopup="listbox"><span data-area-label>All of San Francisco</span><wa-icon library="system" name="chevron-down" variant="solid"></wa-icon></button><wa-button size="small" appearance="plain" data-clear-area aria-label="Clear the area" hidden>&#215;</wa-button></div>
    <wa-popover for="ss-area-btn" placement="bottom-start" without-arrow class="ss-pop ss-find-pop ss-area-pop">${findBox("ss-area-find", "ss-area-list", "Search neighborhoods or districts")}
      <div role="listbox" id="ss-area-list" class="ss-list" aria-labelledby="ss-area-lab">${areaOpt("all", "All of San Francisco")}${draw ? areaOpt("draw", "An area you draw on the map") : ""}<hr class="ss-sep">
        <div role="group" class="ss-grp" aria-labelledby="ss-grp-dist"><p class="ss-grp-h" id="ss-grp-dist">Supervisor districts</p>${districtsData().map((d) => +d.district).sort((a, b) => a - b).map((n) => areaOpt(`district:${n}`, `District ${n}`)).join("")}</div>
        <div role="group" class="ss-grp" aria-labelledby="ss-grp-hood"><p class="ss-grp-h" id="ss-grp-hood">Neighborhoods</p>${hoodNames().slice().sort((a, b) => a.localeCompare(b)).map((n) => areaOpt(n, n)).join("")}</div></div>
      <p class="ss-none" hidden>No neighborhood or district matches.</p></wa-popover></div>`;
}

/** The same dropdown over any list: a field button (#ss-<key>-btn) whose popover filters as you type. groups: [{title, items:
 * [{value, label}]}]. Wire it with areaPicker(onPick, key, only), after AREA_CSS and AREA_JS. */
export function findPicker({ key, label, find, none, groups }) {
  const o = (x) => `<div role="option" class="ss-opt" id="ss-${key}-o-${esc(x.value)}" data-value="${esc(x.value)}" data-label="${esc(x.label)}" aria-selected="false">${esc(x.label)}</div>`;
  return `<div class="ss-area-field"><p class="ss-lab" id="ss-${key}-lab">${esc(label)}</p>
    <div class="ss-area-row"><button type="button" class="ss-field-open" id="ss-${key}-btn" aria-describedby="ss-${key}-lab" aria-haspopup="listbox"><span data-${key}-label></span><wa-icon library="system" name="chevron-down" variant="solid"></wa-icon></button></div>
    <wa-popover for="ss-${key}-btn" placement="bottom-start" without-arrow class="ss-pop ss-find-pop ss-${key}-pop">${findBox(`ss-${key}-find`, `ss-${key}-list`, find)}
      <div role="listbox" id="ss-${key}-list" class="ss-list" aria-labelledby="ss-${key}-lab">${groups.map((g, i) => `<div role="group" class="ss-grp" aria-labelledby="ss-${key}-g${i}"><p class="ss-grp-h" id="ss-${key}-g${i}">${esc(g.title)}</p>${g.items.map(o).join("")}</div>`).join("")}</div>
      <p class="ss-none" hidden>${esc(none)}</p></wa-popover></div>`;
}

export const AREA_CSS = `
.ss-lab { margin: 0 0 4px; font-size: 12px; font-weight: 600; color: #4b5563; }
.ss-area-row { display: flex; align-items: center; gap: 4px; }
.ss-field-open { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 4px; font: inherit; font-size: 14px; color: #15181c; text-align: left; min-height: 32px; padding: 3px 8px 3px 10px; border: 1px solid #c2c7cf; border-radius: 6px; background: #fff; cursor: pointer; }
.ss-field-open > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
wa-popover.ss-pop { --max-width: min(340px, calc(100vw - 24px)); }
wa-popover.ss-pop::part(body) { width: min(320px, calc(100vw - 24px)); max-height: min(60vh, 440px); overflow-y: auto; overscroll-behavior: contain; padding: 0 10px 10px; }
.ss-find { position: sticky; top: 0; z-index: 1; display: block; width: 100%; box-sizing: border-box; margin: 0 0 4px; padding: 6px 8px; font: inherit; font-size: 16px; border: 1px solid #c2c7cf; border-radius: 6px; background: #fff; box-shadow: 0 -10px 0 #fff; }
@media (min-width: 760px) { .ss-find { font-size: 14px; } }
.ss-list .ss-opt { padding: 5px 8px; border-radius: 4px; font-size: 14px; line-height: 1.3; cursor: pointer; }
.ss-list .ss-opt:hover, .ss-list .ss-opt.ss-active { background: #eef1f5; }
.ss-list .ss-opt[aria-selected="true"] { font-weight: 600; }
.ss-list .ss-grp-h { margin: 6px 0 2px; padding: 0 8px; font-size: 11px; font-weight: 600; color: #6b7280; text-transform: uppercase; letter-spacing: 0.04em; }
.ss-list .ss-sep { border: 0; border-top: 1px solid #e3e5e8; margin: 4px 0; }
.ss-none { margin: 4px 0; font-size: 14px; color: #6b7280; }
@media (max-width: 760px) { .ss-field-open { min-height: 44px; } .ss-list .ss-opt { min-height: 44px; display: flex; align-items: center; box-sizing: border-box; } }
`;

// area -> its everyday names: [name] a short form of its own, [name, 1] one wholly inside it, [name, 0] one only partly inside
const AREA_NAMES = {};
for (const [name, areas] of Object.entries(JSON.parse(fs.readFileSync(new URL("./area-names.json", import.meta.url), "utf8"))))
  for (const [area, x] of Object.entries(areas)) (AREA_NAMES[area] ||= []).push(x.how === "same" ? [name] : [name, x.how === "whole" ? 1 : 0]);

export const AREA_FILTER_JS = `
var AREA_NAMES = ${JSON.stringify(AREA_NAMES)};
// a name as it's compared: no case, accents, apostrophes or other marks, no "the" in front; full: St., Mt. and Ft. in full
function areaPlain(t, full) {
  t = String(t).toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f'\\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/^the /, "");
  return full ? t.replace(/\\bst\\b/g, "saint").replace(/\\bmt\\b/g, "mount").replace(/\\bft\\b/g, "fort") : t;
}
// Shows the options that match q and hides the rest. An option found by a name other than its own says which. labelOf: an
// option's name; offered: whether it's offered at all. Gives { n: how many show, sure: the one Enter picks, or null }
function areaFilter(opts, q, labelOf, offered) {
  var raw = q.trim().toLowerCase(), a = areaPlain(raw), b = areaPlain(raw, true), shown = [], own = [], named = [];
  opts.forEach(function (o) {
    var label = labelOf(o), at = areaPlain(label), found = null;
    var hit = !raw || label.toLowerCase().indexOf(raw) >= 0 || !!a && (at.indexOf(a) >= 0 || areaPlain(label, true).indexOf(b) >= 0);
    if (a) (AREA_NAMES[label] || []).forEach(function (x) {
      var s = areaPlain(x[0]), f = areaPlain(x[0], true), full = s === a || f === b;
      if (full && x[1] !== 0) named.push(o);
      if (((" " + s).indexOf(" " + a) >= 0 || (" " + f).indexOf(" " + b) >= 0) && (!found || full)) found = x;
    });
    var on = (hit || !!found) && (!offered || offered(o)), also = o.querySelector(".ss-also");
    o.style.display = on ? "" : "none"; if (on) shown.push(o);
    if (on && a && (at === a || String(o.dataset.value).toLowerCase() === raw)) own.push(o);
    if (!also) { also = document.createElement("span"); also.className = "ss-also"; also.style.cssText = "font-size:12px;font-weight:400;color:#5b6470"; o.appendChild(also); }
    also.textContent = on && !hit && found.length > 1 ? "\\u00a0 " + (found[1] ? "includes " : "includes part of ") + found[0] : "";
  });
  named = named.filter(function (o) { return shown.indexOf(o) >= 0; });
  return { n: shown.length, sure: !raw ? null : shown.length === 1 ? shown[0] : own.length ? (own.length === 1 ? own[0] : null) : named.length === 1 ? named[0] : null };
}
`;

export const AREA_JS = AREA_FILTER_JS + `
// key: which dropdown, "area" when left out; only: (value) => whether an option is offered now
function areaPicker(onPick, key, only) {
  key = key || "area";
  var pop = document.querySelector(".ss-" + key + "-pop"), input = document.getElementById("ss-" + key + "-find"), list = document.getElementById("ss-" + key + "-list");
  var opts = function () { return [].slice.call(list.querySelectorAll(".ss-opt")); }, act = null;
  function pick(o) { pop.open = false; onPick(o.dataset.value, o.dataset.label); }
  function show(v) {
    var o = opts().filter(function (x) { return x.dataset.value === v; })[0] || opts()[0];
    opts().forEach(function (x) { x.setAttribute("aria-selected", x === o ? "true" : "false"); });
    document.querySelector("[data-" + key + "-label]").textContent = o.dataset.label;
  }
  function run() {
    var q = input.value.trim(), got = areaFilter(opts(), q, function (o) { return o.dataset.label; }, only && function (o) { return only(o.dataset.value); });
    var sep = list.querySelector(".ss-sep"); if (sep) sep.style.display = q ? "none" : "";
    [].forEach.call(list.querySelectorAll(".ss-grp"), function (g) { g.style.display = [].some.call(g.querySelectorAll(".ss-opt"), function (o) { return o.style.display !== "none"; }) ? "" : "none"; });
    pop.querySelector(".ss-none").hidden = got.n > 0;
    setAct(got.sure);
  }
  function setAct(o) { if (act) act.classList.remove("ss-active"); act = o; if (o) { o.classList.add("ss-active"); o.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", o.id); } else input.removeAttribute("aria-activedescendant"); }
  list.addEventListener("click", function (e) { var o = e.target.closest(".ss-opt"); if (o) pick(o); });
  input.addEventListener("input", run);
  input.addEventListener("keydown", function (e) {
    var vis = opts().filter(function (o) { return o.style.display !== "none"; }), i = vis.indexOf(act);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAct(vis[Math.max(0, Math.min(vis.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))] || null); }
    else if (e.key === "Enter") { e.preventDefault(); if (act) pick(act); else if (input.value.trim() && vis[0]) setAct(vis[0]); }   // several choices: the first is marked, and a second Enter takes it
  });
  pop.addEventListener("wa-show", function () { input.value = ""; run(); });
  pop.addEventListener("wa-after-show", function () { if (!matchMedia("(pointer: coarse)").matches) input.focus(); });
  return { show: show };
}
`;
