// A story card's beats: "[2]" or "[2, 2s]" in its words, each a snap stop with its own map state (src/safety-map/
// frame-story.mjs, "Beats"; Bryan, 2026-12-10: "All of these midpoint keyframes are places the user can snap to").
//   - the marker parser: a paragraph's start, mid-sentence, links, footnotes, and a card with no markers unchanged;
//   - a "Then: cut | fade | fly" last line is read and never printed;
//   - the stops are the cards plus the beats, and each has one state however the reader arrives;
//   - the board's components carry the same five functions, word for word, as the site's glue;
//   - the injury story (tests/fixtures/injury-part-1-story.mdx, the block Part 1.8 carries): every stop's state is one
//     the map takes whole, its crash is in the map, and the counts its words print are the map's own.
// Run: node tests/story-beats-test.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { SITE } from "../scripts/lib/repo.mjs";
import * as F from "../src/safety-map/frame-story.mjs";
import { parseSteps, stopsOf, mapStories } from "../src/safety-map/story.mjs";

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok ${n} ${name}`); };
const read = (p) => fs.readFileSync(path.join(SITE, p), "utf8");
const mark = (b, t) => `<i class="beat-mark" data-beat="${b}"${t ? ` data-after="${t}"` : ""}></i>`;

test("markers parse at a paragraph's start, mid-sentence, timed and next to links", () => {
  assert.equal(F.markBeats("<p>[2] Words.</p>"), `<p>${mark(2)}Words.</p>`);
  assert.equal(F.markBeats("<p>One, [2, 2s] two, [3,1.5s]three.</p>"), `<p>One, ${mark(2, 2)}two, ${mark(3, 1.5)}three.</p>`);
  assert.equal(F.markBeats('<p>[2] <a href="/a[3]b">x [4] y</a></p>'), `<p>${mark(2)}<a href="/a[3]b">x ${mark(4)}y</a></p>`);
});
test("[3*] and [3*, 2s] mark a fresh start", () => {
  assert.equal(F.markBeats("<p>[3*] Words. [4*, 2s] More.</p>"), '<p><i class="beat-mark" data-beat="3" data-fresh="1"></i>Words. <i class="beat-mark" data-beat="4" data-after="2" data-fresh="1"></i>More.</p>');
  const [s] = parseSteps("<MapStep state={{}}>\n\nOne.\n\n[2*, 2s] Two.\n\n</MapStep>", "p");
  assert.deepEqual(stopsOf(s).map((x) => x.after), [0, 2]);
});
test("a marker typed hard against the sentence before it still leaves a space", () => {
  assert.equal(F.markBeats("<p>One.[2] Two.</p>"), `<p>One. ${mark(2)}Two.</p>`);
});
test("a link, a footnote, a year and plain brackets aren't markers", () => {
  for (const t of ["[2](https://x.org)", "[^1]", "[2021]", "[0]", "[a, 2s]", "[2 people]"]) assert.equal(F.markBeats(t), t);
});
test("Then: cut, fade or fly is read off a card's last line", () => {
  assert.deepEqual(F.splitThen("Words.\n\nThen: cut"), { text: "Words.", then: "cut" });
  assert.deepEqual(F.splitThen("Words. Then: Fade "), { text: "Words.", then: "fade" });
  assert.deepEqual(F.splitThen("Then: we left."), { text: "Then: we left.", then: "fly" });
});
test("a beat's state lies over the one before; null clears; a click belongs to one beat", () => {
  const s = F.beatStops({ a: 1, click: "x" }, { 2: { b: 2, after: 3 }, 4: { a: null } }, { max: 3, after: { 3: 1 } });
  assert.deepEqual(s, [{ state: { a: 1, click: "x" }, after: 0 }, { state: { a: 1, b: 2 }, after: 3 }, { state: { a: 1, b: 2 }, after: 1 }, { state: { b: 2 }, after: 0 }]);
});
test("a card with no markers is drawn as before: one stop, no new attributes", () => {
  const md = '<MapStory map="comfort">\n<MapStep state={{"mode": "walk"}}>\n\n**T**\n\nWords, [a link](https://x.org).\n\n</MapStep>\n</MapStory>';
  const [s] = parseSteps(md, "p");
  assert.deepEqual(s, { state: { mode: "walk" }, md: "**T**\n\nWords, [a link](https://x.org)." });
  assert.equal(stopsOf(s).length, 1);
  assert.ok(!/data-states|data-then|beat-mark/.test(mapStories(md, "p").text));
});
test("a bad states={...} stops the build", () => {
  for (const st of ["{[1]}", '{{"1": {}}}', '{{"two": {}}}']) assert.throws(() => parseSteps(`<MapStep state={{}} states=${st}>\nx\n</MapStep>`, "p.mdx"), /p\.mdx/);
});
test("the board carries the same functions", () => {
  const C = "content/transportation/safer-streets-whitepaper/components/", story = read(C + "map-story.mjs"), step = read(C + "map-step.mjs");
  const glue = F.frameStoryGlue({ story: "x", stage: ".s", src: "f", title: "t", state: "s", ready: "r", idle: "i" });
  for (const f of ["wrapBeats", "beatStops", "showBeats"]) { assert.ok(story.includes(F[f].toString()), f); assert.ok(glue.includes(F[f].toString()), f); }
  for (const f of ["markBeats", "splitThen"]) assert.ok(step.includes(F[f].toString()), f);
});

// --- the two engines, driven over a small stand-in page: forwards, back, and by itself
class Cls { constructor(e) { this.e = e; } get a() { return this.e.className.split(/\s+/).filter(Boolean); } contains(c) { return this.a.includes(c); }
  add(...c) { this.e.className = [...new Set([...this.a, ...c])].join(" "); } remove(...c) { this.e.className = this.a.filter((x) => !c.includes(x)).join(" "); }
  toggle(c, on = !this.contains(c)) { on ? this.add(c) : this.remove(c); } replace(x, y) { this.remove(x); this.add(y); } }
class El {
  constructor(tag = "div", text = null) { this.tag = tag; this.nodeType = text === null ? 1 : 3; this.t = text; this.kids = []; this.className = ""; this.at = {}; this.style = { setProperty() {} }; this.on = {}; this.classList = new Cls(this); this.parentNode = null; const self = this;
    this.dataset = new Proxy({}, { get: (_, k) => self.at["data-" + k], set: (_, k, v) => ((self.at["data-" + k] = String(v)), true) }); }
  get childNodes() { return this.kids; } get textContent() { return this.t ?? this.kids.map((k) => k.textContent).join(""); } set textContent(v) { this.kids = []; if (v) this.append(v); }
  set innerHTML(h) { this.kids = []; const st = [this];
    for (const m of h.matchAll(/<(\/?)(\w+)([^>]*)>|([^<]+)/g)) { if (m[4]) st.at(-1).append(m[4]); else if (m[1]) st.pop(); else { const e = new El(m[2]); for (const a of m[3].matchAll(/([\w-]+)="([^"]*)"/g)) e.setAttribute(a[1], a[2]); st.at(-1).append(e); if (!/path|svg\/|img|br/.test(m[2]) && !/\/$/.test(m[3])) st.push(e); } } }
  get innerHTML() { return this.kids.map((k) => k.nodeType === 3 ? k.t : `<${k.tag} ${k.className ? `class="${k.className}" ` : ""}${Object.entries(k.at).map(([a, v]) => `${a}="${v}"`).join(" ")}>${k.innerHTML}</${k.tag}>`).join(""); }
  append(...x) { for (let e of x) { if (typeof e === "string") e = new El("#", e); e.parentNode?.removeChild(e); e.parentNode = this; this.kids.push(e); } } appendChild(e) { this.append(e); return e; } prepend(e) { e.parentNode = this; this.kids.unshift(e); }
  removeChild(e) { this.kids = this.kids.filter((k) => k !== e); e.parentNode = null; } replaceChild(a, b) { const i = this.kids.indexOf(b); this.kids[i] = a; a.parentNode = this; b.parentNode = null; } remove() { this.parentNode?.removeChild(this); }
  after(e) { const p = this.parentNode; p.kids.splice(p.kids.indexOf(this) + 1, 0, e); e.parentNode = p; }
  setAttribute(k, v) { if (k === "class") this.className = v; else this.at[k] = String(v); } getAttribute(k) { return k === "class" ? this.className : this.at[k] ?? null; }
  cloneNode() { const e = new El(this.tag, this.t); e.className = this.className; e.at = { ...this.at }; this.kids.forEach((k) => e.append(k.cloneNode())); return e; }
  all() { return this.kids.flatMap((k) => [k, ...k.all()]); } match(s) { s = s.replace(":scope > ", ""); return this.nodeType === 1 && (s[0] === "." ? this.classList.contains(s.slice(1)) : this.tag === s); }
  querySelectorAll(s) { return this.all().filter((e) => e.match(s.split("[")[0])); } querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }
  addEventListener(k, f) { (this.on[k] = this.on[k] || []).push(f); } removeEventListener() {} dispatchEvent() {} getClientRects() { return [1]; } getBoundingClientRect() { return { left: 0, right: 300, top: this.top ? this.top() : 0, bottom: this.top ? this.top() + 800 : 5000, width: 300, height: 100 }; }
}
for (const p of ["nextElementSibling", "parentElement"]) Object.defineProperty(El.prototype, p, { get() { return null; } });
function world(reduced) {
  let now = 0, y = 0, id = 0; const timers = new Map(), sent = [], win = new El("win");
  const g = { performance: { now: () => now }, setTimeout: (f, ms = 0) => (timers.set(++id, { f, t: now + ms }), id), clearTimeout: (i) => timers.delete(i), requestAnimationFrame: (f) => g.setTimeout(f, 16),
    matchMedia: (q) => ({ matches: reduced && /reduced-motion/.test(q) }), innerWidth: 1366, innerHeight: 800, location: { origin: "o", pathname: "/", href: "http://x/" }, URL, CustomEvent: class {}, getComputedStyle: () => ({ overflowY: "visible" }) };
  const doc = new El("html"); Object.assign(doc, { documentElement: new El("html"), createElement: (t) => { const e = new El(t); if (t === "iframe") e.contentWindow = { postMessage: (m) => sent.push(JSON.parse(JSON.stringify(m))) }; return e; }, hidden: false });
  doc.documentElement.clientWidth = 1366;
  doc.scrollingElement = { scrollBy: ({ top }) => move(top) };
  const move = (d) => { y += d; (win.on.scroll || []).forEach((f) => f({})); };
  g.document = doc; g.scrollBy = ({ top }) => move(top); g.addEventListener = (k, f) => win.addEventListener(k, f); g.removeEventListener = () => {};
  const w = new Proxy(g, {}); g.window = w;
  return { g, doc, win, sent, move, get y() { return y; }, run(ms) { const end = now + ms; for (;;) { const [i, t] = [...timers].sort((a, b) => a[1].t - b[1].t)[0] ?? []; if (!t || t.t > end) break; timers.delete(i); now = Math.max(now, t.t); t.f(); } now = end; },
    place: (els) => els.forEach((e, i) => { e.top = () => 96 + i * 800 - y; }) };
}
let CARDS = [{ state: { v: 1 }, states: { 2: { v: 2, click: "a" }, 4: { v: 4, after: 1 } }, words: "One [2] two with <a>a link</a>.", more: "[3, 2s] Three." }, { state: { v: 5 }, words: "Plain.", then: "cut" }];
const mods = { "the board": async (w) => {
  const C = path.join(SITE, "content/transportation/safer-streets-whitepaper/components"), load = (f, edit = (t) => t) => { const c = vm.createContext({ ...w.g, g: w.g }); vm.runInContext(`var window=g.window;` + edit(fs.readFileSync(path.join(C, f), "utf8")).replace(/^import.*$/gm, "").replace(/^export (?=function)/gm, "").replace("export default function mount", "this.M = function mount"), c); return c.M; };
  // Every Part 1 map runs the flow story now (Bryan, 2026-12-11: "Roll it out"), so the stepped story, still in the
  // component for any map without flow: true, is run here on convenience with its flag taken off.
  const step = load("map-step.mjs"), story = load("map-story.mjs", (t) => t.replace("convenience: { flow: true,", "convenience: {"));
  const kids = CARDS.map((c) => { const el = new El(); step(el, { state: c.state, states: c.states, children: [c.words.replace(/<\/?a>/g, "").replace(/<\/?strong>/g, "**"), ...[c.more].flat(), c.then && "Then: " + c.then].filter(Boolean).map((t) => new El("#", t)) }); return el; });
  const el = new El(); story(el, { map: "convenience", children: kids });   // with its flow flag taken off above
  const steps = el.querySelectorAll(".ms-step"); w.place(steps); w.run(50); await Promise.resolve(); await Promise.resolve();
  return { steps, root: el, on: ".ms-text", next: ".ms-next", prev: ".ms-prev", ready: "sfworks:cm-ready" };
}, "the site": async (w) => {
  const box = new El(); box.className = "sm-story"; box.setAttribute("data-f", "u"); w.doc.append(box);
  const gr = new El(), slot = new El(), list = new El(); slot.className = "s"; gr.className = "sm-story-graphic"; gr.append(slot); box.append(gr, list);
  for (const c of CARDS) { const s = new El(); s.className = "sm-step"; s.setAttribute("data-state", JSON.stringify(c.state)); if (c.states) s.setAttribute("data-states", JSON.stringify(c.states)); if (c.then) s.setAttribute("data-then", c.then);
    const k = new El(); k.className = "sm-step-card"; k.innerHTML = F.markBeats(`<p>${c.words}</p>${[c.more || []].flat().map((m) => `<p>${m}</p>`).join("")}`); s.append(k); list.append(s); }
  let first = true; const after = El.prototype.after;
  const js = F.frameStoryGlue({ story: "x", stage: ".s", src: "data-f", title: "t", state: "st", ready: "rd", idle: "i" }).replace(/<\/?script>/g, "");
  // The steps need their places before the glue's stepScroll first reads them.
  Object.defineProperty(list, "top", { value: undefined });
  El.prototype.after = function (e) { after.call(this, e); if (first) w.place(list.kids); };
  w.place(list.kids);
  try { vm.runInContext(js, vm.createContext({ ...w.g })); } finally { El.prototype.after = after; }
  w.place(list.kids); w.run(50);
  return { steps: list.kids, root: box, on: ".fs-text", next: ".fs-next", prev: ".fs-prev", ready: "rd" };
} };
for (const [name, make] of Object.entries(mods)) {
  const w = world(false), e = await make(w);
  const frame = e.root.querySelector("iframe");
  w.move(96);
  for (const f of w.win.on.message || []) f({ source: frame.contentWindow, data: { type: e.ready } });
  const at = () => { const t = e.root.querySelectorAll(e.on).find((x) => x.classList.contains("is-on")); return { stop: e.steps.findIndex((s) => s.classList.contains("is-active")), v: w.sent.at(-1).state.v, click: w.sent.at(-1).state.click, text: t.all().filter((x) => x.nodeType === 3 && !(() => { for (let p = x; p; p = p.parentNode) if (p.classList?.contains("is-later")) return true; })()).map((x) => x.t).join("").replace(/\s+/g, " ").trim() }; };
  const press = (c) => { e.root.querySelector(c).on.click[0]({}); w.run(1); };
  test(`${name}: the stops are the 2 cards plus the 3 beats`, () => assert.equal(e.steps.length, 5));
  const fwd = [];
  test(`${name}: Next stops at every beat, with its words and its map`, () => {
    fwd.push(at());
    for (let i = 0; i < 4; i++) { press(e.next); fwd.push(at()); w.run(500); }
    assert.deepEqual(fwd.map((x) => [x.stop, x.v, x.text]), [[0, 1, "One"], [1, 2, "One two with a link."], [2, 2, "One two with a link.Three."], [3, 4, "One two with a link.Three."], [4, 5, "Plain."]]);
    assert.equal(fwd[1].click, "a"); assert.equal(w.y > 0, true);
  });
  test(`${name}: Back stops at the same places, the same but for the acted-out click`, () => {
    for (let i = 3; i >= 0; i--) { press(e.prev); const b = at(); w.run(500); assert.deepEqual([b.stop, b.v, b.text], [fwd[i].stop, fwd[i].v, fwd[i].text]); assert.equal(b.click, undefined); }
  });
  test(`${name}: going back stays put; going forward, a timed beat comes in by itself`, () => {
    w.run(9000); assert.equal(at().stop, 0);
    press(e.next); w.run(1500); assert.equal(at().stop, 1); w.run(700); assert.equal(at().stop, 2);
    press(e.next); assert.equal(at().stop, 3); w.run(5000); assert.equal(at().stop, 3);   // early: its timer is over, and the next card has none
  });
  const r = world(true), q = await make(r);
  test(`${name}: with reduced motion every word shows from the start, and nothing plays itself`, () => {
    r.move(96); for (const f of r.win.on.message || []) f({ source: q.root.querySelector("iframe").contentWindow, data: { type: q.ready } });
    assert.equal(q.root.querySelectorAll(".is-later").length, 0);
    q.root.querySelector(q.next).on.click[0]({}); r.run(9000);
    assert.equal(q.steps.findIndex((s) => s.classList.contains("is-active")), 1);
  });
}

// --- "[3*]": on a phone the card's text starts fresh from there, under the same title; on a wide screen it's "[3]"
// (Bryan, 2026-12-10: "keep the same title and panel, but swap out all of the text and start fresh"). The chunks put
// away carry is-gone, which only the phone's CSS hides.
CARDS = [{ state: { v: 1 }, words: "<strong>T</strong>", more: ["One [2] two.", "Three. [3*] Four", "[4] Five"] }, { state: { v: 5 }, words: "Plain." }];
for (const [name, make] of Object.entries(mods)) {
  const all = (t, phone) => t.all().filter((x) => x.nodeType === 3 && !(() => { for (let p = x; p; p = p.parentNode) if (p.classList?.contains("is-later") || (phone && p.classList?.contains("is-gone"))) return true; })()).map((x) => x.t).join("").replace(/\s+/g, " ").trim();
  const w = world(false), e = await make(w); w.move(96);
  const t = e.root.querySelectorAll(e.on)[0], see = () => [all(t, true), all(t, false)], press = (c) => { e.root.querySelector(c).on.click[0]({}); w.run(1100); };
  test(`${name}: [3*] swaps the card's text on a phone, forward and back, and not on a wide screen`, () => {
    const fwd = [see()]; for (let i = 0; i < 3; i++) { press(e.next); fwd.push(see()); }
    assert.deepEqual(fwd, [["TOne", "TOne"], ["TOne two.Three.", "TOne two.Three."], ["TFour", "TOne two.Three. Four"], ["TFourFive", "TOne two.Three. FourFive"]]);
    for (let i = 2; i >= 0; i--) { press(e.prev); assert.deepEqual(see(), fwd[i]); }
    assert.ok(t.querySelectorAll("p").at(-1).textContent === "Five");
  });
  const r = world(true), q = await make(r);
  test(`${name}: [3*] with reduced motion keeps every word`, () => {
    r.move(96); assert.equal(q.root.querySelectorAll(".is-gone").length, 0);
    q.root.querySelector(q.next).on.click[0]({}); q.root.querySelector(q.next).on.click[0]({});
    assert.equal(q.root.querySelectorAll(".is-gone").length, 0);
  });
}
test("only the phone's CSS hides the chunks put away", () => {
  assert.match(F.FRAME_STORY_CSS, /@media \(max-width: 760px\) \{[^\n]*\.fs-text \.is-gone \{ display: none; \}/);
  assert.match(read("content/transportation/safer-streets-whitepaper/components/map-story.mjs"), /\.ms\.is-narrow \.ms-text \.is-gone \{ display: none; \}/);
});

// --- the injury story
const ctx = vm.createContext({});
vm.runInContext(read("src/safety-map/state.js"), ctx);
const S = ctx.SafetyMapState, plain = (v) => JSON.parse(JSON.stringify(v));
const block = /^<MapStory[^\n]*>\n([\s\S]*?)^<\/MapStory>/m.exec(read("tests/fixtures/injury-part-1-story.mdx"));
const cards = parseSteps(block[1], "injury-part-1-story.mdx");
const M = JSON.parse(read("data/street-safety/map.json")), L = M.light, np = new Set(L.np);
const D5 = JSON.parse(read("data/supervisor-districts.json")).districts.map((d) => ({ district: d.district, geom: { type: "MultiPolygon", coordinates: d.coords } }));
const people = M.people.filter((p) => !p.lg).map((p) => ({ ...p, sv: p.sv ?? (p.k ? 0 : 1), wd: new Date(p.d + "T12:00:00Z").getUTCDay() }));
for (let i = 0; i < L.n; i++) { const d = new Date(Date.parse(L.d0 + "T00:00:00Z") + L.dd[i] * 864e5); people.push({ c: np.has(i) ? null : [L.x[i] / 1e5, L.y[i] / 1e5], np: np.has(i) ? 1 : 0, sv: L.sv[i], d: d.toISOString().slice(0, 10), h: L.h[i], u: L.users[L.u[i]], ck: L.cks[L.ck[i]], sk: L.sks[L.sk[i]], at: L.at[i], hy: L.hy[i], wd: d.getUTCDay(), op: L.ops[L.op[i]] }); }
const shown = (st) => { const s = S.normalize(st); return people.filter(S.shownTest(s, S.areaGeom(s, M.hoods, D5))); };
const OWN = ["box", "controls", "click", "hover", "mark", "cameras"];
test("injury story: every stop's state is one the map takes whole, and it shows people", () => {
  cards.forEach((c, i) => stopsOf(c).forEach(({ state }, k) => {
    const at = `card ${i + 1}, stop ${k + 1}`, st = plain(state); OWN.forEach((x) => delete st[x]);
    const got = plain(S.normalize(st));
    for (const [key, v] of Object.entries(st)) if (key === "camera") { assert.deepEqual(got.camera.center, v.center, at); assert.equal(got.camera.zoom, v.zoom, at); } else if (key === "filter") for (const [f, x] of Object.entries(v)) assert.deepEqual(got.filter[f], x, `${at}: ${f}`); else assert.deepEqual(got[key], v, `${at}: ${key}`);
    if (got.view === "injuries") assert.ok(shown(st).length > 0, `${at} shows nobody`);
    const keys = new Set(M.causes.map((x) => x.key));
    for (const b of [state.hover, /^bar:/.test(state.click || "") && state.click.slice(4)]) if (b) { assert.ok(keys.has(b), `${at}: no bar ${b}`); }
    if (state.crash) { const p = shown(st).find((x) => x.cs === state.crash); assert.ok(p && p.k && p.u === "Walking" && p.d === "2022-08-12", `${at}: the crash is shown`); }
  }));
});
test("injury story: each count a card prints is the map's at one of its stops", () => {
  let seen = 0;
  cards.forEach((c, i) => {
    if ((c.state.view || "injuries") !== "injuries") return;
    const ok = stopsOf(c).flatMap(({ state }) => { const r = shown(state); return [r.length, r.filter((p) => p.sv === 0).length]; });
    for (const m of c.md.matchAll(/\b(\d{1,3}(?:,\d{3})*)\b(?= (?:people|of them|were killed|killed|died))/g)) { seen++; assert.ok(ok.includes(Number(m[1].replace(/,/g, ""))), `card ${i + 1}: ${m[1]} is not among ${ok}`); }
  });
  assert.ok(seen >= 2);
});
test("injury story: 33% of unsafe speed's people are off the network, and pedestrian violations kill the most", () => {
  const Y = { years: [2021, 2026] }, sp = shown({ filter: { ...Y, cause: ["unsafe-speed"] } });
  assert.equal(Math.round(100 * sp.filter((p) => !p.np && !(p.hy & 4)).length / sp.length), 33);
  const by = (rows) => Object.entries(rows.reduce((a, p) => ((a[p.ck] = (a[p.ck] || 0) + 1), a), {})).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  assert.equal(by(shown({ filter: { ...Y, severity: "killed" } }))[0], "pedestrian-violation");
  assert.deepEqual(by(shown({ filter: Y })).slice(0, 4), ["unsafe-speed", "unsafe-turn-or-lane-change", "pedestrian-violation", "red-light"]);
});
test("injury story: the speed card names 33 locations, and the map has an icon for each", () => {

  const cams = JSON.parse(read("data/street-safety/speed-cameras.json")).cameras;
  assert.equal(new Set(cams.map(String)).size, 33);
  assert.deepEqual(cams.map((c) => [c[1], c[2]]).sort(), JSON.parse(read("../data/extract/speed-cameras/camera-injuries.json")).rows.map((r) => [+r.lon.toFixed(5), +r.lat.toFixed(5)]).sort());
  assert.ok(cams.some((c) => /^Sloat/.test(c[0])), "the one named");
  const card = cards.find((c) => /Fixed speed cameras work well at the 33 locations/.test(c.md));
  assert.deepEqual(stopsOf(card).map((s) => !!s.state.cameras), [false, false, true, true]);
});
test("injury story: the red light card names 18 locations, the map has an icon for each, and Market at Octavia is the one for illegal right turns", () => {
  const cams = JSON.parse(read("data/street-safety/red-light-cameras.json")).cameras;
  assert.equal(new Set(cams.map((c) => c.slice(1, 3).join())).size, 18);
  assert.equal(new Set(cams.map((c) => c[0])).size, 18);
  for (const [name, x, y] of cams) assert.ok(x > -122.52 && x < -122.35 && y > 37.7 && y < 37.82, name);
  assert.deepEqual(cams.filter((c) => c[3]), [["Market St at Octavia Blvd", -122.42354, 37.77181, "illegal right turns"]]);
  assert.ok(cams.some((c) => /^19th Ave/.test(c[0])), "the one named");
  const card = cards.find((c) => /18 red light camera locations/.test(c.md));
  assert.deepEqual(stopsOf(card).map((s) => s.state.cameras === "red-light"), [false, false, false, false, true, true]);
});
test("injury story: red lights are 12% of people killed or severely injured, about 1,800 of 2,500 hurt by them are in cars, and not yielding is 9 in 10 by day", () => {
  const Y = { years: [2021, 2026] }, ksi = shown({ filter: Y }), all = shown({ filter: { ...Y, severity: "pain", cause: ["red-light"] } }), hundred = (x) => Math.round(x / 100) * 100;
  assert.equal(Math.round(100 * ksi.filter((p) => p.ck === "red-light").length / ksi.length), 12);
  assert.deepEqual([hundred(all.filter((p) => p.u === "Car or truck").length), hundred(all.length)], [1800, 2500]);
  assert.equal(Math.round(100 * ksi.filter((p) => p.ck === "unknown-or-not-stated").length / ksi.length), 7);
  const ny = ksi.filter((p) => p.ck === "not-yielding-in-crosswalk"), night = shown({ filter: { ...Y, cause: ["not-yielding-in-crosswalk"], time: ["night"] } });
  assert.equal(Math.round(10 * (1 - night.length / ny.length)), 9);
  assert.equal(Math.round(3 * ny.filter((p) => !p.np && !(p.hy & 4)).length / ny.length), 1);
});
console.log(`\n${n} passed`);
