// The site's key for a stepped scale with a slider on it: a number at each boundary between steps, the steps' colours
// side by side in one bar, and a slider whose thumb sits on the lowest step's lower boundary. Steps the slider hides
// are faded, and the map behind the key hides its features under the chosen step. Bryan,
// 2026-12-06, on the Muni crowding map's key: "Let's please have a standard component for sequential ranges and add a
// slider to let me filter and just show the worst crowding." The comfort map's scale (Bryan, same day: "Show the whole
// scale horizontally with a range slider. To be more compact.") was the first of these; both now draw this one, so
// they look and behave alike. Per docs/product/tool-ux-guidelines.md the slider is the key, not a second control.
//
// Used by the Muni dashboard's crowding map (src/muni-peak-maps.mjs, server-rendered with seqKeyHtml, wired with
// window.seqKey.bind) and the comfort map (tools/travel/comfort-map.html's scaleLegend(), which calls
// window.seqKey.render; src/pages/transportation-comfort-map.mjs and the generator's standalone build put SEQ_KEY_HEAD
// in at the template's __SEQ_KEY__). Colours come from the caller: one sequential ramp, so lightness carries the
// order, or a diverging one around a meaningful middle (the comfort map's PuOr).
//
// Bryan, 2026-12-06, on the shared key: "the component should show the numbers at the boundaries between colors, so
// it's clear that the color represents a range, and put the numbers over the scale and slider under the scale". So
// the key reads top to bottom: one number at every boundary between steps, ends included (N + 1 numbers for N
// steps), centred on its boundary; the colour bar; then the slider, whose thumb stops on those same boundaries (the
// thumb at a boundary shows every step above it). Every boundary keeps its number (Bryan, 2026-12-06: "There should be a
// number at each color change"): all on one row (Bryan: "the zig zag labels are weird. Please make them all on the
// same horizontal line"), the end numbers held inside the bar's ends, and smaller where they would touch. The steps under the slider's level are greyed out and the track under them is
// pale, so the active part of the range reads at a glance (Bryan: "make it clear which part of the range is active").
//
// Options (one object, the same on the server and in the browser):
//   id      the slider's element id
//   colors  one colour per step, lightest (or least) first
//   labels  one short number per boundary, N + 1 of them for N steps ("0", "40", ... "100%")
//   titles  each step's full range, for hover and screen readers ("35 to 50%")
//   level   the lowest step shown, 0 for all
//   aria    the slider's label
//   text    optional (level) => the slider's aria-valuetext
//   slider  false for a key with no slider: the numbers and the colour bar only. A scroll story's map (the white paper's)
//           takes no controls, so its keys are this one without the slider (Bryan, 2026-12-12, on Part 1.5's wait map:
//           "make the Average wait time per day a standard range legend with sequential categorical colors ... Please
//           make sure all legends comply with this")

/**
 * The key's inner HTML. Written in plain ES5 so the browser runs this same function (SEQ_KEY_JS sends its source):
 * the server's first paint and the browser's redraw can't drift apart.
 */
export function seqKeyHtml(o) {
  var n = o.colors.length, level = o.level || 0, esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  if (o.labels.length !== n + 1) throw new Error("seqKey: " + n + " steps need " + (n + 1) + " boundary labels, got " + o.labels.length);
  var off = function (k) { return k < level ? " off" : ""; };
  var text = o.text ? o.text(level) : level ? (o.titles ? o.titles[level] : o.labels[level]) + " and up" : "All";
  var h = '<div class="sk-e" aria-hidden="true">', k;
  for (k = 0; k <= n; k++) h += '<span class="sk-l' + (k === 0 ? " end0" : k === n ? " endn" : "") + off(k) + '" style="left:' + (100 * k / n) + '%">' + esc(o.labels[k]) + "</span>";
  h += "</div>";
  for (k = 0; k < n; k++) h += '<span class="sk-c' + (k === 0 ? " first" : "") + (k === n - 1 ? " last" : "") + off(k) + '" style="background:' + o.colors[k] + '"' + (o.titles ? ' title="' + esc(o.titles[k]) + '"' : "") + "></span>";
  if (o.slider === false) return h;
  h += '<input type="range" class="sk-r" id="' + o.id + '" aria-label="' + esc(o.aria || "Lowest step shown") + '" style="--p:' + (n > 1 ? 100 * level / (n - 1) : 0) + '%" min="0" max="' + (n - 1) + '" step="1" value="' + level + '" aria-valuetext="' + esc(text) + '">';
  return h;
}

/** The wrapper's attributes: the class and the step count the grid reads. */
export const seqKeyAttrs = (n) => `class="seq-key" style="--n:${n}"`;

export const SEQ_KEY_CSS = `<style>
/* the sequential key (src/seq-key.mjs): boundary numbers, the colour bar, the slider; one grid column a step. It runs
   the full width of its column: the end numbers sit inside the bar's ends, the inner ones centred on their boundary. */
.seq-key { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); align-items: center; font-size: 11px; font-variant-numeric: tabular-nums; }
.seq-key .sk-e { grid-column: 1 / -1; position: relative; height: 15px; }
.seq-key .sk-l { position: absolute; bottom: 1px; transform: translateX(-50%); white-space: nowrap; line-height: 1; color: var(--ink); font-weight: 600; }
.seq-key .sk-l.end0 { transform: none; } .seq-key .sk-l.endn { transform: translateX(-100%); }
.seq-key.small .sk-l { font-size: 9.5px; letter-spacing: -0.02em; }
.seq-key.smaller .sk-l { font-size: 8.5px; letter-spacing: -0.03em; }
.seq-key .sk-c { height: 14px; }
.seq-key .sk-c.first { border-radius: 3px 0 0 3px; } .seq-key .sk-c.last { border-radius: 0 3px 3px 0; }
.seq-key .sk-c.off { filter: grayscale(1); opacity: 0.3; }
.seq-key .sk-l.off { opacity: 0.4; }
/* the thumb's centre stops on the boundaries: the track runs from the bar's left end to the last step's lower edge (the
   thumb's first stop sits half a thumb in, so it stays inside the column) */
.seq-key input[type=range] { grid-column: 1 / -1; justify-self: start; -webkit-appearance: none; appearance: none; background: transparent; height: 26px; margin: 0;
  width: calc(100% * (var(--n) - 1) / var(--n) + 18px); margin-left: -9px; cursor: pointer; touch-action: manipulation; }
/* the track: pale under the thumb's left (the steps hidden), dark from the thumb on (the steps shown) */
.seq-key input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--rule) var(--p, 0%), var(--grey-dark, #666) var(--p, 0%)); }
.seq-key input[type=range]::-moz-range-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--rule) var(--p, 0%), var(--grey-dark, #666) var(--p, 0%)); }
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
  // fade the steps under the level and the boundary numbers under its lower edge
  function fade(el, level) {
    ["sk-c", "sk-l"].forEach(function (c) {
      [].forEach.call(el.querySelectorAll("." + c), function (s, i) { s.classList.toggle("off", i < level); });
    });
  }
  // keep every number on one row: shrink them a step, then another, where any two would touch
  function fit(el) {
    var ls = [].slice.call(el.querySelectorAll(".sk-l"));
    var touch = function () {
      for (var i = 1; i < ls.length; i++) if (ls[i].getBoundingClientRect().left < ls[i - 1].getBoundingClientRect().right + 3) return true;
      return false;
    };
    el.classList.remove("small", "smaller");
    if (touch()) el.classList.add("small");
    if (touch()) { el.classList.remove("small"); el.classList.add("smaller"); }
  }
  function watch(el) {
    fit(el);
    if (el.skRO || !window.ResizeObserver) return;
    el.skRO = new ResizeObserver(function () { fit(el); });
    el.skRO.observe(el);
  }
  function bind(el, o, onLevel) {
    var inp = el.querySelector("input.sk-r");
    // a key drawn with slider: false has nothing to bind, only its numbers to fit
    if (!inp) { watch(el); return null; }
    inp.addEventListener("input", function () {
      var level = +inp.value;
      o.level = level;
      fade(el, level);
      inp.style.setProperty("--p", (inp.max > 0 ? 100 * level / inp.max : 0) + "%");
      inp.setAttribute("aria-valuetext", o.text ? o.text(level) : level ? (o.titles ? o.titles[level] : o.labels[level]) + " and up" : "All");
      if (onLevel) onLevel(level);
    });
    watch(el);
    return inp;
  }
  function render(el, o, onLevel) {
    var had = document.activeElement && document.activeElement.id === o.id;
    el.classList.add("seq-key");
    el.style.setProperty("--n", o.colors.length);
    el.innerHTML = html(o);
    var inp = bind(el, o, onLevel);
    if (had && inp) inp.focus();
    return inp;
  }
  function filter(prop, cuts, level) { return level ? [">=", ["get", prop], cuts[level - 1]] : null; }
  return { html: html, render: render, bind: bind, filter: filter, fit: fit };
})();
</script>`;

export const SEQ_KEY_HEAD = `${SEQ_KEY_CSS}\n${SEQ_KEY_JS}`;
