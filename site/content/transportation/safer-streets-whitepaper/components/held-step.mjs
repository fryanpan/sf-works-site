// The step a writer has open, when its place in the story's text is lost. After a change to the file on disk the board
// keeps the story on the screen, and the editor in it goes on; but a field whose own words changed stops, its range gone.
// And where the board can't tell which story the new text is (it was moved or taken out, no longer works, or another story
// changed with it), the whole story is taken down, and may be drawn again some time later. What this file holds is
// carried over either: the step as it was, where the cursor and the scroll were, and, while there is no story, whatever is
// typed meanwhile into a copy of the editor left on the screen. story-editor.mjs opens the step again from it.
//
// Nothing here writes to the story, and nothing guesses: findStep() says -1 where it can't be sure, and missing() names
// the words of the writer's that the new text doesn't have. tests/story-editor-test.mjs covers both.
import { storySteps } from './story-editor.mjs';

const slices = (text) => storySteps(text).map((s) => text.slice(s.start, s.end));
const tokens = (t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
// What a person wrote in a step: its title, descriptions and words, not its tag.
const written = (slice) => { const s = storySteps(slice)[0]; return s ? tokens(slice.slice(s.open, s.close).replace(/\{\/\*\s*show\b[^\n]*/, '')) : new Set(); };
function alike(a, b) {
  const x = written(a), y = written(b);
  if (!x.size || !y.size) return 0;
  return [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size);
}

/**
 * Where a step is in the new text, or -1 where that isn't certain. held: { text, at, opened, saved, mine }, the story's
 * last text and the step's place in it, and the step as it was opened, last saved and last seen.
 */
export function findStep(held, now) {
  const before = slices(held.text), after = slices(now), others = before.filter((_, i) => i !== held.at);
  for (const was of [held.mine, held.saved, held.opened]) {
    const here = after.flatMap((s, i) => (s === was ? [i] : [])), twins = others.filter((s) => s === was).length;
    if (here.length === 1 && !twins) return here[0];
    if (here.length && here.length === twins + 1) return here[before.slice(0, held.at).filter((s) => s === was).length];
    if (here.length) return -1;
  }
  // Changed itself: the one step left that reads like it, once every other step has been told apart.
  const left = after.map((s, i) => ({ s, i }));
  for (const o of others) { const k = left.findIndex(({ s }) => s === o); if (k >= 0) left.splice(k, 1); }
  const like = left.filter(({ s }) => alike(s, held.mine) >= 0.5);
  return like.length === 1 ? like[0].i : -1;
}

/** Whether this is the story a step was held from: it has the very step, or most of the others, or some and certainly this one. */
export function sameStory(held, now) {
  const after = slices(now), others = slices(held.text).filter((_, i) => i !== held.at), kept = others.filter((s) => after.includes(s)).length;
  if ([held.mine, held.saved, held.opened].some((s) => s && after.includes(s))) return true;
  return (others.length > 0 && kept * 2 >= others.length) || ((kept > 0 || !others.length) && findStep(held, now) >= 0);
}

// The one stretch in which two texts differ.
export function hunk(a, b) {
  let from = 0, end = 0;
  const most = Math.min(a.length, b.length);
  while (from < most && a[from] === b[from]) from++;
  while (end < most - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { from, cut: a.slice(from, a.length - end), add: b.slice(from, b.length - end) };
}

const parts = (slice) => {
  const s = storySteps(slice)[0];
  if (!s) return { words: [], shows: [] };
  return { words: slice.slice(s.words.from, s.words.to).split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean), shows: s.show && !s.show.error ? s.show.items.map((it) => slice.slice(it.from, it.to).trim()).filter(Boolean) : [] };
};

/**
 * What the writer wrote that the step's new text doesn't have: null where it has all of it; { again: true } where the
 * new text is the step as last saved, so only what was typed since is missing and nobody else's change is in the way;
 * else { words, shows }, the paragraphs and descriptions that are missing.
 */
export function missing(held, now) {
  const { opened, saved, mine } = held;
  if (mine === opened || now === mine) return null;
  const h = hunk(opened, mine), to = h.from + h.add.length;
  if (now === saved) return { again: true };
  // There, with the words beside it on one side, more often than before it was written: "$100 m" has the "0 m" of "$10 m".
  const times = (t, s) => t.split(s).length, there = (from, end) => { const s = mine.slice(Math.max(0, from), end); return times(now, s) > times(opened, s); };
  if (h.add.trim() ? there(h.from - 12, to) || there(h.from, to + 12) : now.includes(mine.slice(Math.max(0, h.from - 12), to + 12))) return null;
  const [m, n, was] = [mine, now, opened].map(parts), out = {};
  for (const k of ['words', 'shows']) out[k] = m[k].filter((t) => !n[k].includes(t) && !was[k].includes(t));
  return out.words.length || out.shows.length ? out : null;
}

// ---- Text and the cursor, as places in the characters a field shows

const BLOCK = 'p, h1, h2, h3, h4, h5, h6, pre';
/**
 * What a field shows, a line to a paragraph, with an empty one an empty line: { text, start: [[node, offset]] }. start[i]
 * is where character i is, a line break's being the end of the line it ends, and the last one is the end of the text.
 */
export function flat(field) {
  if (field.localName === 'textarea') return { text: field.value, start: [] };
  let text = '', block = null, end = null;
  const start = [], line = (b) => { if (block) { text += '\n'; start.push(end); } block = b; end = [b, 0]; };
  const walk = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) {
        if (!n.data) continue;
        const own = n.parentElement.closest(BLOCK), b = own && field.contains(own) ? own : field;
        if (b !== block) line(b);
        for (let i = 0; i < n.data.length; i++) start.push([n, i]);
        text += n.data;
        end = [n, n.data.length];
      } else if (n.nodeType === 1) {
        if (n.matches(BLOCK)) line(n);
        if (n.localName === 'br' && n.nextSibling && n.closest(BLOCK)) { text += SOFT; start.push(end); end = [n.parentNode, [...n.parentNode.childNodes].indexOf(n) + 1]; }   // a line broken inside a paragraph
        walk(n);
      }
    }
  };
  walk(field);
  start.push(end ?? [field, 0]);
  return { text, start };
}
const SOFT = '\u2028';
// The point at place i of a field: at the end of the character before it, as typing goes, or at the start of a line.
function pointAt(f, i) {
  const at = Math.max(0, Math.min(i, f.text.length)), was = at && !/[\n\u2028]/.test(f.text[at - 1]) ? f.start[at - 1] : null;
  return was ? [was[0], was[1] + 1] : f.start[at];
}

/** Where a field's selection is, as [the end that stays, the end that moves], the same for a bare cursor; or null. The
 *  board's editor still knows its own once it has stopped and the browser's is gone. */
export function cursorIn(field) {
  if (field.localName === 'textarea') return [field.selectionStart, field.selectionEnd];
  const sel = getSelection(), view = field.editor?.view;
  let ends = [[sel.anchorNode, sel.anchorOffset], [sel.focusNode, sel.focusOffset]];
  if (!sel.rangeCount || !ends.every(([n]) => field.contains(n))) {
    if (view?.dom !== field || !view.state) return null;
    ends = [view.state.selection.anchor, view.state.selection.head].map((i) => { const { node, offset } = view.domAtPos(i); return [node, offset]; });
  }
  const { start } = flat(field), r = document.createRange();
  return ends.map(([node, off]) => {
    r.setStart(node, off);
    let lo = 0, hi = start.length - 1;   // the first place that isn't before it
    while (lo < hi) { const mid = (lo + hi) >> 1; if (r.comparePoint(...start[mid]) >= 0) hi = mid; else lo = mid + 1; }
    return lo;
  });
}

/** Put the cursor at a place in a field, or select from there to another. */
export function putCursor(field, i, to = i) {
  if (field.localName === 'textarea') { field.focus({ preventScroll: true }); field.setSelectionRange(Math.min(i, to), Math.max(i, to)); return; }
  const f = flat(field);
  select(field, pointAt(f, i), pointAt(f, to));
}

/** Select from one [node, offset] to another in a field, and focus it. The board's editor keeps a selection of its own,
 *  which it puts back over the browser's just after it takes the focus, so it is told first. */
export function select(field, a, z = a) {
  const view = field.editor?.view;
  if (view?.dom === field) field.editor.commands.setTextSelection({ from: view.posAtDOM(...a), to: view.posAtDOM(...z) });
  (view?.dom === field ? view : field).focus({ preventScroll: true });
  getSelection().setBaseAndExtent(...a, ...z);
}

/** Which of `now` each of `was` is, in order, or -1: the same words, or in the same gap, the one that reads like it. */
export function pair(was, now) {
  const long = was.map(() => Array(now.length + 1).fill(0)).concat([Array(now.length + 1).fill(0)]), out = was.map(() => -1);
  const same = (i, j) => was[i] === now[j] && was[i].trim();
  for (let i = was.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) long[i][j] = same(i, j) ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1]);
  for (let i = 0, j = 0; i < was.length && j < now.length;) { if (same(i, j)) out[i++] = j++; else if (long[i + 1][j] >= long[i][j + 1]) i++; else j++; }
  for (let i = 0, from = 0; i < was.length; i++) {
    if (out[i] < 0) {
      const next = out.slice(i).find((j) => j >= 0) ?? now.length, open = [...Array(Math.max(0, next - from)).keys()].map((k) => k + from);
      const like = open.filter((j) => (was[i].trim() ? close(was[i], now[j]) >= 0.5 : !now[j].trim()));
      if (like.length === 1 || (like.length && !was[i].trim())) out[i] = like[0];
    }
    if (out[i] >= 0) from = out[i] + 1;
  }
  return out;
}
function close(a, b) {
  const x = tokens(a), y = tokens(b);
  return x.size && y.size ? [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size) : 0;
}

/**
 * Where place i of one text is in another: the same line, as far along it. { at }, with unsure where the words it was in
 * are gone and `at` is only the nearest place that isn't; blank where it was an empty line the new text doesn't have,
 * which goes after the line `at` ends, or with `first` before the first; pad, spaces it followed that aren't there.
 */
export function placeIn(was, now, i) {
  if (was === now) return { at: i };
  const a = was.split('\n'), b = now.split('\n'), start = b.map((_, k) => b.slice(0, k).reduce((n, l) => n + l.length + 1, 0));
  if (!was.trim()) return { at: now.length, blank: !!now.trim() };
  let line = 0, off = i;
  while (off > a[line].length) off -= a[line++].length + 1;
  const to = pair(a, b), mine = a[line], k = to[line];
  if (k < 0) {
    const prev = to.slice(0, line).findLast((j) => j >= 0) ?? -1;
    return { at: prev < 0 ? 0 : start[prev] + b[prev].length, ...(mine.trim() ? { unsure: true } : { blank: true, first: prev < 0 }) };
  }
  const many = (l) => l.filter((t) => t === mine).length, unsure = mine.trim() && b[k] === mine && many(a) !== many(b) ? { unsure: true } : {};
  // Spaces it was typed after, at the end of its line, which the file doesn't keep: found without them, and put back.
  const bare = mine.trimEnd().length;
  if (mine.trim() && off > bare && b[k] === b[k].trimEnd()) {
    const end = i - off + bare;
    return { ...placeIn(was.slice(0, end) + was.slice(end + mine.length - bare), now, end), pad: mine.slice(bare, off) };
  }
  const h = hunk(mine, b[k]), tail = mine.length - h.from - h.cut.length;
  if (off <= h.from) return { at: start[k] + off, ...unsure };
  if (mine.length - off <= tail) return { at: start[k] + b[k].length - (mine.length - off) };
  for (const [s, back] of [[mine.slice(Math.max(0, off - 24), off + 24), Math.min(24, off)], [mine.slice(Math.max(0, off - 24), off), Math.min(24, off)], [mine.slice(off, off + 24), 0]]) {
    const at = s.trim().length >= 4 ? b[k].indexOf(s) : -1;
    if (at >= 0 && b[k].indexOf(s, at + 1) < 0) return { at: start[k] + at + back };
  }
  return { at: start[k] + h.from + h.add.length, unsure: true };
}

const press = (field) => { if (field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))) document.execCommand('insertParagraph'); };
const insert = (words) => words.split(/[\n\u2028]/).forEach((line, k, all) => {
  if (k) press(document.activeElement);
  if (line) document.execCommand('insertText', false, line);
});
/** Whether the cursor is in a list, or anything else inside the field that isn't a plain paragraph of its own. */
export const nested = (field) => { const b = getSelection().focusNode?.parentElement?.closest(BLOCK) ?? null, own = b ?? getSelection().focusNode; return field.contains(own) && own !== field && own.parentElement !== field; };
// The cursor in an empty paragraph where there was one, which the file doesn't keep.
function openLine(field, { at, first }, inList) {
  const view = field.editor?.view;
  if (view?.dom !== field || inList) { putCursor(field, at); press(field); return; }
  const $at = view.state.doc.resolve(view.posAtDOM(...pointAt(flat(field), at))), pos = first ? $at.before(1) : $at.after(1);
  field.editor.commands.insertContentAt(pos, { type: 'paragraph' });
  const { node, offset } = view.domAtPos(pos + 1);
  select(field, [node, offset]);
}

/**
 * Type into a field what was typed into its copy, or only put the cursor back. typed: { before, after, cursor, inList },
 * cursor as cursorIn() gives it, in `after`, or null. Returns { lost, the words that had no certain place, or ''; unsure,
 * whether the cursor's own place is gone }.
 */
export function retypeInto(field, { before, after, cursor, inList }) {
  const now = flat(field).text, h = hunk(before, after);
  if (!h.cut && !h.add) {
    const [a, z] = (cursor ?? [0, 0]).map((i) => placeIn(before, now, i));
    if (z.blank && a.at === z.at) openLine(field, z, inList); else putCursor(field, a.at, z.at);
    if (z.pad && a.at === z.at) insert(z.pad);
    return { lost: '', unsure: !!(a.unsure || z.unsure) };
  }
  // Of the places the same letters could have gone in, the one the cursor was left at.
  for (let k = h.from + h.add.length - (cursor?.[1] ?? Infinity), t = h.cut || h.add; k > 0 && h.from > 0 && !(h.cut && h.add) && before[h.from - 1] === t.at(-1); k--) {
    h.from--;
    t = t.at(-1) + t.slice(0, -1);
    if (h.cut) h.cut = t; else h.add = t;
  }
  const a = placeIn(before, now, h.from), z = h.cut ? placeIn(before, now, h.from + h.cut.length) : a;
  if (a.unsure || z.unsure || (h.cut && now.slice(a.at, z.at) !== h.cut)) { putCursor(field, a.at); return { lost: h.add, unsure: true }; }
  if (a.blank && !h.cut) openLine(field, a, inList); else putCursor(field, a.at, z.at);
  if (a.pad && !h.cut) insert(a.pad);
  if (h.add) insert(h.add); else document.execCommand('delete');
  return { lost: '', unsure: false };
}

/** Characters a field showed, as the story's text has them, so none is read as code; comment: in a description. */
export const asSource = (shown, comment = false) => (comment
  ? shown.trim().replace(/\*(\\*)\//g, '*$1\\/').replace(/[\n\u2028]+/g, '\n   ')
  : shown.replace(/&(?=#?\w+;)/g, '&amp;').replace(/\[[1-9]\d?\*|[<>{}*_`]/g, (c) => (c[1] ? c : c === '<' ? '&lt;' : c === '>' ? '&gt;' : `&#${c.charCodeAt(0)};`)).replace(/\n+/g, '\n\n').replace(/\u2028/g, '\n'));

/** Where the cursor is on the screen, or null. */
export function cursorLine() {
  const sel = getSelection();
  if (!sel.rangeCount || !sel.focusNode) return null;
  const r = document.createRange();
  r.setStart(sel.focusNode, sel.focusOffset);
  const at = r.getClientRects()[0] ?? (sel.focusNode.nodeType === 1 ? sel.focusNode : sel.focusNode.parentElement).getBoundingClientRect();
  return { top: at.top, bottom: at.bottom };
}

// ---- Between one drawing of the story and the next

const FIELDS = '.se-light [contenteditable], textarea, .se-dark [contenteditable]';
export const fieldsOf = (sheet) => [...sheet.querySelectorAll(FIELDS)];
const waiting = () => (window.sfHeldSteps ??= new Map());   // by the element each was drawn in, or the story's name: every build of these files shares the page's one
const keyOf = (held) => held.host ?? held.name;

/**
 * Keep a step for the story's next drawing. held also has: name, the story's; host, the board's element it is drawn in;
 * peers, how many stories of that name the page has;
 * fields, the characters each field last showed; field and cursor, where the cursor was. A copy of the editor stays on
 * the screen, taking what is typed, until takeStep() gives the step back; and if no drawing comes, it says so and offers
 * the words.
 */
export function holdStep(held, sheet, css, narrow) {
  drop(waiting().get(keyOf(held)));
  waiting().set(keyOf(held), held);
  Object.assign(held, { since: Date.now(), told: false, copy: null });
  const page = document.querySelector('#editor') ?? document.body, address = held.path ?? location.pathname;
  const left = () => !page.isConnected || location.pathname !== address;   // the doc was closed
  if (!sheet) { held.timer = setInterval(() => { if (left() || Date.now() - held.since > 20000) drop(held); }, 500); return; }
  const r = sheet.getBoundingClientRect(), wrap = document.createElement('div'), copy = sheet.cloneNode(true), style = document.createElement('style');
  wrap.className = `se-on se-held${narrow ? ' fl-narrow' : ''}`;
  style.textContent = css;
  wrap.innerHTML = '<div class="se-dock"></div>';
  wrap.prepend(style);
  wrap.lastElementChild.append(copy);
  Object.assign(copy.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, bottom: 'auto', width: `${r.width}px`, height: `${r.height}px`, maxHeight: 'none' });
  copy.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  document.body.append(wrap);
  copy.scrollTop = held.scroll;
  const fields = fieldsOf(copy);
  fields.forEach((f, i) => { if (f.localName === 'textarea') f.value = held.live?.[i] ?? f.value; else f.setAttribute('contenteditable', 'plaintext-only'); });
  const say = copy.querySelector('.se-save');
  if (say) say.textContent = 'The file changed. Opening this step again';
  held.copy = { wrap, sheet: copy, fields, composing: false };
  // Where the cursor was last in the words, which Copy takes the focus from.
  held.track = () => {
    const on = document.activeElement, at = fields.includes(on) && cursorIn(on);
    if (at) held.copy.last = { field: fields.indexOf(on), cursor: at, inList: nested(on), y: (cursorLine()?.top ?? NaN) - copy.getBoundingClientRect().top + copy.scrollTop };
  };
  document.addEventListener('selectionchange', held.track);
  // Enter puts in the one line break it stands for, and not what a browser adds to show it.
  copy.addEventListener('beforeinput', (e) => {
    if (!/^insert(?:Paragraph|LineBreak)$/.test(e.inputType) || e.target.localName === 'textarea') return;
    e.preventDefault();
    const at = getSelection().getRangeAt(0), nl = document.createTextNode('\n');
    at.deleteContents();
    at.insertNode(nl);
    getSelection().collapse(nl, 1);
  });
  copy.addEventListener('compositionstart', () => { held.copy.composing = true; });
  copy.addEventListener('compositionend', () => { held.copy.composing = false; });
  if (held.field >= 0 && fields[held.field] && held.cursor) putCursor(fields[held.field], ...held.cursor);
  held.timer = setInterval(() => {
    if (left()) { drop(held); return; }
    if (Date.now() - held.since < 15000 || held.told) return;
    held.told = true;
    if (say) say.textContent = 'Not being saved. Copy your words.';
    const box = lostBox('The file changed on disk, and this story was taken out of it or no longer works. Copy your words, then ask for the file to be fixed. If it’s fixed while this is open, your step comes back here.', () => wordsOf(held), [['Close', () => drop(held)]]);
    copy.addEventListener('input', box.sfWords);
    copy.querySelectorAll('.se-lost').forEach((b) => b.remove());
    // Copy goes in the bar, which stays put, in place of the buttons that do nothing now: typing scrolls the words.
    const bar = copy.querySelector('.se-bar');
    bar?.querySelectorAll('button').forEach((b) => b.remove());
    bar?.append(box.querySelector('.se-acts'));
    bar?.after(box);
    copy.scrollTop = 0;
  }, 500);
}
function drop(held) {
  if (!held) return;
  clearInterval(held.timer);
  document.removeEventListener('selectionchange', held.track);
  held.copy?.wrap.remove();
  if (waiting().get(keyOf(held)) === held) waiting().delete(keyOf(held));
}

/** The step held for this story, with what was typed meanwhile, or null; or 'wait' while letters are being composed.
 *  A page may have several stories on one map, so a story drawn in a new place takes only a step its text says is its own. */
export function takeStep(name, host, text) {
  const held = [...waiting().values()].find((h) => h.name === name && (h.host === host || (!h.host?.isConnected && (!(h.peers > 1) || sameStory(h, text)))));
  if (!held) return null;
  if (held.list && held.path !== location.pathname) { drop(held); return null; }   // the page was left with the list open
  if (held.copy?.composing) return 'wait';
  if (held.copy?.fields.length) {   // words already shown to copy have no fields: what was typed in them was kept before
    held.track();
    const { sheet, fields, last } = held.copy;
    held.typed = fields.map((f, i) => ({ before: held.fields[i] ?? '', after: flat(f).text, ...(last?.field === i ? { cursor: last.cursor, inList: last.inList } : { cursor: null }) }));
    held.scroll = sheet.scrollTop;
    if (last) Object.assign(held, { field: last.field, y: last.y - sheet.scrollTop });
  }
  drop(held);
  return held;
}

/** Everything in a held step as its fields showed it, with what was typed since. */
export const wordsOf = (held) => (held.typed?.map((t) => t.after) ?? (held.copy?.fields.length ? held.copy.fields.map((f) => flat(f).text) : held.fields)).map((t) => t.replace(/\u2028/g, '\n').trim()).filter(Boolean).join('\n\n');

/** The writer's own words with what became of them, and Copy beside whatever else can be done: [[label, fn]]. words may
 *  be a function, for words still being typed: the box's sfWords() shows them as they are now. */
export function lostBox(message, words, more) {
  const make = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text) n.textContent = text; return n; };
  const box = make('div', 'se-lost'), acts = make('div', 'se-acts'), own = make('div', 'se-own');
  box.sfWords = () => { const t = typeof words === 'function' ? words() : words; if (own.textContent !== t) { own.textContent = t; const b = acts.querySelector('button'); if (b) b.textContent = 'Copy'; } return t; };
  box.setAttribute('role', 'alert');
  const add = (label, fn) => { const b = make('button', 'se-btn', label); b.type = 'button'; b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(b); }); acts.append(b); };
  add('Copy', async (b) => {
    try { await navigator.clipboard.writeText(box.sfWords()); } catch { getSelection().selectAllChildren(own); document.execCommand('copy'); }
    b.textContent = 'Copied';
  });
  for (const [label, fn] of more) add(label, fn);
  box.sfWords();
  box.append(make('p', 'se-lost-why', message), own, acts);
  return box;
}
