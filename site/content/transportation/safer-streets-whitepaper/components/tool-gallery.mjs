// The board's <ToolGallery>: a row of thumbnails, each titled above a picture
// of a tool or chart. Tapping one opens the live chart or tool (`frame`) large
// in GLightbox, title on top, to flip through with the arrow buttons or keys
// (Esc closes). Touches inside the frame stay with the chart, so a map still
// pans and zooms. The site draws the same row in site/src/md-components.mjs.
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
    const style = document.createElement('style');
    style.textContent = [
      '.glightbox-container .ginner-container.desc-top{display:flex;flex-direction:column;background:#fff}',
      '.glightbox-container .desc-top .gslide-description{position:static;order:0;width:100%;max-width:none;flex:0 0 auto;background:#fff}',
      '.glightbox-container .desc-top .gslide-description .gdesc-inner{padding:12px 16px 6px}',
      '.glightbox-container .desc-top .gslide-media{order:1}',
      '.glightbox-container .desc-top .gslide-external{flex:1 1 auto;min-height:0;height:auto;width:100%;max-height:none;background:#fff}',
      '.glightbox-container .gslide-external iframe{border:0;width:100%;height:100%}',
      '.glightbox-mobile .glightbox-container .desc-top .gslide-description { order: 0 !important; position: static !important; background: #fff !important; padding: 0 !important; flex: 0 0 auto !important; }',
      '.glightbox-mobile .glightbox-container .desc-top .gslide-description .gdesc-inner { padding: 10px 12px 4px !important; }',
      '.glightbox-mobile .glightbox-container .desc-top .gslide-media { order: 1 !important; flex: 1 1 auto !important; min-height: 0; }',
      '.glightbox-mobile .glightbox-container .gslide-title, .glightbox-mobile .glightbox-container .gslide-desc { color: #15181c !important; font-size: 14px; }',
      '.glightbox-mobile .glightbox-container .gslide-title { font-size: 16px; margin-bottom: 4px; }',
      '.glightbox-mobile .glightbox-container .gslide-desc a { color: #2b59c3 !important; }',
      '.glightbox-mobile .glightbox-container .gnext, .glightbox-mobile .glightbox-container .gprev { display: flex; top: auto !important; bottom: 12px !important; }',
    ].join('');
    document.head.append(style);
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
    img.style.cssText = 'display:block;width:100%;aspect-ratio:16/10;object-fit:contain;object-position:center;border:1px solid #dde1e6;border-radius:6px;background:#fff';
    const label = document.createElement('span');
    label.textContent = it.label;
    label.style.cssText = 'display:block;margin-bottom:6px;font-size:14px;line-height:1.3;font-weight:600;height:2.6em;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2';
    a.append(label, img);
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
    const frame = typeof it.frame === 'string' && /^https:\/\//.test(it.frame) ? it.frame : null;
    elements.push(frame
      ? { href: frame, type: 'external', width: 'min(1100px, 94vw)', height: '84vh', title: it.label, description: desc.innerHTML, descPosition: 'top' }
      : { href: src, type: 'image', title: it.label, description: desc.innerHTML, descPosition: 'top' });
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      lb.openAt(n);
    });
  });
  const lb = GLightbox({ elements, loop: true, touchNavigation: false, keyboardNavigation: true, closeOnOutsideClick: true, descPosition: 'top' });
  el.append(ul);
  return () => {
    lb.destroy();
    ul.remove();
  };
}
