// A scroll story whose words scroll, the one source for both places it runs: a board doc's <MapStory> (map-story.mjs,
// beside this file, imports it) and the site's page (site/src/safety-map/flow-story.mjs writes these same functions and
// CSS into the page). Each is a thin adapter that finds the cards and makes the map's frame; everything a reader sees
// the story do is here. tests/flow-story-test.mjs holds both to this file.
//
// The map fills the screen, pinned, and dark glass panels of text move up over it with the page, one at a time (Bryan,
// 2026-12-11: "Have each panel scroll into view from the bottom. No more snapping. Have the next panel scroll into view
// right as the last panel exits the view", "Lose the next/prev buttons. Add a fixed 'Exit' button that skips over the
// whole story", "lose the titles on each text panel"). The comfort story is the first to use it.
//
// Each paragraph of a step is a panel, and so is each part a "[2]" mark starts. A gap of one screen parts two panels,
// so the next comes in at the bottom as the last leaves at the top, and the map takes a panel's state right then, with
// nothing over it. Scrolling back up, the same line gives the panel before its own state again.
//
// The steps of one card, the parts its "[2]" marks start, come closer (Bryan, 2026-12-11): once a panel has risen to
// the middle of the screen it starts to fade, and the next comes in at the bottom right then. Half a screen parts the
// two, whatever their height, so they never overlap.
//
// A "[1.5]" mark starts a panel too, closer still: a quarter of a screen after the one before it, so it comes in while
// that one is about halfway up, and the map takes its 1.5 then (Bryan, 2026-12-11: "When I have [1.5] sentence after [1]
// it means I want it in a separate text box appearing sooner than usual (when the first textbox is only halfway up)").
//
// A step's map may also change by itself while a panel is read: its states' "1.1", "1.2" ... come in one after another
// once the panel is in, 1.5 seconds apart or as each one's "after" says (Bryan, 2026-12-11: "those map changes reveal one
// after another, over time, while text panel 1 is on screen"). A reader who moves on gets them all, and keeps them all.
//
// And a card may have a map for a later part than its words have ("2" with no "[2]" in them): it comes in halfway through
// the last panel's way up the screen.
//
// A card with no words at all makes no panel, and its map is carried forward the same way, as a later map of the panel
// before it, so it comes in as the reader scrolls past that panel and before the next card's map, as the stepped story
// gave it between two steps (Bryan, 2026-12-08: a wordless step hid the next step's words). A story that opens on one
// shows its map until the first panel comes in.
//
// The site prints these functions into its page by name, so each is a plain function that uses nothing outside itself
// but the others here.

/** A step card's panels: [{ html, beat, sub }], one a paragraph, one a "[2]" mark and one a "[2.5]" mark (sub 5, else 0);
 * a first line all in bold is dropped. */
export function panelsOf(card) {
  var out = [], beat = 1, sub = 0;
  [].slice.call(card.children).forEach(function (el, k) {
    var bold = el.querySelector("strong");
    if (!k && el.tagName === "P" && bold && bold.textContent.trim() === el.textContent.trim()) return;
    if (el.querySelector("img") && !el.textContent.trim()) return;   // a step's slide, shown over the map, not in a panel
    var part = el.cloneNode(false), into = part, cont = true;
    // a paragraph with no mark of its own stays in the panel before it, as a second paragraph (Bryan, 2026-12-11: "Please keep paragraph formatting")
    function cut() {
      if (part.textContent.trim()) {
        var last = out[out.length - 1];
        if (cont && last && last.beat === beat && last.sub === sub) last.html += part.outerHTML; else out.push({ html: part.outerHTML, beat: beat, sub: sub });
      }
      part = into = el.cloneNode(false); cont = false;
    }
    [].slice.call(el.childNodes).forEach(function (c) {
      if (c.nodeType === 1 && c.classList.contains("beat-mark")) { if (!part.textContent.trim()) cont = false; cut(); beat = Number(c.getAttribute("data-beat")); sub = 0; }
      // "[1.5]" in the words starts a panel of its own, which comes in sooner than a "[2]"'s, with the map's 1.5 (Bryan,
      // 2026-12-11: "When I have [1.5] sentence after [1] it means I want it in a separate text box appearing sooner than usual")
      else if (c.nodeType === 1 && c.classList.contains("sub-mark")) { if (!part.textContent.trim()) cont = false; cut(); sub = Number(c.getAttribute("data-sub")); }
      else into.appendChild(c.cloneNode(true));
    });
    cut();
  });
  return out;
}

/** How opaque a panel of a several-step card is: whole until its foot reaches the screen's middle, gone by a tenth of the way down. */
export function fadeOf(bottom, H) { return Math.max(0, Math.min(1, (bottom / H - 0.1) / 0.4)); }

/**
 * Start a story. o:
 *   box, graphic, slot, list, replay   its elements: the whole, the pinned stage, where the frame goes, the scrolling
 *                                      column, and the button that opens a closed story again
 *   cards      [{ card, state, states }]: each step's words, its map state and the states of its later "[n]" parts
 *   stops      frame-story.mjs's beatStops
 *   frame      makes the map's iframe (not yet in the page), or a promise of it
 *   messages   { state, ready, idle }: the map's message names
 *   origin     where messages to the map may go
 *   onMessage  anything else the map's frame says
 *   scroller   the element the page scrolls in; nothing for the window
 *   fill       true where the box isn't already as wide as the screen: it is laid out to fill the scroller
 * Returns { collapse, expand, step, stop }.
 */
export function flowStory(o) {
  var box = o.box, graphic = o.graphic, sc = o.scroller || null, gone = false;
  var busy = false, busyT = null, panels = [], states = [], frame = null, ready = false, active = -1, subs = [], shown = [], late = [], lateAt = 0, wait = null, photos = {}, collapsed = false, size = null, off = [];
  var still = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; };
  var narrow = function () { return (size ? size[0] : box.clientWidth) <= 760; };
  var top0 = function () { return sc ? sc.getBoundingClientRect().top + sc.clientTop : 0; };   // the top of what's on screen
  var high = function () { return sc ? sc.clientHeight : window.innerHeight; };
  var move = function (d) { (sc || window).scrollBy({ top: d, behavior: "instant" }); };
  function on(t, k, f, opt) { t.addEventListener(k, f, opt); off.push(function () { t.removeEventListener(k, f, opt); }); }

  var slides = [], slideBox = null, cardPics = [], opening = null, pre = false;
  o.cards.forEach(function (c) {
    // a step may show a slide over the map: an image on a line of its own in the card, which its state's "slide" places
    var pics = [].slice.call(c.card.querySelectorAll("img")).filter(function (im) { return !im.parentNode.textContent.trim(); }), pic = pics[0] || null;
    var parts = panelsOf(c.card), max = parts.reduce(function (m, p) { return Math.max(m, p.beat); }, 1);
    var stops = o.stops(c.state, c.states || {}, { max: max, after: {} });
    var ends = function (from) { return stops.slice(from).map(function (b) { return b.subs ? b.subs[b.subs.length - 1].state : b.state; }); };
    // no words: its maps go on the panel before it, or, before any panel, show until the first comes in
    if (!parts.length) { var all = ends(0); if (late.length) late[late.length - 1] = late[late.length - 1].concat(all); else opening = all[all.length - 1]; return; }
    parts.forEach(function (p, k) {
      var el = document.createElement("div"), next = parts[k + 1];
      // a "[1.5]" panel comes in a quarter of a screen after the one before it, a "[2]" panel half a screen after
      el.className = "fl-panel" + (next && next.sub ? " fl-near" : max > 1 && k < parts.length - 1 ? " fl-more" : "");
      el.innerHTML = p.html;
      panels.push(el);
      slides.push(pic);
      cardPics.push(pics);
      var s = stops[p.beat - 1], all = s.subs || [];
      // the beat's changes "1.1", "1.2" ..., by number; a "[1.5]" panel starts with every change up to 1.5 made, and
      // plays those after it, up to the next "[1.m]" panel's
      var nums = Object.keys(c.states || {}).filter(function (key) { return key.indexOf(p.beat + ".") === 0; }).map(function (key) { return Number(key.split(".")[1]); }).sort(function (a, b) { return a - b; });
      var upTo = Infinity;
      for (var j = k + 1; j < parts.length && parts[j].beat === p.beat; j++) if (parts[j].sub > p.sub) { upTo = parts[j].sub; break; }
      var before = nums.filter(function (v) { return v <= p.sub; }).length, mine = all.slice(before, before + nums.filter(function (v) { return v > p.sub && v < upTo; }).length);
      var base = before ? all[before - 1].state : s.state;
      // a part's first paragraph carries its timed changes, and any after it starts with them made
      var firstOf = !k || parts[k - 1].beat !== p.beat || parts[k - 1].sub !== p.sub;
      states.push(firstOf || !mine.length ? base : mine[mine.length - 1].state);
      subs.push(firstOf ? mine : []);
      shown.push(0);
      late.push(k < parts.length - 1 ? [] : ends(max));
    });
  });
  if (!panels.length) return { collapse: function () {}, expand: function () {}, step: function () {}, stop: function () {} };
  o.list.textContent = "";
  panels.forEach(function (el) { o.list.appendChild(el); });
  box.classList.add("fl-on");
  graphic.classList.add("fl-graphic");
  o.list.classList.add("fl-list");
  if (o.replay) { o.replay.classList.add("fl-replay"); o.replay.hidden = false; }
  var bar = document.createElement("div");
  bar.className = "fl-bar";
  bar.innerHTML = '<button type="button" class="fl-exit" aria-label="Skip to the end of the story, to the text after it">Skip to End</button>';
  box.insertBefore(bar, graphic);

  // Fill what's on screen, edge to edge, in a page that scrolls inside an element or sits in a column.
  function layout() {
    if (!collapsed && o.fill) {
      var r = sc ? sc.getBoundingClientRect() : { left: 0 };
      if (sc) box.style.setProperty("--fl-top", -(parseFloat(getComputedStyle(sc).paddingTop) || 0) + "px");
      box.style.setProperty("--fl-h", Math.round(high()) + "px");
      box.style.marginLeft = "0px";
      box.style.width = Math.round(sc ? sc.clientWidth : document.documentElement.clientWidth) + "px";
      box.style.marginLeft = Math.round(r.left + (sc ? sc.clientLeft : 0) - box.getBoundingClientRect().left) + "px";
    }
    if (!collapsed) box.classList.toggle("fl-narrow", narrow());
  }
  // The room the map keeps clear: the panels' column on a wide screen, and on a phone only a margin.
  function pad() {
    if (narrow()) return { top: 84, right: 12, bottom: 36, left: 12 };
    var r = panels[0].getBoundingClientRect(), g = box.getBoundingClientRect();
    return { top: 72, right: 24, bottom: 30, left: Math.round(r.right - g.left + 30) };
  }
  function stateAt(i) { return pre ? opening : lateAt ? late[i][lateAt - 1] : shown[i] ? subs[i][shown[i] - 1].state : states[i]; }
  // The panel's own timed changes, once it is wholly on screen and the map is up.
  // The panel's own changes, "1.1", "1.2" ..., follow the scroll: the first once the panel has come a short way past being
  // wholly on screen, each next a little further up, and back off again in reverse on the way back down (Bryan,
  // 2026-12-11: "I expect 1.1 ... to show up when the grey textbox is 1.1 of the way up ... if I scroll backwards in
  // reverse that things playback backwards").
  // Then, sooner (Bryan, 2026-12-11: "I expected 1.5 to start sooner -- like when the first bubble passes midline"): the
  // first change once the panel's top passes the screen's middle, each next a little further up. Its top, not its foot,
  // so words that come in and make the panel taller don't move the point that brought them in.
  // the scroll between one of a panel's changes and the next, as a share of the screen's height (inside, since the site's page carries this function's own text)
  var SUB_STEP = 0.08;
  function wantOf(i) {
    var n = subs[i].length;
    if (!n || still()) return n;
    var H = high(), d = top0() + H / 2 - panels[i].getBoundingClientRect().top;   // how far its top is above the screen's middle
    return d < 0 ? 0 : Math.min(n, 1 + Math.floor(d / (SUB_STEP * H)));
  }
  function arm() {
    if (gone || collapsed || active < 0 || !ready) return;
    var want = wantOf(active);
    if (want !== shown[active]) { shown[active] = want; send(600); }
  }
  // Photos the map has kept room for: [{ label, box: [left, top, width, height], mapillary or img, by, license, href }].
  // A photo's frame, made once: on the map's word as the story starts, out of sight, so it has loaded by the time its
  // step shows it (Bryan, 2026-12-11: "Please pre-load the photos so they don't take time to load").
  function photoOf(p) {
    var id = String(p.mapillary || p.img), el = photos[id];
    if (el || !/^https:\/\/(www\.mapillary\.com|commons\.wikimedia\.org)\//.test(p.href)) return el;
    if (p.mapillary ? !/^\d+$/.test(p.mapillary) : !/^https:\/\/(commons|upload)\.wikimedia\.org\//.test(p.img)) return null;
    el = photos[id] = document.createElement("div");
    el.className = "fl-photo";
    var pic = document.createElement(p.mapillary ? "iframe" : "img"), a = document.createElement("a");
    // Mapillary's viewer won't run in a page with no origin, which the board gives staging: its credit links to it.
    if (p.mapillary && window.origin === "null") { pic = document.createElement("span"); pic.textContent = "Photo on Mapillary"; }
    else pic.src = p.mapillary ? "https://www.mapillary.com/embed?style=photo&image_key=" + p.mapillary : p.img;
    pic[p.mapillary ? "title" : "alt"] = "Photo of " + p.label;
    if (p.mapillary) pic.setAttribute("tabindex", "-1");
    a.href = p.href; a.target = "_blank"; a.rel = "noopener";
    a.textContent = "\u00a9 " + [p.by || "Mapillary", p.license].filter(Boolean).join(", ");
    el.appendChild(pic); el.appendChild(a);
    graphic.appendChild(el);
    return el;
  }
  function preload(list) {
    (list || []).forEach(function (p) {
      var el = photos[String(p.mapillary || p.img)] ? null : photoOf(p);
      if (el) { el.style.left = "-10000px"; el.style.top = "0px"; el.style.width = "240px"; el.style.height = "135px"; el.style.visibility = "hidden"; }
    });
  }
  function drawPhotos(list) {
    var keep = {};
    (list || []).forEach(function (p) {
      var id = String(p.mapillary || p.img), el = photoOf(p);
      if (!el) return;
      el.style.visibility = "";
      keep[id] = 1;
      ["left", "top", "width", "height"].forEach(function (k, n) { el.style[k] = p.box[n] + "px"; });
    });
    Object.keys(photos).forEach(function (id) { photos[id].hidden = !keep[id]; });
  }
  // A slide over the map, for a step whose state has "slide": { credit, href, marks: [[left, top, width, height] in
  // percent of the slide] } (Bryan, 2026-12-11, on 1.5: "Embed the 'Data Review: Crowding' slide ... and link to it
  // for credits"). It fits the room the map keeps clear of the panels, its marks outline what the words talk about,
  // and its credit links the deck. The map stays behind it, at the state it was given.
  // The slide fades in over the map (Bryan, 2026-12-11: "I expected it to appear and cross-fade over from the map. No
  // more map needed after this"), and a step whose state names another "src" cross-fades to it, with its "label" above.
  // A relative "src" is read from the same folder as the card's own image.
  // A state's "src" is best one of the card's own image lines, which the site publishes and the board serves.
  function slideSrc(sl, pic, pics) {
    var s = sl.src;
    var own = s && (pics || []).filter(function (im) { var a = im.getAttribute("src") || ""; return a === s || a.slice(-s.length - 1) === "/" + s; })[0];
    if (own) return own.src;
    if (!s) return pic ? pic.src : "";
    if (/^(https?:)?\/\//.test(s) || s.charAt(0) === "/") return s;
    if (!pic) return "";
    var seg = "/" + s.split("/")[0] + "/", i = s.indexOf("/") > 0 ? pic.src.lastIndexOf(seg) : -1;
    return i >= 0 ? pic.src.slice(0, i + 1) + s : new URL(s, pic.src).href;
  }
  function drawSlide() {
    var st = active < 0 || collapsed ? null : stateAt(active), pic = active < 0 ? null : slides[active], sl = st && st.slide;
    var src = sl ? slideSrc(sl, pic, cardPics[active]) : "";
    if (!src) { if (slideBox) slideBox.classList.remove("fl-up"); return; }
    if (!slideBox) { slideBox = document.createElement("div"); slideBox.className = "fl-slide"; graphic.appendChild(slideBox); void slideBox.offsetWidth; }
    slideBox.classList.add("fl-up");
    var layer = slideBox.lastChild;
    if (!layer || layer.getAttribute("data-src") !== src || layer.classList.contains("fl-gone")) {
      [].slice.call(slideBox.children).forEach(function (old) {
        old.classList.add("fl-gone");
        setTimeout(function () { if (old.parentNode) old.parentNode.removeChild(old); }, 600);
      });
      layer = document.createElement("div");
      layer.className = "fl-slide-layer";
      layer.setAttribute("data-src", src);
      layer.innerHTML = '<div class="fl-slide-label"></div><div class="fl-slide-in"><img alt=""></div><div class="fl-slide-key" hidden></div><a class="fl-slide-credit" target="_blank" rel="noopener"></a>';
      var im = layer.querySelector("img");
      var from = (cardPics[active] || []).filter(function (p) { return p.src === src; })[0];
      im.src = src; im.alt = (from && from.alt) || sl.label || "";
      slideBox.appendChild(layer);
    }
    var lab = layer.querySelector(".fl-slide-label"), inner = layer.querySelector(".fl-slide-in"), cr = layer.querySelector(".fl-slide-credit"), key = layer.querySelector(".fl-slide-key");
    lab.textContent = sl.label || ""; lab.hidden = !sl.label;
    cr.textContent = sl.credit || "Source";
    if (/^https:\/\//.test(sl.href || "")) cr.href = sl.href; else cr.removeAttribute("href");
    var marks = JSON.stringify(sl.marks || []);
    if (layer.getAttribute("data-marks") !== marks) {
      layer.setAttribute("data-marks", marks);
      [].slice.call(inner.querySelectorAll(".fl-slide-mark")).forEach(function (d) { d.parentNode.removeChild(d); });
      key.innerHTML = ""; var nk = 0;
      (sl.marks || []).forEach(function (m) {
        var d = document.createElement("div");
        d.className = "fl-slide-mark";
        ["left", "top", "width", "height"].forEach(function (k, n) { d.style[k] = Number(m[n]) + "%"; });
        // a mark may name what it outlines, in a label just right of it, or, when its sixth element is "key", in a key
        // under the slide, numbered to match a badge inside the box's right edge, so the label covers none of the
        // slide's own words or figures (Bryan, 2026-12-11: the Frequent rows' labels sat over SFMTA's percentages)
        if (typeof m[4] === "string" && m[4] && m[5] === "key") {
          nk++;
          var b = document.createElement("span"); b.className = "fl-slide-mark-num"; b.textContent = String(nk); d.appendChild(b);
          var it = document.createElement("div"); it.className = "fl-slide-key-item";
          it.innerHTML = '<span class="fl-slide-mark-num"></span><span></span>';
          it.firstChild.textContent = String(nk); it.lastChild.textContent = m[4];
          key.appendChild(it);
        } else if (typeof m[4] === "string" && m[4]) { var t = document.createElement("span"); t.className = "fl-slide-mark-label"; t.textContent = m[4]; d.appendChild(t); }
        inner.appendChild(d);
      });
      key.hidden = !nk;
    }
    var LH = sl.label ? 26 : 0, KH = key.hidden ? 0 : (key.offsetHeight || 0) + 6;
    var g = graphic.getBoundingClientRect(), r = pad(), w = g.width - r.left - r.right, h = g.height - r.top - r.bottom - 28 - LH - KH;
    var ratio = sl.ratio || (!sl.src && pic && pic.naturalWidth && pic.naturalHeight ? pic.naturalWidth / pic.naturalHeight : 4 / 3);
    var W = Math.max(0, Math.min(w, h * ratio));
    inner.style.width = Math.round(W) + "px"; inner.style.height = Math.round(W / ratio) + "px";
    // a label that would run off the slide's right edge (on a phone) sits inside its box's right edge instead
    [].slice.call(inner.querySelectorAll(".fl-slide-mark-label")).forEach(function (t) {
      var mk = t.parentNode;
      t.classList.remove("fl-inside");
      t.classList.toggle("fl-inside", mk.offsetLeft + mk.offsetWidth + 8 + t.offsetWidth > W);
    });
    inner.style.left = Math.round(r.left + (w - W) / 2) + "px"; var y = LH + (narrow() ? r.top : r.top + (h - W / ratio) / 2);   // on a phone, at the top, clear of where the panels come in
    inner.style.top = Math.round(y) + "px";
    lab.style.left = inner.style.left; lab.style.top = Math.round(y - LH) + "px";
    key.style.left = inner.style.left; key.style.top = Math.round(y + W / ratio + 6) + "px";
    cr.style.left = inner.style.left; cr.style.top = Math.round(y + W / ratio + 6 + KH) + "px";
  }
  function send(duration) {
    drawSlide();
    if (!ready || collapsed || active < 0) return;
    busy = true; clearTimeout(busyT);
    busyT = setTimeout(function () { busy = false; arm(); }, 6000);   // a map that never says it's done doesn't hold the story
    frame.contentWindow.postMessage({ type: o.messages.state, state: stateAt(active), pad: pad(), duration: still() ? 0 : duration }, o.origin);
  }
  function read() {
    if (collapsed || gone) return;
    var H = high(), T = top0(), at = 0;
    for (var i = 1; i < panels.length; i++) if (panels[i].getBoundingClientRect().top < T + H) at = i;
    panels.forEach(function (el) { if (/\bfl-(more|near)\b/.test(el.className)) el.style.opacity = still() ? "" : fadeOf(el.getBoundingClientRect().bottom - T, H).toFixed(3); });
    // how far the panel has come, from its top at the screen's foot to its foot at the screen's top
    var r = panels[at].getBoundingClientRect(), far = Math.min(late[at].length, Math.max(0, Math.floor((T + H - r.top) / (H + r.height) * (late[at].length + 1))));
    // a story that opens on a wordless card shows its map until the first panel's top comes up into the screen (within
    // a pixel: at the story's top, as Replay leaves it, the panel sits a fraction either side of the screen's foot)
    var was = pre;
    pre = !!opening && at === 0 && panels[0].getBoundingClientRect().top > T + H - 1;
    if (pre !== was && at === active) { send(700); }
    if (at === active && far !== lateAt) {
      clearTimeout(wait); wait = null;
      shown[at] = subs[at].length;
      lateAt = far;
      send(700);
    }
    if (at !== active) {
      lateAt = far;
      var first = active < 0;
      clearTimeout(wait); wait = null;
      for (i = 0; i < panels.length; i++) if (i < at || i === active) shown[i] = subs[i].length;
      active = at;
      shown[at] = wantOf(at);
      send(first ? 0 : 1100);
    }
    arm();
  }
  var making = false;
  function make() {
    if (making || gone) return;
    making = true;
    Promise.resolve(o.frame()).then(function (f) {
      if (gone) return;
      frame = f;
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
      o.slot.appendChild(frame);
      if (collapsed) thumb();
    });
  }
  on(window, "message", function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === o.messages.ready) { ready = true; send(0); arm(); }
    if (e.data.type === o.messages.idle) { box.sfShown = e.data.n; window.__ready = 2; busy = false; clearTimeout(busyT); arm(); }
    if (e.data.type === "sfworks:story-photos" && Array.isArray(e.data.photos)) drawPhotos(collapsed ? [] : e.data.photos);
    if (e.data.type === "sfworks:story-preload" && Array.isArray(e.data.photos)) preload(e.data.photos);
    if (o.onMessage) o.onMessage(e);
  });

  // Exit skips the whole story, which closes to a small still of its map with a button to open it again.
  function thumb() {
    var W = size[0], H = size[1], s = (narrow() ? 200 : 260) / W, y = narrow() ? -0.26 * H : 0;   // a tall map's starts below its key
    graphic.style.width = Math.round(W * s) + "px";
    graphic.style.height = Math.round(Math.min(150, H * s)) + "px";
    if (frame) { frame.style.width = W + "px"; frame.style.height = H + "px"; frame.style.transformOrigin = "0 0"; frame.style.transform = "scale(" + s + ") translateY(" + y + "px)"; }
  }
  function collapse() {
    if (collapsed) return;
    size = [graphic.clientWidth, graphic.clientHeight];
    collapsed = true;
    drawPhotos([]);
    if (slideBox) slideBox.classList.remove("fl-up");
    clearTimeout(wait); wait = null;
    for (var i = 0; i < panels.length; i++) if (i <= active) shown[i] = subs[i].length;
    box.classList.add("fs-collapsed");
    thumb();
    move(box.getBoundingClientRect().top - top0() - (narrow() ? 64 : 16));
    box.dispatchEvent(new CustomEvent("sfworks:story-collapsed", { bubbles: true, detail: "exit" }));
  }
  function expand() {
    if (!collapsed) return;
    collapsed = false;
    size = null;
    box.classList.remove("fs-collapsed");
    graphic.style.width = graphic.style.height = "";
    if (frame) frame.style.width = frame.style.height = frame.style.transform = "";
    layout();
    active = -1;
    var up = function () { if (!gone && !collapsed) move(box.getBoundingClientRect().top - top0()); };
    up();
    read();
    // Again until it holds: as the story grows back, the browser may move the page to keep the text below in place.
    if (o.fill) [60, 200].forEach(function (ms) { setTimeout(function () { if (active === 0 && Math.abs(box.getBoundingClientRect().top - top0()) < high()) up(); }, ms); });
  }
  on(bar.querySelector(".fl-exit"), "click", function (e) { e.preventDefault(); e.stopPropagation(); collapse(); });
  if (o.replay) on(o.replay, "click", expand);
  on(graphic, "click", expand);
  function step(i) { var r = panels[i].getBoundingClientRect(); move(r.top - top0() - (high() - r.height) / 2); read(); }

  layout();
  if (window.IntersectionObserver) {
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) make(); }, { root: sc, rootMargin: "100% 0px" });
    io.observe(box);
    off.push(function () { io.disconnect(); });
  } else make();
  var raf = 0, rz = null;
  on(sc || window, "scroll", function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; read(); }); }, { passive: true });
  function resized() { clearTimeout(rz); rz = setTimeout(function () { if (gone || collapsed) return; layout(); read(); send(0); }, 200); }
  on(window, "resize", resized);
  if (sc && window.ResizeObserver) {   // a board doc's visible area shrinks when a bar opens at its foot
    var was = [sc.clientWidth, sc.clientHeight].join(), ro = new ResizeObserver(function () { var now = [sc.clientWidth, sc.clientHeight].join(); if (now !== was) { was = now; resized(); } });
    ro.observe(sc);
    off.push(function () { ro.disconnect(); });
  }
  read();
  var api = { collapse: collapse, expand: expand, step: step, stop: function () { gone = true; clearTimeout(rz); clearTimeout(wait); off.forEach(function (f) { f(); }); } };
  box.sfCollapse = collapse; box.sfExpand = expand; box.sfStep = step;
  return api;
}

export const FLOW_CSS = `
.fl-on { position: relative; overflow-anchor: none; }
.fl-on > .fl-graphic { position: sticky; top: var(--fl-top, 0px); height: var(--fl-h, 100dvh); z-index: 0; overflow: hidden; background: #f4f6f8; }
.fl-on > .fl-list { position: relative; z-index: 5; margin-top: calc(-1 * var(--fl-h, 100dvh)); padding: var(--fl-h, 100svh) 0; pointer-events: none; }
@keyframes fl-fade { from { opacity: 0; } to { opacity: 1; } }
.fl-panel { pointer-events: auto; box-sizing: border-box; width: 400px; max-width: calc(100% - 48px); margin: 0 0 var(--fl-h, 100svh) max(24px, calc(50% - 660px)); padding: 18px 22px; border: 1px solid rgba(255,255,255,.16); border-radius: 14px; color: #fff; background: rgba(34,38,44,.58); -webkit-backdrop-filter: blur(16px) saturate(1.3); backdrop-filter: blur(16px) saturate(1.3); box-shadow: 0 6px 28px rgba(10,15,20,.25); font: 400 17px/1.5 "Public Sans", system-ui, sans-serif; text-align: left; }
.fl-panel.fl-more { margin-bottom: calc(var(--fl-h, 100svh) / 2); }
.fl-panel.fl-near { margin-bottom: calc(var(--fl-h, 100svh) / 4); }
.fl-panel:last-child { margin-bottom: 0 !important; }
.fl-panel > * { margin: 0 !important; color: #fff !important; font: inherit !important; }
.fl-panel > * + * { margin-top: .6em !important; }
.fl-panel a, .fl-panel a:visited { color: #fff !important; text-decoration: underline !important; }
.fl-on.fl-narrow > .fl-list > .fl-panel { width: auto; max-width: none; margin-left: 12px; margin-right: 12px; padding: 14px 16px; }
/* A photo over the room the map keeps for it. Mapillary's viewer is drawn large and small again, its buttons off the edges. */
.fl-photo { position: absolute; z-index: 1; overflow: hidden; border-radius: 5px; background: #d5dae0; }
.fl-photo[hidden] { display: none; }
.fl-photo img { display: block; width: 100%; height: 100%; margin: 0 !important; object-fit: cover; border: 0; border-radius: 0; }
.fl-photo iframe { position: absolute !important; left: -15%; top: -24%; width: 320% !important; height: 362% !important; max-width: none !important; max-height: none !important; margin: 0 !important; border: 0; transform: scale(.4); transform-origin: 0 0; pointer-events: none; }
.fl-photo span { position: absolute; left: 0; right: 0; top: 30%; text-align: center; color: #16191d; font: 500 12px/1.3 "Public Sans", system-ui, sans-serif; }
.fl-photo a { position: absolute; left: 0; right: 0; bottom: 0; padding: 2px 5px; background: rgba(22,25,29,.72); color: #fff !important; font: 500 10px/1.3 "Public Sans", system-ui, sans-serif; text-decoration: none !important; }
/* A step's slide covers the map, fitted to the room beside the panels, with its credit under it. */
.fl-slide { position: absolute; inset: 0; z-index: 2; background: #f4f6f8; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .5s, visibility 0s .5s; }
.fl-slide.fl-up { opacity: 1; visibility: visible; pointer-events: auto; transition: opacity .5s; }
.fl-slide-layer { position: absolute; inset: 0; animation: fl-fade .5s; transition: opacity .5s; }
.fl-slide-layer.fl-gone { opacity: 0; pointer-events: none; }
.fl-slide-label { position: absolute; font: 600 14px/20px "Public Sans", system-ui, sans-serif; color: #1f2933; }
.fl-slide-in { position: absolute; box-shadow: 0 4px 22px rgba(10,15,20,.18); background: #fff; }
.fl-slide-in img { display: block; width: 100%; height: 100%; margin: 0 !important; border: 0; border-radius: 0; }
.fl-slide-mark { position: absolute; box-sizing: border-box; animation: fl-mark-in .5s; border: 3px solid #efb118; border-radius: 4px; box-shadow: 0 0 0 2px rgba(255,255,255,.7); }
.fl-slide-mark-label { position: absolute; left: 100%; top: 50%; transform: translate(8px, -50%); white-space: nowrap; padding: 2px 10px; border: 2px solid #efb118; border-radius: 999px; background: #fff; color: #1f2933; font: 700 clamp(13px, 1.6vw, 18px)/1.3 "Public Sans", system-ui, sans-serif; }
.fl-slide-mark-label.fl-inside { left: auto; right: 4px; transform: translateY(-50%); }
.fl-slide-mark-num { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px; background: #efb118; color: #1f2933; font: 700 12px/1 "Public Sans", system-ui, sans-serif; }
.fl-slide-mark > .fl-slide-mark-num { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); min-width: clamp(14px, 1.5vw, 20px); height: clamp(14px, 1.5vw, 20px); padding: 0 3px; font-size: clamp(11px, .9vw, 12px); box-shadow: 0 0 0 1px #fff; }
.fl-slide-key { position: absolute; display: flex; flex-wrap: wrap; gap: 4px 8px; max-width: calc(100% - 24px); }
.fl-slide-key[hidden] { display: none; }
.fl-slide-key-item { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px 2px 3px; border: 2px solid #efb118; border-radius: 999px; background: #fff; color: #1f2933; font: 700 clamp(13px, 1.2vw, 16px)/1.3 "Public Sans", system-ui, sans-serif; white-space: nowrap; }
.fl-slide-credit { position: absolute; font: 500 12px/1.3 "Public Sans", system-ui, sans-serif; color: #3d4652 !important; }
@keyframes fl-mark-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .fl-slide-mark, .fl-slide-layer { animation: none; } .fl-slide, .fl-slide.fl-up, .fl-slide-layer { transition: none; } }
/* Exit stays at the top right while the story is on screen, over the map and the panels. */
.fl-bar { position: sticky; top: var(--fl-top, 0px); height: 0; z-index: 10; }
.fl-exit { position: absolute; top: 12px; right: 12px; min-height: 44px; min-width: 72px; padding: 0 20px; border: 1px solid rgba(255,255,255,.2); border-radius: 22px; background: rgba(34,38,44,.86); color: #fff; font: 600 1rem/1 "Public Sans", system-ui, sans-serif; cursor: pointer; }
.fl-exit:hover { background: #22262c; }
.fl-exit:focus-visible { outline: 3px solid #fff; outline-offset: -5px; }
.fl-narrow .fl-exit { top: 8px; right: 8px; }
.fl-replay { display: none; font: 600 1rem/1 "Public Sans", system-ui, sans-serif; min-height: 44px; padding: 0 22px; border-radius: 10px; border: 0; background: #2f7d76; color: #fff; cursor: pointer; }
.fl-replay:hover { background: #256660; }
.fl-on.fs-collapsed { display: flex; align-items: center; gap: 16px; width: auto !important; margin: 24px 0 !important; }
.fl-on.fs-collapsed > .fl-list, .fl-on.fs-collapsed > .fl-bar { display: none; }
.fl-on.fs-collapsed > .fl-graphic { position: relative; top: auto; flex: none; border: 1px solid #b9c2cc; border-radius: 8px; cursor: pointer; }
.fl-on.fs-collapsed > .fl-replay { display: block; }
`;
