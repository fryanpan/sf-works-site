// Where each tool's code lives in the public repo: the one list behind every "Code" link on the site.
//
// Bryan, 2026-12-10: pages and charts are free to reuse, and the code is free too, so wherever a shared component links
// to a full tool (the tool gallery, the front page's Dashboards menu, the lists of pages, a scroll story or a framed
// map), and at an article's first link to a tool, a link goes to the folder that holds it. tests/license-footer-test.mjs checks each folder exists.
// That link is the site's standard "Open in GitHub" button (src/github-link.mjs), as every link to our code is.

import { githubLink } from "./github-link.mjs";

export const REPO = "https://github.com/fryanpan/sf-works-site";

/** A tool's address on the site, and the folder of this repo with its code. */
export const TOOL_FOLDERS = {
  "/transportation/street-safety": "tools/street-safety",
  "/transportation/side-street-traffic": "tools/street-safety",
  "/transportation/comfort-map": "tools/travel",
  "/transportation/convenience-map": "tools/travel",
  "/transportation/how-residents-travel": "tools/travel",
  "/daily-trips": "tools/travel",
  "/transportation/muni": "tools/muni",
  "/transportation/muni/performance": "tools/muni",
  "/transportation/muni/lines": "tools/muni",
  "/transportation/muni/crowded-trips": "tools/muni",
  "/transportation/muni/optimizer": "tools/muni/muni-ewt",
  "/transportation/muni/area-planner": "tools/muni/area-scenarios",
  "/transportation/street-roles": "tools/street-roles",
  "/transportation/bike/projects": "tools/projects",
  "/transportation/bike/community-plans": "tools/bike-network",
  "/transportation/school-trips": "tools/school-trips",
  "/transportation/fix-explorer": "analysis/crash-profiles",
  "/grand-juries": "tools/grand-juries",
  // drawn by the site itself, with no script under tools/
  "/transportation/what-people-want": "site/src",
  "/transportation/muni/wait-time-simulation": "site/src", // src/wait-sim.mjs, the bus stop simulation in Part 1.5
  "/deliberation": "site/data/deliberation",
};

/** The tool each scroll story frames, by its map's name (src/safety-map/story.mjs). */
export const STORY_TOOLS = {
  "street-safety": "/transportation/street-safety",
  // the injury story's framed copy of the same map (src/pages/embed-street-safety.mjs storyFrame())
  "street-safety-frame": "/transportation/street-safety",
  comfort: "/transportation/comfort-map",
  convenience: "/transportation/convenience-map",
  muni: "/transportation/muni",
  crowding: "/transportation/muni/crowded-trips",
  traffic: "/transportation/side-street-traffic",
  "wait-sim": "/transportation/muni/wait-time-simulation",
};

/** The tool a framed figure is a copy of, or whose folder holds its code, by its block's name (src/md-components.mjs, ::scratch). */
export const FRAME_TOOLS = {
  "side-street-traffic": "/transportation/side-street-traffic",
  "comfort-map-embed": "/transportation/comfort-map",
  "muni-crowded-trips": "/transportation/muni/crowded-trips",
  "survey-tree": "/transportation/what-people-want",
  "hin-people-injuries": "/transportation/street-safety", // tools/street-safety/hin-people-map.py
  "speed-camera-rotation": "/transportation/street-safety", // tools/street-safety/speed-camera-rotation.py
};

/** Old addresses that send the reader on to a tool (src/pages/transportation-moved.mjs). */
const MOVED = { "/transportation/projects": "/transportation/bike/projects" };

/** The tool an address opens, or "" when it opens none: the tool's own page, whatever its query or anchor. */
export function toolAt(href) {
  const at = String(href).replace(/^https:\/\/sf-works\.org(?=\/)/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  const now = Object.hasOwn(MOVED, at) ? MOVED[at] : at;
  return Object.hasOwn(TOOL_FOLDERS, now) ? now : "";
}

/** The address of the code behind the tool `href` opens, or "". */
export function codeHref(href) {
  const at = toolAt(href);
  return at && `${REPO}/tree/main/${TOOL_FOLDERS[at]}`;
}

/** The "Open in GitHub" button that goes beside a link to a tool, or "" when `href` opens none. It opens a new tab. */
export function codeLink(href) {
  const to = codeHref(href);
  return to && githubLink(to);
}

/** The same on a line of its own, under a story or a framed map. */
export const codeLine = (href) => {
  const a = href ? codeLink(href) : "";
  return a && `<p class="tool-code">${a}</p>`;
};

// What withCodeLinks reads past: navigation, footnote marks, pictures and code. A gallery's cells, a story's Code line,
// a story map's Open Interactive Map button (src/open-map-link.mjs) and a figure's own credits carry their links already.
const SKIP_TAG = new Set(["nav", "footer", "sup", "pre", "code", "svg", "script", "style", "figure"]);
const SKIP_CLASS = /\bclass="[^"]*\b(?:tool-gallery|tool-code|cite|sfw|open-map)\b/;
const VOID = new Set(["area", "br", "col", "hr", "img", "input", "link", "meta", "source", "wbr"]);

/**
 * An article's HTML with the Open in GitHub button after its first text link to each tool, so the article's own words stay as
 * written. None for the tool at `self` (the page's own address), or where that tool's Code link already sits beside
 * the link: in the same paragraph, or in the line just before or after it.
 */
export function withCodeLinks(html, { self = "" } = {}) {
  const done = new Set([toolAt(self)]);
  const tags = /<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let out = "", from = 0, skip = null, depth = 0, link = null;
  for (let m; (m = tags.exec(html)); ) {
    const [whole, close, raw, attrs] = m, tag = raw.toLowerCase();
    if (skip) {
      if (tag === skip && !attrs.endsWith("/")) depth += close ? -1 : 1;
      if (!depth) skip = null;
      continue;
    }
    if (!close && !VOID.has(tag) && !attrs.endsWith("/") && (SKIP_TAG.has(tag) || SKIP_CLASS.test(attrs))) { skip = tag; depth = 1; continue; }
    if (tag !== "a") continue;
    const end = m.index + whole.length;
    if (!close) { link = { at: m.index, text: end, tool: toolAt(/\shref="([^"]*)"/.exec(attrs)?.[1] ?? "") }; continue; }
    const l = link;
    link = null;
    if (!l?.tool || done.has(l.tool) || !html.slice(l.text, m.index).replace(/<[^>]+>/g, "").trim()) continue;
    done.add(l.tool);
    if (besideCode(html, l.at, end, codeHref(l.tool))) continue;
    out += `${html.slice(from, end)} <span class="code-note">${codeLink(l.tool)}</span>`;
    from = end;
  }
  return out + html.slice(from);
}

// Whether a Code link to `href` is in the block around html[at..end], or on a line of its own next to that block.
const BLOCK = "(?:p|li|h[1-6]|td|th|blockquote)";
function besideCode(html, at, end, href) {
  const before = html.slice(0, at), after = html.slice(end);
  const start = Math.max(-1, ...[...before.matchAll(new RegExp(`<${BLOCK}[\\s>]`, "g"))].map((m) => m.index));
  const stop = after.search(new RegExp(`</${BLOCK}>`));
  const close = stop < 0 ? "" : after.slice(stop).replace(new RegExp(`^(?:</[\\w-]+>|\\s)+`), "");
  const line = '<p class="tool-code">';
  const prev = before.slice(0, start < 0 ? 0 : start).trimEnd(), p = prev.lastIndexOf(line);
  const lines = [
    before.slice(start < 0 ? 0 : start) + (stop < 0 ? after : after.slice(0, stop)),
    close.startsWith(line) ? close.slice(0, close.indexOf("</p>")) : "",
    p >= 0 && prev.indexOf("</p>", p) === prev.length - 4 ? prev.slice(p) : "",
  ];
  return lines.some((t) => t.includes(`class="gh-link" href="${href}"`));
}
