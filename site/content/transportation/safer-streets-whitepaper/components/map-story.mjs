// The board's <MapStory>: the site's scroll story, drawn inside a board doc so the doc reads as the page will.
//
//   import MapStory from './components/map-story.mjs'
//   import MapStep from './components/map-step.mjs'
//
//   <MapStory map="comfort">
//   <MapStep state={{"mode": "walk"}}>
//   One to three sentences.
//   </MapStep>
//   </MapStory>
//
// A card may come in parts, each a stop of its own: "[2]" or "[2, 2s]" in its words and states={{"2": {...}}} on its
// tag (site/src/safety-map/frame-story.mjs, "Beats").
//
// The site draws the same tags itself (site/src/safety-map/story.mjs) and drops the two import lines, so one doc
// publishes as it reads on the board. The map is pinned with CSS position: sticky and fills the doc's whole visible
// area, edge to edge (Bryan, 2026-12-07: "The map is too small"), with the words in a narrow card over it. One text
// box sits in a fixed place on it (on the left when the story is wide, at the foot when narrow), and as the reader
// scrolls it cross-fades from one step's words to the next while the map flies to that step's view (Bryan,
// 2026-12-07: "Have them cross fade while map transitions"). Each step is one screen of empty scroll, and the next one
// starts as soon as the reader scrolls, then holds (stepScroll, below). Each step's state goes to
// the map by postMessage, laid over the map's defaults, so scrolling back up lands on the same map. The card has
// previous and next buttons that scroll to that step's snap point, and an Exit link that scrolls to just after the
// story (Bryan, 2026-12-07: "So people that prefer to navigate by clicking can do that too").
//
// The map is the full tool in its story mode, framed. On the board it comes through the board's `site` embed (the
// staging site behind an app door, looked up at run time so no board address is written here); anywhere else, from
// sf-works.org. The frame takes no pointer events, so the doc scrolls over it.
//
// The app door's page is sandboxed, and the board puts a bridge in it that sends the page's own fetches to its parent
// to make ({cw: "relay", kind: "fetch"} with a port to answer on). The board answers that for its own app frames, not
// for a frame a component makes, so this answers it, for addresses under the door only.

import { flowStory, FLOW_CSS } from './flow-story.mjs';
import { storyEditor, EDITOR_CSS } from './story-editor.mjs';
import { stepPictures } from './step-pictures.mjs';
import { imageUrl } from './map-step.mjs';

// The maps a board story may name: the tool's story-mode address and the messages its story mode speaks. A map with flow: true runs the story whose words
// scroll over the map (flow-story.mjs, which the site's page runs too); the others keep the stepped story below.
const MAPS = {
  comfort: { flow: true, path: '/transportation/comfort-map/?story&flow', state: 'sfworks:comfort-state', ready: 'sfworks:comfort-ready', idle: 'sfworks:comfort-idle' },
  convenience: { flow: true, path: '/transportation/convenience-map/?story=1&flow', state: 'sfworks:cm-state', ready: 'sfworks:cm-ready', idle: 'sfworks:cm-idle' },
  crowding: { flow: true, path: '/transportation/muni/crowded-trips/?story=1&flow', state: 'sfworks:cc-state', ready: 'sfworks:cc-ready', idle: 'sfworks:cc-idle' },
  // How We Measure Wait Time: a simulated bus stop in place of a map (site/src/wait-sim.mjs).
  'wait-sim': { flow: true, path: '/transportation/muni/wait-time-simulation/?story=1&flow', state: 'sfworks:ws-state', ready: 'sfworks:ws-ready', idle: 'sfworks:ws-idle' },
  // The Street Safety map, for Part 1.8's injury story: its story frame (src/pages/embed-street-safety.mjs storyFrame()).
  'street-safety': { flow: true, path: '/embed/street-safety/story/?story=1&flow', state: 'sfworks:sm-state', ready: 'sfworks:sm-ready', idle: 'sfworks:sm-idle' },
  // Rush-Hour Traffic, for Part 1.7's through-traffic story: its story frame (src/pages/embed-side-street-traffic-story.mjs).
  traffic: { flow: true, path: '/embed/side-street-traffic/story/?story=1&flow', state: 'sfworks:tm-state', ready: 'sfworks:tm-ready', idle: 'sfworks:tm-idle' },
};
const SITE = 'https://sf-works.org';
const NARROW = 640; // the story's own width below which the text box goes to the foot of the map
const BOX_W = 320;
const FADE_MS = 350;
const KEEP_MS = 4000; // how long a map waits for the story to be drawn again
const STEP_H = 1; // each step's scroll, in heights of the visible area
// Where a step's words box sits on a wide screen: "box" in its state, one of BOXES, "middle-left" by default (Bryan,
// 2026-12-07: "probably better layout to put these boxes up top, or move them around to highlight what we're talking
// about"). The key is the story's, not the map's, so the map never sees it, and a narrow story keeps its box at the
// foot. boxOf and boxPad are copies of site/src/safety-map/frame-story.mjs's, which tests/story-box-test.mjs holds
// them to, word for word.
const BOXES = ["middle-left", "top-left", "top-right", "bottom-left", "bottom-right"];
function boxOf(state) {
  var st = Object.assign({}, state || {}), box = st.box;
  delete st.box;
  return { box: BOXES.indexOf(box) >= 0 ? box : "middle-left", state: st };
}
function boxPad(box, W, H, card, base, gap) {
  var side = String(box).indexOf("right") >= 0 ? "right" : "left";
  var bySide = Object.assign({}, base);
  bySide[side] = Math.max(base[side], Math.round(side === "left" ? card.right + gap : W - card.left + gap));
  if (!/^(top|bottom)-/.test(box)) return bySide;
  var edge = box.indexOf("top") === 0 ? "top" : "bottom", byEdge = Object.assign({}, base);
  byEdge[edge] = Math.max(base[edge], Math.round(edge === "top" ? card.bottom + gap : H - card.top + gap));
  var room = function (p) { return Math.min(W - p.left - p.right, H - p.top - p.bottom); };
  return room(byEdge) > room(bySide) ? byEdge : bySide;
}
// The step a Previous (dir -1) or Next (dir 1) click goes to: the nearest one in that direction with words, or -1, so a
// click never lands on a wordless step, whose map shows alone with no box and so no buttons. A copy of
// site/src/safety-map/frame-story.mjs's, which tests/story-box-test.mjs holds it to, word for word.
function wordedStep(worded, from, dir) {
  for (var i = from + dir; i >= 0 && i < worded.length; i += dir) if (worded[i]) return i;
  return -1;
}
// Beats, the parts of a card that are stops of their own. Copies of site/src/safety-map/frame-story.mjs's, which
// tests/story-beats-test.mjs holds them to, word for word.
function wrapBeats(root) {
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
function beatStops(state, states, marks) {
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
function showBeats(root, n) {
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
// A copy of site/src/safety-map/frame-story.mjs's, which tests/story-box-test.mjs holds it to, word for word.
function stepScroll(o) {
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

const CSS = `
.ms { position: relative; margin: 16px 0; }
.ms-graphic { position: sticky; top: var(--ms-top, 0px); height: var(--ms-h, 80vh); z-index: 0; background: #eef1f4; overflow: hidden; }
.ms-graphic iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
.ms-box { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); width: ${BOX_W}px; max-width: calc(100% - 32px); box-sizing: border-box; padding: 12px 14px; border: 1px solid #4b6584; border-radius: 8px; background: #fff; box-shadow: 0 2px 14px rgba(20,30,40,0.16); font-size: 0.95rem; line-height: 1.45; }
/* The box is as tall as the words on show, on every screen (Bryan, 2026-12-09: "Make the text box dynamically resize for story content"). */
.ms-texts { position: relative; display: grid; }
.ms-text:not(.is-on) { position: absolute; left: 0; right: 0; top: 0; }
.ms-nav { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 8px; border-top: 1px solid #e3e7ec; font-size: 0.85rem; }
/* 44 px targets and a filled Exit (Bryan, 2026-12-09: "a bigger, standard primary button", "bigger targets for mobile"). */
.ms-nav button { font: inherit; display: inline-flex; align-items: center; justify-content: center; min-width: 48px; min-height: 44px; padding: 0; border: 0; border-radius: 10px; background: #e6f2f0; color: #1f5f59; cursor: pointer; transition: background 120ms ease; }
.ms-nav button:hover { background: #d3e8e4; }
.ms-nav button:focus-visible, .ms-nav a:focus-visible { outline: 2px solid #4269d0; outline-offset: 2px; }
.ms-nav button[hidden] { display: inline-flex; visibility: hidden; }
.ms-nav .ms-count { color: #5b6b7c; }
.ms-nav a.ms-exit { margin-left: auto; display: inline-flex; align-items: center; min-height: 44px; box-sizing: border-box; padding: 0 22px; border-radius: 10px; background: #2f7d76; color: #fff !important; font: 600 1rem/1 "Public Sans", system-ui, sans-serif; text-decoration: none !important; transition: background 120ms ease; }
.ms-nav a.ms-exit:hover { background: #256660; }
.ms-box { transition: opacity 300ms ease; }
.ms-box.is-empty { opacity: 0; pointer-events: none; }
.ms-text { grid-area: 1 / 1; opacity: 0; visibility: hidden; transition: opacity ${FADE_MS}ms ease, visibility 0s linear ${FADE_MS}ms; }
.ms-text.is-on { opacity: 1; visibility: visible; transition: opacity ${FADE_MS}ms ease, visibility 0s; }
.beat { transition: opacity 500ms ease; }
.beat.is-later { opacity: 0; visibility: hidden; transition: none; }
.ms-text p { margin: 0; }
.ms-steps { position: relative; z-index: 1; margin-top: calc(-1 * var(--ms-h, 80vh)); padding: calc(0.12 * var(--ms-h, 80vh)) 0 calc(0.2 * var(--ms-h, 80vh)); pointer-events: none; }
.ms-step { height: calc(${STEP_H} * var(--ms-h, 80vh)); scroll-snap-align: start; scroll-snap-stop: always; }
@media (pointer: coarse) { .ms-step:not(:last-child) { height: calc(0.5 * var(--ms-h, 80vh)); } }
.ms-step .ms-card { display: none; }
.ms-box.is-moving { opacity: 0; transition: none; }
.ms-box.at-top-left, .ms-box.at-top-right { top: 16px; transform: none; }
.ms-box.at-bottom-left, .ms-box.at-bottom-right { top: auto; bottom: 16px; transform: none; }
.ms-box.at-top-right, .ms-box.at-bottom-right { left: auto; right: 16px; }
/* A wide screen's card hugs its step's words, starts at the top, and keeps its buttons in one place at its head (Bryan, 2026-12-09: "The layout is really weird on desktop and laptop screen sizes"). */
.ms:not(.is-narrow) .ms-box.at-middle-left { top: 16px; transform: none; }
.ms:not(.is-narrow)[data-story="convenience"] .ms-box { bottom: 72px; }   /* clear of the board's own buttons in that corner */
.ms:not(.is-narrow) .ms-box { display: flex; flex-direction: column; }
.ms .ms-box { display: flex; flex-direction: column; }
.ms .ms-nav { order: -1; margin: 0 0 10px; padding: 0 0 10px; border-top: 0; border-bottom: 1px solid #e3e7ec; }
.ms.is-narrow .ms-box { left: 10px; right: 10px; top: auto; bottom: 12px; transform: none; width: auto; max-width: none; font-size: 0.92rem; padding: 10px 12px; }
.ms.is-narrow .ms-text .is-gone { display: none; }
@media (prefers-reduced-motion: reduce) { .ms-text, .ms-text.is-on, .ms-box, .beat { transition: none; } }
.ms-replay { display: none; font: 600 1rem/1 "Public Sans", system-ui, sans-serif; min-height: 44px; padding: 0 22px; border-radius: 10px; border: 0; background: #2f7d76; color: #fff; cursor: pointer; }
.ms-replay:hover { background: #256660; }
.ms.is-collapsed { display: flex; align-items: center; gap: 16px; width: auto !important; margin-left: 0 !important; }
.ms.is-collapsed > .ms-steps, .ms.is-collapsed .ms-box { display: none; }
.ms.is-collapsed > .ms-graphic { position: relative; top: auto; flex: none; border: 1px solid #b9c2cc; border-radius: 8px; cursor: pointer; }
.ms.is-collapsed > .ms-replay { display: block; }
`;

// The element the doc scrolls in: the nearest ancestor that scrolls, or the window.
function scrollerOf(el) {
  for (let s = el.parentElement; s; s = s.parentElement) {
    const o = getComputedStyle(s).overflowY;
    if ((o === 'auto' || o === 'scroll') && s.scrollHeight > s.clientHeight) return s;
  }
  return null;
}

// On the board, the `site` embed's app door; elsewhere, sf-works.org.
async function siteBase() {
  const ws = /^\/workspaces\/([^/]+)\//.exec(location.pathname)?.[1];
  if (!ws) return { origin: SITE };
  try {
    const r = await fetch(`/workspaces/${encodeURIComponent(ws)}/embeds`, { credentials: 'same-origin' });
    const site = r.ok ? (await r.json()).embeds?.site : null;
    if (site?.appDocId) return { door: `/workspaces/${encodeURIComponent(ws)}/apps/${encodeURIComponent(site.appDocId)}` };
  } catch {}
  return { origin: SITE };
}

// The fetches the board's app door makes a framed page send its parent, answered for addresses under the door only.
async function relayFetch(e, door) {
  const port = e.ports?.[0], d = e.data;
  if (!port) return;
  try {
    const url = new URL(String(d.url), location.href);
    if (d.kind !== 'fetch' || !door || url.origin !== location.origin || !url.pathname.startsWith(`${door}/`)) throw new Error('not a fetch under the map’s door');
    const method = d.method === 'HEAD' ? 'HEAD' : 'GET';
    const r = await fetch(url, { method, credentials: 'same-origin' });
    const body = method === 'HEAD' ? null : await r.arrayBuffer();
    port.postMessage({ status: r.status, headers: [...r.headers], body }, body ? [body] : []);
  } catch (err) {
    port.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
}

// Each <MapStep>'s paragraphs in a <MapStory> tag's source: every line its own, a blank line between them or not
// (Bryan, 2026-12-12: "please keep the paragraphs separate in the textbox instead of jumbling them together").
function typedSteps(src) {
  // Less each step's comment saying what to show (site/src/story-descriptions.mjs), which may hold anything, tags included.
  const words = src.replace(/(>\s*)\{\/\*[ \t]*show\b[\s\S]*?\*\/\}/g, '$1');
  // A character typed in the words may be stored as an entity ("<", ">", a brace, a mark that would start markdown),
  // which this source still has. One pass, so a typed "&lt;", stored "&amp;lt;", stays as it was typed.
  const named = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };
  const typed = (t) => t.replace(/&(?:#(\d{1,7})|(lt|gt|amp|quot|apos|nbsp));/g, (_, n, name) => (name ? named[name] : String.fromCodePoint(Math.min(+n, 0x10ffff))));
  return words.split(/<MapStep\b/).slice(1).map((s) => {
    const from = s.indexOf('}}>'), to = s.indexOf('</MapStep>');
    return from < 0 || to < from ? [] : s.slice(from + 3, to).split(/\n/).filter((t) => t.trim()).map(typed);
  });
}

// The board's adapter for flow-story.mjs: the cards are the <MapStep>s, and the map comes through the board's door.
function mountFlow(el, props, spec, source) {
  const make = (tag, cls) => { const n = document.createElement(tag); n.className = cls; return n; };
  const box = make('div', 'ms-flow'), style = document.createElement('style'), graphic = make('div', 'ms-flow-graphic'), list = make('div', 'ms-flow-list'), replay = make('button', 'ms-flow-replay');
  box.dataset.story = props.map;
  style.textContent = `${FLOW_CSS}\n.ms-flow { margin: 16px 0; }\n.ms-flow-graphic iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }\n.ms-cover { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; background: #f4f6f8; color: #57606a; font: 400 16px/1.4 "Public Sans", system-ui, sans-serif; }${source ? EDITOR_CSS : ''}`;
  replay.type = 'button';
  replay.textContent = 'Replay the analysis';
  box.append(graphic, list, replay);
  el.append(style, box);
  const kids = (props.children ?? []).filter((n) => n.nodeType === 1 && n.querySelector('.ms-card'));
  // The paragraphs as they were typed, from the tag's own source, which the board keeps beside what it draws.
  function retype() {
    const typed = typedSteps(el.closest('.mdx-block')?.querySelector('.mdx-source')?.textContent ?? '');
    if (typed.length === kids.length) kids.forEach((k, n) => (k.sfWords ?? k.querySelector('.ms-step')?.sfWords)?.(typed[n]));
    // Failing that, a card's title still runs into its words: parted again, so the story leaves it off.
    for (const k of kids) {
      const p = k.querySelector('.ms-card').firstElementChild, b = p?.firstChild;
      if (b?.nodeName !== 'STRONG' || p.childNodes.length < 2) continue;
      const t = document.createElement('p');
      t.append(b);
      p.before(t);
    }
    return kids.map((k) => ({ card: k.querySelector('.ms-card'), state: JSON.parse(stepOf(k).dataset.state || '{}'), states: JSON.parse(stepOf(k).dataset.states || '{}') }));
  }
  const stepOf = (k) => (k.dataset.state ? k : k.querySelector('.ms-step') ?? k);
  let story = null, editor = null, gone = false, host = null, frame = null, cover = null;
  // As soon as the board has put the story in its place, the last drawing's map: { path, frame, holder }.
  queueMicrotask(() => {
    if (gone) return;
    host = el.closest('.mdx-live');
    // A story drawn again starts at once: a frame later, the browser may paint the map in a story not laid out yet, at
    // a fraction of its size, which a map can take seconds to grow back from.
    if (host?.sfMap) { takeMap(host.sfMap); delete host.sfMap; start(); } else requestAnimationFrame(start);
  });
  // Started once the doc has placed the story, so its scroller and width are known.
  function start() {
    if (gone) return;
    const cards = retype(), scroller = scrollerOf(el);
    // Each paragraph says whose step it is, which its panel keeps, so a panel's Edit button opens the right one.
    cards.forEach((c, n) => [...c.card.children].forEach((p) => { p.dataset.step = n; }));
    story = flowStory({
      box, graphic, slot: graphic, list, replay, cards, stops: beatStops, messages: spec, origin: '*', scroller, fill: true,
      frame: () => frame ?? mapFrame(spec.path).then((f) => { if (gone) f.sfStop(); return (frame = f); }),
      // Its first word that a step has drawn: from here on its picture is the step's own.
      onMessage: (e) => { if (e.data.type === spec.idle) { frame.sfDrawn = true; uncover(); } },
    });
    if (host) host.style.minHeight = '';
    if (!source?.richText) return;
    // Drawn again after an edit, the story is where the writer left it.
    const top = source.resume?.top;
    if (Number.isFinite(top)) (scroller ?? window).scrollBy({ top: box.getBoundingClientRect().top - top, behavior: 'instant' });
    editor = storyEditor({ box, list, source, name: props.map, host, go: (i, clear) => {
      story.step(i);
      if (clear && box.classList.contains('fl-narrow')) (scroller ?? window).scrollBy({ top: 80, behavior: 'instant' });
    }, top: () => scroller?.getBoundingClientRect().top ?? 0, endState,
    pictures: { want: pictureOf, open: (at, onPicture) => stepPictures({ host: at, messages: spec, onPicture, frame: () => mapFrame(`${spec.path}&picture`) }) } });
  }
  // The board draws the whole story again after an edit. The page keeps the story's height meanwhile, so it doesn't
  // jump, and the map stays loaded on the picture it has: a frame taken out of the page loads again from the start, but
  // moveBefore() moves one that is still in it. So the map waits beside the story for the next drawing, which takes it in
  // before the browser paints. Without moveBefore() the map loads again, covered until it has drawn the step on screen.
  function keepMap() {
    const kept = host.sfMap = { path: spec.path }, since = Date.now(), at = location.pathname;
    // Until the next drawing takes it. Where none comes (the story was taken out of the file, or no longer reads as one),
    // the map would stay over the page and go on answering for ever.
    const watch = setInterval(() => {
      if (host.sfMap === kept && host.isConnected && location.pathname === at && Date.now() - since < KEEP_MS) return;
      clearInterval(watch);
      if (kept.taken) return;
      if (host.sfMap === kept) host.sfMap = {};   // the next drawing still covers its map until it has drawn
      kept.frame?.sfStop();
      kept.holder?.remove();
      host.style.minHeight = '';
    }, 250);
    if (!frame?.sfDrawn || !frame.isConnected || !frame.moveBefore || !host.parentNode) { frame?.sfStop(); return; }
    const holder = kept.holder = make('div', ''), size = graphic.getBoundingClientRect();
    holder.style.cssText = `position:absolute;top:0;left:0;width:${size.width}px;height:${size.height}px;overflow:hidden;visibility:hidden;pointer-events:none`;
    host.after(holder);
    holder.moveBefore(frame, null);
    kept.frame = frame;
    // The next drawing usually comes in the same breath. After a change on disk it takes a moment, and until then the
    // map shows where it was.
    requestAnimationFrame(() => {
      if (host.sfMap !== kept || !graphic.isConnected) return;
      const now = graphic.getBoundingClientRect(), clip = scrollerOf(el)?.getBoundingClientRect().top ?? 0;
      holder.style.cssText = `position:fixed;top:${now.top}px;left:${now.left}px;width:${size.width}px;height:${size.height}px;overflow:hidden;z-index:4;pointer-events:none;clip-path:inset(${Math.max(0, clip - now.top)}px 0 0 0)`;
    });
  }
  function takeMap(kept) {
    kept.taken = true;
    if (kept.frame?.isConnected && kept.path === spec.path) {
      frame = kept.frame;
      graphic.moveBefore(frame, null);
      frame.removeAttribute('style');   // a closed story's thumbnail
    } else {
      kept.frame?.sfStop();
      cover = make('div', 'ms-cover');
      cover.textContent = 'Loading the map';
      graphic.append(cover);
      setTimeout(uncover, 20000);   // a map that never says so doesn't stay covered
    }
    kept.holder?.remove();
  }
  function uncover() { cover?.remove(); cover = null; }
  return () => {
    gone = true;
    if (host) { if (box.offsetHeight) host.style.minHeight = `${box.offsetHeight}px`; keepMap(); } else frame?.sfStop();
    editor?.stop();
    story?.stop();
  };
}

// A frame on a map's story page, not in the page yet: through the board's door, whose page asks this one for its fetches.
// They are answered until sfStop(), as a frame may outlive the drawing of the story it was made for.
async function mapFrame(path) {
  const base = await siteBase(), door = base.door ?? null, f = document.createElement('iframe');
  f.title = 'Map set by the step being read';
  f.src = door ? `${door}${path}&cw-frame=1&cw-embed=1` : base.origin + path;
  const answer = (e) => { if (e.source === f.contentWindow && e.data?.cw === 'relay') relayFetch(e, door); };
  window.addEventListener('message', answer);
  f.sfStop = () => window.removeEventListener('message', answer);
  return f;
}

// The stops of a step, from its tag.
function stopsOf(step, text) {
  const tag = text.slice(step.start, step.open);
  const prop = (name) => {
    const at = tag.search(new RegExp(`\\s${name}=\\{`));
    if (at < 0) return {};
    const from = tag.indexOf('{', at) + 1;
    for (let to = tag.indexOf('}', from); to > 0; to = tag.indexOf('}', to + 1)) try { return JSON.parse(tag.slice(from, to + 1)); } catch {}
    return {};
  };
  return beatStops(prop('state'), prop('states'), { max: 1, after: {} });
}

// The map a step leaves behind it, with every later part's changes made: what a step added after it opens on.
function endState(step, text) {
  const stops = stopsOf(step, text), last = stops[stops.length - 1];
  return last.subs ? last.subs[last.subs.length - 1].state : last.state;
}

// What a step's picture is of: the map it opens on, or a slide's own image.
function pictureOf(step, text) {
  const { state } = stopsOf(step, text)[0], own = /^[ \t]*!\[[^\]\n]*\]\(([^)\s]*)\)[ \t]*$/m.exec(text.slice(step.show?.to ?? step.open, step.close));
  return state.slide && own ? { url: imageUrl(own[1]) } : { state };
}

export default function mount(el, props, state, source) {
  if (MAPS[props.map]?.flow) return mountFlow(el, props, MAPS[props.map], source);
  const spec = MAPS[props.map];
  const cards = (props.children ?? []).filter((n) => n.nodeType === 1), steps = [];   // a card's first stop is the card itself; each beat adds one
  const cardOf = [], beatOf = [], afterOf = [], thenOf = cards.map((s) => s.dataset.then || 'fly');
  const box = document.createElement('div');
  box.className = 'ms';
  box.dataset.story = props.map ?? '';
  const style = document.createElement('style');
  style.textContent = CSS;
  const graphic = document.createElement('div');
  graphic.className = 'ms-graphic';
  const words = document.createElement('div');
  words.className = 'ms-box at-middle-left';
  words.dataset.box = 'middle-left';
  const textBox = document.createElement('div');
  textBox.className = 'ms-texts';
  textBox.setAttribute('aria-live', 'polite');
  words.append(textBox);
  // Each step's words, with the box as tall as the ones on show.
  const texts = cards.map((s, c) => {
    const t = document.createElement('div');
    t.className = 'ms-text';
    t.setAttribute('aria-hidden', 'true');
    const card = s.querySelector('.ms-card');
    if (card) t.append(...[...card.childNodes].map((n) => n.cloneNode(true)));
    textBox.append(t);
    const marks = wrapBeats(t);
    beatStops(JSON.parse(s.dataset.state || '{}'), JSON.parse(s.dataset.states || '{}'), marks).forEach((b, k) => {
      const at = k ? document.createElement('div') : s;
      if (k) at.className = 'ms-step ms-beat';
      at.dataset.state = JSON.stringify(b.state);
      steps.push(at); cardOf.push(c); beatOf.push(k + 1); afterOf.push(b.after);
    });
    return t;
  });
  const textOf = (i) => texts[cardOf[i]];
  const worded = steps.map((s, i) => !!textOf(i).textContent.trim());   // the steps Previous, Next and the counter stop at
  // Previous, next and Exit, for readers who'd rather click than scroll.
  const nav = document.createElement('div');
  nav.className = 'ms-nav';
  const btn = (cls, label, txt) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); b.innerHTML = txt;
    return b;
  };
  const prev = btn('ms-prev', 'Previous step', '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  const next = btn('ms-next', 'Next step', '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M7.5 4l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  const count = document.createElement('span');
  count.className = 'ms-count';
  const exit = document.createElement('a');
  exit.className = 'ms-exit'; exit.href = '#'; exit.textContent = 'Exit'; exit.setAttribute('aria-label', 'Exit the story, to the text after it');
  nav.append(prev, next, count, exit);
  if (steps.length) words.append(nav);
  graphic.append(words);
  const list = document.createElement('div');
  list.className = 'ms-steps';
  steps.forEach((s) => list.append(s));
  // Exit, or scrolling past the last step, collapses the story to a small still of its map with a button to open it
  // again, and Exit goes on to what follows it (Bryan, 2026-12-10: "'Exit' always collapses the story to just show a
  // small thumbnail and takes you to the Key Asks or Learnings section right after"). The site's is in
  // site/src/safety-map/frame-story.mjs.
  const replay = document.createElement('button');
  replay.type = 'button';
  replay.className = 'ms-replay';
  replay.textContent = 'Replay the analysis';
  box.append(graphic, list, replay);
  el.append(style, box);
  if (!spec) {
    textBox.textContent = `No map named "${props.map}" (known: ${Object.keys(MAPS).join(', ')})`;
    return;
  }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let collapsed = false, came = -1, acting = false, move = 'fly', timer = 0;
  let frame = null, door = null, ready = false, active = 0, scroller = null, st = null, gone = false, snapWas = null;

  // The room the text box takes, as camera padding, so what a step points at lands where nothing covers it.
  // On a wide story it keeps clear of the box wherever the step put it (boxPad).
  const narrow = () => box.classList.contains('is-narrow');
  function cover() {
    const r = words.getBoundingClientRect(), g = graphic.getBoundingClientRect();
    if (collapsed) return { left: 0, top: 0, right: 1, bottom: 1 };   // a thumbnail has no words over it
    return { left: Math.round(r.left - g.left), top: Math.round(r.top - g.top), right: Math.round(r.right - g.left), bottom: Math.round(r.bottom - g.top) };
  }
  // The convenience map's wide layout is a left panel, with the title and key at its head and the words at its foot.
  const boxAt = (i) => (props.map === 'convenience' ? 'bottom-left' : boxOf(JSON.parse(steps[i]?.dataset.state || '{}')).box);
  function pad(i = active) {
    const r = words.getBoundingClientRect();
    return narrow()
      ? { top: 60, right: 10, bottom: Math.round(r.height + 24), left: 10 }
      : boxPad(boxAt(i), graphic.clientWidth, graphic.clientHeight, cover(), { top: 70, right: 20, bottom: 24, left: 20 }, 24);
  }
  // The box goes to the step's corner: it leaves at once and fades in at its new place, while the words cross-fade.
  let at = 'middle-left';
  function place(i) {
    const b = boxAt(i);
    if (b === at) return;
    words.classList.add('is-moving');
    words.classList.replace(`at-${at}`, `at-${b}`);
    words.dataset.box = at = b;
    requestAnimationFrame(() => requestAnimationFrame(() => words.classList.remove('is-moving')));
  }
  // A step with no words whose state is the next step's less its district is the zoom out between two districts: it
  // goes straight to the next step's view, so the map makes one move (out to the city and in to the next district)
  // while the words are faded out, and the next step's words fade in over a map already there (Bryan, 2026-12-07: "the
  // transition between District 3 and D10 should happen in one go, while the card's faded out and you zoom out").
  const canon = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  function stateOf(i) {
    const state = boxOf(JSON.parse(steps[i].dataset.state || '{}')).state;
    if (textOf(i)?.textContent.trim() || i + 1 >= steps.length) return state;
    const next = boxOf(JSON.parse(steps[i + 1].dataset.state || '{}')).state, less = { ...next };
    delete less.district;
    return next.district && canon(less) === canon(state) ? next : state;
  }
  function send(i, duration) {
    if (!ready || !frame?.contentWindow) return;
    const state = stateOf(i), how = move, ms = still() || how !== 'fly' ? 0 : duration;
    if (!acting || !ms) delete state.click;
    acting = false; move = 'fly';
    const post = () => { if (active === i) frame.contentWindow?.postMessage({ type: spec.state, state, pad: pad(i), cover: narrow() ? null : cover(), duration: ms }, '*'); };
    frame.style.transition = 'opacity 300ms ease';
    frame.style.opacity = '';
    if (how !== 'fade' || still()) return post();
    frame.style.opacity = '0';
    setTimeout(() => { post(); setTimeout(() => { frame.style.opacity = ''; }, 350); }, 300);
  }
  // The words cross-fade as the map starts its flight to the step's view.
  // A timed beat comes in by itself, counted from when the reader is stopped on the one before it and going forward.
  // Any move ends the wait.
  function arm(i, forward) {
    clearTimeout(timer);
    let left = (afterOf[i + 1] || 0) * 1000;
    if (!forward || !left || still()) return;
    (function tick() {
      timer = setTimeout(() => {
        if (gone || active !== i || collapsed) return;
        const head = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0;
        if (ready && !document.hidden && Math.abs(steps[i].getBoundingClientRect().top - head) < 0.15 * (scroller ? scroller.clientHeight : innerHeight)) left -= 100;
        if (left <= 0) go(i + 1); else tick();
      }, 100);
    })();
  }
  function enter(i) {
    const from = came, c0 = cardOf[from], c1 = cardOf[i];
    active = came = i;
    acting = i === from + 1;
    move = from >= 0 && c0 !== c1 ? thenOf[Math.min(c0, c1)] : 'fly';
    arm(i, i > from);
    if (textOf(i)) showBeats(textOf(i), still() ? 99 : beatOf[i]);
    prev.hidden = wordedStep(worded, i, -1) < 0;
    next.hidden = wordedStep(worded, i, 1) < 0;
    const ws = texts.filter((t) => t.textContent.trim());
    count.textContent = `${texts.slice(0, c1 + 1).filter((t) => ws.includes(t)).length || 1} of ${ws.length}`;   // cards with words, not their beats
    words.classList.toggle('is-empty', !textOf(i)?.textContent.trim());   // a step with no words is the map alone
    steps.forEach((s, k) => s.classList.toggle('is-active', k === i));
    texts.forEach((t, k) => {
      t.classList.toggle('is-on', k === c1);
      t.setAttribute('aria-hidden', k === c1 ? 'false' : 'true');
    });
    place(i);
    send(i, 1400);
  }
  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.cw === 'relay') return void relayFetch(e, door);
    if (e.data.type === spec.ready) { ready = true; send(active, 0); }
    if (e.data.type === spec.idle) graphic.dataset.shown = String(e.data.n);
  }
  // The story's box is as tall as the doc's visible area and as wide as the doc's scrolling area, so the pinned map
  // fills it.
  function layout() {
    let top = 0, h = innerHeight, left = 0, w = document.documentElement.clientWidth;
    if (scroller) {
      // The whole of the scroller's visible area, over its top and bottom padding too (Bryan, 2026-12-07: "the map
      // to take up full screen"): a sticky box pins below the top padding, so it is pinned that far above it.
      const pt = parseFloat(getComputedStyle(scroller).paddingTop) || 0, r = scroller.getBoundingClientRect();
      top = Math.max(0, r.top + scroller.clientTop);
      h = Math.min(scroller.clientHeight, innerHeight - top) || innerHeight;
      box.style.setProperty('--ms-top', `${-pt}px`);
      left = r.left + scroller.clientLeft;
      w = scroller.clientWidth;
    }
    box.style.marginLeft = '0px';
    box.style.marginLeft = `${Math.round(left - box.getBoundingClientRect().left)}px`;
    box.style.width = `${Math.round(w)}px`;
    box.style.setProperty('--ms-h', `${Math.round(h)}px`);
    box.classList.toggle('is-narrow', box.clientWidth < NARROW);
  }
  // Scroll so a point (in viewport pixels) sits at the top of the doc's visible area, where the steps snap.
  function scrollToY(y, how) {
    const sc = scroller ?? document.scrollingElement;
    const top = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0;
    sc.scrollBy({ top: y - top, behavior: how ?? (still() ? 'instant' : 'smooth') });
  }
  function go(i) {
    if (st) st.go(i);
    else if (i >= 0) enter(i);
  }
  prev.addEventListener('click', () => go(wordedStep(worded, active, -1)));
  next.addEventListener('click', () => go(wordedStep(worded, active, 1)));
  // The next block of the doc after the story. The editor may wrap the component, so climb until a block follows,
  // stopping at the doc's scroller. A hidden block and the doc's own import lines (which the board shows as a line of
  // code) are passed over.
  function nextBlock() {
    const skip = (n) => !n.getClientRects().length || /^\s*import\s/.test(n.textContent || '');
    let after = null;
    for (let n = el; n && n !== scroller && !after; n = n.parentElement) {
      after = n.nextElementSibling;
      while (after && skip(after)) after = after.nextElementSibling;
    }
    return after;
  }
  // The map as it stands, drawn small: the frame keeps its size, so nothing in it lays out again, and is scaled down.
  function thumb(W, H) {
    const s = narrow() ? 200 / W : 260 / W, y = narrow() ? -0.26 * H : 0;   // a tall map's thumbnail starts below its key
    graphic.style.width = `${Math.round(W * s)}px`;
    graphic.style.height = `${Math.round(Math.min(150, H * s))}px`;
    if (frame) Object.assign(frame.style, { width: `${W}px`, height: `${H}px`, transformOrigin: '0 0', transform: `scale(${s}) translateY(${y}px)` });
  }
  const viewTop = () => (scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0);
  // Exit brings the thumbnail to the top with what follows it just below; scrolling past keeps the text where it is.
  let size = null;
  function collapse(how) {
    if (collapsed) return;
    const after = nextBlock(), before = after ? after.getBoundingClientRect().top : 0;
    size = [graphic.clientWidth, graphic.clientHeight];
    collapsed = true;
    clearTimeout(timer);
    st?.free();
    box.classList.add('is-collapsed');
    thumb(...size);
    const sc = scroller ?? document.scrollingElement;
    if (how === 'exit') sc.scrollBy({ top: box.getBoundingClientRect().top - viewTop() - 16, behavior: 'instant' });
    else if (after) sc.scrollBy({ top: after.getBoundingClientRect().top - before, behavior: 'instant' });
  }
  function expand() {
    if (!collapsed) return;
    collapsed = false;
    size = null;
    box.classList.remove('is-collapsed');
    graphic.style.width = graphic.style.height = '';
    if (frame) Object.assign(frame.style, { width: '', height: '', transform: '' });
    layout();
    const sc = scroller ?? document.scrollingElement;
    const up = () => { if (!collapsed) sc.scrollBy({ top: (steps[0] ?? box).getBoundingClientRect().top - viewTop(), behavior: 'instant' }); };
    up();
    // Again until it holds: as the story grows back, the browser may move the page to keep the text below in place.
    [0, 60, 150, 300].forEach((ms) => setTimeout(() => { if (!gone && active === 0 && Math.abs((steps[0] ?? box).getBoundingClientRect().top - viewTop()) < innerHeight) up(); }, ms));
    came = -1;
    enter(0);
  }
  replay.addEventListener('click', expand);
  graphic.addEventListener('click', expand);
  let pastRaf = 0;
  function checkPast() {
    pastRaf = 0;
    if (collapsed || !box.getClientRects().length) return;
    const bottom = scroller ? scroller.getBoundingClientRect().top + scroller.clientHeight : innerHeight;
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    if (box.getBoundingClientRect().bottom < top + (bottom - top) * 0.5) collapse('past');
  }
  const onPast = () => { if (!pastRaf) pastRaf = requestAnimationFrame(checkPast); };
  box.sfCollapse = collapse;
  box.sfExpand = expand;
  exit.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); collapse('exit'); });
  let rz = 0, ro = null;
  function onResize() {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!st || collapsed) return;
      layout();
      send(active, 0);
    }, 150);
  }
  addEventListener('message', onMessage);
  addEventListener('resize', onResize);
  enter(0);
  // Laid out once the doc has placed the story, so its scroller and width are known.
  requestAnimationFrame(() => {
    if (gone) return;
    scroller = scrollerOf(el);
    layout();
    // The doc's visible area shrinks when the board opens a bar at its foot, after the story is laid out.
    if (scroller && window.ResizeObserver) {
      let was = scroller.clientHeight;
      ro = new ResizeObserver(() => { if (scroller.clientHeight !== was) { was = scroller.clientHeight; onResize(); } });
      ro.observe(scroller);
    }
    const target = scroller ?? window;
    const head = () => (scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0);
    target.addEventListener('scroll', onPast, { passive: true });
    checkPast();
    if (steps.length) st = stepScroll({
      count: steps.length, target,
      top: (i) => steps[i].getBoundingClientRect().top - head(),
      height: () => (scroller ? scroller.clientHeight : innerHeight),
      scrollBy: (d, how) => (scroller ?? document.scrollingElement).scrollBy({ top: d, behavior: how === 'smooth' && !still() ? 'smooth' : 'instant' }),
      on: () => !collapsed,
      touch: () => matchMedia('(pointer: coarse)').matches,
      active: () => active,
      enter,
      fade: (v) => { words.style.opacity = v && !words.classList.contains('is-empty') ? String(1 - 0.75 * v) : ''; },
    });
    // A step snaps to the top of the scroller's visible area, where the map pins.
    const snapper = scroller ?? document.documentElement;
    snapWas = [snapper.style.scrollSnapType, snapper.style.scrollPaddingTop];
    if (matchMedia('(pointer: coarse)').matches) snapper.style.scrollSnapType = 'y proximity';   // stepScroll does it for a mouse or trackpad
    snapper.style.scrollPaddingTop = '0px';
    siteBase().then((base) => {
      if (gone) return;
      door = base.door ?? null;
      frame = document.createElement('iframe');
      frame.title = 'Map set by the step being read';
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('aria-hidden', 'true');
      frame.src = door ? `${door}${spec.path}&cw-frame=1&cw-embed=1` : base.origin + spec.path;
      graphic.prepend(frame);
      if (size) thumb(...size);
    });
  });
  return () => {
    gone = true;
    clearTimeout(rz);
    clearTimeout(timer);
    (scroller ?? window).removeEventListener('scroll', onPast);
    if (snapWas) [(scroller ?? document.documentElement).style.scrollSnapType, (scroller ?? document.documentElement).style.scrollPaddingTop] = snapWas;
    removeEventListener('message', onMessage);
    removeEventListener('resize', onResize);
    ro?.disconnect();
    st?.stop();
  };
}
