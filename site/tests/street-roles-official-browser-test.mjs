// The Street Roles map's official maps in a browser, at 1366x768 and 390 wide: the page opens on our roles, a picked
// map draws only its own streets, Compare with ours adds the three classes, nothing beside the map moves when the
// controls change, and a view button goes back to our map. Also the page's own taps and buttons: a tap picks the street
// under it, a pressed button stays readable under the pointer, the card's close button sits in the card, and a change's
// effect shows in the card.
//
// Run: node tests/street-roles-official-browser-test.mjs [--shots DIR]. Needs Playwright's Chromium and the network.
import http from "node:http";
import { chromium } from "playwright";
const roles = await import("../src/pages/transportation-street-roles.mjs");
const files = new Map([[roles.path + "/", await roles.render()]]);
for (const p of roles.pages()) files.set(p.path, p.html);
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, body = files.get(p);
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", p.endsWith(".json") ? "application/json" : "text/html; charset=utf-8");
  r.end(body ?? "");
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : "";
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const url = `http://127.0.0.1:${server.address().port}${roles.path}/`;
  const ready = () => page.waitForFunction(() => { const m = document.getElementById("sr-map").sfGL; return customElements.get("wa-switch") && m && m.getLayer && m.getLayer("sr-line") && m.isStyleLoaded(); }, null, { timeout: 90000 });
  await page.goto(url); await ready(); await page.waitForTimeout(1500);
  const key = () => page.$eval("[data-key]", (n) => n.innerText.replace(/\s+/g, " ").trim());
  const spot = () => page.evaluate(() => [".sr-edits", "[data-reset]", ".sr-map"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y + scrollY)]; }).join(" "));
  const drawn = () => page.evaluate(() => { const m = document.getElementById("sr-map").sfGL; return [...new Set(m.queryRenderedFeatures({ layers: ["sr-line"] }).map((f) => f.properties.c))].sort().join(","); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${w}.png`, fullPage: w < 500 }); };
  const pickMap = async (id) => { await page.click("wa-select[data-map]"); await page.click(`wa-option[value=${id}]`); await page.waitForTimeout(1800); };
  check(/Through.*Local.*Bike/.test(await key()), `${w}: opens on our roles (${await key()})`);
  check(!(await page.isVisible("wa-switch[data-cmp]")), `${w}: the switch is hidden while our map shows`);
  const at = await spot(); await shot("ours");
  await pickMap("map6");
  check(/Major arterial.*Secondary arterial/.test(await key()) && !/ours/.test(await key()), `${w}: Map 6 alone (${await key()})`);
  check(await drawn() === "1,2", `${w}: only Map 6's streets draw (${await drawn()})`);
  check(await page.isVisible("wa-switch[data-cmp]") && !(await page.$eval("wa-switch[data-cmp]", (s) => s.checked)), `${w}: the switch shows, off`);
  check(await spot() === at, `${w}: nothing moved (${at} then ${await spot()})`); await shot("map6");
  await page.click("wa-switch[data-cmp]"); await page.waitForTimeout(1800);
  check(/Through on both.*Only on theirs.*Only on ours/.test(await key()), `${w}: compared (${await key()})`);
  check(await drawn() === "1,2,3", `${w}: three classes draw (${await drawn()})`);
  check(new URL(page.url()).search.includes("map=map6&compare=1"), `${w}: the address keeps it`);
  check(await spot() === at, `${w}: nothing moved`); await shot("map6-compare");
  // a street's card names every map's class for it
  await page.goto(url + "?map=pw&compare=1&sel=9770000"); await ready(); await page.waitForTimeout(2500);
  const cardText = () => page.$eval(".sr-card", (n) => (n.hidden ? "" : n.innerText));
  const card = await cardText();
  check(!card.includes("Our map"), `${w}: compared, the role buttons give our role and no row repeats it`);
  check(/Oak St/.test(card) && ["General Plan Map 6", "Public Works", "DataSF Arterials", "Caltrans", "Better Streets Plan"].every((t) => card.includes(t)), `${w}: Oak's card lists each map (${card.replace(/\s+/g, " ")})`);
  await shot("card");
  await page.click("button.ii"); await page.waitForTimeout(600);
  check(/1995, read by eye from a scan/.test(await page.$eval("wa-popover.ii-pop", (n) => n.innerText)) && await page.isVisible("wa-popover.ii-pop li"), `${w}: the info popover gives the dates`); await shot("info");
  await page.keyboard.press("Escape");
  const title = () => page.$eval(".sr-title h1", (n) => n.firstChild.nodeValue.trim());
  check(await title() === "Through Streets: Public Works and Ours", `${w}: the title names the source (${await title()})`);
  await page.click("wa-switch[data-cmp]"); await page.waitForTimeout(1200);
  check(await title() === "Through Streets: Public Works", `${w}: and alone (${await title()})`);
  const hint = () => page.$eval("[data-edits]", (n) => n.textContent.trim());
  check(await hint() === "Tap a colored street", `${w}: the hint (${await hint()})`);
  await page.click("[data-view=today]"); await page.waitForTimeout(1200);
  check(/Most adults/.test(await key()) && !page.url().includes("map="), `${w}: a view button goes back to our map (${await key()})`);
  check(await title() === "Estimated Street Roles Map" && await hint() === "Tap a street to edit", `${w}: the title and hint go back (${await title()}; ${await hint()})`);
  // a pressed button under the pointer keeps dark behind its white words
  await page.hover("[data-view=today]");
  const [ink, back] = await page.$eval("[data-view=today]", (b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor].map((c) => c.match(/\d+/g).slice(0, 3).reduce((s, v) => s + +v, 0)));
  check(ink > 700 && back < 200, `${w}: a pressed button reads under the pointer (words ${ink}, button ${back} of 765)`);
  // a tap in the middle of a block picks that street at the opening zoom, whatever is drawn over it
  await page.goto(url); await ready(); await page.waitForTimeout(1500);
  for (const [cnn, name] of [["450000", "9th St"], ["369000", "7th St"], ["9119000", "Mission St"], ["4875101", "Dolores St"], ["9757000", "Oak St"]]) {
    const at = await page.evaluate(async (cnn) => {
      const el = document.getElementById("sr-map"), m = el.sfGL; el.scrollIntoView({ block: "center" });
      const S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), i = S.blocks.cnn.indexOf(cnn), run = sfMap.decode(S.lines)[i];
      const len = run.slice(1).map((c, k) => Math.hypot(c[0] - run[k][0], c[1] - run[k][1])); let half = len.reduce((a, b) => a + b, 0) / 2, k = 0;
      while (half > len[k]) half -= len[k++];
      const t = half / len[k], p = m.project([run[k][0] + t * (run[k + 1][0] - run[k][0]), run[k][1] + t * (run[k + 1][1] - run[k][1])]), r = el.getBoundingClientRect();
      return { x: r.left + p.x, y: r.top + p.y, name: S.blocks.name[i] };
    }, cnn);
    await page.mouse.click(at.x, at.y); await page.waitForTimeout(500);
    const got = await page.$eval(".sr-card", (n) => (n.hidden ? "nothing" : n.querySelector("h3").textContent));
    check(got === name, `${w}: a tap mid-block on ${at.name} picks it (${got})`);
    if (name === "Dolores St") check(/^2\.[01] mi/.test(await page.$eval(".sr-card p", (n) => n.textContent)), `${w}: Dolores counts once (${await page.$eval(".sr-card p", (n) => n.textContent.slice(0, 8))})`);
    // the close button is in the card, clear of Share, and closes it
    const box = await page.evaluate(() => [".sr-card", ".sr-x"].map((s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && [b.left, b.top, b.right, b.bottom]; }));
    if (got !== "nothing") check(box[1][0] >= box[0][0] && box[1][1] >= box[0][1] && box[1][2] <= box[0][2] && box[1][3] <= box[0][3], `${w}: ${name}'s close button is in its card`);
    if (got !== "nothing") await page.click(".sr-x");
    check(await page.$eval(".sr-card", (n) => n.hidden), `${w}: and closes it`);
  }
  // the card's reason is the one that covers most of the stretch, whichever block was tapped
  await page.goto(url + "?sel=9750000"); await ready(); await page.waitForTimeout(2500);
  check(/^1\.9 mi.*Eastbound drivers/.test(await page.$eval(".sr-card p", (n) => n.textContent)), `${w}: Oak at Franklin gives Oak's own reason (${await page.$eval(".sr-card p", (n) => n.textContent.slice(0, 60))})`);
  await page.click(".sr-x");
  // a change says what it did in the card, once, and nothing beside the map moves
  const before = await spot();
  await page.goto(url + "?sel=9757000"); await ready(); await page.waitForTimeout(2500);
  await page.click(".sr-card [data-role=local]");
  await page.waitForFunction(() => /With our network: .*\./.test(document.querySelector(".sr-result")?.textContent || ""), null, { timeout: 60000 }).catch(() => {});
  const res = await page.evaluate(() => { const n = document.querySelector(".sr-result"); return !n ? ["no result line", 0] : [n.textContent, n.scrollHeight <= n.clientHeight + 1 && n.getBoundingClientRect().height]; });
  check(/commutes connected|residents comfortable|no change/.test(res[0]), `${w}: the card gives the change's effect (${res[0]})`);
  check(await hint() === "You changed 1 street" && !/commute|resident/.test(await hint()), `${w}: and the panel doesn't repeat it (${await hint()})`);
  const rates = await page.$eval(".sr-card", (n) => n.textContent.match(/\u201c[^\u201d]+\u201d/g) || []);
  check(rates.length && new Set(rates).size === rates.length, `${w}: and never sets a rating against itself (${rates.join(" ")})`);
  await shot("changed");
  await page.click(".sr-x"); check(await spot() === before, `${w}: a change moves nothing beside the map (${before} then ${await spot()})`);
  if (w < 500) for (const s of ["[data-view=roles]", "wa-switch[data-cmp]", ".sr-off .ii"]) {
    const t = await page.$eval(s, (n) => { const b = n.getBoundingClientRect(), a = getComputedStyle(n, "::after"); return Math.max(b.height, a.position === "absolute" ? parseFloat(a.height) : 0); });
    check(t >= 43.5, `${w}: ${s} is ${Math.round(t)} px tall to tap`);
  }
  await page.evaluate(() => localStorage.clear());
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: no sideways scroll`);
  check(!errors.length, `${w}: no script errors ${errors.join("; ")}`);
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "street-roles-official-browser: all passed");
process.exit(fail ? 1 : 0);
