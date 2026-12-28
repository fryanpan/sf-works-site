// The Street Roles map's official maps in a browser, at 1366x768 and 390 wide: the page opens on our roles, a picked
// map draws only its own streets, Compare with ours adds the three classes, nothing beside the map moves when the
// controls change, and a view button goes back to our map.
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
  const spot = () => page.evaluate(() => [".sr-edits", ".sr-map"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y + scrollY)]; }).join(" "));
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
  const card = await page.$eval(".sr-card", (n) => (n.hidden ? "" : n.innerText));
  check(/Oak St/.test(card) && ["Our map", "General Plan Map 6", "Public Works", "DataSF Arterials", "Caltrans", "Better Streets Plan"].every((t) => card.includes(t)), `${w}: Oak's card lists each map (${card.replace(/\s+/g, " ")})`);
  await shot("card");
  await page.click("button.ii"); await page.waitForTimeout(600);
  check(/1995, read by eye from a scan/.test(await page.$eval("wa-popover.ii-pop", (n) => n.innerText)) && await page.isVisible("wa-popover.ii-pop li"), `${w}: the info popover gives the dates`); await shot("info");
  await page.keyboard.press("Escape");
  await page.click("[data-view=today]"); await page.waitForTimeout(1200);
  check(/Most adults/.test(await key()) && !page.url().includes("map="), `${w}: a view button goes back to our map (${await key()})`);
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: no sideways scroll`);
  check(!errors.length, `${w}: no script errors ${errors.join("; ")}`);
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "street-roles-official-browser: all passed");
process.exit(fail ? 1 : 0);
