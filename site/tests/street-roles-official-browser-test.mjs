// The Street Roles map's official maps in a browser, at 1366x768 and 390 wide: the page opens on our roles, a picked
// map draws only its own streets, Compare with ours adds the three classes, nothing beside the map moves when the
// controls change, and a view button goes back to our map. Also the page's own taps and buttons: a tap picks the street
// under it, a pressed button stays readable under the pointer, the card's close button sits in the card, and a change's
// effect shows in the card.
//
// Run: node tests/street-roles-official-browser-test.mjs [--shots DIR]. Needs Playwright's Chromium and the network.
import http from "node:http";
import { chromium } from "playwright";
const roles = await import("../src/pages/transportation-street-roles.mjs"), SR = await import("../src/street-roles.mjs");
import fs from "node:fs";
// The commutes a set of changes gains with every change counted at once, from the model itself, not from the page.
const DATA = (n) => JSON.parse(fs.readFileSync(new URL(`../data/street-roles/${n}.json`, import.meta.url), "utf8")), M = SR.model(), ST = DATA("streets"), CM = DATA("commutes");
const gain = (edits) => { const at = ST.blocks.cnn.map((_, i) => M.edited(ST, SR.SLOW_INDEX, edits, i)); return M.connected(ST, CM, (i) => at[i])[0] - SR.SUMMARY.connected_network; };
const editsIn = (q) => Object.fromEntries([["t", "through"], ["l", "local"], ["b", "bike"]].flatMap(([k, role]) => (new URLSearchParams(q).get(k) || "").split(".").filter(Boolean).map((x) => [parseInt(x, 36), role])));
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
  const TAP = w > 500 ? "Tap a street to edit" : "Zoom in, tap a street";   // a phone's opening map is too small to hit one street
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const url = `http://127.0.0.1:${server.address().port}${roles.path}/`;
  const ready = () => page.waitForFunction(() => { const m = document.getElementById("sr-map").sfGL; return customElements.get("wa-switch") && m && m.getLayer && m.getLayer("sr-line") && m.isStyleLoaded(); }, null, { timeout: 90000 });
  await page.goto(url); await ready(); await page.waitForTimeout(1500);
  const key = () => page.$eval("[data-key]", (n) => n.innerText.replace(/\s+/g, " ").trim());
  const seen = (q) => page.isVisible(q);
  const spot = () => page.evaluate(() => [".sr-edits", "[data-reset]", ".sr-map"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y + scrollY)]; }).join(" "));
  // the map may still be drawing on a busy machine, so wait for its first streets
  const painted = () => page.waitForFunction(() => document.getElementById("sr-map").sfGL.queryRenderedFeatures({ layers: ["sr-line"] }).length, null, { timeout: 15000 }).catch(() => {});
  const drawn = async () => (await painted(), page.evaluate(() => { const m = document.getElementById("sr-map").sfGL; return [...new Set(m.queryRenderedFeatures({ layers: ["sr-line"] }).map((f) => f.properties.c))].sort().join(","); }));
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${w}.png`, fullPage: w < 500 }); };
  // where the picked street lies: its points on the map, how many the card covers, and what else the card is over
  const under = () => page.evaluate(() => {
    const m = document.getElementById("sr-map").sfGL, g = document.getElementById("sr-map").getBoundingClientRect(), c = document.querySelector(".sr-card").getBoundingClientRect(); let seen = 0, under = 0, top = Infinity;
    m.querySourceFeatures("sr-sel").forEach((f) => (f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates).forEach((l) => { for (let i = 1; i < l.length; i++) {
      const a = m.project(l[i - 1]), b = m.project(l[i]), n = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) / 3));
      for (let j = 0; j <= n; j++) { const x = g.left + a.x + (b.x - a.x) * j / n, y = g.top + a.y + (b.y - a.y) * j / n; if (x < g.left || x > g.right || y < g.top || y > g.bottom) continue; seen++; top = Math.min(top, y); if (x > c.left && x < c.right && y > c.top && y < c.bottom) under++; }
    } }));
    const hits = [...document.querySelectorAll(".sr-title h1, .sr-title .share-btn, .sr-stage .maplibregl-ctrl-group")].filter((n) => { const b = n.getBoundingClientRect(); return b.width && c.left < b.right && b.left < c.right && c.top < b.bottom && b.top < c.bottom; }).length;
    return { seen, under, hits, top: Math.round(top), map: Math.round(g.top), card: [c.left, c.top, c.right, c.bottom].map(Math.round) };
  });
  const middle = (cnn) => page.evaluate(async (cnn) => { const el = document.getElementById("sr-map"), m = el.sfGL, S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), r = sfMap.decode(S.lines)[S.blocks.cnn.indexOf(cnn)], a = m.project(r[0]), b = m.project(r.at(-1)), g = el.getBoundingClientRect(); return [g.left + (a.x + b.x) / 2, g.top + (a.y + b.y) / 2]; }, cnn);
  const pickMap = async (id) => { await page.click("wa-select[data-map]"); await page.click(`wa-option[value=${id}]`); await page.waitForTimeout(1800); };
  check(/Through.*Local.*Bike/.test(await key()), `${w}: opens on our roles (${await key()})`);
  check(!(await page.isVisible("wa-switch[data-cmp]")), `${w}: the switch is hidden while our map shows`);
  const at = await spot(); await shot("ours");
  check(await page.$eval("[data-edits]", (n) => n.getBoundingClientRect().bottom) <= h, `${w}: the tap hint is on the first screen`);
  // no street in the city starts out under the title or a button, and the first screen says what the count leaves out
  const hid = await page.evaluate(async () => { const el = document.getElementById("sr-map"), m = el.sfGL, g = el.getBoundingClientRect(), S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), over = [...document.querySelectorAll(".sr-title h1, .sr-title .share-btn, .sr-stage .maplibregl-ctrl-group")].filter((n) => getComputedStyle(n).visibility !== "hidden").map((n) => n.getBoundingClientRect()).filter((b) => b.width); let hit = 0;
    sfMap.decode(S.lines).forEach((run) => run.forEach((c) => { const p = m.project(c), x = g.left + p.x, y = g.top + p.y; if (x < g.left || x > g.right || y < g.top || y > g.bottom || over.some((b) => x > b.left && x < b.right && y > b.top && y < b.bottom)) hit++; })); return hit; });
  check(!hid, `${w}: the whole city opens clear of the title and the map's buttons (${hid} points under one)`);
  const left = await page.$$eval(".sr-q .sr-note", (l) => l.filter((n) => /Rerouted cars aren't counted/.test(n.textContent)).map((n) => Math.round(n.getBoundingClientRect().bottom)));
  check(left.length === 1 && left[0] <= h, `${w}: the opening screen says moved cars aren't counted (${left} of ${h})`);
  // the range is clearly smaller than its figure, and no other number is in the card
  const sizes = await page.$eval(".sr-stat.lead", (n) => [...["[data-net]", "[data-net-span]"].map((q) => parseFloat(getComputedStyle(n.querySelector(q)).fontSize)), n.textContent.match(/\d[\d,]*/g).length]);
  check(sizes[0] >= 2.4 * sizes[1] && sizes[2] === 3, `${w}: the range is much smaller than the figure, with no other number (${sizes})`);
  if (w < 500) { const reset = () => page.$eval(".sf-reset", (n) => { const b = n.getBoundingClientRect(), g = document.getElementById("sr-map").getBoundingClientRect(); return [getComputedStyle(n).visibility, b.bottom <= g.bottom].join(); }); const r0 = await reset(); await page.click(".maplibregl-ctrl-zoom-in"); await page.waitForTimeout(900); const r1 = await reset(); await page.click(".sf-reset button"); await page.waitForTimeout(1500);
    check(r0 === "hidden,true" && r1 === "visible,true" && await reset() === r0, `${w}: Whole City shows once the map has moved, and brings it back (${r0}; ${r1}; ${await reset()})`); }
  const one = await page.$eval(".sr-lede", (n) => { const b = n.getBoundingClientRect(); return [n.innerText.trim(), Math.round(b.top), Math.round(b.bottom), Math.round(b.height)]; });
  check(/^Each street gets one role: through.*local.*bike/.test(one[0]) && one[1] >= 0 && one[2] <= h && (w > 500 || one[3] < 24), `${w}: what a role is, on the first screen (${one})`);
  check(await page.$eval(".sf-reset button", (n) => n.textContent) === "Whole City", `${w}: the map's button can't be taken for Undo My Changes`);
  if (w > 500) {
    // the street under the pointer gives its name, zoomed out and in, and the plain wheel zooms
    const box = await page.locator("#sr-map").boundingBox(), named = async () => page.$eval(".sr-hover", (n) => (n.hidden ? "" : n.textContent)).catch(() => "no label");
    const zoom = () => page.evaluate(() => document.getElementById("sr-map").sfGL.getZoom());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6); await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height * 0.6 + 2); await page.waitForTimeout(500);
    const far = await named(), z0 = await zoom(); await shot("hover");
    check(/[A-Z]/.test(far) && far !== "no label", `${w}: hovering names the street at the opening zoom (${far})`);
    await page.mouse.wheel(0, -600); await page.waitForTimeout(1500);
    check(await zoom() > z0 + 0.3, `${w}: the wheel zooms the map (${z0.toFixed(2)} to ${(await zoom()).toFixed(2)})`);
    await page.evaluate(() => document.getElementById("sr-map").sfGL.jumpTo({ center: [-122.42546, 37.75584], zoom: 16 })); await page.waitForTimeout(1500);
    await page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 2 + 4); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(500);
    check(/Dolores/.test(await named()), `${w}: and close in (${await named()})`);
    await page.goto(url); await ready(); await page.waitForTimeout(1500);
  }
  check(await seen(".sr-stats") && await seen(".sr-trips"), `${w}: our bike figures show with our map`);
  // each question's (i) sits on a line with the question's last word, not on one of its own
  const alone = await page.$$eval(".sr-q", (l) => l.map((q) => { const r = document.createRange(), t = q.firstChild, e = t.nodeValue.replace(/[\s\u2060]+$/, "").length; r.setStart(t, e - 1); r.setEnd(t, e); const a = r.getBoundingClientRect(), b = q.querySelector(".ii").getBoundingClientRect(); return b.top < a.bottom && b.bottom > a.top; }));
  check(alone.length === 2 && alone.every(Boolean), `${w}: each (i) is beside its question (${alone})`);
  // what the words and ranges mean is behind each question's (i), and the panel fits the laptop screen
  for (const [id, want] of [["sr-q-i", w < 500 ? /rated 1 or 2 out of 4.*The low end.*We don't count those cars.*Market Street 4, the most stressful.*today's figure would be about 92,000, above the range we show\..*round/ : /rated 1 or 2 out of 4.*The low end.*We don't count those cars.*Market Street 4, the most stressful.*today's figure would be about 92,000, above the range we show\..*We count commutes of half a mile/], ["sr-t-i", /one fixed block can open a route.*we estimate under half of adults.*The two counts follow different rules/]]) {
    await page.click("#" + id); await page.waitForTimeout(500);
    const say = await page.$eval(`wa-popover[for=${id}]`, (n) => n.innerText.replace(/\s+/g, " "));
    check(want.test(say) && await page.isVisible(`wa-popover[for=${id}] li`), `${w}: ${id} explains the figure (${say.slice(0, 80)})`); if (id === "sr-q-i") await shot("info-question");
    if (w < 500) { const over = await page.evaluate((id) => { const p = [...document.querySelectorAll(`wa-popover[for=${id}] li`)].map((n) => n.getBoundingClientRect()).filter((b) => b.height), t = Math.min(...p.map((b) => b.top)) - 10, e = Math.max(...p.map((b) => b.bottom)) + 10, f = document.querySelector(id === "sr-t-i" ? ".sr-trips table" : ".sr-stats").getBoundingClientRect(); return [t, e, f.top, f.bottom, innerHeight].map(Math.round); }, id); check((over[0] >= over[3] - 1 || over[1] <= over[2] + 1) && over[1] <= over[4] + 10, `${w}: ${id} leaves the figures it explains in view (${over})`); await shot(id); }
    if (w > 500) { const over = await page.evaluate((id) => { const p = [...document.querySelectorAll(`wa-popover[for=${id}] li`)].map((n) => n.getBoundingClientRect()), o = document.querySelector(".sr-out").getBoundingClientRect(); return [Math.round(Math.min(...p.map((b) => b.left))), Math.round(Math.max(...p.map((b) => b.right))), Math.round(o.left)]; }, id); check(over[0] > 0 && over[1] <= over[2], `${w}: ${id} opens beside the figures, not over them (${over})`); }
    await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  }
  check((await page.$$eval(".sr-trips tbody th", (l) => l.map((n) => n.firstChild.textContent))).join() === "Biking", `${w}: the residents table is biking alone`);
  if (w > 500) { const end = await page.$eval(".sr-asof", (n) => Math.round(n.getBoundingClientRect().bottom)); check(end <= h, `${w}: the figures panel fits the screen (${end} of ${h})`); }
  if (w < 500) await page.evaluate(() => document.querySelector(".sr-off").scrollIntoView({ block: "center" }));
  await pickMap("map6");
  check(!(await seen(".sr-q")) && !(await seen(".sr-stats")) && !(await seen(".sr-trips")), `${w}: an official map alone shows none of our bike figures`);
  if (w < 500) { const y = await page.$eval("#sr-map", (n) => { const b = n.getBoundingClientRect(); return [b.top, b.bottom]; }); check(y[0] > -40 && y[1] < h, `${w}: picking an official map brings the map into view (${y.map(Math.round)})`);
    const s = await page.$eval("wa-switch[data-cmp]", (n) => { const b = n.getBoundingClientRect(); return [b.top, b.bottom]; }); check(s[0] > 0 && s[1] <= h, `${w}: with Compare in view under it (${s.map(Math.round)} of ${h})`); if (shots) await page.screenshot({ path: `${shots}/picked-${w}.png` }); }
  check(/Major arterial.*Secondary arterial/.test(await key()) && !/ours/.test(await key()), `${w}: Map 6 alone (${await key()})`);
  check(await drawn() === "1,2", `${w}: only Map 6's streets draw (${await drawn()})`);
  check(await page.isVisible("wa-switch[data-cmp]") && !(await page.$eval("wa-switch[data-cmp]", (s) => s.checked)), `${w}: the switch shows, off`);
  check(await spot() === at, `${w}: nothing moved (${at} then ${await spot()})`); await shot("map6");
  await page.click("wa-switch[data-cmp]"); await page.waitForTimeout(1800);
  check(/Through on both.*Only on theirs.*Only on ours/.test(await key()), `${w}: compared (${await key()})`);
  check(await drawn() === "1,2,3", `${w}: three classes draw (${await drawn()})`);
  check(new URL(page.url()).search.includes("map=map6&compare=1"), `${w}: the address keeps it`);
  check(await seen(".sr-stats"), `${w}: compared with ours, our figures are back`);
  check(await spot() === at, `${w}: nothing moved`); await shot("map6-compare");
  // the title's date is the picked map's own, and compared, both dates
  const date = () => page.$eval(".sr-title .data-updated", (n) => n.textContent.trim());
  if (w < 500) { const y = await page.$eval("wa-switch[data-cmp]", (n) => n.getBoundingClientRect().bottom); check(y <= h, `${w}: Compare stays in view (${Math.round(y)} of ${h})`); }
  for (const [id, own] of [["map6", "Map from 1995"], ["pw", "Map read November 25, 2026"], ["datasf", "Map from October 2023"], ["caltrans", "Map from July 2024"], ["bsp", "Map from 2013"]]) {
    await page.goto(url + "?map=" + id); await ready(); await page.waitForTimeout(600);
    check(await date() === own, `${w}: ${id} alone is dated (${await date()})`);
    await page.click("wa-switch[data-cmp]"); await page.waitForTimeout(400); if (id === "pw") await shot("dates");
    check((await date()).startsWith(own + ". Ours updated ") && /\d{4}$/.test(await date()), `${w}: ${id} compared gives both dates (${await date()})`);
  }
  await page.goto(url); await ready(); check(/^Data updated [A-Z][a-z]+ \d+, \d{4}$/.test(await date()), `${w}: our map keeps Data updated (${await date()})`);
  // a street's card names every map's class for it
  await page.goto(url + "?map=pw&compare=1&sel=9770000"); await ready(); await page.waitForTimeout(2500);
  const cardText = () => page.$eval(".sr-card", (n) => (n.hidden ? "" : n.innerText));
  const card = await cardText();
  await page.click(".sr-others summary"); await page.waitForTimeout(300); const full = await cardText();
  check(!card.includes("Our map"), `${w}: compared, the role buttons give our role and no row repeats it`);
  check(/Oak St/.test(card) && SR.OFFICIAL.map((o) => o.name).every((t) => full.includes(t)), `${w}: Oak's card lists each map (${card.replace(/\s+/g, " ")})`);
  check(/Eastbound drivers/.test(full), `${w}: compared, the card gives our reason too`);
  await shot("card");
  await page.click("button.ii"); await page.waitForTimeout(600);
  check(/1995, read by eye from a scan/.test(await page.$eval("wa-popover.ii-pop", (n) => n.innerText)) && await page.isVisible("wa-popover.ii-pop li"), `${w}: the info popover gives the dates`); await shot("info");
  await page.keyboard.press("Escape");
  const title = () => page.$eval(".sr-title h1", (n) => n.firstChild.nodeValue.trim());
  check(await title() === "Through Streets: Public Works Classes and Ours", `${w}: the title names the source (${await title()})`);
  await page.click("wa-switch[data-cmp]"); await page.waitForTimeout(1200);
  check(await title() === "Through Streets: Public Works Classes", `${w}: and alone (${await title()})`);
  const hint = () => page.$eval("[data-edits]", (n) => n.textContent.trim());
  check(await hint() === "Compare with ours to edit", `${w}: an official map alone asks for no tap (${await hint()})`);
  await page.click("wa-switch[data-cmp]"); await page.waitForTimeout(1200); check(await hint() === "Tap a colored street", `${w}: the hint (${await hint()})`);
  await page.click("[data-view=today]"); await page.waitForTimeout(1200);
  check(/Low stress \(1 or 2\)/.test(await key()) && !page.url().includes("map="), `${w}: a view button goes back to our map (${await key()})`);
  check(await title() === "Estimated Street Roles Map" && await hint() === TAP, `${w}: the title and hint go back (${await title()}; ${await hint()})`);
  // the view buttons and Undo are Web Awesome's, and the pressed one says so to a screen reader; a button that's off is grey once, not faded twice
  const kit = await page.evaluate(() => [...document.querySelectorAll("[data-view], [data-reset]")].map((n) => [n.localName, n.dataset.view ? n.shadowRoot.querySelector("[part~=base]").getAttribute("aria-pressed") === n.getAttribute("aria-pressed") : true, !n.disabled || [n, n.shadowRoot.querySelector("[part~=base]")].every((x) => getComputedStyle(x).opacity === "1")].join()));
  check(kit.length === 4 && kit.every((k) => k === "wa-button,true,true"), `${w}: the page's buttons are Web Awesome buttons (${kit.join("; ")})`);
  // a pressed button under the pointer keeps dark behind its white words
  await page.hover("[data-view=today]");
  const [ink, back] = await page.$eval("[data-view=today]", (b) => [getComputedStyle(b.shadowRoot.querySelector("[part~=base]")).color, getComputedStyle(b.shadowRoot.querySelector("[part~=base]")).backgroundColor].map((c) => c.match(/\d+/g).slice(0, 3).reduce((s, v) => s + +v, 0)));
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
    check(await page.$eval(".sr-hover", (n) => n.hidden), `${w}: the name under the pointer goes once the card names ${name}`);
    if (name === "Dolores St") {   // pressed from a tap, the buttons stay where they are and the result is on screen
      const y = () => page.$eval(".sr-card [data-role=through]", (n) => Math.round(n.getBoundingClientRect().top));
      await page.waitForTimeout(900); const y0 = await y();
      await page.click(".sr-card [data-role=through]");
      await page.waitForFunction(() => /\.$/.test(document.querySelector(".sr-result")?.textContent.trim() || ""), null, { timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(600); const y1 = await y(), end = await page.$eval(".sr-card", (n) => Math.round(n.getBoundingClientRect().bottom)), head = await page.$eval(".sr-result", (n) => Math.round(n.getBoundingClientRect().bottom));
      check(y0 === y1 && (w > 500 ? end : head) <= h, `${w}: after a tap the buttons stay put and the result shows (${y0} then ${y1}; card ends at ${end} of ${h})`);
      if (shots) await page.screenshot({ path: `${shots}/tapped-${w}.png` });
      await page.click(".sr-card [data-role=local]"); await page.waitForTimeout(600);
    }
    check(got === name, `${w}: a tap mid-block on ${at.name} picks it (${got})`);
    if (name === "Dolores St") check(/^2\.[01] mi/.test(await page.$eval(".sr-card p", (n) => n.textContent)), `${w}: Dolores counts once (${await page.$eval(".sr-card p", (n) => n.textContent.slice(0, 8))})`);
    // the close button is in the card, clear of Share, and closes it
    const box = await page.evaluate(() => [".sr-card", ".sr-x"].map((s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && [b.left, b.top, b.right, b.bottom]; }));
    if (got !== "nothing") check(box[1][0] >= box[0][0] && box[1][1] >= box[0][1] && box[1][2] <= box[0][2] && box[1][3] <= box[0][3], `${w}: ${name}'s close button is in its card`);
    if (got !== "nothing") await page.click(".sr-x");
    check(await page.$eval(".sr-card", (n) => n.hidden), `${w}: and closes it`);
  }
  // a block we added to a stretch ourselves gives its own reason and its own length
  for (const [cnn, want] of [["9750000", /^460 ft.*joins Oak Street/], ["457000", /^410 ft.*joins the through blocks/]]) {
    await page.goto(url + "?sel=" + cnn); await ready(); await page.waitForTimeout(2000);
    const p = await page.$eval(".sr-card p", (n) => n.textContent); check(want.test(p), `${w}: ${cnn} gives its own reason (${p.slice(0, 70)})`);
  }
  // the Upper Great Highway is one closed road, whichever side is tapped, and the tunnel has the name people use
  for (const cnn of ["6436101", "6436201"]) {
    await page.goto(url + "?sel=" + cnn); await ready(); await page.waitForTimeout(1500);
    const p = await page.$eval(".sr-card p", (n) => n.textContent);
    check(/^2\.0 mi\. Closed to private cars, so it stays a bike street here\./.test(p), `${w}: Upper Great Highway ${cnn} (${p})`);
  }
  // a street closed to cars says so and offers no role; a link or a saved change that holds one still opens
  const t36 = (...c) => c.map((x) => x.toString(36)).join(".");
  for (const [cnn, name, more] of [["6436201", "Great Hwy", ""], ["7531000", "John F Kennedy Dr", ""], ["8739101", "Market St", "&map=pw&compare=1"], ["3333097", "Buchanan St", ""], ["6436201", "Great Hwy", "&t=" + t36(6436101, 6436201)]]) {
    await page.goto(url + "?sel=" + cnn + more); await ready(); await page.waitForTimeout(1500);
    const c = await page.$eval(".sr-card", (n) => n.innerText.replace(/\s+/g, " "));
    check(c.includes(name) && /Closed to private cars/.test(c) && !/more cars|fewer cars|gets busier|gets calmer|NaN|undefined/.test(c) && !(await page.$(".sr-card [data-role]")), `${w}: ${name}${more} is closed, with no role to pick (${c.slice(0, 260)})`);
  }
  check(await page.$eval("[data-edits]", (n) => n.textContent) === TAP && !/[?&]t=/.test(page.url()), `${w}: a link's change to a closed road is dropped (${new URL(page.url()).search})`);
  // one side of Market closed and the other open: each card, and the name under the pointer, gives its direction
  const cardOf = async (q) => { await page.goto(url + q); await ready(); await page.waitForTimeout(1500); return page.$eval(".sr-card", (n) => n.innerText.replace(/\s+/g, " ")); };
  for (const [cnn, head, says, roles] of [["8754201", "Market St, westbound", /720 ft\. Westbound is closed to private cars.*Eastbound is open\./, 0], ["8754101", "Market St, eastbound", /730 ft\. Eastbound is open to private cars\. Westbound is closed to them\./, 2],
    ["8737201", "Market St, westbound", /Westbound is closed/, 0], ["8737102", "Market St, eastbound", /Eastbound is open/, 3]]) {
    const c = await cardOf("?sel=" + cnn), n = await page.$$eval(".sr-card [data-role]", (l) => l.length);
    check(c.includes(head) && says.test(c) && (roles ? n >= 2 : !n), `${w}: Market ${cnn} names its direction (${n} roles; ${c.slice(0, 200)})`); if (/^8754/.test(cnn)) await shot("market-" + cnn);
  }
  const mkt = await cardOf("?sel=8748101");
  check((mkt.match(/bike street/g) || []).length === 1 && !/bound/.test(mkt), `${w}: Market's role is given once, and no direction where both sides are closed (${mkt})`);
  for (const cnn of ["7531000", "11996000", "12768000"]) { const c = await cardOf("?sel=" + cnn); check(/already the kind of bike route/.test(c) && !/aims to build/.test(c), `${w}: ${cnn} isn't still to be built (${c})`); }
  const before0 = await page.$eval("[data-net]", (n) => n.textContent), both = t36(4875101, 6436101);
  const kept = async (how) => {
    await ready(); await page.waitForFunction(() => /You changed/.test(document.querySelector("[data-edits]").textContent) && !document.querySelector(".busy"), null, { timeout: 60000 }).catch(() => {});
    const [t, n] = await page.evaluate(() => ["[data-edits]", "[data-net]"].map((s) => document.querySelector(s).textContent));
    check(t === "You changed 1 street" && n === before0 && new URL(page.url()).searchParams.get("t") === t36(4875101), `${w}: ${how} keeps its other change (${t}, ${n}, ${new URL(page.url()).search})`);
  };
  await page.goto(url + "?t=" + both); await kept("a link with a closed road");
  await page.evaluate((s) => localStorage.setItem("sfworks.street-roles.edits", s), "t=" + both); await page.goto(url); await kept("a saved change with a closed road");
  await page.evaluate(() => localStorage.clear()); await page.goto(url + "?sel=6436201"); await ready(); await page.waitForTimeout(1200);
  await shot("upper");
  await page.goto(url + "?sel=3899000"); await ready(); await page.waitForTimeout(1200);
  check(/The City calls this a main street/.test(await page.$eval(".sr-card", (n) => n.innerText)), `${w}: Charles J Brenham's reason is in plain words`); await shot("brenham");
  await page.goto(url + "?sel=3186101"); await ready(); await page.waitForTimeout(1200);
  check(await page.$eval(".sr-card h3", (n) => n.textContent) === "Broadway Tunnel", `${w}: the tunnel is ${await page.$eval(".sr-card h3", (n) => n.textContent)}`);
  if (w > 500) {
    // the name under the pointer shows over the card: point just beside it
    const c = await page.locator(".sr-card").boundingBox(), over = await page.evaluate(() => [".sr-hover", ".sr-card"].map((s) => +getComputedStyle(document.querySelector(s)).zIndex));
    check(over[0] > over[1], `${w}: the hover name draws over the card (${over})`);
    for (let y = c.y + 20; y < c.y + c.height; y += 6) { await page.mouse.move(c.x - 20, y); await page.waitForTimeout(60); if (!(await page.$eval(".sr-hover", (n) => n.hidden))) break; }
    await shot("hover-card");
  }
  await page.click(".sr-x");
  // on a laptop the card covers neither the title, Share nor the map's buttons, wherever the street and with the most to say
  const clear = async (label) => {
    if (w < 500) return;
    const hits = await page.evaluate(() => { const c = document.querySelector(".sr-card").getBoundingClientRect(), text = document.createRange(); text.selectNodeContents(document.querySelector(".sr-title h1"));
      return [["title", text], ["Share", document.querySelector(".sr-title .share-btn")], ...[...document.querySelectorAll(".sr-stage .maplibregl-ctrl-group")].map((n) => [n.textContent.trim() || "zoom", n])]
        .filter(([, n]) => { const b = n.getBoundingClientRect(); return c.left < b.right && b.left < c.right && c.top < b.bottom && b.top < c.bottom; }).map(([k]) => k); });
    check(!hits.length, `${w}: ${label}, the card covers nothing (${hits.join(", ")})`);
  };
  for (const [cnn, view] of [["4875101", ""], ["4875101", "&lat=37.7597&lng=-122.4262&z=14.2"], ["12016101", ""], ["12016101", "&lat=37.765&lng=-122.418&z=14.2&map=map6&compare=1"], ["9757000", "&lat=37.774&lng=-122.43&z=14.5"], ["4875101", "&lat=37.745&lng=-122.445&z=14.2&map=caltrans&compare=1"], ["450000", "&lat=37.765&lng=-122.43&z=13.6"]]) {
    await page.goto(url + "?sel=" + cnn + view); await ready(); await page.waitForTimeout(1500);
    check(await seen(".sr-card"), `${w}: ${cnn}${view} opens its card`); await clear(cnn + view);
  }
  // A change says first what it does to cars on the street, then to biking there, then citywide, in the card alone.
  const before = await (async () => { await page.goto(url); await ready(); await page.waitForTimeout(1500); return spot(); })();
  const where = () => page.$$eval(".sr-card [data-role]", (l) => l.map((n) => { const b = n.getBoundingClientRect(); return Math.round(b.x) + "," + Math.round(b.y); }).join(" "));
  let buttons = [];
  const change = async (cnn, role) => {
    await page.goto(url + (new URL(page.url()).search ? new URL(page.url()).search.replace(/([?&])sel=\d+/, "$1sel=" + cnn) : "?sel=" + cnn)); await ready(); await page.waitForTimeout(2500);
    buttons = [await where()]; await page.click(`.sr-card [data-role=${role}]`); buttons.push(await where());
    await page.waitForFunction(() => /\.$/.test(document.querySelector(".sr-result")?.textContent.trim() || ""), null, { timeout: 60000 }).catch(() => {});
    buttons.push(await where()); return page.evaluate(() => [...document.querySelectorAll(".sr-body > p:not(.sr-nobike), .sr-line")].map((n) => n.textContent));
  };
  const dol = await change("4875101", "through"), text = dol.join(" | "); await clear("Dolores made through"); await shot("changed");
  check(new Set(buttons).size === 1, `${w}: the role buttons stay put when pressed and counted (${[...new Set(buttons)].join(" then ")})`);
  const res = await page.$eval(".sr-result", (n) => n.textContent), weight = (q) => page.$eval(q, (n) => +getComputedStyle(n).fontWeight);
  const inside = () => page.$eval(".sr-more:not(.sr-others)", (n) => [n.open, [...n.querySelectorAll("p:not(.sr-nobike)")].map((p) => p.textContent)]);
  check(/^2\.[01] mi\. Guerrero Street and San Jose Avenue carry through traffic a block away\.$/.test(dol[0]) && dol[1] === res && dol.length === 5, `${w}: under the buttons, one result and why (${text})`);
  check(res === "Slightly fewer residents would be comfortable biking than with our network." && await weight(".sr-result") > 500 && await weight(".sr-line") < 500, `${w}: the result in bold, and the line isn't (${res})`);
  check(dol.slice(2).join(" ") === "Biking comfort on most of it is about the same as today; our network would raise it. The commute count doesn't change. We don't count the cars other streets would send here.", `${w}: then why (${dol.slice(2).join(" ")})`);
  const [isOpen, more] = await inside();
  check(!isOpen && more.length === 2 && more[1] === "Compared with our network, biking goes from stressful (3) to most stressful (4).", `${w}: the rest is behind Details, closed (${more.join(" | ")})`);
  check(more[0] === "Compared with today, this street gets busier; we can't say by how much, so the residents count assumes 4% more cars. Compared with our network, it has more cars.", `${w}: cars (${more[0]})`);
  const role3 = await page.$$eval(".sr-card [data-role]", (l) => l.map((n) => [n.localName, n.shadowRoot.querySelector("[part~=base]").getAttribute("aria-pressed") === n.getAttribute("aria-pressed"), Math.round(n.shadowRoot.querySelector("[part~=base]").getBoundingClientRect().height)].join()));
  check(role3.length === 3 && role3.every((k) => k === `wa-button,true,${w > 500 ? 28 : 44}`) && await page.$eval(".sr-more", (n) => n.localName) === "details", `${w}: the role buttons are Web Awesome's, Details is the browser's own (${role3.join("; ")})`);
  await page.click(".sr-more summary"); await page.waitForTimeout(300); await clear("details open"); await shot("details");
  check(await page.isVisible(".sr-more p"), `${w}: Details opens`); await page.click(".sr-more summary");
  check(!/\bstill\b/.test(text), `${w}: no "still"`);
  const all = () => page.$eval("[data-total]", (n) => n.textContent.trim());
  check(await hint() === "You changed 1 street" && await all() === "", `${w}: and the panel doesn't repeat it while the card is open (${await hint()}; ${await all()})`);
  // the figure, the table and the view name the reader's changes, and the original role's button says it's ours
  const named = () => page.evaluate(() => [document.querySelector(".sr-stat.lead .when span").textContent, document.querySelector(".sr-trips thead th:last-child").textContent, document.querySelector("[data-view=network]").textContent].join()), tall = () => page.evaluate(() => [".sr-stat.lead", ".sr-trips", ".sr-views"].map((q) => document.querySelector(q).offsetHeight).join()), tall1 = await tall();
  check(await page.$eval(".sr-stat.lead", (n) => [...n.querySelectorAll(".when span")].every((s) => s.getBoundingClientRect().right <= n.getBoundingClientRect().right - 8)), `${w}: the lead figure's words fit its card`);
  check(await named() === "With your changes,With your changes,How bikeable with your changes", `${w}: the figures are named for the changes (${await named()})`);
  check(await page.$$eval(".sr-ours", (l) => l.map((n) => n.textContent + n.closest("wa-button").dataset.role + n.closest("wa-button").title).join()) === "OurslocalOur role. Press to undo this street.", `${w}: the street's original role is marked`);
  await page.click(".sr-x"); check(await all() === "Slightly fewer residents would be comfortable biking than with our network. The commute count doesn't change.", `${w}: it keeps the result once the card closes (${await all()})`); await shot("closed-total");
  await page.goto(page.url().replace(/([?&])sel=\d+/, "$1") + "&sel=4875101"); await ready(); await page.waitForTimeout(2500);
  await page.click(".sr-card [data-role=local]"); await page.waitForTimeout(800);
  check(await hint() === TAP && /^With our network,With our network,How bikeable with our network$/.test(await named()) && !(await page.$(".sr-ours")), `${w}: back at its default there's no change (${await hint()}; ${await named()})`);
  check(await tall() === tall1, `${w}: naming the changes moves nothing (${tall1} then ${await tall()})`);
  await page.click(".sr-card [data-role=through]"); await page.waitForTimeout(800);
  const at2 = await page.evaluate(async () => { const el = document.getElementById("sr-map"), m = el.sfGL; el.scrollIntoView({ block: "center" });
    const S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), run = sfMap.decode(S.lines)[S.blocks.cnn.indexOf("9757000")], a = m.project(run[0]), b = m.project(run[run.length - 1]), r = el.getBoundingClientRect(); return [r.left + (a.x + b.x) / 2, r.top + (a.y + b.y) / 2]; });
  await page.click(".sr-x"); await page.waitForTimeout(300); await page.mouse.click(...at2); await page.waitForTimeout(800); await page.click(".sr-card [data-role=local]"); await page.waitForSelector(".sr-card .sr-more", { timeout: 60000 }); await page.waitForTimeout(500);
  const two = await page.evaluate(() => [...document.querySelectorAll(".sr-body > p:not(.sr-nobike), .sr-line")].map((n) => n.textContent)); await clear("a second change"); await shot("changed-two");
  const [, more2] = await inside();
  check(/calmer: diverters \(barriers that make cars turn\) keep through drivers out\.$/.test(more2[0] || ""), `${w}: a street made local says how (${more2[0]})`);
  const oak2 = [...two, ...more2].find((t) => /, biking on most of it/.test(t)) || ""; check(/^Compared with our network, biking on most of it (stays|goes from) .*, (but|and another) [\d.]+ (miles|ft) (reach|get)/.test(oak2), `${w}: and which way its blocks move (${oak2})`);
  if (w < 500) for (const s of [".sr-card .sr-pick .sr-opt", "[data-reset]", ".maplibregl-ctrl-zoom-in", ".maplibregl-ctrl-zoom-out", ".sf-reset button", ".sr-title .share-btn"]) {
    const b = await page.locator(s).first().boundingBox();
    check(b.width >= 43.5 && b.height >= 43.5, `${w}: ${s} is ${Math.round(b.width)} by ${Math.round(b.height)} px to tap`);
  }
  await page.click(".sr-x"); check(await spot() === before, `${w}: a change moves nothing beside the map (${before} then ${await spot()})`);
  if (w < 500) { await page.goto(url + "?map=map6"); await ready(); await page.waitForTimeout(600); }   // the switch shows with an official map
  if (w < 500) for (const s of ["[data-view=roles]", "wa-switch[data-cmp]", ".sr-off .ii"]) {
    const t = await page.$eval(s, (n) => { const b = n.getBoundingClientRect(), a = getComputedStyle(n, "::after"); return Math.max(b.height, a.position === "absolute" ? parseFloat(a.height) : 0); });
    check(t >= 43.5, `${w}: ${s} is ${Math.round(t)} px tall to tap`);
  }
  // This change is set against the street's own default role whatever was pressed before, and all the changes get a line
  // only where they'd say something else.
  await page.evaluate(() => localStorage.clear());
  const read = async () => { await page.waitForFunction(() => { const r = document.querySelector(".sr-result"); return r && /\.$/.test(r.textContent.trim()) && !document.querySelector(".busy"); }, null, { timeout: 60000 }); return page.evaluate(() => [".sr-result", ".sr-line", ".sr-more", "[data-total]"].map((q) => [...document.querySelectorAll(q === ".sr-more" ? ".sr-more:not(.sr-others) p" : q)].map((n) => n.textContent).join(" "))); };
  const press = async (cnn, role, q = "") => { if (cnn) { await page.goto(url + "?sel=" + cnn + q); await ready(); await page.waitForTimeout(1500); } await page.click(`.sr-card [data-role=${role}]`); await page.waitForTimeout(300); return read(); };
  const GEARY = "6070101", asLocal = await press(GEARY, "local"); await shot("geary-local");
  check(/^About [\d,]+ more commutes have a low-stress bike route than with our network\.$/.test(asLocal[0]) && /^As a local street, it gets barriers that keep through cars off, so about 0\.6 miles of it becomes low stress for biking\. Slightly more residents would be comfortable biking than with our network\. We don't count where its cars would go\.$/.test(asLocal[1]) && /Compared with our network, biking on most of it goes from most stressful \(4\) to stressful \(3\), and another 0\.6 miles reach low stress\./.test(asLocal[2]), `${w}: Geary made local names the blocks that gain, and what the count leaves out (${asLocal.join(" | ")})`);
  const off = async () => page.evaluate(() => [document.querySelector(".sr-card [data-role=bike]")?.disabled, document.querySelector(".sr-nobike")?.textContent || ""]);
  const geary = await off(); check(geary[0] && geary[1] === "Bike would match Local: the City plans no bike route on most of it.", `${w}: Geary's bike role is greyed out, with why (${geary})`);
  await page.click(".sr-card [data-role=through]"); await page.waitForTimeout(600); await press("", "local"); const again = await read();
  check(again.join() === asLocal.join(), `${w}: the same role reads the same whatever came before (${again[0]})`);
  const t = new URL(page.url()).search.replace(/^\?/, "&").replace(/&sel=\d+/, "");
  const mission = await press("9119000", "through", t); await clear("two changes"); await shot("changed-both");
  check(/commute/.test(mission.join()) && /Counted with your other changes\./.test(mission[1]) && /^Together, about [\d,]+ more commutes/.test(mission[3]), `${w}: with two changes the panel has them all (${mission.join(" | ")})`);
  // Two changes counted at once, which isn't the two cards added up, while the count runs, once the card closes and in a link.
  await page.evaluate(() => localStorage.clear()); await press("8020000", "through");
  const q1 = new URL(page.url()).search.replace(/^\?/, "&").replace(/&sel=\d+/, ""), lakeOnly = gain(editsIn(q1));
  await page.goto(url + "?sel=" + GEARY + q1); await ready(); await page.waitForTimeout(2500); await page.click(".sr-card [data-role=local]");
  const during = await all(); await read(); await page.waitForTimeout(300); const both2 = await all(), e2 = editsIn(new URL(page.url()).search), sumAll = gain(e2);
  const geOnly = gain(Object.fromEntries(Object.entries(e2).filter(([, v]) => v === "local"))), near10 = (x) => Math.round(x / 10) * 10, given = +(/about ([\d,]+) (more|fewer) commutes/i.exec(both2)?.[1] || "0").replace(",", "") * (/fewer commutes/.test(both2) ? -1 : 1);
  check(during !== "" && /^Together, about [\d,]+ /.test(both2) && Math.abs(given - sumAll) <= 5.5, `${w}: Lake and Geary together (${during}; ${both2}; the model gives ${Math.round(sumAll)}, one at a time ${Math.round(lakeOnly)} and ${Math.round(geOnly)}, ${near10(lakeOnly + geOnly)} added up)`); await shot("together");
  await page.click(".sr-x"); await page.waitForTimeout(300); check(await all() === both2 && await seen("[data-total]"), `${w}: and it stays once the card closes (${await all()})`); await shot("together-closed");
  const link2 = new URL(page.url()).search; await page.goto(url + link2); await ready(); await page.waitForFunction(() => /\.$/.test(document.querySelector("[data-total]").textContent), null, { timeout: 60000 }).catch(() => {}); check(await all() === both2, `${w}: and in a link (${await all()})`);
  // Another change that hardly counts: with the big one's card open, the panel names it and doesn't print its figures again.
  await page.evaluate(() => localStorage.clear()); await press("13309000", "through"); const q3 = new URL(page.url()).search.replace(/^\?/, "&").replace(/&sel=\d+/, "");
  const alone1 = await press("10170000", "through", q3); await page.waitForTimeout(800); const near1 = await all(); await page.click(".sr-x"); await page.waitForTimeout(500); const near2 = await all();
  check(near1 === "Nearly all from Page St." && /^Together, about 340 fewer residents/.test(near2) && /340/.test(alone1[0]), `${w}: with one street behind the total, the panel names it (${near1}; then ${near2})`);
  // Where Bike isn't a choice it's there, greyed out, with why. A bike street can always go back to Bike.
  for (const [cnn, why] of [["3566000", /^Bike: the City plans no route here\.$/], ["6574101", /^Bike would match Local: the City /], ["10170000", null]]) {
    await page.evaluate(() => localStorage.clear()); await page.goto(url + "?sel=" + cnn); await ready(); await page.waitForTimeout(1200);
    const [no, say] = await off(); check(why ? no && why.test(say) && await page.isVisible(".sr-nobike") : no === false && !say, `${w}: ${cnn}'s Bike button (${no}; ${say})`); if (cnn === "3566000") await shot("no-bike");
  }
  // Cards whose lines once read as if they disagreed: each gives the cause.
  const pageLocal = await press("10170000", "local");
  check(pageLocal[0] === "Slightly fewer residents would be comfortable biking than with our network." && /^Our network makes about 480 ft of it a new Slow Street; this change doesn't, so that part is less comfortable\. The commute count doesn't change: it's low stress for biking, as with our network\.$/.test(pageLocal[1]) && /^This street keeps the car traffic it has today\. Compared with our network, about 480 ft of it has more cars\.$/.test(pageLocal[2]), `${w}: Page made local says what it loses (${pageLocal.join(" | ")})`); await shot("page-local");
  // A bike street that only loses our network's gain says so, and a quiet street made through says what the counts leave out.
  const first = (name, role) => ST.blocks.cnn[ST.blocks.name.findIndex((n, i) => n === name && ST.roles[ST.blocks.role[i]] === role)];
  await page.evaluate(() => localStorage.clear()); const a41 = await press(first("41ST AVE", "bike"), "local"); await shot("41st-local");
  check(/^About \d{3} fewer residents would be comfortable biking than with our network\.$/.test(a41[0]) && /^Biking comfort is about the same as today, even with calmer traffic; our network would raise it\./.test(a41[1]) && !/no longer|lose/.test(a41.join()), `${w}: 41st Ave made local (${a41.join(" | ")})`);
  await page.evaluate(() => localStorage.clear()); const quiet = await press(first("ECKER ST", "local"), "through"); await shot("ecker-through");
  check(/commutes have a low-stress bike route than with our network\.$/.test(quiet[0]) && /We don't count the cars other streets would send here\.$/.test(quiet[1]), `${w}: Ecker St made through (${quiet.join(" | ")})`);
  await page.evaluate(() => localStorage.clear()); const up1 = await press("8757101", "local");
  check(/The commute count doesn't change: the same blocks are low stress as with our network\./.test(up1[1]), `${w}: Upper Market made local (${up1.join(" | ")})`);
  await page.evaluate(() => localStorage.clear()); const fif = await press(ST.blocks.cnn[ST.blocks.name.findIndex((n, i) => n === "15TH ST" && ST.roles[ST.blocks.role[i]] === "local")], "through");
  check(/his street gets busier; we can't say by how much, so the residents count assumes 4% more cars\./.test(fif[2]) && !/third/.test(fif.join()), `${w}: 15th St made through gives no percent (${fif.join(" | ")})`);
  // Dolores, Oak's last block, Franklin and Mission made through: the rating leads where no count moves, a sentence set
  // against today names our network too, and Mission doesn't say another street still carries the through traffic.
  await page.evaluate(() => localStorage.clear()); const fr = await press(ST.blocks.cnn[ST.blocks.name.findIndex((n, i) => n === "FRANKLIN ST" && ST.roles[ST.blocks.role[i]] !== "through")], "through"); await shot("franklin");
  check(/same as today; our network would raise it\./.test(fr[1]) && /We don't count the cars other streets would send here\.$/.test(fr[1]), `${w}: Franklin made through (${fr.join(" | ")})`);
  await page.evaluate(() => localStorage.clear()); const MIS = ST.blocks.cnn[ST.blocks.why.indexOf("set-mission")]; await page.goto(url + "?sel=" + MIS); await ready(); await page.waitForTimeout(1200);
  const whyM = () => page.$eval(".sr-card .sr-why", (n) => n.textContent), m0 = await whyM(); await page.click(".sr-card [data-role=through]"); await read(); const m1 = await whyM(); await shot("mission");
  check(/carries the through traffic/.test(m0) && !/carries the through|iverters/.test(m1) && /\.$/.test(m1), `${w}: Mission made through drops why it was local (${m0} then ${m1})`);
  await page.evaluate(() => localStorage.clear()); await page.goto(url + "?sel=8020000"); await ready(); await page.waitForTimeout(2500);
  check(/, so it's a bike street\.$/.test(await whyM()), `${w}: Lake says why it's a bike street (${await whyM()})`);
  // on a street its name would hide, the name sits beside the line
  const beside = await page.evaluate(() => { const m = document.getElementById("sr-map").sfGL, f = m.querySourceFeatures("sr-name")[0], p = m.project(f.geometry.coordinates); let d = 1e9; m.querySourceFeatures("sr-sel").forEach((g) => (g.geometry.type === "LineString" ? [g.geometry.coordinates] : g.geometry.coordinates).forEach((l) => l.forEach((c) => { const q = m.project(c); d = Math.min(d, Math.hypot(q.x - p.x, q.y - p.y)); }))); return Math.round(d); });
  if (w < 500) check(beside >= 12, `${w}: Lake's name is beside the street, not over it (${beside} px)`); await shot("lake-name");
  // The card has one place for a street, whatever role is pressed, with Details closed or open, and opening Details shows the reason from its first line.
  if (w > 500) for (const [cnn, view] of [["10170000", ""], ["4875101", ""], [GEARY, ""], ["9119000", ""], ["8020000", ""], ["10170000", "&lat=37.7722&lng=-122.44&z=14.5"]]) {
    await page.evaluate(() => localStorage.clear()); await page.goto(url + "?sel=" + cnn + view); await ready(); await page.waitForTimeout(1500);
    const spotOf = () => page.$eval(".sr-card", (n) => [n.offsetLeft, n.offsetTop].join()), seenAt = [await spotOf()], bad = [], can = await page.$$eval(".sr-card [data-role]:not([disabled])", (l) => l.map((n) => n.dataset.role)), home = await page.getAttribute(".sr-card [aria-pressed=true]", "data-role");
    for (const open of [false, true]) for (const r of [...can.filter((k) => k !== home), home]) {
      await page.click(`.sr-card [data-role=${r}]`); await page.waitForTimeout(150); seenAt.push(await spotOf()); if (r === home) continue; await read(); seenAt.push(await spotOf());
      if (open !== await page.$eval(".sr-more:not(.sr-others)", (n) => n.open)) { await page.click(".sr-more:not(.sr-others) summary"); await page.waitForTimeout(300); seenAt.push(await spotOf()); }
      // the title, the buttons and the result stay whole, and Details shows its first two lines; pressing another role with it open starts at the reason
      if (open) bad.push(...await page.evaluate(() => { const box = document.querySelector(".sr-rest").getBoundingClientRect(), c = document.querySelector(".sr-card").getBoundingClientRect(); return [".sr-card h3", ".sr-pick", ".sr-result"].filter((q) => { const b = document.querySelector(q).getBoundingClientRect(); return b.top < c.top || b.bottom > c.bottom; }).concat(document.querySelector(".sr-body").scrollTop ? ["body scrolled"] : [], box.bottom > document.getElementById("sr-map").getBoundingClientRect().bottom ? ["past the map"] : []); }));
    }
    await shot(`steady-${cnn}${view ? "-near" : ""}`);
    check(new Set(seenAt).size === 1 && !bad.length, `${w}: ${cnn}${view}: one place in every role, and Details leaves the title, the buttons and the result whole (${[...new Set(seenAt)].join(" then ")}; ${bad.join(" | ")})`);
    if (await page.$eval(".sr-more:not(.sr-others)", (n) => n.open).catch(() => false)) await page.click(".sr-more:not(.sr-others) summary");
  }
  // With Details closed, its line is always in view on the card, and lines that don't fit fade at their end until they're
  // scrolled to it.
  let cut = 0;
  if (w > 500) for (const [cnn, role, view] of [["10170000", "through", ""], ["9119000", "through", ""], ["5650000", "through", ""], [GEARY, "local", ""], ["8757101", "local", "&lat=37.7705&lng=-122.4235&z=15"], ["8020000", "through", "&lat=37.7862&lng=-122.472&z=15"]]) {
    await page.evaluate(() => localStorage.clear()); await press(cnn, role, view); if (await page.$eval(".sr-more:not(.sr-others)", (n) => n.open)) await page.click(".sr-more:not(.sr-others) summary"); await page.waitForTimeout(400);
    const see = () => page.evaluate(() => { const q = (x) => document.querySelector(x), b = q(".sr-more:not(.sr-others) summary").getBoundingClientRect(), c = q(".sr-card").getBoundingClientRect(), g = document.getElementById("sr-map").getBoundingClientRect(), on = document.elementFromPoint(b.left + 5, b.top + b.height / 2), l = q(".sr-lines") || q(".sr-rest");
      return { details: b.bottom <= Math.min(c.bottom, g.bottom) && !!on?.closest("summary"), more: Math.round(l.scrollHeight - l.clientHeight - l.scrollTop), fades: [...document.querySelectorAll(".sr-fade.on")].length }; });
    const a = await see(); await shot(`more-${cnn}`); await page.evaluate(() => { const l = document.querySelector(".sr-lines"); if (l) l.scrollTop = 1e4; }); await page.waitForTimeout(200); const z = await see();
    check(a.details && z.details && a.fades === (a.more > 3 ? 1 : 0) && !z.fades, `${w}: ${cnn} made ${role}${view}: Details shows, and what's cut off says so (${JSON.stringify(a)}; at the end ${JSON.stringify(z)})`); cut += a.more > 3;
  }
  if (w > 500) check(cut > 0, `${w}: and at least one of those cards has more than fits (${cut})`);
  // Geary as a local street gives one reason, and says its cars aren't followed; Valencia as a through street says why the residents hold.
  await page.evaluate(() => localStorage.clear()); const gl = await press(GEARY, "local"); await shot("geary-local-card");
  check(/^About \d+ more commutes have/.test(gl[0]) && /^As a local street, it gets barriers that keep through cars off, so about [\d.]+ miles of it becomes low stress for biking\. Slightly more residents .* We don't count where its cars would go\.$/.test(gl[1]), `${w}: Geary made local gives its reason and what's left out (${gl.join(" | ")})`);
  await page.evaluate(() => localStorage.clear()); const vt = await press("13052101", "through");
  check(vt[0] === "Our counts don't show a change." && /^It's low stress for biking, as with our network, and more cars don't change its comfort score\. We don't count the cars other streets would send here\.$/.test(vt[1]), `${w}: Valencia made through says why both counts hold (${vt.join(" | ")})`);
  // Opening Details, and pressing a role with it open, leaves the card and its buttons where they are. It scrolls inside.
  if (w > 500) for (const [cnn, other] of [[GEARY, "local"], ["8020000", "through"], ["3566000", "local"]]) for (const view of ["&lat=37.7815&lng=-122.476&z=13.6", ""]) {
    await page.evaluate(() => localStorage.clear()); await press(cnn, other, view); await page.waitForTimeout(400);
    const at = () => page.$eval(".sr-card", (n) => [n.offsetLeft, n.offsetTop].join()), p0 = await at(), o0 = await under();
    await page.click(".sr-more:not(.sr-others) summary"); await page.waitForTimeout(500); const p1 = await at();
    const head = await page.evaluate(() => { document.querySelector(".sr-rest").scrollTop = 1e4; const c = document.querySelector(".sr-card").getBoundingClientRect(), g = document.getElementById("sr-map").getBoundingClientRect(); return [".sr-card h3", ".sr-card .sr-pick", ".sr-result"].every((q) => { const b = document.querySelector(q).getBoundingClientRect(); return b.top >= c.top && b.top >= g.top && b.bottom <= Math.min(c.bottom, g.bottom); }) && document.querySelector(".sr-body").scrollTop === 0; });
    check(head, `${w}: ${cnn}${view}: the street's name, its buttons and the result stay in view with Details open and scrolled`);
    const box = await page.$eval(".sr-body", (n) => { const m = document.getElementById("sr-map").getBoundingClientRect(), d = n.querySelector(".sr-more:not(.sr-others) .sr-in"), r = n.querySelector(".sr-rest"), c = n.getBoundingClientRect(), shows = Math.round(Math.min(c.bottom, r.getBoundingClientRect().bottom, d.getBoundingClientRect().bottom) - Math.max(r.getBoundingClientRect().top, d.getBoundingClientRect().top)); r.scrollTop = 1e4; const l = d.lastElementChild.getBoundingClientRect(); return { shows, all: d.scrollHeight, end: Math.round(c.bottom - l.bottom), over: Math.round(c.bottom - m.bottom) }; }), o = await under(); await shot(`open-${cnn}${view ? "-near" : ""}`);
    check(p0 === p1 && box.shows >= Math.min(40, box.all) && box.end >= -1 && box.over < 0 && !o.hits && (!view || !o.under || o0.under), `${w}: ${cnn}${view}: Details opens in place (${p0} then ${p1}; ${JSON.stringify(box)}; ${JSON.stringify(o)})`);
    const back = other === "local" ? "through" : "local"; await page.click(`.sr-card [data-role=${back}]`); await page.waitForTimeout(700); const p2 = await at(); await page.click(`.sr-card [data-role=${other}]`); await read(); await page.waitForTimeout(500);
    check(p0 === p2 && p0 === await at(), `${w}: ${cnn}${view}: and a role pressed with it open doesn't move the card (${p0}, ${p2}, ${await at()})`);
    await page.click(".sr-more:not(.sr-others) summary").catch(() => {});
  }
  // A change made in the view of today's streets moves to the view that shows it.
  await page.evaluate(() => localStorage.clear()); await press("8020000", "through", "&view=today"); await page.waitForTimeout(500);
  await page.click("[data-view=today]"); await page.waitForTimeout(400); check(/Your changes, not included/.test(await key()), `${w}: How bikeable today says it leaves the changes out (${await key()})`); await shot("today-changed"); await page.click("[data-view=network]"); await page.waitForTimeout(400);
  check(await page.getAttribute("[data-view=network]", "aria-pressed") === "true" && new URL(page.url()).searchParams.get("view") === "network", `${w}: a change made in How bikeable today shows in our network's view (${new URL(page.url()).search})`); await shot("today-edit");
  // Each official map's one name fits the closed list.
  await page.evaluate(() => localStorage.clear());
  for (const o of SR.OFFICIAL) {
    await page.goto(url + "?map=" + o.id); await ready(); await page.waitForTimeout(600);
    const n = await page.evaluate(() => { const i = document.querySelector("wa-select[data-map]").shadowRoot.querySelector("input"); return [i.value, i.scrollWidth, i.clientWidth]; });
    check(n[0] === o.name && n[1] <= n[2] && (await title()).endsWith(o.name), `${w}: ${o.name} fits the list and is the title's name (${n}; ${await title()})`);
  }
  await shot("bsp");
  // A tap anywhere within 21 px of an (i), or on How we measured, lands on it.
  if (w < 500) { await page.goto(url); await ready(); await page.waitForTimeout(800);
    for (const q of ["#sr-off-i", "#sr-q-i", "#sr-t-i"]) { const hit = await page.$eval(q, (n) => { n.scrollIntoView({ block: "center" }); const b = n.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; const on = (a, z) => document.elementFromPoint(x + a, y + z)?.closest("button") === n, px = [...Array(43).keys()].map((k) => k - 21); return [px.filter((k) => on(k, 0)).length, px.filter((k) => on(0, k)).length]; }); check(hit.every((k) => k === 43), `${w}: ${q} takes a tap anywhere in 44 px, both ways (${hit} of 43)`); }
    const hw = await page.$eval(".sr-asof a", (n) => Math.round(n.getBoundingClientRect().height)); check(hw >= 44, `${w}: How we measured is ${hw} px to tap`);
    await page.evaluate(() => scrollTo(0, 0)); const fig = await page.$eval("[data-net]", (n) => Math.round(n.getBoundingClientRect().bottom)); check(fig <= h, `${w}: the main figure is on the first screen (${fig} of ${h})`); if (shots) await page.screenshot({ path: `${shots}/first-${w}.png` });
  }
  // For the record, which street names the basemap shows where a card is open. The picked street's name is on its card.
  if (process.argv.includes("--names")) for (const [cnn, name, lat, lng] of [["8020000", "Lake Street", 37.7862, -122.472], ["10170000", "Page Street", 37.7722, -122.44], [GEARY, "Geary Boulevard", 37.7807, -122.476]]) for (const z of ["", 13, 14, 15, 16]) {
    await page.goto(url + "?sel=" + cnn + (z ? `&lat=${lat}&lng=${lng}&z=${z}` : "")); await ready(); await page.waitForTimeout(3000);
    console.log("name ", w, name, "zoom", await page.evaluate(([name]) => { const m = document.getElementById("sr-map").sfGL, l = m.getStyle().layers.filter((x) => x.type === "symbol").map((x) => x.id), f = m.queryRenderedFeatures({ layers: l }).map((x) => x.properties.name || x.properties["name:latin"]); return [m.getZoom().toFixed(1), Object.keys(m.getStyle().sources).join("+"), f.includes(name), [...new Set(f)].filter((n) => /Street|Boulevard|Avenue/.test(n)).slice(0, 6).join(", ")].join(" | "); }, [name])); if (z === 15) await shot("name-" + cnn);
  }
  // Opening Details shows its first two lines, and closing it leaves the card at its top with the title whole.
  if (w > 500) for (const [cnn, role] of [["10170000", "through"], ["10170000", "local"], ["8020000", "through"], ["9757000", "bike"], [GEARY, "local"], ["4875101", "through"]]) {
    await page.evaluate(() => localStorage.clear()); await press(cnn, role);
    if (await page.$eval(".sr-more:not(.sr-others)", (n) => n.open)) { await page.click(".sr-more:not(.sr-others) summary"); await page.waitForTimeout(300); }
    const look = () => page.evaluate(() => { const c = document.querySelector(".sr-card").getBoundingClientRect(), g = document.getElementById("sr-map").getBoundingClientRect(), b = document.querySelector(".sr-rest").getBoundingClientRect(), d = document.querySelector(".sr-more:not(.sr-others) .sr-in"), p = d.querySelector("p").getBoundingClientRect(), sum = d.previousElementSibling.getBoundingClientRect(), h = document.querySelector(".sr-card h3").getBoundingClientRect();
      return { title: h.top >= c.top && h.top >= g.top, lines: Math.round(Math.min(b.bottom, c.bottom, g.bottom) - Math.max(p.top, b.top)), all: Math.round(p.height), summary: sum.top >= b.top - 1, scrolled: [document.querySelector(".sr-body").scrollTop, document.querySelector(".sr-rest").scrollTop] }; });
    await page.click(".sr-more:not(.sr-others) summary"); await page.waitForTimeout(400); const o = await look(); if (cnn === "10170000") await shot("details-" + role);
    check(o.title && o.summary && !o.scrolled[0] && o.lines >= Math.min(36, o.all), `${w}: ${cnn} made ${role}: opening Details shows its first lines (${JSON.stringify(o)})`);
    await page.click(".sr-more:not(.sr-others) summary"); await page.waitForTimeout(400); const z = await look();
    check(z.title && !z.scrolled[0] && !z.scrolled[1], `${w}: ${cnn} made ${role}: and closing it leaves the title whole (${JSON.stringify(z)})`); if (cnn === "10170000") await shot("details-closed-" + role);
  }
  // In both bike views a tapped street's card gives its rating, and changing the view changes it without moving a button.
  await page.evaluate(() => localStorage.clear()); await page.goto(url + "?view=today&sel=" + GEARY); await ready(); await page.waitForTimeout(1500);
  const rate = () => page.$$eval(".sr-rate", (l) => l.map((n) => n.textContent).join()), rates = [await rate()], put = [await where()]; await shot("rating-today");
  await page.click("[data-view=network]"); await page.waitForTimeout(700); if (w < 500) await page.waitForTimeout(800); rates.push(await rate());
  if (w > 500) put.push(await where());
  await page.click("[data-view=roles]"); await page.waitForTimeout(700); rates.push(await rate());
  check(/^Biking today: .*\((1|2|1 or 2|3|4)\)/.test(rates[0]) && /^Biking with our network: .*\(\d/.test(rates[1]) && rates[2] === "" && new Set(put).size === 1, `${w}: each bike view gives the street's rating (${rates.join(" | ")}; ${new Set(put).size})`);
  // Folsom, Howard and Valencia name the plan's bikeway, before a change or after one.
  for (const [name, role, says] of [["FOLSOM ST", "bike", /loses the barriers/], ["HOWARD ST", "through", /./], ["VALENCIA ST", "through", /./]]) {
    const cnn = await page.evaluate(async (n) => { const B = (await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json()).blocks, l = B.cnn.filter((c, i) => B.name[i] === n && B.plan[i] === "S"); return l[l.length >> 1]; }, name);
    await page.evaluate(() => localStorage.clear()); await page.goto(url + "?sel=" + cnn); await ready(); await page.waitForTimeout(1500);
    const top = await page.$eval(".sr-card .sr-body > p", (n) => n.textContent); await shot(name.slice(0, 6).toLowerCase()); const put = await where(), said = await press("", role), then = await page.$eval(".sr-card .sr-body > p", (n) => n.textContent), still = put === await where(); await shot(name.slice(0, 6).toLowerCase() + "-" + role);
    check(/separated bikeway/.test(top) && /separated bikeway is built in either role/.test(then) && says.test(said[1]) && still, `${w}: ${name} names its bikeway, and its buttons stay put (${still}; ${top}; ${then}; ${said.join(" | ")})`);
  }
  // The close button takes a click on its center while the card's words scroll, at the top and scrolled to the end.
  for (const [cnn, role] of [["10170000", "local"], ["10170000", "through"], ["9757000", "bike"]]) for (const end of [false, true]) {
    await page.evaluate(() => localStorage.clear()); await press(cnn, role); await page.click(".sr-more:not(.sr-others) summary"); await page.waitForTimeout(400);
    const at = await page.evaluate((end) => { const box = document.querySelector(".sr-rest"), x = document.querySelector(".sr-x"); if (end) box.scrollTop = 1e6; x.scrollIntoView({ block: "nearest" }); const b = x.getBoundingClientRect(), p = [b.left + b.width / 2, b.top + b.height / 2]; return { p, over: box.scrollHeight - box.clientHeight, moved: box.scrollTop, on: document.elementFromPoint(...p)?.className }; }, end);
    if (end && cnn === "10170000") await shot("close-" + role);
    await page.mouse.click(...at.p); await page.waitForTimeout(200);
    check(await page.$eval(".sr-card", (n) => n.hidden) && (w < 500 || cnn !== "10170000" || at.over > 0), `${w}: ${cnn} made ${role}: a click on the center of \u00d7 closes a card with ${at.over} px to scroll, ${at.moved} scrolled (${at.on})`);
  }
  // A picked stretch is one unit: closed and tapped again, from a link, or with an official map on, it's the same blocks,
  // and pressing its old role puts back only what was changed.
  await page.evaluate(() => localStorage.clear()); await page.goto(url); await ready();
  const len = () => page.$eval(".sr-card p", (n) => n.textContent.split(/[.,] /)[0]);
  const cali = async (q) => { await page.goto(url + q); await ready(); await page.waitForTimeout(1500); };
  const CALI = "3566000";
  await cali("?sel=" + CALI); const l0 = await len();
  await page.click(".sr-card [data-role=local]"); await read(); await page.click(".sr-x"); await page.waitForTimeout(600);
  const tap = await middle(CALI); await page.mouse.click(...tap); await page.waitForTimeout(900); const l1 = await len(); await read(); await shot("california-again");
  const shared = new URL(page.url()).search; await cali(shared); const l2 = await len();
  await page.click(".sr-card [data-role=through]"); await page.waitForTimeout(900);
  check(l0 === l1 && l0 === l2 && l0 === "2.1 mi" && await hint() === TAP && !/[?&][tlb]=/.test(page.url()), `${w}: California is one stretch, tapped again and shared, and its old role puts it back (${l0}, ${l1}, ${l2}; ${await hint()}; ${new URL(page.url()).search})`);
  await cali("?sel=" + GEARY); const g0 = await len(), roles0 = await page.$$eval(".sr-card [data-role]", (l) => l.map((n) => n.textContent).join());
  await cali("?map=map6&compare=1&sel=" + GEARY); const g1 = await len(), roles1 = await page.$$eval(".sr-card [data-role]", (l) => l.map((n) => n.textContent).join());
  check(g0 === g1 && roles0 === roles1, `${w}: Geary is the same stretch compared (${g0} ${roles0}; ${g1} ${roles1})`); await shot("geary-compare");
  // The map stays where the reader put it when a card opens, a role changes or details open.
  if (w > 500) for (const [q, cnn] of [["", GEARY], ["?z=14.5&lat=37.7807&lng=-122.46", GEARY], ["?z=15&lat=37.7807&lng=-122.46", GEARY]]) {
    await cali(q); const eye = () => page.evaluate(() => { const m = document.getElementById("sr-map").sfGL, c = m.getCenter(); return [c.lng.toFixed(5), c.lat.toFixed(5), m.getZoom().toFixed(2)].join(); });
    const e0 = await eye(), p = await page.evaluate(async () => { const el = document.getElementById("sr-map"), m = el.sfGL, S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), run = sfMap.decode(S.lines), g = el.getBoundingClientRect(); let best = null, low = 1e9;
      S.blocks.name.forEach((n, i) => { if (n !== "GEARY BLVD" || S.roles[S.blocks.role[i]] !== "through") return; const a = m.project(run[i][0]), b = m.project(run[i].at(-1)), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, d = Math.hypot(x - g.width / 2, y - g.height / 2); if (d < low) { low = d; best = [g.left + x, g.top + y]; } }); return best; });
    await page.mouse.click(...p); await page.waitForTimeout(900); await page.click(".sr-card [data-role=local]"); await read(); await page.click(".sr-more summary"); await page.waitForTimeout(900);
    check(await eye() === e0 && await page.$eval(".sr-card h3", (n) => n.textContent) === "Geary Blvd", `${w}: the map stays still for Geary's card${q} (${e0} then ${await eye()})`); await page.evaluate(() => localStorage.clear());
  }
  // A Slow Street says so, and its cars are SFMTA's own counts or no figure at all.
  for (const [cnn, want] of [["8020000", /SFMTA counted about 5,300 cars a day before it was a Slow Street and 820 in 2023\./], ["4118000", /We don't know how much traffic would return\./]]) {
    await page.evaluate(() => localStorage.clear()); const s = await press(cnn, "through"), top = await page.$eval(".sr-card p", (n) => n.textContent);
    check(/a Slow Street today\./.test(top) && want.test(s[2]) && !/%/.test(s.join()), `${w}: ${cnn} is a Slow Street, with no invented traffic (${top}; ${s.join(" | ")})`);
  }
  // Where the bike role keeps today's cars and the local one doesn't, the card says why.
  await page.evaluate(() => localStorage.clear());
  const upper = await press(await page.evaluate(async () => { const S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), B = S.blocks; return B.cnn[B.name.findIndex((n, i) => n === "TURK BLVD" && B.plan[i] === "S" && S.roles[B.role[i]] === "through")]; }), "bike");
  check(/The City's planned separated bikeway is built in either role(, on most of it)?\.$/.test(await page.$eval(".sr-card .sr-body > p", (n) => n.textContent)), `${w}: Turk's bike role says the bikeway comes with any role (${upper.join(" | ")})`); await shot("turk-bike");
  if (w < 500) {
    await page.goto(url); await ready(); await page.evaluate(() => document.querySelector(".sr-off").scrollIntoView({ block: "center" })); await page.click("wa-select[data-map]"); await page.waitForTimeout(600);
    const hs = await page.$$eval(".sr-off wa-option", (l) => l.map((n) => Math.round(n.getBoundingClientRect().height))); check(hs.length === 6 && Math.min(...hs) >= 44, `${w}: each choice in the list is 44 px to tap (${hs})`); await shot("list"); await page.keyboard.press("Escape");
  }
  await page.evaluate(() => localStorage.clear());
  await page.goto(url + "?sel=6436201"); await ready(); await page.waitForTimeout(1200);
  check(/^Its role is fixed because it's closed to private cars\.$/.test(await page.$eval(".sr-fixed", (n) => n.textContent)), `${w}: a closed street says its role is fixed and why`); await shot("fixed");
  await page.goto(url + "?sel=8754201"); await ready(); await page.waitForTimeout(1200);
  check(/^This side's role is fixed/.test(await page.$eval(".sr-fixed", (n) => n.textContent)), `${w}: and so does one closed side`);
  await page.evaluate(() => localStorage.clear()); await page.goto(url); await ready(); await page.waitForTimeout(1200);
  const heads = await page.$$eval(".sr-trips thead th", (l) => l.map((n) => n.textContent)), wt = await page.$$eval(".sr-trips tbody td", (l) => [...new Set(l.map((n) => getComputedStyle(n).fontWeight))]);
  check(heads.join() === "Today,With our network" && wt.length === 1, `${w}: the comfort columns are named and weigh the same (${heads}; ${wt})`);
  check(await page.isVisible(`.sr-asof a[href*="/about"]`), `${w}: How we measured shows`);
  if (w < 500) {
    const boxes = () => page.evaluate(() => ["#sr-map", ".sr-key", ".sr-edits", ".sr-net", ".sr-views", ".sr-q", ".sr-stats", ".sr-trips", ".sr-asof", ".sr-off"].map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; }));
    const y = await boxes(), order = y.every((b, i) => !i || b[0] >= y[i - 1][1]);
    check(order && y.slice(1, 7).every((b, i) => b[0] - y[i][1] <= 16), `${w}: map, key, hint, what our network means, views, commutes, comfort, How we measured, then the official maps, with no gap (${JSON.stringify(y)})`);
    check(y[4][1] <= h, `${w}: the views are on the first screen (${y[4][1]} of ${h})`);
    for (const v of ["today", "network", "roles"]) {
      const was = await page.$eval("[data-view=today]", (n) => Math.round(n.getBoundingClientRect().top + scrollY));
      await page.click(`[data-view=${v}]`); await page.waitForTimeout(300);
      const is = await page.$eval("[data-view=today]", (n) => Math.round(n.getBoundingClientRect().top + scrollY)); check(is === was, `${w}: ${v}: the views stay under the finger (${was}, ${is})`);
    }
    // with a card open the views sit well below the map, so a tap brings the recoloured map back on screen
    await page.goto(url + "?sel=" + GEARY); await ready(); await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector(".sr-views").scrollIntoView({ block: "center" })); await page.waitForTimeout(300);
    const pre = await page.$eval("#sr-map", (n) => Math.round(n.getBoundingClientRect().top)); await page.click("[data-view=network]"); await page.waitForTimeout(1500);
    const m = await page.$eval("#sr-map", (n) => { const b = n.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; });
    check(pre < 0 && m[0] >= -5 && m[1] <= h && await seen(".sr-card"), `${w}: with a card open, a view shows on the map (${pre} then ${m})`); if (shots) await page.screenshot({ path: `${shots}/view-card-${w}.png` });
    await page.click(".sr-x");
    // the key is right under the map and above the card, in every view, and a tapped street stays on screen, compared too
    for (const q of ["", "&view=today", "&view=network", "&map=map6&compare=1"]) {
      await page.goto(url + "?sel=" + GEARY + q); await ready(); await page.waitForTimeout(1200);
      const k = await page.evaluate(() => ["#sr-map", ".sr-key", ".sr-card"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.top, b.bottom].map(Math.round); }));
      check(k[1][0] >= k[0][1] && k[1][0] - k[0][1] <= 16 && k[2][0] >= k[1][1], `${w}: map, key, card${q} (${JSON.stringify(k)})`);
    }
    for (const [cnn, name] of [[GEARY, "GEARY BLVD"], ["9119000", "MISSION ST"], ["9757000", "OAK ST"]]) for (const q of ["", "?map=map6&compare=1"]) {
      await page.evaluate(() => localStorage.clear()); await page.goto(url + q); await ready(); await page.waitForTimeout(1200);
      const p = await middle(cnn); await page.mouse.click(...p); await page.waitForTimeout(1500);
      const s = await under(); check(s.seen > 0 && s.top >= 0 && await seen(".sr-card"), `${w}: ${name}${q} stays on screen when tapped (map top ${s.map}, street top ${s.top})`);
    }
  }
  // On a laptop the card never lies over its own street, close in, before a change or after, on our map or compared.
  if (w > 500) for (const q of ["", "&map=map6&compare=1"]) for (const name of ["VALENCIA ST", "GEARY BLVD", "PAGE ST", "OAK ST", "FOLSOM ST", "POLK ST", "SUNSET BLVD", "CALIFORNIA ST", "DOLORES ST", "LAKE ST", "ALEMANY BLVD", "COLUMBUS AVE", "NORIEGA ST", "BAY ST", "07TH ST"]) {
    await page.evaluate(() => localStorage.clear());
    const [cnn, lng, lat] = await page.evaluate(async (name) => {
      const S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), run = sfMap.decode(S.lines), ix = S.blocks.name.map((n, i) => (n === name ? i : -1)).filter((i) => i >= 0), i = ix[ix.length >> 1], c = run[i][run[i].length >> 1];
      return [S.blocks.cnn[i], c[0], c[1]];
    }, name);
    await page.goto(`${url}?sel=${cnn}&lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&z=15${q}`); await ready(); await page.waitForTimeout(1500);
    const a = await under(); if (/GEARY|07TH/.test(name)) await shot(`near-${name.slice(0, 5).trim()}${q ? "-compare" : ""}`);
    check(a.seen > 0 && !a.under && !a.hits, `${w}: ${name}${q} at level 15, the card is clear of it (${JSON.stringify(a)})`);
    const other = await page.$$eval(".sr-card [data-role]", (l) => l.find((b) => b.getAttribute("aria-pressed") === "false" && /through|local/.test(b.dataset.role))?.dataset.role);
    if (!other) { check(false, `${w}: ${name}${q} has a role to press`); continue; }
    await page.click(`.sr-card [data-role=${other}]`); await read(); await page.waitForTimeout(900);
    const b = await under(); if (/GEARY|NORIE/.test(name)) await shot(`near-${name.slice(0, 5)}-changed${q ? "-compare" : ""}`);
    check(b.seen > 0 && !b.under && !b.hits, `${w}: ${name}${q} made ${other}, still clear (${JSON.stringify(b)})`);
  }
  // A small change holds the figures still, however near a rounding line they sit, and the card says how they're rounded.
  const trip = () => page.$eval("[data-trip=bike]", (n) => n.textContent), net0 = () => page.$eval("[data-net]", (n) => n.textContent);
  await page.evaluate(() => localStorage.clear()); await page.goto(url); await ready();
  const figs0 = [await net0(), await trip()].join();
  const page1 = await press("10170000", "through"); await shot("page-through"); check([await net0(), await trip()].join() === figs0 && page1[0] === "About 340 fewer residents would be comfortable biking than with our network." && /^Compared with our network, .* more cars, so .* less comfortable\. About 20 fewer commutes have a low-stress bike route than with our network\./.test(page1[1]), `${w}: Page made through leads with its larger loss, and moves neither figure (${figs0}; ${await net0()}, ${await trip()}; ${page1.join(" | ")})`);
  const why0 = () => page.$$eval("[data-small]", (l) => l.map((n) => [n.textContent, getComputedStyle(n).visibility, Math.round(n.getBoundingClientRect().top + scrollY)].join())); const s1 = await why0();
  const foot = await page.$eval(".sr-trips table", (n) => n.getBoundingClientRect().bottom + scrollY);
  check(s1.length === 1 && /^Small changes don't show,visible/.test(s1[0]) && +s1[0].split(",")[2] >= Math.round(foot) - 1, `${w}: and says why once, under both (${s1.join(" | ")}; ${Math.round(foot)})`);
  await page.click(".sr-x"); await page.waitForTimeout(300); check(await all() === "About 340 fewer residents would be comfortable biking than with our network. About 20 fewer commutes have a low-stress bike route.", `${w}: the panel keeps both (${await all()})`);
  // While a count runs, neither the card nor a figure shows one from before the change. Then all three agree.
  await page.evaluate(() => localStorage.clear()); await page.goto(url + "?sel=8020000"); await ready(); await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const run = await page.evaluate(() => new Promise((done) => { const t0 = performance.now(), at = [], q = (s) => document.querySelector(s)?.textContent || ""; let gap = 0, last = t0; document.querySelector(".sr-card [data-role=through]").click(); const blocked = performance.now() - t0;
    (function look() { const now = performance.now(); gap = Math.max(gap, now - last); last = now; const s = [q(".sr-result"), q("[data-net]"), q("[data-trip=bike]")]; at.push([Math.round(now - t0), ...s]); if (/\.$/.test(s[0]) || now - t0 > 30000) return done({ blocked: Math.round(blocked), gap: Math.round(gap), took: Math.round(now - t0), at }); requestAnimationFrame(look); })(); }));
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const stale = run.at.slice(0, -1).filter(([, c, n, b], j) => c !== "Counting\u2026" || (j && run.at[j - 1][0] > 300 && (n !== "Counting\u2026" || b !== "Counting\u2026"))), end1 = run.at.at(-1);
  check(!stale.length && end1.slice(2).join() === figs0 && run.took < 10000, `${w}: slowed 4 times, the count takes ${run.took} ms, the press ${run.blocked} ms and the longest frame ${run.gap} ms, and nothing old shows meanwhile (${JSON.stringify(stale.slice(0, 2))}; ${end1.slice(1).join(" | ")})`);
  // A Slow Street made a through street takes SFMTA's index rating, on the map and in the count, until it's undone.
  await page.evaluate(() => localStorage.clear()); await page.goto(url); await ready();
  const lakeNow = () => page.evaluate(async () => { const S = await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json(), i = S.blocks.cnn.indexOf("8020000"); return document.getElementById("sr-map").sfGL.querySourceFeatures("sr").find((f) => f.properties.i === i)?.properties.s1; });
  const lake = await press("8020000", "through"), lakeOn = await lakeNow(); await shot("lake-through");
  check(/^About 410 fewer residents would be comfortable biking than with our network\.$/.test(lake[0]) && /About 210 fewer commutes have/.test(lake[1]) && /to most stressful \(4\)/.test(lake[1] + lake[2]) && lakeOn === 2, `${w}: Lake made through is rated by the index (${lake.join(" | ")}; ${lakeOn})`);
  await page.click("[data-reset]"); await page.waitForTimeout(1500);
  check([await net0(), await trip()].join() === figs0 && await lakeNow() === 0 && !(await seen(".sr-card")), `${w}: undo puts Lake and both figures back (${await net0()}, ${await trip()}; ${await lakeNow()})`);
  // The same button then puts the change back, until another change is made.
  const undo = () => page.$eval("[data-reset]", (n) => n.textContent + (n.disabled ? " off" : "")), named2 = () => page.$eval("[data-names]", (n) => n.textContent), u = [await undo()];
  await page.click("[data-reset]"); await page.waitForTimeout(1500); u.push(await undo(), await named2(), await lakeNow());
  await page.click("[data-reset]"); await page.waitForTimeout(1500); u.push(await undo());
  await press("10170000", "local"); u.push(await undo(), await named2()); await page.click(".sr-card [data-role=bike]"); await page.waitForTimeout(800); u.push(await undo());
  check(u.join() === "Restore,Undo My Changes,Lake St,2,Restore,Undo My Changes,Page St,Undo My Changes off", `${w}: Undo offers Restore until the next change, and the panel names the street (${u})`);
  check(await page.isVisible("[data-names]") === false, `${w}: and names none once it's back`);
  await page.evaluate(() => localStorage.clear());
  const polk = await press(await page.evaluate(async () => { const B = (await (await fetch(document.querySelector("link[rel=sr-streets]").href)).json()).blocks; return B.cnn[B.name.findIndex((n, i) => n === "POLK ST" && B.why[i] === "loc" && B.ft[i] > 200)]; }), "through");
  check(!/too few/.test(polk.join()) && (polk.join(" ").match(/low stress/g) || []).length <= 1, `${w}: Polk's loss isn't called too few, and it's said once that it stays low stress (${polk.join(" | ")})`);
  // The outline and its key show in every view of ours; an official map alone hides what our network means.
  for (const v of ["today", "network", "roles"]) {
    await page.click(`[data-view=${v}]`); await page.waitForTimeout(300);
    check((v === "today" ? /Your changes, not included/ : /Changed by you/).test(await key()) && await page.evaluate(() => document.getElementById("sr-map").sfGL.getLayoutProperty("sr-mine", "visibility") !== "none"), `${w}: ${v}: the change keeps its outline and key`);
  }
  check(await seen(".sr-net"), `${w}: what our network means shows with our map`);
  await page.keyboard.press("Escape"); check(await page.$eval(".sr-card", (n) => n.hidden), `${w}: Esc closes the card`);
  await page.goto(url + "?map=map6"); await ready(); await page.waitForTimeout(600); check(!(await page.isVisible(".sr-net")) && !(await page.isVisible(".sr-one")), `${w}: and not with an official map alone, nor that each street gets a role`);
  await page.goto(url + "?map=map6&compare=1"); await ready(); await page.waitForTimeout(600); check(await seen(".sr-net"), `${w}: and again once compared`);
  await page.evaluate(() => localStorage.clear());
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: no sideways scroll`);
  check(!errors.length, `${w}: no script errors ${errors.join("; ")}`);
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "street-roles-official-browser: all passed");
process.exit(fail ? 1 : 0);
