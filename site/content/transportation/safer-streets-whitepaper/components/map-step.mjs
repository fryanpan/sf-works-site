// The board's <MapStep>: one step of a <MapStory>, the words a reader scrolls past and the map state they go with.
// The board compiles the tag as JSX, so the step's markdown arrives as plain text; this draws **bold** as bold and
// leaves the rest as text. The site draws the same tag in site/src/safety-map/story.mjs, from the markdown itself.
export default function mount(el, props) {
  el.classList.add('ms-step');
  el.dataset.state = JSON.stringify(props.state ?? {});
  const text = (props.children ?? [])
    .map((n) => n.textContent)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  const card = document.createElement('div');
  card.className = 'ms-card';
  const p = document.createElement('p');
  text.split(/\*\*(.+?)\*\*/).forEach((part, i) => {
    if (!part) return;
    if (i % 2) {
      const b = document.createElement('strong');
      b.textContent = part;
      p.append(b);
    } else p.append(part);
  });
  card.append(p);
  el.append(card);
}
