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
//   range   optional [lo, hi]: a two-thumb slider in place of the one thumb, its thumbs on boundaries lo and hi (0 to N),
//           showing the steps between them and fading the rest (Bryan, 2026-12-14, on the convenience map's share key:
//           "Give a range slider with a selector on both ends"). Web Awesome's wa-slider in its range mode; onLevel gets
//           (lo, hi). o.text, when given, is then (lo, hi) => the slider's aria-valuetext.
//   mark    optional { at, label }: a reference value on boundary `at` (0 to N), drawn as a dark tick through the bar
//           with its label on a row of its own above the numbers, so the two never collide; that boundary prints no
//           number of its own. The Muni dashboard's rider maps mark all of SF's figure this way ("SF avg 31.8 min"),
//           the middle of their diverging scale (Bryan, 2026-12-15: "with the SF average in the middle and marked on
//           each legend"; on the hand-drawn key it replaced: "Numbers should line up with the mark. Please also use
//           common components that are well designed and tested"). Put the unit once, in the mark's label or the
//           caller's title, never on every number.

import { WA_HEAD } from "./info-icon.mjs";

/**
 * The key's inner HTML. Written in plain ES5 so the browser runs this same function (SEQ_KEY_JS sends its source):
 * the server's first paint and the browser's redraw can't drift apart.
 */
export function seqKeyHtml(o) {
  var n = o.colors.length, level = o.level || 0, esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  if (o.labels.length !== n + 1) throw new Error("seqKey: " + n + " steps need " + (n + 1) + " boundary labels, got " + o.labels.length);
  // range: steps lo to hi - 1 shown, boundary numbers lo to hi; otherwise every step and number from the level up
  var lo = o.range ? o.range[0] || 0 : level, hi = o.range ? (o.range[1] == null ? n : o.range[1]) : n;
  var off = function (k) { return k < lo || k >= hi ? " off" : ""; }, offL = function (k) { return k < lo || k > hi ? " off" : ""; };
  var text = o.range ? (o.text ? o.text(lo, hi) : lo === 0 && hi === n ? "All" : o.labels[lo] + " to " + o.labels[hi])
    : o.text ? o.text(level) : level ? (o.titles ? o.titles[level] : o.labels[level]) + " and up" : "All";
  var mk = o.mark, mAt = mk ? mk.at : -1, h = "", k;
  if (mk) h += '<div class="sk-m" aria-hidden="true"><span class="sk-ml" style="left:' + (100 * mAt / n) + '%">' + esc(mk.label) + "</span></div>";
  h += '<div class="sk-e" aria-hidden="true">';
  // the marked boundary keeps an empty number, so the numbers stay one a boundary for fade() and fit()
  for (k = 0; k <= n; k++) h += '<span class="sk-l' + (k === 0 ? " end0" : k === n ? " endn" : "") + offL(k) + '" style="left:' + (100 * k / n) + '%">' + (k === mAt ? "" : esc(o.labels[k])) + "</span>";
  if (mk) h += '<span class="sk-t" style="left:' + (100 * mAt / n) + '%"></span>';
  h += "</div>";
  for (k = 0; k < n; k++) h += '<span class="sk-c' + (k === 0 ? " first" : "") + (k === n - 1 ? " last" : "") + off(k) + '" style="background:' + o.colors[k] + '"' + (o.titles ? ' title="' + esc(o.titles[k]) + '"' : "") + "></span>";
  if (o.slider === false) return h;
  // the range form: one stop a boundary, both ends included, so its thumbs sit on the bar's two ends at the full range;
  // the fill between them is the part of the range shown
  if (o.range) return h + '<wa-slider class="sk-r sk-range" id="' + o.id + '" label="' + esc(o.aria || "Steps shown") + '" range min="0" max="' + n + '" step="1" min-value="' + lo + '" max-value="' + hi + '" with-markers aria-valuetext="' + esc(text) + '"></wa-slider>';
  // The slider is Web Awesome's (Bryan, 2026-12-13: "encode our range filter design into a standard shared UX component
  // that we use everywhere. And base it where possible on existing Web Awesome component"): one stop a boundary, its
  // fill from the thumb to the top step (indicator-offset at max), so the filled part is the part of the range shown.
  h += '<wa-slider class="sk-r" id="' + o.id + '" label="' + esc(o.aria || "Lowest step shown") + '" min="0" max="' + (n - 1) + '" step="1" value="' + level + '" indicator-offset="' + (n - 1) + '" with-markers aria-valuetext="' + esc(text) + '"></wa-slider>';
  return h;
}

/** The wrapper's attributes: the class and the step count the grid reads. */
export const seqKeyAttrs = (n) => `class="seq-key" style="--n:${n}"`;

/** One swatch beside the key for places off the scale, such as "No gain". */
export const seqKeyNone = (color, label) => `<span class="sk-none"><i style="background:${color}"></i>${label}</span>`;

export const SEQ_KEY_CSS = `<style>
.sk-none { display: inline-flex; flex-direction: column; align-items: flex-start; flex: none; font-size: 11px; font-weight: 600; line-height: 1; gap: 2px; white-space: nowrap; }
.sk-none i { order: 2; display: block; width: 100%; height: 14px; border-radius: 3px; }
/* the sequential key (src/seq-key.mjs): boundary numbers, the colour bar, the slider; one grid column a step. It runs
   the full width of its column: the end numbers sit inside the bar's ends, the inner ones centred on their boundary. */
.seq-key { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); align-items: center; font-size: 11px; font-variant-numeric: tabular-nums; }
.seq-key .sk-e { grid-column: 1 / -1; position: relative; height: 15px; }
.seq-key .sk-l { position: absolute; bottom: 1px; transform: translateX(-50%); white-space: nowrap; line-height: 1; color: var(--ink); font-weight: 600; }
.seq-key .sk-l.end0 { transform: none; } .seq-key .sk-l.endn { transform: translateX(-100%); }
.seq-key.small .sk-l { font-size: 9.5px; letter-spacing: -0.02em; }
.seq-key.smaller .sk-l { font-size: 8.5px; letter-spacing: -0.03em; }
.seq-key .sk-c { height: 14px; }
/* the mark (o.mark): its label on its own row over the numbers, centred on its boundary, and a dark tick from the
   numbers' row down through the bar */
.seq-key .sk-m { grid-column: 1 / -1; position: relative; height: 14px; }
.seq-key .sk-ml { position: absolute; bottom: 1px; transform: translateX(-50%); white-space: nowrap; line-height: 1; color: var(--ink); font-weight: 700; }
.seq-key .sk-t { position: absolute; top: 3px; height: 28px; width: 2px; margin-left: -1px; background: var(--ink); pointer-events: none; }
.seq-key .sk-c.first { border-radius: 3px 0 0 3px; } .seq-key .sk-c.last { border-radius: 0 3px 3px 0; }
.seq-key .sk-c.off { filter: grayscale(1); opacity: 0.3; }
.seq-key .sk-l.off { opacity: 0.4; }
/* the slider (Web Awesome's wa-slider): its thumb's centre stops on the boundaries, so the slider runs from the bar's left
   end to the last step's lower edge (wa-slider puts the thumb's centre at its own ends); the label is for screen readers only. Pale track
   under the thumb's left (the steps hidden), the dark fill from the thumb on (the steps shown). */
.seq-key .sk-r { grid-column: 1 / -1; justify-self: start; display: block; box-sizing: border-box; width: calc(100% * (var(--n) - 1) / var(--n)); margin: 2px 0 0 0;
  --thumb-width: 18px; --thumb-height: 18px; --track-size: 4px; --marker-width: 4px; --marker-height: 4px; touch-action: manipulation; }
.seq-key .sk-r.sk-range { width: 100%; }
.seq-key .sk-r:not(:defined) { height: 26px; }
.seq-key .sk-r::part(label) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.seq-key .sk-r::part(track) { background: var(--rule, #d5d9de); }
.seq-key .sk-r::part(indicator) { background: var(--grey-dark, #666); }
.seq-key .sk-r::part(thumb) { background: var(--paper, #fff); border: 2px solid var(--grey-dark, #666); box-shadow: 0 1px 3px rgba(0,0,0,.2); }
.seq-key .sk-r::part(marker) { background: var(--grey-dark, #666); }
</style>`;

/**
 * window.seqKey in the browser:
 *   html(o)                    the key's inner HTML (seqKeyHtml)
 *   render(el, o, onLevel)     draw the key into el and bind its slider; keeps the slider's focus across a redraw
 *   bind(el, o, onLevel)       wire a server-drawn key: moving the slider fades the steps under it and calls onLevel(level);
 *                              a range key (o.range) fades the steps outside its thumbs and calls onLevel(lo, hi)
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
  // the range form: fade the steps outside [lo, hi) and the numbers outside lo to hi
  function fadeRange(el, lo, hi) {
    [].forEach.call(el.querySelectorAll(".sk-c"), function (s, i) { s.classList.toggle("off", i < lo || i >= hi); });
    [].forEach.call(el.querySelectorAll(".sk-l"), function (s, i) { s.classList.toggle("off", i < lo || i > hi); });
  }
  // keep every number on one row: shrink them a step, then another, where any two would touch
  function fit(el) {
    // a marked boundary's empty number takes no room
    var ls = [].slice.call(el.querySelectorAll(".sk-l")).filter(function (l) { return l.textContent; });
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
    var say = function (level) { return o.text ? o.text(level) : level ? (o.titles ? o.titles[level] : o.labels[level]) + " and up" : "All"; };
    var inp = el.querySelector(".sk-r");
    // a key drawn with slider: false has nothing to bind, only its numbers to fit
    if (!inp) { watch(el); return null; }
    if (inp.hasAttribute("range")) {
      var n = o.colors.length;
      var sayR = function (lo, hi) { return o.text ? o.text(lo, hi) : lo === 0 && hi === n ? "All" : o.labels[lo] + " to " + o.labels[hi]; };
      // each thumb's tooltip reads its own boundary
      inp.valueFormatter = function (v) { return o.labels[+v]; };
      inp.addEventListener("input", function () {
        var lo = +inp.minValue, hi = +inp.maxValue;
        o.range = [lo, hi];
        fadeRange(el, lo, hi);
        inp.setAttribute("aria-valuetext", sayR(lo, hi));
        if (onLevel) onLevel(lo, hi);
      });
      watch(el);
      return inp;
    }
    // the slider reads its stop out as the steps it shows (wa-slider's valueFormatter, for its tooltip and screen readers)
    inp.valueFormatter = function (v) { return say(+v); };
    inp.addEventListener("input", function () {
      var level = +inp.value;
      o.level = level;
      fade(el, level);
      inp.setAttribute("aria-valuetext", say(level));
      if (onLevel) onLevel(level);
    });
    watch(el);
    return inp;
  }
  function render(el, o, onLevel) {
    // a page may redraw the key twice for one move (the comfort map does), so the wish to keep focus outlives the first
    // redraw, which already took the focused slider away
    var had = (document.activeElement && document.activeElement.id === o.id) || !!el.skWantFocus;
    el.skWantFocus = had;
    el.classList.add("seq-key");
    el.style.setProperty("--n", o.colors.length);
    el.innerHTML = html(o);
    var inp = bind(el, o, onLevel);
    // a redrawn Web Awesome slider can take focus only once it has drawn itself (its focus() reads its shadow root)
    if (had && inp) {
      var go = function () { if (!inp.isConnected) return; try { inp.focus(); } catch (e) {} el.skWantFocus = false; };
      if (inp.updateComplete) inp.updateComplete.then(go); else customElements.whenDefined("wa-slider").then(function () { return inp.updateComplete; }).then(go);
    }
    return inp;
  }
  function filter(prop, cuts, level) { return level ? [">=", ["get", prop], cuts[level - 1]] : null; }
  return { html: html, render: render, bind: bind, filter: filter, fit: fit, fadeRange: fadeRange };
})();
</script>`;

export const SEQ_KEY_HEAD = `${SEQ_KEY_CSS}\n${WA_HEAD}\n${SEQ_KEY_JS}`;
