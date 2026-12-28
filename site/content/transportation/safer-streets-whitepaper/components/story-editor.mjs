// Editing a scroll story in place, on the board: <MapStory> (map-story.mjs) starts this when the board hands it the tag's
// own source. Edit on any text box opens its whole step over the map: "What to show", the plain English comment beside
// the step's settings (story-descriptions.mjs), and "Text to show", the words readers get, timing markers and all. Both
// are the board's own markdown editor (source.richText), so nothing here parses or writes what a person types there, and
// everything saves as they type. A step's title line and a slide's image line stay in the file and aren't shown.
//
// This file writes only what that editor can't: a description's comment when a step has none, a further numbered item,
// and whole steps added, moved or deleted. Opening and closing a step writes nothing.
//
// tests/story-editor-test.mjs runs it against every step of every story.
import { asSource, cursorIn, cursorLine, fieldsOf, findStep, flat, holdStep, lostBox, missing, nested, pair, putCursor, retypeInto, select, takeStep, wordsOf as heldWords } from './held-step.mjs';
import { PICTURE_CSS } from './step-pictures.mjs';
import { descriptionItems, hashDescription, parseDescription, serializeDescription, tagEnd } from './story-descriptions.mjs';

const WAITING = 'Waiting for the visual';
const NEVER_BUILT = '000000';   // the code of a description no visual was made from
const TITLE = /^\*\*[^*\n]+\*\*$/, IMAGE = /^!\[[^\]\n]*\]\([^)\n]*\)$/, THEN = /(?:^|\n)[ \t]*Then:[ \t]*(?:cut|fade|fly)[ \t]*$/i;

/**
 * Every step in a story's source, in order: { start, open, close, end, title, words, show }. start and end are the
 * tag's, open and close its content's. words is the { from, to } of what a reader gets, less the title, a slide's image
 * line and a last "Then: fade". show is null or { from, to, code, marker, description, items: [{ line, from, to }],
 * error, of, at, why }: line is where an item's number starts, from and to its text.
 */
export function storySteps(text) {
  const steps = [], TAG = /<MapStep\b/g;
  for (let m; (m = TAG.exec(text)); ) {
    const open = tagEnd(text, m.index);
    if (open < 0) break;
    let at = open, show = null;
    const lead = open + /^\s*/.exec(text.slice(open))[0].length;
    if (/^\{\s*\/\*\s*show\b/.test(text.slice(lead, lead + 60))) {
      show = readShow(text, lead);
      at = show.to;
    }
    const close = text.indexOf('</MapStep>', at);
    if (close < 0) break;
    const end = close + '</MapStep>'.length;
    steps.push({ start: m.index, open, close, end, show, ...wordsOf(text, at, close) });
    TAG.lastIndex = end;
  }
  return steps;
}

function readShow(text, from) {
  let d;
  try { d = parseDescription(text.slice(from)); } catch (e) {
    const stop = text.indexOf('*/}', from);
    return { from, to: stop < 0 ? from : stop + 3, items: [], error: e.message };
  }
  const to = from + d.length, items = [];
  const first = text.indexOf('\n', from) + 1, last = first + text.slice(first, to).search(/\r?\n[ \t]*\*\/\}$/);
  for (let at = first; at <= last; ) {
    const nl = text.indexOf('\n', at), stop = nl < 0 || nl > last ? last : nl, num = /^\d+\. /.exec(text.slice(at, stop));
    if (num || !items.length) items.push({ line: at, from: at + (num ? num[0].length : 0) });
    at = stop + 1;
  }
  items.forEach((it, i) => {
    const stop = items[i + 1]?.line ?? last;
    it.to = Math.max(it.from, it.from + text.slice(it.from, stop).trimEnd().length);
  });
  return { from, to, code: d.code, marker: d.marker, description: d.description, items, error: '', ...(d.marker === 'asked' ? { of: d.of, at: d.at } : d.marker === 'cannot' ? { of: d.of, why: d.why } : {}) };
}

function wordsOf(text, from, close) {
  let title = '';
  for (let first = true; ; first = false) {
    const m = /^(\s*)([^\n]*)/.exec(text.slice(from, close)), line = m[2].trim();
    if (first && TITLE.test(line)) title = line.slice(2, -2);
    else if (!IMAGE.test(line)) break;
    from += m[0].length;
  }
  let to = from + text.slice(from, close).trimEnd().length;
  const then = THEN.exec(text.slice(from, to));
  if (then) to = from + text.slice(from, from + then.index).trimEnd().length;
  if (to > from) from += /^\s*/.exec(text.slice(from, to))[0].length;
  else if (!then) to = close;   // no words yet: the blank room where they go
  else to = from + then.index + (text.slice(from, from + then.index).includes('\n') || text[from] !== '\n' ? 0 : 1);   // up to "Then:", and always off the title's line
  return { title, words: { from, to } };
}

/** What a plain reader of the words sees, for a list: no markers, marks or links' addresses. */
export const brief = (md) => typed(md).replace(/\[\d[^\]\n]*\](?!\()/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

/** Source text as the characters it shows. */
export function typed(t) {
  const named = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };
  return t.replace(/&(?:#(\d{1,7})|(lt|gt|amp|quot|apos|nbsp));/g, (_, n, name) => (name ? named[name] : String.fromCodePoint(Math.min(+n, 0x10ffff))));
}

/** The bracketed numbers in a step's words that look like timing markers and aren't. */
export function oddMarkers(md) {
  return [...new Set([...typed(md).matchAll(/\\?\[(\d[^\]\n]*?)\\?\](?!\()/g)].filter((m) => !/^(?:[1-9]\d?\*?(?:,\s*\d+(?:\.\d+)?\s*s)?|[1-9]\d?\.[1-9]\d?)$/.test(m[1])).map((m) => `[${m[1]}]`))];
}

/** The timing markers that don't count up through a step's words, each as what's wrong with it. */
export function outOfOrder(md) {
  const out = [];
  let last = 1, seen = new Set();
  for (const m of typed(md).matchAll(/\\?\[([1-9]\d?)(?:\.([1-9]\d?))?\*?(?:,\s*\d+(?:\.\d+)?\s*s)?\\?\](?!\()/g)) {
    const name = m[2] ? `${m[1]}.${m[2]}` : m[1], at = Number(m[1]) + Number(m[2] ?? 0) / 100;
    if (seen.has(name)) out.push(`[${name}] is used twice`);
    else if (at < last) out.push(`[${name}] is out of order`);
    seen.add(name);
    last = Math.max(last, at);
  }
  return [...new Set(out)];
}

/** The changes that put a first, empty description on a step. */
export const describe = (step) => [{ from: step.open, to: step.open, insert: `\n\n{/* show ${NEVER_BUILT}\n1. \n*/}` }];
/** The changes that take a step's description out again, with the blank lines before it. */
export const undescribe = (step) => [{ from: step.open, to: step.show.to, insert: '' }];

/** The changes that add an item after a description's last. */
export function addItem(show) {
  const last = show.items[show.items.length - 1];
  return [{ from: last.to, to: last.to, insert: `\n${show.items.length + 1}. ` }];
}

/** The changes that delete item i of a description and number the rest again. */
export function dropItem(show, i, text) {
  const it = show.items[i], next = show.items[i + 1], out = [];
  if (next) out.push({ from: it.line, to: next.line, insert: '' });
  else out.push({ from: show.items[i - 1].to, to: it.to, insert: '' });
  show.items.slice(i + 1).forEach((o, k) => {
    const n = /^\d+/.exec(text.slice(o.line, o.from));
    if (n) out.push({ from: o.line, to: o.line + n[0].length, insert: String(i + k + 1) });
  });
  return out;
}

// What parts step i from the one after it, or before it.
function gapAt(text, steps, i) {
  const gap = steps[i + 1] ? text.slice(steps[i].end, steps[i + 1].start) : i > 0 ? text.slice(steps[i - 1].end, steps[i].start) : '\n';
  return gap.trim() ? '\n' : gap || '\n';
}

/** The changes that add a step after step i, on the map step i leaves: `state` is that map's. */
export function addStep(text, steps, i, state) {
  const at = steps[i].end;
  return [{ from: at, to: at, insert: `${gapAt(text, steps, i)}<MapStep state={${JSON.stringify(state)}}>\n\n{/* show ${NEVER_BUILT}\n1. \n*/}\n\n\n\n</MapStep>` }];
}

/** The changes that delete step i, with the space that parts it from the next. */
export function dropStep(text, steps, i) {
  const s = steps[i], next = steps[i + 1], prev = steps[i - 1];
  if (next && !text.slice(s.end, next.start).trim()) return [{ from: s.start, to: next.start, insert: '' }];
  if (prev && !text.slice(prev.end, s.start).trim()) return [{ from: prev.end, to: s.end, insert: '' }];
  return [{ from: s.start, to: s.end, insert: '' }];
}

/** The changes that swap step i and the one after it. */
export function swapSteps(text, steps, i) {
  const a = steps[i], b = steps[i + 1];
  return [{ from: a.start, to: a.end, insert: text.slice(b.start, b.end) }, { from: b.start, to: b.end, insert: text.slice(a.start, a.end) }];
}

/** Whether a step has nothing a person wrote: no words, title or slide, and an empty description. */
const isBlank = (text, s) => !s.title && !text.slice(s.show ? s.show.to : s.open, s.close).trim() && !!s.show && !s.show.error && descriptionItems(s.show.description).every((t) => !t.trim());

/**
 * How a step's visual stands with its description: { text, note, act }. act is what the writer can do: 'ask' for the
 * visual to be made from the words as they are now, 'keep' a draft whose visual is already made from it, or ''.
 * Whoever makes it (scripts/story-visuals.mjs) reads the ask from the comment and answers there.
 */
export function visualState(show, now = new Date()) {
  if (!show || show.error || !descriptionItems(show.description).some((t) => t.trim())) return { text: '', note: '', act: '' };
  const code = hashDescription(show.description), made = show.code === code;
  if (show.marker === 'draft') return { text: 'Draft, not your words', note: '', act: made ? 'keep' : 'ask' };
  if (made) return { text: 'Visual is current', note: '', act: '' };
  if (show.marker === 'asked' && show.of === code) return { text: WAITING, note: `Asked ${when(show.at, now)}. You can close this and keep writing.`, act: '' };
  if (show.marker === 'cannot' && show.of === code) return { text: 'Couldn’t make this visual', note: `${show.why.replace(/\.$/, '')}. Change the words to try again.`, act: '' };
  return { text: show.code === NEVER_BUILT ? 'Visual not made yet' : 'Visual is out of date', note: '', act: 'ask' };
}
export const visual = (show) => visualState(show).text;
function when(at, now) {
  const d = new Date(at), time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
}

// The change to a description comment's first line that gives it this marker, and nothing else.
function remark(text, show, marker) {
  const head = (s) => s.slice(0, s.indexOf('\n')).trimEnd(), old = head(text.slice(show.from, show.to));
  return [{ from: show.from, to: show.from + old.length, insert: head(serializeDescription({ code: show.code, description: '', ...marker })) }];
}
/** The changes that ask for a step's visual, made from its description as it is now. */
export const askFor = (text, show, now = new Date()) => remark(text, show, { marker: 'asked', of: hashDescription(show.description), at: `${now.toISOString().slice(0, 16)}Z` });
/** The changes that make a draft description the writer's own. */
export const keepDraft = (text, show) => remark(text, show, { marker: null });

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const button = (cls, text, on, label) => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); on(); });
  return b;
};

/**
 * Put editing on a story. o:
 *   box      the story's element; list, the column its panels are in, each paragraph in one with its step in data-step
 *   source   the board's hold on the tag's text
 *   go       (panel index, clear) scrolls the story there; clear: on a phone, above the board's buttons at its foot
 *   top      () => where the top of what's on screen is
 *   name     the story's; host, the board's element it is drawn in
 *   endState (step, text) => the map state a step ends on
 *   pictures { want(step, text) => { url } or { state }, open(element, onPicture) => step-pictures.mjs's }, for the list
 * Returns { stop }.
 */
export function storyEditor(o) {
  const { box, source } = o, off = [];
  const panels = [...o.list.querySelectorAll('.fl-panel')].map((p) => ({ el: p, step: Number(p.querySelector('[data-step]')?.dataset.step ?? 0) }));
  const steps = () => storySteps(source.text());
  let cur = null;   // the step open for editing: { anchor, fresh, had, fields, ... }
  let gone = false, peers = 1;
  const path = location.pathname;   // the doc's own address, which the page may have left by the time the story is taken down
  // How many stories on this map the page has had, so a step held for one isn't given to another (held-step.mjs).
  const count = () => { peers = Math.max(peers, document.querySelectorAll(`.ms-flow[data-story="${o.name}"]`).length); };

  const dock = el('div', 'se-dock'), sheet = el('div', 'se-sheet'), menu = el('div', 'se-menu'), lister = button('se-pill', 'Manage steps', () => manage());
  menu.append(button('se-pill', 'Add a step', () => add()), lister);
  sheet.hidden = true;
  sheet.setAttribute('role', 'group');
  dock.append(menu, sheet);
  box.prepend(dock);

  // An Edit button on every text box, off the panel's own layout. The boxes drawn keep their steps while the text moves on.
  const drawn = steps().map((s) => source.range(s.start + 1, s.start + 8));
  const stepNow = (p) => { const i = drawn[p.step] ? indexOf(drawn[p.step]) : -1; return i < 0 ? p.step : i; };
  for (const p of panels) {
    const b = button('se-edit', 'Edit', () => begin(stepNow(p), false, p.el), `Edit step ${p.step + 1}`);
    p.el.classList.add('se-panel');
    p.el.append(b);
  }
  // The two buttons sit left of Skip to End, however wide the page's font makes it.
  const exit = box.querySelector('.fl-exit');
  const allowed = () => { box.classList.toggle('se-can', source.canWrite); if (exit?.offsetWidth) menu.style.right = `${exit.offsetWidth + (box.classList.contains('fl-narrow') ? 12 : 20)}px`; };
  allowed();
  const beat = setInterval(() => { count(); allowed(); saved(); claim(); }, 500);
  off.push(() => clearInterval(beat));

  // ---- One step
  // A step is followed by its tag's own name, so steps added, moved or deleted around it don't lose it.
  const anchorOf = (s) => source.range(s.start + 1, s.start + 8);
  const indexOf = (a, list = steps()) => (a.text() === 'MapStep' ? list.findIndex((s) => s.start === a.from - 1) : -1);

  // from: the text box whose Edit was tapped.
  function begin(i, fresh = false, from = null) {
    if (gone || !source.canWrite) return;
    if (cur) leave();
    count();
    const list = steps(), s = list[i];
    if (!s) return;
    source.setEditing(true);
    if (box.getBoundingClientRect().top > o.top() + 1) near(i);   // the story fills the screen, so the editor is on it
    lost = null;
    cur = { opened: source.text().slice(s.start, s.end), anchor: anchorOf(s), fresh, title: s.title, tag: source.text().slice(s.start, s.open), draft: s.show?.marker === 'draft' ? s.show.description : null, shows: [], words: null, sig: '' };
    box.classList.add('se-on');
    const tapped = from?.querySelector('[data-step]')?.textContent ?? '';
    const st = el('div', 'se-st'), n = el('b', 'se-n'), save = el('span', 'se-save');
    save.setAttribute('role', 'status');
    st.append(n, save);
    const undo = button('se-btn', 'Undo', () => source.undo()), done = button('se-btn se-primary', 'Done', () => finish());
    undo.addEventListener('mousedown', (e) => e.preventDefault());   // the cursor stays in the words
    const bar = el('div', 'se-bar'), slot = el('div', 'se-slot');
    bar.append(st, undo, done);
    const why = el('p', 'se-why');
    why.setAttribute('role', 'alert');
    const show = el('div', 'se-shows'), words = el('div', 'se-words'), note = el('p', 'se-note'), after = el('div', 'se-after');
    note.setAttribute('role', 'status');
    const wl = el('div', 'se-label', 'Text to show'), dark = el('div', 'se-dark');
    words.append(wl, dark);
    after.append(button('se-btn', 'Add a step', () => add()), button('se-btn', 'Manage steps', () => manage()));
    sheet.replaceChildren(bar, slot, why, show, words, note, el('p', 'se-timing', 'Start a paragraph with [2], then [3], to make it a new box. Use [1.5] to bring one in sooner.'), after);
    Object.assign(cur, { slot, n, save, why, show, note, dark, done });
    sheet.hidden = false;
    sheet.scrollTop = 0;
    drawShow(s);
    cur.words = field(dark, s.words, { placeholder: 'Type the text', menuIn: slot });
    paint();
    sheet.style.setProperty('--se-bar', `${bar.offsetHeight}px`);
    // A tap on a box opens at that box's words. Any other way in starts at the first of the words, or on a phone, whose
    // half screen can't show it all, at the top, with the first of the words in view.
    if (from && atWords(tapped)) return;
    if (!box.classList.contains('fl-narrow')) { if (!atWords('')) focusShow(0); return; }
    focusShow(0);
    const { end } = room(), first = dark.getBoundingClientRect().top + 40;
    if (first > end) sheet.scrollTop += first - end;
  }

  // What of the editor shows between its bar and, on a phone, the menu at its foot.
  function room() {
    const top = cur.slot.previousElementSibling.getBoundingClientRect().bottom, at = cur.slot.getBoundingClientRect(), foot = sheet.getBoundingClientRect().bottom;
    return { top, end: at.top > top + 1 ? Math.min(at.top, foot) : foot };
  }

  // The cursor to where these words start in the text, in view.
  function atWords(words) {
    const field = cur.dark.querySelector('[contenteditable]'), want = words.replace(/\s+/g, '');
    if (!field) return false;
    const at = [], walk = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    let all = '';
    for (let t; (t = walk.nextNode()); ) [...t.data].reduce((k, ch) => { if (/\S/.test(ch)) for (let j = 0; j < ch.length; j++) { all += ch[j]; at.push([t, k + j]); } return k + ch.length; }, 0);
    // as much of them as the field shows the same way, or else the start of the text
    const len = [60, 30, 12].find((n) => want && all.includes(want.slice(0, n))), found = at[len ? all.indexOf(want.slice(0, len)) : 0];
    if (!found) { if (!at.length) field.focus({ preventScroll: true }); return !at.length; }
    select(field, found);
    const line = document.createRange();
    line.setStart(...found);
    line.setEnd(found[0], found[1] + 1);
    // From "Text to show" down where that has the words' first lines in view, else from the words.
    const { top, end } = room(), r = line.getBoundingClientRect(), label = cur.dark.previousElementSibling.getBoundingClientRect().top;
    if (r.bottom <= end && label >= top) return true;
    sheet.scrollTop += r.top - (label - top) + 100 < end ? label - top : r.top - top - 10;
    return true;
  }

  // A phone's keyboard covers the foot of the page without changing its height.
  const seen = window.visualViewport;
  function keys() { box.style.setProperty('--se-keys', `${seen ? Math.max(0, Math.round(innerHeight - seen.height - seen.offsetTop)) : 0}px`); }
  if (seen) for (const k of ['resize', 'scroll']) { seen.addEventListener(k, keys); off.push(() => seen.removeEventListener(k, keys)); }

  // One of the board's editors, or why it can't take this text.
  function field(host, at, opts) {
    const range = source.range(at.from, at.to);
    try { const f = source.richText(host, range, opts); f.sfRange = range; return f; } catch (e) {
      host.replaceChildren(el('p', 'se-refused', `Can’t be edited here. ${e?.message ?? e}`));
      return null;
    }
  }

  // "What to show": a field for each numbered item, or for a step with no description an empty one that writes the
  // comment on the first letter, so looking at a step changes nothing.
  function drawShow(s) {
    cur.shows.forEach((f) => f?.destroy());
    cur.shows = [];
    cur.sig = signature(s);
    const many = s.show && s.show.items.length > 1, parts = [];
    if (s.show?.error) parts.push(el('div', 'se-label', 'What to show'), el('p', 'se-refused', `Can’t be edited here. ${s.show.error}`));
    else if (!s.show) {
      const t = el('textarea', 'se-first');
      t.rows = 1;
      t.placeholder = 'Describe the map';
      t.setAttribute('aria-label', 'What to show');
      const start = () => { const v = t.value; if (v) first(v); };
      t.addEventListener('input', (e) => { if (!e.isComposing) start(); });
      t.addEventListener('compositionend', start);
      parts.push(el('div', 'se-label', 'What to show'), t);
    } else {
      s.show.items.forEach((it, i) => {
        const head = el('div', 'se-label', many ? `What to show ${i + 1}` : 'What to show'), host = el('div', 'se-light');
        if (i === s.show.items.length - 1) head.append(button('se-link', 'Add another', () => change(addItem(now().show), now().show.items.length)));
        if (many) head.append(button('se-x', '×', () => change(dropItem(now().show, i, source.text()), Math.max(0, i - 1)), `Delete what to show ${i + 1}`));
        parts.push(head, host);
        cur.shows.push(field(host, it, { placeholder: 'Describe the map', inComment: true, menuIn: cur.slot }));
      });
      const line = el('div', 'se-line'), state = el('div', 'se-state');
      cur.chip = el('span', 'se-chip');
      cur.act = button('se-btn se-act', '', () => {
        const show = now().show;
        if (!write(visualState(show).act === 'keep' ? keepDraft(source.text(), show) : askFor(source.text(), show))) return;
        paint();
        cur.done.focus({ preventScroll: true });   // the button is gone
      });
      cur.stateNote = el('p', 'se-told');
      state.setAttribute('role', 'status');
      state.append(cur.chip, cur.stateNote);
      line.append(state, cur.act);
      parts.push(line);
    }
    cur.show.replaceChildren(...parts);
  }
  const signature = (s) => (!s.show ? 'none' : s.show.error ? `error ${s.show.error}` : `items ${s.show.items.length}`);
  const now = () => steps()[indexOf(cur.anchor)];

  function focusShow(i, end) {
    const p = cur.shows[i] && cur.show.querySelectorAll('.se-light')[i]?.querySelector('[contenteditable]');
    if (!p) { cur.show.querySelector('textarea')?.focus({ preventScroll: true }); return; }
    p.focus({ preventScroll: true });   // at once: the editor's own focus() waits a frame, and a key typed in it is lost
    if (!end) return;
    const sel = getSelection();
    sel.selectAllChildren(p);
    sel.collapseToEnd();
  }

  function first(text) {
    if (!write(describe(now()), { typing: true })) return;
    drawShow(now());
    focusShow(0);
    // Typed into the board's editor as if by hand, so it stores the letters its own way.
    if (!document.execCommand('insertText', false, text)) {
      const it = now().show.items[0];
      write([{ from: it.from, to: it.to, insert: text.trim().replace(/\*(\\*)\//g, '*$1\\/').replace(/\n+(?=[^\n])/g, '\n   ') }], { typing: true });
    }
    paint();
  }

  // Changes to the description's items, then the cursor in item i.
  function change(changes, i) {
    if (!write(changes)) return;
    drawShow(now());
    paint();
    focusShow(i, true);
  }

  function write(changes, opts) {
    const r = source.edit(changes, opts);
    say(r.ok ? '' : `Not saved: ${r.error}`);
    return r.ok;
  }
  function say(t) { if (cur) cur.why.textContent = t; if (dialog) dialog.querySelector('.se-why').textContent = t; }

  function saved() {
    if (!cur) return;
    if (source.canWrite && source.saved()) { const s = now(); if (s) cur.saved = source.text().slice(s.start, s.end); }
    const t = !source.canWrite ? 'This page can only read' : source.saved() ? 'Saved' : 'Not saved yet';
    if (cur.save.textContent !== t) { cur.save.textContent = t; cur.save.classList.toggle('se-unsaved', t !== 'Saved'); }
  }

  // The bar, the chip and the writer's note, from the text as it is.
  function paint() {
    const list = steps(), i = indexOf(cur.anchor, list), s = list[i];
    if (!s) return;
    cur.at = i;
    cur.told = s.show?.description ?? null;
    cur.text = source.text();
    cur.mine = cur.text.slice(s.start, s.end);
    cur.saved ??= cur.mine;
    cur.fields = fieldsOf(sheet).map((f) => flat(f).text);
    cur.n.textContent = `Step ${i + 1} of ${list.length}`;
    if (cur.chip?.isConnected) {
      const mine = s.show?.marker === 'draft' && s.show.description !== cur.draft;   // a draft they have changed: leave() takes the mark off
      const v = visualState(mine ? { ...s.show, marker: null } : s.show), fresh = v.text === 'Visual is current' && cur.text.slice(s.start, s.open) !== cur.tag;
      const put = (e, t) => { if (e.textContent !== t) e.textContent = t; e.hidden = !t; };   // written only when it changes, as it is read out
      put(cur.chip, fresh ? 'New visual ready' : v.text);   // the map on the screen is still the old one
      cur.chip.classList.toggle('se-ok', v.text === 'Visual is current');
      cur.chip.classList.toggle('se-wait', v.text === WAITING);
      put(cur.stateNote, fresh ? 'Tap Done to see it.' : v.note);
      put(cur.act, v.act === 'keep' ? 'Keep as written' : v.act ? 'Update visual' : '');
    }
    const text = source.text().slice(s.words.from, s.words.to), odd = oddMarkers(text), notes = [];
    if (odd.length) notes.push(`${odd.join(', ')} ${odd.length > 1 ? 'aren’t markers' : 'isn’t a marker'}`);
    notes.push(...outOfOrder(text));
    if (s.title && !cur.title) notes.push('Readers don’t see a first line that is all bold');
    cur.note.textContent = notes.join('. ');
    saved();
  }

  // Every change, a person's here or elsewhere. The board's fields follow their own words.
  off.push(source.on((_, by) => queueMicrotask(() => {
    if (gone || !cur) return;
    const list = steps(), s = list[indexOf(cur.anchor, list)];
    // Deleted, or its place lost, or its fields aren't all of it any more: opened again from here.
    if (by !== 'here' && (!s || signature(s) !== cur.sig || !whole(s))) { track(); const held = keep(), { tag } = cur; shut(); reopen(held); if (cur) { cur.tag = tag; paint(); } return; }   // the map on the screen is still the one it had
    if (!s) { shut(); say(''); finish(); return; }   // deleted, by an undo
    if (by !== 'here' && cur.draft !== null && cur.told === cur.draft && s.show?.marker === 'draft') cur.draft = s.show.description;   // somebody else's draft, still unread
    if (signature(s) !== cur.sig) {
      const here = cur.show.contains(document.activeElement);
      drawShow(s);
      if (here) focusShow(Math.max(0, cur.shows.length - 1), true);
    }
    paint();
  })));

  // Whether every field still has its place, and nothing was put in just outside the one with the words.
  function whole(s) {
    if ([...cur.shows, cur.words].some((f) => f?.sfRange.gone)) return false;
    const { from, to } = cur.words?.sfRange ?? s.words, text = source.text();
    return !text.slice(s.words.from, from).trim() && !text.slice(to, s.words.to).trim();
  }

  function shut() {
    if (!cur) return;
    cur.shows.forEach((f) => f?.destroy());
    cur.words?.destroy();
    cur = null;
    sheet.hidden = true;
    sheet.replaceChildren();
    box.classList.remove('se-on');
  }

  // Close the step, leaving nothing behind that nobody wrote. Returns its index.
  function leave() {
    if (!cur) return -1;
    const list = steps(), i = indexOf(cur.anchor, list), s = list[i], text = source.text();
    if (s && source.canWrite) {
      const items = s.show && !s.show.error ? descriptionItems(s.show.description) : [];
      if (cur.fresh && isBlank(text, s)) write(dropStep(text, list, i));
      else if (s.show && !s.show.error && items.every((t) => !t.trim())) write(undescribe(s));
      else if (cur.draft !== null && s.show?.marker === 'draft' && s.show.description !== cur.draft) {
        const [word] = /[ \t]+draft(?=[ \t]*\r?\n)/.exec(text.slice(s.show.from)), at = text.indexOf(word, s.show.from);   // their words now
        write([{ from: at, to: at + word.length, insert: '' }]);
      }
    }
    shut();
    return i;
  }

  function finish() {
    if (lost) { unlose(); return; }
    const i = leave();
    settle(i);
  }

  // Let the board draw the story again, with the page and the keyboard where the writer left them, or at the step they
  // just added, whose box isn't there until then.
  let added = null;
  function settle(i) {
    const at = added ? indexOf(added) : -1;
    added = null;
    source.setEditing(false, { step: at < 0 ? i : at, show: at >= 0, top: Math.round(box.getBoundingClientRect().top) });
    rested(i);
  }
  function rested(i) { (panels.find((p) => stepNow(p) === i)?.el.querySelector('.se-edit') ?? lister).focus({ preventScroll: true }); }

  // To a step's first box, or its last, or with no words of its own the box before it.
  function near(i, end, clear) {
    const its = panels.map((p, k) => [stepNow(p), k]), own = its.filter(([s]) => s === i), at = own.length ? own[end ? own.length - 1 : 0] : its.filter(([s]) => s < i).pop();
    o.go(at ? at[1] : 0, clear);
  }
  // The step whose box is nearest the top of the screen.
  function onScreen() {
    const top = o.top(), seen = panels.map((p) => ({ p, r: p.el.getBoundingClientRect() })).sort((a, b) => Math.abs(a.r.top - top) - Math.abs(b.r.top - top))[0];
    return seen ? stepNow(seen.p) : -1;
  }

  // A new step follows the one open, or the one on screen; from the list, it goes last.
  function add() {
    if (gone || !source.canWrite) return;
    source.setEditing(true);
    let i = dialog ? steps().length - 1 : Math.max(0, onScreen());
    if (cur) { const open = cur.anchor; i = leave(); if (indexOf(open) < 0) i--; }   // a new step left blank is gone
    const all = steps(), r = source.edit(addStep(source.text(), all, i, o.endState(all[i], source.text())));
    if (!r.ok) { if (!dialog) begin(i); say(`Not saved: ${r.error}`); return; }
    close();
    near(i, true);   // its map starts as the one before it ends
    begin(i + 1, true);
    added = cur?.anchor ?? null;
  }

  // ---- A step whose place was lost, when the file changed on disk or somebody else changed the story (held-step.mjs)
  let lost = null;   // the step whose words are on the screen because it isn't in the story any more

  // The open step as it stands, to open it again from.
  function keep() {
    const { text, at, opened, saved: safe, mine, fresh, draft, title, fields, field = -1, cursor = null, inList, y = NaN, rolled, warned } = cur;
    return { name: o.name, host: o.host, peers, text, at, opened, saved: safe, mine, fresh, draft, title, fields, field, cursor, inList, y: y + rolled - sheet.scrollTop, warned, added: !!added, scroll: sheet.scrollTop, live: fieldsOf(sheet).map((f) => f.value) };
  }
  const track = () => {
    if (!cur) return;
    const fields = fieldsOf(sheet), on = fields.indexOf(document.activeElement), k = on < 0 ? cur.field ?? -1 : on, at = fields[k] && cursorIn(fields[k]);
    if (!at) return;
    cur.fields[k] = flat(fields[k]).text;   // with the empty paragraphs, which the story's text doesn't have
    Object.assign(cur, { field: k, cursor: at });
    if (on >= 0) Object.assign(cur, { inList: nested(fields[k]), y: (cursorLine()?.top ?? NaN) - sheet.getBoundingClientRect().top, rolled: sheet.scrollTop });
  };
  document.addEventListener('selectionchange', track);
  off.push(() => document.removeEventListener('selectionchange', track));

  // Open a held step again where it was, with what was typed meanwhile; or, where its place or some of its words aren't
  // certain, say so and keep the words on the screen.
  function reopen(held) {
    const text = source.text(), list = steps(), i = findStep(held, text);
    if (i < 0) { lose(held); return; }
    const found = text.slice(list[i].start, list[i].end);
    let gap = missing(held, found);
    if (gap?.again) gap = source.edit([{ from: list[i].start, to: list[i].end, insert: held.mine }]).ok ? null : missing({ ...held, saved: '' }, found);
    begin(i, held.fresh);
    if (!cur) { lose(held); return; }
    if (held.added) added = cur.anchor;
    Object.assign(cur, { opened: held.opened, title: held.title });
    // A draft the writer had changed is theirs; one they hadn't is whatever the file's is now.
    const had = storySteps(held.mine)[0]?.show?.description;
    if (held.draft !== null && had !== held.draft && now().show?.description === had) cur.draft = held.draft;
    if (i !== held.at) near(i);
    const fields = fieldsOf(sheet), k = held.field, typedTo = held.typed ?? held.fields.map((t) => ({ before: t, after: t, cursor: null }));
    // Which field each was: the last is the text, however many descriptions come before it now.
    const last = held.fields.length - 1, was = held.fields.slice(0, last), is = fields.slice(0, -1).map((f) => flat(f).text), to = pair(was, is);
    const fieldAt = (n) => (n === last ? fields.at(-1) : fields[to[n] >= 0 ? to[n] : was.length === is.length ? n : -1]);
    const lines = typedTo.map((t, n) => (n !== k && t.before !== t.after ? put(fieldAt(n), t) : { lost: '' }));
    const here = k >= 0 && typedTo[k] ? put(fieldAt(k), { ...typedTo[k], cursor: typedTo[k].cursor ?? held.cursor, inList: typedTo[k].cursor ? typedTo[k].inList : held.inList }) : { lost: '' };
    if (k >= 0 && !fieldAt(k)) putCursor(fields.at(-1), 0);
    // Lost words are what a field showed, so they are put as the text would have them, each kind for its own box.
    const adrift = (text) => [...lines.map((t, n) => [t.lost, n]), [here.lost, k]].filter(([t, n]) => t.trim() && (n === last) === text).map(([t]) => asSource(t, !text));
    // The words the cursor is in stay where they were on the screen, whatever came in above them.
    sheet.scrollTop = held.scroll;
    const line = cursorLine();
    if (k >= 0 && line && Number.isFinite(held.y)) sheet.scrollTop += line.top - sheet.getBoundingClientRect().top - held.y;
    const words = [...(gap?.words ?? []), ...adrift(true)], shows = [...(gap?.shows ?? []), ...adrift(false)];
    if (words.length || shows.length) warn({ words, shows });
    else if (held.warned) warn(held.warned);
    else if (here.unsure) say('The words your cursor was in changed on disk. Check where it is before you type.');
    else if (found !== held.mine && !gap) say('This step also changed on disk. Your words are still here.');
    onScreenNow(i);
  }
  // The open editor all on the screen, now and once the doc has settled around the story drawn again.
  function onScreenNow(i) {
    const look = () => { if (gone || (!cur && !lost)) return; const r = sheet.getBoundingClientRect(); if (r.top < o.top() - 1 || r.bottom > innerHeight + 1) near(i); };
    look();
    for (const ms of [60, 400]) setTimeout(look, ms);
  }
  function put(field, t) {
    if (!field) return { lost: hunkOf(t), unsure: true };
    if (field.localName !== 'textarea') return retypeInto(field, t);
    field.focus({ preventScroll: true });
    if (t.after !== t.before) { field.value = t.after; field.dispatchEvent(new Event('input', { bubbles: true })); } else if (t.cursor) putCursor(field, ...t.cursor);
    return { lost: '' };
  }
  const hunkOf = (t) => (t.after === t.before ? '' : t.after);

  // Words of the writer's that the step doesn't have any more, over the open step.
  function warn(words) {
    cur.warned = words;
    const all = [...words.shows, ...words.words].map(typed).join('\n\n'), at = cur;
    const told = lostBox('This step changed on disk while you were writing, and these words of yours aren’t in it:', all, [
      ['Add them at the end', () => {
        for (const t of words.shows) { if (!now().show) write(describe(now())); const s = now().show, blank = s.items.length === 1 && !source.text().slice(s.items[0].from, s.items[0].to).trim(); if (!blank) write(addItem(s)); const it = now().show.items.at(-1); write([{ from: it.from, to: it.to, insert: t }]); }
        const s = now(), had = source.text().slice(s.words.from, s.words.to).trim();
        if (words.words.length && write([{ from: had ? s.words.to : s.words.from, to: s.words.to, insert: `\n\n${words.words.join('\n\n')}${had ? '' : '\n\n'}` }]) && !had) rewords();
        at.warned = null;
        told.remove();
      }],
      ['Dismiss', () => { at.warned = null; told.remove(); }],
    ]);
    sheet.querySelector('.se-why').after(told);
    sheet.scrollTop = 0;
  }
  function rewords() { cur.words?.destroy(); cur.words = field(cur.dark, now().words, { placeholder: 'Type the text', menuIn: cur.slot }); paint(); }

  // The whole step, when it isn't in the story or it can't be told which one it is.
  function lose(held) {
    lost = held;
    source.setEditing(true);
    box.classList.add('se-on');
    const bar = el('div', 'se-bar'), why = el('p', 'se-why');
    why.setAttribute('role', 'alert');
    bar.append(el('b', 'se-st', 'Your step isn’t here any more'));
    const back = () => {
      const all = steps(), at = Math.min(held.at, all.length), t = source.text();
      if (!all.length) { why.textContent = 'There’s no step left to put it beside. Copy the words instead.'; return; }
      const r = source.edit([at ? { from: all[at - 1].end, to: all[at - 1].end, insert: `\n${held.mine}` } : { from: all[0].start, to: all[0].start, insert: `${held.mine}\n` }]);
      if (!r.ok) { why.textContent = `Not saved: ${r.error}`; return; }
      const text = source.text(), made = storySteps(text).findIndex((s) => s.start === (at ? all[at - 1].end + 1 : all[0].start));
      sheet.replaceChildren();
      reopen({ ...held, text, at: made, opened: held.mine, saved: held.mine, added: false });
    };
    sheet.replaceChildren(bar, why, lostBox('The story changed on disk while you had this step open. It was deleted, or changed too much to tell which one it is. These are your words:', heldWords(held), [['Put the step back', back], ['Close', () => unlose()]]));
    sheet.hidden = false;
    sheet.scrollTop = 0;
    onScreenNow(held.at);
    sheet.querySelector('.se-btn').focus({ preventScroll: true });
  }
  function unlose() {
    const { at } = lost;
    lost = null;
    sheet.hidden = true;
    sheet.replaceChildren();
    box.classList.remove('se-on');
    settle(Math.min(at, steps().length - 1));
  }

  // The step the last drawing held for this one, once this page may write.
  function claim() {
    const held = source.canWrite && !cur && !lost ? takeStep(o.name, o.host, source.text()) : null;
    if (held && held !== 'wait') { if (held.lost) lose(held); else if (held.list) manage(); else reopen(held); }
    return held;
  }

  // ---- Every step, to open, move or delete
  let dialog = null;
  function manage() {
    if (gone || dialog || !source.canWrite) return;
    const back = cur ? leave() : -1;
    count();
    source.setEditing(true);
    dialog = el('dialog', 'se-dialog');
    const end = dialog.end = () => { if (!dialog) return; close(); if (!cur) settle(back); };   // at once: the dialog's own close event comes later
    dialog.setAttribute('aria-label', 'Manage steps');
    dialog.tabIndex = -1;
    const head = el('div', 'se-bar'), why = el('p', 'se-why'), list = el('ol', 'se-list'), foot = el('div', 'se-after');
    why.setAttribute('role', 'alert');
    const undo = button('se-btn', 'Undo', () => source.undo());
    head.append(el('b', 'se-st', 'Manage steps'), undo, button('se-btn se-primary', 'Done', end));
    foot.append(button('se-btn', 'Add a step', () => add()));
    dialog.append(head, why, list, foot);
    dialog.addEventListener('close', end);
    dialog.addEventListener('click', (e) => { if (e.target === dialog) end(); });
    box.append(dialog);
    const drop = source.on(() => queueMicrotask(() => { if (dialog) drawList(); }));
    dialog.showModal();   // first, as the pictures' map draws only on the screen
    dialog.pics = o.pictures?.open(dialog, () => { if (dialog) drawPictures(); });
    dialog.stopList = () => { drop(); dialog?.pics?.stop(); };
    drawList();
    dialog.focus({ preventScroll: true });
  }
  function close() { const d = dialog; if (!d) return; d.stopList(); dialog = null; if (d.open) d.close(); d.remove(); }
  function drawList(focus) {
    const had = document.activeElement?.closest?.('.se-list > li');
    if (!focus && had) focus = [[...had.parentElement.children].indexOf(had), document.activeElement.dataset.k];
    const all = steps(), text = source.text(), list = dialog.querySelector('.se-list');
    list.replaceChildren(...all.map((s, i) => {
      const li = el('li'), words = brief(text.slice(s.words.from, s.words.to)), shows = s.show && !s.show.error ? descriptionItems(s.show.description).map(brief).filter(Boolean).join(' ') : '';
      const go = button('se-go', '', () => { close(); added = null; near(i); begin(i); }, `Edit step ${i + 1}`);
      const state = visual(s.show), chip = state && state !== 'Visual is current' ? el('i', `se-chip${state === WAITING ? ' se-wait' : ''}`, s.show.marker === 'draft' ? 'What to show is a draft' : state) : '';   // beside the text, which isn't
      go.append(el('b', '', `Step ${i + 1}`), el('span', '', words || shows || 'No text yet'), chip);
      const move = (d) => { if (write(swapSteps(source.text(), steps(), d < 0 ? i - 1 : i))) drawList([i + d, d < 0 ? 'up' : 'down']); };
      const up = button('se-ib', '↑', () => move(-1), `Move step ${i + 1} up`), down = button('se-ib', '↓', () => move(1), `Move step ${i + 1} down`), del = button('se-ib', '×', () => { if (write(dropStep(source.text(), steps(), i))) drawList([Math.min(i, all.length - 2), 'del']); }, `Delete step ${i + 1}`);
      up.disabled = !i; down.disabled = i === all.length - 1; del.disabled = all.length < 2;
      up.dataset.k = 'up'; down.dataset.k = 'down'; del.dataset.k = 'del';
      const ends = el('div', 'se-ends');
      ends.append(up, down, del);
      if (dialog.pics) { const pic = el('div', 'se-pic'); pic.sfWant = o.pictures.want(s, text); go.prepend(pic); }
      li.append(go, ends);
      return li;
    }));
    drawPictures();
    if (focus) { const li = list.children[focus[0]], b = li?.querySelector(`[data-k="${focus[1]}"]`); (b && !b.disabled ? b : li?.querySelector('.se-ib:not(:disabled)'))?.focus(); }
  }

  // Each step's picture, as it comes. A map that gives none leaves no room for any.
  function drawPictures() {
    const all = [...dialog.querySelectorAll('.se-pic')], urls = all.map((p) => p.sfWant.url ?? dialog.pics.of(p.sfWant.state));
    dialog.classList.toggle('se-pics', urls.some((u) => u !== null));
    all.forEach((p, i) => {
      p.classList.toggle('se-drawing', urls[i] === '');
      if (!urls[i] || p.firstChild?.src === urls[i]) return;
      const im = el('img');
      im.alt = '';
      im.onerror = () => im.remove();
      im.src = urls[i];
      p.replaceChildren(im);
    });
  }

  // ---- The board's own Edit button, and keys
  off.push(source.onEdit((on) => {
    if (!on) { if (dialog) dialog.end(); else finish(); return; }
    const i = onScreen();
    if (i >= 0) begin(i); else manage();
  }));
  // With nothing open, undo holds the story's redraw until the writer stops pressing it.
  let rest = 0;
  function rewind(verb) {
    const open = cur || dialog || lost;
    if (!open) source.setEditing(true);
    source[verb]();
    if (open) return;
    clearTimeout(rest);
    rest = setTimeout(() => { if (!cur && !dialog && !lost) settle(-1); }, 800);
  }
  off.push(() => clearTimeout(rest));
  const pressed = (e) => {
    if (e.key === 'Escape' && cur && !dialog && !e.isComposing) { e.preventDefault(); e.stopPropagation(); finish(); return; }
    // The fields undo for themselves; anywhere else in the story, the same undo.
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z' && !e.target.closest?.('.se-light, .se-dark, textarea')) {
      e.preventDefault(); e.stopPropagation();
      rewind(e.shiftKey ? 'redo' : 'undo');
    }
  };
  box.addEventListener('keydown', pressed, true);   // before the board's editor, which keeps Escape to itself
  off.push(() => box.removeEventListener('keydown', pressed, true));

  claim();
  if (source.resume?.show) near(source.resume.step, false, true);
  if (source.resume && (document.activeElement === document.body || !document.activeElement)) rested(source.resume.step);

  return { stop() {
    // Taken down with a step open: the board replaced the story, which is what a change to its file on disk does.
    const narrow = box.classList.contains('fl-narrow');
    if (cur) { track(); holdStep(keep(), sheet, EDITOR_CSS, narrow); }   // the browser may not have told the last key's cursor yet
    else if (lost) holdStep({ ...lost, lost: true, name: o.name, host: o.host, peers, live: [], field: -1, scroll: sheet.scrollTop }, sheet, EDITOR_CSS, narrow);
    else if (dialog) holdStep({ name: o.name, host: o.host, peers, text: source.text(), at: -1, list: true, path });
    gone = true; off.forEach((f) => f()); close(); shut(); dock.remove(); } };
}

export const EDITOR_CSS = `${PICTURE_CSS}
.se-dock { position: sticky; top: var(--fl-top, 0px); height: 0; z-index: 12; font: 400 16px/1.45 "Public Sans", system-ui, sans-serif; color: #1f2933; }
.fs-collapsed > .se-dock, .se-dock [hidden] { display: none !important; }
.se-pill, .se-edit { min-height: 44px; padding: 0 16px; border: 1px solid rgba(255,255,255,.2); border-radius: 22px; background: rgba(34,38,44,.86); color: #fff !important; font: 600 16px/1 "Public Sans", system-ui, sans-serif !important; cursor: pointer; }
.se-pill:hover, .se-edit:hover { background: #22262c; }
.se-menu { position: absolute; top: 12px; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.ms-flow:not(.se-can) .se-menu, .ms-flow:not(.se-can) .se-edit, .se-on .se-menu { display: none; }
.se-panel { position: relative; }
.ms-flow .fl-panel > .se-edit { position: absolute; top: -32px; right: 14px; margin: 0 !important; }
.se-on > .fl-list { visibility: hidden; }
.se-on > .fl-list .fl-panel { visibility: hidden !important; }
.se-sheet { position: absolute; top: 10px; left: max(24px, calc(50% - 660px)); box-sizing: border-box; width: 400px; max-height: calc(var(--fl-h, 100dvh) - 78px); overflow: auto; overscroll-behavior: contain; scroll-padding: 114px 0 8px; border: 2px solid #1b64ad; border-radius: 12px; background: #fff; box-shadow: 0 6px 28px rgba(10,15,20,.25); text-align: left; }
/* On a phone, the lower half of the screen, so the graphic shows over it, and above the keyboard. The board's own round
   button sits at the screen's foot, where a laptop's editor stops short of it. */
.fl-narrow > .se-dock > .se-sheet { top: auto; bottom: calc(8px + var(--se-keys, 0px) - var(--fl-h, 100dvh)); left: 8px; width: calc(100% - 16px); max-height: calc(min(var(--fl-h, 100dvh) * .5, var(--fl-h, 100dvh) - var(--se-keys, 0px) - 16px)); display: flex; flex-direction: column; scroll-padding: 66px 0 64px; }
.fl-narrow > .se-dock > .se-sheet > * { flex: none; }
.se-bar { position: sticky; top: 0; z-index: 3; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 8px 8px 14px; background: #fff; border-bottom: 1px solid #d5dae0; }
/* The board's formatting menu, in one row that slides sideways: under the bar, or on a phone at the foot, beside the
   board's own round button. */
.se-slot { position: sticky; top: var(--se-bar, 61px); z-index: 3; box-sizing: border-box; height: 45px; overflow: hidden; background: #fff; border-bottom: 1px solid #d5dae0; }
.se-slot > * > * { box-sizing: border-box; height: 44px; padding: 0 8px !important; flex-wrap: nowrap !important; overflow: auto hidden !important; border: 0 !important; border-radius: 0 !important; scrollbar-width: none; }
.se-slot > * > * > * { flex: none; }
.fl-narrow > .se-dock .se-slot { order: 9; top: auto; bottom: 0; height: 56px; margin-top: auto; padding: 5px 0 5px max(0px, calc(56px - var(--se-keys, 0px))); border-top: 1px solid #d5dae0; border-bottom: 0; }
.se-st { flex: 1; min-width: 0; line-height: 1.25; }
.se-st b { display: block; white-space: nowrap; }
.se-save { display: block; font-size: 13px; color: #57606a; }
.se-save.se-unsaved { color: #6d4a05; font-weight: 600; }
.se-btn { min-height: 44px; padding: 0 14px; border: 1px solid #8a939d; border-radius: 8px; background: #fff; color: #1f2933; font: 600 15px/1 "Public Sans", system-ui, sans-serif; white-space: nowrap; cursor: pointer; }
.se-btn:hover { background: #eaf2fb; }
.se-primary { border-color: #1b64ad; background: #1b64ad; color: #fff; }
.se-primary:hover { background: #16538f; }
.se-why, .se-note, .se-refused { margin: 0 !important; padding: 8px 14px; font-size: 14px !important; line-height: 1.4 !important; color: #6d4a05 !important; overflow-wrap: anywhere; }
.se-why:empty, .se-note:empty { display: none; }
.se-timing { margin: 0 !important; padding: 10px 14px 0; color: #57606a; font-size: 14px !important; line-height: 1.4 !important; }
.se-why { background: #fbf0d9; }
.se-lost { padding: 10px 14px 12px; border-bottom: 1px solid #d5dae0; background: #fbf0d9; }
.se-lost-why { margin: 0 0 8px !important; color: #1f2933; font-size: 15px !important; line-height: 1.4 !important; }
.se-own { max-height: 180px; overflow: auto; padding: 8px 10px; border-radius: 6px; background: #fff; font-size: 15px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
.se-acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.se-bar .se-acts { margin-top: 0; }
.se-held { position: relative; z-index: 60; font: 400 16px/1.45 "Public Sans", system-ui, sans-serif; color: #1f2933; }
.se-held .se-btn:disabled { opacity: .6; cursor: default; }
.se-refused { padding: 0; }
.se-shows { padding: 6px 14px 10px; }
.se-label { display: flex; align-items: center; justify-content: space-between; min-height: 34px; font-size: 15px; font-weight: 600; }
.se-words > .se-label { padding: 0 14px; }
.se-x { width: 44px; min-height: 34px; margin: 0 -10px 0 4px; border: 0; background: none; color: #57606a; font-size: 20px; cursor: pointer; }
.se-light, .se-first { display: block; box-sizing: border-box; width: 100%; min-height: 44px; margin: 0; padding: 9px 11px; border: 1px solid #8a939d; border-radius: 8px; background: #fff; color: #1f2933; font: 400 16px/1.45 "Public Sans", system-ui, sans-serif; resize: none; }
.se-light:focus-within, .se-first:focus { outline: 3px solid #8fc0f2; outline-offset: -1px; }
.se-first::placeholder { color: #57606a; opacity: 1; }
.se-line { display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px; margin-top: 6px; }
.se-line:not(:has(.se-chip:not([hidden]))) { display: none; }
.se-state:not(:has(> :not([hidden]))) { display: none; }
.se-told { margin: 3px 0 0 !important; color: #3d4652; font-size: 14px !important; line-height: 1.4 !important; overflow-wrap: anywhere; }
.se-state:has(.se-told:not([hidden])) { flex: 1 0 100%; }
.se-line .se-act { padding: 0 12px; }
.se-chip { padding: 3px 9px; border-radius: 12px; background: #fbf0d9; color: #6d4a05; font-size: 13px; font-weight: 600; }
.se-chip.se-ok { background: #e4f1ec; color: #1d5c48; }
.se-chip.se-wait { background: #e8ebee; color: #3d4652; }
.se-link { min-height: 44px; margin: -5px 0 -5px auto; padding: 0; border: 0; background: none; color: #1b64ad; font: 600 15px/1 "Public Sans", system-ui, sans-serif; cursor: pointer; }
.se-dark { min-height: 54px; padding: 14px; background: #2e343b; color: #fff; font: 400 17px/1.5 "Public Sans", system-ui, sans-serif; }
.se-dark:focus-within { outline: 3px solid #8fc0f2; outline-offset: -3px; }
.se-dark .se-refused { color: #fbe3b5 !important; }
.se-dark .ProseMirror a { color: #a9d1fb !important; }
.se-dark .ProseMirror code { padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,.16) !important; color: #fff !important; }
.se-dark .cw-rich-status { color: #fbe3b5; }
.se-light .ProseMirror, .se-dark .ProseMirror { font: inherit; color: inherit; outline: none; overflow-wrap: anywhere; }
.se-after { display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 14px 14px; }
.se-dialog { box-sizing: border-box; width: 560px; max-width: calc(100vw - 24px); max-height: calc(100dvh - 24px); padding: 0; border: 1px solid #8a939d; border-radius: 12px; background: #fff; color: #1f2933; font: 400 16px/1.4 "Public Sans", system-ui, sans-serif; text-align: left; }
.se-dialog:focus { outline: none; }
.se-dialog::backdrop { background: rgba(27,31,35,.45); }
.se-dialog .se-bar .se-st { font-size: 18px; }
.se-list { margin: 0 !important; padding: 0 14px !important; list-style: none; }
.se-list > li { display: flex; align-items: center; gap: 2px; margin: 0; padding: 6px 0; border-bottom: 1px solid #d5dae0; }
.se-go { flex: 1; min-width: 0; min-height: 44px; padding: 4px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.se-go b { display: block; font-size: 15px; }
.se-go .se-chip { display: inline-block; margin-top: 3px; font-style: normal; }
.se-ends { flex: none; display: flex; }
.se-pics .se-go { position: relative; min-height: 72px; padding-left: 110px; }
.se-go > .se-pic { position: absolute; left: 4px; top: 4px; }
.se-dialog:not(.se-pics) .se-pic { display: none; }
.fl-narrow .se-pics .se-list > li { flex-wrap: wrap; }
.fl-narrow .se-pics .se-go { flex: 1 0 100%; }
.fl-narrow .se-pics .se-ends { margin-left: auto; }
.se-go span { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: #57606a; font-size: 14px; }
.se-ib { flex: none; width: 44px; height: 44px; border: 0; border-radius: 8px; background: none; color: inherit; font-size: 20px; cursor: pointer; }
.se-go:hover, .se-ib:hover:not(:disabled) { background: #eaf2fb; }
.se-ib:disabled { color: #b3bac2; cursor: default; }
.se-dock button:focus-visible, .se-dialog button:focus-visible, .se-edit:focus-visible { outline: 3px solid #1b64ad; outline-offset: 2px; }
.fl-narrow .se-lost:last-child { padding-bottom: 62px; }
.fl-narrow .se-label { min-height: 26px; }
.fl-narrow .se-shows { padding: 0 14px 2px; }
.fl-narrow .se-x { min-height: 38px; margin-block: -6px; }
.fl-narrow .se-link { margin-block: -9px; }
.fl-narrow .se-line { margin-top: 6px; }
.fl-narrow .se-line .se-act { padding: 0 8px; }
.fl-narrow .se-menu { top: 8px; left: 8px; justify-content: flex-start; gap: 4px; pointer-events: none; }
.fl-narrow .se-menu > .se-pill { padding: 0 8px; font-size: 14px !important; pointer-events: auto; }
`;
