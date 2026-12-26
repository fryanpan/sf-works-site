// A picture of what a story's map has drawn, for the board's list of a story's steps (components/step-pictures.mjs): the
// page that frames a map's story frame with "?picture" in its address asks with { type: "sfworks:picture", n } and gets
// { type: "sfworks:picture", n, url }, a small JPEG, or url: null where there's nothing to picture. Without "?picture"
// this does nothing, so no reader's map is changed by it.
//
// pick: which canvases make the picture, as selectors in order; the first that finds one on screen is used.
// It goes in the page's <head>, before its map is made: a WebGL canvas keeps what it drew only if it was made to.
const W = 288, H = 192, SETTLE_MS = 700;   // the picture's size, and the wait for a fade to end once the map says it has drawn

export const storyPicture = (pick = ["canvas"]) => `<script>if (/[?&]picture(&|$)/.test(location.search) && window.parent !== window) (function () {
  var get = HTMLCanvasElement.prototype.getContext, pick = ${JSON.stringify(pick)};
  HTMLCanvasElement.prototype.getContext = function (kind, o) { return get.call(this, kind, /webgl/.test(kind) ? Object.assign({}, o, { preserveDrawingBuffer: true }) : o); };
  function shown() {
    for (var i = 0; i < pick.length; i++) {
      var all = [].slice.call(document.querySelectorAll(pick[i])).filter(function (c) {
        var r = c.getBoundingClientRect();
        return c.width && c.height && r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && (!c.checkVisibility || c.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      });
      if (all.length) return all;
    }
    return [];
  }
  // The part of a small map with its data on it, which is in colour over grey land: { c, x, y, w, h } in the canvas's own pixels.
  function drawn(c) {
    var k = Math.min(1, 80 / Math.max(c.width, c.height)), t = document.createElement("canvas"), x = get.call(t, "2d");
    t.width = Math.ceil(c.width * k); t.height = Math.ceil(c.height * k);
    x.drawImage(c, 0, 0, t.width, t.height);
    var px = x.getImageData(0, 0, t.width, t.height).data, l = t.width, u = t.height, r = -1, b = -1;
    for (var i = 3; i < px.length; i += 4) if (px[i] > 8 && Math.max(px[i - 1], px[i - 2], px[i - 3]) - Math.min(px[i - 1], px[i - 2], px[i - 3]) > 12) { var n = (i - 3) / 4, cx = n % t.width, cy = (n - cx) / t.width; l = Math.min(l, cx); r = Math.max(r, cx); u = Math.min(u, cy); b = Math.max(b, cy); }
    return r < 0 ? { c: c, x: 0, y: 0, w: c.width, h: c.height } : { c: c, x: l / k, y: u / k, w: (r - l + 1) / k, h: (b - u + 1) / k };
  }
  function picture() {
    var all = shown();
    if (!all.length) return null;
    var out = document.createElement("canvas"), x = get.call(out, "2d");
    out.width = ${W}; out.height = ${H};
    x.fillStyle = "#fff"; x.fillRect(0, 0, ${W}, ${H});
    // one map fills the picture; several small ones are all in it, side by side and as large as fits
    var cols = Math.ceil(Math.sqrt(all.length)), rows = Math.ceil(all.length / cols), cw = ${W} / cols, ch = ${H} / rows, gap = all.length > 1 ? 4 : 0;
    all.map(all.length > 1 ? drawn : function (c) { return { c: c, x: 0, y: 0, w: c.width, h: c.height }; }).forEach(function (m, i) {
      var k = gap ? Math.min((cw - gap) / m.w, (ch - gap) / m.h) : Math.max(cw / m.w, ch / m.h), w = m.w * k, h = m.h * k;
      x.drawImage(m.c, m.x, m.y, m.w, m.h, (i % cols + 0.5) * cw - w / 2, (Math.floor(i / cols) + 0.5) * ch - h / 2, w, h);
    });
    return out.toDataURL("image/jpeg", 0.8);
  }
  addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== window.parent || !m || m.type !== "sfworks:picture") return;
    setTimeout(function () {
      var url = null;
      try { url = picture(); } catch (err) {}   // a map image from elsewhere can't be read back
      window.parent.postMessage({ type: "sfworks:picture", n: m.n, url: url }, "*");
    }, ${SETTLE_MS});
  });
})();</script>`;
