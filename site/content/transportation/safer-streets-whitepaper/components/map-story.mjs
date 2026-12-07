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
// The site draws the same tags itself (site/src/safety-map/story.mjs) and drops the two import lines, so one doc
// publishes as it reads on the board. Both use the same pattern: the map is pinned with CSS position: sticky and fills
// the story's box, the steps scroll over it as cards (a column on the left on a wide screen, the foot of the screen
// on a narrow one), and Scrollama (an IntersectionObserver, not a scroll handler) says which step is being read.
// Each step's state goes to the map by postMessage, laid over the map's defaults, so scrolling back up lands on the
// same map.
//
// The map is the full tool in its story mode, framed. On the board it comes through the board's `site` embed (the
// staging site behind an app door, looked up at run time so no board address is written here); anywhere else, from
// sf-works.org. The frame takes no pointer events, so the doc scrolls over it.
import scrollama from 'https://esm.sh/scrollama@3.2.0';

// The maps a board story may name: the tool's story-mode address and the messages its story mode speaks.
const MAPS = {
  comfort: { path: '/transportation/comfort-map/?story', state: 'sfworks:comfort-state', ready: 'sfworks:comfort-ready', idle: 'sfworks:comfort-idle' },
};
const SITE = 'https://sf-works.org';
const NARROW = 640; // the story's own width below which the cards go to the foot of the screen
const CARD_W = 320;

const CSS = `
.ms { position: relative; margin: 16px 0; }
.ms-graphic { position: sticky; top: 0; height: var(--ms-h, 80vh); z-index: 0; background: #eef1f4; border-radius: 6px; overflow: hidden; }
.ms-graphic iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
.ms-steps { position: relative; z-index: 1; margin-top: calc(-1 * var(--ms-h, 80vh)); padding: calc(0.15 * var(--ms-h, 80vh)) 0 calc(0.5 * var(--ms-h, 80vh)); pointer-events: none; }
.ms-step { min-height: var(--ms-h, 80vh); display: flex; align-items: center; padding: 0 0 0 16px; box-sizing: border-box; }
.ms-step:first-child { min-height: calc(0.7 * var(--ms-h, 80vh)); }
.ms-card { pointer-events: auto; width: ${CARD_W}px; max-width: calc(100% - 32px); box-sizing: border-box; padding: 12px 14px; border: 1px solid #d6dbe1; border-radius: 8px; background: #fff; box-shadow: 0 2px 14px rgba(20,30,40,0.16); font-size: 0.95rem; line-height: 1.45; }
.ms-card p { margin: 0; }
.ms-card > * { opacity: 0.55; transition: opacity 300ms; }
.ms-step.is-active .ms-card { border-color: #4b6584; }
.ms-step.is-active .ms-card > * { opacity: 1; }
.ms.is-narrow .ms-step { align-items: flex-end; padding: 0 10px 14px; }
.ms.is-narrow .ms-card { width: 100%; max-width: none; font-size: 0.92rem; padding: 10px 12px; }
@media (prefers-reduced-motion: reduce) { .ms-card > * { transition: none; } }
`;

// The element the doc scrolls in: the nearest ancestor that scrolls, or the window.
function scrollerOf(el) {
  for (let s = el.parentElement; s; s = s.parentElement) {
    const o = getComputedStyle(s).overflowY;
    if ((o === 'auto' || o === 'scroll') && s.scrollHeight > s.clientHeight) return s;
  }
  return null;
}

// On the board, the address of the `site` embed's app door; elsewhere, sf-works.org.
async function siteBase() {
  const ws = /^\/workspaces\/([^/]+)\//.exec(location.pathname)?.[1];
  if (!ws) return SITE;
  try {
    const r = await fetch(`/workspaces/${encodeURIComponent(ws)}/embeds`, { credentials: 'same-origin' });
    const site = r.ok ? (await r.json()).embeds?.site : null;
    if (site?.appDocId) return { door: `/workspaces/${encodeURIComponent(ws)}/apps/${encodeURIComponent(site.appDocId)}` };
  } catch {}
  return SITE;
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
  const list = document.createElement('div');
  list.className = 'ms-steps';
  steps.forEach((s) => list.append(s));
  box.append(graphic, list);
  el.append(style, box);
  if (!spec) {
    graphic.textContent = `No map named "${props.map}" (known: ${Object.keys(MAPS).join(', ')})`;
    return;
  }
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = null, ready = false, active = 0, scroller = null, st = null, gone = false;

  // The room the cards take, as camera padding, so what a step points at lands where nothing covers it.
  function pad(i) {
    const card = steps[i].querySelector('.ms-card');
    const ch = card ? card.getBoundingClientRect().height : 120;
    return box.classList.contains('is-narrow')
      ? { top: 60, right: 10, bottom: Math.round(ch + 28), left: 10 }
      : { top: 70, right: 20, bottom: 24, left: CARD_W + 40 };
  }
  function send(i, duration) {
    if (!ready || !frame?.contentWindow) return;
    const state = JSON.parse(steps[i].dataset.state || '{}');
    frame.contentWindow.postMessage({ type: spec.state, state, pad: pad(i), duration: still() ? 0 : duration }, '*');
  }
  function enter(i) {
    active = i;
    steps.forEach((s, k) => s.classList.toggle('is-active', k === i));
    send(i, 1400);
  }
  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === spec.ready) { ready = true; send(active, 0); }
    if (e.data.type === spec.idle) graphic.dataset.shown = String(e.data.n);
  }
  // The story's box is as tall as the doc's visible area, so the pinned map fills it; the cards go to the foot of
  // the screen when the story is narrow. Scrollama's line sits where a reader's eye is: the middle of a wide story's
  // visible area, or just under the top of a narrow one, as each card comes up from the foot.
  // A sticky box pins inside the scroller's padding, so the visible area is the scroller less its padding.
  function layout() {
    let top = 0, h = innerHeight;
    if (scroller) {
      const cs = getComputedStyle(scroller), pt = parseFloat(cs.paddingTop) || 0, pb = parseFloat(cs.paddingBottom) || 0;
      top = Math.max(0, scroller.getBoundingClientRect().top) + pt;
      h = Math.min(scroller.clientHeight - pt - pb, innerHeight - top) || innerHeight;
    }
    box.style.setProperty('--ms-h', `${Math.round(h)}px`);
    box.classList.toggle('is-narrow', box.clientWidth < NARROW);
    return Math.round(top + h * (box.classList.contains('is-narrow') ? 0.08 : 0.55));
  }
  let rz = 0;
  function onResize() {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!st) return;
      st.offset ? st.offset(`${layout()}px`) : layout();
      st.resize();
      send(active, 0);
    }, 150);
  }
  addEventListener('message', onMessage);
  addEventListener('resize', onResize);
  steps[0]?.classList.add('is-active');
  // Laid out once the doc has placed the story, so its scroller and width are known.
  requestAnimationFrame(() => {
    if (gone) return;
    scroller = scrollerOf(el);
    const line = layout();
    st = scrollama();
    st.setup({ step: steps, offset: `${line}px` }).onStepEnter((r) => enter(r.index));
    siteBase().then((base) => {
      if (gone) return;
      frame = document.createElement('iframe');
      frame.title = 'Map set by the step being read';
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('aria-hidden', 'true');
      frame.src = typeof base === 'string' ? base + spec.path : `${base.door}${spec.path}&cw-frame=1&cw-embed=1`;
      graphic.append(frame);
    });
  });
  return () => {
    gone = true;
    removeEventListener('message', onMessage);
    removeEventListener('resize', onResize);
    st?.destroy();
  };
}
