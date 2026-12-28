// A stand-in for what the board hands a component to edit its own tag's text with (its `source` argument), over a plain
// string, for tests/board-story-editor-browser-test.mjs. Its rich text field shows the text as typed, so a test reads
// what the story's editor does and not what the board's does.
export default function boardSource(pre) {
  let away = false, live = [], text = pre.textContent, seen = new Set(), ranges = new Set(), undone = [], onEdit = null;
  const swap = (changes, by) => {
    const list = [...changes].sort((a, b) => b.from - a.from || b.to - a.to), back = [];
    for (const c of list) {
      if (c.from < 0 || c.to < c.from || c.to > text.length) return { ok: false, error: `a change from ${c.from} to ${c.to} is outside the source` };
      back.push({ from: c.from, to: c.from + c.insert.length, insert: text.slice(c.from, c.to) });
      text = text.slice(0, c.from) + c.insert + text.slice(c.to);
      const grow = c.insert.length - (c.to - c.from);
      for (const r of ranges) {   // text put in at either end is inside
        const from = r.from <= c.from ? r.from : r.from >= c.to ? r.from + grow : c.from;
        r.to = Math.max(from, r.to >= c.to ? r.to + grow : r.to <= c.from ? r.to : c.from);
        r.from = from;
      }
    }
    pre.textContent = text;
    for (const fn of [...seen]) fn(text, by, changes);
    return { ok: true, back: back.reverse() };
  };
  const source = {
    // paragraphs: draws each paragraph as one, with no blank lines between and an empty one left out of the text, as the
    // board's editor does; else the text as it is
    paragraphs: false, ownSelection: false, writes: true, get canWrite() { return source.writes && !away; }, resume: undefined, editing: [],
    text: () => (away ? "" : text),
    on: (fn) => { seen.add(fn); return () => seen.delete(fn); },
    range: (from, to) => { const r = { from, to, gone: false, text: () => (away || r.gone ? "" : text.slice(r.from, r.to)) }; ranges.add(r); return r; },
    edit(changes) {
      if (away) return { ok: false, error: "this component is no longer in the doc" };
      const r = swap(changes, "here");
      if (r.ok) undone.push(r.back);
      return r.ok ? { ok: true } : r;
    },
    undo() { const back = undone.pop(); if (back) for (const c of back) swap([c], "here"); },
    redo() {},
    onEdit: (fn) => { onEdit = fn; return () => { onEdit = null; }; },
    // redraws: how long after an edit the board draws the story again, for a test that wants it to
    redraws: 0, redraw() {},
    setEditing(on, resume) {
      source.editing.push(on);
      if (!on && source.redraws) setTimeout(() => { if (!source.editing.at(-1)) source.redraw(resume); }, source.redraws);
    },
    isSaved: true, saved: () => source.isSaved,
    richText(host, range, opts = {}) {
      const field = document.createElement("div");
      field.className = "ProseMirror";
      const split = source.paragraphs;
      field.contentEditable = split ? "true" : "plaintext-only";
      field.style.whiteSpace = "pre-wrap";
      const read = () => (split ? [...field.children].map((p) => p.textContent.trim()).filter(Boolean).join("\n\n") : field.textContent);
      const draw = () => {
        if (!split) { field.textContent = range.text(); return; }
        field.replaceChildren(...range.text().split(/\n\s*\n/).map((t) => { const p = document.createElement("p"); if (t.trim()) p.textContent = t.trim(); else p.append(document.createElement("br")); return p; }));
      };
      draw();
      host.append(field);
      // As the board's editor does, for a test that wants it: soon after it takes the focus, its own selection goes back
      // over the browser's, which is the end of the text unless it was told another.
      let own = null;
      if (source.ownSelection) {
        field.editor = { view: { dom: field, posAtDOM: (...at) => at, focus: () => field.focus() }, commands: { setTextSelection: ({ from, to }) => { own = [...from, ...to]; } } };
        field.addEventListener("focus", () => setTimeout(() => { if (own) getSelection().setBaseAndExtent(...own); else { getSelection().selectAllChildren(field); getSelection().collapseToEnd(); } }, 20));
      }
      const menu = document.createElement("div");   // the board's formatting menu, in the component's own element
      menu.className = "test-menu";
      menu.textContent = "B I";
      opts.menuIn?.append(menu);
      field.addEventListener("input", () => {
        const was = range.text(), now = read();
        if (now === was) return;
        let a = 0, z = 0;
        while (a < Math.min(was.length, now.length) && was[a] === now[a]) a++;
        while (z < Math.min(was.length, now.length) - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++;
        source.edit([{ from: range.from + a, to: range.from + was.length - z, insert: now.slice(a, now.length - z) }]);
      });
      const status = document.createElement("div");   // what the board's editor says under words that have no place any more
      status.className = "test-status";
      host.append(status);
      const stop = source.on(() => { if (range.gone) { field.contentEditable = "false"; status.textContent = "Not saved."; } else if (read() !== range.text()) draw(); });
      const destroy = () => { stop(); field.remove(); status.remove(); menu.remove(); };
      live.push(destroy);
      return { focus: () => requestAnimationFrame(() => field.focus()), destroy };
    },
    // A change to the file on disk, as the board makes it with a component being edited: the component stays, one change
    // from elsewhere is told, a range keeps its place where its words did and what's before or after them, and else is gone.
    follow(now) {
      const was = text, once = (t, w) => w && t.split(w).length === 2;
      for (const r of ranges) {
        const words = was.slice(r.from, r.to), places = new Set(), end = now.length - (was.length - r.from);
        if (now.startsWith(was.slice(0, r.from)) && now.startsWith(words, r.from)) places.add(r.from);
        if (now.endsWith(was.slice(r.to)) && now.startsWith(words, end)) places.add(end);
        if (once(was, words) && once(now, words)) places.add(now.indexOf(words));
        const [at] = places;
        if (places.size === 1 && now[at - 1] === was[r.from - 1] && now[at + words.length] === was[r.to]) { r.from = at; r.to = at + words.length; } else { r.gone = true; r.to = r.from; }
      }
      undone = [];
      text = pre.textContent = now;
      for (const fn of [...seen]) fn(now, "elsewhere", [{ from: 0, to: was.length, insert: now }]);
    },
    // And as it makes one that also moves the story, takes it out or leaves it broken, or changes another story too: with
    // no word to anybody the source is empty and can't be written, the drawing's cleanup runs, its fields are taken down,
    // and a moment later the story is drawn from the new text.
    async disk(now, gap = 200) {
      away = true;
      for (const r of ranges) r.gone = true;
      ranges = new Set();
      source.takeDown();
      live.splice(0).forEach((stop) => stop());
      seen = new Set(); onEdit = null; undone = [];
      await new Promise((ok) => setTimeout(ok, gap));
      away = false;
      text = pre.textContent = now;
      source.editing.push(false);
      source.drawAgain();
    },
    elsewhere: (changes) => swap(changes, "elsewhere"),
    tapEdit: (on) => onEdit?.(on),
  };
  return source;
}
