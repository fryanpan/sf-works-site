// The board's <MapStory>: the site's scroll story, drawn inside a board doc so the doc reads as the page will.
//
//   import MapStory from './components/map-story.mjs'
//   import MapStep from './components/map-step.mjs'
//
//   <MapStory map="comfort" learnings={["One takeaway.", "Another."]}>
//   <MapStep state={{"mode": "walk"}}>
//   One to three sentences.
//   </MapStep>
//   </MapStory>
//
// The site draws the same tags itself (site/src/safety-map/story.mjs) and drops the two import lines, so one doc
// publishes as it reads on the board. The map is pinned with CSS position: sticky and fills the doc's whole visible
// area, edge to edge (Bryan, 2026-12-07: "The map is too small"), with the words in a narrow card over it. One text
// box sits in a fixed place on it (on the left when the story is wide, at the foot when narrow), and as the reader
// scrolls it cross-fades from one step's words to the next while the map flies to that step's view (Bryan,
// 2026-12-07: "Have them cross fade while map transitions"). Scrollama (an IntersectionObserver, not a scroll
// handler) says which step is being read: each step is an empty stretch of scroll, 1.75 times the box's height, that
// the doc snaps to (scroll-snap, proximity, and a step can't be flung past), and a step changes the view only once
// the scroll has settled on it (Bryan, 2026-12-07: "Scrolling past a section is too easy"). Each step's state goes to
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
import scrollama from 'https://esm.sh/scrollama@3.2.0';

// The maps a board story may name: the tool's story-mode address and the messages its story mode speaks.
const MAPS = {
  comfort: { path: '/transportation/comfort-map/?story', state: 'sfworks:comfort-state', ready: 'sfworks:comfort-ready', idle: 'sfworks:comfort-idle' },
  convenience: { path: '/transportation/convenience-map/?story=1', state: 'sfworks:cm-state', ready: 'sfworks:cm-ready', idle: 'sfworks:cm-idle' },
  crowding: { path: '/transportation/muni/crowded-trips/?story=1', state: 'sfworks:cc-state', ready: 'sfworks:cc-ready', idle: 'sfworks:cc-idle' },
  // The Street Safety map, for Part 1.8's injury story: its story frame (src/pages/embed-street-safety.mjs storyFrame()).
  'street-safety': { path: '/embed/street-safety/story/?story=1', state: 'sfworks:sm-state', ready: 'sfworks:sm-ready', idle: 'sfworks:sm-idle' },
};
const SITE = 'https://sf-works.org';
const NARROW = 640; // the story's own width below which the text box goes to the foot of the map
const BOX_W = 320;
const FADE_MS = 350;
const STEP_H = 1.75; // each step's scroll, in heights of the visible area
const SETTLE_MS = 180; // a step changes the view once the scroll has rested on it this long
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

const CSS = `
.ms { position: relative; margin: 16px 0; }
.ms-graphic { position: sticky; top: var(--ms-top, 0px); height: var(--ms-h, 80vh); z-index: 0; background: #eef1f4; overflow: hidden; }
.ms-graphic iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
.ms-box { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); width: ${BOX_W}px; max-width: calc(100% - 32px); box-sizing: border-box; padding: 12px 14px; border: 1px solid #4b6584; border-radius: 8px; background: #fff; box-shadow: 0 2px 14px rgba(20,30,40,0.16); font-size: 0.95rem; line-height: 1.45; }
.ms-texts { display: grid; }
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
.ms-text p { margin: 0; }
.ms-steps { position: relative; z-index: 1; margin-top: calc(-1 * var(--ms-h, 80vh)); pointer-events: none; }
.ms-step { height: calc(${STEP_H} * var(--ms-h, 80vh)); scroll-snap-align: start; scroll-snap-stop: always; }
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
.ms:not(.is-narrow) .ms-texts { position: relative; }
.ms:not(.is-narrow) .ms-text:not(.is-on) { position: absolute; left: 0; right: 0; top: 0; }
.ms.is-narrow .ms-box { left: 10px; right: 10px; top: auto; bottom: 12px; transform: none; width: auto; max-width: none; font-size: 0.92rem; padding: 10px 12px; }
@media (prefers-reduced-motion: reduce) { .ms-text, .ms-text.is-on, .ms-box { transition: none; } }
.ms-learn { display: none; box-sizing: border-box; margin: 8px 0; padding: 20px 24px; border-left: 5px solid #2f7d76; border-radius: 10px; background: #e6f2f0; }
.ms-learn h3 { margin: 0 0 12px; font-size: 1.5rem; font-weight: 700; line-height: 1.2; color: #15181c; }
.ms-learn ul { margin: 0; padding-left: 1.2em; }
.ms-learn li { margin: 0 0 12px; font-size: 1.15rem; line-height: 1.4; font-weight: 500; color: #15181c; }
.ms-learn li::marker { color: #2f7d76; }
.ms-learn button { margin-top: 6px; font: 600 1rem/1 "Public Sans", system-ui, sans-serif; min-height: 44px; padding: 0 22px; border-radius: 10px; border: 0; background: #2f7d76; color: #fff; cursor: pointer; }
.ms.is-collapsed { width: auto !important; margin-left: 0 !important; }
.ms.is-collapsed > .ms-graphic, .ms.is-collapsed > .ms-steps { display: none; }
.ms.is-collapsed > .ms-learn { display: block; }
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

export default function mount(el, props) {
  const spec = MAPS[props.map];
  const steps = (props.children ?? []).filter((n) => n.nodeType === 1);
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
  // Each step's words, stacked in one grid cell so the box keeps the tallest step's height and never jumps.
  const texts = steps.map((s) => {
    const t = document.createElement('div');
    t.className = 'ms-text';
    t.setAttribute('aria-hidden', 'true');
    const card = s.querySelector('.ms-card');
    if (card) t.append(...[...card.childNodes].map((n) => n.cloneNode(true)));
    textBox.append(t);
    return t;
  });
  const worded = texts.map((t) => !!t.textContent.trim());   // the steps Previous, Next and the counter stop at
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
  // Key Learnings (props.learnings, a list of strings): the story collapses into them when it ends, on Exit or once
  // the reader scrolls past its last step, and stays collapsed until Replay (Bryan, 2026-12-07: "collapse the story
  // into a key learnings panel if the user clicks Exit? Normally the story ends, collapses, and transitions to the key
  // learnings panel next"). The site draws the same panel in site/src/safety-map/story.mjs and frame-story.mjs.
  const learnings = (Array.isArray(props.learnings) ? props.learnings : []).map((x) => String(x).trim()).filter(Boolean);
  const learn = document.createElement('section');
  learn.className = 'ms-learn';
  learn.setAttribute('aria-label', 'Key learnings');
  const lh = document.createElement('h3');
  lh.textContent = String(props.learningsTitle || 'Key Learnings');   // e.g. learningsTitle="Key Learnings: Comfort Score"
  const ul = document.createElement('ul');
  for (const x of learnings) {
    const li = document.createElement('li');
    x.split(/\*\*(.+?)\*\*/).forEach((part, i) => {
      if (!part) return;
      if (i % 2) { const b = document.createElement('strong'); b.textContent = part; li.append(b); } else li.append(part);
    });
    ul.append(li);
  }
  const replay = document.createElement('button');
  replay.type = 'button';
  replay.className = 'ms-replay';
  replay.textContent = 'Replay the story';
  learn.append(lh, ul, replay);
  box.append(graphic, list);
  if (learnings.length) box.append(learn);
  el.append(style, box);
  if (!spec) {
    textBox.textContent = `No map named "${props.map}" (known: ${Object.keys(MAPS).join(', ')})`;
    return;
  }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = null, door = null, ready = false, active = 0, scroller = null, st = null, gone = false, want = -1, settle = 0, snapWas = null, line = 0, rest = -1, onEnd = null, endT = 0, flung = false;

  // The room the text box takes, as camera padding, so what a step points at lands where nothing covers it.
  // On a wide story it keeps clear of the box wherever the step put it (boxPad).
  const narrow = () => box.classList.contains('is-narrow');
  function cover() {
    const r = words.getBoundingClientRect(), g = graphic.getBoundingClientRect();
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
    if (texts[i]?.textContent.trim() || i + 1 >= steps.length) return state;
    const next = boxOf(JSON.parse(steps[i + 1].dataset.state || '{}')).state, less = { ...next };
    delete less.district;
    return next.district && canon(less) === canon(state) ? next : state;
  }
  function send(i, duration) {
    if (!ready || !frame?.contentWindow) return;
    const state = stateOf(i);
    frame.contentWindow.postMessage({ type: spec.state, state, pad: pad(i), cover: narrow() ? null : cover(), duration: still() ? 0 : duration }, '*');
  }
  // The words cross-fade as the map starts its flight to the step's view.
  function enter(i) {
    active = i;
    want = -1;
    prev.hidden = wordedStep(worded, i, -1) < 0;
    next.hidden = wordedStep(worded, i, 1) < 0;
    count.textContent = `${worded.slice(0, i + 1).filter(Boolean).length || 1} of ${worded.filter(Boolean).length}`;   // steps with words
    words.classList.toggle('is-empty', !texts[i]?.textContent.trim());   // a step with no words is the map alone
    steps.forEach((s, k) => s.classList.toggle('is-active', k === i));
    texts.forEach((t, k) => {
      t.classList.toggle('is-on', k === i);
      t.setAttribute('aria-hidden', k === i ? 'false' : 'true');
    });
    place(i);
    send(i, 1400);
  }
  async function relay(e) {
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
  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.cw === 'relay') return void relay(e);
    if (e.data.type === spec.ready) { ready = true; send(active, 0); }
    if (e.data.type === spec.idle) graphic.dataset.shown = String(e.data.n);
  }
  // The story's box is as tall as the doc's visible area and as wide as the doc's scrolling area, so the pinned map
  // fills it. Scrollama's line is the middle of that area.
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
    return Math.round(top + h * 0.5);
  }
  // The step under Scrollama's line, or -1 outside the story.
  function under() {
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    return steps.findIndex((s) => { const r = s.getBoundingClientRect(); return r.top - top <= line - top && r.bottom - top > line - top; });
  }
  // When a scroll comes to rest more than one step from where the last one rested, inside the story, it goes back to
  // the start of the next step in its direction: a fling moves one step. Only a reader's own scroll (wheel, touch,
  // keys) is held to one step; a jump by link or script, and scrolling out of the story, are left alone.
  const onInput = () => { flung = true; };
  function onRest() {
    const at = under(), mine = flung;
    flung = false;
    if (mine && at >= 0 && rest >= 0 && Math.abs(at - rest) > 1) {
      const to = rest + Math.sign(at - rest);
      scrollToY(steps[to].getBoundingClientRect().top);
      rest = to;
      return;
    }
    rest = at;
    // The step the scroll rests on is the one read: a fling held back to one step may have entered the step past it
    // on the way, and Scrollama doesn't always fire again for the step the scroll comes back to.
    if (at >= 0 && at !== active && want < 0) { clearTimeout(settle); settle = setTimeout(() => enter(at), SETTLE_MS); }
  }
  // Scroll so a point (in viewport pixels) sits at the top of the doc's visible area, where the steps snap.
  function scrollToY(y) {
    const sc = scroller ?? document.scrollingElement;
    const top = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0;
    sc.scrollBy({ top: y - top, behavior: still() ? 'auto' : 'smooth' });
  }
  function go(i) {
    if (i < 0 || i >= steps.length) return;
    want = i;
    rest = i;   // a click's scroll is the reader's choice, not a fling to hold to one step
    scrollToY(steps[i].getBoundingClientRect().top);
  }
  prev.addEventListener('click', () => go(wordedStep(worded, want >= 0 ? want : active, -1)));
  next.addEventListener('click', () => go(wordedStep(worded, want >= 0 ? want : active, 1)));
  let collapsed = false;
  // The block after the story, keeping its place on screen as the story's height goes; Exit brings the panel into view.
  function collapse(how) {
    if (!learnings.length || collapsed) return;
    const after = el.nextElementSibling, before = after ? after.getBoundingClientRect().top : 0;
    collapsed = true;
    box.classList.add('is-collapsed');
    const sc = scroller ?? document.scrollingElement;
    if (how === 'exit') {
      const top = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0;
      sc.scrollBy({ top: learn.getBoundingClientRect().top - top - 40, behavior: 'auto' });
    } else if (after) sc.scrollBy({ top: after.getBoundingClientRect().top - before, behavior: 'auto' });
  }
  function expand() {
    if (!collapsed) return;
    collapsed = false;
    box.classList.remove('is-collapsed');
    line = layout();
    const sc = scroller ?? document.scrollingElement;
    const top = scroller ? scroller.getBoundingClientRect().top + scroller.clientTop : 0;
    sc.scrollBy({ top: box.getBoundingClientRect().top - top, behavior: 'auto' });
    st?.resize();
    rest = 0;
    enter(0);
  }
  replay.addEventListener('click', expand);
  let pastRaf = 0;
  function checkPast() {
    pastRaf = 0;
    if (collapsed || !learnings.length || !box.getClientRects().length) return;
    const bottom = scroller ? scroller.getBoundingClientRect().top + scroller.clientHeight : innerHeight;
    const top = scroller ? scroller.getBoundingClientRect().top : 0;
    if (box.getBoundingClientRect().bottom < top + (bottom - top) * 0.5) collapse('past');
  }
  const onPast = () => { if (!pastRaf) pastRaf = requestAnimationFrame(checkPast); };
  box.sfCollapse = collapse;
  box.sfExpand = expand;
  // Exit: with Key Learnings, collapse into them; otherwise to the doc's next block after the story, or, with none, to
  // the story's end.
  exit.addEventListener('click', (e) => {
    e.preventDefault();
    if (learnings.length) return collapse('exit');
    // The editor may wrap the component, so climb until a block follows, stopping at the doc's scroller. A hidden block
    // and the doc's own import lines (which the board shows as a line of code) are passed over.
    const skip = (n) => !n.getClientRects().length || /^\s*import\s/.test(n.textContent || '');
    let after = null;
    for (let n = el; n && n !== scroller && !after; n = n.parentElement) {
      after = n.nextElementSibling;
      while (after && skip(after)) after = after.nextElementSibling;
    }
    scrollToY(after ? after.getBoundingClientRect().top : box.getBoundingClientRect().bottom);
  });
  let rz = 0, ro = null;
  function onResize() {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!st) return;
      line = layout();
      st.offset(`${line}px`);
      st.resize();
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
    line = layout();
    // The doc's visible area shrinks when the board opens a bar at its foot, after the story is laid out.
    if (scroller && window.ResizeObserver) {
      let was = scroller.clientHeight;
      ro = new ResizeObserver(() => { if (scroller.clientHeight !== was) { was = scroller.clientHeight; onResize(); } });
      ro.observe(scroller);
    }
    st = scrollama();
    st.setup({ step: steps, offset: `${line}px` }).onStepEnter((r) => {
      clearTimeout(settle);
      // the step under the line when the scroll has rested, which a fling's late callback for a step it passed isn't
      settle = setTimeout(() => { const at = under(); enter(at >= 0 ? at : r.index); }, SETTLE_MS);
    });
    // The doc snaps to each step's start; proximity, so the doc scrolls freely away from the story.
    const target = scroller ?? window;
    onEnd = 'onscrollend' in window
      ? onRest
      : () => { clearTimeout(endT); endT = setTimeout(onRest, 150); };
    target.addEventListener('onscrollend' in window ? 'scrollend' : 'scroll', onEnd, { passive: true });
    for (const k of ['wheel', 'touchmove', 'keydown']) target.addEventListener(k, onInput, { passive: true });
    target.addEventListener('scroll', onPast, { passive: true });
    checkPast();
    rest = under();
    // A step snaps to the top of the scroller's visible area, where the map pins.
    const snapper = scroller ?? document.documentElement;
    snapWas = [snapper.style.scrollSnapType, snapper.style.scrollPaddingTop];
    snapper.style.scrollSnapType = 'y proximity';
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
    });
  });
  return () => {
    gone = true;
    clearTimeout(settle);
    clearTimeout(endT);
    if (onEnd) (scroller ?? window).removeEventListener('onscrollend' in window ? 'scrollend' : 'scroll', onEnd);
    for (const k of ['wheel', 'touchmove', 'keydown']) (scroller ?? window).removeEventListener(k, onInput);
    (scroller ?? window).removeEventListener('scroll', onPast);
    if (snapWas) [(scroller ?? document.documentElement).style.scrollSnapType, (scroller ?? document.documentElement).style.scrollPaddingTop] = snapWas;
    removeEventListener('message', onMessage);
    removeEventListener('resize', onResize);
    ro?.disconnect();
    st?.destroy();
  };
}
