// The front page: four recent articles, each with a graphic, and in the header two menus, Dashboards and Topics, and a
// link to every article (pages/articles.mjs).
//
// Bryan, 2026-12-09: "I want to include a key photo or especially engaging chart as the graphic for each article. And
// have the front page be more of a gallery of ~5 recent articles and have clean navigation access to dashboards and
// topic areas." And on 2026-12-10: "just make the dashboard and topics dropdowns at the top."
//
// The cards are set here by hand, newest first, the first one large. `date` is when the article's words last changed,
// not its data, and `updated` marks one changed since it was first published. Each graphic is static/front/<img>.webp,
// 800 by 500. tests/front-page-test.mjs checks the list and tests/front-page-browser-test.mjs the page in a browser.

import fs from "node:fs";
import nodePath from "node:path";
import { page } from "../layout.mjs";
import { esc } from "../html.mjs";
import { codeLink } from "../tool-code.mjs";
import { pathShown, SHOW_HIDDEN } from "../features.mjs";

export const path = "/";
export const file = "index.html";

const T = "/transportation";
const W = `${T}/safer-streets-whitepaper`;

export const CARDS = [
  { img: "injuries", href: `${W}/`, title: "Safer Streets Using a Community-wide Approach", note: "Early Preview",
    line: "Why San Francisco's street safety process has failed, and what to do instead.", date: "2026-12-09", updated: true,
    alt: "Heat map of where people are severely hurt or killed on San Francisco streets, darkest downtown and in the Tenderloin and Mission" },
  { img: "comfort", href: `${W}/part-1/comfort/`, title: "How Many People Feel Comfortable Walking or Biking Here?",
    line: "Purple corners feel comfortable to most people. Orange ones don't.", date: "2026-12-09", updated: true,
    alt: "Map of San Francisco intersections colored by the share of people comfortable walking there" },
  { img: "muni", href: `${W}/part-1/transit/`, title: "Transit Convenience by Community",
    line: "Which neighborhoods ride the most crowded buses.", date: "2026-12-09", updated: true,
    alt: "Map of Muni bus lines colored by how often buses are at standing room or fuller at rush hour" },
  { img: "convenience", href: `${W}/part-1/convenience/`, title: "Can People Travel Fast Enough on Safe Routes?",
    line: "Where we can get around without driving, trip by trip.", date: "2026-12-09", updated: true,
    alt: "Eight small maps of San Francisco showing the share of people with a competitive option to driving for each kind of trip" },
];

// The header's menus. Production shows only Dashboards, since transportation is the only topic (Bryan, 2026-12-16:
// "take off the topics from the SF Works site"); staging keeps Topics. Dashboards are the tools, each with a Code link to its folder in the repo (src/tool-code.mjs); a topic opens its main article.
export const MENUS = [
  ["Dashboards", [
    ["Street Safety", `${T}/street-safety/`],
    ["Walking and Biking Comfort", `${T}/comfort-map/`],
    ["Muni", `${T}/muni/`],
    ["Safe and Convenient Trips", `${T}/convenience-map/`],
    ["Rush-Hour Traffic", `${T}/side-street-traffic/`],
    ["Repaving Projects", `${T}/bike/projects/`],
  ]],
  ["Topics", [
    ["Street Safety", `${W}/`],
    ["Muni", `${W}/part-1/transit/`],
    ["Walking and Biking", `${T}/bike/`],
    ["Getting Around Without a Car", `${T}/how-residents-travel/`],
    ["Car Traffic", `${W}/part-1/through-traffic/`],
    ["What People Want", `${T}/what-people-want/`],
  ]],
];

// A button and the list it shows (the W3C's disclosure navigation pattern): plain links, so Tab moves through them.
const menu = ([label, links]) => {
  const id = `menu-${label.toLowerCase()}`;
  return `<div class="hm"><button type="button" class="hm-btn" aria-expanded="false" aria-controls="${id}">${label}</button><ul class="hm-list" id="${id}" hidden>${links
    .filter(([, href]) => pathShown(href)).map(([t, href]) => `<li><a href="${href}">${esc(t)}</a>${label === "Dashboards" ? codeLink(href) : ""}</li>`).join("")}</ul></div>`;
};

const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const card = (c, i) => `<a class="card${i ? "" : " lead"}" href="${c.href}">
<img src="/front/${c.img}.webp" width="800" height="500" alt="${esc(c.alt)}"${i ? ' loading="lazy"' : ' fetchpriority="high"'}>
<span class="txt"><h2 class="t">${esc(c.title)}${c.note ? ` <span class="dr">(${c.note})</span>` : ""}</h2><span class="w">${esc(c.line)}</span><span class="m">${c.updated ? "Updated " : ""}<time datetime="${c.date}">${shortDate(c.date)}</time></span></span></a>`;

const CSS = `<style>
.wrap { max-width: 1080px; padding-bottom: 40px; }
.masthead { margin-bottom: 18px; align-items: center; }
.masthead nav { gap: 4px; }
.hm { position: relative; }
.hm-btn { font: inherit; color: var(--ink); background: none; border: 0; border-radius: 6px; padding: 0 10px; min-height: 44px; cursor: pointer; }
.hm-link { display: inline-flex; align-items: center; color: var(--ink); text-decoration: none; border-radius: 6px; padding: 0 10px; min-height: 44px; }
.hm-link:hover { background: var(--raised); }
.hm-link:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.hm-btn::after { content: ""; display: inline-block; width: 6px; height: 6px; margin: 0 0 3px 7px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.hm-btn[aria-expanded="true"]::after { transform: rotate(225deg); margin-bottom: 0; }
.hm-btn:hover, .hm-btn[aria-expanded="true"] { background: var(--raised); }
.hm-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.hm-list { position: absolute; z-index: 20; top: 100%; left: 0; margin: 4px 0 0; padding: 6px; list-style: none; min-width: 310px; background: var(--paper); border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12); }
.hm-list[hidden] { display: none; }
.hm-list a { display: flex; align-items: center; min-height: 44px; padding: 0 12px; border-radius: 6px; color: var(--ink); text-decoration: none; }
.hm-list li { display: flex; }
.hm-list li > a:first-child { flex: 1; }
.hm-list a.gh-link { align-self: center; min-height: 0; padding: 0 0.5em; margin-right: 6px; }
.hm-list a.gh-link:hover { background: var(--raised); }
.hm-list a:hover { background: var(--raised); }
.hm-list a:focus-visible { outline-offset: -2px; }
h1.intro { font-size: clamp(1.15rem, 2vw, 1.35rem); line-height: 1.3; margin: 0 0 18px; font-weight: 600; text-wrap: pretty; }
.gallery { display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px 18px; }
.card { display: block; text-decoration: none; color: var(--ink); }
.card img { display: block; width: 100%; height: auto; aspect-ratio: 8 / 5; object-fit: cover; border: 1px solid var(--rule); border-radius: 6px; }
.card:hover img { border-color: var(--accent); }
.card:hover .t { text-decoration: underline; text-underline-offset: 2px; text-decoration-color: var(--accent); }
.card .t { font-size: 1.02rem; line-height: 1.25; margin: 9px 0 0; letter-spacing: normal; text-wrap: pretty; }
.card .dr { font-weight: 400; color: var(--muted); }
.card .w { display: block; font-size: 0.9rem; line-height: 1.4; margin-top: 4px; }
.card .m { display: block; font-size: 0.82rem; color: var(--muted); margin-top: 3px; }
.card.lead { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; gap: 26px; align-items: center; }
.card.lead .t { font-size: 1.65rem; line-height: 1.15; margin-top: 0; }
.card.lead .w { font-size: 1.02rem; margin-top: 8px; }
.card.lead .m { margin-top: 8px; }
.card.lead img { aspect-ratio: 16 / 8; }
.map-credit { border-top: 1px solid var(--rule); padding-top: 10px; margin: 28px 0 0; font-size: 0.75rem; color: var(--muted); }
@media (max-width: 820px) { .gallery { grid-template-columns: 1fr 1fr; } }
@media (max-width: 560px) {
  .masthead { gap: 6px; position: relative; flex-wrap: nowrap; }
  .masthead nav { gap: 0; flex-wrap: nowrap; }
  .hm { position: static; }
  .hm-btn { padding: 0 5px; font-size: 0.9rem; white-space: nowrap; }
  .hm-link { padding: 0 5px; font-size: 0.9rem; }
  .hm-list { left: 0; right: 0; min-width: 0; }
  .gallery { grid-template-columns: 1fr; gap: 24px; }
  .card.lead { display: block; }
  .card.lead img { aspect-ratio: 8 / 5; }
  .card.lead .t { font-size: 1.3rem; margin-top: 9px; }
  .card.lead .w { font-size: 0.95rem; margin-top: 4px; }
}
</style>`;

// One menu open at a time. Escape closes it and returns to its button; a click elsewhere, or tabbing past it, closes it.
const JS = `<script>
(function () {
  var btns = [].slice.call(document.querySelectorAll(".hm-btn"));
  function list(b) { return document.getElementById(b.getAttribute("aria-controls")); }
  function set(b, on) { b.setAttribute("aria-expanded", String(on)); list(b).hidden = !on; }
  btns.forEach(function (b) {
    b.addEventListener("click", function () {
      var on = b.getAttribute("aria-expanded") !== "true";
      btns.forEach(function (x) { set(x, x === b && on); });
    });
    b.parentNode.addEventListener("focusout", function (ev) { if (ev.relatedTarget && !b.parentNode.contains(ev.relatedTarget)) set(b, false); });
  });
  document.addEventListener("click", function (ev) {
    btns.forEach(function (b) { if (!b.parentNode.contains(ev.target) || ev.target.closest(".hm-list a")) set(b, false); });
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    btns.forEach(function (b) {
      if (list(b).hidden) return;
      var inside = b.parentNode.contains(document.activeElement);
      set(b, false);
      if (inside) b.focus();
    });
  });
})();
</script>`;

const HEADLINE = "SF Works: Research and Open Source Tools for Improving Our City";

export function render() {
  return page({
    title: HEADLINE,
    description: "We use San Francisco's public data to show how well the city works and what could make it better.",
    path,
    nav: MENUS.filter(([label]) => label !== "Topics" || SHOW_HIDDEN).map(menu).join("") + `<a class="hm-link" href="/transportation/articles/">Articles</a>`,
    directory: false,
    body: `${CSS}
<h1 class="intro">${HEADLINE}</h1>
<div class="gallery">
${CARDS.map(card).join("\n")}
</div>
<p class="map-credit">Maps © OpenStreetMap contributors, OpenMapTiles and OpenFreeMap. Speed camera map data ©2026 Google.</p>
${JS}`,
  });
}

// The graphics, published as they are.
const IMAGES = nodePath.join(import.meta.dirname, "..", "..", "static", "front");
export const pages = () => CARDS.map((c) => ({
  path: `/front/${c.img}.webp`,
  file: `front/${c.img}.webp`,
  sitemap: false,
  html: fs.readFileSync(nodePath.join(IMAGES, `${c.img}.webp`)),
}));
