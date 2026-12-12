#!/usr/bin/env node
// A story step can show a slide over its map: Part 1.5's "SFMTA's Equity Analysis" shows SFMTA's own "Data Review:
// Crowding" slide (Bryan, 2026-12-11, on the crowding story: "Embed the 'Data Review: Crowding' slide from this slide
// deck and link to it for credits", then highlight SFMTA's statement, then the Frequent rows). The flow story draws it
// (components/flow-story.mjs, drawSlide); this test holds the step, its image, its marks and its credit link.
// "For all issues I find, please make sure we have automated tests" (2026-12-06).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { mdPages, renderPage } from "../src/md-pages.mjs";
import { markBeats } from "../src/safety-map/frame-story.mjs";
import { FLOW_STORY_CSS } from "../src/safety-map/flow-story.mjs";
import * as flow from "../content/transportation/safer-streets-whitepaper/components/flow-story.mjs";

const PART = "/transportation/safer-streets-whitepaper/part-1";
const ASSET = "images/sfmta-equity-crowding-slide-9.webp";
const DECK = "https://www.sfmta.com/media/44654/download?inline";

// 1. The slide's own line is not a panel of text.
const { document } = parseHTML("<!doctype html><html><body></body></html>");
globalThis.document = document;
const card = document.createElement("div");
card.innerHTML = markBeats(`<p><strong>T</strong></p><p><img src="x.webp" alt="a slide"></p><p>One. [2] Two.</p>`);
assert.deepEqual(flow.panelsOf(card).map((p) => p.html.replace(/<[^>]*>/g, "").trim()), ["One.", "Two."], "an image on a line of its own is the step's slide, not a panel");

// 2. The asset is there and small enough for a phone.
const file = path.join(import.meta.dirname, "..", "content", PART, ASSET);
assert.ok(fs.existsSync(file), `the slide is at content${PART}/${ASSET}`);
assert.ok(fs.statSync(file).size < 300_000, "and under 300 KB");
// SFMTA's own over-capacity definition, Figure 8's crowding row of the FY 26-27 & 27-28 update (Bryan, 2026-12-11:
// "pull the overcapacity definition screenshot from the longer report ... highlight that it's SFMTA's overcapacity
// definition").
const DEF = path.join(import.meta.dirname, "..", "content", PART, "images/sfmta-overcapacity-definition-figure-8.webp");
assert.ok(fs.existsSync(DEF), "SFMTA's over-capacity definition is cropped from Figure 8");
assert.ok(fs.statSync(DEF).size < 100_000, "and under 100 KB");

// 3. The transit page publishes the slide in the equity step, with its states.
const page = mdPages().find((p) => p.path === `${PART}/transit`);
const src = fs.readFileSync(path.join(import.meta.dirname, "..", "content", PART, "transit.mdx"), "utf8");
const step = src.split("<MapStep").find((s) => /\*\*SFMTA's Equity Analysis\*\*/.test(s));
assert.ok(step, "the Commutes story has the SFMTA's Equity Analysis step");
assert.match(step, new RegExp(`!\\[[^\\]]+\\]\\(${ASSET.replace(/\./g, "\\.")}\\)`), "with the slide on a line of its own");
const state = JSON.parse(step.match(/state=\{(\{.*?\})\} states=/)[1]);
const states = JSON.parse(step.match(/states=\{(\{.*?\})\}>/)[1]);
assert.equal(state.slide.href, DECK, "the credit links SFMTA's deck");
assert.match(state.slide.credit, /SFMTA.*slide 9/, "and names it");
assert.equal(state.slide.marks.length, 0, "the slide comes in plain");
assert.equal(states["1.2"].slide.marks.length, 1, "then SFMTA's statement is marked");
assert.equal(states["2"].slide.marks.length, 2, "then the Frequent equity and non-equity rows");
for (const m of [...states["1.2"].slide.marks, ...states["2"].slide.marks]) assert.ok(m.length === 4 && m.every((v) => v >= 0 && v <= 100), "each mark is a box in percent of the slide");
const html = renderPage(page, { feedbackOn: false });
assert.match(html, /<img [^>]*src="[^"]*part-1\/images\/sfmta-equity-crowding-slide-9\.webp"/, "the page publishes the slide image");

// 3b. The wait-time story's reliability step shows SFMTA's Figure 13, then marks the Metro/Rapid and Frequent
// headway-adherence cells (Bryan's story page, Story 2 card 3: "Show SFMTA's 'Figure 13 Reliability by Service
// Category, (Daytime)' table", then "Highlight frequent and rapid bus headway adherence").
const FIG13 = "images/sfmta-equity-reliability-figure-13.webp";
const fig13 = path.join(import.meta.dirname, "..", "content", PART, FIG13);
assert.ok(fs.existsSync(fig13) && fs.statSync(fig13).size < 150_000, `Figure 13 is at content${PART}/${FIG13}, under 150 KB`);
const rel = src.split("<MapStep").find((s) => s.includes(FIG13));
assert.ok(rel, "the wait-time story has the Figure 13 step");
assert.match(rel, /Muni Equity Route performance is better or similar to non-equity routes in the same service category/, "with SFMTA's sentence");
const relState = JSON.parse(rel.match(/state=\{(\{.*?\})\} states=/)[1]);
const relStates = JSON.parse(rel.match(/states=\{(\{.*?\})\}>/)[1]);
assert.equal(relState.slide.href, "https://www.sfmta.com/media/44786/download?inline", "the credit links SFMTA's report");
assert.match(relState.slide.credit, /Figure 13/, "and names the figure");
assert.equal(relState.slide.marks.length, 0, "the table comes in plain");
assert.equal(relStates["2"].slide.marks.length, 2, "then the Metro/Rapid and Frequent headway-adherence cells are marked");
for (const m of relStates["2"].slide.marks) assert.ok(m.length === 4 && m.every((v) => v >= 0 && v <= 100), "each mark is a box in percent of the table");
assert.match(html, /<img [^>]*src="[^"]*part-1\/images\/sfmta-equity-reliability-figure-13\.webp"/, "the page publishes Figure 13");

// 3c. After the Frequent rows, "2.5" cross-fades to SFMTA's own over-capacity definition, Figure 8's crowding row,
// labelled (Bryan, 2026-12-11, thread kmox12thwfv2), as "Also, \"over capacity\" only counts ..." comes in.
const def = states["2.5"];
assert.ok(def, "the equity step has a 2.5 state");
assert.equal(def.slide.src, "images/sfmta-overcapacity-definition-figure-8.webp", "which shows Figure 8's crowding row");
assert.equal(def.slide.label, "SFMTA's over-capacity definition", "labelled as SFMTA's definition");
assert.match(def.slide.credit, /Figure 8/, "credited to Figure 8");
assert.equal(def.slide.marks.length, 1, "with the definition marked");
assert.ok(def.slide.ratio > 3 && def.slide.ratio < 4, "at the crop's own shape");
for (const k of ["layer", "measure", "box"]) assert.equal(def[k], states["2"][k], `and the map's ${k} as in 2`);
assert.match(step, /\[2\.5\] Also, "over capacity" only counts/, "the words come in with it");
assert.match(step, /\n!\[[^\]]+\]\(images\/sfmta-overcapacity-definition-figure-8\.webp\)\n/, "the card names Figure 8 on a line of its own, so the site publishes it");
assert.match(html, /<img [^>]*src="[^"]*part-1\/images\/sfmta-overcapacity-definition-figure-8\.webp"/, "and the page does");
assert.deepEqual(flow.panelsOf((() => { const c = document.createElement("div"); c.innerHTML = markBeats(`<p><img src="a.webp"></p><p><img src="b.webp"></p><p>One.</p>`); return c; })()).map((p) => p.html.replace(/<[^>]*>/g, "")), ["One."], "a second image line is not a panel either");

// 3d. The slide fades in over the map and cross-fades to a new source (Bryan, 2026-12-11: "I expected it to appear and
// cross-fade over from the map. No more map needed after this"); a relative "src" reads from the card image's folder.
assert.match(FLOW_STORY_CSS, /\.fl-slide \{[^}]*opacity: 0;[^}]*transition: opacity \.5s/, "the slide starts clear and fades");
assert.match(FLOW_STORY_CSS, /\.fl-slide\.fl-up \{[^}]*opacity: 1;/, "up, it covers the map");
assert.match(FLOW_STORY_CSS, /\.fl-slide-layer\.fl-gone \{[^}]*opacity: 0;/, "and an old source fades out under the new one");
const slideSrc = new Function("return " + String(flow.flowStory).match(/function slideSrc\(sl, pic, pics\) \{[\s\S]*?\n  \}/)[0])();
const SITE = "https://sf-works.org/transportation/safer-streets-whitepaper/part-1/images/sfmta-equity-crowding-slide-9.webp";
const BOARD = "http://127.0.0.1:8787/workspaces/w/docs/d-x/assets/images/sfmta-equity-crowding-slide-9.webp";
const own = { getAttribute: () => "/x/part-1/images/f8.webp", src: "https://sf-works.org/x/part-1/images/f8.webp" };
assert.equal(slideSrc({ src: "images/f8.webp" }, { src: SITE }, [own]), own.src, "the card's own image line first");
assert.equal(slideSrc({}, { src: SITE }), SITE, "with no src, the card's own image");
assert.equal(slideSrc({ src: "images/f8.webp" }, { src: SITE }), "https://sf-works.org/transportation/safer-streets-whitepaper/part-1/images/f8.webp", "a src beside it on the site");
assert.equal(slideSrc({ src: "images/f8.webp" }, { src: BOARD }), "http://127.0.0.1:8787/workspaces/w/docs/d-x/assets/images/f8.webp", "and on the board");

// 3e. The board's <MapStep> draws the image line as an image from the doc's assets, not as text: the board doc showed
// "![SFMTA slide 9 ...](images/...)" as words and no slide (Bryan, 2026-12-11: "This is not showing up yet").
globalThis.location = { pathname: "/workspaces/w/docs/d-x" };
const { default: mountStep } = await import("../content/transportation/safer-streets-whitepaper/components/map-step.mjs");
const stepEl = document.createElement("div");
mountStep(stepEl, { state: {}, children: [{ textContent: "**T**" }, { textContent: "![a slide](images/sfmta-equity-crowding-slide-9.webp)" }, { textContent: "[1] One." }] });
const im = stepEl.querySelector(".ms-card img");
assert.ok(im, "the board card has the slide as an image");
assert.equal(im.getAttribute("src"), "/workspaces/w/docs/d-x/assets/images/sfmta-equity-crowding-slide-9.webp", "read from the doc's assets");
assert.ok(!/!\[/.test(stepEl.textContent), "and no markdown left as words");

// 4. The site's copy of the story carries the slide layer.
assert.match(FLOW_STORY_CSS, /\.fl-slide \{/, "the slide layer is styled");
assert.match(FLOW_STORY_CSS, /\.fl-slide-mark \{/, "and its marks");
assert.match(String(flow.flowStory), /function drawSlide\(\)/, "the flow story draws it, inside flowStory so the site's printed copy has it");
console.log("story-slide-test: ok");
