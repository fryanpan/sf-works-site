// The site's info icon: a small (i) button beside a section header, and a Web Awesome popover anchored to it that
// holds a short line per item in the section, each with its source link (Bryan, 2026-12-13: "Please have a standard
// implementation for info icons. They should use a well designed standard web.awesome popover. Not change the page
// layout and introduce new elements?!", then "Too noisy. Please only have an (i) on the headers").
//
// The popover floats over the page in the browser's top layer, so opening it moves nothing in the panel. Web Awesome's
// popover closes on a click outside it and on Escape, returns focus to the button, and flips to stay on screen
// (webawesome.com/docs/components/popover, read 2026-12-13). Until Web Awesome has loaded, the popover's content is
// hidden, so it never shows in the page's flow.
//
// API:
//   WA_HEAD                       the Web Awesome theme and autoloader, for the page's <head> (the version the Street
//                                 Safety map loads, so one version across the site)
//   INFO_ICON_CSS                 the button's and popover's styles, for a <style> block
//   infoButton(id, label)         the (i) button; id must be unique on the page, label names the section
//   infoPopover(id, items)        the popover for button id; items are HTML strings, one short line each
//   infoIcon(id, label, items)    both, for a header that can hold them together
// The popover must be in the document after its button (Web Awesome attaches it to the element named by `for` when it
// connects), so a page that builds its header in script inserts the popover after the button.

export const WA = "https://cdn.jsdelivr.net/npm/@awesome.me/webawesome@3.14.0/dist-cdn";

export const WA_HEAD = `<link rel="stylesheet" href="${WA}/styles/themes/default.css">
<script type="module" src="${WA}/webawesome.loader.js"></script>`;

export const INFO_ICON_CSS = `
/* The icon sits on the header's own line, right after its last word, centred on the text: an em box in the header's
   font, lowered so its middle meets the middle of a capital (about 0.35em above the baseline), a 0.3em gap, no margin
   above or below. infoButton() joins it to the word before it (U+2060), so it never wraps onto a line alone. */
.ii { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; flex: none;
  width: 1.15em; height: 1.15em; margin: 0 0 0 0.3em; padding: 0; vertical-align: -0.22em;
  border: 1px solid #9aa3ad; border-radius: 50%; background: #fff; color: #4b5563; font-size: inherit; line-height: 1; cursor: pointer; }
.ii > span { font: italic 600 0.75em/1 Georgia, serif; text-transform: none; letter-spacing: 0; }
.ii:hover, .ii[aria-expanded="true"] { border-color: #4b5563; color: #15181c; }
.ii:focus-visible { outline: 2px solid #4269d0; outline-offset: 2px; }
wa-popover:not(:defined) { display: none; }
wa-popover.ii-pop { --max-width: min(300px, calc(100vw - 24px)); font: 13px/1.4 system-ui, -apple-system, sans-serif; color: #15181c; text-transform: none; letter-spacing: 0; font-weight: 400; }
wa-popover.ii-pop::part(body) { padding: 10px 12px; }
.ii-pop ul { margin: 0; padding: 0; list-style: none; }
.ii-pop li + li { margin-top: 6px; }
.ii-pop a { color: inherit; }
`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function infoButton(id, label) {
  return `\u2060<button type="button" class="ii" id="${esc(id)}" aria-label="About ${esc(label)}"><span aria-hidden="true">i</span></button>`;
}

export function infoPopover(id, items) {
  return `<wa-popover for="${esc(id)}" class="ii-pop" placement="bottom-start" distance="6"><ul>${items.map((t) => `<li>${t}</li>`).join("")}</ul></wa-popover>`;
}

export function infoIcon(id, label, items) {
  return infoButton(id, label) + infoPopover(id, items);
}
