// Editing a story in place on the board, in a real browser: <MapStory> handed its own text, with a stand-in for the
// board's rich text field (tests/board-source.mjs) in a stand-in board doc (tests/board-flow-story.mjs).
//
// For every step of every Part 1 story, at 1366 by 768 and 390 by 844: Edit opens the whole step with the cursor in
// "Text to show", and Undo and Done on screen; opening writes nothing; a word typed in the text is the
// only change; Undo takes it out exactly; Done closes it. Then once at each width: a description made on its first
// letter and gone when emptied; a step added, left blank and gone; steps moved, deleted and undone; somebody else's
// change around the open step; the board's own Edit button; a page that may only read has no Edit; nothing is wider than
// the screen; and every button is at least 44 pixels tall.
//
// Run: node tests/board-story-editor-browser-test.mjs. Needs Playwright's Chromium; makes no request off this machine.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { storyBlocks, boardHost } from "./board-flow-story.mjs";

const PART1 = "content/transportation/safer-streets-whitepaper/part-1", COMPONENTS = path.join(SITE, PART1, "../components");
const docs = [];
for (const f of fs.readdirSync(path.join(SITE, PART1)).filter((n) => n.endsWith(".mdx"))) {
  const maps = [...new Set([...fs.readFileSync(path.join(SITE, PART1, f), "utf8").matchAll(/^<MapStory map="([^"]+)">/gm)].map((m) => m[1]))];
  for (const map of maps) storyBlocks(`${PART1}/${f}`, map).forEach((block, k) => docs.push({ name: `${f} ${map} ${k + 1}`, block, html: boardHost(map, block, "/board-source.mjs") }));
}
// The last is a story of its own, for what is done once: its words are named below, and a writer may change the pages.
for (const block of storyBlocks("tests/fixtures/story-editor-story.mdx", "convenience")) docs.push({ name: "fixture", block, html: boardHost("convenience", block, "/board-source.mjs") });
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname, send = (body, t) => { res.writeHead(200, { "content-type": `${t}; charset=utf-8` }); res.end(body); };
  const doc = /^\/doc\/(\d+)$/.exec(u), c = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (doc) return send(docs[doc[1]].html, "text/html");
  if (c && fs.existsSync(path.join(COMPONENTS, c[1]))) return send(fs.readFileSync(path.join(COMPONENTS, c[1])), "text/javascript");
  if (u === "/board-source.mjs") return send(fs.readFileSync(path.join(SITE, "tests/board-source.mjs")), "text/javascript");
  res.writeHead(404); res.end();
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

let bad = 0, checks = 0;
const check = (what, ok, got) => { checks++; if (!ok) { bad++; console.log(`FAIL ${what}${got === undefined ? "" : `: ${JSON.stringify(got).slice(0, 300)}`}`); } };
const browser = await chromium.launch({ args: ["--mute-audio"] });
let steps = 0;
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
  page.setDefaultTimeout(10000);
  await page.route((u) => u.origin !== base, (r) => r.abort());
  page.on("pageerror", (e) => check(`${w}: no script error`, false, e.message));
  const text = () => page.evaluate(() => window.boardSource.text());
  const button = (name, root = ".se-sheet") => page.locator(root).getByRole("button", { name, exact: true });
  const open = async (i) => {
    await page.locator(".fl-panel", { has: page.locator(`[data-step="${i}"]`) }).first().evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.locator(".fl-panel", { has: page.locator(`[data-step="${i}"]`) }).first().getByRole("button").click();
  };
  const load = async (k) => { await page.goto(`${base}/doc/${k}`); await page.waitForSelector(".ms-flow.se-can .se-edit"); };

  for (const [k, d] of docs.slice(0, -1).entries()) {
    await load(k);
    const was = await text();
    for (let i = 0; i < d.block.steps.length; i++) {
      const at = `${w} ${d.name} step ${i + 1}`;
      if (!(await page.locator(`.fl-panel [data-step="${i}"]`).count())) continue;   // no words, so no box: Manage steps opens it
      if (w > 700) steps++;
      await open(i);
      const seen = await page.evaluate(() => {
        const box = (e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom, r.left, r.right]; }, bar = box(document.querySelector(".se-sheet .se-bar")), label = box(document.querySelector(".se-shows .se-label"));
        return { n: document.querySelector(".se-n").textContent, focus: document.activeElement.className, label: label[0] >= bar[1] - 1 && label[1] < innerHeight, bar: bar[0] >= 80 && bar[1] < innerHeight && bar[2] >= 0 && bar[3] <= innerWidth, wide: document.documentElement.scrollWidth <= innerWidth,
          low: [...document.querySelectorAll(".se-sheet button:not(.se-x)")].filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent), text: document.querySelector(".se-dark .ProseMirror")?.textContent };
      });
      check(`${at}: opens as step ${i + 1}, the bar in view, the cursor in the text`, seen.n === `Step ${i + 1} of ${d.block.steps.length}` && seen.focus === "ProseMirror" && seen.bar && seen.wide && !seen.low.length, seen);
      check(`${at}: the title isn't in the text`, !!seen.text && !/^\*\*[^*]+\*\*\n/.test(seen.text), seen.text);
      check(`${at}: opening writes nothing`, (await text()) === was);
      const word = await page.evaluate(() => {
        const n = document.querySelector(".se-dark .ProseMirror").firstChild, all = [...n.data.matchAll(/[A-Za-z]{4,}/g)], m = all[all.length >> 1], r = document.createRange();
        document.querySelector(".se-dark .ProseMirror").focus();
        r.setStart(n, m.index + 2); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r);
        return m.index + 2;
      });
      await page.keyboard.insertText("zz");
      const now = await text(), from = was.indexOf(seen.text) + word;
      check(`${at}: only the word changes`, now === was.slice(0, from) + "zz" + was.slice(from));
      await button("Undo").click();
      check(`${at}: Undo is exact`, (await text()) === was);
      check(`${at}: Undo leaves the cursor in the text`, await page.evaluate(() => !!document.activeElement.closest(".se-dark")));
      await button("Done").click();
      check(`${at}: Done closes it and says so to the board`, await page.evaluate(() => document.querySelector(".se-sheet").hidden && window.boardSource.editing.at(-1) === false));
      check(`${at}: and writes nothing`, (await text()) === was);
    }
  }

  const k = docs.length - 1, n = docs[k].block.steps.length, at = `${w}: `;
  await load(k);
  const was = await text(), count = async () => (await text()).match(/<MapStep\b/g).length;
  // a description
  await open(1);
  await page.locator(".se-first").focus();
  await page.keyboard.insertText("Z");
  check(`${at}the first letter makes the description, the cursor still in it`, (await text()).includes("{/* show 000000\n1. Z\n*/}") && await page.evaluate(() => !!document.activeElement.closest(".se-light")), (await text()).slice(0, 400));
  await page.keyboard.insertText("oom in");
  check(`${at}and the next letters follow it`, (await text()).includes("\n1. Zoom in\n*/}"));
  check(`${at}it says no visual was made`, (await page.textContent(".se-chip")) === "Visual not made yet");
  await button("Add another").click();
  await page.keyboard.insertText("Then out");
  check(`${at}a second item`, (await text()).includes("\n1. Zoom in\n2. Then out\n*/}"));
  await button("Delete what to show 1").click();
  check(`${at}deleting the first numbers the other again`, (await text()).includes("show 000000\n1. Then out\n*/}"));
  for (let i = 0; i < 20 && (await text()) !== was; i++) await button("Undo").click();
  check(`${at}Undo goes back to no description, and an empty field`, (await text()) === was && await page.locator(".se-first").isVisible());
  await page.locator(".se-first").focus();
  await page.keyboard.insertText("Z");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  check(`${at}Escape closes, and an emptied description isn't left behind`, (await text()) === was && await page.evaluate(() => document.querySelector(".se-sheet").hidden));
  // a marker that isn't one
  await open(1);
  await page.locator(".se-dark .ProseMirror").evaluate((e) => { e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); });
  await page.keyboard.insertText(" [1a] more");
  check(`${at}a mistyped marker is called out to the writer`, (await page.textContent(".se-note")) === "[1a] isn’t a marker", await page.textContent(".se-note"));
  await button("Undo").click();
  // somebody else's change ahead of the step
  await page.evaluate(() => { const s = window.boardSource, at = s.text().indexOf("<MapStep"); s.elsewhere([{ from: at, to: at, insert: "<MapStep state={{}}>\n\nTheirs.\n\n</MapStep>\n" }]); });
  await page.waitForFunction((m) => document.querySelector(".se-n").textContent === `Step 3 of ${m}`, n + 1);
  await page.locator(".se-dark .ProseMirror").evaluate((e) => { e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); });
  await page.keyboard.insertText("!");
  check(`${at}the open step stays the same one when a step is added ahead of it`, (await text()) === was.replace("<MapStep", () => "<MapStep state={{}}>\n\nTheirs.\n\n</MapStep>\n<MapStep").replace("competitive alternative.\n\n</MapStep>", "competitive alternative.!\n\n</MapStep>"));
  // steps
  await load(k);
  await open(0);
  await button("Add a step").click();
  check(`${at}Add a step opens a new one after this`, (await page.textContent(".se-n")) === `Step 2 of ${n + 1}` && await page.evaluate((phone) => !!document.activeElement.closest(phone ? ".se-light" : ".se-dark"), w < 700));
  await button("Done").click();
  check(`${at}left blank, it goes`, (await text()) === was);
  await button("Manage steps", ".se-menu").click();
  const list = page.locator(".se-list > li");
  check(`${at}Manage steps lists them all, on screen`, (await list.count()) === n && await page.evaluate(() => { const r = document.querySelector(".se-dialog").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
  const second = await list.nth(1).locator("span").textContent();
  await button("Move step 2 up", ".se-dialog").click();
  check(`${at}a step moves, and its button keeps the keyboard`, (await list.nth(0).locator("span").textContent()) === second && await page.evaluate(() => document.activeElement.closest("li") === document.querySelector(".se-list > li")));
  await button("Delete step 3", ".se-dialog").click();
  check(`${at}a step is deleted`, (await count()) === n - 1);
  for (let i = 0; i < 10 && (await text()) !== was; i++) await button("Undo", ".se-dialog").click();
  check(`${at}Undo puts them back exactly`, (await text()) === was && (await list.count()) === n);
  await button("Done", ".se-dialog").click();
  // the board's own button, and a reader
  await page.evaluate(() => window.boardSource.tapEdit(true));
  check(`${at}the board's Edit opens a step`, await page.locator(".se-sheet").isVisible());
  await page.evaluate(() => window.boardSource.tapEdit(false));
  check(`${at}and its Done closes it`, !(await page.locator(".se-sheet").isVisible()));
  await page.evaluate(() => { window.boardSource.writes = false; });
  await page.waitForFunction(() => !document.querySelector(".ms-flow").classList.contains("se-can"));
  check(`${at}a page that may only read has no Edit`, !(await page.locator(".se-edit").first().isVisible()) && !(await page.locator(".se-menu").isVisible()));
  await page.close();
}
await browser.close();
server.close();
check("every Part 1 step was opened", steps >= 35, steps);
console.log(bad ? `board-story-editor-browser-test: ${bad} of ${checks} checks failed` : `board-story-editor-browser-test: ok (${steps} steps, ${checks} checks)`);
process.exit(bad ? 1 : 0);
