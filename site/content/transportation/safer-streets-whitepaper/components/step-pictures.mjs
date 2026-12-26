// A small picture of each step's visual, for the list of steps (story-editor.mjs, "Manage steps"). One more frame of the
// story's own map is loaded, small and out of sight, while the list is open. It is given each step's state in turn and
// asked for what it drew ("sfworks:picture", which site/src/story-picture.mjs answers in the map's page). A map that
// can't answer leaves the list as words alone.
//
// tests/board-story-editor-browser-test.mjs runs it against a stand-in for the map.

const W = 640, H = 430, PAD = { top: 12, right: 12, bottom: 12, left: 12 };
const LOAD_MS = 45000, DRAW_MS = 20000, ANSWER_MS = 6000;   // how long the map may take to start, to draw a step, and to hand its picture over
const made = () => (window.sfStepPictures ??= new Map());   // by the map and the state: kept until the page is closed

export const PICTURE_CSS = `
.se-pic { flex: none; box-sizing: border-box; width: 96px; height: 64px; overflow: hidden; border: 1px solid #d5dae0; border-radius: 6px; background: #eef1f4; }
.se-pic img { display: block; width: 100%; height: 100%; margin: 0 !important; border: 0; border-radius: 0; object-fit: cover; }
.se-pic.se-drawing { animation: se-drawing 1.4s ease-in-out infinite alternate; }
@keyframes se-drawing { to { background: #d9dfe5; } }
.se-darkroom { position: sticky; top: 0; z-index: -1; width: 0; height: 0; overflow: visible; opacity: .01; pointer-events: none; }
.se-darkroom iframe { display: block; max-width: none !important; width: ${W}px; height: ${H}px; border: 0; transform: scale(.05); transform-origin: 0 0; pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .se-pic.se-drawing { animation: none; } }
`;

/**
 * o: host, the open list's element; messages, { path, state, ready, idle } of the map; frame, () => a promise of a frame
 * on it that isn't in the page yet, with sfStop() to let it go; onPicture(), called when there is another to show, or no
 * more are coming.
 * Returns { of(state), its picture's address, '' while it is being made, or null when there won't be one; stop() }.
 */
export function stepPictures(o) {
  let answered = false;
  const at = (state) => `${o.messages.path} ${JSON.stringify(state)}`, failed = new Set(), want = [];
  let room = null, frame = null, ready = false, over = false, now = null, sent = 0, timer = 0;
  const wait = (ms, then) => { clearTimeout(timer); timer = setTimeout(then, ms); };

  function of(state) {
    const key = at(state), had = made().get(key);
    if (had) return had;
    if (over || failed.has(key)) return null;
    if (!want.some((w) => w.key === key) && now?.key !== key) want.push({ key, state });
    if (!room) start(); else if (ready && !now) next();
    return '';
  }
  function start() {
    room = document.createElement('div');
    room.className = 'se-darkroom';
    room.setAttribute('aria-hidden', 'true');
    o.host.prepend(room);
    addEventListener('message', heard);
    wait(LOAD_MS, end);
    o.frame().then((f) => {
      if (over) { f.sfStop?.(); return; }
      frame = f;
      frame.tabIndex = -1;
      room.append(frame);
    }, end);
  }
  function next() {
    now = want.shift() ?? null;
    if (!now) { clearTimeout(timer); return; }
    sent++;
    now.asked = false;
    frame.contentWindow.postMessage({ type: o.messages.state, state: now.state, pad: PAD, cover: null, duration: 0 }, '*');
    wait(DRAW_MS, skip);
  }
  function skip() { failed.add(now.key); now = null; next(); o.onPicture(); }
  function heard(e) {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    const { type, n, url } = e.data;
    if (type === o.messages.ready && !ready) { ready = true; next(); }
    // Drawn: ask for it. A page from before it could answer never will, so a silence before any answer ends it.
    else if (type === o.messages.idle && now && !now.asked && n >= sent) { now.asked = true; frame.contentWindow.postMessage({ type: 'sfworks:picture', n: sent }, '*'); wait(ANSWER_MS, () => (answered ? skip() : end())); }
    else if (type === 'sfworks:picture' && now?.asked && n === sent) {
      answered = true;
      if (/^data:image\/jpeg;base64,[\w+/=]+$/.test(url ?? '')) made().set(now.key, url); else failed.add(now.key);
      now = null;
      next();
      o.onPicture();
    }
  }
  function end() { if (over) return; stop(); o.onPicture(); }
  function stop() {
    over = true;
    clearTimeout(timer);
    removeEventListener('message', heard);
    frame?.sfStop?.();
    room?.remove();
  }
  return { of, stop };
}
