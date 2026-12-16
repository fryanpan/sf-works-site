// Labels on a MapLibre map that sit beside the thing they name, joined to it by a thin leader line, instead of a number
// on the map and a key to look it up in. Bryan, 2026-12-12: labels go beside their subject with a leader line, timed
// with their sentence, with no numbered callouts or keys for them; and docs/product/tool-ux-guidelines.md rule 26: "Put
// names off to the side with light leader lines, so they don't sit on the data." The look is the Muni crowded-trips
// story's callout (src/muni-crowded-trips.mjs .cct-callout), which draws its own inside its frame; a map on the page
// itself takes this one.
//
//   var c = window.sfCallouts(map, { avoid })    one set of labels for a map; avoid() returns the elements no label may
//                                                cover (a story's key and its step card)
//   c.set([{ at: [lng, lat], ats: [[lng, lat], ...], text, bg, fg, border }])   draw these labels, replacing the last
//                                                set ([] clears them); ats lists other points the label may name the
//                                                thing from (an area's edges), tried in order after at
//
// A label goes where its whole box is on the visible map (the map's own area, less the padding the camera keeps clear
// for a story's card, and on screen) and covers no other label and nothing avoid() names, and its leader crosses no
// other label (nor another's leader its words): above or below its point, to
// the side nearer the map's middle first, then the other side, then with a longer leader, then from its next point.
// Where nothing fits, it takes the place that sticks out least. Labels are laid out again whenever the camera stops.
// The story labels' colour, one for every map story's labels and their leader lines: a deep teal box with white words,
// its line teal with a white halo (Bryan, 2026-12-14: "Use a more prominent color for callouts that stands out"). Not
// red (links and emphasis), not on the purple to brown comfort ramps or the sequential tokens, and dark enough for
// white words on it at 7:1 and its line on the basemap's land (#f4f4f4) at 6.7:1; tests/story-label-colour-test.mjs.
export const LABEL = { ink: "#005f66", on: "#ffffff", halo: "#ffffff" };
const HALO = `drop-shadow(0 0 1px ${LABEL.halo}) drop-shadow(0 0 1px ${LABEL.halo})`;
export const LABEL_HALO = HALO;

export const CALLOUT_CSS = `<style>
.sf-callout { pointer-events: none; font: 700 12.5px/1.2 var(--sans, system-ui), sans-serif; }
.sf-callout span { display: block; max-width: 170px; padding: 3px 6px; background: ${LABEL.ink}; color: ${LABEL.on}; border: 1px solid ${LABEL.halo}; border-radius: 4px; box-shadow: 0 1px 5px rgba(20,30,40,0.18); white-space: nowrap; }
.sf-callout::after { content: ""; display: block; width: var(--lead, 26px); height: var(--lead, 26px); filter: ${HALO}; }
.sf-callout-l::after { margin-left: auto; background: linear-gradient(to bottom left, transparent calc(50% - 1px), ${LABEL.ink} calc(50% - 1px), ${LABEL.ink} calc(50% + 0.5px), transparent calc(50% + 0.5px)); }
.sf-callout-r::after { background: linear-gradient(to bottom right, transparent calc(50% - 1px), ${LABEL.ink} calc(50% - 1px), ${LABEL.ink} calc(50% + 0.5px), transparent calc(50% + 0.5px)); }
.sf-callout-up { display: flex; flex-direction: column-reverse; }
.sf-callout-up.sf-callout-l::after { align-self: flex-end; background: linear-gradient(to bottom right, transparent calc(50% - 1px), ${LABEL.ink} calc(50% - 1px), ${LABEL.ink} calc(50% + 0.5px), transparent calc(50% + 0.5px)); }
.sf-callout-up.sf-callout-r::after { background: linear-gradient(to bottom left, transparent calc(50% - 1px), ${LABEL.ink} calc(50% - 1px), ${LABEL.ink} calc(50% + 0.5px), transparent calc(50% + 0.5px)); }
</style>`;

export const CALLOUT_JS = `<script>
window.sfCallouts = window.sfCallouts || function (map, opts) {
  var items = [], marks = [], hooked = false;
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  function place() {
    marks.forEach(function (m) { m.remove(); });
    marks = [];
    var ct = map.getContainer().getBoundingClientRect(), pd = map.getPadding ? map.getPadding() : { top: 0, right: 0, bottom: 0, left: 0 };
    var free = { left: Math.max(ct.left + pd.left, 0) + 4, top: Math.max(ct.top + pd.top, 0) + 4, right: Math.min(ct.right - pd.right, innerWidth) - 4, bottom: Math.min(ct.bottom - pd.bottom, innerHeight) - 4 };
    var avoid = ((opts && opts.avoid && opts.avoid()) || []).filter(Boolean).map(function (e) { return e.getBoundingClientRect(); }).filter(function (r) { return r.width && r.height; });
    var over = function (a, b) { return Math.max(0, Math.min(a.right, b.right + 4) - Math.max(a.left, b.left - 4)) * Math.max(0, Math.min(a.bottom, b.bottom + 4) - Math.max(a.top, b.top - 4)); };
    var half = ct.left + ct.width / 2;
    // Lay the labels out in one order: each takes its first place that costs nothing, else its cheapest. A place's cost
    // is the area of its words outside the visible map, then the area its words or leader cover of the words already
    // placed and of avoid(), and the area its words cover of the leaders already placed.
    function layout(order) {
      var boxes = avoid.slice(), leads = [], ms = [], total = 0;
      var cost = function (a, w) {
        var out = (a.right - a.left) * (a.bottom - a.top) - Math.max(0, Math.min(a.right, free.right) - Math.max(a.left, free.left)) * Math.max(0, Math.min(a.bottom, free.bottom) - Math.max(a.top, free.top));
        return out * 10 + boxes.reduce(function (n, b) { return n + over(a, b) + over(w, b); }, 0) + leads.reduce(function (n, b) { return n + over(a, b); }, 0);
      };
      order.forEach(function (c) {
        var best = null, bestCost = Infinity;
        var pts = [c.at].concat(c.ats || []).filter(Boolean);
        pts.some(function (at) {
          var x = map.project(at).x + ct.left, toMid = x > half;
          return [26, 64, 110].some(function (lead) {
            return [[toMid, false], [toMid, true], [!toMid, false], [!toMid, true]].some(function (o) {
              var left = o[0], up = o[1];
              var el = document.createElement("div");
              el.className = "sf-callout sf-callout-" + (left ? "l" : "r") + (up ? " sf-callout-up" : "");
              el.style.setProperty("--lead", lead + "px");
              el.setAttribute("aria-hidden", "true");
              el.setAttribute("data-text", c.text);
              var st = (c.bg ? "background:" + c.bg + ";" : "") + (c.fg ? "color:" + c.fg + ";" : "") + (c.border ? "border:2px solid " + c.border + ";" : "");
              el.innerHTML = '<span style="' + st + '">' + esc(c.text) + "</span>";
              var m = new maplibregl.Marker({ element: el, anchor: (up ? "top-" : "bottom-") + (left ? "right" : "left") }).setLngLat(at).addTo(map);
              var k = cost(el.querySelector("span").getBoundingClientRect(), el.getBoundingClientRect());
              if (k < bestCost) { if (best) best.remove(); best = m; bestCost = k; } else m.remove();
              return k === 0;
            });
          });
        });
        if (!best) return;
        total += bestCost;
        boxes.push(best.getElement().querySelector("span").getBoundingClientRect());
        leads.push(best.getElement().getBoundingClientRect());
        ms.push(best);
      });
      return { ms: ms, total: total };
    }
    // the labels in their own order first; where that leaves any of them badly placed, every other order of up to
    // four labels (a label placed earlier can leave room for one whose point sits close by), keeping the best
    var orders = [items];
    if (items.length > 1 && items.length <= 4) (function perm(done, rest) {
      if (!rest.length) { if (done.some(function (c, i) { return c !== items[i]; })) orders.push(done); return; }
      rest.forEach(function (c, i) { perm(done.concat([c]), rest.slice(0, i).concat(rest.slice(i + 1))); });
    })([], items);
    var best = null;
    orders.some(function (o) {
      var r = layout(o);
      if (!best || r.total < best.total) { if (best) best.ms.forEach(function (m) { m.remove(); }); best = r; } else r.ms.forEach(function (m) { m.remove(); });
      return best.total === 0;
    });
    marks = best ? best.ms : [];
  }
  return {
    set: function (list) {
      items = list || [];
      if (!hooked) { hooked = true; map.on("moveend", function () { if (items.length) place(); }); }
      place();
    },
    count: function () { return marks.length; }
  };
};
</script>`;
