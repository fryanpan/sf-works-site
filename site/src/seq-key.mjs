// The site's key for a sequential scale with a slider on it: the steps' colours side by side in one bar, a slider
// whose thumb sits under the lowest step shown, each step's short label, and optional rows of counts under the steps.
// Steps the slider hides are faded, and the map behind the key hides its features under the chosen step. Bryan,
// 2026-12-06, on the Muni crowding map's key: "Let's please have a standard component for sequential ranges and add a
// slider to let me filter and just show the worst crowding." The comfort map's scale (Bryan, same day: "Show the whole
// scale horizontally with a range slider. To be more compact.") was the first of these; both now draw this one, so
// they look and behave alike. Per docs/product/tool-ux-guidelines.md the slider is the key, not a second control.
//
// Used by the Muni dashboard's crowding map (src/muni-peak-maps.mjs, server-rendered with seqKeyHtml, wired with
// window.seqKey.bind) and the comfort map (tools/travel/comfort-map.html's scaleLegend(), which calls
// window.seqKey.render; src/pages/transportation-comfort-map.mjs and the generator's standalone build put SEQ_KEY_HEAD
// in at the template's __SEQ_KEY__). Colours come from the caller, sampled from one sequential ramp so lightness
// carries the order.
//
// Options (one object, the same on the server and in the browser):
//   id      the slider's element id
//   colors  one colour per step, lightest (or least) first
//   labels  each step's short label under the bar ("<35", "35", ... "90+")
//   titles  each step's full range, for hover and screen readers ("35 to 50%")
//   level   the lowest step shown, 0 for all
//   show    the slider row's heading (default "Show"); false for no heading column at all, as on the comfort map
//           (Bryan, 2026-12-06: "no need to show the 'show' part"), when the slider takes `aria` as its label
//   rows    optional [[heading, [one count per step], extra class]], drawn as rows under the labels
//   text    optional (level) => the slider's aria-valuetext

/**
 * The key's inner HTML. Written in plain ES5 so the browser runs this same function (SEQ_KEY_JS sends its source):
 * the server's first paint and the browser's redraw can't drift apart.
 */
export function seqKeyHtml(o) {
  var n = o.colors.length, level = o.level || 0, esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var off = function (k) { return k < level ? " off" : ""; };
  var title = function (k) { return o.titles ? ' title="' + esc(o.titles[k]) + '"' : ""; };
  var text = o.text ? o.text(level) : level ? (o.titles ? o.titles[level] : o.labels[level]) + " and up" : "All";
  var head = o.show !== false, h = head ? "<span></span>" : "";
  for (var k = 0; k < n; k++) h += '<span class="sk-c' + (k === 0 ? " first" : "") + (k === n - 1 ? " last" : "") + off(k) + '" style="background:' + o.colors[k] + '"' + title(k) + "></span>";
  h += (head ? '<span class="sk-h"><label for="' + o.id + '">' + esc(o.show || "Show") + "</label></span>" : "") + '<input type="range" class="sk-r" id="' + o.id + '"' + (head ? "" : ' aria-label="' + esc(o.aria || "Lowest step shown") + '"') + ' min="0" max="' + (n - 1) + '" step="1" value="' + level + '" aria-valuetext="' + esc(text) + '">';
  if (head) h += "<span></span>";
  for (k = 0; k < n; k++) h += '<span class="sk-l' + off(k) + '"' + title(k) + ">" + esc(o.labels[k]) + "</span>";
  (o.rows || []).forEach(function (r) {
    h += '<span class="sk-h">' + esc(r[0]) + "</span>";
    for (var j = 0; j < n; j++) h += '<span class="sk-n' + (r[2] ? " " + r[2] : "") + off(j) + '" data-n="' + r[1][j] + '"' + (r[3] ? ' title="' + esc(r[3][j]) + '"' : "") + ">" + esc(r[4] ? r[4][j] : r[1][j]) + "</span>";
  });
  return h;
}

/** The wrapper's attributes: the class and the step count the grid reads. */
export const seqKeyAttrs = (n, head = true) => `class="seq-key${head ? "" : " nohead"}" style="--n:${n}"`;

export const SEQ_KEY_CSS = `<style>
/* the sequential key (src/seq-key.mjs): a heading column, then one column a step */
.seq-key { display: grid; grid-template-columns: 40px repeat(var(--n), minmax(0, 1fr)); column-gap: 2px; align-items: center; font-size: 11px; font-variant-numeric: tabular-nums; }
.seq-key.nohead { grid-template-columns: repeat(var(--n), minmax(0, 1fr)); }
.seq-key .sk-c { height: 14px; }
.seq-key .sk-c + .sk-c { margin-left: -2px; }
.seq-key .sk-c.first { border-radius: 3px 0 0 3px; } .seq-key .sk-c.last { border-radius: 0 3px 3px 0; }
.seq-key .sk-l { text-align: center; color: var(--ink); font-weight: 600; padding: 1px 0 0; }
.seq-key .sk-h { color: var(--muted); font-size: 10.5px; white-space: nowrap; }
.seq-key .sk-n { text-align: center; color: var(--ink); padding: 1px 0; font-size: 10.5px; letter-spacing: -0.02em; }
.seq-key .sk-n.c { color: var(--muted); }
.seq-key .off { opacity: 0.22; }
/* the thumb's centre sits under each step's centre: the track runs from the first step's middle to the last's */
.seq-key input[type=range] { grid-column: 2 / -1; -webkit-appearance: none; appearance: none; background: transparent; height: 26px; margin: 0;
  width: calc(100% * (var(--n) - 1) / var(--n) + 18px); margin-left: calc(100% / (2 * var(--n)) - 9px); cursor: pointer; touch-action: manipulation; }
.seq-key.nohead input[type=range] { grid-column: 1 / -1; }
.seq-key input[type=range]::-webkit-slider-runnable-track { height: 4px; background: var(--rule); border-radius: 2px; }
.seq-key input[type=range]::-moz-range-track { height: 4px; background: var(--rule); border-radius: 2px; }
.seq-key input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -7px; border-radius: 50%; background: var(--paper); border: 2px solid var(--grey-dark, #666); box-shadow: 0 1px 3px rgba(0,0,0,.2); }
.seq-key input[type=range]::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--paper); border: 2px solid var(--grey-dark, #666); }
.seq-key input[type=range]:focus-visible { outline: 3px solid var(--seq-3); outline-offset: 1px; border-radius: 4px; }
</style>`;

/**
 * window.seqKey in the browser:
 *   html(o)                    the key's inner HTML (seqKeyHtml)
 *   render(el, o, onLevel)     draw the key into el and bind its slider; keeps the slider's focus across a redraw
 *   bind(el, o, onLevel)       wire a server-drawn key: moving the slider fades the steps under it and calls onLevel(level)
 *   filter(prop, cuts, level)  the MapLibre filter that keeps a feature whose prop is at or over the chosen step's lower
 *                              edge (cuts[level - 1]), or null for every step
 */
export const SEQ_KEY_JS = `<script>
window.seqKey = (function () {
  var html = ${seqKeyHtml.toString()};
  // fade the steps under the level: each kind of cell runs one per step, a row of counts after another
  function fade(el, level) {
    var n = el.querySelectorAll(".sk-c").length;
    ["sk-c", "sk-l", "sk-n"].forEach(function (c) {
      [].forEach.call(el.querySelectorAll("." + c), function (s, i) { s.classList.toggle("off", i % n < level); });
    });
  }
  function bind(el, o, onLevel) {
    var inp = el.querySelector("input.sk-r");
    inp.addEventListener("input", function () {
      var level = +inp.value;
      o.level = level;
      fade(el, level);
      inp.setAttribute("aria-valuetext", o.text ? o.text(level) : level ? (o.titles ? o.titles[level] : o.labels[level]) + " and up" : "All");
      if (onLevel) onLevel(level);
    });
    return inp;
  }
  function render(el, o, onLevel) {
    var had = document.activeElement && document.activeElement.id === o.id;
    el.classList.add("seq-key");
    el.classList.toggle("nohead", o.show === false);
    el.style.setProperty("--n", o.colors.length);
    el.innerHTML = html(o);
    var inp = bind(el, o, onLevel);
    if (had) inp.focus();
    return inp;
  }
  function filter(prop, cuts, level) { return level ? [">=", ["get", prop], cuts[level - 1]] : null; }
  return { html: html, render: render, bind: bind, filter: filter };
})();
</script>`;

export const SEQ_KEY_HEAD = `${SEQ_KEY_CSS}\n${SEQ_KEY_JS}`;
