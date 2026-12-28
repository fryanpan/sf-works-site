#!/usr/bin/env node
// Tests the story map's Open Interactive Map button (site/src/open-map-link.mjs). Bryan, 2026-12-16, on Part 1.4's
// crowding story: "On all maps in stories, can we have a link that goes to the full map URL in the configuration
// that's on screen? Make it an "Open Interactive Map" button with an icon that shows it'll go to a separate tab. Top
// left of screen on mobile and desktop. Make this a shared component that we can put by default onto all map steps in
// stories."
//
//   node site/tests/open-map-link-test.mjs
//
// Checks, for every page with a <MapStory> (drafts included, as staging builds them):
//   - each story on a map with a full tool has one button in its pinned graphic: the label, the new-tab icon,
//     target="_blank" rel="noopener", placed top left by the shared styles;
//   - every step carries the address of each stop it makes, each on that map's tool page, and the button starts on the
//     first one; a story with no tool (the Muni peak map, the wait time simulation) has no button;
//   - the addresses carry the step's state: named steps in each Part 1 story (1.3 comfort, 1.4 transit, 1.5
//     convenience, 1.6 injuries, 1.7 through-traffic) and the standalone stories open their tool with the layer,
//     filters, area, selection and camera the step shows;
//   - a stop that covers the map with a slide, and a step marked openMap={false}, have no address, so the button hides;
//   - the page carries the button's script ahead of the stories' own scripts, which take the steps out of the page.
// tests/open-map-link-browser-test.mjs opens the addresses in a browser and checks the tools load in that state.
import assert from "node:assert/strict";
import path from "node:path";

process.env.SITE_SHOW_HIDDEN = "1";
import { ROOT } from "../scripts/lib/repo.mjs";
const SRC = path.join(ROOT, "site", "src");
const { mdPages, renderPage } = await import(path.join(SRC, "md-pages.mjs"));
const { mapStories, storyAssets } = await import(path.join(SRC, "safety-map", "story.mjs"));
const { openMapLink, OPEN_MAP_CSS, OPEN_MAP_JS, LABEL } = await import(path.join(SRC, "open-map-link.mjs"));

const un = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
const TOOLS = {
  comfort: "/transportation/comfort-map/",
  convenience: "/transportation/convenience-map/",
  crowding: "/transportation/muni/crowded-trips/",
  traffic: "/transportation/side-street-traffic/",
  "street-safety": "/transportation/street-safety/",
  "street-safety-frame": "/transportation/street-safety/",
};
const NO_TOOL = ["muni", "wait-sim"];

// ---- the component ----
{
  const a = openMapLink("/transportation/comfort-map/?mode=walk&d=3");
  assert.match(a, /^<a class="open-map" href="\/transportation\/comfort-map\/\?mode=walk&amp;d=3" target="_blank" rel="noopener"/, "the button opens the address in a new tab");
  assert.match(a, /<svg class="om-mark"[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg><span>Open Interactive Map<\/span><\/a>$/, "with the new-tab icon and its label");
  assert.equal(LABEL, "Open Interactive Map");
  assert.match(openMapLink(null), / hidden>/, "a story with no address on its first stop starts with the button hidden");
  assert.match(OPEN_MAP_CSS, /a\.open-map \{ position: absolute; top: 12px; left: 12px; z-index: 3;/, "top left of the pinned map, under the steps' words (z-index 5)");
  assert.match(OPEN_MAP_CSS, /@media \(max-width: 760px\) \{ \.sm-story-graphic > a\.open-map \{ top: 8px; left: 8px;/, "and top left on a phone, in Skip to End's row");
  assert.match(OPEN_MAP_CSS, /min-height: 44px/, "a 44 px touch target");
  assert.match(OPEN_MAP_JS, /window\.sfOpenMap = function \(box, state, view\)/);
}

// ---- every story page ----
const stories = [];
for (const p of mdPages()) {
  if (!/<MapStory\s/.test(p.body)) continue;
  const html = renderPage(p, { feedbackOn: false });
  const blocks = [...html.matchAll(/<div class="sm-story" data-story="([\w-]+)"[\s\S]*?<button type="button" class="sm-replay"/g)];
  assert.ok(blocks.length, `${p.path}: its stories render`);
  const js = html.indexOf("window.sfOpenMap = function"), glue = html.search(/flowStory\(\{|SafetyMap\.create\(/);
  for (const [block, map] of blocks) {
    const button = [...block.matchAll(/<a class="open-map(?: om-icon)?"[^>]*>/g)];
    const steps = [...block.matchAll(/<div class="sm-step" data-step="(\d+)" data-state="([^"]*)"[^>]*?(?: data-map-hrefs="([^"]*)")?>/g)];
    assert.ok(steps.length, `${p.path} ${map}: steps`);
    if (NO_TOOL.includes(map)) {
      assert.equal(button.length, 0, `${p.path} ${map}: a story with no full tool has no button`);
      continue;
    }
    assert.ok(TOOLS[map], `${p.path}: <MapStory map="${map}"> has a tool here, or belongs in NO_TOOL`);
    assert.equal(button.length, 1, `${p.path} ${map}: one Open Interactive Map button`);
    assert.match(block, /<div class="sm-story-graphic sm-stage">[\s\S]*<a class="open-map(?: om-icon)?"[^>]*>[\s\S]*?<\/a><\/div>/, `${p.path} ${map}: the button is in the pinned map's graphic`);
    assert.match(button[0][0], /target="_blank" rel="noopener"/, `${p.path} ${map}: and opens a new tab`);
    const rows = [];
    for (const s of steps) {
      assert.ok(s[3], `${p.path} ${map} step ${s[1]}: carries its stops' addresses`);
      const r = JSON.parse(un(s[3]));
      assert.ok(r.length >= 1, `${p.path} ${map} step ${s[1]}: one address a stop`);
      assert.equal(r[0][0], un(s[2]), `${p.path} ${map} step ${s[1]}: its first stop is the step's own state, the JSON its map is sent`);
      for (const [st, href, compact] of r) {
        rows.push({ step: +s[1], state: JSON.parse(st), href, compact });
        if (href == null) continue;
        assert.ok(href.startsWith(TOOLS[map]), `${p.path} ${map} step ${s[1]}: ${href} opens ${TOOLS[map]}`);
      }
    }
    const first = rows.find((r) => r.href);
    assert.equal(un(/href="([^"]*)"/.exec(button[0][0])[1]), BASE + first.href, `${p.path} ${map}: the button starts on the first stop's address`);
    for (const r of rows) if (r.state.slide) assert.equal(r.href, null, `${p.path} ${map} step ${r.step}: a slide over the map has no address`);
    stories.push({ page: p.path, map, rows });
  }
  if (blocks.some((b) => !NO_TOOL.includes(b[1]))) assert.ok(js > 0 && js < glue, `${p.path}: the button's script runs before the stories take their steps out of the page`);
}

// The address a story gives a step whose state matches `want` (every key of it, deep), on page `page`.
function href(page, map, want, n = 0) {
  const hit = stories.filter((s) => s.page === page && s.map === map).flatMap((s) => s.rows)
    .filter((r) => Object.entries(want).every(([k, v]) => JSON.stringify(r.state[k]) === JSON.stringify(v)));
  assert.ok(hit[n], `${page} ${map}: a stop with ${JSON.stringify(want)}`);
  return hit[n].href;
}
const query = (h) => { const u = new URL(h, "https://x"); return Object.fromEntries(new URLSearchParams(u.search || u.hash.slice(1))); };
const PART1 = "/transportation/safer-streets-whitepaper/part-1";

// 1.3 comfort: the walking map, a district, a layer, the traffic in place of the scores, a corner with its panel, a floor
{
  assert.deepEqual(query(href(`${PART1}/comfort`, "comfort", { mode: "walk" })), { mode: "walk" });
  assert.deepEqual(query(href(`${PART1}/comfort`, "comfort", { mode: "walk", d: 3, ctx: ["hin"] })), { mode: "walk", d: "3", ctx: "hin" });
  assert.deepEqual(query(href(`${PART1}/comfort`, "comfort", { mode: "walk", d: 3, top: "traffic" })), { mode: "walk", d: "3", top: "traffic" });
  const c = query(href(`${PART1}/comfort`, "comfort", { corner: [-122.40471, 37.79402] }));
  assert.ok(/^\d+$/.test(c.corner), "a corner named by a point opens as the corner the map picks for it");
  assert.deepEqual({ ...c, corner: "n" }, { mode: "walk", d: "3", corner: "n", z: "17.00", lat: "37.79402", lng: "-122.40471" });
  assert.deepEqual(query(href(`${PART1}/comfort`, "comfort", { min: 70 })), { min: "70" });
}
// the comfort story page: a street and a camera framed by bounds
assert.deepEqual(query(href("/transportation/comfort-map/story", "comfort", { streets: ["17th St"], min: 70 })),
  { min: "70", streets: "17th St", bounds: "-122.41260,37.76340,-122.39370,37.76600" });
// 1.4 transit: a tract's work places, its key lines, its tract map, the wait measure, a school's flow, a lone small map
{
  assert.deepEqual(query(href(`${PART1}/transit`, "crowding", { layer: "dest" })), { layer: "dest", tract: "06075023400" });
  assert.deepEqual(query(href(`${PART1}/transit`, "crowding", { layer: "lines" })), { layer: "lines", tract: "06075023400" });
  assert.deepEqual(query(href(`${PART1}/transit`, "crowding", { by: "tract", measure: "wait" })), { measure: "wait", tract: "06075023400", by: "tract" });
  assert.deepEqual(query(href(`${PART1}/transit`, "crowding", { layer: "flow", school: "Lincoln High" })), { layer: "flow", school: "Lincoln High" });
  assert.deepEqual(query(href(`${PART1}/transit`, "crowding", { layer: "pair" })), { group: "school", layer: "pair", school: "Lincoln High", pane: "school" });
}
// 1.5 convenience: a district; the convenience story page: a trip type and the modes
assert.deepEqual(query(href(`${PART1}/convenience`, "convenience", { district: 10 })), { district: "10" });
assert.deepEqual(query(href("/transportation/convenience-map/story", "convenience", { kind: "work", modes: "muni,bike" })), { modes: "muni,bike", kind: "work" });
// 1.6 injuries: the full map's own address fragment, its severity, district, camera and open crash
{
  const h = href(`${PART1}/injuries`, "street-safety-frame", { crash: "220540995" });
  assert.ok(h.startsWith("/transportation/street-safety/#"), "the Street Safety map keeps its state after the #");
  assert.deepEqual(query(h), { at: "-122.41720,37.78120,15.00", severity: "pain", district: "5", crash: "220540995" });
  assert.deepEqual(query(href(`${PART1}/injuries`, "street-safety-frame", { filter: { years: [2021, 2026], severity: "killed" } })), { severity: "killed", chart: "by-cause" });
}
// 1.7 through-traffic: the count sources, residential streets only, the 1.5 a minute floor, the requests, an area
{
  assert.deepEqual(query(href(`${PART1}/through-traffic`, "traffic", { sources: "counts" })), { show: "sfmta,slow,telraam", req: "none" });
  assert.deepEqual(query(href(`${PART1}/through-traffic`, "traffic", { focus: "over15", requests: true })), { min: "1.5", type: "0", show: "sfmta,slow,telraam,champ,along,model" });
  assert.deepEqual(query(href(`${PART1}/through-traffic`, "traffic", { area: "Mission" })), { show: "sfmta,slow,telraam,champ,along,model", hood: "Mission", req: "none" });
  assert.deepEqual(query(href(`${PART1}/through-traffic`, "traffic", { area: "District 3" })), { show: "sfmta,slow,telraam,champ,along,model", district: "3", req: "none" });
}
// Every Part 1 map story has the button.
for (const [page, map] of [["comfort", "comfort"], ["transit", "crowding"], ["convenience", "convenience"], ["injuries", "street-safety-frame"], ["through-traffic", "traffic"]]) {
  assert.ok(stories.some((s) => s.page === `${PART1}/${page}` && s.map === map), `Part 1 ${page}: its ${map} story has the button`);
}

// ---- a step that opts out ----
{
  const md = `<MapStory map="comfort">
<MapStep state={{"mode": "walk"}} openMap={false}>

No button here.

</MapStep>
<MapStep state={{"mode": "walk", "d": 3}}>

Here it is.

</MapStep>
</MapStory>
`;
  const out = mapStories(md, "test").text;
  const rows = [...out.matchAll(/data-map-hrefs="([^"]*)"/g)].map((m) => JSON.parse(un(m[1])));
  assert.deepEqual(rows.map((r) => r[0][1]), [null, "/transportation/comfort-map/?mode=walk&d=3"], "openMap={false} leaves that step without an address");
  assert.match(out, /<a class="open-map" href="\/transportation\/comfort-map\/\?mode=walk&amp;d=3"/, "and the button starts on the next step that has one");
  assert.ok(storyAssets(["comfort"]).head.includes("a.open-map"), "a story's head carries the button's styles");
}


// ---- a comfort step on a corner shows the button as its icon alone on a phone ----
// The corner's panel runs across the top third of a phone's screen with its grade at the top left, so the button there
// takes 44 px, not its whole label, and the panel's first row starts right of it (src/pages/transportation-comfort-map.mjs).
{
  const comfort = stories.filter((s) => s.map === "comfort").flatMap((s) => s.rows);
  assert.ok(comfort.some((r) => r.state.corner != null), "a comfort story has a corner step");
  for (const r of comfort) assert.equal(r.compact, r.state.corner != null ? 1 : 0, `comfort step ${r.step}: compact on a corner step only`);
  for (const r of stories.filter((s) => s.map !== "comfort").flatMap((s) => s.rows)) assert.equal(r.compact, 0, "other maps keep the full label");
  assert.match(OPEN_MAP_CSS, /@media \(max-width: 760px\)[\s\S]*a\.open-map\.om-icon \{ width: 44px;/, "om-icon is a 44 px square on a phone");
  assert.match(OPEN_MAP_CSS, /a\.open-map\.om-icon > span \{ position: absolute; width: 1px;/, "with its label kept for screen readers");
  assert.match(OPEN_MAP_JS, /classList\.toggle\("om-icon", !!t\[k\]\[2\]\)/, "the script sets it from the stop the map shows");
}

// ---- the map's own address for what it drew replaces the build-time one, and stays while the stop does ----
// (Bryan, 2026-12-16: "can you make sure that clicking the button goes to exactly the same map in the full map app?")
{
  const vm = await import("node:vm");
  const body = OPEN_MAP_JS.replace(/^<script>/, "").replace(/<\/script>$/, "");
  const attrs = { href: "", "data-base": "/b", "data-path": "/t/" };
  const a = { hidden: false, classList: { toggle() {} }, getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: (k) => { delete attrs[k]; } };
  Object.defineProperty(a, "href", { get: () => attrs.href, set: (v) => { attrs.href = v; } });
  const rows = [['{"s":1}', "/t/?s=1", 0], ['{"s":2}', null, 0]];
  const box = { querySelector: () => a, querySelectorAll: (sel) => (sel.includes("data-map-hrefs") ? [{ getAttribute: () => JSON.stringify(rows) }] : []) };
  const win = {}; win.self = win; win.top = win;
  vm.runInNewContext(body, { window: win, document: { querySelectorAll: () => [] }, WeakMap, JSON });
  win.sfOpenMap(box, { s: 1 });
  assert.equal(a.href, "/b/t/?s=1", "a stop starts on its build-time address");
  assert.equal(attrs["data-live"], "0");
  win.sfOpenMap(box, null, "?s=1&z=12.00&lat=37.70000&lng=-122.40000");
  assert.equal(a.href, "/b/t/?s=1&z=12.00&lat=37.70000&lng=-122.40000", "the drawn view takes its place, on the stop's tool page");
  assert.equal(attrs["data-live"], "1");
  win.sfOpenMap(box, { s: 1 });
  assert.equal(a.href, "/b/t/?s=1&z=12.00&lat=37.70000&lng=-122.40000", "the same stop sent again keeps the drawn view");
  win.sfOpenMap(box, { s: 2 });
  assert.equal(a.hidden, true, "a stop with no address hides the button");
  win.sfOpenMap(box, null, "?x=1");
  assert.equal(a.hidden, true, "and a drawn view doesn't bring it back");
}

// ---- inside the board's sandboxed frame, the button opens the tool in the whole tab ----
// (Bryan, 2026-12-16: on the board's staging copy a new tab opened "a URL that's not found".)
{
  const { OPEN_MAP_JS: js } = await import("../src/open-map-link.mjs");
  const vm = await import("node:vm");
  const body = js.replace(/^<script>/, "").replace(/<\/script>$/, "");
  for (const framed of [true, false]) {
    const a = { attrs: { target: "_blank" }, setAttribute(k, v) { this.attrs[k] = v; } };
    const win = {};
    win.self = win; win.top = framed ? {} : win;
    const doc = { querySelectorAll: (sel) => (sel === "a.open-map" ? [a] : []) };
    vm.runInNewContext(body, { window: win, document: doc, WeakMap, JSON });
    assert.equal(a.attrs.target, framed ? "_top" : "_blank", framed ? "framed: target=_top" : "top level: stays a new tab");
  }
}

console.log(`open-map-link-test: ${stories.length} stories on ${new Set(stories.map((s) => s.page)).size} pages, ${stories.reduce((n, s) => n + s.rows.length, 0)} stops checked`);
