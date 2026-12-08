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
.pn-links { display: flex; justify-content: space-between; gap: 12px; margin: 24px 0 8px; padding-top: 14px; border-top: 1px solid #dfe3e9; }
.pn-links a { display: flex; flex-direction: column; max-width: 48%; text-decoration: none; color: #b5332e; font-weight: 600; }
.pn-links a small { color: #59626f; font-weight: 400; font-size: .8rem; }
.pn-links a.next { margin-left: auto; text-align: right; }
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
    const s = document.createElement('small');
    s.textContent = word;
    a.append(s, String(title || href));
    nav.append(a);
    links.push([a, href]);
  }
  el.append(style, nav);
  siteBase().then((base) => { for (const [a, href] of links) a.href = base + href + '/'; });
}
