// scripts/story-visuals.mjs, which turns a step's "What to show" into its settings: it finds what a writer asked for and
// answers with one replacement that changes a step's settings and its description's code, never a word; refuses settings
// the map can't take; and every published story passes its own check.
//
// Run: node tests/story-visuals-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SITE } from "../scripts/lib/repo.mjs";
import { answer as answerAny, asks, problems, steps } from "../scripts/story-visuals.mjs";
import { hashDescription, stripDescriptions } from "../src/story-descriptions.mjs";

const D = "1. Zoom to District 3\n2. Fade everything over 50%", H = hashDescription(D);
const answer = (t, at, a) => answerAny(t, at, { for: H, ...a });
const page = (head = `4c1e09 asked ${H} 2026-12-26T22:05Z`, props = 'state={{"overview": "multiples"}} openMap={false}') =>
  `Intro.\n\n<MapStory map="convenience">\n<MapStep state={{"kind": "work"}}>\n\nOne.\n\n</MapStep>\n<MapStep ${props}>\n\n{/* show ${head}\n${D}\n*/}\n\n**Two**\n\nWords $& [2] more.\n\n</MapStep>\n</MapStory>\n`;
const put = (t, { find, replace }) => { assert.equal(t.split(find).length, 2, "find is there once"); return t.replace(find, () => replace); };
const words = (t) => stripDescriptions(t, "p").replace(/<MapStep [^\n]*>/g, "");

const state = { overview: "multiples", district: 3 }, states = { 2: { under: 50 } };
assert.deepEqual(asks(page(), "p.mdx"), [{ file: "p.mdx", step: "1.2", for: H, map: "convenience", asked: "2026-12-26T22:05Z", show: D, state: { overview: "multiples" }, states: {} }]);
assert.deepEqual([asks(page("4c1e09"), "p"), asks(page(`4c1e09 cannot ${H}: No`), "p"), asks(page("4c1e09 draft"), "p")], [[], [], []]);

// done: the settings, and the code of the words that were asked for
let r = answer(page(), "1.2", { state, states }), t = put(page(), r);
assert.equal(t, page(H, `state={${JSON.stringify(state)}} states={${JSON.stringify(states)}} openMap={false}`));
assert.ok(r.find.startsWith("state={{"), "the tag's name isn't in it");
assert.equal(words(t), words(page()));
// the same settings keep their own spacing, and settings that go, go
assert.equal(put(page(), answer(page(), "1.2", { state: { overview: "multiples" } })), page(H));
const more = page(undefined, 'state={{"overview": "multiples"}} states={{"2": {"over": 75}}}');
assert.equal(put(more, answer(more, "1.2", { state: { overview: "multiples" } })), page(H, 'state={{"overview": "multiples"}}'));
// words changed since: the code is still that of the words asked for, so the card says it's out of date
const since = page().replace("Fade everything", "Hide everything");
assert.match(put(since, answer(since, "1.2", { state })), new RegExp(`show ${H}\\n1\\. Zoom to District 3\\n2\\. Hide everything`));
assert.deepEqual(asks(since, "p"), [], "words nobody asked for aren't an ask");
assert.throws(() => answer(page(), "1.2", { for: "123456", state }), /asked for again/);
// cannot: the reason, and no setting touched
assert.equal(put(page(), answer(page(), "1.2", { why: "No parking layer" })), page(`4c1e09 cannot ${H}: No parking layer`));

for (const [bad, why] of [[{ district: 12 }, /1 to 11/], [{ over: "75" }, /percent/], [{ parking: true }, /no setting "parking"/], [{ kind: "zoo" }, /one of work/], [{ modes: "muni,car" }, /some of/], [{ camera: { zoom: 3 } }, /center/], [[], /object/]]) {
  assert.throws(() => answer(page(), "1.2", { state: bad }), why);
}
assert.throws(() => answer(page(), "1.2", { state, states: { two: {} } }), /isn't a part/);
assert.throws(() => answer(page(), "1.1", { state }), /nobody has asked/);
assert.throws(() => answer(page(), "1.9", { state }), /no step 1\.9/);
assert.throws(() => answer(page().replace('<MapStep state={{"overview": "multiples"}} openMap={false}>', "<MapStep>"), "1.2", { state }), /no state/);
// two steps asked for in the same words: each answer lands on its own
const step2 = page().slice(page().lastIndexOf("<MapStep"), page().lastIndexOf("</MapStory>")), twice = page().replace("</MapStory>", () => `${step2.replace("**Two**", "**Three**")}</MapStory>`);
assert.deepEqual(asks(twice, "p").map((a) => a.step), ["1.2", "1.3"]);
for (const a of [{ state }, { why: "No such layer" }]) for (const k of [1, 2]) {
  const now = steps(put(twice, answer(twice, `1.${k + 1}`, a)), "p"), was = steps(twice, "p");
  now.forEach((s, i) => assert.equal(s.show?.marker === was[i].show?.marker && JSON.stringify(s.state.value) === JSON.stringify(was[i].state.value), i !== k));
}
assert.match(problems("comfort", { nonsense: 1 })[0], /no story on the comfort map sets "nonsense"/);

// the command: watch prints one line for each ask and nothing else, and says it once; --help gives the order that is safe
{
  const { spawn, spawnSync } = await import("node:child_process"), os = await import("node:os"), run = path.join(SITE, "scripts/story-visuals.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "story-visuals-")), file = path.join(tmp, "a.mdx");
  fs.writeFileSync(file, twice);
  const child = spawn(process.execPath, [run, "watch", file]);
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  await new Promise((ok) => setTimeout(ok, 7000));   // past its second look
  child.kill();
  fs.rmSync(tmp, { recursive: true });
  assert.deepEqual(out.trimEnd().split("\n").map((l) => JSON.parse(l).step), ["1.2", "1.3"]);
  const help = spawnSync(process.execPath, [run, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /get_doc[^]*without confirmOverwriteHumanEdits[^]*Only if the board refuses/);
}

const dir = path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1");
let n = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".mdx"))) for (const s of steps(fs.readFileSync(path.join(dir, f), "utf8"), f)) {
  assert.deepEqual(problems(s.map, s.state?.value ?? {}, s.states?.value ?? {}), [], `${f} ${s.story}.${s.step}`);
  n++;
}
assert.ok(n >= 35, `${n} steps`);
console.log(`story-visuals-test: ok (${n} published steps)`);
