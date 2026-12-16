#!/usr/bin/env node
// Tests for the Rush-Hour Traffic map's story block (site/src/traffic-map/): the story component draws in the full
// map's colours, every step of the draft story names only states the component knows, the streets a step highlights
// exist, the figures its text prints come from the map's data, and the claims the text makes about those figures
// ("more than any other side street") still hold for the data on disk.
//
//   node site/tests/traffic-story-test.mjs        # exits 1 on the first failure
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";

import { ROOT } from "../scripts/lib/repo.mjs";

let n = 0;
const test = (name, fn) => { fn(); n++; console.log(`ok ${n} ${name}`); };

const ctx = { window: {} };
vm.createContext(ctx);
const { SEQ_KEY_JS } = await import(path.join(ROOT, "site/src/seq-key.mjs"));
vm.runInContext(SEQ_KEY_JS.replace(/^<script>|<\/script>$/g, ""), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, "site/src/traffic-map/map.js"), "utf8"), ctx);
const TM = ctx.window.TrafficMap;
const page = fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/page.html"), "utf8");
const D = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/data.json"), "utf8"));
const { parseSteps, mapStories, storyAssets } = await import(path.join(ROOT, "site/src/safety-map/story.mjs"));
const { figures } = await import(path.join(ROOT, "site/src/traffic-map/story.mjs"));
const STORY = path.join(ROOT, "site/content/transportation/side-street-traffic/story.md");
const md = fs.readFileSync(STORY, "utf8");
const inner = md.slice(md.indexOf('<MapStory map="traffic">'), md.indexOf("</MapStory>"));
const steps = parseSteps(inner, "story.md");

test("the story map draws in the full map's colours", () => {
  const arr = (name) => JSON.parse(page.match(new RegExp(`var ${name} = (\\[[^\\]]*\\])`))[1]);
  assert.deepEqual([...TM.colours.VC], arr("VC"));
  assert.deepEqual([...TM.colours.RC], arr("RC"));
  assert.equal(TM.colours.GREY, page.match(/var GREY = "([^"]+)"/)[1]);
});

test("every step names only states the component knows, and its streets are on the map", () => {
  const known = new Set(Object.keys(TM.DEFAULTS));
  for (const s of steps) {
    for (const k of Object.keys(s.state)) assert.ok(known.has(k), `unknown state key ${k}`);
    if (s.state.view) assert.ok(["residential", "counted"].includes(s.state.view));
    if (s.state.focus) assert.ok(["busy", "busy4"].includes(s.state.focus), `unknown focus ${s.state.focus}`);
    if (s.state.street) assert.ok(D.names.includes(s.state.street), `${s.state.street} is not a street on the map`);
    if (s.state.camera) assert.equal(s.state.camera.center.length, 2);
    if (s.state.sources) assert.ok(Object.keys(TM.SOURCES).includes(s.state.sources), `unknown sources ${s.state.sources}`);
  }
  assert.ok(steps.length >= 4 && steps.length <= 7, `${steps.length} steps`);
  assert.match(steps.at(-1).md, /\]\(\/transportation\/side-street-traffic\/\)/, "the last step links to the full map");
});

test("the busy-block count the text prints is the full map's own", () => {
  const f = figures();
  const M = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/side-street-traffic/meta.json"), "utf8"));
  assert.equal(f.residential_over, M.residential.over);
  assert.equal(f.residential_over, D.fig.over, "the full map's headline");
});

test("step 2 prints how many of Laguna St's busy blocks take SF-CHAMP's figure, rather than calling it most", () => {
  const f = figures();
  assert.match(md, /Laguna St is busy for \{\{ map\.over_on_laguna_st \}\} blocks, \{\{ map\.champ_on_laguna_st \}\} of them on SF-CHAMP's figures/);
  assert.ok(f.champ_on_laguna_st <= f.over_on_laguna_st);
});

test("the over-4 step fades the blocks at 4 a minute or under, so its map shows the blocks its sentence counts", () => {
  // UX review, 2026-12-06: step 2 said "over 4 cars a minute" while its map drew the 2 to 4 class at full strength.
  const s2 = steps.find((s) => /residential_over_4/.test(s.md));
  assert.equal(s2.state.focus, "busy4");
  // The diverging scale (2026-12-13): under 1.5 a minute, 1.5 to 3, 3 to 6, 6 to 12, 12 to 21, 21 or more. 4 a minute sits in
  // the 3 to 6 class, so busy4's key starts there and the map fades by each block's own figure (p[1], over 240 an hour).
  // The key is the site's range key with no slider (src/seq-key.mjs): every class's swatch, the ones under the focus greyed.
  const offs = (h) => [...h.matchAll(/<span class="sk-c[^"]*?( off)?"[^>]*title="([^"]+)"/g)].map((m) => [m[2], !!m[1]]);
  const k4 = TM.keyHtml({ ...TM.DEFAULTS, focus: "busy4" });
  assert.ok(!/<input/.test(k4) && /class="seq-key/.test(k4), "the story key isn't the slider-less range key");
  assert.deepEqual(offs(k4).filter((x) => x[1]).map((x) => x[0]), ["Under 1.5 (Slow Street level)", "1.5 to 3"], k4);
  assert.deepEqual(offs(TM.keyHtml({ ...TM.DEFAULTS, focus: "busy" })).filter((x) => x[1]).map((x) => x[0]), ["Under 1.5 (Slow Street level)"]);
  assert.deepEqual(offs(TM.keyHtml({ ...TM.DEFAULTS })).filter((x) => x[1]), []);
  assert.equal(offs(k4).length, 6);
  const own = D.p.filter((p) => p[0] >= 0 && p[2] !== 4);
  assert.equal(own.filter((p) => p[1] > 240).length, figures().residential_over_4);
  const src = fs.readFileSync(path.join(ROOT, "site/src/traffic-map/map.js"), "utf8");
  assert.match(src, /hot = \[">", \["get", "v"\], floorV\(cur\)\]/, "busy focus doesn't fade by the block's own figure");
});

test("each count reads against its base: blocks with a figure, blocks with none, and the quieter blocks", () => {
  // Pipeline review, 2026-12-06: 1,291 had no denominator, and "only 221" had no rate on quieter blocks beside it.
  const f = figures();
  assert.equal(f.residential_no_figure + f.residential_with_figure, f.residential_blocks);
  assert.match(md, /\{\{ map\.residential_over \}\} of the \{\{ map\.residential_with_figure \}\} residential blocks we have a figure for/);
  assert.match(md, /\{\{ map\.residential_no_figure \}\} residential blocks have no figure yet/);
  assert.match(md, /\{\{ map\.residential_under_injury_pct \}\}% of quieter blocks/);
  assert.match(md, /\{\{ map\.residential_under_request_pct \}\}% of quieter blocks/);
  assert.match(md, /\{\{ map\.residential_over_request_status_built \}\} of them already built/);
  // The words the title, summary and closing step use about these figures.
  const title = md.match(/^title: "(.*)"$/m)[1], summary = md.match(/^summary: "(.*)"$/m)[1];
  assert.match(title, /More Than 1,000/);
  assert.ok(f.residential_over > 1000, "the title says more than 1,000 busy blocks");
  assert.match(summary, /fewer than 1 in 5/);
  assert.match(steps.at(-1).md, /each find fewer than 1 in 5 busy blocks/);
  assert.ok(f.residential_over_with_injury < f.residential_over / 5 && f.residential_over_with_request < f.residential_over / 5, "crash reports or requests now find 1 in 5 busy blocks or more");
  assert.ok(f.injuries_corner_pct > 50, "the reports no longer put most injuries at a corner");
});

test("the marked steps name a mark the map draws, and their counts are the summary's", () => {
  const marks = steps.map((s) => s.state.mark).filter(Boolean);
  assert.deepEqual(marks.sort(), ["hurt", "request"]);
  for (const m of marks) assert.ok(TM.MARKS[m], m);
  const f = figures();   // throws if the marked blocks differ from meta.json's counts
  assert.match(md, /\{\{ map\.residential_over_with_injury \}\} busy blocks \(\{\{ map\.residential_over_injury_pct \}\}%\) had someone hurt mid-block/);
  assert.ok(f.residential_over_with_injury < f.residential_over / 2, "only a minority hurt mid-block");
});

test("every key label is five words or fewer", () => {
  const h = TM.keyHtml({ ...TM.DEFAULTS, requests: true, injuries: true, street: "Laguna St" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy", mark: "hurt" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy", mark: "request" }) + TM.keyHtml({ ...TM.DEFAULTS, focus: "busy4", street: "Laguna St" });
  for (const t of h.replace(/<[^>]+>/g, "\n").split("\n").map((x) => x.trim()).filter(Boolean)) assert.ok(t.split(/\s+/).length <= 5, t);
});

// Every traffic story runs in the scrolling flow format over the framed map (src/traffic-map/story.mjs MAP), as the
// white paper's other stories do (Bryan, 2026-12-11: "get all stories into the new scrolling text box format").
test("the page builds one framed traffic map, with the shared layout and the flow story's script", () => {
  const { text, stories, maps } = mapStories(md, "story.md");
  assert.equal(stories, 1);
  assert.deepEqual(maps, ["traffic"]);
  assert.equal(text.split('class="tm-story-framed"').length - 1, 1);
  assert.ok(!/\{\{\s*map\./.test(text), "every figure filled");
  const a = storyAssets(maps);
  assert.ok(a.scripts.includes("sfworks:tm-state") && a.scripts.includes("scrollama"));
  assert.ok(!a.scripts.includes("SafetyMap.create"), "a traffic story carries no Street Safety map");
  assert.ok(a.head.includes(".sm-story-steps"));
});

test("the key names every layer a step turns on", () => {
  const h = TM.keyHtml({ ...TM.DEFAULTS, requests: true, injuries: true });
  for (const w of ["Rush-hour cars a minute", "Built", "Accepted, not built", "Not yet reviewed"]) assert.ok(h.includes(w), w);
  assert.ok(!TM.keyHtml(TM.DEFAULTS).includes("Built"), "no request key while requests are off");
});

// A step's markdown links open in a new tab (2026-12-13, on Part 1.7's draft steps 1 and 2): the four source links in
// those two steps' words, rendered through mapStories, each carry target="_blank" rel="noopener".
test("step links render and open in a new tab", () => {
  const md = `<MapStory map="traffic">
<MapStep state={{"focus": "busy"}}>

First, we started with actual historical counts: [SFMTA's wire counter data](https://www.sfmta.com/TrafficCounts) from 2014 to 2023, its [2023 Slow Streets evaluation](https://www.sfmta.com/media/35298/download?inline), and residents’ [Telraam counters](https://telraam.net) from the past year.

</MapStep>
<MapStep state={{"focus": "busy"}}>

Next, for streets without actual data, we used a traffic estimate from SFCTA’s [SF-CHAMP traffic model](https://www.sfcta.org/tools-data/tools/sf-champ)

</MapStep>
</MapStory>
`;
  const { text } = mapStories(md, "links");
  for (const [href, t] of [["https://www.sfmta.com/TrafficCounts", "SFMTA's wire counter data"], ["https://www.sfmta.com/media/35298/download?inline", "2023 Slow Streets evaluation"],
    ["https://telraam.net", "Telraam counters"], ["https://www.sfcta.org/tools-data/tools/sf-champ", "SF-CHAMP traffic model"]]) {
    assert.ok(text.includes(`<a href="${href}" target="_blank" rel="noopener">${t.replace("'", "&#39;")}</a>`), `${t} isn't a new-tab link`);
  }
  // and the story page's own steps
  const { text: page } = mapStories(fs.readFileSync(STORY, "utf8"), "story.md");
  assert.ok(!/<a href="[^"]*"(?![^>]*target=)/.test(page.match(/<div class="sm-step"[\s\S]*$/)[0]), "a story step has a link that opens in the same tab");
});

// Part 1.7's draft steps 1 and 2 (Bryan's words): the story opens on the counts alone, then adds
// SF-CHAMP, each step in his wording with its source links, each source paragraph its own paragraph, and every link
// opening in a new tab.
test("the story opens with the doc's steps 1 and 2, in its words, with their source links", () => {
  const p = (m) => m.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  assert.deepEqual(steps[0].state, { view: "counted", sources: "counts" });
  assert.deepEqual(p(steps[0].md), ["This map shows estimated traffic counts at rush hour.",
    "First, we started with actual historical counts: [SFMTA's wire counter data](https://www.sfmta.com/TrafficCounts) from 2014 to 2023, its [2023 Slow Streets evaluation](https://www.sfmta.com/media/35298/download?inline), and residents’ [Telraam counters](https://telraam.net) from the past year."]);
  assert.deepEqual(steps[1].state, { view: "counted", sources: "champ" });
  assert.deepEqual(p(steps[1].md), ["Next, for streets without actual data, we used a traffic estimate from SFCTA’s [SF-CHAMP traffic model](https://www.sfcta.org/tools-data/tools/sf-champ)"]);
  const { text } = mapStories(fs.readFileSync(STORY, "utf8"), "story.md");
  for (const href of ["https://www.sfmta.com/TrafficCounts", "https://www.sfmta.com/media/35298/download?inline", "https://telraam.net", "https://www.sfcta.org/tools-data/tools/sf-champ"])
    assert.ok(text.includes(`<a href="${href}" target="_blank" rel="noopener">`), `${href} isn't a new-tab link in the story`);
  // the steps' maps: counts alone, then counts and SF-CHAMP, each key subtitled with what it shows
  assert.deepEqual([...TM.SOURCES.counts.kinds], [0]);
  assert.deepEqual([...TM.SOURCES.champ.kinds], [0, 1]);
  assert.ok(TM.keyHtml({ ...TM.DEFAULTS, ...steps[0].state }).includes("Showing actual counts only"));
  assert.ok(TM.keyHtml({ ...TM.DEFAULTS, ...steps[1].state }).includes("Showing actual counts and SF-CHAMP modeled traffic"));
  assert.ok(!TM.keyHtml({ ...TM.DEFAULTS, ...steps[0].state }).includes("Dashed"), "no estimate key on a counts-only step");
  assert.ok(D.p.every((r) => r[2] > 1 || r[1] !== null), "every counted or SF-CHAMP block has a figure to colour");
});

// Part 1.7's story, in its article (Bryan, 2026-12-13: "This was meant to be integrated into this article like all
// other sections"): the board doc's file, copied here as the 1.6 and 1.8 articles are. Each step's words
// are his draft's, each source paragraph its own paragraph, each section heading a bold line in its first step, and
// each step's map the one his "Map:" notes asked for.
const ARTICLE = path.join(ROOT, "site/content/transportation/safer-streets-whitepaper/part-1/through-traffic.mdx");
const amd = fs.readFileSync(ARTICLE, "utf8");
const ablock = /^<MapStory map="traffic">\n([\s\S]*?)^<\/MapStory>/m.exec(amd);
const art = ablock ? parseSteps(ablock[1], "through-traffic.mdx") : [];
const para = (m) => m.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
test("Part 1.7's article carries the draft's ten steps, in its words, in its order", () => {
  assert.ok(ablock, "through-traffic.mdx has no <MapStory map=\"traffic\">");
  assert.deepEqual(art.map((s) => para(s.md)), [
    ["**Introduction to the Map**", "This map shows estimated traffic counts at rush hour.",
      "First, we started with actual historical counts: [SFMTA's wire counter data](https://www.sfmta.com/TrafficCounts) from 2014 to 2023, its [2023 Slow Streets evaluation](https://www.sfmta.com/media/35298/download?inline), and residents’ [Telraam counters](https://telraam.net) from the past year."],
    ["Next, for streets without actual data, we used a traffic estimate from SFCTA’s [SF-CHAMP traffic model](https://www.sfcta.org/tools-data/tools/sf-champ)"],
    ["Beyond that, I asked: I took streets with actual counts and asked what if every car owned by each household on that block parked and didn’t continue?", "I used that to estimate how much traffic went onto the next block."],
    ["**Traffic is all over**", "Let's look only at residential streets"],
    ["If we look only at streets with more than 1.5 cars a minute during rush hour (about 1,000 cars a day, SFMTA's limit for a good Slow Street), 2,208 of the 3,171 residential blocks we have a figure for are over that threshold"],
    ["**Speed Humps**", "Residents have asked for speed humps on almost 900 blocks. More than 300 of those requests haven't been built, some waiting since 2021."],
    ["Why should we even have rush-hour traffic at all on these streets, when a main street a few blocks over can carry the through-traffic?"],
    ["**All Streets**", "The second question worth asking, is why do we have so many through-streets at all?"],
    ["Do all these streets in the Mission need to carry through-traffic?"],
    ["We can ask the same question in District 3. Does every street need to carry through-traffic? Why or why not?"],
  ]);
  // the page builds it as the white paper's other stories: the framed map, in the scrolling flow format
  const { text, maps } = mapStories(amd, "through-traffic.mdx");
  assert.deepEqual(maps, ["traffic"]);
  assert.ok(text.includes('data-tm-frame="') && text.includes("/embed/side-street-traffic/story/?story=1&flow"), "the article doesn't frame the story map");
  for (const href of ["https://www.sfmta.com/TrafficCounts", "https://www.sfcta.org/tools-data/tools/sf-champ"]) assert.ok(text.includes(`<a href="${href}" target="_blank" rel="noopener">`), `${href} isn't a new-tab link`);
});

test("every article step names only states the component knows", () => {
  const known = new Set([...Object.keys(TM.DEFAULTS), "box"]);
  for (const s of art) {
    for (const k of Object.keys(s.state)) assert.ok(known.has(k), `unknown state key ${k}`);
    if (s.state.focus) assert.ok(Object.keys(TM.FOCUS).includes(s.state.focus), `unknown focus ${s.state.focus}`);
    if (s.state.sources) assert.ok(Object.keys(TM.SOURCES).includes(s.state.sources), `unknown sources ${s.state.sources}`);
    if (s.state.types) assert.ok(s.state.types.every((t) => t >= 0 && t < TM.STYPES.length), `unknown street type in ${s.state.types}`);
    if (s.state.area) assert.ok(TM.areaShape(D, s.state.area), `${s.state.area} is no district or neighborhood on the map`);
    if (s.state.labels) assert.equal(s.state.labels, "requests");
    for (const c of s.state.clicks || []) assert.match(c, /^(type[1-3]|over15)$/, `unknown click ${c}`);
  }
});

test("steps 1 to 3 add the sources one at a time, never our block model's guesses", () => {
  assert.deepEqual(art.slice(0, 3).map((s) => s.state.sources), ["counts", "champ", "ours"]);
  assert.deepEqual([...TM.SOURCES.ours.kinds], [0, 1, 2]);
  assert.ok(!TM.SOURCES.ours.kinds.includes(4), "our block model is on the map");
  assert.ok(TM.keyHtml({ ...TM.DEFAULTS, ...art[0].state }).includes("Showing actual counts only"));
  assert.ok(TM.keyHtml({ ...TM.DEFAULTS, ...art[1].state }).includes("Showing actual counts and SF-CHAMP modeled traffic"));
  assert.ok(TM.keyHtml({ ...TM.DEFAULTS, ...art[2].state }).includes("Showing actual counts, SF-CHAMP estimates, and our estimates"));
  assert.ok(D.p.some((p) => p[2] === 2), "data.json has no blocks carried along the street");
  for (const s of art.slice(2)) assert.equal(s.state.sources, "ours");
});

test("step 4's pointer unticks the three main street types in the key, leaving residential streets", () => {
  assert.deepEqual([...TM.STYPES], D.stypes, "the story's street types aren't the full map's");
  const s = art[3].state;
  assert.deepEqual(s.types, [0]);
  assert.deepEqual(s.clicks, ["type1", "type2", "type3"]);
  assert.equal(TM.before(s).types, null, "the step doesn't open on every street type");
  assert.deepEqual([...TM.applied(s, 1).types], [0, 2, 3]);
  assert.deepEqual([...TM.applied(s, 2).types], [0, 3]);
  assert.deepEqual([...TM.applied(s).types], [0]);
  const ticked = (h) => [...h.matchAll(/<li data-click="type(\d)"><i class="tm-box( on)?"><\/i>/g)].map((m) => [+m[1], !!m[2]]);
  assert.deepEqual(ticked(TM.keyHtml(TM.before(s))), [[0, true], [1, true], [2, true], [3, true]]);
  assert.deepEqual(ticked(TM.keyHtml(TM.applied(s))), [[0, true], [1, false], [2, false], [3, false]]);
  assert.ok(!/tm-types/.test(TM.keyHtml({ ...TM.DEFAULTS, ...art[2].state })), "a step without types shows the Street type boxes");
  const src = fs.readFileSync(path.join(ROOT, "site/src/traffic-map/map.js"), "utf8");
  assert.match(src, /t: D\.sc\[i\]/);
  assert.match(src, /\["in", \["get", "t"\], \["literal", cur\.types\]\]/);
});

test("step 5's pointer picks 1.5 a minute as the lowest class, and its 2,208 is the map's count", () => {
  const s = art[4].state, f = figures();
  assert.deepEqual(s.clicks, ["over15"]);
  assert.equal(s.focus, "over15");
  assert.equal(TM.before(s).focus, null);
  assert.equal(TM.FOCUS.over15, 90, "1.5 a minute is 90 an hour");
  const k = TM.keyHtml(TM.applied(s));
  assert.match(k, /<span class="sk-c[^"]*" data-click="over15"[^>]*title="1\.5 to 3"/, "the pointer's target isn't the 1.5 to 3 class");
  const offs = [...k.matchAll(/<span class="sk-c[^"]*?( off)?"[^>]*title="([^"]+)"/g)].filter((m) => m[1]).map((m) => m[2]);
  assert.deepEqual(offs, ["Under 1.5 (Slow Street level)"]);
  // the count is the blocks the map draws: residential, a count, SF-CHAMP or a count along the street, over 90 an hour
  const drawn = D.p.filter((p, i) => D.sc[i] === 0 && TM.SOURCES.ours.kinds.includes(p[2]) && p[1] > 90).length;
  assert.equal(f.residential_over_1_5, drawn);
  // the board can't fill {{ map.* }}, so the article types the figure, and it must be the map's
  // and its base, the residential blocks with a figure, is the map's too
  const base = D.p.filter((p, i) => D.sc[i] === 0 && TM.SOURCES.ours.kinds.includes(p[2])).length;
  assert.match(art[4].md, new RegExp(`, ${f.residential_over_1_5.toLocaleString("en-US")} of the ${base.toLocaleString("en-US")} residential blocks we have a figure for are over that threshold`), "the article's count or its base isn't the map's");
});

test("step 6 labels one speed hump request of each status, and its words hold for the data", () => {
  const f = figures();
  assert.deepEqual(art[5].state, { view: "counted", sources: "ours", types: [0], focus: "over15", requests: true, labels: "requests" });
  // "almost 900 speed humps", "over 300 hump requests we haven't built yet"
  assert.ok(f.requests_total < 900 && f.requests_total >= 850, `${f.requests_total} requests isn't almost 900`);
  assert.ok(f.requests_not_built > 300, `${f.requests_not_built} unbuilt requests isn't over 300`);
  assert.equal(f.requests_total, D.nreq.built + D.nreq.accepted + D.nreq.unreviewed);
  const pick = [...TM.pickRequests(D)];
  assert.deepEqual(pick.map((i) => D.req[i][2]), [0, 1, 2], "not one request of each status");
  for (const i of pick) assert.ok(D.req[i][5] >= 0, "a labelled request isn't on a block");
  assert.ok(!/tm-dots/.test(TM.keyHtml({ ...TM.DEFAULTS, ...art[5].state })), "the key repeats the labels");
  assert.ok(/tm-dots/.test(TM.keyHtml({ ...TM.DEFAULTS, ...art[6].state })));
  assert.equal(art[6].state.labels, undefined);
});

test("steps 8 to 10 go back to every street, then frame the Mission and District 3", () => {
  assert.deepEqual(art[7].state, { view: "counted", sources: "ours" });
  assert.equal(art[8].state.area, "Mission");
  assert.equal(art[9].state.area, "District 3");
  for (const s of art.slice(7)) assert.ok(!s.state.requests && !s.state.types && !s.state.focus, "humps or a filter left on");
  assert.ok(TM.areaShape(D, "Mission").length >= 1);
  assert.ok(TM.areaShape(D, "District 3").length >= 1);
  assert.equal(TM.areaShape(D, "Nowhere"), null);
});

test("the story frame carries the map, the shared pointer and labels, and speaks the board's messages", async () => {
  const frame = await import(path.join(ROOT, "site/src/pages/embed-side-street-traffic-story.mjs"));
  const h = frame.render();
  assert.equal(frame.path, "/embed/side-street-traffic/story");
  for (const w of ["window.TrafficMap", "window.sfPointer", "window.sfCallouts", "sfworks:tm-state", "sfworks:tm-ready", "sfworks:tm-idle"]) assert.ok(h.includes(w), w);
  const board = fs.readFileSync(path.join(ROOT, "site/content/transportation/safer-streets-whitepaper/components/map-story.mjs"), "utf8");
  assert.ok(board.includes("traffic: { flow: true, path: '/embed/side-street-traffic/story/?story=1&flow', state: 'sfworks:tm-state', ready: 'sfworks:tm-ready', idle: 'sfworks:tm-idle' }"), "the board's <MapStory> doesn't know the traffic map");
});

console.log(`traffic-story-test: ${n} passed`);
