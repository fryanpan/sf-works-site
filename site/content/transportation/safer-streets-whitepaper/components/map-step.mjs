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

export default function mount(el, props) {
  el.classList.add('ms-step');
  el.dataset.state = JSON.stringify(props.state ?? {});
  const paras = (props.children ?? [])
    .map((n) => (n.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const card = document.createElement('div');
  card.className = 'ms-card';
  for (const text of paras) {
    const p = document.createElement('p');
    inline(p, text);
    card.append(p);
  }
  el.append(card);
}
