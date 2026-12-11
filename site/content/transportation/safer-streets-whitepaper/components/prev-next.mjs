// The board's <PrevNext>: the Previous / Next links at the end of a section page of a part split into a page per
// section (Bryan, 2026-12-07: "Can you implement the Next/Prev buttons in the mdx files?").
//
//   import PrevNext from '../components/prev-next.mjs'
//   <PrevNext prev="/transportation/safer-streets-whitepaper/part-1/surveys" prevTitle="What People Ask For"
//     next="/transportation/safer-streets-whitepaper/part-1/data-driven-approach" nextTitle="A Data-Driven Approach" />
//
// The addresses are the site's. On the board each opens that page through the board's `site` embed (the staging site
// behind an app door, looked up at run time so no board address is written here); anywhere else, on sf-works.org.
// The site draws the same tag in site/src/md-components.mjs.
const SITE = 'https://sf-works.org';
const CSS = `
.pn-links { display: flex; flex-wrap: wrap-reverse; gap: 12px; margin: 36px 0 16px; }
.pn-links a { box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; gap: 4px; padding: 18px 22px; border: 1px solid #dfe3e9; border-radius: 10px; text-decoration: none; line-height: 1.3; }
.pn-links a .w { font-size: .9rem; }
.pn-links a.prev { flex: 1 1 240px; position: relative; padding-left: 64px; color: #15181c; background: #fff; }
.pn-links a.prev .w { color: #59626f; }
.pn-links a.next { flex: 1 1 240px; position: relative; padding-right: 64px; color: #fff; background: #2f7d76; border-color: #2f7d76; }
.pn-links a.next .t { font-size: 1.3rem; font-weight: 700; }
.pn-links a.prev::before { content: "\\2190"; left: 22px; color: #2f7d76; }
.pn-links a.next::after { content: "\\2192"; right: 22px; }
.pn-links a.prev::before, .pn-links a.next::after { position: absolute; top: 50%; transform: translateY(-50%); font-size: 1.8rem; line-height: 1; }
`;

async function siteBase() {
  const ws = /^\/workspaces\/([^/]+)\//.exec(location.pathname)?.[1];
  if (!ws) return SITE;
  try {
    const r = await fetch(`/workspaces/${encodeURIComponent(ws)}/embeds`, { credentials: 'same-origin' });
    const site = r.ok ? (await r.json()).embeds?.site : null;
    if (site?.appDocId) return `/workspaces/${encodeURIComponent(ws)}/apps/${encodeURIComponent(site.appDocId)}`;
  } catch {}
  return SITE;
}

export default function mount(el, props) {
  const style = document.createElement('style');
  style.textContent = CSS;
  const nav = document.createElement('nav');
  nav.className = 'pn-links';
  nav.setAttribute('aria-label', 'Previous or next section');
  const links = [];
  for (const [cls, word, href, title] of [['prev', 'Previous', props.prev, props.prevTitle], ['next', 'Next', props.next, props.nextTitle]]) {
    if (!href) continue;
    const a = document.createElement('a');
    a.className = cls;
    a.href = SITE + href;
    a.target = '_top';
    const part = (cls, text) => Object.assign(document.createElement('span'), { className: cls, textContent: text });
    a.append(part('w', word), ' ', part('t', String(title || href)));
    nav.append(a);
    links.push([a, href]);
  }
  el.append(style, nav);
  siteBase().then((base) => { for (const [a, href] of links) a.href = base + href + '/'; });
}
