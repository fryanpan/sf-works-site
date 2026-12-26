// A step's visual in the board's story editor, in a real browser, on a stand-in board doc (tests/board-flow-story.mjs)
// with a stand-in map that answers for its picture. tests/board-story-editor-browser-test.mjs has the rest of the editor.
//
// At 1366 by 768 and 390 by 844: asking for a visual writes only the ask, and says it is waiting; the answer, when it
// comes, shows with the step still open and the cursor where it was; what the map can't do is on the card, with why; a
// draft is kept with one tap; Manage steps has each step's picture and says which visuals need something, from one map
// loaded once, and is words alone where the map gives no picture. And a story that is taken down and never drawn again
// leaves no map over the page and nothing listening, and Manage steps doesn't open again once the page was left.
//
// Run: node tests/board-story-visuals-browser-test.mjs [shots folder]. Needs Playwright's Chromium; makes no request off
// this machine.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { hashDescription } from "../src/story-descriptions.mjs";
import { storyBlocks, boardHost } from "./board-flow-story.mjs";

const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components"), SHOTS = process.argv[2];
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

// The map: it draws each state as a colour of its own, and gives that colour as its picture where it knows how to.
const map = (answers) => `<!doctype html><body><script>
let n = 0, last = "";
const say = (m) => parent.postMessage(m, "*");
setTimeout(() => say({ type: "sfworks:cm-ready" }), 200);
addEventListener("message", (e) => {
  if (e.data?.type === "sfworks:cm-state") { const m = ++n; last = JSON.stringify(e.data.state) + innerWidth; setTimeout(() => say({ type: "sfworks:cm-idle", n: m }), 60); }
  if (${answers} && e.data?.type === "sfworks:picture") {
    const c = document.createElement("canvas"), x = c.getContext("2d"); c.width = 288; c.height = 192;
    x.fillStyle = "hsl(" + [...last].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7) + " 60% 60%)"; x.fillRect(0, 0, 288, 192);
    say({ type: "sfworks:picture", n: e.data.n, url: innerWidth ? c.toDataURL("image/jpeg") : null });
  }
});
</script></body>`;
const COUNT = () => {   // how many things listen for messages on the page
  window.listening = 0;
  const { addEventListener: add, removeEventListener: drop } = window, all = new Set();
  window.addEventListener = function (t, f, ...x) { if (t === "message") { all.add(f); window.listening = all.size; } return add.call(this, t, f, ...x); };
  window.removeEventListener = function (t, f, ...x) { if (t === "message") { all.delete(f); window.listening = all.size; } return drop.call(this, t, f, ...x); };
};

let bad = 0, checks = 0;
const check = (what, ok, got) => { checks++; if (!ok) { bad++; console.log(`FAIL ${what}${got === undefined ? "" : `: ${JSON.stringify(got).slice(0, 400)}`}`); } };
const browser = await chromium.launch({ args: ["--mute-audio"] });
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const at = `${w}: `, page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
  page.setDefaultTimeout(10000);
  let answers = true, loads = 0;
  await page.route((u) => u.origin !== base, (r) => {
    if (r.request().resourceType() !== "document") return r.abort();
    if (/[?&]picture/.test(r.request().url())) loads++;
    return r.fulfill({ contentType: "text/html", body: map(answers) });
  });
  page.on("pageerror", (e) => check(`${at}no script error`, false, e.message));
  await page.addInitScript(COUNT);
  const load = async () => { await page.goto(`${base}/doc`); await page.addStyleTag({ content: "iframe, img { max-width: 100%; }" });   /* as the board has on a phone */ await page.waitForSelector(".ms-flow.se-can .se-edit"); await page.evaluate(() => { window.boardSource.redraws = 250; }); };
  const text = () => page.evaluate(() => window.boardSource.text());
  const button = (name, root = ".se-sheet") => page.locator(root).getByRole("button", { name, exact: true });
  const panel = (i) => page.locator(".fl-panel", { has: page.locator(`[data-step="${i}"]`) }).first();
  const open = async (i) => { await panel(i).evaluate((el) => el.scrollIntoView({ block: "center" })); await panel(i).locator(".se-edit").click(); };
  // Somebody else's change to the file: `find`, once in it, for `put`.
  const change = (find, put) => page.evaluate(([a, b]) => { const s = window.boardSource, i = s.text().indexOf(a); if (i < 0 || s.text().indexOf(a, i + 1) >= 0) throw new Error(`"${a}" isn't there once`); s.elsewhere([{ from: i, to: i + a.length, insert: b }]); }, [find, put]);
  const card = () => page.evaluate(() => { const t = (s) => { const e = document.querySelector(`.se-sheet ${s}`); return e && e.getClientRects().length ? e.textContent : ""; }; return { chip: t(".se-chip"), note: t(".se-told"), act: t(".se-act"), low: [...document.querySelectorAll(".se-sheet button:not(.se-x)")].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 44).length, wide: document.documentElement.scrollWidth > innerWidth }; });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${w}.png`) }); };

  // asking for it
  await load();
  await open(1);
  await page.locator(".se-first").focus();
  await page.keyboard.insertText("Zoom to District 3");
  const before = await text(), code = hashDescription("1. Zoom to District 3");
  let c = await card();
  check(`${at}a described step offers to make its visual`, c.chip === "Visual not made yet" && c.act === "Update visual" && !c.note && !c.low && !c.wide, c);
  await shot("ask");
  await button("Update visual").click();
  const asked = await text(), ask = new RegExp(`\\{/\\* show 000000 asked ${code} \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\dZ\\n`).exec(asked)?.[0];
  check(`${at}asking writes the ask and nothing else`, !!ask && asked.replace(ask, () => "{/* show 000000\n") === before, asked.slice(0, 400));
  c = await card();
  check(`${at}then the card says it is waiting`, c.chip === "Waiting for the visual" && /^Asked .*\. You can close this and keep writing\.$/.test(c.note) && !c.act && !c.wide, c);
  check(`${at}and the keyboard is on Done`, await page.evaluate(() => document.activeElement.textContent) === "Done");
  await shot("waiting");
  await button("Undo").click();
  check(`${at}Undo takes the ask back`, (await text()) === before && (await card()).act === "Update visual");
  await button("Update visual").click();

  // the answer, with the step still open and somebody typing
  await page.locator(".se-dark .ProseMirror").evaluate((e) => { e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); });
  const tag = /<MapStep state=\{\{[\s\S]*?\}\}/.exec((await text()).slice((await text()).split("<MapStep").slice(0, 2).join("<MapStep").length))[0];
  await change(tag, '<MapStep state={{"overview": "multiples", "district": 3, "over": 61}}');
  await change(ask, `{/* show ${code}\n`);
  c = await card();
  check(`${at}the answer shows on the open card`, c.chip === "New visual ready" && c.note === "Tap Done to see it." && !c.act, c);
  await page.keyboard.insertText("!");
  check(`${at}and the cursor is still where it was`, await page.evaluate(() => !!document.activeElement.closest(".se-dark") && document.querySelector(".se-dark .ProseMirror").textContent.endsWith("!")));
  await shot("updated");
  // changed words, then what it can't do
  await page.locator(".se-light .ProseMirror").evaluate((e) => { e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); });
  await page.keyboard.insertText(" with parking");
  check(`${at}changed words make it out of date`, (await card()).chip === "Visual is out of date" && (await card()).act === "Update visual", await card());
  await button("Update visual").click();
  await change(/show [0-9a-f]{6} asked ([0-9a-f]{6}) [^\n]*/.exec(await text())[0], `show ${code} cannot ${hashDescription("1. Zoom to District 3 with parking")}: The convenience map has no parking layer`);
  c = await card();
  check(`${at}what the map can't do is on the card, with why`, c.chip === "Couldn’t make this visual" && c.note === "The convenience map has no parking layer. Change the words to try again." && !c.act && !c.wide, c);
  await shot("cannot");
  await button("Done").click();

  // a draft, and the list
  await load();
  const d = "1. Show every trip type", dc = hashDescription(d), tags = (await text()).match(/<MapStep [^\n]*>/g);
  await change(tags[0], `${tags[0]}\n\n{/* show ${dc} draft\n${d}\n*/}`);
  await change(tags[1], `${tags[1]}\n\n{/* show 123456\n1. Something else\n*/}`);
  await open(0);
  c = await card();
  check(`${at}a draft says whose words it isn't, and can be kept`, c.chip === "Draft, not your words" && c.act === "Keep as written" && !c.low, c);
  await shot("draft");
  await button("Keep as written").click();
  check(`${at}kept, only the mark goes`, (await text()).includes(`{/* show ${dc}\n${d}\n*/}`) && (await card()).chip === "Visual is current", await card());
  await button("Undo").click();
  await page.locator(".se-light .ProseMirror").evaluate((e) => { e.focus(); getSelection().selectAllChildren(e); getSelection().collapseToEnd(); });
  await page.keyboard.insertText(" twice");
  check(`${at}a draft they change is theirs, with its visual to update`, (await card()).chip === "Visual is out of date" && (await card()).act === "Update visual", await card());
  await button("Undo").click();
  check(`${at}and with the change undone it's a draft again`, (await card()).chip === "Draft, not your words", await card());
  await button("Done").click();
  loads = 0;
  await button("Manage steps", ".se-menu").click();
  const pics = () => page.evaluate(() => [...document.querySelectorAll(".se-list > li")].map((li) => li.querySelector(".se-pic img")?.src ?? ""));
  await page.waitForFunction((k) => document.querySelectorAll(".se-pic img").length === k, n);
  const got = await pics();
  check(`${at}each step has its own picture, from one map`, got.every((s) => s.startsWith("data:image/jpeg")) && new Set(got).size === new Set(block.steps.map((s) => JSON.stringify(s.state))).size && loads === 1, { loads, kinds: new Set(got).size });
  const list = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect(), dialog = box(document.querySelector(".se-dialog")), rows = [...document.querySelectorAll(".se-list > li")];
    return { chips: rows.map((li) => li.querySelector(".se-chip")?.textContent ?? ""), fits: dialog.left >= 0 && dialog.right <= innerWidth && document.querySelector(".se-dialog").scrollWidth <= document.querySelector(".se-dialog").clientWidth,
      apart: rows.every((li) => { const p = box(li.querySelector(".se-pic")), t = box(li.querySelector(".se-go span")), b = [...li.querySelectorAll(".se-ib")].map(box); return p.right <= t.left && p.bottom <= box(li).bottom && b.every((r) => r.height >= 44 && r.width >= 44 && (r.left >= t.right || r.top >= t.bottom)); }), focus: document.activeElement.className };
  });
  check(`${at}the list says which visuals need something`, list.chips[0] === "What to show is a draft" && list.chips[1] === "Visual is out of date" && list.chips.slice(2).every((t) => !t), list.chips);
  check(`${at}and fits, nothing over anything else`, list.fits && list.apart, list);
  await shot("list");
  await button("Move step 2 up", ".se-dialog").click();
  check(`${at}a moved step takes its picture with it, at once`, JSON.stringify(await pics()) === JSON.stringify([got[1], got[0], ...got.slice(2)]));
  await button("Undo", ".se-dialog").click();
  await button("Done", ".se-dialog").click();
  await page.waitForTimeout(600);
  await button("Manage steps", ".se-menu").click();
  check(`${at}opened again, they are there without another map`, JSON.stringify(await pics()) === JSON.stringify(got) && loads === 1, loads);
  await button("Done", ".se-dialog").click();
  await page.waitForTimeout(400);
  check(`${at}and the list leaves no map behind`, await page.evaluate(() => document.querySelectorAll("iframe").length === 1 && !document.querySelector(".se-darkroom")));

  // a map from before it could give one
  answers = false;
  await load();
  await button("Manage steps", ".se-menu").click();
  await page.waitForFunction(() => !document.querySelector(".se-dialog.se-pics"), null, { timeout: 15000 });
  check(`${at}with no pictures to be had, the list is words alone`, await page.evaluate(() => [...document.querySelectorAll(".se-pic")].every((p) => !p.getClientRects().length) && !document.querySelector(".se-darkroom")));
  await button("Done", ".se-dialog").click();
  answers = true;

  // taken down, and never drawn again
  await load();
  await panel(1).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown > 0);
  await page.evaluate(() => { const live = document.querySelector(".mdx-live"); window.boardSource.takeDown(); live.replaceChildren("This story can’t be read."); });
  await page.waitForTimeout(500);
  check(`${at}for a moment the map waits where it was`, await page.evaluate(() => document.querySelectorAll("iframe").length) === 1);
  await page.waitForTimeout(5000);
  const after = await page.evaluate(() => ({ maps: document.querySelectorAll("iframe").length, listening: window.listening, room: document.querySelector(".mdx-live").offsetHeight }));
  check(`${at}then it goes, with everything that listened for it, and the room it kept`, after.maps === 0 && after.listening === 0 && after.room < 100, after);
  await page.evaluate(() => window.boardSource.drawAgain());
  await page.waitForFunction(() => document.querySelector(".ms-flow.se-can .se-edit") && document.querySelector(".ms-flow").sfShown > 0);
  check(`${at}and the story is whole when it can be drawn again`, await page.evaluate(() => document.querySelectorAll("iframe").length) === 1);

  // the list, open when the story was taken down
  for (const leaves of [false, "after", "before"]) {
    await load();
    await button("Manage steps", ".se-menu").click();
    await page.evaluate((go) => { if (go === "before") history.pushState(null, "", "/another"); window.boardSource.takeDown(); if (go === "after") history.pushState(null, "", "/another"); }, leaves);
    if (leaves !== "before") await page.waitForTimeout(800);   // else drawn again before anything has had time to look
    await page.evaluate((go) => { if (go === "after") history.replaceState(null, "", "/doc"); window.boardSource.drawAgain(); }, leaves);
    await page.waitForSelector(".ms-flow.se-can .se-edit");
    await page.waitForTimeout(700);
    check(`${at}Manage steps ${leaves ? "stays shut once the page was left" : "opens again when the story is drawn again"}`, await page.evaluate(() => !!document.querySelector(".se-dialog[open]")) !== !!leaves);
  }
  await page.close();
}
await browser.close();
server.close();
console.log(bad ? `board-story-visuals-browser-test: ${bad} of ${checks} checks failed` : `board-story-visuals-browser-test: ok (${checks} checks)`);
process.exit(bad ? 1 : 0);
