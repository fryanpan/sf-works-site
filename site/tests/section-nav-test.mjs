#!/usr/bin/env node
// Tests the white paper's Part 1 split into a page per section (site/src/section-nav.mjs): every section page
// exists, each one's navigation lists all the sections in order with itself marked current, and Previous / Next link
// to the pages either side (the first section's Previous to the Part 1 intro, the last with no Next). The intro lists
// every section in its own text, and supporting pages under Part 1 (no `order`) carry no section navigation.
//
//   node site/tests/section-nav-test.mjs
//
// Part of `npm run check` in site/. Bryan, 2026-12-07: "Split into a page per subsection of Part 1."
import assert from "node:assert/strict";
import path from "node:path";
import { parseHTML } from "linkedom";

import { ROOT } from "../scripts/lib/repo.mjs";
const { mdPages, renderPage } = await import(path.join(ROOT, "site", "src", "md-pages.mjs"));
const { SECTIONED, sectionsOf, neighbours } = await import(path.join(ROOT, "site", "src", "section-nav.mjs"));

const PART = "/transportation/safer-streets-whitepaper/part-1";
// The sections in reading order, by address. A new section, or a change in order, is a change here too.
const EXPECTED = [
  "surveys", "costs", "data-driven-approach", "comfort", "transit",
  "convenience", "through-traffic", "injuries", "whats-next",
].map((s) => `${PART}/${s}`);

assert.ok(SECTIONED.includes(PART), "Part 1 is a sectioned part");
const pages = mdPages();
const part = pages.find((p) => p.path === PART);
assert.ok(part, "the Part 1 intro page is built");

// Every section page exists, with a unique order.
const sections = pages.filter((p) => sectionsOf(p, pages));
assert.deepEqual(sections.map((p) => p.path).sort(), [...EXPECTED].sort(), "the section pages are exactly the expected ones");
const orders = sections.map((p) => p.front.order);
assert.equal(new Set(orders).size, orders.length, "no two sections share an order");
assert.deepEqual(sectionsOf(sections[0], pages).sections.map((p) => p.path), EXPECTED, "sections sort by their order");

const doc = (html) => parseHTML(html).document;
const hrefs = (els) => [...els].map((a) => a.getAttribute("href"));

for (const [i, at] of EXPECTED.entries()) {
  const p = pages.find((x) => x.path === at);
  const d = doc(renderPage(p, { feedbackOn: false }));
  const rail = d.querySelector("nav.sec-rail");
  assert.ok(rail, `${at}: has the section rail`);
  assert.deepEqual(hrefs(rail.querySelectorAll(".sec-list a")), EXPECTED, `${at}: the rail lists every section in order`);
  assert.deepEqual(hrefs(d.querySelectorAll("sl-drawer.sec-drawer .sec-list a")), EXPECTED, `${at}: the phone drawer lists every section in order`);
  const current = [...rail.querySelectorAll('.sec-list a[aria-current="page"]')];
  assert.equal(current.length, 1, `${at}: one section is current`);
  assert.equal(current[0].getAttribute("href"), at, `${at}: the current section is this page`);
  assert.ok(d.querySelector(".sec-bar [data-open-sections]"), `${at}: has the phone bar's section button`);

  const prev = i === 0 ? PART : EXPECTED[i - 1];
  const next = EXPECTED[i + 1] ?? null;
  // Previous / Next at the page end are the doc's own <PrevNext> line, so the board shows and edits them.
  assert.match(p.body, /^<PrevNext\b/m, `${at}: the doc carries its <PrevNext> line`);
  const pager = d.querySelector("nav.sec-pager");
  assert.equal(pager.querySelector("a.prev").getAttribute("href"), prev, `${at}: Previous at the page end goes to ${prev}`);
  assert.equal(pager.querySelector("a.next")?.getAttribute("href") ?? null, next, `${at}: Next at the page end goes to ${next}`);
  // Bryan, 2026-12-11, on the left navigation: "you don't need next/prev there" and its title "Should just say
  // 'Table of Contents'"; and it was "too close to the body", so it needs 1280px before it shows.
  assert.equal(rail.querySelectorAll("sl-button, wa-button").length, 0, `${at}: no Previous / Next in the left navigation`);
  assert.equal(rail.querySelector(".lbl").textContent, "Table of Contents", `${at}: the left navigation's title`);
  const css = renderPage(p, { feedbackOn: false });
  const [, off, width] = /\.sec-rail \{[^}]*left: max\(16px, calc\(50% - (\d+)px\)\); width: (\d+)px/.exec(css);
  assert.ok(off - width - 337 >= 56, `${at}: at least 56px between the left navigation and the text`);
  const { prev: np, next: nn } = neighbours(sectionsOf(p, pages));
  assert.equal(np.href, prev);
  assert.equal(nn?.href ?? null, next);
}

// The intro lists every section in its own text, and carries no rail of its own (its list is the same thing).
{
  const d = doc(renderPage(part, { feedbackOn: false }));
  assert.equal(d.querySelector("nav.sec-rail"), null, "the intro has no section rail");
  const linked = hrefs([...d.querySelectorAll("article a")].filter((a) => !a.closest("nav.sec-pager"))).filter((h) => EXPECTED.includes(h));
  assert.deepEqual(linked, EXPECTED, "the intro links every section in order");
  // Bryan, 2026-12-09: "Part 1 should have a next". The intro ends on a Next link to the first section, and no Previous.
  const pager = d.querySelector("nav.sec-pager");
  assert.ok(pager, "the intro ends with a pager");
  assert.deepEqual(hrefs(pager.querySelectorAll("a.next")), [EXPECTED[0]], "the intro's Next goes to the first section");
  assert.equal(pager.querySelector("a.prev"), null, "the intro has no Previous");
}

// Bryan, 2026-12-10, on the front page: "add in the bar that goes to the next page and starts Part 1".
{
  const front = pages.find((p) => p.path === path.posix.dirname(PART));
  const next = doc(renderPage(front, { feedbackOn: false })).querySelectorAll("nav.sec-pager a.next");
  assert.deepEqual(hrefs(next), [PART], "the front page's Next goes to Part 1");
}

// Bryan, 2026-12-11: the front page's and Part 1's Next ran into the next title, unstyled, and section pages hid theirs
// on a laptop. Every page with a pager carries the pager's styles, keeps Next and its title apart, and never hides it.
for (const at of [path.posix.dirname(PART), PART, ...EXPECTED]) {
  const html = renderPage(pages.find((p) => p.path === at), { feedbackOn: false });
  assert.match(html, /nav\.sec-pager a\.next \{[^}]*background: var\(--seq-3\)/, `${at}: the Next card is styled`);
  assert.doesNotMatch(html, /\.sec-pager[^{}]*\{[^}]*display:\s*none/, `${at}: no rule hides Previous / Next`);
  for (const a of doc(html).querySelectorAll("nav.sec-pager a")) {
    const [w, t] = [a.querySelector(".w"), a.querySelector(".t")];
    assert.ok(w && t && t.textContent.trim(), `${at}: the link has its word and its title`);
    assert.equal(a.textContent.trim(), `${w.textContent} ${t.textContent}`, `${at}: a space parts "${w.textContent}" from the title`);
  }
}

// Bryan, 2026-12-11: Previous and Next each take half, with mirrored arrows; and no automatic "More On" list.
{
  const html = renderPage(pages.find((p) => p.path === EXPECTED[0]), { feedbackOn: false });
  for (const side of ["prev", "next"]) assert.match(html, new RegExp(`sec-pager a\\.${side} \\{ flex: 1 1 0;`), `${side} takes half`);
  assert.match(html, /a\.prev::before \{ content: "\\2190"/, "Previous has a left arrow");
  assert.match(html, /a\.next::after \{ content: "\\2192"/, "Next has a right arrow");
  const { DIRECTORY_MARK } = await import("../src/layout.mjs");
  const { fillDirectory } = await import("../src/directory.mjs");
  const listed = pages.filter((p) => p.path.startsWith(path.posix.dirname(PART))).map((p) => ({ path: p.path, title: p.front.title }));
  for (const at of [path.posix.dirname(PART), PART]) assert.equal(fillDirectory(DIRECTORY_MARK, at, listed), "", `${at}: no automatic list of pages`);
}

// A supporting page under Part 1 (no order) carries no section navigation.
for (const p of pages.filter((x) => x.path.startsWith(`${PART}/`) && typeof x.front.order !== "number")) {
  assert.equal(sectionsOf(p, pages), null, `${p.path}: not a section`);
  assert.equal(doc(renderPage(p, { feedbackOn: false })).querySelector("nav.sec-rail"), null, `${p.path}: no section rail`);
}

// Every section page loads Shoelace, whose components the navigation uses, exactly once (the layout's, for the
// breadcrumbs), or the rail's Previous / Next and the phone drawer are inert elements; and no second component
// library, which put the story pages over the site's script budget.
for (const at of EXPECTED) {
  const html = renderPage(pages.find((x) => x.path === at), { feedbackOn: false });
  assert.equal((html.match(/shoelace-autoloader\.js/g) || []).length, 1, `${at}: Shoelace loads once`);
  // (a map story's own buttons may be Web Awesome's, as the injury story's are)
  const navWa = doc(html).querySelectorAll(["rail", "bar", "drawer"].flatMap((c) => ["button", "drawer", "progress-bar"].map((e) => `.sec-${c} wa-${e}, wa-${e}.sec-${c}`)).join(", "));
  if (!/<sl-drawer/.test(html) || navWa.length) assert.fail(`${at}: the navigation uses Shoelace's components`);
  if (!/data-sec-nav/.test(html) || (!/MapStory|sm-story/.test(html) && /webawesome\.loader/.test(html))) assert.fail(`${at}: a section page without a story loads no Web Awesome`);
}

// The pages with a map story still draw it, with the navigation beside it.
// Each story's takeaways are a quote box right after it, never hidden behind it (Bryan, 2026-12-10: "I don't want key
// learnings or asks to be hidden ... move all Key Learnings and Key Asks back into the articles as 'quote' boxes").
for (const s of ["comfort", "transit", "convenience"]) {
  const html = renderPage(pages.find((x) => x.path === `${PART}/${s}`), { feedbackOn: false });
  assert.match(html, /class="[^"]*\bmap-story\b|data-story|scrollama/i, `${s}: the map story is drawn`);
  assert.match(html, /class="sec-rail"/, `${s}: with the section rail`);
  const d = doc(html);
  assert.equal(d.querySelector(".sm-learn"), null, `${s}: no panel behind the story`);
  let n = d.querySelector(".sm-story").nextElementSibling;
  if (n?.matches("p.tool-code")) n = n.nextElementSibling;   // the story's Code link (src/tool-code.mjs) sits under it
  // the comfort section's are a plain Key Learnings section (Bryan's edit, 2026-12-11)
  assert.equal(n?.tagName, s === "comfort" ? "H2" : "BLOCKQUOTE", `${s}: the takeaways right after the story`);
  assert.match(n.textContent.trim(), /^Key (Learnings|Asks?)\b/, `${s}: the box says what it is`);
  if (n.tagName === "H2") n = n.nextElementSibling;
  assert.ok(n.querySelectorAll("li").length >= 3, `${s}: the box lists the takeaways`);
}

// No section page prints board syntax as text, and the wide traffic map frames wide (::scratch{... wide}), with the
// rail set to step aside while a wide figure or map story is in view.
for (const at of EXPECTED) {
  const html = renderPage(pages.find((x) => x.path === at), { feedbackOn: false });
  assert.doesNotMatch(html, /::scratch/, `${at}: every ::scratch line is drawn`);
}
{
  const html = renderPage(pages.find((x) => x.path === `${PART}/through-traffic`), { feedbackOn: false });
  assert.match(html, /<iframe class="md-embed wide"[^>]*data-block="side-street-traffic"/, "the side-street map frames wide");
  assert.match(html, /\.sec-rail\.under/, "the rail steps aside for wide figures");
}

// The map section was folded into Convenient Safe Routes (Bryan, 2026-12-07: "Merge this with 1.7"), and its old
// address sends readers to the heading the map story sits under there, which must exist on the page.
{
  const conv = doc(renderPage(pages.find((x) => x.path === `${PART}/convenience`), { feedbackOn: false }));
  assert.ok(!pages.some((x) => x.path === `${PART}/convenience-map`), "no separate map section page");
  const moved = await import("../src/pages/whitepaper-part-1-convenience-map-moved.mjs");
  assert.equal(moved.path, `${PART}/convenience-map`);
  const [to, id] = moved.redirect.split("#");
  assert.equal(to, `${PART}/convenience`);
  assert.ok(conv.querySelector(`#${id}`), `the old map address lands on a heading that exists (#${id})`);
  assert.ok(moved.render().includes(`content="0; url=${moved.redirect}"`));
}

// In a board doc the same links sit under the editor's own link style (blue, underlined); the doc's component marks its
// colours to win over it (Bryan, 2026-12-11: "Make the styling in mdx docs match on site").
{
  const css = (await import("node:fs")).readFileSync(path.join(ROOT, "site/content/transportation/safer-streets-whitepaper/components/prev-next.mjs"), "utf8");
  assert.match(css, /nav\.pn-links a \{[^}]*text-decoration: none !important/);
  assert.match(css, /nav\.pn-links a\.next, nav\.pn-links a\.next span \{ color: #fff !important/);
  assert.match(css, /nav\.pn-links a\.prev \{[^}]*color: #15181c !important/);
}

console.log(`section-nav-test: ok (${EXPECTED.length} sections)`);
