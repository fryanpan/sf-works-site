// What a story step should show, in plain English, is a comment beside the step (src/story-descriptions.mjs) that no
// reader sees. Here: the comment round-trips exactly, odd characters and all; a malformed one stops the build naming the
// file and the step; and a page renders the same with descriptions as without, its board copy too. The built site is
// checked for them by tests/story-descriptions-built-test.mjs, whose catches are tested here.
//
// Run: node tests/story-descriptions-test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseHTML } from "linkedom";
import { descriptionItems, findDescriptions, hashDescription, joinItems, parseDescription, serializeDescription, stripDescriptions } from "../src/story-descriptions.mjs";
import { loadPages, renderPage } from "../src/md-pages.mjs";
import { parseSteps, mapStories } from "../src/safety-map/story.mjs";
import { parseArticle, buildBlock } from "../scripts/story-script.mjs";

const SITE = path.resolve(import.meta.dirname, "..");
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "story-descriptions-"));

const PLAIN = "1. Highlight areas with 75% or more and fade the rest slightly\n2. Highlight areas under 50% and fade the rest slightly.";
const ODD = [
  "", " ", "\n", "\n\n1. Blank lines around it\n\n", "one line",
  "1. Ends the comment early */ here, and here */} and */", "a *\\/ b *\\\\/ c \\/ d **/ e /* f */",
  '1. Areas < 50% {like "this"}, an open { or a lone } or " or \' or `',
  "1. Names tags: <MapStep state={{}}> and </MapStep>\n</MapStory>\n<MapStory map=\"comfort\">\n<PlotChart />",
  "1. See [the plan](https://example.org/a?b=1&c=2#d) & **bold** &lt; &#123; &amp;\n\n   A second paragraph, “quoted” 🚲 – é\n2. ```\n   code\n   ```",
  "show 4c1e09 draft", "$& $1 $`",
];

test("round trip: exact, for odd characters, several lines and drafts", () => {
  for (const description of [PLAIN, ...ODD]) for (const marker of [null, "draft"]) {
    const d = { code: hashDescription(description), marker, description };
    const text = serializeDescription(d);
    assert.deepEqual(parseDescription(`${text}\n\n**Title** {/* x */}`), { ...d, length: text.length }, JSON.stringify(description));
    assert.equal(serializeDescription(parseDescription(text)), text);
  }
});

test("a description asked for, or one the map can't show, says for which words, and when or why", () => {
  const code = "4c1e09", of = hashDescription(PLAIN);
  for (const d of [
    { code, marker: "asked", of, at: "2026-12-26T22:05Z", description: PLAIN },
    { code, marker: "cannot", of, why: "The map has no layer for parking. Say it another way */ or drop it", description: PLAIN },
  ]) {
    const text = serializeDescription(d);
    assert.deepEqual(parseDescription(text), { ...d, length: text.length });
    assert.equal(stripDescriptions(page([text]), "p"), page());
    assert.equal(render(page([text])), render(page()));
  }
  assert.equal(serializeDescription({ code, marker: "asked", of, at: "2026-12-26T22:05Z", description: "a" }), `{/* show 4c1e09 asked ${of} 2026-12-26T22:05Z\na\n*/}`);
  assert.equal(serializeDescription({ code, marker: "cannot", of, why: "No\nsuch layer", description: "a" }), `{/* show 4c1e09 cannot ${of}: No such layer\na\n*/}`);
  assert.throws(() => serializeDescription({ code, marker: "asked", of, at: "today", description: "" }), /asked/);
  assert.throws(() => serializeDescription({ code, marker: "cannot", of, why: " ", description: "" }), /reason/);
});

test("the stored form: only */ is changed", () => {
  assert.equal(serializeDescription({ code: "4c1e09", description: PLAIN }), `{/* show 4c1e09\n${PLAIN}\n*/}`);
  assert.equal(serializeDescription({ code: "4c1e09", marker: "draft", description: 'a */ < { } & "' }), '{/* show 4c1e09 draft\na *\\/ < { } & "\n*/}');
  assert.equal(parseDescription("{/* show 4c1e09\r\na\r\nb\r\n*/}").description, "a\nb");
  assert.throws(() => serializeDescription({ code: "nope", description: "" }), /6 characters/);
  assert.throws(() => serializeDescription({ code: "4c1e09", marker: "done", description: "" }), /marker/);
});

test("the hash: 6 characters, fixed for a text, different for another", () => {
  assert.equal(hashDescription(""), "1c9d44");
  assert.equal(hashDescription("a"), "0c29c8"); // FNV-1a's published e40c292c, folded
  assert.equal(hashDescription("a\r\nb"), hashDescription("a\nb"));
  assert.notEqual(hashDescription(PLAIN), hashDescription(PLAIN + " "));
});

test("items: one a box, later lines indented under it", () => {
  assert.deepEqual(descriptionItems(PLAIN).length, 2);
  assert.deepEqual(descriptionItems("1. One\n   more\n\n   - a list\n2. Two"), ["One\nmore\n\n- a list", "Two"]);
  assert.deepEqual(descriptionItems("No number"), ["No number"]);
  const items = ["One\nmore\n\n  deeper", "Two */ {<", "3. a number\n4. and another", ...Array.from({ length: 8 }, (_, i) => `Item ${i}\nmore`)];
  assert.deepEqual(descriptionItems(joinItems(items)), items);
});

// One story page, its steps' descriptions given or left out.
const STEPS = [
  ['state={{"overview": "multiples", "over": 75, "note": "a > b }"}} states={{"2": {"over": null, "under": 50}}}', "**One**\n\nSome words.\n\n[2] Areas under 50%.\n\nThen: fade"],
  ['state={{"mode": "walk"}} openMap={false}', "**Two**\n\nMore words."],
];
const page = (shows = [], steps = STEPS) => "# T\n\nIntro.\n\n<MapStory map=\"comfort\">\n" +
  steps.map(([props, words], i) => `<MapStep ${props}>\n\n${shows[i] ? `${shows[i]}\n\n` : ""}${words}\n\n</MapStep>\n`).join("") + "</MapStory>\n\nAfter.\n";
const comment = (description, marker = null) => serializeDescription({ code: "4c1e09", marker, description });
function render(body) {
  const dir = fs.mkdtempSync(path.join(tmp, "c-"));
  fs.writeFileSync(path.join(dir, "story.mdx"), `---\ntitle: T\nstatus: published\nupdated: "2026-12-01"\n---\n${body}`);
  return String(renderPage(loadPages({ dir })[0], { feedbackOn: false }));
}

test("a page is the same with descriptions as without", () => {
  const before = render(page());
  assert.ok(before.includes("Some words.") && before.includes("More words."));
  for (const d of [PLAIN, ...ODD]) {
    const body = page([comment(d), comment(d, "draft")]);
    assert.equal(findDescriptions(body, "p").length, 2);
    assert.equal(stripDescriptions(body, "p"), page());
    assert.equal(render(body), before, JSON.stringify(d));
    assert.deepEqual(mapStories(body, "p"), mapStories(page(), "p"));
  }
  const inner = (b) => b.slice(b.indexOf("<MapStep"), b.lastIndexOf("</MapStory>"));
  assert.deepEqual(parseSteps(inner(page([comment(PLAIN)])), "p"), parseSteps(inner(page()), "p"));
});

test("every page we have, without a description, is read as it was", () => {
  const dir = path.join(SITE, "content");
  let n = 0;
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((x) => /\.mdx?$/.test(x))) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    if (!findDescriptions(text, f).length) { assert.equal(stripDescriptions(text, f), text, f); n++; }
  }
  assert.ok(n > 0);
});

test("a malformed description stops the build, naming the file and the step", () => {
  const bad = (c, why, at = "step 2") => assert.throws(() => render(page([comment(PLAIN), c])), (e) => e.message.includes(`content/story.mdx: ${at}: `) && why.test(e.message), c);
  bad("{/* show\nwords\n*/}", /is not a description: it reads/);
  bad("{/* show 4C1E0\nwords\n*/}", /is not a description/);
  bad("{/* shwo 4c1e09\nwords\n*/}", /is not a description/);
  bad("{/* show 4c1e09 words on the first line\n*/}", /is not a description/);
  bad("{/* show 4c1e09 asked\nwords\n*/}", /marker "asked"/);
  bad("{/* show 4c1e09 cannot 4c1e09\nwords\n*/}", /is not a description/);
  bad("{/* show 4c1e09 done\nwords\n*/}", /marker "done"/);
  bad("{/* show 4c1e09\nwords */ more\n*/}", /ends the comment early: write it as \*\\\//);
  bad("{/* show 4c1e09\nwords", /never closes/);
  bad(`${comment("a")}\n\n${comment("b")}`, /right after its <MapStep> tag, one to a step/);
  bad(`Words first.\n\n${comment("a")}`, /right after its <MapStep> tag/);
  assert.throws(() => render(`${comment("a")}\n\n${page()}`), /content\/story\.mdx: before the first step: /);
  assert.throws(() => render(page() + "\n" + page(["{/* show\n*/}"])), /content\/story\.mdx: story 2, step 1: /);
});

// The board's own parting of a tag's source (map-story.mjs exports only its tag).
const C = path.join(SITE, "content/transportation/safer-streets-whitepaper/components/map-story.mjs");
const src = /\nfunction typedSteps\(src\) \{[\s\S]*?\n\}\n/.exec(fs.readFileSync(C, "utf8"))[0];
const typedSteps = new Function(`${src}; return typedSteps;`)();

test("the board's copy leaves descriptions out too", () => {
  for (const d of [PLAIN, ...ODD]) assert.deepEqual(typedSteps(page([comment(d), comment(d, "draft")])), typedSteps(page()), JSON.stringify(d));
});

test("a <, { or } stored as an entity in a step's words shows as the character", () => {
  const steps = [['state={{"mode": "walk"}}', "**Under &lt;50% &#123;a&#125;**\n\nScores &lt;b> 50, &#123;braces&#125; and [a &lt; link](https://example.org).\n\n[2] Later &lt; &#123; &#125;."]];
  const { document } = parseHTML(render(page([comment(PLAIN)], steps)));
  const card = document.querySelector(".sm-step-card");
  assert.deepEqual([...card.querySelectorAll("p")].map((p) => p.textContent.trim()), ["Under <50% {a}", "Scores <b> 50, {braces} and a < link.", "Later < { }."]);
  assert.equal(card.querySelector("b"), null);
  assert.deepEqual(typedSteps(page([], steps))[0], ["**Under <50% {a}**", "Scores <b> 50, {braces} and [a < link](https://example.org).", "[2] Later < { }."]);
});

test("story-script.mjs keeps a step's description", () => {
  for (const d of [PLAIN, ...ODD]) {
    const body = page([comment(d)], [['state={{"mode": "walk"}}', "**One**\n\nWords."], ['state={{"mode": "bike"}}', "**Two**\n\nWords."]]);
    const a = parseArticle(body);
    assert.deepEqual(a.cards.map((c) => [c.title, c.paras, c.show]), [["One", ["Words."], comment(d)], ["Two", ["Words."], undefined]]);
    assert.ok(body.includes(a.block) && a.block.endsWith("</MapStory>"));
    assert.equal(buildBlock(a.open, a.cards), a.block);
  }
});

test("the built-site check catches a description in a page, its data and a feed", () => {
  const dir = path.join(tmp, "built");
  const content = path.join(dir, "content"), dist = path.join(dir, "dist");
  fs.mkdirSync(content, { recursive: true });
  fs.writeFileSync(path.join(content, "a.mdx"), page([comment("1. Highlight the seven widest avenues and fade the others\n2. Some words.")]));
  const run = (files) => {
    fs.rmSync(dist, { recursive: true, force: true });
    for (const [f, text] of Object.entries({ "index.html": "<p>Some words.</p><script>/* show the map */</script>", ...files })) {
      fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
      fs.writeFileSync(path.join(dist, f), text);
    }
    const r = spawnSync(process.execPath, [path.join(SITE, "tests/story-descriptions-built-test.mjs"), dist, content], { encoding: "utf8" });
    return { ok: r.status === 0, said: r.stdout + r.stderr };
  };
  const clean = run({});
  assert.ok(clean.ok, clean.said);
  for (const [f, text] of [
    ["a/index.html", "<p>{/* show 4c1e09 1. x */}</p>"],
    ["a/index.html", '<meta property="og:description" content="Highlight the seven widest avenues and fade">'],
    ["a.json", JSON.stringify({ t: comment("x") })],
    ["search.json", '{"text":"1. highlight the seven widest avenues and fade the others"}'],
    ["feed.xml", "<summary>Highlight the seven widest avenues and fade the others</summary>"],
  ]) {
    const r = run({ [f]: text });
    assert.ok(!r.ok && r.said.includes(f), `${f} is caught: ${text}\n${r.said}`);
  }
  assert.ok(!run({ "index.html": "" }).said.includes("undefined"));
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.error(`FAIL ${name}\n${e.stack}`); }
}
fs.rmSync(tmp, { recursive: true, force: true });
if (failed) process.exit(1);
console.log(`story-descriptions-test: ok (${tests.length} tests)`);
