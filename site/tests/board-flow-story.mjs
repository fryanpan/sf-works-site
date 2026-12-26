// For the board story browser tests whose story scrolls its words over the map (flow-story.mjs): a <MapStory> block as
// a Part 1 page carries it, a stand-in board doc that draws it, and the panels a reader should meet, each with its words
// and the map state it sends. The panels are worked out here with the board's own <MapStep> and flow-story.mjs's
// panelsOf(), so a test reads them from the same code the doc runs, and states from frame-story.mjs's beatStops(), which
// tests/story-beats-test.mjs holds the board's copy to.

import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";
import { beatStops } from "../src/safety-map/frame-story.mjs";

const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const { default: MapStep } = await import(path.join(COMPONENTS, "map-step.mjs"));
const flow = await import(path.join(COMPONENTS, "flow-story.mjs"));

/** The <MapStory map="<map>"> blocks of a Part 1 page, each { source, steps }. */
export function storyBlocks(file, map) {
  const text = fs.readFileSync(path.join(SITE, file), "utf8");
  const re = new RegExp(`^<MapStory map="${map}">\\n([\\s\\S]*?)^</MapStory>`, "gm");
  return [...text.matchAll(re)].map((m) => ({ source: m[0], steps: parseSteps(m[1], path.basename(file)) }));
}

/**
 * The panels a reader meets, in order: [{ step, beat, text, state, late }]. With reduced motion a panel's own timed
 * changes ("1.1" ...) all come in at once, so its state is the last of them. A card's last panel also carries the
 * states of any later parts its words have no mark for ("6" with no "[6]"), which come in as the panel passes the
 * middle of the screen: `late`, in order.
 */
export function panelsOf(block) {
  const { document } = parseHTML("<!doctype html><html><body></body></html>");
  const was = { document: globalThis.document, location: globalThis.location };
  globalThis.document = document;
  globalThis.location = { pathname: "/workspaces/test/docs/d" };
  try {
    const typed = block.source.split(/<MapStep\b/).slice(1).map((s) => s.slice(s.indexOf("}}>") + 3, s.indexOf("</MapStep>")).split(/\n[ \t]*\n/).filter((t) => t.trim()));
    const out = [];
    block.steps.forEach((s, i) => {
      const el = document.createElement("div");
      MapStep(el, { state: s.state, states: s.states, children: [] });
      el.sfWords(typed[i]);
      const parts = flow.panelsOf(el.querySelector(".ms-card"));
      const max = parts.reduce((m, p) => Math.max(m, p.beat), 1);
      const stops = beatStops(s.state, s.states || {}, { max, after: {} });
      const last = (b) => (b.subs ? b.subs[b.subs.length - 1].state : b.state);
      parts.forEach((p, k) => {
        const holder = document.createElement("div");
        holder.innerHTML = p.html;
        // a "[1.5]" mark splits the beat's "1.x" changes: a panel ends on the last change before the next "[1.m]" panel
        const b = stops[p.beat - 1], nums = Object.keys(s.states || {}).filter((key) => key.indexOf(p.beat + ".") === 0).map((key) => Number(key.split(".")[1])).sort((x, y) => x - y);
        const nextSub = parts.slice(k + 1).find((q) => q.beat === p.beat && q.sub > p.sub), upTo = nextSub ? nextSub.sub : Infinity;
        const end = nums.filter((v) => v < upTo).length;
        out.push({ step: i, beat: p.beat, sub: p.sub, text: holder.textContent.replace(/\s+/g, " ").trim(), state: end && b.subs ? b.subs[end - 1].state : b.state, late: k === parts.length - 1 ? stops.slice(max).map(last) : [] });
      });
    });
    return out;
  } finally {
    globalThis.document = was.document;
    globalThis.location = was.location;
  }
}

/** A stand-in board doc that draws the block: a header and a scrolling column, the board's own wrappers, and the tag's
 * source beside it, as the board keeps it, so <MapStory> parts the paragraphs as they were typed. `source`, a module's
 * address, is what hands the story its own text to edit: its default export takes the text and gives the board's
 * `source` argument (tests/board-source.mjs). source.redraw(resume) then draws the story again from its text. */
export function boardHost(map, block, source = "") {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  // JSX runs a step's words together into one text node
  const steps = block.steps.map((s) => ({ state: s.state, states: s.states || null, md: s.md.replace(/\s+/g, " ") }));
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html, body { margin: 0; height: 100%; overflow: hidden; font: 16px/1.5 Georgia, serif; }
header { height: 80px; background: #eee; }
.prose { position: absolute; top: 80px; bottom: 0; left: 0; right: 0; overflow-y: auto; padding: 24px 16px; box-sizing: border-box; }
.col { max-width: 1010px; margin: 0 auto; }
.filler { height: 900px; }
</style></head><body><header></header><div class="prose"><div class="col">
<p class="filler">Text above the story.</p>
<div class="mdx-block has-component"><div class="mdx-view"><div class="mdx-live"><div id="host"></div><div class="mdx-live-status" hidden></div></div><button class="mdx-edit" hidden>Edit</button></div><pre class="mdx-source" hidden>${esc(block.source)}</pre></div>
<div class="mdx-block"><code>import MapStory, MapStep</code></div>
<p class="filler">Text below the story.</p>
</div></div>
<script type="module">
import MapStory from "/components/map-story.mjs";
import MapStep from "/components/map-step.mjs";
const steps = ${JSON.stringify(steps).replace(/</g, "\\u003c")};
const tag = (fn, props, children, source) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }, undefined, source); return el; };${source ? `
const { default: boardSource } = await import(${JSON.stringify(source)});
const source = window.boardSource = boardSource(document.querySelector(".mdx-source"));` : ""}
const card = (s) => tag(MapStep, s.states ? { state: s.state, states: s.states } : { state: s.state }, [document.createTextNode(s.md)]);
${source ? `// As the board does after an edit: the drawing's own cleanup, then a new drawing in the same place.
const { storySteps } = await import("/components/story-editor.mjs");
let end = null, was = source.text();
const draw = (list) => { const el = document.createElement("div"); el.className = "mdx-component"; end = MapStory(el, { map: ${JSON.stringify(map)}, children: list.map(card) }, undefined, source); return el; };
const prop = (t, name) => { const from = t.search(new RegExp("\\\\s" + name + "=\\\\{")); for (let a = t.indexOf("{", from) + 1, z = a; from >= 0 && (z = t.indexOf("}", z) + 1); ) try { return JSON.parse(t.slice(a, z)); } catch {} return null; };
window.boardDraws = 1;
source.redraw = (resume) => {
  const text = source.text();
  if (text === was) return;
  source.takeDown();
  source.drawAgain(resume);
};
source.takeDown = () => end();
source.drawAgain = (resume) => {
  const text = was = source.text();
  source.resume = resume;
  document.querySelector(".mdx-live").replaceChildren(draw(storySteps(text).map((s) => ({ state: prop(text.slice(s.start, s.open), "state") || {}, states: prop(text.slice(s.start, s.open), "states"), md: text.slice(s.show ? s.show.to : s.open, s.close).replace(/\\s+/g, " ") }))));
  window.boardDraws++;
};
document.getElementById("host").replaceWith(draw(steps));` : `document.getElementById("host").replaceWith(tag(MapStory, { map: ${JSON.stringify(map)} }, steps.map(card)));`}
</script></body></html>`;
}

/** Where the story's panels are: which are on screen, the first one's words and box, and the frame, Exit and screen. */
export const WHERE = () => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
  const sc = document.querySelector(".prose"), view = box(sc), all = [...document.querySelectorAll(".ms-flow .fl-panel")];
  // On a phone the panels stack at the foot of the screen and a passed one fades out where it sits (opacity 0,
  // visibility hidden), so "on screen" means a panel a reader can see, not one whose box is in the viewport.
  const seen = (t) => { const c = getComputedStyle(t); return c.visibility !== "hidden" && +c.opacity > 0.05; };
  const showing = all.map((t, k) => ({ k, t, b: box(t) })).filter(({ t, b }) => b.bottom > view.top && b.top < view.bottom && seen(t));
  const mid = (view.top + view.bottom) / 2, one = showing.sort((a, b) => Math.abs((a.b.top + a.b.bottom) / 2 - mid) - Math.abs((b.b.top + b.b.bottom) / 2 - mid))[0];
  return { panels: all.length, showing: showing.map(({ k }) => k).sort((a, b) => a - b), at: one ? one.k : -1, text: one ? one.t.textContent.replace(/\s+/g, " ").trim() : "", box: one?.b,
    graphic: box(document.querySelector(".fl-graphic")), exit: box(document.querySelector(".fl-exit")), view, vw: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth };
};

/** In the map's frame: keep each state the story sends it, in window.__states. */
export const LISTEN = (type) => {
  if (window.__states) return;
  window.__states = [];
  window.addEventListener("message", (e) => { if (e.data && e.data.type === type) window.__states.push(e.data.state); });
};

/** Skip to End, then open it again: { left, again } as board-map-story-browser-test.mjs reads them. */
export async function skipToEnd(page) {
  await page.click(".fl-exit");
  await page.waitForTimeout(700);
  const left = await page.evaluate(() => {
    const g = document.querySelector(".fl-graphic").getBoundingClientRect(), b = document.querySelector(".ms-flow").getBoundingClientRect(), top = document.querySelector(".prose").getBoundingClientRect().top;
    return { w: Math.round(g.width), h: Math.round(g.height), at: Math.round(g.top - top), opens: document.querySelector(".fl-replay").getClientRects().length > 0, below: Math.round([...document.querySelectorAll(".filler")].pop().getBoundingClientRect().top - b.bottom) };
  });
  await page.click(".fl-replay");
  await page.waitForTimeout(700);
  const again = await page.evaluate(() => { const g = document.querySelector(".fl-graphic").getBoundingClientRect(), v = document.querySelector(".prose").getBoundingClientRect(); return [g.top - v.top, g.height / v.height]; });
  return { left, again };
}

/** In the map's frame: the last state the story sent it is `want`, or one of a list of them (keys in any order). */
export const ARRIVED = (want) => {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.keys(v).sort().map((k) => [k, canon(v[k])]) : v);
  const s = window.__states || [];
  return s.length > 0 && (Array.isArray(want) ? want : [want]).some((w) => JSON.stringify(canon(s[s.length - 1])) === JSON.stringify(canon(w)));
};

/** Which of a panel's states the map got: its own, or a late one (see panelsOf). */
export const stateSent = (panel, sent) => {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.keys(v).sort().map((k) => [k, canon(v[k])]) : v);
  return [panel.state, ...panel.late].find((w) => JSON.stringify(canon(w)) === JSON.stringify(canon(sent))) || panel.state;
};
