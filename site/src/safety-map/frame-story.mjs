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
  document.querySelectorAll('.sm-story[data-story="${o.story}"]').forEach(function (box) {
    var slot = box.querySelector("${o.stage}"), steps = [].slice.call(box.querySelectorAll(".sm-step"));
    var frame = null, ready = false, active = 0;
    // The words box: each step's words, with the box as tall as the ones on show.
    var words = document.createElement("div"), textBox = document.createElement("div");
    // The convenience map's wide layout is a left panel, with the title and key at its head and the words at its foot.
    words.className = "fs-words" + (/convenience-map/.test(box.getAttribute("data-frame") || "") ? " fs-panel" : "");
    textBox.className = "fs-texts";
    textBox.setAttribute("aria-live", "polite");
    words.appendChild(textBox);
    var texts = steps.map(function (s) {
      var t = document.createElement("div");
      t.className = "fs-text";
      t.setAttribute("aria-hidden", "true");
      t.innerHTML = s.querySelector(".sm-step-card").innerHTML;
      textBox.appendChild(t);
      return t;
    });
    // Previous, next and Exit, for readers who'd rather click than scroll (Bryan, 2026-12-07: "So people that prefer
    // to navigate by clicking can do that too? Exit takes you to right after the story").
    var nav = document.createElement("div");
    nav.className = "fs-nav";
    nav.innerHTML = '<button type="button" class="fs-prev" aria-label="Previous step"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="fs-next" aria-label="Next step"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button><span class="fs-count"></span><a href="#" class="fs-exit" aria-label="Exit the story, to the text after it">Exit</a>';
    words.appendChild(nav);
    var prevB = nav.querySelector(".fs-prev"), nextB = nav.querySelector(".fs-next"), countE = nav.querySelector(".fs-count");
    var smooth = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"; };
    // The buttons and the counter skip the steps with no words (wordedStep).
    var worded = texts.map(function (t) { return !!t.textContent.trim(); });
    var scroll = null;
    function go(i) { if (scroll) scroll.go(i); else if (i >= 0) enter(i); }
    prevB.addEventListener("click", function () { go(wordedStep(worded, active, -1)); });
    nextB.addEventListener("click", function () { go(wordedStep(worded, active, 1)); });
    // A story with Key Learnings collapses into them when it ends: on Exit, or once the reader has scrolled past its
    // last step. It stays collapsed, so a reader scrolling back up from below meets the panel, not the story pinning
    // again, and only Replay opens it (Bryan, 2026-12-07: "collapse the story into a key learnings panel if the user
    // clicks Exit? Normally the story ends, collapses, and transitions to the key learnings panel next", and "users
    // coming from either direction can easily get out and continue on their way").
    var learn = box.querySelector(":scope > .sm-learn"), replay = learn && learn.querySelector(".sm-replay");
    var collapsible = !!(learn && learn.querySelector("li")), collapsed = false;
    var nextBlock = function () { var a = box.nextElementSibling; while (a && !a.getClientRects().length) a = a.nextElementSibling; return a; };
    function collapse(how) {
      if (!collapsible || collapsed) return;
      // The text after the story keeps its place on screen as the story's height goes, so nothing jumps under the
      // reader; Exit brings the panel itself into view.
      var after = nextBlock(), before = after ? after.getBoundingClientRect().top : 0;
      collapsed = true;
      if (scroll) scroll.free();
      box.classList.add("fs-collapsed");
      if (how === "exit") window.scrollBy({ top: learn.getBoundingClientRect().top - 80, behavior: "auto" });
      else if (after) window.scrollBy({ top: after.getBoundingClientRect().top - before, behavior: "auto" });
      box.dispatchEvent(new CustomEvent("sfworks:story-collapsed", { bubbles: true, detail: how }));
    }
    function expand() {
      if (!collapsed) return;
      collapsed = false;
      box.classList.remove("fs-collapsed");
      window.scrollBy({ top: steps[0].getBoundingClientRect().top, behavior: "auto" });   // the first step's snap point
      enter(0);
    }
    if (replay && collapsible) { replay.hidden = false; replay.addEventListener("click", expand); }
    box.sfCollapse = collapse;
    box.sfExpand = expand;
    nav.querySelector(".fs-exit").addEventListener("click", function (e) {
      e.preventDefault();
      if (collapsible) return collapse("exit");
      var after = nextBlock();
      if (scroll) scroll.free();
      window.scrollBy({ top: after ? after.getBoundingClientRect().top : box.getBoundingClientRect().bottom, behavior: smooth() });
    });
    var pastRaf = 0;
    function checkPast() { pastRaf = 0; if (!collapsed && steps[steps.length - 1].getBoundingClientRect().bottom < window.innerHeight * 0.5) collapse("past"); }
    if (collapsible) {
      window.addEventListener("scroll", function () { if (!pastRaf) pastRaf = requestAnimationFrame(checkPast); }, { passive: true });
      // Arriving below the story (a link, a reload, the back button) finds it collapsed already.
      checkPast();
    }
    function navAt(i) {
      prevB.hidden = wordedStep(worded, i, -1) < 0;
      nextB.hidden = wordedStep(worded, i, 1) < 0;
      countE.textContent = (worded.slice(0, i + 1).filter(Boolean).length || 1) + " of " + worded.filter(Boolean).length;
    }
    navAt(0);
    words.classList.add("at-middle-left");
    words.setAttribute("data-box", "middle-left");
    slot.parentNode.appendChild(words);
    box.classList.add("fs-fade");
    // Arriving below the story (a link, a reload, the back button) finds it collapsed already; measured once the story
    // has its full scrolling height, so a story near the top of a page doesn't collapse on load.
    if (collapsible) checkPast();
    // On a phone the words sit at the foot of the screen, so the map keeps everything above them: their height plus
    // the 16px under them and a little air, rather than a fixed share that leaves a short step's map small.
    // On a wide screen the map keeps clear of the box wherever the step put it (boxPad).
    function cover() {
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
      if (texts[i].textContent.trim() || i + 1 >= steps.length) return st;
      var next = boxOf(JSON.parse(steps[i + 1].getAttribute("data-state"))).state, less = Object.assign({}, next);
      delete less.district;
      return next.district && canon(less) === canon(st) ? next : st;
    }
    function send(i, duration) {
      if (!ready) return;
      var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      frame.contentWindow.postMessage({ type: "${o.state}", state: stateOf(i), pad: pad(i), cover: phone() ? null : cover(), duration: still ? 0 : duration }, location.origin);
    }
    function make() {
      if (frame) return;
      frame = document.createElement("iframe");
      frame.src = box.getAttribute("${o.src}");
      frame.title = ${JSON.stringify(o.title)};
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
      slot.appendChild(frame);
    }
    window.addEventListener("message", function (e) {
      if (!frame || e.source !== frame.contentWindow || !e.data) return;
      if (e.data.type === "${o.ready}") { ready = true; send(active, 0); }
      // Once a step's map has drawn (for a screenshot to wait on).
      if (e.data.type === "${o.idle}") { box.sfShown = e.data.n; window.__ready = 2; }
    });
    function enter(i) {
      active = i;
      navAt(i);
      steps.forEach(function (s, k) { s.classList.toggle("is-active", k === i); });
      texts.forEach(function (t, k) { t.classList.toggle("is-on", k === i); t.setAttribute("aria-hidden", k === i ? "false" : "true"); });
      words.classList.toggle("is-empty", !texts[i].textContent.trim());   // a step with no words is the map alone
      place(i);
      send(i, 1400);
    }
    box.sfStep = enter;
    steps[0].classList.add("is-active");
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
    window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { send(active, 0); }, 200); });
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
.fs-text p { margin: 0 0 8px; }
.fs-text p:last-child { margin: 0; }
@media (max-width: 760px) { .fs-words { left: 12px; right: 12px; top: auto; bottom: 16px; transform: none; width: auto; max-width: none; font-size: 0.92rem; padding: 10px 12px; } }
@media (prefers-reduced-motion: reduce) { .fs-text, .fs-text.is-on { transition: none; } }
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
