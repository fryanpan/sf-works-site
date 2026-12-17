// The site's link to code: a small button with the GitHub mark and "Open in GitHub", opening the file or folder in a
// new tab. Bryan, 2026-12-15: "For all links to code, can you use a github icon and "Open in Github" call to action
// and make that a standard component."
//
// page() (src/layout.mjs) runs githubLinks() over every page body, so a link to our code written anywhere, in a board
// .mdx doc or a page module, comes out as this component without its author doing anything. The rule for the link's
// own words:
//   - words that only point at the link ("here", "(more details here)", "source", "code") are replaced by the button;
//   - any other words ("My script", "lib/comfort.py", "open source") stay as plain text, with the button after them,
//     so the sentence still reads.
// Only links into our own repositories (github.com/fryanpan/...) count as code, and not the LICENSE file. Another organisation's wiki page or
// data file on GitHub is a source like any other and keeps its ordinary link.
//
// API:
//   GITHUB_LINK_CSS     the button's styles; part of the site stylesheet (CSS in src/layout.mjs)
//   githubLink(url)     the button for one URL
//   githubLinks(html)   rewrites every <a> to our code in an HTML string into the button

/** The Octicon mark-github, 16px (primer.style/octicons, MIT), in the text colour. */
export const GITHUB_MARK = `<svg class="gh-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>`;

// Inline, one line high and never split, so it sits in a sentence, a footnote or a table cell without moving the
// text around it; it wraps onto the next line as a whole on a narrow phone. Light theme only, from the site's tokens,
// styled as the share button is (.share-btn): raised background, rule border, ink text, accent border on hover.
export const GITHUB_LINK_CSS = `
a.gh-link { display: inline-flex; align-items: center; gap: 0.35em; white-space: nowrap; vertical-align: baseline;
  padding: 0 0.5em; border: 1px solid var(--rule, #dfe3e9); border-radius: 6px; background: var(--raised, #f4f6f8);
  color: var(--ink, #15181c); font-family: "Public Sans", ui-sans-serif, system-ui, sans-serif; font-size: 0.85em;
  font-weight: 600; font-style: normal; line-height: 1.6; text-decoration: none; }
a.gh-link:hover { border-color: var(--accent, #b3202c); }
a.gh-link .gh-mark { width: 1em; height: 1em; flex: none; display: block; }
`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Whether a URL is our code on GitHub: github.com/fryanpan/<repo>, with or without a tree/blob path. */
export const isCodeUrl = (url) => /^https?:\/\/(?:www\.)?github\.com\/fryanpan\/[^/?#\s"]+/i.test(String(url).replace(/&amp;/g, "&"));

/** The button for one URL (an already-escaped href is fine: & is not escaped twice). */
export function githubLink(url) {
  const href = esc(String(url).replace(/&amp;/g, "&"));
  return `<a class="gh-link" href="${href}" target="_blank" rel="noopener">${GITHUB_MARK}<span>Open in GitHub</span></a>`;
}

// Link words that only point at the link, compared lower case with brackets and punctuation removed.
const POINTERS = new Set([
  "here", "more here", "details here", "more details here", "more details", "details", "more", "see here",
  "source", "source code", "the source", "the code", "code", "see the code", "github", "on github", "open in github",
  "view on github", "view source",
]);
const pointerOnly = (text) => POINTERS.has(text.toLowerCase().replace(/[()[\].,:;!?]/g, " ").replace(/\s+/g, " ").trim());

// The licence is named, not opened as code: the footer's "MIT license" stays an ordinary link.
const LICENSE = /\/blob\/[^/]+\/LICENSE$/;
// The href may be in double or single quotes (a generator's HTML inside a JSON string uses single).
const ANCHOR = /<a\b([^>]*?)\shref=(?:"([^"]*)"|'([^']*)')([^>]*)>([\s\S]*?)<\/a>/gi;

/** Every <a> to our code in an HTML string, as the button (see the rule above). Idempotent. */
export function githubLinks(html) {
  return String(html).replace(ANCHOR, (whole, pre, dq, sq, post, inner) => {
    const href = dq ?? sq;
    if (!isCodeUrl(href) || LICENSE.test(href) || /\bclass=["'][^"']*\bgh-link\b/.test(pre + post) || /<a\b/i.test(inner)) return whole;
    const text = inner.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
    if (!text || pointerOnly(text)) return githubLink(href);
    return `${inner} ${githubLink(href)}`;
  });
}
