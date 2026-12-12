// The board's <MapStep>: one step of a <MapStory>, the words a reader scrolls past and the map state they go with.
// The board compiles the tag as JSX, so the step's markdown arrives as plain text; this draws each child as its own
// paragraph, **bold** as bold and [text](https://…) as a link, and leaves the rest as text. The site draws the same
// tag in site/src/safety-map/story.mjs, from the markdown itself.
function inline(p, text) {
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) p.append(text.slice(last, m.index));
    if (m[1] !== undefined) {
      const b = document.createElement('strong');
      b.textContent = m[1];
      p.append(b);
    } else {
      const a = document.createElement('a');
      a.textContent = m[2];
      a.href = m[3];
      a.target = '_blank';
      a.rel = 'noopener';
      p.append(a);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) p.append(text.slice(last));
}

// A card's image line, ![alt](images/x.webp), is the step's slide (flow-story.mjs places it over the map). On the board
// a doc's own files come from its assets route, as in tool-gallery.mjs; the line was drawn as text before, so the board
// doc showed no slide (Bryan, 2026-12-11: "This is not showing up yet").
function imageUrl(src) {
  if (/^(https?:)?\/\//.test(src) || src.startsWith('/')) return src;
  const doc = /^(.*\/docs\/[^/]+)/.exec(location.pathname);
  return doc ? `${doc[1]}/assets/${src.replace(/^\.\//, '')}` : src;
}

// Copies of site/src/safety-map/frame-story.mjs's, which tests/story-beats-test.mjs holds them to, word for word.
function markBeats(html) {
  return String(html).split(/(<[^>]*>)/).map(function (s) {
    return s.charAt(0) === "<" ? s : s.replace(/\[([1-9]\d?)(\*?)(?:,\s*(\d+(?:\.\d+)?)\s*s)?\](?!\()[ \t]*/g, function (_, n, fresh, t, at, all) {
      return (at && /\S/.test(all.charAt(at - 1)) ? " " : "") + '<i class="beat-mark" data-beat="' + n + '"' + (t ? ' data-after="' + t + '"' : "") + (fresh ? ' data-fresh="1"' : "") + "></i>";
    }).replace(/\[[1-9]\d?\.([1-9]\d?)\](?!\()[ \t]*/g, function (_, m) { return '<i class="sub-mark" data-sub="' + m + '"></i>'; });
  }).join("");
}
function splitThen(text) {
  var m = /(?:^|\s)Then:\s*(cut|fade|fly)\s*$/i.exec(text);
  return m ? { text: text.slice(0, m.index).replace(/\s+$/, ""), then: m[1].toLowerCase() } : { text: text, then: "fly" };
}

export default function mount(el, props) {
  el.classList.add('ms-step');
  el.dataset.state = JSON.stringify(props.state ?? {});
  if (props.states) el.dataset.states = JSON.stringify(props.states);
  const card = document.createElement('div');
  card.className = 'ms-card';
  el.append(card);
  // The card's words, one paragraph a string. <MapStory> calls it again with the paragraphs as they were typed, which
  // JSX runs together.
  el.sfWords = (texts) => {
    const paras = texts.map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const end = splitThen(paras[paras.length - 1] ?? '');   // a last line "Then: cut" is the story's, not the reader's
    el.dataset.then = end.then;
    if (end.text) paras[paras.length - 1] = end.text;
    else paras.pop();
    card.textContent = '';
    for (const text of paras) {
      const p = document.createElement('p');
      const pic = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(text);
      if (pic) {
        const im = document.createElement('img');
        im.alt = pic[1];
        im.src = imageUrl(pic[2]);
        p.append(im);
        card.append(p);
        continue;
      }
      inline(p, text);
      p.innerHTML = markBeats(p.innerHTML);
      card.append(p);
    }
  };
  el.sfWords((props.children ?? []).map((n) => n.textContent ?? ''));
}
