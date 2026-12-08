// Navigation between the pages of a paper part split into one page per section.
//
// Bryan, 2026-12-07, on the white paper's Part 1: "Split into a page per subsection of Part 1." Its intro stays the
// part's own page and each section is a page under it, content/<part>/<section>.mdx, placed by its `order`. A page
// under the part with no `order` (a method page such as part-1/comfort-score.mdx) is a supporting page, not a
// section, and gets no navigation.
//
// Each section page carries the navigation from the mockup Bryan approved the same day: on a laptop a list of the
// part's sections in the left margin, with how far through the part the reader is and Previous / Next; on a phone a
// slim bar with the section's name that hides while the reader scrolls down and comes back on any scroll up
// (tool UX Fail Check 4), opening the list in a drawer. At the foot of the page, below laptop width, a Previous /
// Next pair is where the reader's eyes are when the section ends. The list is plain links, so it works before Web
// Awesome loads and with no script. The labels are each page's `crumb`, the short name its breadcrumb step also
// uses; Previous from the first section goes back to the part's intro.

import { esc } from "./html.mjs";

/** The parts split into a page per section, by address. */
export const SECTIONED = ["/transportation/safer-streets-whitepaper/part-1"];

const label = (p) => p.front.crumb || p.front.title;

/**
 * Where page `p` sits among its part's sections: {part, sections, index}, where `part` is the intro page, `sections`
 * the section pages in order and `index` p's place among them. Null for a page that is not a section (the intro
 * itself, a supporting page, an older version, any page outside SECTIONED).
 */
export function sectionsOf(p, pages) {
  if (p.version || typeof p.front.order !== "number") return null;
  const at = SECTIONED.find((a) => p.path.startsWith(`${a}/`) && !p.path.slice(a.length + 1).includes("/"));
  if (!at) return null;
  const part = pages.find((x) => x.path === at && !x.version);
  if (!part) return null;
  const sections = pages
    .filter((x) => !x.version && typeof x.front.order === "number" && x.path.startsWith(`${at}/`) && !x.path.slice(at.length + 1).includes("/"))
    .sort((a, b) => a.front.order - b.front.order || a.path.localeCompare(b.path));
  return { part, sections, index: sections.findIndex((x) => x.path === p.path) };
}

const list = (nav) =>
  `<ol class="sec-list">${nav.sections
    .map((s, i) => `<li><a href="${s.path}"${i === nav.index ? ' aria-current="page"' : ""} title="${esc(s.front.title)}"><span class="n">${i + 1}</span><span class="t">${esc(label(s))}</span></a></li>`)
    .join("\n")}</ol>`;

/** The previous and next pages, as {href, label}: before the first section is the intro, after the last nothing. */
export function neighbours(nav) {
  const prev = nav.index > 0 ? nav.sections[nav.index - 1] : nav.part;
  const next = nav.sections[nav.index + 1] || null;
  return {
    prev: { href: prev.path, label: prev === nav.part ? `${label(nav.part)} intro` : label(prev) },
    next: next && { href: next.path, label: label(next) },
  };
}

export const SECTION_NAV_CSS = `<style>
/* Section navigation (src/section-nav.mjs). Laptop: a rail in the left gutter, always on screen. */
.sec-rail { position: fixed; top: 96px; left: max(16px, calc(50% - 606px)); width: 236px; max-height: calc(100vh - 120px); overflow: auto;
  font-size: .86rem; line-height: 1.3; display: none; z-index: 5; }
.sec-rail .lbl { margin: 0 0 8px 10px; font-size: .72rem; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.sec-rail .lbl a { color: inherit; text-decoration: none; }
.sec-rail .lbl a:hover { color: var(--ink); text-decoration: underline; }
.sec-rail wa-progress-bar, .sec-bar wa-progress-bar { --track-height: 3px; }
.sec-rail wa-progress-bar { margin: 0 0 10px 10px; }
.sec-list { list-style: none; margin: 0; padding: 0; }
.sec-list li { margin: 0; }
.sec-list a { display: flex; gap: 8px; padding: 6px 10px; border-left: 2px solid var(--rule); color: var(--muted); text-decoration: none; }
.sec-list a:hover { color: var(--ink); background: var(--raised); }
.sec-list a .n { font-variant-numeric: tabular-nums; min-width: 1.2em; color: var(--muted); opacity: .7; }
.sec-list a[aria-current="page"] { border-left-color: var(--seq-3); color: var(--ink); font-weight: 600; background: var(--seq-3-soft); }
.sec-list a[aria-current="page"] .n { color: var(--seq-3); opacity: 1; }
.sec-rail { transition: opacity .2s ease; }
.sec-rail.under { opacity: 0; pointer-events: none; }
.sec-rail .pn { display: flex; gap: 6px; margin: 12px 0 0 10px; }
/* Phone and narrow screens: one slim bar that hides while reading down and comes back on any scroll up. */
.sec-bar { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 6px; padding: 6px 0; margin: 0 0 12px;
  background: color-mix(in srgb, var(--paper) 94%, transparent); backdrop-filter: blur(6px); border-bottom: 1px solid var(--rule);
  transition: transform .2s ease; }
.sec-bar.away { transform: translateY(-110%); }
.sec-bar .cur { flex: 1; min-width: 0; }
.sec-bar .cur::part(base) { justify-content: flex-start; }
.sec-bar .cur::part(label) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sec-bar .cur .n { color: var(--muted); font-variant-numeric: tabular-nums; margin-right: 6px; }
.sec-bar wa-progress-bar { position: absolute; left: 0; right: 0; bottom: -1px; --track-height: 2px; }
wa-drawer.sec-drawer::part(body) { padding-top: 0; }
wa-drawer.sec-drawer .sec-list a { padding: 12px 10px; font-size: 1rem; }
wa-drawer.sec-drawer:not(:defined) { display: none; }
/* The end of the page: where to go next, below laptop width (the rail carries it on a laptop). */
.sec-pager { display: flex; justify-content: space-between; gap: 12px; margin: 32px 0 8px; padding-top: 16px; border-top: 1px solid var(--rule); }
.sec-pager a { display: flex; flex-direction: column; max-width: 48%; text-decoration: none; color: var(--accent); font-weight: 600; }
.sec-pager a small { color: var(--muted); font-weight: 400; font-size: .8rem; }
.sec-pager a.next { margin-left: auto; text-align: right; }
@media (min-width: 1180px) { .sec-rail { display: block; } .sec-bar, .sec-pager { display: none !important; } }
</style>`;

// The bar hides on a scroll down past its own place and returns on any scroll up; the progress bars show how far
// through the whole part the reader is (sections before this one, plus the share of this page read).
const SCRIPT = `<script>
(function () {
  var nav = document.querySelector("[data-sec-nav]");
  if (!nav) return;
  var idx = +nav.dataset.index, count = +nav.dataset.count;
  var bar = document.querySelector(".sec-bar"), drawer = document.querySelector(".sec-drawer");
  var lastY = scrollY, barTop = bar ? bar.getBoundingClientRect().top + scrollY : 0;
  function update() {
    var y = scrollY, max = document.documentElement.scrollHeight - innerHeight;
    var frac = max > 0 ? Math.min(1, Math.max(0, y / max)) : 1;
    document.querySelectorAll(".sec-prog").forEach(function (p) { p.value = Math.round(100 * (idx + frac) / count); });
    if (bar) {
      if (y > lastY + 4 && y > barTop + 60) bar.classList.add("away");
      else if (y < lastY - 4) bar.classList.remove("away");
    }
    lastY = y;
  }
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  update();
  // A map story or a wide figure takes the screen's whole width, so the rail steps aside while one is in view rather
  // than cover it, and comes back when it has scrolled away.
  var rail = document.querySelector(".sec-rail"), wide = document.querySelectorAll(".sm-story, iframe.md-embed.wide, .fig.wide");
  if (rail && wide.length && "IntersectionObserver" in window) {
    var seen = new Set();
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { e.isIntersecting ? seen.add(e.target) : seen.delete(e.target); });
      rail.classList.toggle("under", seen.size > 0);
    }, { rootMargin: "-80px 0px -40% 0px" });
    wide.forEach(function (el) { io.observe(el); });
  }
  var open = document.querySelector("[data-open-sections]");
  if (open && drawer) open.addEventListener("click", function () { drawer.open = true; });
})();
</script>`;

/** The navigation's markup for a section page, {top, bottom, script}: top goes under the title, bottom at the page end. */
export function sectionNav(nav) {
  const { prev, next } = neighbours(nav);
  const n = nav.sections.length;
  const partLabel = esc(label(nav.part));
  const cur = nav.sections[nav.index];
  const prevBtn = (size) => `<wa-button size="small" appearance="outlined" href="${prev.href}"${size ? ' aria-label="Previous section"' : ""}>${size ? '<wa-icon name="chevron-left"></wa-icon>' : `<wa-icon slot="start" name="arrow-left"></wa-icon>Previous`}</wa-button>`;
  const nextBtn = (size) => next
    ? `<wa-button size="small" appearance="outlined" href="${next.href}"${size ? ' aria-label="Next section"' : ""}>${size ? '<wa-icon name="chevron-right"></wa-icon>' : `Next<wa-icon slot="end" name="arrow-right"></wa-icon>`}</wa-button>`
    : "";
  const top = `<nav class="sec-rail" aria-label="Sections of ${partLabel}" data-sec-nav data-index="${nav.index}" data-count="${n}">
<p class="lbl"><a href="${nav.part.path}">${partLabel}</a> &middot; ${n} sections</p>
<wa-progress-bar class="sec-prog" value="${Math.round((100 * nav.index) / n)}" label="How far through ${partLabel}"></wa-progress-bar>
${list(nav)}
<div class="pn">${prevBtn(false)}${nextBtn(false)}</div>
</nav>
<div class="sec-bar" role="navigation" aria-label="Sections of ${partLabel}">
<wa-button class="cur" size="small" appearance="plain" data-open-sections with-caret><span class="n">${nav.index + 1}/${n}</span>${esc(label(cur))}</wa-button>
${prevBtn(true)}${nextBtn(true)}
<wa-progress-bar class="sec-prog" value="${Math.round((100 * nav.index) / n)}" label="How far through ${partLabel}"></wa-progress-bar>
</div>
<wa-drawer class="sec-drawer" label="${partLabel} sections" placement="bottom" light-dismiss>
${list(nav)}
</wa-drawer>`;
  const bottom = `<nav class="sec-pager" aria-label="Previous or next section">
<a class="prev" href="${prev.href}"><small>Previous</small>${esc(prev.label)}</a>
${next ? `<a class="next" href="${next.href}"><small>Next</small>${esc(next.label)}</a>` : ""}
</nav>`;
  return { top, bottom, script: SCRIPT };
}
