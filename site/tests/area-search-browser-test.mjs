// The area search takes everyday neighborhood names in every tool that has one: the Muni planner, the Street Safety map, the
// rush-hour traffic map and the comfort map. In a real browser: "dogpatch" and Enter picks Potrero Hill, whose row says why;
// "sunset" shows Inner Sunset and Sunset/Parkside, and Enter marks the first and picks nothing. The names themselves are
// checked in area-names-test.mjs.
//
// Run: node tests/area-search-browser-test.mjs. Needs Playwright's Chromium and the network (Web Awesome and MapLibre).
import http from "node:http";
import { chromium } from "playwright";

const dev = await import("../scripts/dev-render.mjs");
const server = http.createServer(async (req, res) => {
  const r = await dev.respond(new Request("http://x" + req.url + (req.url.includes("?") ? "&" : "?") + "noreload"));
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${server.address().port}/transportation`;
let failed = 0;
const check = (ok, what) => { if (ok) console.log(`ok   ${what}`); else { failed++; console.error(`FAIL ${what}`); } };
const browser = await chromium.launch();
const SHARED = { open: "#ss-area-btn", find: "#ss-area-find", opts: "#ss-area-list .ss-opt", on: "ss-active", label: "[data-area-label]" };
const COMFORT = { open: "#dist", find: "#dist-find", opts: "#dist-list .area-opt", on: "act", label: "#dist-name" };
for (const [path, S] of [["muni/area-planner", SHARED], ["street-safety", SHARED], ["side-street-traffic", SHARED], ["comfort-map", COMFORT]]) for (const width of [1366, 390]) {
  const p = await browser.newPage({ viewport: { width, height: width > 400 ? 768 : 844 } }), L = `${path}, ${width}px`;
  try {
    await p.goto(`${BASE}/${path}/`, { waitUntil: "load" });
    await p.waitForFunction((s) => document.querySelectorAll(s).length > 40, S.opts, { timeout: 30000 });
    await p.waitForFunction((own) => own ? window.__ready >= 2 : !!customElements.get("wa-popover"), S === COMFORT, { timeout: 90000 });   // the comfort map takes a pick once it has drawn
    if (!await p.locator(S.open).isVisible()) await p.locator("[data-toggle]:visible").first().click();   // the Street Safety map's filters on a phone
    const look = () => p.evaluate(({ opts, on, label }) => ({ rows: [...document.querySelectorAll(opts)].filter((o) => o.getClientRects().length).map((o) => o.textContent.replace(/\s+/g, " ").trim()), marked: [...document.querySelectorAll(opts)].filter((o) => o.classList.contains(on)).map((o) => o.textContent.replace(/\s+/g, " ").trim()), label: document.querySelector(label).textContent }), S);
    const type = async (q) => { if (!await p.locator(S.find).isVisible()) { await p.locator(S.open).click(); await p.locator(S.find).waitFor({ state: "visible", timeout: 10000 }); await p.waitForTimeout(500); } await p.locator(S.find).fill(q); return look(); };
    const before = (await look()).label, two = await type("sunset"); await p.locator(S.find).press("Enter"); const after = await look();
    check(String(two.rows) === "Inner Sunset,Sunset/Parkside" && !two.marked.length && after.label === before && String(after.rows) === String(two.rows) && String(after.marked) === "Inner Sunset", `${L}: "sunset" shows ${two.rows}; Enter marks ${after.marked} and the map stays on ${after.label}`);
    const one = await type("dogpatch"); check(String(one.rows) === "Potrero Hill includes Dogpatch" && one.marked.length === 1, `${L}: "dogpatch" finds "${one.rows}"`);
    await p.locator(S.find).press("Enter"); await p.waitForFunction(({ label }) => document.querySelector(label).textContent === "Potrero Hill", S, { timeout: 10000 }).catch(() => {});
    check((await look()).label === "Potrero Hill", `${L}: and Enter picks it, by its own name ("${(await look()).label}")`);
  } catch (e) { check(false, `${L}: ${e.message.split("\n")[0]}`); }
  await p.close();
}
await browser.close(); server.close();
if (failed) { console.log(`${failed} failed`); process.exit(1); }
