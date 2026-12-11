// GFM footnotes for the site's posts, as fryanpan.com writes them.
//
//   const { text, references } = footnotes(body);
//
// Each `[^id]: text` definition comes out of the body together with its
// continuation paragraphs: the lines after it that are indented by 4 spaces or
// a tab, with blank lines between them. Each `[^id]` reference becomes a link
// numbered by first use, and `references` is the numbered list of notes. A
// reference with no definition throws. A note of one paragraph renders inline,
// with no <p>; a note of several keeps a <p> per paragraph.
//
// Footnotes section from the board editor. The board editor cannot keep an
// indented continuation line, so a doc edited
// there writes multi-paragraph notes in a final section, flush left:
//
//   ## Footnotes
//
//   [^driving]: Para one.
//
//   Para two, flush left.
//
// normalizeFootnoteSection() turns that into standard GFM. Inside a trailing
// `## Footnotes` section (from the heading to the next heading of level 1 or 2,
// or the end), each flush-left paragraph after a `[^id]:` definition is
// indented by 4 spaces, up to the next definition or the end of the section,
// and the heading itself is dropped. remark-gfm (fryanpan.com) and footnotes()
// here both read the result the same way. footnotes() runs it first.

import { markdown } from "./content.mjs";

const DEF = /^\[\^([\w-]+)\]:[ \t]*(.+)$/;
const INDENTED = /^(?: {4}|\t)/;

export function normalizeFootnoteSection(md) {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findLastIndex((l) => /^##[ \t]+Footnotes[ \t]*$/.test(l));
  if (start < 0) return md;
  let end = lines.findIndex((l, i) => i > start && /^#{1,2}[ \t]/.test(l));
  if (end < 0) end = lines.length;
  const section = [];
  let inNote = false;
  for (const line of lines.slice(start + 1, end)) {
    if (DEF.test(line)) inNote = true;
    else if (inNote && line.trim() && !INDENTED.test(line)) { section.push("    " + line); continue; }
    section.push(line);
  }
  // Dropping the heading also drops the blank line under it.
  if (section[0] === "") section.shift();
  return [...lines.slice(0, start), ...section, ...lines.slice(end)].join("\n");
}

// Pulls the definitions out of `md`. A definition line is replaced by an empty
// line and its continuation lines are removed. Returns the remaining text and
// a Map of id to the note's dedented markdown.
export function extractFootnotes(md) {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  const notes = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = DEF.exec(lines[i]);
    if (!m) { out.push(lines[i]); continue; }
    const body = [m[2]];
    let j = i + 1;
    let last = i; // the last indented line taken
    while (j < lines.length && (INDENTED.test(lines[j]) || !lines[j].trim())) {
      if (lines[j].trim()) last = j;
      j++;
    }
    for (let k = i + 1; k <= last; k++) body.push(lines[k].replace(INDENTED, "").replace(/^[ \t]+$/, ""));
    // remark-gfm keeps the first of two same-named notes; refuse rather than differ.
    if (notes.has(m[1])) throw new Error(`footnotes: two definitions named "${m[1]}"`);
    notes.set(m[1], body.join("\n"));
    out.push("");
    i = last;
  }
  return { text: out.join("\n"), notes };
}

// A link in a note opens in a new tab, so a reader who follows a source from
// the margin or the popover keeps their place in the article (Bryan,
// 2026-12-06: "letting you click through and open a page in a new tab"). A
// link to a place on the same page (#...) stays in the tab.
const newTab = (html) => html.replace(/<a\b(?![^>]*\starget=)([^>]*?\shref="(?!#)[^"]*")/g, '<a$1 target="_blank" rel="noopener"');

// One note's HTML, without the back link.
export function renderNote(note) {
  const paras = note.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
  if (paras.length <= 1) return newTab(markdown(note).replace(/^<p>|<\/p>$/g, ""));
  return newTab(markdown(note));
}

// Pandoc inline notes, as the board's docs write them: `text^[the note]`, with
// ` ¶ ` between a note's paragraphs. Each becomes a GFM reference `[^inline-N]`
// and a definition appended at the end, its later paragraphs indented, so the
// rest of footnotes() reads them as it reads any other note. Brackets inside
// the note (a link, a [primary — read] tag) are matched, not taken as its end.
export function inlineNotes(md) {
  let out = "";
  const defs = [];
  let i = 0;
  for (;;) {
    const at = md.indexOf("^[", i);
    if (at < 0) break;
    let depth = 0;
    let end = -1;
    for (let j = at + 1; j < md.length; j++) {
      if (md[j] === "\\") { j++; continue; }
      if (md[j] === "[") depth++;
      else if (md[j] === "]" && --depth === 0) { end = j; break; }
    }
    if (end < 0) throw new Error(`footnotes: an inline note ^[ never closes, near "${md.slice(at, at + 40)}"`);
    const id = `inline-${defs.length + 1}`;
    const paras = md.slice(at + 2, end).split(/\s*¶\s*/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
    defs.push(`[^${id}]: ${paras[0] ?? ""}${paras.slice(1).map((p) => `\n\n    ${p}`).join("")}`);
    out += md.slice(i, at) + `[^${id}]`;
    i = end + 1;
  }
  if (!defs.length) return md;
  return `${out}${md.slice(i).replace(/\n*$/, "")}\n\n${defs.join("\n\n")}\n`;
}

// `name` goes in the error for a missing definition.
export function footnotes(md, { name = "footnotes" } = {}) {
  const { text: body, notes } = extractFootnotes(normalizeFootnoteSection(inlineNotes(md)));
  const order = [];
  const text = body.replace(/\[\^([\w-]+)\]/g, (_, id) => {
    if (!notes.has(id)) throw new Error(`${name}: no footnote named "${id}"`);
    if (!order.includes(id)) order.push(id);
    const n = order.indexOf(id) + 1;
    return `<sup class="fn"><a href="#fn-${id}" id="fnref-${id}">${n}</a></sup>`;
  });
  const references = order.length
    ? `<h2 id="references">References</h2>\n<ol class="fn-list">${order.map((id) => `<li id="fn-${id}">${renderNote(notes.get(id))} <a href="#fnref-${id}" aria-label="Back to text">↩</a></li>`).join("")}</ol>`
    : "";
  return { text, references, order, notes };
}

// How a reader meets a note without leaving their place (Bryan, 2026-12-06:
// "they should open in the margin on desktop and on mobile in popover without
// losing your place in the article"). The page carries the numbered list at
// the end as plain links, so with no script a marker still jumps to its note.
// The script then upgrades it:
//
// - Where the right margin has room for a column of notes, each note sits in
//   it beside its first marker, as Tufte CSS's sidenotes do. They are placed
//   by script rather than by Tufte's CSS float because a marker can sit in a
//   table cell, whose scroll box would clip a float; a note slides down past
//   the one above it and past any wide figure that reaches into the margin. A note is one line,
//   with a line joining it to its marker's line of text, until a tap on it or
//   on the marker opens it, one at a time (Bryan, 2026-12-10: "I want them to
//   instead look and work more like what's in workspace").
// - Elsewhere a marker opens the note in a native popover (popover="auto"),
//   just under the marker or above it when there is no room below, so the page
//   does not scroll; a tap outside it or Escape closes it, as the browser does
//   for any auto popover. A browser without popovers keeps the jump.
export const FOOTNOTE_UI = `<style>
.post.fn-side { position: relative; }
.fn-side-note { position: absolute; font-size: 0.8rem; line-height: 1.45; color: var(--muted); transition: color 0.2s; }
.fn-side-note p { margin: 0 0 6px; }
/* One line until a tap on it or its marker opens it, one note at a time. */
.fn-side-note:not(.fn-open) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.fn-side-note:not(.fn-open) p { display: inline; margin: 0 4px 0 0; }
.fn-leaders { position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.fn-leaders line { stroke: var(--muted); stroke-width: 1.25; opacity: 0.45; }
.fn-leaders line.fn-hot { stroke: var(--ink); opacity: 1; }
sup.fn > a.fn-hot { background: var(--raised); border-radius: 3px; }
.fn-refs > summary { cursor: pointer; color: var(--muted); }
.fn-side-note .fn-n, .fn-pop .fn-n { font-weight: 700; color: var(--ink); margin-right: 4px; }
.fn-side-note.fn-hot { color: var(--ink); }
.fn-pop { position: absolute; inset: auto; margin: 0; box-sizing: border-box; width: min(360px, calc(100vw - 16px)); max-height: 45vh; overflow: auto;
  padding: 12px 14px; border: 1px solid var(--rule); border-radius: 8px; background: var(--paper); color: var(--ink);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.16); font-size: 0.9rem; line-height: 1.5; }
.fn-pop p { margin: 0 0 8px; }
.fn-pop > :last-child { margin-bottom: 0; }
</style>
<script>
(function () {
  var art = document.querySelector("article.post");
  var list = art && art.querySelector("ol.fn-list");
  if (!list) return;
  var refs = [].slice.call(art.querySelectorAll('sup.fn > a[href^="#fn-"]'));
  var SVG = "http://www.w3.org/2000/svg";
  var GAP = 32, MIN = 170, MAX = 280;
  function noteHTML(a) {
    var li = document.getElementById(a.getAttribute("href").slice(1));
    if (!li) return null;
    var c = li.cloneNode(true);
    var back = c.querySelector('a[aria-label="Back to text"]');
    if (back) back.remove();
    return '<span class="fn-n">' + a.textContent + "</span>" + c.innerHTML.trim();
  }
  // One margin note per footnote, beside its first marker.
  var side = [], seen = {};
  refs.forEach(function (a) {
    var id = a.getAttribute("href");
    if (seen[id]) return;
    var html = noteHTML(a);
    if (html == null) return;
    var n = document.createElement("aside");
    n.className = "fn-side-note";
    n.innerHTML = html;
    n.hidden = true;
    n.setAttribute("aria-expanded", "false");
    art.appendChild(n);
    seen[id] = n;
    var s = { a: a, n: n, l: document.createElementNS(SVG, "line") };
    side.push(s);
    n.addEventListener("mouseenter", function () { hot(s, true); });
    n.addEventListener("mouseleave", function () { hot(s, false); });
    n.addEventListener("click", function (e) {
      var isOpen = n.classList.contains("fn-open");
      // A link in an open note is followed; in a one-line note the tap opens it.
      if (isOpen && e.target.closest("a")) return;
      e.preventDefault();
      if (isOpen && String(getSelection())) return; // selecting text to copy
      expand(isOpen ? null : s);
    });
  });
  // A line from each marker's line of text to its note, so a reader can see
  // which words a note belongs to.
  var leaders = document.createElementNS(SVG, "svg");
  leaders.setAttribute("class", "fn-leaders");
  leaders.setAttribute("aria-hidden", "true");
  leaders.style.display = "none";
  side.forEach(function (s) { leaders.appendChild(s.l); });
  art.appendChild(leaders);
  function hot(s, on) {
    [s.a, s.n, s.l].forEach(function (el) { el.classList.toggle("fn-hot", on); });
  }
  function noteOf(id) { return side.filter(function (s) { return s.n === seen[id]; })[0]; }
  function expand(which) {
    side.forEach(function (s) {
      s.n.classList.toggle("fn-open", s === which);
      s.n.setAttribute("aria-expanded", String(s === which));
    });
    layout();
  }
  // The full list at the end starts folded, and a printout shows it.
  var allRefs = document.createElement("details");
  allRefs.className = "fn-refs";
  var sum = document.createElement("summary");
  var many = list.children.length;
  sum.textContent = many === 1 ? "Show the source" : "Show all " + many + " sources";
  list.parentNode.insertBefore(allRefs, list);
  allRefs.appendChild(sum);
  allRefs.appendChild(list);
  addEventListener("beforeprint", function () { allRefs.open = true; });
  var mode = "";
  function layout() {
    var box = art.getBoundingClientRect();
    var room = document.documentElement.clientWidth - box.right - GAP - 16;
    var on = room >= MIN && side.length > 0;
    if (on !== (mode === "side")) {
      mode = on ? "side" : "pop";
      art.classList.toggle("fn-side", on);
      side.forEach(function (s) { s.n.hidden = !on; });
      leaders.style.display = on ? "" : "none";
    }
    if (!on) return;
    var w = Math.min(MAX, room);
    // Anything in the article that reaches into the margin, such as a wide figure.
    var blocks = [];
    [].forEach.call(art.querySelectorAll("figure, iframe, img, svg, table, div:not(.fn-side-note)"), function (el) {
      if (el.closest(".fn-side-note")) return;
      var r = el.getBoundingClientRect();
      if (r.height && r.right > box.right + 4) blocks.push([r.top - box.top - 8, r.bottom - box.top + 8]);
    });
    var floor = -Infinity;
    side.forEach(function (s) {
      s.n.style.width = w + "px";
      s.n.style.left = box.width + GAP + "px";
      var h = s.n.offsetHeight;
      var mark = s.a.getBoundingClientRect();
      var y = Math.max(mark.top - box.top - 4, floor);
      for (var moved = true; moved;) {
        moved = false;
        blocks.forEach(function (b) { if (y < b[1] && y + h > b[0]) { y = b[1]; moved = true; } });
      }
      s.n.style.top = y + "px";
      floor = y + h + (s.n.classList.contains("fn-open") ? 12 : 4);
      s.l.setAttribute("x1", box.width + 4);
      s.l.setAttribute("y1", mark.top - box.top + mark.height / 2);
      s.l.setAttribute("x2", box.width + GAP - 4);
      s.l.setAttribute("y2", y + 10);
    });
  }
  var pending = 0;
  function soon() { if (!pending) pending = requestAnimationFrame(function () { pending = 0; layout(); }); }
  layout();
  addEventListener("resize", soon);
  addEventListener("load", soon);
  if (window.ResizeObserver) new ResizeObserver(soon).observe(art);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon);

  var canPop = typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;
  var pop = null, openFor = null, closedAt = 0, closedFor = null;
  if (canPop) {
    pop = document.createElement("div");
    pop.className = "fn-pop";
    pop.setAttribute("popover", "auto");
    pop.setAttribute("role", "note");
    document.body.appendChild(pop);
    pop.addEventListener("beforetoggle", function (e) {
      if (e.newState === "closed") { closedAt = Date.now(); closedFor = openFor; openFor = null; }
    });
  }
  function place(a) {
    var r = a.getBoundingClientRect();
    var w = pop.offsetWidth, h = pop.offsetHeight;
    var vw = document.documentElement.clientWidth;
    var below = r.bottom + 6 + h <= innerHeight || r.top - 6 - h < 0;
    var top = below ? r.bottom + 6 : r.top - 6 - h;
    var left = Math.max(8, Math.min(r.left - 16, vw - w - 8));
    pop.style.top = top + scrollY + "px";
    pop.style.left = left + scrollX + "px";
  }
  art.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('sup.fn > a[href^="#fn-"]');
    if (!a) return;
    var id = a.getAttribute("href");
    if (mode === "side" && seen[id]) {
      e.preventDefault();
      var s = noteOf(id);
      expand(s.n.classList.contains("fn-open") ? null : s);
      return;
    }
    if (!pop) return;
    var html = noteHTML(a);
    if (html == null) return;
    e.preventDefault();
    // A tap on the open note's own marker closes it (the light dismiss has
    // just done so) rather than opening it again.
    if (closedFor === a && Date.now() - closedAt < 400) return;
    if (openFor === a) { pop.hidePopover(); return; }
    if (openFor) pop.hidePopover();
    pop.innerHTML = html;
    pop.showPopover();
    openFor = a;
    place(a);
  });
  art.addEventListener("mouseover", function (e) {
    var a = mode === "side" && e.target.closest && e.target.closest('sup.fn > a[href^="#fn-"]');
    var s = a && noteOf(a.getAttribute("href"));
    if (s) { hot(s, true); a.addEventListener("mouseleave", function () { hot(s, false); a.classList.remove("fn-hot"); }, { once: true }); }
  });
})();
</script>`;
