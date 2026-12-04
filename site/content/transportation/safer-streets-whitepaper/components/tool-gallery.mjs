// The board's <ToolGallery>: a row of thumbnails, each a picture of a tool or
// chart, that opens large in GLightbox to flip through (arrows, swipe, arrow
// keys, Esc). The site draws the same row in site/src/md-components.mjs.
import GLightbox from 'https://esm.sh/glightbox@3.3.1';

const CSS = 'https://cdn.jsdelivr.net/npm/glightbox@3.3.1/dist/css/glightbox.min.css';

// A doc's relative images are served under the doc's own address on the board.
function imageUrl(src) {
  if (/^(https?:)?\/\//.test(src) || src.startsWith('/')) return src;
  const doc = /^(.*\/docs\/[^/]+)/.exec(location.pathname);
  return doc ? `${doc[1]}/assets/${src}` : src;
}

// A doc link (part-1.mdx) has no address of its own off the board; the tools are https.
const toolUrl = (href) => (/^https?:\/\//.test(href) ? href : null);

export default function mount(el, props) {
  if (!document.querySelector(`link[href="${CSS}"]`)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS;
    document.head.append(link);
  }
  const items = Array.isArray(props.items) ? props.items : [];
  const ul = document.createElement('ul');
  ul.style.cssText = 'list-style:none;padding:0;margin:12px 0 20px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px';
  const elements = [];
  items.forEach((it, n) => {
    const src = imageUrl(it.image);
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = toolUrl(it.href) ?? '#';
    a.style.cssText = 'display:block;color:inherit;text-decoration:none';
    const img = document.createElement('img');
    img.src = src;
    img.alt = it.label;
    img.loading = 'lazy';
    img.style.cssText = 'display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top left;border:1px solid #dde1e6;border-radius:6px;background:#fff';
    const label = document.createElement('span');
    label.textContent = it.label;
    label.style.cssText = 'display:block;margin-top:6px;font-size:14px;line-height:1.3;font-weight:600';
    a.append(img, label);
    li.append(a);
    ul.append(li);
    const desc = document.createElement('div');
    if (it.caption) {
      const p = document.createElement('p');
      p.textContent = it.caption;
      desc.append(p);
    }
    if (toolUrl(it.href)) {
      const p = document.createElement('p');
      const open = document.createElement('a');
      open.href = it.href;
      open.target = '_blank';
      open.rel = 'noopener';
      open.textContent = 'Open the tool';
      open.style.fontWeight = '600';
      p.append(open);
      desc.append(p);
    }
    elements.push({ href: src, type: 'image', title: it.label, description: desc.innerHTML });
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      lb.openAt(n);
    });
  });
  const lb = GLightbox({ elements, loop: true, touchNavigation: true, keyboardNavigation: true, closeOnOutsideClick: true, descPosition: 'bottom' });
  el.append(ul);
  return () => {
    lb.destroy();
    ul.remove();
  };
}
