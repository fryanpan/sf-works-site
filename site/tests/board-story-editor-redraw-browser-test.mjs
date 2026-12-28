// Editing a story in place on the board, in a real browser: what the writer sees once the board draws the story again
// after an edit, on a stand-in board doc (tests/board-flow-story.mjs) with a stand-in map that says what it has drawn.
// tests/board-story-editor-browser-test.mjs has the rest of the editor.
//
// At 1366 by 768 and 390 by 844: after an edit to the words the map isn't loaded again and never shows another step's
// picture, and in a browser that can't keep it loaded, it's covered until the step's own picture is ready; a step added
// from a step, from the list or from the story is on screen after Done; the map keeps its size through a reorder; a change to the file on disk, in
// the open step or another or that moves or deletes it, loses no words and puts the cursor back in its exact place, and
// where the story can't be drawn at all it says what to do; on a phone the editor is docked in the bottom half of the screen, scrolls inside and opens at the words
// of the box tapped; Add a step and Manage steps are on the story; the timing line is there while a
// step is open; and once the window's width has changed, every box's Edit still opens its own step.
//
// Run: node tests/board-story-editor-redraw-browser-test.mjs [webkit]. Needs Playwright's Chromium; makes no request off this
// machine.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import * as engines from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { storyBlocks, boardHost } from "./board-flow-story.mjs";

const PART1 = "content/transportation/safer-streets-whitepaper/part-1", COMPONENTS = path.join(SITE, PART1, "../components");
const [block] = storyBlocks("tests/fixtures/story-editor-story.mdx", "convenience"), n = block.steps.length;
const html = boardHost("convenience", block, "/board-source.mjs");
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname, send = (body, t) => { res.writeHead(200, { "content-type": `${t}; charset=utf-8` }); res.end(body); };
  const c = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (u === "/doc") return send(html, "text/html");
  if (c && fs.existsSync(path.join(COMPONENTS, c[1]))) return send(fs.readFileSync(path.join(COMPONENTS, c[1])), "text/javascript");
  if (u === "/board-source.mjs") return send(fs.readFileSync(path.join(SITE, "tests/board-source.mjs")), "text/javascript");
  res.writeHead(404); res.end();
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

// The map: slow to load, it opens on a picture of its own, and draws each state it is sent half a second later.
const MAP = `<!doctype html><body><script>
let n = 0;
const say = (m) => { if (!/[?&]picture/.test(location.search) || !/^test:/.test(m.type)) parent.postMessage(m, "*"); },   // the list's own map (step-pictures.mjs) isn't what is watched here
  draw = (p) => { document.body.textContent = p; say({ type: "test:picture", picture: p }); };
say({ type: "test:load" });
let size = 0;
const sized = () => { const now = innerWidth + "x" + innerHeight; if (now !== size) say({ type: "test:size", size: [innerWidth, innerHeight] }); size = now; requestAnimationFrame(sized); };
sized();
setTimeout(() => { draw("the story's first view"); say({ type: "sfworks:cm-ready" }); }, 400);
addEventListener("message", (e) => { if (e.data?.type !== "sfworks:cm-state") return; const m = ++n; setTimeout(() => { if (m === n) { draw(JSON.stringify(e.data.state)); say({ type: "sfworks:cm-idle", n: m }); } }, 500); });
</script></body>`;
// In the page: every picture the reader has seen, in order, "covered" while something hides the map.
const WATCH = () => {
  window.seen = []; window.loads = 0; window.sizes = [];
  let picture = "";
  addEventListener("message", (e) => { if (e.data?.type === "test:load") { window.loads++; picture = "blank"; } if (e.data?.type === "test:picture") picture = e.data.picture; if (e.data?.type === "test:size") window.sizes.push(e.data.size); });
  const look = () => {
    const now = document.querySelector(".ms-flow-graphic > .ms-cover") ? "covered" : document.querySelector(".ms-flow-graphic iframe") ? picture : "no map";
    if (window.seen.at(-1) !== now) window.seen.push(now);
    requestAnimationFrame(() => setTimeout(look));   // after the frame is painted: what was on the screen
  };
  requestAnimationFrame(look);
};

const engine = process.argv[2] || "chromium";
let bad = 0, checks = 0;
const check = (what, ok, got) => { checks++; if (!ok) { bad++; console.log(`FAIL ${what}${got === undefined ? "" : `: ${JSON.stringify(got).slice(0, 400)}`}`); } };
const browser = await (engine === "chromium" ? engines.chromium.launch({ args: ["--mute-audio"] }) : engines[engine].launch());
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const at = `${w}: `, page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
  page.setDefaultTimeout(10000);
  await page.route((u) => u.origin !== base, (r) => (r.request().resourceType() === "document" ? r.fulfill({ contentType: "text/html", body: MAP }) : r.abort()));
  page.on("pageerror", (e) => check(`${at}no script error`, false, e.message));
  await page.addInitScript(WATCH);
  const load = async () => { await page.goto(`${base}/doc`); await page.waitForSelector(".ms-flow.se-can .se-edit"); await page.evaluate(() => { window.boardSource.redraws = 250; }); };
  const text = () => page.evaluate(() => window.boardSource.text());
  const button = (name, root = ".se-sheet") => page.locator(root).getByRole("button", { name, exact: true });
  const panel = (i) => page.locator(".fl-panel", { has: page.locator(`[data-step="${i}"]`) }).first();
  const show = (i) => panel(i).evaluate((el) => el.scrollIntoView({ block: "center" }));
  const open = async (i) => { await show(i); await panel(i).locator(".se-edit").click(); };
  const drawn = async (from) => { await page.waitForFunction((k) => window.boardDraws > k && document.querySelector(".ms-flow.se-can .se-edit"), from); await page.waitForTimeout(300); };
  const draws = () => page.evaluate(() => window.boardDraws);
  const inView = (i) => panel(i).evaluate((el) => { const r = el.getBoundingClientRect(), v = document.querySelector(".prose").getBoundingClientRect(), c = getComputedStyle(el); return { ok: r.top >= v.top - 1 && r.bottom <= v.bottom + 1 && c.visibility !== "hidden" && +c.opacity > 0.5, top: Math.round(r.top), bottom: Math.round(r.bottom), opacity: c.opacity }; });
  const type = async (words) => { await page.locator(".se-dark .ProseMirror").evaluate((e) => { e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); }); await page.keyboard.insertText(words); };

  // the map, after an edit to the words
  for (const keeps of [true, false]) {
    const how = keeps ? "" : ", in a browser that can't move a loaded frame";
    await load();
    if (!keeps) await page.evaluate(() => { delete Element.prototype.moveBefore; });
    await show(3);
    await page.waitForFunction(() => /^\{/.test(window.seen.at(-1)));
    await page.waitForTimeout(1200);
    const right = await page.evaluate(() => { window.seen = [window.seen.at(-1)]; return window.seen[0]; });
    const k = await draws();
    await open(3);
    await type(" And more.");
    await button("Done").click();
    await drawn(k);
    await page.waitForTimeout(2500);
    const got = await page.evaluate(() => ({ seen: window.seen, loads: window.loads }));
    if (keeps && await page.evaluate(() => !!Element.prototype.moveBefore)) {
      check(`${at}the map isn't loaded again for an edit to the words`, got.loads === 1, got.loads);
      check(`${at}and keeps the step's picture throughout`, got.seen.every((p) => p === right), got.seen);
    } else check(`${at}no other step's picture shows, and the step's own does at the end${how}`, got.seen.every((p) => p === right || p === "covered") && got.seen.at(-1) === right, got.seen);
    check(`${at}the edited box is still on screen${how}`, (await inView(3)).ok, await inView(3));
  }

  // the map's size, through a reorder the board draws in the middle of a frame
  await load();
  await show(1);
  await page.waitForFunction(() => /^\{/.test(window.seen.at(-1)));
  await page.waitForTimeout(800);
  await page.evaluate(() => { const s = window.boardSource, draw = s.redraw; window.sizes = [window.sizes.at(-1)]; s.redraw = (r) => requestAnimationFrame(() => draw(r)); });
  for (const move of ["Move step 2 up", "Move step 1 down", "Move step 3 up"]) {
    const from = await draws();
    await button("Manage steps", ".se-menu").click();
    await button(move, ".se-dialog").click();
    await button("Done", ".se-dialog").click();
    await drawn(from);
  }
  const sizes = await page.evaluate(() => window.sizes);
  check(`${at}the map keeps its size through three reorders`, sizes.length === 1 && sizes[0][0] > w * 0.9 && sizes[0][1] > h * 0.8, sizes);

  // a new step is on screen after Done
  for (const [from, start] of [
    ["a step", async () => { await open(1); await button("Add a step").click(); return 2; }],
    ["the list", async () => { await show(1); await page.locator(".se-dock").getByRole("button", { name: "Manage steps", exact: true }).click(); await button("Add a step", ".se-dialog").click(); return n; }],
    ["the story", async () => { await show(1); await page.locator(".se-dock").getByRole("button", { name: "Add a step", exact: true }).click(); return 2; }],
  ]) {
    await load();
    const k = await draws();
    let i = -1;
    try { i = await start(); } catch (e) { check(`${at}Add a step, from ${from}`, false, e.message.split("\n")[0]); continue; }
    check(`${at}a step added from ${from} opens as step ${i + 1}`, (await page.textContent(".se-n")) === `Step ${i + 1} of ${n + 1}`, await page.textContent(".se-n"));
    await page.locator(".se-light [contenteditable], .se-light .ProseMirror").first().focus();
    await page.keyboard.insertText("Show the whole city");
    await type("A new box of words.");
    await button("Done").click();
    await drawn(k);
    check(`${at}and is on screen after Done`, (await panel(i).textContent()).includes("A new box of words.") && (await inView(i)).ok, await inView(i));
  }
  // and by way of Manage steps, with the new step open
  await load();
  let k = await draws();
  await open(1);
  await button("Add a step").click();
  await type("A new box of words.");
  await button("Manage steps").click();
  await button("Done", ".se-dialog").click();
  await drawn(k);
  check(`${at}a new step is on screen after Manage steps, Done`, (await inView(2)).ok, await inView(2));

  // the two buttons
  await load();
  await show(1);
  const top = await page.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    return { names: [...document.querySelectorAll(".se-dock button")].filter((b) => b.getClientRects().length).map((b) => b.textContent), boxes: [...document.querySelectorAll(".se-dock button, .fl-exit")].filter((b) => b.getClientRects().length).map(box) };
  });
  const apart = top.boxes.every((a, i) => a[0] >= 0 && a[2] <= w && a[3] - a[1] >= 44 && top.boxes.every((b, j) => i === j || a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]));
  check(`${at}Add a step and Manage steps are on the story, clear of Skip to End`, top.names.join() === "Add a step,Manage steps" && top.boxes.length === 3 && apart && (new Set(top.boxes.map((b) => b[1])).size === 1 || top.boxes.reduce((s, b) => s + b[2] - b[0], 0) > w - 40), top);

  // timing
  const LINE = "Start a paragraph with [2], then [3], to make it a new box. Use [1.5] to bring one in sooner.";
  const line = () => page.evaluate(() => document.querySelector(".ms-flow").innerText.includes("Start a paragraph with"));
  check(`${at}no timing line while nothing is open`, !(await line()));
  await open(1);
  check(`${at}the timing line is there while a step is open`, (await page.locator(".se-timing").textContent().catch(() => "")) === LINE);
  const note = () => page.textContent(".se-note");
  check(`${at}no note on a step as it stands`, (await note()) === "", await note());
  await type("\n\n[3] One.\n\n[5] Two.\n\n[4] Three.");
  check(`${at}a marker out of order is noted`, (await note()) === "[4] is out of order", await note());
  await type("\n\n[5] Four. [5a]");
  check(`${at}so is one used twice, with a mistyped one`, (await note()) === "[5a] isn’t a marker. [4] is out of order. [5] is used twice", await note());

  check(`${at}the formatting menu is in the editor's own row`, await page.evaluate(() => { const m = document.querySelector(".se-slot .test-menu")?.getBoundingClientRect(), s = document.querySelector(".se-sheet").getBoundingClientRect(); return !!m && m.top >= s.top && m.bottom <= s.bottom && m.left >= s.left; }));

  // Edit on a box puts the cursor at that box's words, where it stays
  await load();
  await page.evaluate(() => { window.boardSource.ownSelection = true; });
  const firsts = await page.evaluate(() => [...document.querySelectorAll(".fl-panel")].map((p) => p.querySelector("p").textContent.trim().slice(0, 20)));
  for (const [j, words] of firsts.entries()) {
    await page.locator(".fl-panel").nth(j).evaluate((el, block) => el.scrollIntoView({ block }), w < 700 ? "end" : "center");
    await page.waitForTimeout(150);
    await page.locator(".fl-panel").nth(j).locator(".se-edit").click();
    await page.waitForTimeout(80);
    const here = await page.evaluate(() => { const s = getSelection(); return document.activeElement.closest(".se-dark") && s.focusNode.nodeType === 3 ? s.focusNode.data.slice(s.focusOffset, s.focusOffset + 20) : "not in the text"; });
    check(`${at}Edit on box ${j + 1} puts the cursor at its words, and it stays`, here === words, { here, words });
    await button("Done").click();
  }

  // the file changes on disk with a step open: tests/board-source.mjs does what the board was seen to do
  const FROM = "\n<MapStep state={{}}>\n\nFrom the file.\n\n</MapStep>", stepsOf = (t) => [...t.matchAll(/<MapStep[\s\S]*?<\/MapStep>/g)].map((m) => m[0]);
  const caret = (after) => page.evaluate((after) => { const f = document.querySelector(".se-dark .ProseMirror"), t = f.firstChild; f.focus(); getSelection().collapse(t, t.data.indexOf(after) + after.length); }, after);
  const state = () => page.evaluate(() => ({ n: document.querySelector(".ms-flow .se-n")?.textContent, open: !!document.querySelector(".ms-flow .se-sheet:not([hidden])"), text: document.querySelector(".ms-flow .se-dark .ProseMirror")?.textContent, focus: !!document.activeElement.closest(".ms-flow .se-dark"), lost: document.querySelector(".ms-flow .se-lost")?.innerText ?? "", copies: document.querySelectorAll(".se-held").length }));
  const PLACE = "more car-free life";
  for (const [name, change, step] of [
    ["in this step", (t) => t.replace("Some parts of San Francisco", "Some parts of our San Francisco"), 2],
    ["in another step", (t) => t.replace("Some neighborhoods", "SOME neighborhoods"), 2],
    ["that adds a step before it", (t) => t.replace("</MapStep>", () => `</MapStep>${FROM}`), 3],
    ["that moves it", (t) => { const [one, two] = stepsOf(t); return t.replace(one, () => "@1").replace(two, () => one).replace("@1", () => two); }, 1],
  ]) {
    await load();
    await open(1);
    await caret(PLACE);
    await page.keyboard.insertText(" MINE");
    await page.waitForTimeout(600);
    const next = change(await text()), done = page.evaluate((t) => window.boardSource.disk(t, 600), next);
    await page.waitForTimeout(100);
    const between = await page.evaluate(() => ({ copy: !!document.querySelector(".se-held .se-sheet"), focus: !!document.activeElement.closest(".se-held .se-dark") }));
    await page.keyboard.insertText(" typed between");
    await done;
    await page.waitForTimeout(200);
    await page.keyboard.insertText(" and after");
    const s = await state(), all = await text();
    check(`${at}a change on disk ${name}: the editor stays on the screen, taking what is typed`, between.copy && between.focus, between);
    check(`${at}a change on disk ${name}: the step opens again, the cursor where it was, nothing said to be lost`, s.open && s.n === `Step ${step} of ${stepsOf(next).length}` && s.focus && !s.lost && !s.copies, s);
    check(`${at}a change on disk ${name}: every word is in the text, in place, and only those`, all === next.replace("life MINE", "life MINE typed between and after"), all.slice(all.indexOf(PLACE), all.indexOf(PLACE) + 80));
    await button("Done").click();
  }
  // words not in the file when it changed
  await load();
  await open(1);
  const before = await text();
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.boardSource.isSaved = false; });
  await caret(PLACE);
  await page.keyboard.insertText(" UNSAVED");
  await page.evaluate((t) => window.boardSource.disk(t.replace("Some neighborhoods", "SOME neighborhoods")), before);
  await page.waitForTimeout(200);
  check(`${at}words not saved yet go back in when only another step changed`, (await text()) === before.replace("Some neighborhoods", "SOME neighborhoods").replace(PLACE, `${PLACE} UNSAVED`), await state());
  await load();
  await open(1);
  await page.evaluate(() => { const s = window.boardSource, t = s.text(), at = t.indexOf("\n\n</MapStep>", t.indexOf("Some parts of San")); s.edit([{ from: at, to: at, insert: "\n\nMy own words." }]); });
  await page.waitForTimeout(600);
  await page.evaluate((t) => window.boardSource.disk(t.replace("Some parts of San Francisco", "Some parts of our San Francisco")), before);
  await page.waitForTimeout(200);
  const over = before.replace("Some parts of San Francisco", "Some parts of our San Francisco"), gone = await state();
  check(`${at}words another change took out are shown, and the change stands`, gone.open && /changed on disk/.test(gone.lost) && gone.lost.includes("My own words.") && (await text()) === over, gone);
  await button("Add them at the end").click();
  check(`${at}and go in at the end when asked`, stepsOf(await text())[1].includes("\n\nMy own words.\n\n</MapStep>") && (await text()).includes("our San Francisco") && !(await state()).lost, stepsOf(await text())[1].slice(-120));
  // the step deleted
  await load();
  await open(1);
  await caret(PLACE);
  await page.keyboard.insertText(" MINE");
  await page.waitForTimeout(600);
  const mine = stepsOf(await text())[1], without = (await text()).replace(`${mine}\n`, "");
  await page.evaluate((t) => { window.d = window.boardSource.disk(t, 500); }, without);
  await page.waitForTimeout(100);
  await page.keyboard.insertText(" typed between");
  await page.evaluate(() => window.d);
  await page.waitForTimeout(200);
  const lost = await state();
  check(`${at}a step deleted on disk: its words stay on the screen, and nothing is written`, lost.open && /deleted/.test(lost.lost) && lost.lost.includes("life MINE typed between") && (await text()) === without, lost);
  await button("Put the step back").click();
  const put = await state();
  check(`${at}and it can be put back`, put.n === `Step 2 of ${n}` && stepsOf(await text())[1] === mine.replace("life MINE", "life MINE typed between") && !put.lost, put);
  await button("Done").click();

  // its words are still there however often the story is drawn while they show
  for (const again of ["another change on disk", "an undo elsewhere in the story"]) {
    await load();
    await open(1);
    await caret(PLACE);
    await page.keyboard.insertText(" MINE");
    await page.waitForTimeout(600);
    const less = (await text()).replace(`${stepsOf(await text())[1]}\n`, "");
    await page.evaluate((t) => { window.d = window.boardSource.disk(t, 500); }, less);
    await page.waitForTimeout(100);
    await page.keyboard.insertText(" typed between");
    await page.evaluate(() => window.d);
    await page.waitForTimeout(200);
    if (again.startsWith("an undo")) { await page.locator(".ms-flow .se-lost .se-btn").first().focus(); await page.keyboard.press("ControlOrMeta+z"); await page.waitForTimeout(1500); }
    else { await page.evaluate((t) => window.boardSource.disk(t.replace("Some neighborhoods", "SOME neighborhoods"), 200), less); await page.waitForTimeout(300); }
    const still = await state();
    check(`${at}a deleted step's words are still there after ${again}`, still.open && still.lost.includes("life MINE typed between"), still);
  }
  // words with no place left go in as the characters they are, each from its own box
  await load();
  await open(1);
  await page.locator(".se-first").focus();
  await page.keyboard.insertText("Zoom in");
  await page.waitForTimeout(600);
  const both = await text();
  await page.evaluate((t) => { window.d = window.boardSource.disk(t, 500); }, both.replace(/Some parts of San[^\n]*/, "All new here from the file.").replace("Zoom in", "Entirely other"));
  await page.waitForTimeout(100);
  await page.evaluate(() => { const f = document.querySelector(".se-held .se-light [contenteditable]"); f.focus(); getSelection().selectAllChildren(f); getSelection().collapseToEnd(); });
  await page.keyboard.insertText(" SHOWN");
  await page.evaluate(() => { const f = document.querySelector(".se-held .se-dark [contenteditable]"); f.focus(); getSelection().setBaseAndExtent(f.firstChild, 5, f.firstChild, 5); });
  await page.keyboard.insertText("5 < 6 {x} ");
  await page.evaluate(() => window.d);
  await page.waitForTimeout(200);
  await button("Add them at the end").click();
  const [, put2] = stepsOf(await text()), shown = put2.slice(put2.indexOf("{/*"), put2.indexOf("*/}"));
  check(`${at}words added at the end are source text, and a description's stay in the description`, put2.includes("5 &lt; 6 &#123;x&#125;") && !put2.includes("5 < 6") && shown.includes("SHOWN") && !put2.slice(put2.indexOf("*/}")).includes("SHOWN"), put2);
  // a draft description somebody else rewrote is still a draft
  for (const kept of [true, false]) {
    await load();
    const draft = before.replace(stepsOf(before)[1], (t) => t.replace(/\}\}>/, () => "}}>\n\n{/* show 000000 draft\n1. A first draft.\n*/}"));
    await page.evaluate((t) => window.boardSource.disk(t, 50), draft);
    await page.waitForTimeout(200);
    await open(1);
    await page.evaluate(([t, kept]) => (kept ? window.boardSource.follow(t) : window.boardSource.disk(t, 50)), [draft.replace("A first draft.", "Another draft."), kept]);
    await page.waitForTimeout(200);
    await button("Done").click();
    check(`${at}a draft description rewritten on disk is still a draft after Done${kept ? "" : ", the story drawn again"}`, stepsOf(await text())[1].includes("show 000000 draft\n1. Another draft."), stepsOf(await text())[1].slice(0, 200));
  }

  // the cursor goes back to its exact place: every paragraph, start, middle and end, with one added and one taken away
  // above it, beside a marker, in an empty paragraph and with words selected, in both boxes
  const BOX = `<MapStep state={{}}>\n\n{/* show 000000\n1. Zoom in here.\n2. Then show the lines.\n*/}\n\nAlpha one two.\n\n[2] Beta three.\n\nGamma four.\n\n[3] Delta end.\n\n</MapStep>`, ABOVE = "Put in from disk.";
  const start = async () => {
    await load();
    await page.evaluate(() => { window.boardSource.paragraphs = true; });
    await page.evaluate((t) => window.boardSource.disk(t, 50), before.replace(stepsOf(before)[1], () => BOX));
    await page.waitForTimeout(200);
    await open(1);
  };
  const place = (o) => page.evaluate(({ box, line, from, to }) => {
    const f = [...document.querySelectorAll(".ms-flow .se-light .ProseMirror, .ms-flow .se-dark .ProseMirror")].at(box), t = f.children[line].firstChild, at = (n) => (n === "end" ? t.length : n);
    f.focus();
    getSelection().setBaseAndExtent(t, at(from), t, at(to ?? from));
  }, o);
  const where = () => page.evaluate(() => {
    const s = getSelection(), f = document.activeElement.closest(".ms-flow .ProseMirror");
    if (!f) return "nowhere";
    const p = [...f.children].find((x) => x.contains(s.focusNode)), at = (n, o) => { const r = document.createRange(); r.setStart(p, 0); r.setEnd(n, o); return r.toString().length; };
    return `${f.closest(".se-dark") ? "text" : "show"}: ${p?.textContent} @${at(s.anchorNode, s.anchorOffset)}-${at(s.focusNode, s.focusOffset)}`;
  });
  const above = (t) => (t.includes(ABOVE) ? t.replace(`${ABOVE}\n\n`, "") : t.replace("*/}\n\nAlpha", `*/}\n\n${ABOVE}\n\nAlpha`)), OTHER = (t) => t.replace(/Some neighborhoods|SOME neighborhoods/, (w) => (w[1] === "o" ? "SOME neighborhoods" : "Some neighborhoods"));
  let kept = false;   // whether the board keeps the story on the screen through the change, or draws it again
  const moved = async (change) => { await page.waitForTimeout(30); const next = change(await text()); await page.evaluate(([t, kept]) => (kept ? window.boardSource.follow(t) : window.boardSource.disk(t, 60)), [next, kept]); await page.waitForTimeout(60); };
  const stopped = () => page.evaluate(() => [...document.querySelectorAll(".ms-flow .test-status")].map((e) => e.textContent).join(""));
  for (kept of [true, false]) {
  const how = kept ? ", the story kept" : ", the story drawn again", draws0 = (await start(), await draws());
  for (const [kind, change] of [["another step changed", OTHER], ["a paragraph added above", above], ["a paragraph taken away above", above]]) for (let line = 0; line < 4; line++) for (const [name, from, to] of [["start", 0], ["just after a marker", 3], ["middle", 6], ["end", "end"], ["words selected", 4, 8], ["words selected backwards", "end", 5]]) {
    if (kind.includes("away")) await moved(above);
    await place({ box: -1, line: line + (kind.includes("away") ? 1 : 0), from, to });
    const was = await where();
    await moved(change);
    check(`${at}paragraph ${line + 1}, ${name}, ${kind}: the cursor is where it was${how}`, (await where()) === was && !(await stopped()), { was, now: await where() });
    if (kind.includes("added")) await moved(above);   // back to how it was
  }
  for (const [box, name] of [[0, "the first description"], [1, "the second"]]) for (const from of [0, 5, "end"]) {
    await place({ box, line: 0, from });
    const was = await where();
    await moved(OTHER);
    check(`${at}${name} at ${from}: the cursor is where it was${how}`, (await where()) === was && !(await stopped()), { was, now: await where() });
  }
  await place({ box: 1, line: 0, from: "end" });
  await moved((t) => t.replace("1. Zoom in here.\n2. Then", "1. New from disk.\n2. Zoom in here.\n3. Then"));
  check(`${at}with a description added above it, the cursor is still in its own${how}`, (await where()) === "show: Then show the lines. @20-20", await where());
  check(`${at}the board drew the story again only where it was meant to`, kept === ((await draws()) === draws0), [kept, draws0, await draws()]);
  }
  // typed between, and after: at the end of a paragraph before a marker
  for (const line of [0, 1, 2]) {
    await start();
    await place({ box: -1, line, from: "end" });
    const next = above(await text()), d = page.evaluate((t) => window.boardSource.disk(t, 500), next);
    await page.waitForTimeout(100);
    await page.keyboard.insertText(" LATER");
    await d;
    await page.waitForTimeout(150);
    await page.keyboard.insertText(" and after");
    const own = ["Alpha one two.", "[2] Beta three.", "Gamma four."][line];
    check(`${at}typed at the end of paragraph ${line + 1} during the change and after: it goes there, before no marker`, (await text()) === next.replace(own, `${own} LATER and after`), stepsOf(await text())[1]);
  }
  for (const typed of ["", " and here"]) {   // an empty paragraph, which the file doesn't keep
    await start();
    await place({ box: -1, line: 0, from: "end" });
    await page.keyboard.press("Enter");
    const next = OTHER(await text()), d = page.evaluate((t) => window.boardSource.disk(t, 400), next);
    await page.waitForTimeout(100);
    if (typed) await page.keyboard.insertText("During");
    await d;
    await page.waitForTimeout(150);
    await page.keyboard.insertText(typed || "After.");
    check(`${at}in an empty paragraph${typed ? ", typed during the change" : ""}: the words are a paragraph of their own there`, (await text()) === next.replace("Alpha one two.", `Alpha one two.\n\n${typed ? "During and here" : "After."}`), stepsOf(await text())[1]);
  }
  // a space just typed: the next word follows it, whatever the file did to its paragraph, and with Copy pressed since
  for (const kept of [true, false]) {
    await start();
    await place({ box: -1, line: 0, from: "end" });
    await page.keyboard.insertText(" one ");
    await page.waitForTimeout(30);
    const next = (await text()).replace("Alpha one two.", "Alpha from disk, one two.");
    await page.evaluate(([t, kept]) => (kept ? window.boardSource.follow(t) : window.boardSource.disk(t, 60)), [next, kept]);
    await page.waitForTimeout(80);
    await page.keyboard.insertText("END");
    check(`${at}a space typed just before its paragraph changed${kept ? "" : ", the story drawn again"}: the next word comes after it`, (await text()).includes("Alpha from disk, one two. one END"), stepsOf(await text())[1]);
  }
  for (const copied of [false, true]) {
    await start();
    await place({ box: -1, line: 0, from: "end" });
    await page.keyboard.insertText(" one ");
    await page.waitForTimeout(30);
    const d = page.evaluate((t) => window.boardSource.disk(t, 500), await text());
    await page.waitForTimeout(100);
    await page.keyboard.insertText("AFTER ");
    await page.waitForTimeout(50);
    if (copied) await page.evaluate(() => { const b = document.createElement("button"); document.querySelector(".se-held").append(b); b.focus(); });   // the focus leaves the words, as when Copy is pressed
    await d;
    await page.waitForTimeout(150);
    await page.keyboard.insertText("END");
    check(`${at}a space typed while there was no story${copied ? ", and Copy pressed" : ""}: the next word comes after it`, (await text()).includes("Alpha one two. one AFTER END\n"), stepsOf(await text())[1]);
  }
  await start();   // its own paragraph is gone
  await place({ box: -1, line: 2, from: 5 });
  await moved((t) => t.replace("Gamma four.\n\n", ""));
  check(`${at}its paragraph taken out: the cursor is at the end of the one before, and it says so`, (await where()) === "text: [2] Beta three. @15-15" && /Check where it is/.test(await page.textContent(".ms-flow .se-why")), [await where(), await page.textContent(".ms-flow .se-why")]);

  // the last keys, which the file didn't have when it changed: put back where nothing is in their way, and else offered
  for (const [name, change, back] of [["another step changed", OTHER, true], ["their own paragraph changed too", (t) => t.replace("Gamma four.", "Gamma from disk, all new words."), false]]) {
    await start();
    await page.waitForTimeout(600);
    const file = await text();
    await page.evaluate(() => { window.boardSource.isSaved = false; });
    await place({ box: -1, line: 2, from: "end" });
    await page.keyboard.insertText(" KEYS");
    await page.waitForTimeout(30);
    await page.evaluate((t) => window.boardSource.follow(t), change(file));
    await page.waitForTimeout(60);
    const s = await state(), now = await text();
    check(`${at}keys the file didn't have yet, ${name}: ${back ? "back in their place" : "on the screen to copy or add"}, said once`, !(await stopped()) && s.open && (back ? now === change(file).replace("Gamma four.", "Gamma four. KEYS") && !s.lost : now === change(file) && s.lost.includes("Gamma four. KEYS") && /Copy[^]*Add them at the end/.test(s.lost)), { ...s, stopped: await stopped() });
    await page.keyboard.insertText("!");
    if (back) check(`${at}and typing goes on after them`, (await text()).includes("Gamma four. KEYS!"), stepsOf(await text())[1]);
  }

  // no story to go back to: after 15 seconds it says what to do, and Copy has every word; once the file is mended, the step is back, all on the screen
  await start();
  await place({ box: -1, line: 1, from: "end" });
  const whole = await text(), mend = page.evaluate((t) => window.boardSource.disk(t, 17500), whole);
  await page.waitForTimeout(300);
  await page.keyboard.insertText(" EARLY");
  await page.waitForSelector(".se-held .se-lost", { timeout: 17000 });
  const told = await page.evaluate(() => document.querySelector(".se-held").innerText);
  check(`${at}no story after 15 seconds: it says what to do, and no longer that the step is opening`, /ask for the file to be fixed/.test(told) && /your step comes back/.test(told) && !/Opening this step/.test(told) && /Not being saved/.test(told) && told.includes("Beta three. EARLY"), told);
  const copyShows = () => page.evaluate(() => { const b = [...document.querySelectorAll(".se-held button")].find((x) => x.textContent === "Copy"), r = b.getBoundingClientRect(); return r.height >= 44 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; });
  check(`${at}and Copy is in view`, await copyShows());
  await page.keyboard.insertText(" LATE");
  check(`${at}and still in view after more typing`, await copyShows());
  await page.evaluate(() => { document.querySelector(".se-held .se-sheet").scrollTop = 1e6; });
  check(`${at}and wherever the words are scrolled to`, await copyShows());
  await page.evaluate(() => { window.copied = ""; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.copied = t; } } }); });
  await page.locator(".se-held").getByRole("button", { name: "Copy", exact: true }).evaluate((b) => b.click());
  check(`${at}and Copy has what was typed after the message too`, (await page.evaluate(() => window.copied)).includes("Beta three. EARLY LATE") && (await page.textContent(".se-held .se-own")).includes("EARLY LATE"), await page.evaluate(() => window.copied));
  await page.evaluate(() => { document.querySelector(".prose").scrollTop = 1e6; });
  await mend;
  await page.waitForTimeout(700);
  const back = await page.evaluate(() => { const r = document.querySelector(".ms-flow .se-sheet").getBoundingClientRect(), v = document.querySelector(".prose").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vtop: v.top, vbottom: v.bottom, open: r.height > 0, held: document.querySelectorAll(".se-held").length }; });
  check(`${at}once the file is mended the step is back, all of it on the screen`, back.open && !back.held && back.top >= back.vtop - 1 && back.bottom <= back.vbottom + 1 && (await text()) === whole.replace("Beta three.", "Beta three. EARLY LATE"), back);
  await button("Done").click();

  // on a phone, a step opened from a box starts at that box's words, and any other way at the top with some words in view
  if (w < 700) {
    const at0 = () => page.evaluate(() => {
      const sheet = document.querySelector(".se-sheet"), s = sheet.getBoundingClientRect(), bar = sheet.querySelector(".se-bar").getBoundingClientRect(), foot = sheet.querySelector(".se-slot").getBoundingClientRect(), d = sheet.querySelector(".se-dark").getBoundingClientRect(), sel = getSelection(), r = document.createRange();
      const top = bar.bottom, end = Math.min(s.bottom, foot.top > bar.bottom + 60 ? foot.top : s.bottom);
      let line = null, words = "";
      if (sel.rangeCount && document.activeElement.closest(".se-dark")) { r.setStart(sel.anchorNode, sel.anchorOffset); r.setEnd(sel.anchorNode, Math.min(sel.anchorNode.length, sel.anchorOffset + 20)); words = r.toString(); const b = r.getBoundingClientRect(); line = [b.top, b.bottom]; }
      return { top, end, line, words, scroll: sheet.scrollTop, shown: Math.round(Math.min(end, d.bottom) - Math.max(top, d.top)) };
    });
    await load();
    await open(1);
    await page.locator(".se-first").focus();
    await page.keyboard.insertText("Zoom in");
    const k2 = await draws();
    await button("Done").click();
    await drawn(k2);
    const all = await page.evaluate(() => [...document.querySelectorAll(".fl-panel")].map((p) => p.querySelector("p").textContent.trim().slice(0, 20)));
    for (const [j, words] of all.entries()) {
      await page.locator(".fl-panel").nth(j).evaluate((el) => el.scrollIntoView({ block: "end" }));
      await page.waitForTimeout(150);
      await page.locator(".fl-panel").nth(j).locator(".se-edit").click();
      const s = await at0();
      check(`${at}Edit on box ${j + 1} opens at its words, the cursor in them`, s.words === words && s.line[0] >= s.top && s.line[1] <= s.end && s.shown >= 100, { ...s, want: words });
      await button("Done").click();
    }
    for (const items of [1, 2, 4]) {
      await button("Manage steps", ".se-menu").click();
      await button("Edit step 2", ".se-dialog").click();
      const s = await at0();
      check(`${at}opened from the list with ${items} to show, part of the text box is in view`, s.shown >= 40 && (items > 2 || s.scroll === 0), s);
      const k3 = await draws();
      for (let i = items; i < items * 2 && items < 4; i++) { await button("Add another").click(); await page.keyboard.insertText(`Thing ${i}`); }
      await button("Done").click();
      if (items < 4) await drawn(k3);
    }
    await load();
    await open(1);
  }

  // on a phone, the lower half
  if (w < 700) {
    for (let i = 0; i < 3; i++) { if (i) await button("Add another").click(); else await page.locator(".se-first").focus(); await page.keyboard.insertText(`Show thing ${i + 1}`); }
    const s = await page.evaluate(() => { const e = document.querySelector(".se-sheet"), r = e.getBoundingClientRect(), v = document.querySelector(".prose").getBoundingClientRect(); e.scrollTop = 1e6; const bar = e.querySelector(".se-bar").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vtop: v.top, vbottom: v.bottom, scrolls: e.scrollTop > 0, bar: bar.top >= r.top && bar.bottom <= r.bottom }; });
    const high = s.vbottom - s.vtop, share = (s.bottom - s.top) / high;
    check(`${at}the editor is docked at the foot, about half the screen, and scrolls inside with its bar in view`, s.bottom <= s.vbottom + 1 && s.vbottom - s.bottom <= 80 && share > 0.4 && share < 0.58 && s.scrolls && s.bar, { ...s, share });
  }

  // every box's own step, once the width has changed and changed back
  await load();
  for (const [w2, h2] of [w > 700 ? [390, 844] : [1366, 768], [w, h]]) {
    await page.setViewportSize({ width: w2, height: h2 });
    await page.waitForFunction((phone) => { const b = document.querySelector(".ms-flow"); return b.classList.contains("fl-narrow") === phone && Math.abs(b.offsetWidth - document.querySelector(".prose").clientWidth) < 2; }, w2 < 700);
    await page.waitForTimeout(300);
    const boxes = await page.evaluate(() => [...document.querySelectorAll(".fl-panel")].map((p) => ({ step: +p.querySelector("[data-step]").dataset.step, words: p.querySelector("p").textContent.trim().slice(0, 25) })));
    for (const [j, b] of boxes.entries()) {
      await page.locator(".fl-panel").nth(j).evaluate((el, block) => el.scrollIntoView({ block }), w2 < 700 ? "end" : "center");   // on a phone a box fades from the middle up
      // where a finger or a mouse lands, not whichever element the test means
      await page.waitForFunction((j) => { const e = document.querySelectorAll(".fl-panel")[j].querySelector(".se-edit"), r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; }, j, { timeout: 3000 }).catch(() => {});
      const spot = await page.locator(".fl-panel").nth(j).locator(".se-edit").boundingBox();
      await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
      const got = await page.evaluate(() => ({ n: document.querySelector(".se-n")?.textContent, words: document.querySelector(".se-dark .ProseMirror")?.textContent }));
      check(`${at}at ${w2} wide after a change, box ${j + 1} opens step ${b.step + 1}`, got.n === `Step ${b.step + 1} of ${n}` && got.words.replace(/[*_\\]|\]\([^)]*\)|\[(?!\d)/g, "").includes(b.words.slice(0, 15)), { ...got, b });
      if (got.n) await button("Done").click();
    }
  }
  await page.close();
}
await browser.close();
server.close();
console.log(bad ? `board-story-editor-redraw-browser-test: ${bad} of ${checks} checks failed` : `board-story-editor-redraw-browser-test: ok (${checks} checks)`);
process.exit(bad ? 1 : 0);
