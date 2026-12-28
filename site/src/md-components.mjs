// The board doc components a site markdown page may carry, drawn at build
// time so a doc written on the board publishes with its charts and maps.
//
//   <PlotChart title="..." data={{...}} marks={[...]} options={{...}} />
//       an Observable Plot chart, drawn to static SVG by buildPlot from
//       plot-spec.mjs, the claude-workspaces copy the board itself draws with,
//       so the chart on the site is the chart on the board. Every prop is a
//       JSON literal, as the board writes them.
//   <Carousel label="...">...</Carousel>
//       the board's slide-through wrapper; here its charts stack, so the page
//       reads in full with no control touched (data-story guidelines).
//   import X from '...'
//       the doc's component import line; dropped.
//   <MapStory map="street-safety"><MapStep state={{...}}>...</MapStep></MapStory>
//       the Street Safety map pinned beside the text, stepping through each
//       step's state as the reader scrolls (src/safety-map/story.mjs).
//       map="comfort" does the same with the Walking and Biking Comfort
//       Map (src/comfort-map/story.mjs), and map="convenience" with the Safe
//       and Convenient Trips map (src/convenience-map/story.mjs).
//       map="traffic" draws Rush-Hour Traffic on San Francisco Streets the
//       same way (src/traffic-map/).
//   <ToolGallery items={[{"label": "...", "image": "images/x.webp", "frame": "https://...", "href": "https://...", "caption": "..."}]} />
//       a row of thumbnails, each titled above a picture of a tool or chart
//       beside the doc. Tapping one opens the live chart or tool (`frame`, a
//       page that may be framed) large in GLightbox, title on top, where the
//       reader flips through the row with the arrow buttons or keys (Esc
//       closes) and the caption links to the full tool (`href`). Touches
//       inside the frame stay with the chart, so a map still pans and zooms. Without script each thumbnail is a
//       link to its tool. The board draws the same row with the doc's own
//       components/tool-gallery.mjs.
//   ::scratch{block="<name>"}
//       the board's live figure frame. On the board it frames
//       scratch/embeds/<name>/; here it frames the site's copy of that page,
//       published at /embed/figures/<name>/ (src/doc-embeds.mjs), full width.
//       The frame takes the height the page posts as {type: "sfworks:height"}.
//   <PrevNext prev="/path" prevTitle="..." next="/path" nextTitle="..." />
//       the Previous / Next links that end a section page (src/section-nav.mjs).
//   ::scratch{block="<name>" wide}
//       the same frame, as wide as the screen allows up to 1,200px, as the
//       board draws it across the editor's whole width.
//
// A component the page cannot draw stops the build, naming the page.

import { parseHTML } from "linkedom";
import { Plot } from "./plot.mjs";
import { buildPlot, PLOT_DEFAULT_WIDTH } from "./plot-chart/plot-spec.mjs";
import { esc } from "./html.mjs";
import { codeHref, codeLine, codeLink, FRAME_TOOLS } from "./tool-code.mjs";
import { githubLink } from "./github-link.mjs";
import { embedPath } from "./doc-embeds.mjs";
import { stripDescriptions } from "./story-descriptions.mjs";
import { mapStories } from "./safety-map/story.mjs";

const { document } = parseHTML("<!doctype html><html><body></body></html>");

// The text from `open` (a "{" or a quote) to its match, skipping braces inside
// JSON strings. Returns the index just past the closing character.
function balanced(s, i) {
  if (s[i] === '"') {
    for (let j = i + 1; j < s.length; j++) {
      if (s[j] === "\\") j++;
      else if (s[j] === '"') return j + 1;
    }
    return -1;
  }
  let depth = 0;
  let inStr = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (inStr) {
      if (c === "\\") j++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}

/** The props of one `<PlotChart ... />` (or `<ToolGallery ... />`), starting just after its name. */
function readProps(s, start, owner, tag = "PlotChart") {
  const props = {};
  let i = start;
  for (;;) {
    while (/\s/.test(s[i] ?? "")) i++;
    if (s.startsWith("/>", i)) return { props, end: i + 2 };
    const m = /^([A-Za-z]+)=/.exec(s.slice(i, i + 40));
    if (!m) throw new Error(`${owner}: a <${tag}> prop near "${s.slice(i, i + 30)}" is not name=value`);
    i += m[0].length;
    const close = balanced(s, i);
    if (close < 0) throw new Error(`${owner}: <${tag}> prop ${m[1]} never closes`);
    const raw = s.slice(i, close);
    // "text" is a string; {expr} is a JSON literal inside JSX braces.
    props[m[1]] = raw.startsWith('"') ? JSON.parse(raw) : JSON.parse(raw.slice(1, -1));
    i = close;
  }
}

// A phone's copy of a horizontal bar chart. Drawn at the doc's 640px, a bar
// chart with long row names shrinks on a 390px phone until its text is about
// 7px; so the page also draws it at NARROW_W, about a phone's column, with
// each row's name above its bar rather than in a wide left margin, and shows
// that copy below NARROW_MAX (COMPONENT_CSS). Only a chart of one barX plus
// text marks on the same rows gets one: that layout is known to read.
const NARROW_W = 340;
const NARROW_ROW = 50; // a row's height: its name, then its bar
const NARROW_PAD = 0.45; // the share of a row left for the name
const NARROW_MAX = 559; // the widest screen, in CSS px, that shows the phone's copy

/** The phone's spec of a bar chart, or null when the chart is not one or is already narrow. */
export function narrowBarSpec(props) {
  const o = props.options ?? {};
  const marks = props.marks;
  if (props.preset !== undefined || !Array.isArray(marks)) return null;
  if ((o.width ?? PLOT_DEFAULT_WIDTH) <= NARROW_W) return null;
  const bars = marks.filter((m) => m.mark === "barX");
  if (bars.length !== 1) return null;
  const b = bars[0].options ?? {};
  if (typeof b.y !== "string" || typeof b.x !== "string") return null;
  if (!marks.every((m) => m.mark === "barX" || (m.mark === "text" && m.options?.y === b.y))) return null;
  const rowsOf = (d) => (Array.isArray(d) ? d : props.data?.[d]);
  const rows = rowsOf(bars[0].data);
  if (!Array.isArray(rows) || !rows.length) return null;
  const domain = Array.isArray(o.y?.domain) ? o.y.domain : [...new Set(rows.map((r) => r[b.y]))];
  const fs = parseFloat(o.style?.fontSize) || 12;
  // Room on the right for the longest value label at the bar's end.
  const ends = marks.filter((m) => m.mark === "text").flatMap((m) => {
    const t = m.options?.text;
    return typeof t === "string" ? (rowsOf(m.data) ?? []).map((r) => String(r[t] ?? "").length * (m.options.fontSize ?? fs) * 0.62 + (m.options.dx ?? 0)) : [];
  });
  const marginTop = o.marginTop ?? 8;
  const marginBottom = o.marginBottom ?? 36;
  const range = domain.length * NARROW_ROW;
  const bar = (range / (domain.length + NARROW_PAD)) * (1 - NARROW_PAD); // a band scale's bandwidth with that padding
  return {
    data: props.data,
    marks: [
      ...marks,
      { mark: "text", data: bars[0].data, options: { y: b.y, text: b.y, frameAnchor: "left", textAnchor: "start", lineAnchor: "bottom", dy: -(bar / 2 + 3), fontSize: fs } },
    ],
    options: {
      ...o,
      width: NARROW_W,
      height: marginTop + marginBottom + range,
      marginLeft: 14, // half the first tick label
      marginRight: Math.ceil(Math.max(24, ...ends) + 6),
      marginTop,
      marginBottom,
      y: { ...o.y, domain, axis: null, padding: NARROW_PAD },
    },
  };
}

/** One chart as a single line of HTML, so markdown leaves it alone. */
export function plotChartHTML(props, owner) {
  const draw = (spec, width, cls) => {
    let fig;
    try {
      fig = buildPlot(Plot, spec, { document });
    } catch (e) {
      throw new Error(`${owner}: <PlotChart${props.title ? ` "${props.title}"` : ""}> cannot be drawn: ${e.message}`);
    }
    // A static page draws once, at the width the board doc gave the chart, so
    // the chart is never stretched past it (its labels would grow with it) and
    // keeps its proportions as a phone's column narrows below it.
    const svgs = fig.tagName.toLowerCase() === "svg" ? [fig] : [...fig.querySelectorAll("svg")];
    for (const svg of svgs) svg.style.setProperty("max-width", "100%");
    const chart = svgs.at(-1);
    if (chart) {
      chart.style.setProperty("width", "100%");
      chart.style.setProperty("max-width", `min(100%, ${width}px)`);
      chart.style.setProperty("height", "auto");
    }
    if (props.title) fig.setAttribute?.("aria-label", props.title);
    if (cls) fig.setAttribute("class", `${fig.getAttribute("class") ?? ""} ${cls}`.trim());
    return fig.outerHTML;
  };
  const spec = { data: props.data, marks: props.marks, options: props.options, preset: props.preset };
  const narrow = narrowBarSpec(props);
  const figs = narrow
    ? draw(spec, props.options?.width ?? PLOT_DEFAULT_WIDTH, "pc-wide") + draw(narrow, NARROW_W, "pc-narrow")
    : draw(spec, props.options?.width ?? PLOT_DEFAULT_WIDTH);
  const title = props.title ? `<figcaption class="chart-title">${esc(props.title)}</figcaption>` : "";
  const sub = props.subtitle ? `<p class="chart-sub">${esc(props.subtitle)}</p>` : "";
  const note = props.note ? `<p class="chart-note">${esc(props.note)}</p>` : "";
  return `<figure class="md-chart">${title}${sub}${figs}${note}</figure>`.replace(/\n+/g, " ");
}

/**
 * One <ToolGallery> as a single line of HTML. Each item needs a label, an
 * image beside the doc (published by md-pages' localImages) and the href of
 * the live tool; caption is optional.
 */
export function toolGalleryHTML(props, owner) {
  const items = props.items;
  if (!Array.isArray(items) || !items.length) throw new Error(`${owner}: <ToolGallery> needs items={[...]}`);
  const cells = items.map((it, n) => {
    for (const k of ["label", "image", "href"]) {
      if (typeof it?.[k] !== "string" || !it[k]) throw new Error(`${owner}: <ToolGallery> item ${n + 1} has no ${k}`);
    }
    if (!/^(https:\/\/|\/|[\w.-]+\.mdx?(#|$))/.test(it.href)) throw new Error(`${owner}: <ToolGallery> item ${n + 1} href must be https://, a site path or a doc`);
    if (it.frame !== undefined && !/^(https:\/\/|\/)/.test(it.frame)) throw new Error(`${owner}: <ToolGallery> item ${n + 1} frame must be https:// or a site path`);
    const cap = it.caption ? ` data-caption="${esc(it.caption)}"` : "";
    const frame = it.frame ? ` data-frame="${esc(it.frame)}"` : "";
    const code = codeHref(it.href) ? ` data-code="${esc(codeHref(it.href))}"` : "";
    return `<li class="tg-item"><a class="tg-thumb" href="${esc(it.href)}" data-label="${esc(it.label)}"${frame}${cap}${code}><span class="tg-label">${esc(it.label)}</span><img src="${esc(it.image)}" alt="${esc(it.label)}" loading="lazy"></a>${codeLink(it.href)}</li>`;
  });
  return `<ul class="tool-gallery"${props.label ? ` aria-label="${esc(props.label)}"` : ""}>${cells.join("")}</ul>`;
}

/** The items of every <ToolGallery> in `text`, in order, for scripts/thumbnails.mjs. */
export function toolGalleryItems(text, owner) {
  text = stripDescriptions(text, owner);
  const items = [];
  let i = 0;
  while ((i = text.indexOf("<ToolGallery", i)) >= 0) {
    const { props, end } = readProps(text, i + "<ToolGallery".length, owner, "ToolGallery");
    items.push(...(Array.isArray(props.items) ? props.items : []));
    i = end;
  }
  return items;
}

// <PrevNext prev="/a/b" prevTitle="..." next="/a/c" nextTitle="..." />: the Previous / Next links at the end of a
// section page of a part split into a page per section (Bryan, 2026-12-07: "Can you implement the Next/Prev buttons
// in the mdx files?"), written in the doc so the board shows and edits them. Either side may be left out. The
// board draws the same tag with the doc's components/prev-next.mjs.
const PREV_NEXT = /^<PrevNext\b[^\n]*\/>[ \t]*$/gm;
function prevNext(line, owner) {
  const attr = (k) => { const m = new RegExp(`\\s${k}="([^"]*)"`).exec(line); return m ? m[1] : ""; };
  const side = (cls, word, href, title) => {
    if (!href) return "";
    if (!href.startsWith("/") || href.startsWith("//")) throw new Error(`${owner}: <PrevNext> ${cls}="${href}" must be a site address starting with /`);
    return `<a class="${cls}" href="${esc(href)}"><span class="w">${word}</span> <span class="t">${esc(title || href)}</span></a>`;
  };
  return `<nav class="sec-pager" aria-label="Previous or next section">${side("prev", "Previous", attr("prev"), attr("prevTitle"))}${side("next", "Next", attr("next"), attr("nextTitle"))}</nav>`;
}

const SCRATCH = /^::scratch\{block="([\w-]+)"(\s+wide)?\}[ \t]*$/gm;

/**
 * Draw every component in `text`. `embeds` lists the block names that exist,
 * so a misspelt one stops the build. `local`, {names, path(name)}, lists the
 * figure pages a folder page keeps in its own embeds/ folder, which win. Returns the text and the blocks framed
 * (the page then carries the script that sizes them, and the build publishes
 * those figure pages).
 */
export function mdComponents(text, owner, { embeds = [], local = null } = {}) {
  let out = stripDescriptions(text, owner).replace(/^import\s+\w+\s+from\s+['"][^'"]+['"];?[ \t]*\n/gm, "");
  // Charts first, so a carousel holds single lines of HTML by the time
  // markdown reads it.
  let i;
  while ((i = out.indexOf("<PlotChart")) >= 0) {
    const { props, end } = readProps(out, i + "<PlotChart".length, owner);
    out = out.slice(0, i) + plotChartHTML(props, owner) + out.slice(end);
  }
  let galleries = 0;
  // A gallery item whose lightbox opens one of the site's figure pages (/embed/figures/<name>/) needs that page
  // published as surely as a ::scratch frame does, or the lightbox and its thumbnail (scripts/thumbnails.mjs) find
  // nothing: the 2026-12-08 deploy failed on three such pages once no ::scratch framed them.
  const opened = [];
  while ((i = out.indexOf("<ToolGallery")) >= 0) {
    const { props, end } = readProps(out, i + "<ToolGallery".length, owner, "ToolGallery");
    for (const it of Array.isArray(props.items) ? props.items : []) {
      const m = /^(?:https:\/\/sf-works\.org)?\/embed\/figures\/([\w-]+)\/?$/.exec(it?.frame ?? "");
      // one the site lacks publishes nothing here; the thumbnail step fails on it (scripts/lib/thumbnail-rules.mjs)
      if (m && embeds.includes(m[1])) opened.push(m[1]);
    }
    out = out.slice(0, i) + toolGalleryHTML(props, owner) + out.slice(end);
    galleries++;
  }
  out = out
    .replace(/^<Carousel(?:\s+label="([^"]*)")?\s*>[ \t]*$/gm, (_, label) => `<div class="chart-stack"${label ? ` role="group" aria-label="${esc(label)}"` : ""}>`)
    .replace(/^<\/Carousel>[ \t]*$/gm, "</div>");
  const story = mapStories(out, owner);
  out = story.text;
  out = out.replace(PREV_NEXT, (line) => prevNext(line, owner));
  if (/<[A-Z][A-Za-z]*[\s/>]/.test(out.replace(/`[^`]*`/g, ""))) {
    const name = /<([A-Z][A-Za-z]*)[\s/>]/.exec(out)[1];
    throw new Error(`${owner}: <${name}> is a board component the site does not draw`);
  }
  const framed = [];
  out = out.replace(SCRATCH, (_, name, wide) => {
    const cls = wide ? "md-embed wide" : "md-embed";
    // A folder page's own copy, in its embeds/ folder, before the site's shared one.
    if (local?.names.includes(name)) {
      framed.push(name);
      return `<iframe class="${cls}" src="${local.path(name)}/?block=${name}" data-block="${name}" title="${esc(name)}" loading="lazy" scrolling="no" style="height:480px"></iframe>`;
    }
    if (!embeds.includes(name)) throw new Error(`${owner}: ::scratch{block="${name}"} has no figure page at site/data/embeds/${name}.html (npm run deploy-docs copies it from scratch/embeds/${name}/)`);
    framed.push(name);
    return `<iframe class="${cls}" src="${embedPath(name)}/?block=${name}" data-block="${name}" title="${esc(name)}" loading="lazy" scrolling="no" style="height:480px"></iframe>${codeLine(FRAME_TOOLS[name])}`;
  });
  return { text: out, framed: [...new Set(framed)], opened: [...new Set(opened)].filter((n) => !framed.includes(n) || local?.names.includes(n)), stories: story.stories, maps: story.maps, galleries };
}

// Sizes each frame to the height its page reports.
export const EMBED_SCRIPT = `<script>
window.addEventListener("message", function (e) {
  var d = e.data;
  if (!d || d.type !== "sfworks:height" || !d.block) return;
  document.querySelectorAll('iframe.md-embed[data-block="' + d.block + '"]').forEach(function (f) {
    if (f.contentWindow === e.source) f.style.height = Math.ceil(d.height) + "px";
  });
});
</script>`;

// GLightbox, pinned. The hashes are of the files at these addresses (jsDelivr, 2026-12-04).
const GLIGHTBOX = "https://cdn.jsdelivr.net/npm/glightbox@3.3.1/dist";
const GLIGHTBOX_JS_SRI = "sha384-MZZbZ6RXJudK43v1qY1zOWKOU2yfeBPatuFoKyHAaAgHTUZhwblRTc9CphTt4IGQ";
const GLIGHTBOX_CSS_SRI = "sha384-GPAzSuZc0kFvdIev6wm9zg8gnafE8tLso7rsAYQfc9hAdWCpOcpcNI5W9lWkYcsd";

// Opens a <ToolGallery> thumbnail large, with the row to flip through. The
// slide's caption carries the label, the caption and a link to the live tool.
export const GALLERY_SCRIPT = `<link rel="stylesheet" href="${GLIGHTBOX}/css/glightbox.min.css" integrity="${GLIGHTBOX_CSS_SRI}" crossorigin="anonymous">
<style>
.glightbox-clean .gslide-description { background: #fff; }
.glightbox-clean .gslide-title { font-weight: 600; margin-bottom: 6px; }
.glightbox-clean .gdesc-inner p { margin: 0 0 6px; }
.glightbox-clean a.tg-open { font-weight: 600; }
.glightbox-container .ginner-container.desc-top { display: flex; flex-direction: column; background: #fff; }
.glightbox-container .desc-top .gslide-description { position: static; order: 0; width: 100%; max-width: none; flex: 0 0 auto; background: #fff; }
.glightbox-container .desc-top .gslide-description .gdesc-inner { padding: 12px 16px 6px; }
.glightbox-container .desc-top .gslide-media { order: 1; }
.glightbox-container .desc-top .gslide-external { flex: 1 1 auto; min-height: 0; height: auto; width: 100%; max-height: none; background: #fff; }
.glightbox-container .gslide-external iframe { border: 0; width: 100%; height: 100%; }
.glightbox-mobile .glightbox-container .desc-top .gslide-description { order: 0 !important; position: static !important; background: #fff !important; padding: 0 !important; flex: 0 0 auto !important; }
.glightbox-mobile .glightbox-container .desc-top .gslide-description .gdesc-inner { padding: 10px 12px 4px !important; }
.glightbox-mobile .glightbox-container .desc-top .gslide-media { order: 1 !important; flex: 1 1 auto !important; min-height: 0; }
.glightbox-mobile .glightbox-container .gslide-title, .glightbox-mobile .glightbox-container .gslide-desc { color: #15181c !important; font-size: 14px; }
.glightbox-mobile .glightbox-container .gslide-title { font-size: 16px; margin-bottom: 4px; }
.glightbox-mobile .glightbox-container .gslide-desc a:not(.gh-link) { color: #2b59c3 !important; }
.glightbox-mobile .glightbox-container .gnext, .glightbox-mobile .glightbox-container .gprev { display: flex; top: auto !important; bottom: 12px !important; }
</style>
<script src="${GLIGHTBOX}/js/glightbox.min.js" integrity="${GLIGHTBOX_JS_SRI}" crossorigin="anonymous"></script>
<script>
(function () {
  if (typeof GLightbox !== "function") return;
  function esc(t) { var d = document.createElement("div"); d.textContent = t; return d.innerHTML; }
  // the site's Open in GitHub button (src/github-link.mjs), its href filled per tool
  var GH = ${JSON.stringify(githubLink("__HREF__"))};
  document.querySelectorAll("ul.tool-gallery").forEach(function (ul) {
    var links = [].slice.call(ul.querySelectorAll("a.tg-thumb"));
    var lb = GLightbox({
      elements: links.map(function (a) {
        var cap = a.dataset.caption ? "<p>" + esc(a.dataset.caption) + "</p>" : "";
        var desc = cap + '<p><a class="tg-open" href="' + esc(a.href) + '">Open the tool</a>' + (a.dataset.code ? ' &nbsp; ' + GH.replace("__HREF__", esc(a.dataset.code)) : '') + '</p>';
        if (a.dataset.frame) return { href: a.dataset.frame, type: "external", width: "min(1100px, 94vw)", height: "84vh", title: a.dataset.label, description: desc, descPosition: "top" };
        return { href: a.querySelector("img").currentSrc || a.querySelector("img").src, type: "image", title: a.dataset.label, description: desc, descPosition: "top" };
      }),
      loop: true, touchNavigation: false, keyboardNavigation: true, closeOnOutsideClick: true, descPosition: "top"
    });
    links.forEach(function (a, n) {
      a.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
        e.preventDefault();
        lb.openAt(n);
      });
    });
  });
})();
</script>`;

export const COMPONENT_CSS = `
.md-page .md-chart { margin: 20px 0; }
.md-page .md-chart .chart-title { font-weight: 600; margin: 0 0 6px; }
.md-page .md-chart svg { display: block; }
.md-page .md-chart .pc-narrow { display: none; }
@media (max-width: ${NARROW_MAX}px) { .md-page .md-chart .pc-wide { display: none; } .md-page .md-chart .pc-narrow { display: block; } }
.md-page .chart-stack .md-chart + .md-chart { margin-top: 28px; }
.md-page iframe.md-embed { display: block; width: 100%; border: 0; margin: 12px 0; }
.md-page iframe.md-embed.wide { width: min(1200px, 100vw - 48px); margin-left: calc(50% - min(600px, 50vw - 24px)); }
.md-page img { max-width: 100%; height: auto; }
.md-page ul.tool-gallery { list-style: none; padding: 0; margin: 12px 0 20px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
@media (min-width: 760px) { .md-page ul.tool-gallery { grid-template-columns: repeat(4, minmax(0, 1fr)); width: min(960px, calc(100vw - 48px)); position: relative; left: 50%; transform: translateX(-50%); } }
.md-page .tg-item { margin: 0; }
.md-page a.tg-thumb { display: block; color: inherit; text-decoration: none; }
.md-page a.tg-thumb img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; object-position: top left; border: 1px solid var(--rule, #dde1e6); border-radius: 6px; background: #fff; }
.md-page a.tg-thumb:hover img, .md-page a.tg-thumb:focus-visible img { border-color: var(--link, #2b59c3); }
.md-page .tg-label { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; overflow: hidden; height: calc(5 * 1.3em); margin-bottom: 6px; font-size: 13px; line-height: 1.3; font-weight: 600; }
@media (min-width: 760px) { .md-page .tg-label { -webkit-line-clamp: 4; height: calc(4 * 1.3em); font-size: 14px; } }
`;
