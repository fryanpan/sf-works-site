#!/usr/bin/env node
// The comfort story's words scroll up over its map (src/safety-map/flow-story.mjs). Bryan, 2026-12-11: "Let's lose the
// titles on each text panel", "Lose the next/prev buttons. Add a fixed 'Exit' button that skips over the whole story",
// "No more snapping. Have the next panel scroll into view right as the last panel exits the view." The other stories
// keep frame-story.mjs until he has judged this one.
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { mdPages, renderPage } from "../src/md-pages.mjs";
import { markBeats, beatStops } from "../src/safety-map/frame-story.mjs";
import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
import { flowStoryGlue, FLOW_STORY_CSS } from "../src/safety-map/flow-story.mjs";
import * as flow from "../content/transportation/safer-streets-whitepaper/components/flow-story.mjs";
import { CALLOUTS } from "../src/comfort-map/callouts.mjs";
import { mapStories } from "../src/safety-map/story.mjs";
import { calloutShare, cornerGrade } from "../src/comfort-map/story.mjs";
import { inlineStory } from "../scripts/site-files.mjs";

const { panelsOf, fadeOf } = flow;

const PART = "/transportation/safer-streets-whitepaper/part-1";
const html = (s) => renderPage(mdPages().find((p) => p.path === `${PART}/${s}`), { feedbackOn: false });

// Panels: no title, one a paragraph, one a "[2]" mark, each knowing which map state it takes.
const { document } = parseHTML("<!doctype html><html><body></body></html>");
globalThis.document = document;
const card = document.createElement("div");
card.innerHTML = markBeats("<p><strong>A Title</strong></p><p>One. [2] Two, <strong>bold</strong>.</p><p>Three.</p>");
const got = panelsOf(card).map((p) => [p.html.replace(/<[^>]*>/g, "").trim(), p.beat]);
assert.deepEqual(got, [["One.", 1], ["Two, bold.Three.", 2]]);
// A paragraph with no mark of its own is a second paragraph in the same panel, not a panel of its own (Bryan, 2026-12-11).
const two = document.createElement("div");
two.innerHTML = markBeats("<p>[1] Look. [2] About 5,500 take transit.</p><p>2,000 go downtown.</p><p>[3] Next.</p>");
const parts = panelsOf(two);
assert.deepEqual(parts.map((p) => p.beat), [1, 2, 3], "three panels, one per mark");
assert.equal((parts[1].html.match(/<p\b/g) || []).length, 2, "the [2] panel holds two paragraphs");
assert.match(parts[1].html, /About 5,500 take transit\.<\/p><p>2,000 go downtown\.<\/p>/, "in order, with the break kept");

const page = html("comfort");
assert.match(page, /fl-exit/, "the comfort story has the fixed Exit button");
assert.match(page, />Skip to End</, "named \"Skip to End\" (Bryan, 2026-12-11)");
assert.doesNotMatch(page, /fs-nav|fs-prev|fs-snap|scroll-snap|stepScroll/, "and no buttons, counter or snapping");
assert.match(FLOW_STORY_CSS, /\.fl-sub \{ display: none; \}/, "words waiting for their step take no room, so the panel has no empty space (Bryan, 2026-12-11: \"Why is this bubble so tall\")");
assert.match(FLOW_STORY_CSS, /\.fl-panel > \* \+ \* \{ margin-top: \.6em !important; \}/, "a panel's second paragraph sits apart from its first (Bryan, 2026-12-11: \"Please keep paragraph formatting\")");
assert.match(FLOW_STORY_CSS, /\.fl-panel \{[^}]*margin: 0 0 var\(--fl-h, 100svh\)/, "one screen parts two panels");
assert.match(FLOW_STORY_CSS, /fl-on > \.fl-list \{[^}]*padding: var\(--fl-h, 100svh\) 0;/, "and the first waits a screen below, and the last leaves before the map does");
// Every Part 1 story scrolls its words over its map (Bryan, 2026-12-11, "Roll it out").
for (const s of ["transit", "convenience", "injuries"]) {
  assert.match(html(s), />Skip to End</, `${s}: the scrolling story`);
  assert.doesNotMatch(html(s), /fs-nav|fs-prev|stepScroll/, `${s}: with no stepped story left`);
}

// The flow story's Skip to End button sits fixed at the frame's top right, so each map it frames is opened with ?flow
// and moves what it keeps there (key, chart, card, the small maps, a phone's title) below or clear of the button.
{
  const C = path.join(SITE, "content/transportation/safer-streets-whitepaper/components"), board = fs.readFileSync(path.join(C, "map-story.mjs"), "utf8");
  for (const m of ["comfort-map/?story&flow", "convenience-map/?story=1&flow", "crowded-trips/story/?story=1&flow", "street-safety/story/?story=1&flow"]) assert.ok(board.includes(m), `the board opens ${m}`);
  for (const s of ["convenience", "transit", "injuries"]) assert.match(html(s), /\?story=1&(amp;)?flow"/, `${s}: the site opens its map with ?flow`);
  const src = (f) => fs.readFileSync(path.join(SITE, f), "utf8");
  assert.match(src("src/muni-crowded-trips.mjs"), /html\.cc-story\.cc-flow:not\(\.cc-key-low\) \.cct-key \{ top: 66px; \}/, "crowding: its key starts below the button");
  assert.match(src("src/convenience-map/story.mjs"), /html\.cm-story\.cm-flow \.app\.multi #multi \{ padding-top: max\(62px/, "convenience: the small maps start below it");
  assert.match(src("src/convenience-map/story.mjs"), /html\.cm-story\.cm-flow \.stage-head \{ padding-right: 146px; \}/, "convenience: a phone's title ends before it");
  assert.match(src("src/pages/embed-street-safety.mjs"), /html\.sst-flow\.sst-narrow \.sst \.sm-chart, html\.sst-flow\.sst-narrow \.sst \.sm-cardslot \{ top: 58px; \}/, "street safety: the chart and card start below it");
  assert.match(src("src/pages/embed-street-safety.mjs"), /!m\.cover && !\(html\.classList\.contains\("sst-flow"\) && !matchMedia/, "street safety: a wide flow frame lays out wide");
}

// A card's several steps come closer: half a screen parts them, and a panel fades once its foot is at the middle of
// the screen, which is when the next comes in. Cards with no "[2]" mark, and a card's last step, keep the whole screen.
assert.match(FLOW_STORY_CSS, /\.fl-panel\.fl-more \{[^}]*margin-bottom: calc\(var\(--fl-h, 100svh\) \/ 2\)/);
assert.deepEqual([844, 423, 422, 250, 84, 0, -50].map((b) => Number(fadeOf(b, 844).toFixed(2))), [1, 1, 1, 0.49, 0, 0, 0]);
assert.match(flowStoryGlue({}), /still\(\) \? "" : fadeOf/, "and nothing fades for a reader who asks for less motion");

// One source: the site's page carries the component's own functions and CSS, word for word, and the board's <MapStory>
// imports them and runs them for every Part 1 story. Neither has its own copy.
{
  const C = path.join(SITE, "content/transportation/safer-streets-whitepaper/components"), board = fs.readFileSync(path.join(C, "map-story.mjs"), "utf8");
  for (const f of ["panelsOf", "fadeOf", "flowStory"]) assert.ok(page.includes(String(flow[f])), `the site's page runs the component's ${f}()`);
  assert.ok(page.includes(flow.FLOW_CSS), "and its CSS");
  assert.match(board, /^import \{ flowStory, FLOW_CSS \} from '\.\/flow-story\.mjs';$/m, "the board imports it");
  assert.match(board, /style\.textContent = `\$\{FLOW_CSS\}/);
  assert.deepEqual(board.match(/^  '?[\w-]+'?: \{ flow: true/gm), ["  comfort: { flow: true", "  convenience: { flow: true", "  crowding: { flow: true", "  'wait-sim': { flow: true", "  'street-safety': { flow: true"], "for all four Part 1 stories (Bryan, 2026-12-11: \"Roll it out\") and the wait-time simulation");
  for (const f of ["src/safety-map/flow-story.mjs", path.join(C, "map-story.mjs")]) assert.doesNotMatch(fs.readFileSync(path.resolve(SITE, f), "utf8"), /\.fl-panel|fl-exit|function (panelsOf|fadeOf|flowStory)\b/, `${f}: no copy of its own`);
  assert.equal(String(flow.flowStory).includes("</script"), false, "and it can sit in a script");
}

// Run as the board runs it: each card's panels, and which of them the next follows closely.
{
  const { document: d } = parseHTML('<html><body><div id="box"><div id="g"></div><div id="l"></div><div id="cards">' +
    ["One.", "Two. [2] Three. [3] Four.", "Five.</p><p>Six."].map((t) => `<div>${markBeats("<p>" + t + "</p>")}</div>`).join("") + "</div></div></body></html>");
  const keep = [globalThis.document, globalThis.window], $ = (id) => d.getElementById(id);
  globalThis.document = d;
  globalThis.window = { innerHeight: 800, matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {}, IntersectionObserver: 1 };
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
  for (const id of ["box", "g"]) $(id).getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 800, height: 800 });
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(d.createElement("div")));
  proto.getBoundingClientRect = () => ({ top: 9999, bottom: 9999, left: 0, right: 0, height: 0 });
  flow.flowStory({ box: $("box"), graphic: $("g"), slot: $("g"), list: $("l"), cards: [...$("cards").children].map((card) => ({ card, state: {}, states: {} })), stops: beatStops, frame() {}, messages: {}, origin: "*" });
  assert.deepEqual([...d.querySelectorAll(".fl-panel")].map((e) => e.textContent.trim() + (e.classList.contains("fl-more") ? " +" : "")), ["One.", "Two. +", "Three. +", "Four.", "Five.Six."], "two paragraphs with no mark between them are one panel");

  // A panel's timed changes: one after another once it is in, all at once for a reader who moves on, and never again.
  const realTimeout = globalThis.setTimeout, timers = [], sent = [], on = {}, map = { postMessage: (m) => sent.push(m.state.v) };
  globalThis.setTimeout = (f, ms) => (timers.push({ f, ms }), timers.length);
  const realClear = globalThis.clearTimeout;
  globalThis.clearTimeout = (id) => { if (typeof id === "number" && timers[id - 1]) timers[id - 1].done = true; };
  Object.assign(globalThis.window, { addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, IntersectionObserver: undefined });
  globalThis.requestAnimationFrame = (f) => f();
  $("l").innerHTML = ""; $("box").querySelector(".fl-bar").remove();
  const mk = (t) => { const c = d.createElement("div"); c.innerHTML = `<p>${t}</p>`; return c; };
  flow.flowStory({ box: $("box"), graphic: $("g"), slot: $("g"), list: $("l"), stops: beatStops, messages: { state: "s", ready: "r", idle: "i" }, origin: "*",
    cards: [{ card: mk(markBeats("One. [1.2] More.")), state: { v: 1 }, states: { "1.1": { v: 1.1 }, "1.2": { v: 1.2, after: 3 } } }, { card: mk(markBeats("Two.</p><p>[1.5] Later.")), state: { v: 2 }, states: { "1.5": { v: 2.5 } } }],
    frame: () => { const f = d.createElement("iframe"); Object.defineProperty(f, "contentWindow", { value: map }); return f; } });
  await new Promise((r) => realTimeout(r, 5));
  let y = -300;
  [...d.querySelectorAll(".fl-panel")].forEach((e, i) => { e.getBoundingClientRect = () => ({ top: 400 + i * 1000 - y, bottom: 500 + i * 1000 - y, left: 0, right: 400, height: 100 }); });
  const scroll = (to) => { y = to; on.scroll.forEach((f) => f()); }, tick = () => { const t = timers.pop(); t.f(); return t.ms; };
  on.message.forEach((f) => f({ source: map, data: { type: "r" } }));
  // A panel's changes follow the scroll (Bryan, 2026-12-11: "I expect 1.1 ... to show up when the grey textbox is 1.1
  // of the way up ... if I scroll backwards in reverse that things playback backwards"), and from the middle of the
  // screen ("I expected 1.5 to start sooner -- like when the first bubble passes midline"). The screen is 800 tall, so
  // the first comes in as the panel's top passes 400, and the next 64 px further up.
  scroll(-300);
  assert.deepEqual(sent, [1], "wholly on screen: the card's map, nothing more yet");
  scroll(0);
  assert.deepEqual(sent, [1, 1.1], "its top at the middle, its 1.1");
  // "[1.2]" in the words keeps them in one panel, and they fade in with the map's 1.2 (Bryan, 2026-12-11: "don't split
  // them up, just fade in that text when you show the corresponding item on the diagram")
  const more = () => d.querySelector(".fl-panel .fl-sub");
  // A paragraph whose words come in later stays on show for the words it has now: a CSS ":only-child" rule hid "Here are
  // the lines ..." with its "[1.5]" words and left an empty box (Bryan, 2026-12-11: "There's text box that doesn't show
  // anything?"). Only a paragraph made wholly of later words waits.
  assert.doesNotMatch(FLOW_STORY_CSS, /only-child/, "no CSS rule decides it, since :only-child ignores text");
  const firstP = d.querySelector(".fl-panel p"), card2 = () => d.querySelectorAll(".fl-panel")[1].querySelectorAll("p");
  assert.deepEqual([firstP.classList.contains("fl-wait"), firstP.textContent.replace(/\s+/g, " ").trim()], [false, "One. More."], "a paragraph with words now and words later shows");
  assert.deepEqual([...card2()].map((e) => e.classList.contains("fl-wait")), [false, true], "a paragraph of only later words takes no room");
  assert.deepEqual([d.querySelectorAll(".fl-panel").length, more()?.textContent, more()?.classList.contains("fl-in")], [2, "More.", false]);
  scroll(70);
  assert.deepEqual([sent, more().classList.contains("fl-in")], [[1, 1.1, 1.2], true], "then its 1.2, and the words with it");
  scroll(0);
  assert.deepEqual([sent.at(-1), more().classList.contains("fl-in")], [1.1, false], "back down plays it in reverse");
  // "[1.5]" comes in with the card's first change, "1.5", not after five of them: the words "The width of each line ..."
  // and "Also, \"over capacity\" ..." never showed, since a mark's number was read as a count.
  const later = () => d.querySelectorAll(".fl-panel")[1].querySelector(".fl-sub");
  scroll(1000);
  assert.deepEqual([sent.at(-1), later()?.textContent, later()?.classList.contains("fl-in")], [2.5, "Later.", true], "the next card's 1.5, and its words");
  assert.deepEqual([...card2()].map((e) => e.classList.contains("fl-wait")), [false, false], "and its paragraph with them");
  scroll(-300);
  assert.deepEqual(sent.slice(-1), [1], "back up to the panel, and only what its place calls for");
  assert.equal(timers.filter((t) => t.ms !== 6000).length, 0, "no timers");
  // The map names every photo as the story starts, and each starts loading out of sight (Bryan, 2026-12-11: "Please
  // pre-load the photos so they don't take time to load"); its step then shows the same one in place.
  const photo = { label: "V", img: "https://commons.wikimedia.org/x.jpg", by: "a", license: "CC BY-SA 4.0", href: "https://commons.wikimedia.org/wiki/File:x.jpg" };
  on.message.forEach((f) => f({ source: map, data: { type: "sfworks:story-preload", photos: [photo] } }));
  const pre = d.querySelector(".fl-photo img");
  assert.deepEqual([pre?.getAttribute("src"), pre?.parentNode.style.visibility], [photo.img, "hidden"], "a story's photos start loading as it starts");
  on.message.forEach((f) => f({ source: map, data: { type: "sfworks:story-photos", photos: [{ ...photo, box: [10, 20, 240, 135] }] } }));
  assert.deepEqual([d.querySelectorAll(".fl-photo").length, pre.parentNode.style.visibility, pre.parentNode.style.left], [1, "", "10px"], "and its step shows that same one");
  // a map that never says it's done holds them 6 seconds at most
  timers.filter((t) => !t.done && t.ms === 6000).forEach((t) => (t.done = true));

  // A map for a later part than the words have comes in halfway through the panel's way up, and goes again on the way back.
  on.scroll = []; on.message = []; sent.length = 0;
  $("l").innerHTML = ""; $("box").querySelector(".fl-bar").remove();
  flow.flowStory({ box: $("box"), graphic: $("g"), slot: $("g"), list: $("l"), stops: beatStops, messages: { state: "s", ready: "r", idle: "i" }, origin: "*",
    cards: [{ card: mk("One."), state: { v: 1 }, states: { 2: { v: 1.5 } } }, { card: mk("Two."), state: { v: 2 } }],
    frame: () => { const f = d.createElement("iframe"); Object.defineProperty(f, "contentWindow", { value: map }); return f; } });
  await new Promise((r) => realTimeout(r, 5));
  y = 0;
  [...d.querySelectorAll(".fl-panel")].forEach((e, i) => { e.getBoundingClientRect = () => ({ top: 400 + i * 1000 - y, bottom: 500 + i * 1000 - y, left: 0, right: 400, height: 100 }); });
  on.message.forEach((f) => f({ source: map, data: { type: "r" } }));
  for (const to of [0, 60, 0, 60, 700]) scroll(to);
  assert.deepEqual(sent.filter((v, i) => v !== sent[i - 1]), [1, 1.5, 1, 1.5, 2]);
  globalThis.setTimeout = realTimeout; globalThis.clearTimeout = realClear;
  [globalThis.document, globalThis.window] = keep;
}

// The streets the biking steps point out, near the figures Bryan's steps ask for: "a Slow Street (he guessed 55%
// comfortable), JFK (80%), and a painted bike lane (25%)", and the next step's, which its 70% filter must not hide. The
// cards print the data's own figure; when the data moves a street more than 3 points from these, pick another.
const near = { "Slow Sanchez": 55, "JFK Promenade": 80, "Portola painted lane": 25, "Valencia": 80, "17th Street Quick Build": 80, "Sunset Dunes": 81 };
// The walking step's two corners carry the grade their label names, in the data.
const corners = { "Grade A (calmest)": "A", "Grade F (highest stress)": "F" };
for (const [label, g] of Object.entries(corners)) {
  const at = cornerGrade(label);
  assert.ok(at.ft < 10 && at.grade === g, `${label}: the corner there grades ${at.grade}, ${Math.round(at.ft)} ft away`);
}
assert.deepEqual(Object.keys(CALLOUTS).sort(), [...Object.keys(near), ...Object.keys(corners)].sort());
for (const [label, c] of Object.entries(CALLOUTS)) {
  if (c.corner) continue;
  const { pct, blocks } = calloutShare(label);
  assert.ok(blocks > 0 && Math.abs(pct - near[label]) <= 3, `${label}: ${pct}% comfortable on ${blocks} blocks in the data, not about ${near[label]}%`);
  // a photo with a credit, or a street known to have none
  if (label === "17th Street Quick Build") { assert.equal(c.photo, undefined); continue; }
  assert.ok(c.photo.by && /^CC BY/.test(c.photo.license) && /^https:\/\/(www\.mapillary\.com|commons\.wikimedia\.org)\//.test(c.photo.href), `${label}: a photo with its author, licence and page`);
}
const named = [...page.matchAll(/data-states?="([^"]*)"/g)].flatMap((m) => { const s = JSON.parse(m[1].replace(/&quot;/g, '"')); return [s, ...Object.values(s)].flatMap((x) => x?.callouts || []).map((x) => x.label || x); });
for (const label of named) assert.ok(CALLOUTS[label], `"${label}" is a street the map can point out`);

// Timed changes to a step's map: in order, each over the one before, 1.5 seconds apart or as said; what follows starts
// from the last; and only a story whose words scroll over its map may have them.
assert.deepEqual(beatStops({ a: 1 }, { "1.2": { c: 3, after: 3 }, "1.1": { b: 2 }, 2: { a: null } }, { max: 1, after: {} }),
  [{ state: { a: 1 }, after: 0, subs: [{ state: { a: 1, b: 2 }, after: 1.5 }, { state: { a: 1, b: 2, c: 3 }, after: 3 }] }, { state: { b: 2, c: 3 }, after: 0 }]);
const timed = (map) => mapStories(`<MapStory map="${map}">\n<MapStep state={{}} states={{"1.1": {"min": 70}}}>\n\nWords.\n\n</MapStep>\n</MapStory>\n`, "t");
assert.match(timed("comfort").text, /data-states="[^"]*1\.1/);
assert.throws(() => timed("traffic"), /timed part/);

const plain = '<body><div data-story="comfort"></div></body>';
assert.equal(inlineStory(plain, ""), plain, "sf-works.org frames the map by its address");
console.log("flow-story-test: ok");
