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
 * How far a text box is through its step, Bryan's definition (2026-12-14, on the comfort story: "text box bottom edge
 * fully on screen is 1.0 and text box top edge leaving screen is 2.0"): 0 as its foot comes wholly onto the screen, 1 as
 * its top leaves the screen's top, in proportion between, below 0 before and above 1 after. top and bottom are the box's
 * edges as it scrolls, T the top of what's on screen and H its height. Step n's keyframe "n.k" plays at k tenths.
 */
export function stepProgress(top, bottom, T, H) {
  var span = H - (bottom - top);
  if (span <= 0) return T + H >= bottom ? 1 : (T + H - bottom) / H;   // a box taller than the screen: whole once its foot is in
  return (T + H - bottom) / span;
}

/**
 * Start a story. o:
 *   box, graphic, slot, list, replay   its elements: the whole, the pinned stage, where the frame goes, the scrolling
 *                                      column, and the button that opens a closed story again
 *   cards      [{ card, state, states }]: each step's words, its map state and the states of its later "[n]" parts
 *   stops      frame-story.mjs's beatStops
 *   frame      makes the map's iframe (not yet in the page), or a promise of it; one already in the slot has its map up
 *   messages   { state, ready, idle }: the map's message names
 *   origin     where messages to the map may go
 *   onMessage  anything else the map's frame says
 *   onState    each state the map is sent; onView: the view string an idle message carries (the full map's address
 *              for what the frame drew), both for the page's Open Interactive Map button
 *   scroller   the element the page scrolls in; nothing for the window
 *   fill       true where the box isn't already as wide as the screen: it is laid out to fill the scroller
 *   photos     every photo its steps show ({ label, mapillary or img, by, license, href }), loaded in the background
 * Returns { collapse, expand, step, stop }.
 */
export function flowStory(o) {
  var box = o.box, graphic = o.graphic, sc = o.scroller || null, gone = false;
  var busy = false, busyT = null, panels = [], states = [], subAt = [], frame = null, ready = false, active = -1, subs = [], shown = [], late = [], lateAt = 0, wait = null, photos = {}, collapsed = false, size = null, off = [];
  var still = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; };
  var REST = 12, band = 0;   // on a phone, the gap kept under a panel at the screen's foot, and the tallest panel's height
  var narrow = function () { return (size ? size[0] : box.clientWidth) <= 760; };
  var top0 = function () { return sc ? sc.getBoundingClientRect().top + sc.clientTop : 0; };   // the top of what's on screen
  var high = function () { return sc ? sc.clientHeight : window.innerHeight; };
  var move = function (d) { (sc || window).scrollBy({ top: d, behavior: "instant" }); };
  function on(t, k, f, opt) { t.addEventListener(k, f, opt); off.push(function () { t.removeEventListener(k, f, opt); }); }

  var slides = [], slideBox = null, cardPics = [], cardStates = [], opening = null, pre = false;
  // On a phone a text box taller than a third of the screen covers too much of the map, so it splits at its paragraph
  // breaks into boxes that follow one another, each paragraph whole (Bryan, 2026-12-14: "on mobile, let's triage and be
  // open to splitting up text boxes at the paragraphs when needed"). Paragraphs go into one box while it stays within
  // the third; a paragraph taller than that on its own keeps a box of its own. The later boxes carry the same beat, so
  // they show the map as the first left it. Laid out once, at the width the story opens at.
  function phoneSplit(parts) {
    if (!narrow()) return parts;
    var lim = high() / 3, had = [box.classList.contains("fl-on"), box.classList.contains("fl-narrow"), o.list.classList.contains("fl-list")];
    box.classList.add("fl-on", "fl-narrow"); o.list.classList.add("fl-list");
    var probe = document.createElement("div"); probe.className = "fl-panel"; probe.style.visibility = "hidden";
    o.list.appendChild(probe);
    var tall = function (html) { probe.innerHTML = html; return probe.offsetHeight > lim; };
    var out = [];
    parts.forEach(function (p) {
      if (!tall(p.html)) { out.push(p); return; }
      var t = document.createElement("div"); t.innerHTML = p.html;
      var kids = [].slice.call(t.children), cur = "";
      if (kids.length < 2) { out.push(p); return; }
      kids.forEach(function (k) {
        var next = cur + k.outerHTML;
        if (cur && tall(next)) { out.push({ html: cur, beat: p.beat, sub: p.sub, split: 1 }); cur = k.outerHTML; } else cur = next;
      });
      out.push({ html: cur, beat: p.beat, sub: p.sub, split: 1 });
    });
    probe.remove();
    if (!had[0]) box.classList.remove("fl-on"); if (!had[1]) box.classList.remove("fl-narrow"); if (!had[2]) o.list.classList.remove("fl-list");
    return out;
  }
  o.cards.forEach(function (c) {
    // a step may show a slide over the map: an image on a line of its own in the card, which its state's "slide" places
    var pics = [].slice.call(c.card.querySelectorAll("img")).filter(function (im) { return !im.parentNode.textContent.trim(); }), pic = pics[0] || null;
    var parts = phoneSplit(panelsOf(c.card)), max = parts.reduce(function (m, p) { return Math.max(m, p.beat); }, 1);
    var stops = o.stops(c.state, c.states || {}, { max: max, after: {} });
    var ends = function (from) { return stops.slice(from).map(function (b) { return b.subs ? b.subs[b.subs.length - 1].state : b.state; }); };
    // no words: its maps go on the panel before it, or, before any panel, show until the first comes in
    if (!parts.length) { var all = ends(0); if (late.length) late[late.length - 1] = late[late.length - 1].concat(all); else opening = all[all.length - 1]; return; }
    parts.forEach(function (p, k) {
      var el = document.createElement("div"), next = parts[k + 1];
      // a "[1.5]" panel comes in a quarter of a screen after the one before it, a "[2]" panel half a screen after
      el.className = "fl-panel" + (next && next.sub ? " fl-near" : max > 1 && k < parts.length - 1 ? " fl-more" : "");
      el.innerHTML = p.html;
      if (p.split) el.setAttribute("data-split", "");
      panels.push(el);
      slides.push(pic);
      cardPics.push(pics);
      cardStates.push([c.state].concat(Object.keys(c.states || {}).map(function (key) { return c.states[key]; })));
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
      subAt.push(p.sub / 10);
      shown.push(0);
      late.push(k < parts.length - 1 ? [] : ends(max));
    });
  });
  if (!panels.length) return { collapse: function () {}, expand: function () {}, step: function () {}, stop: function () {} };
  o.list.textContent = "";
  // before each panel a mark with no height: where the panel's top would be if it scrolled, as it does on a wide screen,
  // since on a phone the panel stops at the screen's foot (CSS sticky) and its own box stays put there
  var ats = panels.map(function (el) { var at = document.createElement("div"); at.className = "fl-at"; at.setAttribute("aria-hidden", "true"); o.list.appendChild(at); o.list.appendChild(el); return at; });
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
      // On a phone each panel scrolls with the page, under the reader's finger, the whole way up the screen (Bryan,
    // 2026-12-15, on an iPhone: "Instead of having text boxes snap, can you please have them scroll — the lack of
    // feedback when I scroll is disturbing"); read() fades it out over the screen's top half. The map keeps the room the
    // tallest panel takes at the foot clear (pad), where a panel is when its step's map comes in.
    band = 0;
    panels.forEach(function (el) {
      el.style.top = "";
      if (!collapsed && narrow()) band = Math.max(band, el.offsetHeight || 0);
    });
  }
  // A panel's box as it scrolls with the page: its mark's top (the mark sits just above it) and its own height.
  function natBox(i) {
    var r = panels[i].getBoundingClientRect();
    if (!narrow() || !ats[i].getBoundingClientRect) return r;
    var t = ats[i].getBoundingClientRect().top;
    return { top: t, bottom: t + r.height, height: r.height };
  }
  // The room the map keeps clear: the panels' column on a wide screen, and on a phone only a margin.
  function pad() {
    // on a phone the map keeps clear of the tallest panel; on a wider screen, of the column of panels on the left
    if (narrow()) return roomy({ top: 64, right: 12, bottom: Math.round(band + 2 * REST), left: 12 });
    var r = panels[0].getBoundingClientRect(), g = box.getBoundingClientRect();
    return roomy({ top: 72, right: 24, bottom: 30, left: Math.round(r.right - g.left + 30) });
  }
  // Padding is finite and leaves the map at least 120 px each way, at any width and height, and while collapsed to its
  // thumbnail (the frame keeps its full size then): padding past the map's own size leaves MapLibre no room to fit a
  // view, and it throws "Invalid LngLat object: (NaN, -90)". Sides shrink in proportion when they would not fit.
  function roomy(p) {
    var w = collapsed && size ? size[0] : graphic.clientWidth || window.innerWidth, h = collapsed && size ? size[1] : graphic.clientHeight || high();
    var fit = function (a, b, room) {
      a = isFinite(a) ? Math.max(0, a) : 0; b = isFinite(b) ? Math.max(0, b) : 0;
      var f = a + b > room ? Math.max(0, room) / (a + b) : 1;
      return [Math.floor(a * f), Math.floor(b * f)];
    };
    var v = fit(p.top, p.bottom, h - 120), u = fit(p.left, p.right, w - 120);
    return { top: v[0], right: u[1], bottom: v[1], left: u[0] };
  }
  function stateAt(i) { return pre ? opening : lateAt ? late[i][lateAt - 1] : shown[i] ? subs[i][shown[i] - 1].state : states[i]; }
  // The panel's own timed changes, once it is wholly on screen and the map is up.
  // The panel's own changes, "1.1", "1.2" ..., follow the scroll, each at its own point of the panel's way up, and back
  // off again in reverse on the way back down (Bryan, 2026-12-11: "if I scroll backwards in reverse that things playback
  // backwards"). The point is stepProgress()'s, Bryan's definition (2026-12-14): "text box bottom edge fully on screen
  // is 1.0 and text box top edge leaving screen is 2.0", so "1.3" comes in three tenths of the way between the two. A
  // "[1.5]" panel starts at its own .5, so its "1.7" comes in when it has gone two fifths of its way.
  function wantOf(i) {
    var n = subs[i].length;
    if (!n || still()) return n;
    var b = natBox(i), s0 = subAt[i], p = s0 + (1 - s0) * stepProgress(b.top, b.bottom, top0(), high()), k = 0;
    while (k < n && subs[i][k].at <= p + 1e-6) k++;
    return k;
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
  // Out of sight but on the screen, under the map: a frame off the screen or hidden is one the browser stops drawing,
  // and Mapillary's viewer then fetches no picture until its step shows it, too late to be seen (Bryan, 2026-12-14: "all
  // three streets ... don't preload images, so they don't show up before they suddenly disappear for the next step").
  // Held until the map has drawn its first step: three Mapillary viewers are about 3 MB of script, and loaded with the
  // page they took the line from the map's own data, which drew 5 seconds after the story came on screen at 10 Mbps
  // where it now draws in about 2 (Bryan, 2026-12-14: "Loading time was really slow on the map? It was blank for a
  // while"). No step before the biking ones shows a photo. tests/story-first-paint-test.mjs
  var mapDrawn = false, held = [];
  function preload(list) {
    if (!mapDrawn) { held = held.concat(list || []); return; }
    (list || []).forEach(function (p) {
      var el = photos[String(p.mapillary || p.img)] ? null : photoOf(p);
      if (el) { el.setAttribute("data-pre", ""); el.style.left = "0px"; el.style.top = "0px"; el.style.width = (narrow() ? 154 : 194) + "px"; el.style.height = (narrow() ? 80 : 108) + "px";   /* about a callout's photo, which Mapillary's viewer may keep its first size for */ el.style.opacity = "0"; el.style.zIndex = "-1"; el.style.pointerEvents = "none"; el.setAttribute("aria-hidden", "true"); }
    });
  }
  function drawPhotos(list) {
    var keep = {};
    (list || []).forEach(function (p) {
      var id = String(p.mapillary || p.img), el = photoOf(p);
      if (!el) return;
      el.removeAttribute("data-pre"); el.removeAttribute("aria-hidden"); el.style.opacity = el.style.zIndex = el.style.pointerEvents = "";
      keep[id] = 1;
      ["left", "top", "width", "height"].forEach(function (k, n) { el.style[k] = p.box[n] + "px"; });
    });
    // one still loading for a later step stays where it loads
    Object.keys(photos).forEach(function (id) { photos[id].hidden = !keep[id] && !photos[id].hasAttribute("data-pre"); });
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
      layer.innerHTML = '<div class="fl-slide-label"></div><div class="fl-slide-in"><a class="fl-slide-open" target="_blank" rel="noopener" title="Open full size"><img alt=""></a></div><svg class="fl-slide-lines" aria-hidden="true"></svg><a class="fl-slide-credit" target="_blank" rel="noopener"></a>';
      var im = layer.querySelector("img");
      var from = (cardPics[active] || []).filter(function (p) { return p.src === src; })[0];
      im.src = src; im.alt = (from && from.alt) || sl.label || "";
      // a tap opens the slide full size, since on a phone its words are small
      layer.querySelector(".fl-slide-open").href = src;
      slideBox.appendChild(layer);
    }
    var lab = layer.querySelector(".fl-slide-label"), inner = layer.querySelector(".fl-slide-in"), cr = layer.querySelector(".fl-slide-credit"), lines = layer.querySelector(".fl-slide-lines");
    lab.textContent = sl.label || ""; lab.hidden = !sl.label;
    cr.textContent = sl.credit || "Source";
    if (/^https:\/\//.test(sl.href || "")) cr.href = sl.href; else cr.removeAttribute("href");
    var marks = JSON.stringify(sl.marks || []);
    if (layer.getAttribute("data-marks") !== marks) {
      layer.setAttribute("data-marks", marks);
      [].slice.call(layer.querySelectorAll(".fl-slide-mark, .fl-slide-tag")).forEach(function (d) { d.parentNode.removeChild(d); });
      (sl.marks || []).forEach(function (m) {
        var d = document.createElement("div");
        d.className = "fl-slide-mark";
        ["left", "top", "width", "height"].forEach(function (k, n) { d.style[k] = Number(m[n]) + "%"; });
        inner.appendChild(d);
        // A mark may name what it outlines, its fifth element: a label in clear room beside or under the slide, near the
        // mark, with a line to it, coming in with the words that name it (Bryan, 2026-12-12: "Stop using callouts using
        // numbers. Lay out a label somewhere on the page that doesn't cover important content, near the thing you're
        // labeling and draw a line to it"). Its sixth, if any, says where: "right", "left", "above" or "below" the slide,
        // or [x, y], the label's right edge and top in percent of the slide. With none, the labels sit on the slide, in
        // the marks' colour, stacked just left of the marks and starting a little above the first (Bryan, 2026-12-14, on
        // slide 9: "use the same orange color that you used for the outline in the callout label as a background ... put
        // both of the callouts closer to where they're pointing to ... just above the gray box").
        if (typeof m[4] === "string" && m[4]) {
          var t = document.createElement("div"); t.className = "fl-slide-tag"; t.textContent = m[4];
          t.sfMark = { box: m.slice(0, 4).map(Number), side: m[5] || "" };
          if (!/^(left|right|above|below)$/.test(t.sfMark.side)) t.className += " fl-slide-tag-on";
          layer.appendChild(t);
        }
      });
    }
    var tags = [].slice.call(layer.querySelectorAll(".fl-slide-tag"));
    var LH = sl.label ? 26 : 0, g = graphic.getBoundingClientRect(), r = pad(), w = g.width - r.left - r.right;
    var ratio = sl.ratio || (!sl.src && pic && pic.naturalWidth && pic.naturalHeight ? pic.naturalWidth / pic.naturalHeight : 4 / 3);
    // Labels go beside the slide where there is room for them, else over or under it: over for a mark in the slide's
    // top half, under for one in its bottom half, so no label's line runs across another's mark. The room is kept for
    // the most labels any of the card's steps puts on this slide, so the slide doesn't move as they come in (Bryan,
    // 2026-12-12: "Make sure the slide doesn't shift at all between 1-2, so the only motion is the callouts").
    var sideOf = function (m) { var s = m[5]; return s === "left" || s === "right" || s === "above" || s === "below" ? s : "on"; };
    var onSlide = function (t) { return sideOf(t.sfMark.box.concat(["", t.sfMark.side])) === "on"; };
    var most = { above: 0, below: 0, any: tags.filter(function (t) { return !onSlide(t); }).length };
    (cardStates[active] || []).forEach(function (x) {
      var o = x && x.slide;
      if (!o || (o.src || "") !== (sl.src || "")) return;
      var n = { above: 0, below: 0, any: 0 };
      (o.marks || []).forEach(function (m) { if (typeof m[4] === "string" && m[4]) { var sd = sideOf(m); if (sd === "on") return; n.any++; if (sd === "above" || sd === "below") n[sd]++; } });
      most.above = Math.max(most.above, n.above); most.below = Math.max(most.below, n.below); most.any = Math.max(most.any, n.any);
    });
    var tagH = tags.reduce(function (a, t) { return onSlide(t) ? a : Math.max(a, t.offsetHeight || 0); }, 0) || 26;
    var h0 = g.height - r.top - r.bottom - 28 - LH, W0 = Math.max(0, Math.min(w, h0 * ratio));
    var beside = most.any && (w - W0) / 2 >= 248;
    var KA = most.above && !beside ? most.above * (tagH + 14) : 0, KB = most.below && !beside ? most.below * (tagH + 14) : 0, h = h0 - KA - KB;
    var W = beside ? W0 : Math.max(0, Math.min(w, h * ratio)), SH = W / ratio;
    inner.style.width = Math.round(W) + "px"; inner.style.height = Math.round(SH) + "px";
    var x0 = Math.round(r.left + (w - W) / 2), y = LH + KA + (narrow() ? r.top : r.top + (h - SH) / 2);   // on a phone, at the top, clear of where the panels come in
    inner.style.left = x0 + "px"; inner.style.top = Math.round(y) + "px";
    lab.style.left = inner.style.left; lab.style.top = Math.round(y - KA - LH) + "px";
    // each label level with its mark beside the slide, or over or under it, in the marks' order, the nearest the slide
    // for the mark nearest that edge; a straight line from the label to the mark, through the empty right part of its box
    var segs = [], low = { left: -1e9, right: -1e9 };
    // On the slide: the labels in their marks' order, right edges a short gap left of the leftmost mark, the first
    // starting just over a quarter of its mark's height above that mark's top, each under the one before; sized to the slide, so
    // they keep their place on it at every width, and never under 8.5px. A straight line from each label's right edge
    // to its mark's left edge, kept inside the mark's height, so the lines run apart and cross nothing.
    var on = tags.filter(onSlide).sort(function (a, b) { return a.sfMark.box[1] - b.sfMark.box[1]; });
    var onLeft = Math.min.apply(null, on.map(function (t) { return t.sfMark.box[0]; }).concat([100])), onLow = -1e9;
    on.forEach(function (t) {
      t.style.fontSize = Math.max(8.5, Math.min(14, SH * 0.024)).toFixed(1) + "px";
      var b = t.sfMark.box, at = Array.isArray(t.sfMark.side) ? t.sfMark.side.map(Number) : null;
      var mx = x0 + b[0] / 100 * W, my = y + b[1] / 100 * SH, mh = b[3] / 100 * SH, lw = t.offsetWidth || 0, lh = t.offsetHeight || 0;
      var rx = at ? x0 + at[0] / 100 * W : x0 + (onLeft - 2.6) / 100 * W;
      var ly = at ? y + at[1] / 100 * SH : Math.max(on[0] === t ? my - mh * 0.28 : -1e9, onLow);
      onLow = ly + lh + Math.floor(SH * 0.003);
      var ay = ly + lh / 2, by = Math.max(my + mh * 0.2, Math.min(my + mh * 0.8, ay));
      t.style.left = Math.round(rx - lw) + "px"; t.style.top = Math.round(ly) + "px";
      segs.push('<line x1="' + Math.round(rx) + '" y1="' + Math.round(ay) + '" x2="' + Math.round(mx) + '" y2="' + Math.round(by) + '"/>');
    });
    tags = tags.filter(function (t) { return !onSlide(t); });
    var over = tags.filter(function (t) { return !beside && sideOf(t.sfMark.box.concat(["", t.sfMark.side])) === "above"; }).sort(function (a, b) { return a.sfMark.box[1] - b.sfMark.box[1]; });
    var under = tags.filter(function (t) { return !beside && sideOf(t.sfMark.box.concat(["", t.sfMark.side])) === "below"; }).sort(function (a, b) { return a.sfMark.box[1] - b.sfMark.box[1]; });
    tags.forEach(function (t) {
      var b = t.sfMark.box, mx = x0 + b[0] / 100 * W, my = y + b[1] / 100 * SH, mw = b[2] / 100 * W, mh = b[3] / 100 * SH;
      var lw = t.offsetWidth || 0, lh = t.offsetHeight || 0, lx, ly, ax, ay, bx, by, k;
      if (beside) {
        var side = t.sfMark.side === "left" || t.sfMark.side === "right" ? t.sfMark.side : mx + mw / 2 < x0 + W / 2 ? "left" : "right";
        ly = Math.max(my + mh / 2 - lh / 2, low[side]); low[side] = ly + lh + 8;
        lx = side === "left" ? x0 - 20 - lw : x0 + W + 20;
        ax = side === "left" ? lx + lw : lx; ay = ly + lh / 2; bx = side === "left" ? mx : mx + mw; by = my + mh / 2;
      } else {
        bx = mx + mw * (over.indexOf(t) >= 0 ? 0.88 : 0.7); ax = bx;   // the two sides' lines apart, so neither reads as running on through the other's mark
        lx = Math.max(r.left, Math.min(g.width - r.right - lw, bx - lw / 2));
        if ((k = over.indexOf(t)) >= 0) { ly = y - (over.length - k) * (tagH + 14) + 6; ay = ly + lh; by = my; }
        else { k = under.indexOf(t); ly = y + SH + 8 + k * (tagH + 14); ay = ly; by = my + mh; }
      }
      t.style.left = Math.round(lx) + "px"; t.style.top = Math.round(ly) + "px";
      segs.push('<line x1="' + Math.round(ax) + '" y1="' + Math.round(ay) + '" x2="' + Math.round(bx) + '" y2="' + Math.round(by) + '"/>');
    });
    lines.innerHTML = segs.join("");
    cr.style.left = inner.style.left; cr.style.top = Math.round(y + SH + 6 + KB) + "px";
  }
  function send(duration) {
    drawSlide();
    if (o.onState && active >= 0) o.onState(stateAt(active));   // the page's Open Interactive Map button follows the map
    if (!ready || collapsed || active < 0) return;
    busy = true; clearTimeout(busyT);
    busyT = setTimeout(function () { busy = false; arm(); }, 6000);   // a map that never says it's done doesn't hold the story
    frame.contentWindow.postMessage({ type: o.messages.state, state: stateAt(active), pad: pad(), duration: still() ? 0 : duration }, o.origin);
  }
  function read() {
    if (collapsed || gone) return;
    var H = high(), T = top0(), at = 0, nar = narrow();
    // A panel's map comes in once the whole panel is on screen, its foot in, not as its top comes in (Bryan, 2026-12-12:
    // "[1] on a text box is a timing point when the whole text box is visible on the bottom of screen, not when it starts").
    for (var i = 1; i < panels.length; i++) if (natBox(i).bottom <= T + H + 1) at = i;
    // On a phone a panel is whole until its foot is a quarter of the way up the screen, then fades as it rises, gone
    // once its foot is halfway up (Bryan, 2026-12-15: "have them start fading once the bottom edge gets 1/4 way up the
    // phone screen"), so the one before is gone by the time the next part's panel is wholly on screen.
    if (nar) panels.forEach(function (el) {
      var o = Math.max(0, Math.min(1, ((el.getBoundingClientRect().bottom - T) / H - 0.5) / 0.25));
      el.style.opacity = o >= 1 ? "" : o.toFixed(3);
      el.style.visibility = o > 0 ? "" : "hidden";
    });
    else panels.forEach(function (el) { el.style.visibility = ""; if (/\bfl-(more|near)\b/.test(el.className)) el.style.opacity = still() ? "" : fadeOf(el.getBoundingClientRect().bottom - T, H).toFixed(3); else el.style.opacity = ""; });
    // how far the panel has come, from its top at the screen's foot to its foot at the screen's top
    var r = natBox(at), far = Math.min(late[at].length, Math.max(0, Math.floor((T + H - r.top) / (H + r.height) * (late[at].length + 1))));
    // a story that opens on a wordless card shows its map until the first panel is wholly on screen, its foot up past
    // the screen's foot (within a pixel: at the story's top, as Replay leaves it, the panel sits a fraction either side)
    var was = pre;
    pre = !!opening && at === 0 && natBox(0).bottom > T + H + 1;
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
      if (f.parentNode === o.slot) { ready = true; send(0); arm(); } else o.slot.appendChild(frame);
      if (collapsed) thumb();
    });
  }
  on(window, "message", function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === o.messages.ready) { ready = true; send(0); arm(); }
    if (e.data.type === o.messages.idle && o.onView && typeof e.data.view === "string") o.onView(e.data.view);   // the map's own address for what it drew
    if (e.data.type === o.messages.idle) { box.sfShown = e.data.n; window.__ready = 2; busy = false; clearTimeout(busyT); arm(); if (!mapDrawn) { mapDrawn = true; preload(held); held = []; } }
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
  // To a panel: in the middle of the screen, or on a phone near the foot with its timed changes in, before the next comes up
  function step(i) {
    var r = natBox(i), H = high();
    if (!narrow()) { move(r.top - top0() - (H - r.height) / 2); read(); return; }
    // as far up as its last change's point (stepProgress), short of the next panel
    var last = subs[i].length ? subs[i][subs[i].length - 1].at : 0, f = Math.max(0, (last - subAt[i]) / (1 - subAt[i])) + 0.02;
    // short of the fade (read()), its words in view
    var room = i + 1 < panels.length ? natBox(i + 1).top - r.bottom - H * 0.02 : REST + 20, want = Math.min(room, f * Math.max(1, H - r.height));
    move(r.bottom - top0() - H + Math.max(REST, want)); read();
  }

  // Every photo the story's steps show, named by the page, loads in the background (Bryan, 2026-12-14: "Please make sure
  // we preload images in the background") once the map has drawn its first step (preload(), above), well ahead of the
  // steps that show them. The map names them again as it starts, for a page that names none.
  function preloadSoon() {
    if (gone || !o.photos || !o.photos.length) return;
    var go = function () { if (!gone) preload(o.photos); };
    if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 200);
  }
  preloadSoon();
  layout();
  // the panels' heights, which set where each stops on a phone, once the page's fonts are in
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (!gone && !collapsed) { layout(); read(); } });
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
.fl-panel code { padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,.16) !important; color: #fff !important; font: .9em/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; }
.fl-panel > * + * { margin-top: .6em !important; }
.fl-panel a, .fl-panel a:visited { color: #fff !important; text-decoration: underline !important; }
.fl-on.fl-narrow > .fl-list > .fl-panel { width: auto; max-width: none; margin-left: 12px; margin-right: 12px; padding: 14px 16px; }
/* On a phone the story ends a screen after its last panel, so that panel rises and fades as the others do. */
.fl-on.fl-narrow > .fl-list { padding-bottom: calc(var(--fl-h, 100svh) / 2); }
.fl-on.fl-narrow > .fl-list > .fl-panel:last-child { margin-bottom: calc(var(--fl-h, 100svh) / 2) !important; }
.fl-at { height: 0; }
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
.fl-slide-open { display: block; width: 100%; height: 100%; cursor: zoom-in; }
/* A mark's label: plain words in a white box, with a dark line to the mark, faded in with its words. */
.fl-slide-tag { position: absolute; z-index: 1; max-width: 220px; padding: 3px 9px; border-radius: 6px; background: #fff; color: #1f2933; box-shadow: 0 1px 6px rgba(10,15,20,.22); font: 700 clamp(13px, 1.2vw, 16px)/1.3 "Public Sans", system-ui, sans-serif; animation: fl-mark-in .5s; }
/* a label on the slide takes its mark's orange, so it reads as that mark's; dark text on it is about 9:1 */
.fl-slide-tag.fl-slide-tag-on { max-width: none; white-space: nowrap; padding: 0 .45em; border-radius: 3px; background: #efb118; color: #1f2933; box-shadow: 0 0 0 1px rgba(255,255,255,.8); line-height: 1.1; }
.fl-slide-lines { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; stroke: #22262c; stroke-width: 1.5; animation: fl-mark-in .5s; }
.fl-slide-credit { position: absolute; font: 500 12px/1.3 "Public Sans", system-ui, sans-serif; color: #3d4652 !important; }
@keyframes fl-mark-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .fl-slide-mark, .fl-slide-layer, .fl-slide-tag, .fl-slide-lines { animation: none; } .fl-slide, .fl-slide.fl-up, .fl-slide-layer { transition: none; } }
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
