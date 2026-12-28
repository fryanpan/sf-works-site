// The board's story editor (content/transportation/safer-streets-whitepaper/components/story-editor.mjs) finds the parts
// of a story's own text and writes the ones the board's rich text field can't: a description's comment, its numbered
// items, and whole steps. Here, on every step of every Part 1 story: the parts it finds are the step's, each change
// leaves every other character alone, and its opposite gives the text back exactly. Then what the board stores for an
// odd character reads as that character in the story. The page itself is tests/board-story-editor-browser-test.mjs.
//
// Run: node tests/story-editor-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { SITE } from "../scripts/lib/repo.mjs";
import { mapStories, parseSteps } from "../src/safety-map/story.mjs";
import { descriptionItems, findDescriptions, hashDescription, serializeDescription, stripDescriptions } from "../src/story-descriptions.mjs";

const PART1 = path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1"), C = path.join(PART1, "../components");
const { storySteps, brief, typed, oddMarkers, outOfOrder, describe, undescribe, addItem, dropItem, addStep, dropStep, swapSteps, visual, visualState, askFor, keepDraft } = await import(path.join(C, "story-editor.mjs"));

const stories = [];
for (const f of fs.readdirSync(PART1).filter((n) => n.endsWith(".mdx"))) {
  const text = fs.readFileSync(path.join(PART1, f), "utf8");
  for (const m of text.matchAll(/^<MapStory map="[^"]+">\n[\s\S]*?^<\/MapStory>/gm)) stories.push({ f, text: m[0] });
}
const total = stories.reduce((n, s) => n + storySteps(s.text).length, 0);
/** A change set, applied as the board does: offsets into the text before any of it. */
const apply = (t, changes) => [...changes].sort((a, b) => b.from - a.from || b.to - a.to).reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), t);
const each = (fn) => { for (const { f, text } of stories) storySteps(text).forEach((s, i, all) => fn(text, s, i, all, `${f} step ${i + 1}`)); };
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("it finds every step, and in each the words a reader gets", () => {
  assert.ok(total >= 35, `${total} steps`);
  for (const { f, text } of stories) {
    const inner = text.slice(text.indexOf("\n") + 1, text.lastIndexOf("</MapStory>")), site = parseSteps(inner, f), mine = storySteps(text);
    assert.equal(mine.length, site.length, f);
    mine.forEach((s, i) => {
      const words = text.slice(s.words.from, s.words.to), at = `${f} step ${i + 1}`;
      const want = stripDescriptions(site[i].md, f).split("\n").filter((l, k, ls) => !(/^\*\*[^*]+\*\*$/.test(l.trim()) && !ls.slice(0, k).join("").trim()) && !/^!\[[^\]]*\]\([^)]*\)$/.test(l.trim())).join("\n").trim();
      assert.equal(words.trim(), want, at);
      assert.equal(words, words.trim() || words, `${at}: no blank room in the range`);
      assert.equal(s.show?.error || "", "", at);
    });
  }
});

test("a description is put on and taken off exactly", () => each((text, s, i, all, at) => {
  if (s.show) return;
  const on = apply(text, describe(s)), now = storySteps(on)[i];
  assert.deepEqual([now.show.code, now.show.items.length, now.show.error], ["000000", 1, ""], at);
  assert.equal(on.slice(now.words.from, now.words.to), text.slice(s.words.from, s.words.to), at);
  assert.equal(findDescriptions(on, at).length, findDescriptions(text, at).length + 1, at);
  assert.equal(apply(on, undescribe(now)), text, at);
}));

test("a description's items: found, added, deleted and numbered again", () => {
  const words = ["Zoom in", "Two\n   lines <MapStep> {a}", "Three */ x"], d = words.map((t, k) => `${k + 1}. ${t}`).join("\n");
  each((text, s, i, all, at) => {
    if (s.show) return;
    const t = apply(text, [{ from: s.open, to: s.open, insert: "\n\n" + serializeDescription({ code: hashDescription(d), description: d }) }]), show = storySteps(t)[i].show;
    assert.deepEqual(show.items.map((it) => t.slice(it.from, it.to)), [words[0], words[1], "Three *\\/ x"], at);
    assert.equal(visual(show), "Visual is current");
    const more = apply(t, addItem(show)), last = storySteps(more)[i].show;
    assert.equal(last.items.length, 4);
    assert.equal(visual(last), "Visual is out of date");
    assert.equal(apply(more, dropItem(last, 3, more)), t, at);
    assert.deepEqual(descriptionItems(storySteps(apply(t, dropItem(show, 0, t)))[i].show.description), ["Two\nlines <MapStep> {a}", "Three */ x"], at);
    assert.match(apply(t, dropItem(show, 1, t)), /\n1\. Zoom in\n2\. Three \*\\\/ x\n\*\/\}/, at);
  });
  assert.equal(visual({ code: "000000", marker: null, description: "1. Words" }), "Visual not made yet");
  assert.equal(visual({ code: "000000", marker: "draft", description: "1. Words" }), "Draft, not your words");
  assert.equal(visual({ code: "000000", marker: null, description: "1. " }), "");
});

test("a step's visual: asked for, kept, made, and what the map can't do", () => {
  const story = (head, d = "1. Zoom to D10") => `<MapStory map="x">\n<MapStep state={{}}>\n\n{/* show ${head}\n${d}\n*/}\n\nWords.\n\n</MapStep>\n</MapStory>`;
  const now = new Date("2026-12-26T22:05:30Z"), of = hashDescription("1. Zoom to D10"), at = (t) => visualState(storySteps(t)[0].show, now);
  const ask = (t) => apply(t, askFor(t, storySteps(t)[0].show, now));
  for (const head of ["000000", "000000 draft", "4c1e09", "4c1e09 draft", `4c1e09 asked 123456 2026-12-25T10:00Z`, `4c1e09 cannot 123456: No such layer`]) {
    assert.equal(at(story(head)).act, "ask", head);
    const asked = ask(story(head)), s = at(asked);
    assert.equal(asked, story(`${head.slice(0, 6)} asked ${of} 2026-12-26T22:05Z`), "only the comment's first line changes");
    assert.deepEqual([s.text, s.act], ["Waiting for the visual", ""]);
    assert.match(s.note, /^Asked \d+:05.[AP]M\. You can close this and keep writing\.$/);
  }
  assert.match(visualState(storySteps(ask(story("000000")))[0].show, new Date("2026-12-29T01:00Z")).note, /^Asked Dec 26, /);
  // A draft its map was already made from is kept as it is; a changed one needs the map made again.
  const draft = story(`${of} draft`);
  assert.deepEqual([at(draft).text, at(draft).act], ["Draft, not your words", "keep"]);
  assert.equal(apply(draft, keepDraft(draft, storySteps(draft)[0].show)), story(of));
  assert.deepEqual([at(story(of)).text, at(story(of)).act], ["Visual is current", ""]);
  // What it can't do stays on the card until the words change.
  const no = story(`4c1e09 cannot ${of}: The map has no parking layer`);
  assert.deepEqual([at(no).text, at(no).note, at(no).act], ["Couldn’t make this visual", "The map has no parking layer. Change the words to try again.", ""]);
  assert.equal(at(no.replace("D10", "D3")).text, "Visual is out of date");
  assert.equal(at(ask(story("000000")).replace("D10", "D3")).text, "Visual not made yet");
  assert.equal(at(story(`${of} cannot 123456: No such layer`)).text, "Visual is current", "back to the words the visual was made from");
  assert.equal(at(story("000000", "1. ")).text, "");
});

test("a step with a title, a last Then: and no words has room for them, clear of both", () => {
  for (const [body, want] of [
    ["\n\n**Title**\n\nThen: fade\n\n", "\n\n**Title**\nWords.\n\nThen: fade\n\n"], ["\n**Title**\nThen: cut\n", "\n**Title**\nWords.\nThen: cut\n"], ["\n\n**Title**\n\n\n\nThen: fade\n", null],
  ]) {
    const t = `<MapStory map="x">\n<MapStep state={{}}>${body}</MapStep>\n</MapStory>`, [s] = storySteps(t), room = t.slice(s.words.from, s.words.to);
    assert.ok(room.includes("\n") && !room.trim(), JSON.stringify(room));
    // As the board puts first words in a blank range: on a line of their own, half way down.
    const lines = room.split("\n").length - 1, half = Math.ceil(lines / 2), put = room.slice(0, half) + "Words." + (lines === 1 ? "\n" : "") + room.slice(half);
    const now = t.slice(0, s.words.from) + put + t.slice(s.words.to), [n] = storySteps(now);
    assert.deepEqual([n.title, now.slice(n.words.from, n.words.to)], ["Title", "Words."], now);
    if (want) assert.equal(now, t.replace(body, () => want));
    assert.match(now, /\nThen: (fade|cut)\n/);
  }
});

test("steps are added, moved and deleted without touching another", () => each((text, s, i, all, at) => {
  const step = (t, k) => { const x = storySteps(t)[k]; return t.slice(x.start, x.end); }, was = all.map((x) => text.slice(x.start, x.end));
  const more = apply(text, addStep(text, all, i, { over: 75, note: 'a > b "}' })), now = storySteps(more);
  assert.equal(now.length, all.length + 1, at);
  assert.deepEqual(now.map((x) => more.slice(x.start, x.end)).filter((_, k) => k !== i + 1), was, at);
  assert.match(step(more, i + 1), /^<MapStep state=\{\{"over":75,"note":"a > b \\"\}"\}\}>\n/, at);
  assert.equal(apply(more, dropStep(more, now, i + 1)), text, at);
  parseSteps(more.slice(more.indexOf("\n") + 1, more.lastIndexOf("</MapStory>")), at);
  if (i + 1 < all.length) {
    const moved = apply(text, swapSteps(text, all, i));
    assert.deepEqual([step(moved, i), step(moved, i + 1)], [was[i + 1], was[i]], at);
    assert.equal(apply(moved, swapSteps(moved, storySteps(moved), i)), text, at);
  }
  if (all.length > 1) assert.deepEqual(storySteps(apply(text, dropStep(text, all, i))).length, all.length - 1, at);
}));

test("a malformed description is named, never edited, and its step still found", () => {
  const t = '<MapStory map="comfort">\n<MapStep state={{}}>\n\n{/* show nope\n1. x\n*/}\n\nWords.\n\n</MapStep>\n</MapStory>', [s] = storySteps(t);
  assert.match(s.show.error, /is not a description/);
  assert.equal(t.slice(s.words.from, s.words.to), "Words.");
});

test("only what isn't a timing marker is called out", () => {
  each((text, s, i, all, at) => assert.deepEqual(oddMarkers(text.slice(s.words.from, s.words.to)), [], at));
  assert.deepEqual(oddMarkers("[2] a [1.5] b [2, 5s] c [2,1.5s] d [6*] e [18](https://x.org) [note]"), []);
  assert.deepEqual(oddMarkers("[1a] a [2 , x] b [0] c [1a]"), ["[1a]", "[2 , x]", "[0]"]);
});

test("timing markers that don't count up are called out", () => {
  each((text, s, i, all, at) => assert.deepEqual(outOfOrder(text.slice(s.words.from, s.words.to)), [], at));
  assert.deepEqual(outOfOrder("[1] a [1.5] b [2, 5s] c [2.5] d [4*] e \\[10] f [3](https://x.org)"), []);
  assert.deepEqual(outOfOrder("[2] a [4] b [3] c [2, 1.5s] d [1] e [1.5]"), ["[3] is out of order", "[2] is used twice", "[1] is out of order", "[1.5] is out of order"]);
});

test("what the board stores for a character reads as the character", () => {
  const src = /\nfunction typedSteps\(src\) \{[\s\S]*?\n\}\n/.exec(fs.readFileSync(path.join(C, "map-story.mjs"), "utf8"))[0];
  const typedSteps = new Function(`${src}; return typedSteps;`)();
  for (const [stored, shows] of [["&lt;b&gt; &#123;a&#125;", "<b> {a}"], ["&amp;lt; &amp;amp;", "&lt; &amp;"], ["&lt&#59; R&D", "&lt; R&D"], ["&#42; &#45; &#91;2]", "* - [2]"]]) {
    assert.equal(typed(stored), shows);
    assert.deepEqual(typedSteps(`<MapStory map="x">\n<MapStep state={{}}>\n${stored}\n</MapStep>`), [[shows]]);
  }
  // and on the site: "5 < 6 &lt; 7 * 8 * 9", as typed
  const html = JSON.stringify(mapStories('<MapStory map="convenience">\n<MapStep state={{}}>\n\n5 &lt; 6 &amp;lt; 7 * 8 * 9\n\n</MapStep>\n</MapStory>', "a test"));
  assert.ok(html.includes("5 &lt; 6 &amp;lt; 7 * 8 * 9"), html.slice(0, 2000));
  assert.equal(brief("[2] See **the** [plan](https://x.org) &lt; 5"), "See the plan < 5");
});

test("a step's lists, headings and italics are drawn as such, and its marks still work", async () => {
  const { document } = parseHTML("<html><body></body></html>");
  globalThis.document = document;
  const { default: MapStep } = await import(path.join(C, "map-step.mjs")), { panelsOf } = await import(path.join(C, "flow-story.mjs"));
  const html = (lines) => { const el = document.createElement("div"); MapStep(el, { state: {}, children: [] }); el.sfWords(lines); return el.querySelector(".ms-card"); };
  assert.equal(html(["Some *it*, _that_ and **bold** at 5 * 4 * 3, a_b_c.", "- one", "- two", "1. first", "## Head"]).innerHTML,
    "<p>Some <em>it</em>, <em>that</em> and <strong>bold</strong> at 5 * 4 * 3, a_b_c.</p><ul><li>one</li><li>two</li></ul><ol><li>first</li></ol><h2>Head</h2>");
  assert.equal(panelsOf(html(["One.", "- a", "[2] Two"])).length, 2);
});

test("inline code is drawn as code", async () => {
  const { document } = parseHTML("<html><body></body></html>");
  globalThis.document = document;
  const { default: MapStep } = await import(path.join(C, "map-step.mjs")), el = document.createElement("div");
  MapStep(el, { state: {}, children: [] });
  el.sfWords(["Set `mode=*walk*` or ``a`b`` and **bold**, *it* and [a link](https://x.org)."]);
  assert.equal(el.querySelector("p").innerHTML, 'Set <code>mode=*walk*</code> or <code>a`b</code> and <strong>bold</strong>, <em>it</em> and <a rel="noopener" target="_blank" href="https://x.org">a link</a>.');
});

test("an open step is found again in changed text, or not at all", async () => {
  const { findStep, missing } = await import(path.join(C, "held-step.mjs"));
  const cut = (t) => storySteps(t).map((s) => t.slice(s.start, s.end));
  each((text, s, i, all, at) => {
    const own = text.slice(s.start, s.end), held = { text, at: i, opened: own, saved: own, mine: own };
    assert.equal(findStep(held, text), i, at);
    assert.equal(findStep(held, text.replace("<MapStep", () => "<MapStep state={{}}>\n\nTheirs.\n\n</MapStep>\n<MapStep")), i + 1, `${at}, one added before`);
    if (all.length > 2 && s.words.to - s.words.from > 60) {
      const mid = (s.words.from + s.words.to) >> 1, edited = `${text.slice(0, mid)} theirs ${text.slice(mid)}`;
      assert.equal(findStep(held, edited), i, `${at}, itself changed`);
      assert.equal(findStep(held, apply(text, dropStep(text, all, i))), -1, `${at}, deleted`);
      const j = i ? i - 1 : 0, k = i ? j : 1;
      assert.equal(findStep(held, apply(edited, swapSteps(edited, storySteps(edited), j))), k, `${at}, changed and moved`);
    }
  });
  const one = (w) => `<MapStep state={{}}>\n\n${w}\n\n</MapStep>`, story = (...w) => `<MapStory map="x">\n${w.map(one).join("\n")}\n</MapStory>`;
  const held = { text: story("Same", "Same"), at: 1, opened: one("Same"), saved: one("Same"), mine: one("Same") };
  assert.equal(findStep(held, held.text), 1);
  assert.equal(findStep(held, story("Same")), -1, "one of two alike is left: which isn't certain");
  // what's missing from the new text
  const h = (opened, saved, mine) => ({ opened: one(opened), saved: one(saved), mine: one(mine) });
  assert.equal(missing(h("A b.", "A b.", "A b."), one("X.")), null, "nothing written, nothing lost");
  assert.equal(missing(h("A b.", "A b c.", "A b c."), one("New. A b c.")), null, "written and still there");
  assert.deepEqual(missing(h("A b.", "A b c.", "A b c d."), one("A b c.")), { again: true }, "only what wasn't saved yet");
  assert.deepEqual(missing(h("A b.", "A b.\n\nMine.", "A b.\n\nMine."), one("A x.")), { words: ["Mine."], shows: [] });
  assert.equal(cut(held.text).length, 2);
});

test("a place in a step's words is found again in changed words, on the same side of a break", async () => {
  const { hunk, pair, placeIn } = await import(path.join(C, "held-step.mjs"));
  const was = "Alpha one two.\n[2] Beta tail.\n\nGamma end.\nItem\nItem two";
  // "|" is the cursor, before and after
  const at = (a, b) => { const i = a.indexOf("|"), p = placeIn(a.replace("|", ""), b.replace("|", ""), i); return { ...p, right: p.at === b.indexOf("|") }; };
  const lines = was.split("\n");
  for (const [k, l] of lines.entries()) for (const off of new Set([0, Math.min(4, l.length), l.length])) {
    const marked = lines.map((x, j) => (j === k ? `${x.slice(0, off)}|${x.slice(off)}` : x));
    for (const [how, now] of [["as it was", marked], ["a line added above", ["Theirs.", ...marked]], ["a line added below", [...marked, "Theirs."]], ...(k > 1 ? [["a line taken away above", marked.slice(1)], ["words put in above", [marked[0].replace("one", "one more"), ...marked.slice(1)]]] : [])])
      assert.deepEqual(at(marked.join("\n"), now.join("\n")), { at: now.join("\n").indexOf("|"), right: true }, `line ${k + 1} at ${off}, ${how}`);
  }
  assert.ok(at("Some words here.|\nNext", "Some more words here.|\nNext").right, "the line itself changed before the cursor");
  assert.ok(at("Some words| here.\nNext", "Some words| over here.\nNext").right, "and after it");
  assert.ok(at("|Some words.", "|New some words.").at >= 0);
  assert.deepEqual(placeIn("One.\nTwo words here.\nThree.", "One.\nThree.", 10), { at: 4, unsure: true }, "its line is gone: the end of the one before, and not certain");
  assert.deepEqual(placeIn("One.\n\nThree.", "One.\nThree.", 5), { at: 4, blank: true, first: false }, "an empty line the file didn't keep");
  assert.deepEqual(placeIn("\nOne.", "One.", 0), { at: 0, blank: true, first: true });
  assert.deepEqual(placeIn("One. \nTwo.", "One.\nTwo.", 5), { at: 4, pad: " " }, "a space the file didn't keep");
  assert.deepEqual(placeIn("One two. \nTwo.", "One more two.\nTwo.", 9), { at: 13, pad: " " }, "and its line changed too");
  assert.deepEqual(placeIn("One two. ", "One two. Theirs.", 9), { at: 8, pad: " " }, "what is typed next stays apart from words put in after it");
  assert.equal(placeIn("Same.\nSame.", "Same.", 11).unsure, true, "which of two alike went isn't certain");
  assert.deepEqual(pair(["Zoom in", "Show the lines"], ["First, theirs", "Zoom in", "Show all the lines"]), [1, 2]);
  assert.deepEqual(hunk("ab", "aXb"), { from: 1, cut: "", add: "X" });
});

test("an edit that repeats what is beside it is still missed", async () => {
  const { missing } = await import(path.join(C, "held-step.mjs")), one = (w) => `<MapStep state={{}}>\n\n${w}\n\n</MapStep>`;
  for (const [was, mine] of [["It cost $10 million.", "It cost $100 million."], ["Far to many cars.", "Far too many cars."], ["A very long wait.", "A very very long wait."], ["A b c.", "A c."]]) {
    const held = { opened: one(was), saved: one(was), mine: one(mine) };
    assert.deepEqual(missing(held, one(was)), { again: true }, mine);
    if (mine !== "A c.") assert.deepEqual(missing(held, one(`Theirs.\n\n${was}`)), { words: [mine], shows: [] }, `${mine}, and theirs`);
  }
});

test("a step held for one of a page's stories on the same map goes back to that one only", async () => {
  const { holdStep, takeStep, wordsOf } = await import(path.join(C, "held-step.mjs"));
  Object.assign(globalThis, { window: {}, document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, body: { isConnected: true } }, location: { pathname: "/" } });
  const same = stories.filter((s) => s.f === "transit.mdx").map((s) => s.text), gone = { isConnected: false };
  assert.ok(same.length > 1);
  const cut = (t, i) => { const s = storySteps(t)[i]; return t.slice(s.start, s.end); };
  same.forEach((text, k) => [1, storySteps(text).length - 1].forEach((at) => {
    const own = cut(text, at), hold = () => holdStep({ name: "m", host: gone, peers: same.length, text, at, opened: own, saved: own, mine: own, fields: ["Mine"] });
    const deleted = apply(text, dropStep(text, storySteps(text), at));
    const rest = storySteps(text).map((s, i) => (i === at ? null : { from: s.words.to, to: s.words.to, insert: " Theirs." })).filter(Boolean);
    for (const now of [text, deleted, apply(text, rest)]) {   // as it was, without the step, and with every other step changed
      hold();
      same.forEach((other, j) => { if (j !== k) assert.equal(takeStep("m", {}, other), null, `story ${j + 1} took story ${k + 1}'s`); });
      assert.equal(takeStep("m", {}, now)?.text, text, `story ${k + 1} gets its own back`);
    }
  }));
  // two at once are both kept
  const [a, b] = [0, 1].map((k) => ({ name: "m", host: { isConnected: false }, peers: 3, text: same[k], at: 1, opened: "", saved: "", mine: cut(same[k], 1), fields: [`Words ${k}`] }));
  holdStep(a); holdStep(b);
  assert.equal(takeStep("m", {}, same[0]), a);
  assert.equal(takeStep("m", {}, same[1]), b);
  // a page's only story on its map gets it whatever changed
  holdStep({ ...a, peers: 1 });
  assert.ok(takeStep("m", {}, same[2]));
  // words shown because their step is gone are still there when the story is drawn once more
  for (const typed of [undefined, [{ before: "Words 0", after: "Words 0, typed" }]]) {
    const held = { ...a, lost: true, typed };
    holdStep(held);
    held.copy = { fields: [], sheet: { scrollTop: 0 }, wrap: { remove() {} } };
    assert.equal(wordsOf(takeStep("m", {}, same[0])), typed ? "Words 0, typed" : "Words 0");
  }
});

test("words shown in a field are put in the text as those characters", async () => {
  const { asSource } = await import(path.join(C, "held-step.mjs"));
  assert.equal(asSource("5 < 6 {x} *a* &lt;\nNext\u2028line"), "5 &lt; 6 &#123;x&#125; &#42;a&#42; &amp;lt;\n\nNext\nline");
  assert.equal(asSource("5 > 3 -> x"), "5 &gt; 3 -&gt; x");
  assert.equal(typed(asSource("5 < 6 {x} *a* &lt;")), "5 < 6 {x} *a* &lt;");
  assert.equal(asSource("[2*] Next"), "[2*] Next", "a timing marker stays one");
  assert.equal(asSource("Zoom */ in\nThen", true), "Zoom *\\/ in\n   Then");
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
}
if (failed) process.exit(1);
console.log(`story-editor-test: ok (${tests.length} tests, ${total} steps)`);
