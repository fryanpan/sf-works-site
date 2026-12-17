// The story map's link to its full tool: an "Open Interactive Map" button at the top left of every map step in a
// scroll story, opening the standalone map in a new tab in the configuration on screen. Bryan, 2026-12-16, on Part
// 1.4's crowding story: "On all maps in stories, can we have a link that goes to the full map URL in the configuration
// that's on screen? Make it an "Open Interactive Map" button with an icon that shows it'll go to a separate tab. Top
// left of screen on mobile and desktop. Make this a shared component that we can put by default onto all map steps in
// stories."
//
// src/safety-map/story.mjs puts it on every <MapStory> whose map names its tool (a MAPS entry's toolHref(state): the
// tool's own address for that step's state, or null for a state the tool can't show). Each step carries the address
// of every stop it makes (data-map-hrefs: [[stop state as JSON, address], ...]), worked out at build time, and the
// button follows the stop the map is showing: the flow story's glue (src/safety-map/flow-story.mjs) hands each state
// it sends the map to sfOpenMap(box, state), and the inline Street Safety story does the same from its show(). A
// step opts out with openMap={false} on its <MapStep> tag; the button hides for that step.
//
// API:
//   OPEN_MAP_CSS              the button's styles, in the story's head (storyAssets())
//   OPEN_MAP_JS               window.sfOpenMap(box, state | null), once a page
//   openMapLink(href)         the button, inside a story's graphic
//   stepHrefs(stops, href, compact)  a step's [[state JSON, address, compact], ...] for data-map-hrefs; compact(state)
//                             is true for a stop whose frame needs the top left on a phone (the comfort map's corner
//                             panel, which keeps to the top third), where the button shows its icon alone

import { esc } from "./html.mjs";

const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");

/** Octicon link-external, 16px (primer.style/octicons, MIT): the usual mark for "opens in a new tab". */
export const EXTERNAL_MARK = `<svg class="om-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3.75 2h3.5a.75.75 0 0 1 0 1.5h-3.5a.25.25 0 0 0-.25.25v8.5c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25v-3.5a.75.75 0 0 1 1.5 0v3.5A1.75 1.75 0 0 1 12.25 14h-8.5A1.75 1.75 0 0 1 2 12.25v-8.5C2 2.784 2.784 2 3.75 2Zm6.854-1h4.146a.25.25 0 0 1 .25.25v4.146a.25.25 0 0 1-.427.177L13.03 4.03 9.28 7.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.75-3.75-1.543-1.543A.25.25 0 0 1 10.604 1Z"/></svg>`;

export const LABEL = "Open Interactive Map";

// The site's standard button (the share button's and the GitHub link's look: raised white, rule border, ink text,
// accent border on hover), at the top left of the story's pinned map. It sits in the map's own layer, under the
// step's words, so a text box scrolling past covers it rather than the other way round, and inside the strip the
// story keeps clear at the top of the map for Skip to End (flow-story.mjs pad(): 72 px wide, 64 px on a phone).
// 44 px tall, the touch target Skip to End has.
export const OPEN_MAP_CSS = `<style>
.sm-story-graphic > a.open-map { position: absolute; top: 12px; left: 12px; z-index: 3; display: inline-flex; align-items: center; gap: 0.45em;
  box-sizing: border-box; min-height: 44px; padding: 0 14px; border: 1px solid var(--rule, #dfe3e9); border-radius: 8px; background: #fff;
  color: var(--ink, #15181c) !important; font: 600 15px/1 "Public Sans", system-ui, sans-serif; text-decoration: none !important; white-space: nowrap;
  box-shadow: 0 1px 6px rgba(10,15,20,.18); }
.sm-story-graphic > a.open-map:hover { border-color: var(--accent, #b3202c); }
.sm-story-graphic > a.open-map:focus-visible { outline: 3px solid var(--accent, #b3202c); outline-offset: 2px; }
.sm-story-graphic > a.open-map .om-mark { width: 1em; height: 1em; flex: none; display: block; }
.sm-story-graphic > a.open-map[hidden] { display: none; }
.fs-collapsed .sm-story-graphic > a.open-map, .fl-on.fs-collapsed > .fl-graphic > a.open-map { display: none; }
@media (max-width: 760px) { .sm-story-graphic > a.open-map { top: 8px; left: 8px; min-height: 44px; padding: 0 12px; font-size: 14px; }
  .sm-story-graphic > a.open-map.om-icon { width: 44px; padding: 0; justify-content: center; }
  .sm-story-graphic > a.open-map.om-icon > span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; } }
</style>
<noscript><style>.sm-story-graphic > a.open-map { display: none; }</style></noscript>`;

/** The button, pointing at the story's first stop. */
export function openMapLink(href, compact) {
  const hidden = href ? "" : " hidden";
  const path = href ? ` data-path="${esc(href.split(/[?#]/)[0])}"` : "";
  return `<a class="open-map${compact ? " om-icon" : ""}" href="${esc(href ? BASE + href : "")}" target="_blank" rel="noopener" data-base="${esc(BASE)}"${path}${hidden}>${EXTERNAL_MARK}<span>${LABEL}</span></a>`;
}

/** A step's stops, and their timed parts ("1.1"), as [[state JSON, address or null, compact], ...]: what data-map-hrefs carries. */
export const stepHrefs = (stops, href, compact) => stops.flatMap((s) => [s.state, ...(s.subs || []).map((u) => u.state)])
  .map((st) => [JSON.stringify(st), href ? href(st) : null, compact && compact(st) ? 1 : 0]);

// window.sfOpenMap(box, state): point the story's button at the address of the stop showing `state` (the JSON the
// flow story sends the map, which is the stop's own JSON), or hide it for a step that opts out. A state it doesn't
// know (the map's opening view before the first step) leaves the button where it is. window.sfOpenMap(box, null,
// view), once the map has drawn the stop: the map's own address for exactly what it shows ("?..." or "#...", its
// keys as the full map writes them and its camera as it is), on the stop's tool page; data-live="1" says it has come. The addresses are root-relative,
// so a page served under a path prefix (the board's staging copy, SITE_BASE_PATH) adds its data-base.
export const OPEN_MAP_JS = `<script>
(function () {
  var tables = new WeakMap();
  function table(box) {
    var t = tables.get(box);
    if (t) return t;
    t = {};
    box.querySelectorAll(".sm-step[data-map-hrefs]").forEach(function (s) {
      JSON.parse(s.getAttribute("data-map-hrefs")).forEach(function (r) { if (!(r[0] in t)) t[r[0]] = r; });
    });
    tables.set(box, t);
    return t;
  }
  window.sfOpenMap = function (box, state, view) {
    var a = box && box.querySelector(".sm-story-graphic > a.open-map");
    if (!a) return;
    if (state == null) {
      // the map's own address for what it has drawn: the tool's page with the view's keys and camera
      var cur = a.getAttribute("data-path");
      if (view == null || !cur || a.hidden) return;
      a.href = (a.getAttribute("data-base") || "") + cur + view;
      a.setAttribute("data-live", "1");
      return;
    }
    var t = table(box), k = typeof state === "string" ? state : JSON.stringify(state);
    if (!(k in t)) return;
    // the same stop again (the story resends a state on a resize or as it settles, with no new drawing to report)
    // keeps the address the map gave for it
    if (a.sfStop === k) return;
    a.sfStop = k;
    a.setAttribute("data-live", "0");
    if (t[k][1] == null) { a.hidden = true; a.removeAttribute("data-path"); return; }
    a.href = (a.getAttribute("data-base") || "") + t[k][1];
    a.setAttribute("data-path", t[k][1].split(/[?#]/)[0]);
    a.classList.toggle("om-icon", !!t[k][2]);
    a.hidden = false;
  };
  // the tables are read before a flow story takes the steps out of the page
  document.querySelectorAll(".sm-story").forEach(function (box) { if (box.querySelector(".sm-story-graphic > a.open-map")) table(box); });
  // Inside a frame (the board's sandboxed staging copy), a new tab inherits the sandbox and loses the sign-in, so it
  // opens a page that isn't found. There the button opens the tool in the whole tab instead (Back returns).
  var framed = true;
  try { framed = window.top !== window.self; } catch (e) { framed = true; }
  if (framed) document.querySelectorAll("a.open-map").forEach(function (a) { a.setAttribute("target", "_top"); });
})();
</script>`;
