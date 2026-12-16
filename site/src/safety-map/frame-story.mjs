// The site's scroll story over a framed map (the comfort map, the convenience map): the glue between the story's
// steps and the map in its frame, and its CSS. A map's story module (src/comfort-map/story.mjs,
// src/convenience-map/story.mjs) passes what differs: its data-story name, its stage, the attribute holding the
// frame's address, and the messages its map's story mode speaks.
//
// The glue sends each step's state to the frame's map, with the room the words take as camera padding: a column on the
// left on a wide screen, or the side or edge of the corner the step puts the box in (BOXES), and the bottom of the
// screen on a phone. The steps' cards don't scroll past the map: one box of
// words sits in a fixed place on it and cross-fades from one step's words to the next as the map flies to that step's
// view (Bryan, 2026-12-07: "Scrolling boxes are weird. Have them cross fade while map transitions"); a step with no
// words shows the map alone. Each step is one screen of scroll that the page snaps to (stepScroll). The board draws the same stories in a doc with
// content/transportation/safer-streets-whitepaper/components/map-story.mjs.

// A step may say where its words box sits on a wide screen, with "box" in its state (Bryan, 2026-12-07, on the transit
// story: "probably better layout to put these boxes up top, or move them around to highlight what we're talking
// about"): "top-left", "top-right", "bottom-left" or "bottom-right", or "middle-left", the default. The key is the
// story's, not the map's, so the map never sees it. A phone keeps the box at its foot whatever the step says.
export const BOXES = ["middle-left", "top-left", "top-right", "bottom-left", "bottom-right"];

/** A step's state split into where its words box sits and the state its map takes. */
export function boxOf(state) {
  var st = Object.assign({}, state || {}), box = st.box;
  delete st.box;
  return { box: BOXES.indexOf(box) >= 0 ? box : "middle-left", state: st };
}

/** The camera padding that keeps a step's subject clear of its words box on a wide screen. `card` is the box's place
 * on the map in pixels ({ left, top, right, bottom }), `base` the padding on the sides the box isn't on, `gap` the air
 * beside it. A box in the middle of the left takes the left side. A box in a corner takes its side or its edge (the
 * top for "top-left"), whichever leaves the bigger square for the map, since the city is about as wide as it is tall.
 * The board's MapStory (content/transportation/safer-streets-whitepaper/components/map-story.mjs) carries a copy,
 * which tests/story-box-test.mjs holds to this one. */
export function boxPad(box, W, H, card, base, gap) {
  var side = String(box).indexOf("right") >= 0 ? "right" : "left";
  var bySide = Object.assign({}, base);
  bySide[side] = Math.max(base[side], Math.round(side === "left" ? card.right + gap : W - card.left + gap));
  if (!/^(top|bottom)-/.test(box)) return bySide;
  var edge = box.indexOf("top") === 0 ? "top" : "bottom", byEdge = Object.assign({}, base);
  byEdge[edge] = Math.max(base[edge], Math.round(edge === "top" ? card.bottom + gap : H - card.top + gap));
  var room = function (p) { return Math.min(W - p.left - p.right, H - p.top - p.bottom); };
  return room(byEdge) > room(bySide) ? byEdge : bySide;
}

/** The step a Previous (dir -1) or Next (dir 1) click goes to from step `from`: the nearest one in that direction with
 * words, or -1. `worded[i]` says whether step i has words. A wordless step shows the map alone with no words box, and
 * the buttons ride in that box, so a click that landed on one would leave the reader on a blank map with no buttons
 * (Bryan, 2026-12-08: the card after a wordless step "never appears", whether he clicked next or scrolled). The board's
 * MapStory carries a copy, which tests/story-box-test.mjs holds to this one. */
export function wordedStep(worded, from, dir) {
  for (var i = from + dir; i >= 0 && i < worded.length; i += dir) if (worded[i]) return i;
  return -1;
}

// Beats: a card in several parts, each a snap stop of its own with its own map state (Bryan, 2026-12-10: "[2]" or
// "[2, 2s]" before a paragraph, "let's support having the [?] indicators in the middle of a sentence too (which means
// fade in that chunk of the paragraph as user scrolls)", and "All of these midpoint keyframes are places the user can
// snap to"). The words from a marker to the next one fade in at that stop, in space the box keeps for them; "[2, 2s]"
// also goes there by itself 2 seconds after the stop before it. The map's state at each stop is the step's
// states={{"2": {...}}}, laid over the stop before, where null takes a key away; "after" there times a stop that has no
// words. A card's last line "Then: cut", "Then: fade" or "Then: fly" says how the map moves on to the next card. The
// board's components carry copies of these five, which tests/story-beats-test.mjs holds to these.
/** HTML with each "[2]" or "[2, 2s]" in its text (never in a tag, and never a link's) swapped for an empty mark. */
export function markBeats(html) {
  return String(html).split(/(<[^>]*>)/).map(function (s) {
    return s.charAt(0) === "<" ? s : s.replace(/\[([1-9]\d?)(\*?)(?:,\s*(\d+(?:\.\d+)?)\s*s)?\](?!\()[ \t]*/g, function (_, n, fresh, t, at, all) {
      return (at && /\S/.test(all.charAt(at - 1)) ? " " : "") + '<i class="beat-mark" data-beat="' + n + '"' + (t ? ' data-after="' + t + '"' : "") + (fresh ? ' data-fresh="1"' : "") + "></i>";
    }).replace(/\[[1-9]\d?\.([1-9]\d?)\](?!\()[ \t]*/g, function (_, m) { return '<i class="sub-mark" data-sub="' + m + '"></i>'; });
  }).join("");
}

/** A card's text without its "Then: ..." last line, and the move that line names ("fly" when there is none). */
export function splitThen(text) {
  var m = /(?:^|\s)Then:\s*(cut|fade|fly)\s*$/i.exec(text);
  return m ? { text: text.slice(0, m.index).replace(/\s+$/, ""), then: m[1].toLowerCase() } : { text: text, then: "fly" };
}

/** Takes the marks out of a card, tags what each one brings in, and returns the last beat and the timed ones. */
export function wrapBeats(root) {
  var cur = 1, max = 1, after = {}, page = 1;
  var paged = [].slice.call(root.querySelectorAll(".beat-mark")).some(function (m) { return m.getAttribute("data-fresh"); });
  var bold = root.querySelector("strong"), title = bold && bold.parentNode;   // a first line all in bold
  if (title && (title !== root.querySelector("p") || title.textContent.trim() !== bold.textContent.trim())) title = null;
  (function walk(node) {
    [].slice.call(node.childNodes).forEach(function (c) {
      if (c.nodeType === 1 && c.classList.contains("beat-mark")) {
        cur = Number(c.getAttribute("data-beat"));
        max = Math.max(max, cur);
        if (c.getAttribute("data-fresh")) page = cur;
        if (c.getAttribute("data-after")) after[cur] = Number(c.getAttribute("data-after"));
        node.removeChild(c);
      } else if (c === title) return;
      else if (c.nodeType === 1 && (cur === 1 || c.querySelector(".beat-mark"))) walk(c);
      else if ((cur > 1 || paged) && (c.nodeType === 1 || (c.nodeType === 3 && c.textContent.trim()))) {
        var el = c;
        if (c.nodeType === 3) { el = document.createElement("span"); node.replaceChild(el, c); el.appendChild(c); }
        el.classList.add("beat");
        el.setAttribute("data-beat", cur);
        if (paged) el.setAttribute("data-page", page);
      }
    });
  })(root);
  return { max: max, after: after };
}

/** A card's stops: [{ state, after }], its own state first. `after` is the seconds before the story goes there itself. */
export function beatStops(state, states, marks) {
  var more = states || {}, out = [];
  var n = Math.max.apply(null, [marks.max].concat(Object.keys(more).map(function (key) { return Math.floor(Number(key)); })));
  function lay(st, at) { Object.keys(at).forEach(function (key) { if (at[key] === null) delete st[key]; else st[key] = at[key]; }); return st; }
  // A stop's "2.1", "2.2" ...: changes to the map that come in by themselves, each over the one before.
  function stop(k, st, after) {
    var s = { state: st, after: after }, last = st;
    var subs = Object.keys(more).filter(function (key) { return key.indexOf(k + ".") === 0; }).sort(function (a, b) { return a.split(".")[1] - b.split(".")[1]; });
    if (subs.length) s.subs = subs.map(function (key) {
      var at = Object.assign({}, more[key]), wait = at.after || 1.5;
      delete at.after;
      last = lay(Object.assign({}, last), at);
      // at: where in the step it plays, "2.3" at three tenths (flow-story.mjs, stepProgress)
      return { state: last, after: wait, at: Number("0." + key.split(".")[1]) };
    });
    out.push(s);
    return last;
  }
  var end = stop(1, Object.assign({}, state), 0);
  for (var k = 2; k <= n; k++) {
    var st = Object.assign({}, end), at = Object.assign({}, more[k]), after = marks.after[k] || at.after || 0;
    delete st.click;   // a click is acted out once, at its own beat
    delete at.after;
    end = stop(k, lay(st, at), after);
  }
  return out;
}

/** Shows a card's words up to beat n, keeping the room the later ones take. "[3*]" starts the text fresh on a phone: the
 * words of every other fresh start get is-gone, which only the phone's CSS hides (Bryan, 2026-12-10: "keep the same title
 * and panel, but swap out all of the text and start fresh"). n = 99 is reduced motion's: every word. */
export function showBeats(root, n) {
  var bs = [].slice.call(root.querySelectorAll(".beat")), page = 1;
  bs.forEach(function (b) {
    var k = Number(b.getAttribute("data-beat"));
    b.classList.toggle("is-later", k > n);
    if (k <= n) page = Math.max(page, Number(b.getAttribute("data-page")) || 1);
  });
  bs.forEach(function (b) { var p = Number(b.getAttribute("data-page")); b.classList.toggle("is-gone", !!p && p !== page && n < 99); });
  [].slice.call(root.querySelectorAll("p")).forEach(function (p) {   // a paragraph left with nothing to show
    var has = [].slice.call(p.childNodes).filter(function (c) { return c.textContent.trim(); });
    if (!p.classList.contains("beat")) p.classList.toggle("is-gone", has.length > 0 && has.every(function (c) { return c.nodeType === 1 && c.classList.contains("is-gone"); }));
  });
}

// How a reader's scroll moves a story from step to step (Bryan, 2026-12-09: "There's a big gap between when I start
// scrolling and when things start happening. Is it possible to have things start transitioning immediately? Card fading
// out. Next transition starting, but still snap for a second or two when I reach the next part and have some momentum").
// The card fades from the first pixel, and within 60 pixels the next step starts, wherever the scroll is headed. The
// step then holds through the scroll's momentum. The page jumps to the step's start, which doesn't show, because the
// map is pinned and the steps are empty.
export function stepScroll(o) {
  var rest = -1, hold = null, touching = false, mine = -1e9, wheelAt = -1e9, settle = 0, was = o.top(0), off = [];
  var now = function () { return performance.now(); };
  var on = function (k, f) { o.target.addEventListener(k, f, { passive: true }); off.push(function () { o.target.removeEventListener(k, f); }); };
  var last = o.count - 1;
  // While the map is pinned, moving the scroll is invisible: only the map and its card show.
  var pinned = function () { var H = o.height(); return o.top(0) <= 0.12 * H + 1 && o.top(last) > -0.2 * H; };
  var jump = function (i) { var d = o.top(i); if (Math.abs(d) > 1) o.scrollBy(d, "auto"); };
  var near = function () { var b = 0; for (var i = 1; i <= last; i++) if (Math.abs(o.top(i)) < Math.abs(o.top(b))) b = i; return b; };
  function arrive(i) {
    rest = i;
    o.fade(0);
    hold = { i: i, t: now() };
    if (!touching) jump(i);
    if (o.active() !== i) o.enter(i);
  }
  // A step holds for 0.9 seconds, and up to 2 while the same scroll is still running down.
  function held() {
    if (!hold) return false;
    var t = now() - hold.t;
    if (t > 2000 || (t > 900 && now() - wheelAt > 120)) hold = null;
    return !!hold;
  }
  // On a touch screen the browser's own snapping carries a swipe to the next step and stops it there, and a step is
  // half a screen of scroll. So this only shows the step the swipe is headed for, and never moves the page.
  function swiped() {
    clearTimeout(settle);
    if (!o.on() || !pinned()) { rest = -1; return o.fade(0); }
    if (rest < 0) rest = near();
    settle = setTimeout(function () { if (touching || !o.on() || !pinned()) return; rest = near(); o.fade(0); if (o.active() !== rest) o.enter(rest); }, 200);
    var d = -o.top(rest), far = Math.min(60, 0.07 * o.height()), to = rest + (d > 0 ? 1 : -1), n = near();
    if (to < 0 || to > last) to = rest;
    if (Math.abs(d) >= far) { if (n !== rest) to = n; o.fade(0); }
    else { to = rest; o.fade(d < 0 && rest === 0 || d > 0 && rest === last ? 0 : Math.abs(d) / far); }
    if (o.active() !== to) o.enter(to);
  }
  function read() {
    if (o.touch()) return swiped();
    clearTimeout(settle);
    var down = o.top(0) < was;
    was = o.top(0);
    if (!o.on()) { rest = -1; hold = null; return; }
    if (held()) { if (!touching) jump(hold.i); return; }
    if (!pinned()) { rest = -1; o.fade(0); return; }
    // A jump by link or script goes to whichever step it lands on.
    if (now() - mine > 800) {
      settle = setTimeout(function () { if (!o.on() || hold || !pinned()) return; var i = near(); rest = i; o.fade(0); if (o.active() !== i) o.enter(i); }, 120);
      return;
    }
    mine = now();   // the run-down of a reader's own scroll is theirs too
    // Arriving from above goes to the first step, and from below to the last; a reader on the way out isn't called back.
    if (rest < 0) { if (down ? o.top(0) > -0.5 * o.height() : o.top(last) < 0.5 * o.height()) arrive(down ? 0 : last); else if (o.top(0) <= 0 && o.top(last) >= 0) arrive(near()); return; }
    var d = -o.top(rest), far = Math.min(60, 0.07 * o.height()), to = rest + (d > 0 ? 1 : -1);
    if (to < 0 || to > last) return o.fade(0);
    if (Math.abs(d) >= far) arrive(to);
    else o.fade(Math.abs(d) / far);
  }
  // The scroll coming to rest lines up with the step on show.
  function line() { if (!o.touch() && o.on() && rest >= 0 && !touching && pinned() && rest < last + 1 && now() - mine < 3000 && Math.abs(o.top(rest)) < 60) { jump(rest); o.fade(0); } }
  on("wheel", function () {
    if (hold && now() - hold.t > 900 && now() - wheelAt > 120) hold = null;   // a fresh turn, not the last one's momentum
    mine = wheelAt = now();
  });
  on("touchstart", function () { touching = true; });
  on("touchmove", function () { mine = now(); });
  var lift = function () { touching = false; if (o.touch()) swiped(); else if (held()) jump(hold.i); };
  on("touchend", lift);
  on("touchcancel", lift);
  on("keydown", function (e) { if (/^(Arrow(Up|Down)|Page(Up|Down)| )$/.test(e.key)) mine = now(); else if (e.key === "Home" || e.key === "End") { hold = null; mine = -1e9; } });
  on("scroll", read);
  on("scrollend", function () { clearTimeout(settle); settle = setTimeout(now() - mine > 800 ? read : line, 250); });
  read();
  return {
    // A click on Previous or Next.
    go: function (i) {
      if (i < 0 || i > last) return;
      if (pinned()) return arrive(i);
      hold = null; mine = -1e9; o.scrollBy(o.top(i), "smooth"); o.enter(i);
    },
    free: function () { hold = null; rest = -1; mine = -1e9; o.fade(0); },   // an Exit or a Replay moves the page itself
    stop: function () { clearTimeout(settle); off.forEach(function (f) { f(); }); },
  };
}

/** The glue's script. o: { story, stage, src, title, state, ready, idle } */
export const frameStoryGlue = (o) => `<script>
(function () {
  var phone = function () { return window.matchMedia("(max-width: 760px)").matches; };
  var BOXES = ${JSON.stringify(BOXES)};
  ${boxOf.toString()}
  ${boxPad.toString()}
  ${wordedStep.toString()}
  ${stepScroll.toString()}
  ${wrapBeats.toString()}
  ${beatStops.toString()}
  ${showBeats.toString()}
  document.querySelectorAll('.sm-story[data-story="${o.story}"]').forEach(function (box) {
    var slot = box.querySelector("${o.stage}"), cards = [].slice.call(box.querySelectorAll(".sm-step")), steps = [];
    var frame = null, ready = false, active = 0, came = -1, acting = false, move = "fly", timer = 0;
    var cardOf = [], beatOf = [], afterOf = [], thenOf = cards.map(function (s) { return s.getAttribute("data-then") || "fly"; });
    // The words box: each step's words, with the box as tall as the ones on show.
    var words = document.createElement("div"), textBox = document.createElement("div");
    // The convenience map's wide layout is a left panel, with the title and key at its head and the words at its foot.
    words.className = "fs-words" + (/convenience-map/.test(box.getAttribute("data-frame") || "") ? " fs-panel" : "");
    textBox.className = "fs-texts";
    textBox.setAttribute("aria-live", "polite");
    words.appendChild(textBox);
    var texts = cards.map(function (s, c) {
      var t = document.createElement("div");
      t.className = "fs-text";
      t.setAttribute("aria-hidden", "true");
      t.innerHTML = s.querySelector(".sm-step-card").innerHTML;
      textBox.appendChild(t);
      // The card's stops: itself, then one more screen of scroll for each beat.
      var marks = wrapBeats(t), at = s;
      beatStops(JSON.parse(s.getAttribute("data-state")), JSON.parse(s.getAttribute("data-states") || "{}"), marks).forEach(function (b, k) {
        if (k) { var el = document.createElement("div"); el.className = "sm-step sm-beat"; at.after(el); at = el; }
        at.setAttribute("data-state", JSON.stringify(b.state));
        steps.push(at); cardOf.push(c); beatOf.push(k + 1); afterOf.push(b.after);
      });
      return t;
    });
    var still = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; };
    var textOf = function (i) { return texts[cardOf[i]]; };
    // Previous, next and Exit, for readers who'd rather click than scroll (Bryan, 2026-12-07: "So people that prefer
    // to navigate by clicking can do that too? Exit takes you to right after the story").
    var nav = document.createElement("div");
    nav.className = "fs-nav";
    nav.innerHTML = '<button type="button" class="fs-prev" aria-label="Previous step"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="fs-next" aria-label="Next step"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button><span class="fs-count"></span><a href="#" class="fs-exit" aria-label="Exit the story, to the text after it">Exit</a>';
    words.appendChild(nav);
    var prevB = nav.querySelector(".fs-prev"), nextB = nav.querySelector(".fs-next"), countE = nav.querySelector(".fs-count");
    var smooth = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"; };
    // The buttons and the counter skip the steps with no words (wordedStep).
    var worded = steps.map(function (s, i) { return !!textOf(i).textContent.trim(); });
    var scroll = null;
    function go(i) { if (scroll) scroll.go(i); else if (i >= 0) enter(i); }
    prevB.addEventListener("click", function () { go(wordedStep(worded, active, -1)); });
    nextB.addEventListener("click", function () { go(wordedStep(worded, active, 1)); });
    // Exit, or scrolling past the last step, collapses the story to a small still of its map with a button to open it
    // again, and Exit goes on to what follows it (Bryan, 2026-12-10: "'Exit' always collapses the story to just show a
    // small thumbnail and takes you to the Key Asks or Learnings section right after"). It stays collapsed, so a reader
    // scrolling back up from below meets the thumbnail (Bryan, 2026-12-07: "users coming from either direction can
    // easily get out and continue on their way").
    var replay = box.querySelector(":scope > .sm-replay"), graphic = box.querySelector(":scope > .sm-story-graphic"), collapsed = false, size = null;
    var nextBlock = function () { var a = box.nextElementSibling; while (a && !a.getClientRects().length) a = a.nextElementSibling; return a; };
    // The map as it stands, drawn small: the frame keeps its size, so nothing in it lays out again, and is scaled down.
    function thumb() {
      var W = size[0], H = size[1], s = (phone() ? 200 : 260) / W, y = phone() ? -0.26 * H : 0;   // a tall map's thumbnail starts below its key
      graphic.style.width = Math.round(W * s) + "px";
      graphic.style.height = Math.round(Math.min(150, H * s)) + "px";
      if (frame) { frame.style.width = W + "px"; frame.style.height = H + "px"; frame.style.transformOrigin = "0 0"; frame.style.transform = "scale(" + s + ") translateY(" + y + "px)"; }
    }
    function collapse(how) {
      if (collapsed) return;
      // Scrolling past, the text after the story keeps its place on screen as the story's height goes, so nothing
      // jumps under the reader; Exit brings the thumbnail to the top, with what follows it just below.
      var after = nextBlock(), before = after ? after.getBoundingClientRect().top : 0;
      size = [graphic.clientWidth, graphic.clientHeight];
      collapsed = true;
      clearTimeout(timer);
      if (scroll) scroll.free();
      box.classList.add("fs-collapsed");
      thumb();
      if (how === "exit") window.scrollBy({ top: box.getBoundingClientRect().top - (phone() ? 64 : 16), behavior: "instant" });
      else if (after) window.scrollBy({ top: after.getBoundingClientRect().top - before, behavior: "instant" });
      box.dispatchEvent(new CustomEvent("sfworks:story-collapsed", { bubbles: true, detail: how }));
    }
    function expand() {
      if (!collapsed) return;
      collapsed = false;
      size = null;
      box.classList.remove("fs-collapsed");
      graphic.style.width = graphic.style.height = "";
      if (frame) frame.style.width = frame.style.height = frame.style.transform = "";
      var up = function () { if (!collapsed) window.scrollBy({ top: steps[0].getBoundingClientRect().top, behavior: "instant" }); };   // the first step's snap point
      up();
      // Again until it holds: as the story grows back, the browser may move the page to keep the text below in place.
      [0, 60, 150, 300].forEach(function (ms) { setTimeout(function () { if (!collapsed && active === 0 && Math.abs(steps[0].getBoundingClientRect().top) < window.innerHeight) up(); }, ms); });
      came = -1;
      enter(0);
    }
    if (replay) { replay.hidden = false; replay.addEventListener("click", expand); }
    graphic.addEventListener("click", expand);
    box.sfCollapse = collapse;
    box.sfExpand = expand;
    nav.querySelector(".fs-exit").addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); collapse("exit"); });
    var pastRaf = 0;
    function checkPast() { pastRaf = 0; if (!collapsed && steps[steps.length - 1].getBoundingClientRect().bottom < window.innerHeight * 0.5) collapse("past"); }
    window.addEventListener("scroll", function () { if (!pastRaf) pastRaf = requestAnimationFrame(checkPast); }, { passive: true });
    function navAt(i) {
      prevB.hidden = wordedStep(worded, i, -1) < 0;
      nextB.hidden = wordedStep(worded, i, 1) < 0;
      var ws = texts.filter(function (t) { return t.textContent.trim(); });   // the counter counts cards, not their beats
      countE.textContent = (texts.slice(0, cardOf[i] + 1).filter(function (t) { return ws.indexOf(t) >= 0; }).length || 1) + " of " + ws.length;
    }
    navAt(0);
    words.classList.add("at-middle-left");
    words.setAttribute("data-box", "middle-left");
    slot.parentNode.appendChild(words);
    box.classList.add("fs-fade");
    // Arriving below the story (a link, a reload, the back button) finds it collapsed already; measured once the story
    // has its full scrolling height, so a story near the top of a page doesn't collapse on load.
    checkPast();
    // On a phone the words sit at the foot of the screen, so the map keeps everything above them: their height plus
    // the 16px under them and a little air, rather than a fixed share that leaves a short step's map small.
    // On a wide screen the map keeps clear of the box wherever the step put it (boxPad).
    function cover() {
      if (collapsed) return { left: 0, top: 0, right: 1, bottom: 1 };   // a thumbnail has no words over it
      var r = words.getBoundingClientRect(), g = words.parentNode.getBoundingClientRect();
      return { left: Math.round(r.left - g.left), top: Math.round(r.top - g.top), right: Math.round(r.right - g.left), bottom: Math.round(r.bottom - g.top) };
    }
    function pad(i) {
      var W = window.innerWidth, H = window.innerHeight, ch = words.getBoundingClientRect().height || H * 0.3;
      return phone() ? { top: 76, right: 12, bottom: Math.round(Math.min(H * 0.5, ch + 28)), left: 12 }
        : boxPad(boxOf(JSON.parse(steps[i].getAttribute("data-state"))).box, W, H, cover(), { top: 80, right: 24, bottom: 30, left: 24 }, 30);
    }
    // The box goes to the step's corner: it leaves at once and fades in at its new place, while the words cross-fade.
    var at = "middle-left";
    function place(i) {
      var b = boxOf(JSON.parse(steps[i].getAttribute("data-state"))).box;
      if (b === at) return;
      words.classList.add("is-moving");
      words.classList.remove("at-" + at);
      words.classList.add("at-" + b);
      at = b;
      words.setAttribute("data-box", b);
      requestAnimationFrame(function () { requestAnimationFrame(function () { words.classList.remove("is-moving"); }); });
    }
    // A step with no words whose state is the next step's less its district is the zoom out between two districts: it
    // goes straight to the next step's view, so the map makes one move while the words are faded out (Bryan, 2026-12-07:
    // "the transition between District 3 and D10 should happen in one go, while the card's faded out and you zoom out").
    var canon = function (o) { return JSON.stringify(Object.keys(o).sort().map(function (k) { return [k, o[k]]; })); };
    function stateOf(i) {
      var st = boxOf(JSON.parse(steps[i].getAttribute("data-state"))).state;
      if (textOf(i).textContent.trim() || i + 1 >= steps.length) return st;
      var next = boxOf(JSON.parse(steps[i + 1].getAttribute("data-state"))).state, less = Object.assign({}, next);
      delete less.district;
      return next.district && canon(less) === canon(st) ? next : st;
    }
    function send(i, duration) {
      if (!ready) return;
      var state = stateOf(i), how = move, ms = still() || how !== "fly" ? 0 : duration;
      if (!acting || !ms) delete state.click;
      acting = false; move = "fly";
      var post = function () { if (active === i) frame.contentWindow.postMessage({ type: "${o.state}", state: state, pad: pad(i), cover: phone() ? null : cover(), duration: ms }, location.origin); };
      frame.style.transition = "opacity 300ms ease";
      frame.style.opacity = "";
      if (how !== "fade" || still()) return post();
      frame.style.opacity = "0";
      setTimeout(function () { post(); setTimeout(function () { frame.style.opacity = ""; }, 350); }, 300);
    }
    function make() {
      if (frame) return;
      frame = document.createElement("iframe");
      frame.src = box.getAttribute("${o.src}");
      frame.title = ${JSON.stringify(o.title)};
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
      slot.appendChild(frame);
      if (collapsed) thumb();
    }
    window.addEventListener("message", function (e) {
      if (!frame || e.source !== frame.contentWindow || !e.data) return;
      if (e.data.type === "${o.ready}") { ready = true; send(active, 0); if (came < 0) { came = 0; arm(0, true); } }
      // Once a step's map has drawn (for a screenshot to wait on).
      if (e.data.type === "${o.idle}") { box.sfShown = e.data.n; window.__ready = 2; }
    });
    // A timed beat comes in by itself, counted from when the reader is stopped on the one before it and going forward.
    // Any move ends the wait.
    function arm(i, forward) {
      clearTimeout(timer);
      var left = (afterOf[i + 1] || 0) * 1000;
      if (!forward || !left || still()) return;
      (function tick() {
        timer = setTimeout(function () {
          if (active !== i || collapsed) return;
          if (ready && !document.hidden && Math.abs(steps[i].getBoundingClientRect().top) < 0.15 * window.innerHeight) left -= 100;
          if (left <= 0) go(i + 1); else tick();
        }, 100);
      })();
    }
    function enter(i) {
      var from = came, c0 = cardOf[from], c1 = cardOf[i];
      active = came = i;
      acting = i === from + 1;
      move = from >= 0 && c0 !== c1 ? thenOf[Math.min(c0, c1)] : "fly";
      arm(i, i > from);
      navAt(i);
      showBeats(textOf(i), still() ? 99 : beatOf[i]);
      steps.forEach(function (s, k) { s.classList.toggle("is-active", k === i); });
      texts.forEach(function (t, k) { t.classList.toggle("is-on", k === c1); t.setAttribute("aria-hidden", k === c1 ? "false" : "true"); });
      words.classList.toggle("is-empty", !textOf(i).textContent.trim());   // a step with no words is the map alone
      place(i);
      send(i, 1400);
    }
    box.sfStep = enter;
    steps[0].classList.add("is-active");
    showBeats(texts[0], still() ? 99 : 1);
    texts[0].classList.add("is-on");   // the first step's words show before the reader reaches its line
    place(0);   // and sit where the first step puts them, before the map's first view is sent
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) make(); }, { rootMargin: "100% 0px" }).observe(box);
    else make();
    document.documentElement.classList.add("fs-snap");
    scroll = stepScroll({
      count: steps.length, target: window,
      top: function (i) { return steps[i].getBoundingClientRect().top; },
      height: function () { return window.innerHeight; },
      scrollBy: function (d, how) { window.scrollBy({ top: d, behavior: how === "smooth" ? smooth() : "instant" }); },
      on: function () { return !collapsed; },
      touch: function () { return window.matchMedia("(pointer: coarse)").matches; },
      active: function () { return active; },
      enter: enter,
      fade: function (v) { words.style.opacity = v && !words.classList.contains("is-empty") ? String(1 - 0.75 * v) : ""; },
    });
    var rz = null;
    window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { if (!collapsed) send(active, 0); }, 200); });
  });
})();
</script>`;

export const FRAME_STORY_CSS = `<style>
.fs-fade .sm-step-card { visibility: hidden; }
.fs-fade .sm-story-steps { padding: 12vh 0 20vh; }
@media (pointer: coarse) { html.fs-snap { scroll-snap-type: y proximity; } }
.fs-fade .sm-step, .fs-fade .sm-step:first-child { min-height: 100vh; min-height: 100dvh; padding-bottom: 0; scroll-snap-align: start; scroll-snap-stop: always; }
@media (pointer: coarse) { .fs-fade .sm-step:not(:last-child) { min-height: 50svh; } }
.fs-words { position: absolute; z-index: 2; left: max(16px, calc(50vw - 640px)); top: 50%; transform: translateY(-50%); width: 340px; max-width: calc(100vw - 32px); box-sizing: border-box; display: grid; padding: 14px 16px; border: 1px solid var(--seq-3, #4b6584); border-radius: 8px; background: #fff; box-shadow: 0 2px 14px rgba(20,30,40,0.16); }
.fs-words { display: block; }
/* The box is as tall as the words on show, on every screen (Bryan, 2026-12-09: "Make the text box dynamically resize for story content"). */
.fs-texts { position: relative; display: grid; }
.fs-text:not(.is-on) { position: absolute; left: 0; right: 0; top: 0; }
.fs-nav { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--rule, #e3e7ec); font-size: 0.85rem; }
/* 44 px targets and a filled Exit (Bryan, 2026-12-09: "a bigger, standard primary button", "bigger targets for mobile"). */
.fs-nav button { font: inherit; display: inline-flex; align-items: center; justify-content: center; min-width: 48px; min-height: 44px; padding: 0; border: 0; border-radius: 10px; background: #e6f2f0; color: #1f5f59; cursor: pointer; transition: background 120ms ease; }
.fs-nav button:hover { background: #d3e8e4; }
.fs-nav button[hidden] { display: inline-flex; visibility: hidden; }
.fs-nav .fs-count { color: #5b6b7c; }
.fs-nav a.fs-exit { margin-left: auto; display: inline-flex; align-items: center; min-height: 44px; box-sizing: border-box; padding: 0 22px; border-radius: 10px; background: #2f7d76; color: #fff !important; font: 600 1rem/1 "Public Sans", system-ui, sans-serif; text-decoration: none !important; transition: background 120ms ease; }
.fs-nav a.fs-exit:hover { background: #256660; }
.fs-text { grid-area: 1 / 1; opacity: 0; visibility: hidden; transition: opacity 350ms ease, visibility 0s linear 350ms; }
.fs-text.is-on { opacity: 1; visibility: visible; transition: opacity 350ms ease, visibility 0s; }
.beat { transition: opacity 500ms ease; }
.beat.is-later { opacity: 0; visibility: hidden; transition: none; }
.fs-text p { margin: 0 0 8px; }
.fs-text p:last-child { margin: 0; }
@media (max-width: 760px) { .fs-words { left: 12px; right: 12px; top: auto; bottom: 16px; transform: none; width: auto; max-width: none; font-size: 0.92rem; padding: 10px 12px; } .fs-text .is-gone { display: none; } }
@media (prefers-reduced-motion: reduce) { .fs-text, .fs-text.is-on, .beat { transition: none; } }
.fs-words { transition: opacity 300ms ease; }
.fs-words.is-empty { opacity: 0; pointer-events: none; }
.fs-words.is-moving { opacity: 0; transition: none; }
@media (min-width: 761px) {
  /* A wide screen's card hugs its step's words, starts at the top, and keeps its buttons in one place at its head (Bryan, 2026-12-09: "The layout is really weird on desktop and laptop screen sizes"). */
  .fs-words.at-middle-left { top: 16px; transform: none; }
  .fs-words { display: flex; flex-direction: column; }
  .fs-nav { order: -1; margin: 0 0 10px; padding: 0 0 10px; border-top: 0; border-bottom: 1px solid #e3e7ec; }
  .fs-words.at-top-left, .fs-words.at-top-right { top: 16px; transform: none; }
  .fs-words.at-bottom-left, .fs-words.at-bottom-right { top: auto; bottom: 16px; transform: none; }
  .fs-words.fs-panel { left: 16px; right: auto; top: auto !important; bottom: 16px; width: 320px; transform: none; }
  .fs-words.at-top-right, .fs-words.at-bottom-right { left: auto; right: max(16px, calc(50vw - 640px)); }
}
@media (prefers-reduced-motion: reduce) { .fs-words { transition: none; } }
</style>`;
