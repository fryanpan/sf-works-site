// The Share popover opens whole and on top of the page. On the Street Safety map at 390 wide it ran off the left edge,
// because it lines up with its row of buttons and that row stops short of the screen's right edge there, and the Layer
// box covered it. The popover is the site's own (src/layout.mjs masthead()); a map tool moves it into its title.
//
// Each page at 390 and 1366 wide: the popover is inside the window, and at a grid of points across it the page's top
// element is the popover's own. SHOTS=<folder> keeps a screenshot of each.
//
// GitHub runs it from tests/street-safety-phone-title-browser-test.mjs, which imports it at its end.
// Run: node tests/share-popover-browser-test.mjs. Needs Playwright's Chromium and the network.
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

// The map tools that move Share into their title, and a page that keeps it in the masthead (the Street Safety About page).
const TOOLS = ["street-safety", "street-roles", "muni-optimizer", "muni-area-planner"];
const files = new Map(), at = [];
const slash = (p) => (p.endsWith("/") ? p : p + "/");
for (const t of TOOLS) {
  const m = await import(`../src/pages/transportation-${t}.mjs`);
  files.set(slash(m.path), await m.render());
  for (const p of m.pages ? await m.pages() : []) files.set(/\.\w+$/.test(p.path) ? p.path : slash(p.path), p.html ?? p.body);
  at.push([t, slash(m.path)]);
  if (t === "street-safety") at.push(["street-safety-about", slash(m.ABOUT)]);
}
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p) ?? files.get(slash(p));
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  r.end(body ?? "");
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));

let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const browser = await chromium.launch();
for (const [w, h] of [[390, 844], [1366, 768]]) for (const [name, url] of at) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(`http://127.0.0.1:${server.address().port}${url}`, { waitUntil: "domcontentloaded" });
  // the Street Safety map lays its boxes out once its data is in
  if (name === "street-safety") await page.waitForSelector(".ss-maptitle .ss-count:not(:empty)", { timeout: 60000 });
  else await page.waitForTimeout(2500);
  await page.locator("[data-share-open]").first().click();
  await page.waitForTimeout(300);
  const o = await page.evaluate(() => {
    const pop = document.getElementById("share-pop"), b = pop.getBoundingClientRect(), under = new Set();
    for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) {
      const e = document.elementFromPoint(b.left + 4 + (i * (b.width - 8)) / 11, b.top + 4 + (j * (b.height - 8)) / 7);
      if (!e || !pop.contains(e)) under.add(e ? e.tagName.toLowerCase() + "." + String(e.className).slice(0, 30) : "off screen");
    }
    return { open: !pop.hidden && b.width > 100, box: [b.left, b.top, b.right, b.bottom].map(Math.round), vw: document.documentElement.clientWidth, vh: innerHeight, under: [...under] };
  });
  const [l, t, r, b] = o.box;
  check(o.open && l >= 0 && t >= 0 && r <= o.vw && b <= o.vh, `${w} ${name}: the popover is whole on screen (${o.box.join(", ")} in ${o.vw} by ${o.vh})`);
  check(!o.under.length, `${w} ${name}: nothing covers it (${o.under.join(", ") || "clear"})`);
  if (name === "street-roles") {   // a long address shows two lines, and copying it, by the button or by hand, takes all of it
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate((q) => { history.replaceState(null, "", location.pathname + q); document.querySelector("[data-share-open]").click(); document.querySelector("[data-share-open]").click(); }, "?t=" + Array.from({ length: 60 }, (_, i) => (10170000 + i * 1000).toString(36)).join("."));
    await page.waitForTimeout(400);
    const a = await page.evaluate(async () => { const c = document.querySelector("[data-share-url]"), s = getComputedStyle(c), sel = getSelection(); sel.selectAllChildren(c); const line = document.createRange(); line.setStart(c.firstChild, 0); line.setEnd(c.firstChild, 1);
      return { lines: c.getBoundingClientRect().height / parseFloat(s.lineHeight === "normal" ? line.getBoundingClientRect().height : s.lineHeight), want: location.pathname + location.search, held: c.textContent, copied: await navigator.clipboard.readText(), picked: String(sel) }; });
    check(a.lines < 2.6 && a.lines > 1.5, `${w} ${name}: a long address takes two lines (${a.lines.toFixed(1)})`);
    check(a.want.length > 300 && [a.held, a.copied, a.picked].every((t) => t.endsWith(a.want)), `${w} ${name}: and copies whole (${[a.held, a.copied, a.picked].map((t) => t.length)})`);
    await page.evaluate(() => getSelection().removeAllRanges());
  }
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `share-${name}-${w}.png`) });
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "share-popover: all passed");
process.exit(fail ? 1 : 0);
