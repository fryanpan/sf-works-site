// A link to a tool reopens what the reader picked, not only the controls. Bryan, 2026-12-09, on the tools Part 1 of
// the white paper links to: "Have you audited the convenience map tool and all other tools we're releasing in Part 1 to
// make sure that all relevant state is represented in the URL and share button works?" url-state-test.mjs changes every
// control and moves every map; this test makes each tool's pick (a block, a street, a district, a crash) the way a
// reader does, opens the address it leaves in a fresh page, and checks the same thing is picked there. Pages come from
// the dev server's renderer (scripts/dev-render.mjs).
//
// Run: node tests/url-selection-browser-test.mjs [convenience|comfort|side|roles|muni|crowded|safety ...]
// Needs Playwright's Chromium and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import nodePath from "node:path";
import { chromium } from "playwright";
import vm from "node:vm";

const HERE = import.meta.dirname;
// the convenience map's route files are built at deploy time: two blocks' fixtures, stamped as this build's
const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "url-selection-routes-"));
const FIX = nodePath.join(HERE, "fixtures", "convenience-map-routes-bike-m", "routes");
for (const f of fs.readdirSync(FIX)) fs.copyFileSync(nodePath.join(FIX, f), nodePath.join(dir, f));
fs.writeFileSync(nodePath.join(dir, "version.json"), JSON.stringify({ v: JSON.parse(fs.readFileSync(nodePath.join(HERE, "..", "data", "convenience-map", "routes.json"), "utf8")).v }));
process.env.CONVENIENCE_ROUTES_DIR = dir;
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
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
await ctx.addInitScript(() => { window.__copied = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t) => { window.__copied.push(t); return Promise.resolve(); } } }); });
const wait = (p, ms) => p.waitForTimeout(ms);
async function open(url) {
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: "load" });
  await p.waitForFunction(() => [...document.querySelectorAll(".maplibregl-map")].every((m) => !m.sfGL || m.sfGL.sfLoaded), null, { timeout: 30000 }).catch(() => {});
  await wait(p, 3000);
  return p;
}
const camera = (p) => p.evaluate(() => { const m = document.querySelector(".maplibregl-map").sfGL, c = m.getCenter(); return [c.lng, c.lat, m.getZoom()]; });
const near = (a, b) => Math.abs(a[0] - b[0]) < 0.003 && Math.abs(a[1] - b[1]) < 0.003 && Math.abs(a[2] - b[2]) < 0.1;
const textOf = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, " ").trim()).join(" | "), sel);
// click the feature of these layers nearest the middle of the map
async function tap(p, layers, skip = 0, people = 1) {   // people: only spots with at least this many people hurt
  const at = await p.evaluate(({ layers, skip, people }) => {
    const el = document.querySelector(".maplibregl-map"), m = el.sfGL, r = el.getBoundingClientRect();
    const pts = m.queryRenderedFeatures({ layers: layers.filter((l) => m.getLayer(l)) }).filter((f) => people === 1 || f.properties.n >= people).map((f) => {
      const g = f.geometry, line = g.type === "MultiLineString" ? g.coordinates[0] : g.coordinates;
      let c = line;
      if (g.type !== "Point") { const k = Math.floor((line.length - 1) / 2); c = [(line[k][0] + line[k + 1][0]) / 2, (line[k][1] + line[k + 1][1]) / 2]; }
      const q = m.project(c); return { x: r.left + q.x, y: r.top + q.y };
    }).filter((q) => document.elementFromPoint(q.x, q.y)?.classList.contains("maplibregl-canvas"));
    const d = (q) => Math.hypot(q.x - r.left - r.width / 2, q.y - r.top - r.height / 2);
    return pts.sort((a, b) => d(a) - d(b))[skip];
  }, { layers, skip, people });
  if (!at) throw new Error(`nothing drawn on ${layers} to click`);
  await p.mouse.move(at.x, at.y);
  await p.mouse.click(at.x, at.y);
  await wait(p, 2500);
}
// the page's address opened fresh
const again = async (p) => open(p.url());
async function shared(p, what) {
  await p.locator("[data-share-open]:visible, button#share:visible").first().click();
  await wait(p, 400);
  const got = (await p.evaluate(() => window.__copied)).pop() || "", u = new URL(p.url());
  check(u.search + u.hash !== "" && got.endsWith(u.search + u.hash), `${what}: Share copies the view's address (${got})`);
}
const RUN = process.argv.slice(2);
async function tool(id, fn) {
  if (RUN.length && !RUN.includes(id)) return;
  try { await fn(); } catch (e) { check(false, `${id}: ${e.message.split("\n")[0]}`); }
  for (const p of ctx.pages()) await p.close();
}

await tool("convenience", async () => {
  // a link's own map view holds when the picked block's route lands, which fits the map on a tap
  const at = [-122.46, 37.75, 12.4];
  const p = await open(`${BASE}/convenience-map/?lat=${at[1]}&lng=${at[0]}&z=${at[2]}&kind=caltrain&block=0171022002`);
  await wait(p, 2500);
  check(await p.evaluate(() => /Route|min/.test(document.getElementById("panel").innerText)), "convenience: the linked block's panel is open");
  check(near(await camera(p), at), `convenience: a link with a block and a map view opens on that view (at ${(await camera(p)).map((x) => x.toFixed(3))})`);
  await shared(p, "convenience");
  const q = await open(`${BASE}/convenience-map/?kind=grocery&mode=walk_c`);
  check(new URL(q.url()).searchParams.get("mode") === "walk_c", "convenience: a link's mode stays in the address, so it can be shared on");
});

await tool("comfort", async () => {
  // the block nearest the middle of the opening view, whose tapped spot and middle show different photos
  const p = await open(`${BASE}/comfort-map/`);
  await tap(p, ["bike"]);
  await wait(p, 2000);
  const photos = await textOf(p, "#panel .mly-b");
  check(photos !== "", `comfort: the tapped block shows its photos (${photos})`);
  const q = await again(p);
  await wait(q, 1500);
  const q2 = await textOf(q, "#panel .mly-b");
  check(q2 === photos, `comfort: a link to a tapped block shows the photos of the spot tapped (${q2})`);
  const c = await open(`${BASE}/comfort-map/?mode=walk&corner=3449&z=16.60&lat=37.76346&lng=-122.43526`);
  await wait(c, 1500);
  await c.locator("#panel details.xing summary").nth(1).click();
  await wait(c, 1200);
  await shared(c, "comfort");
  const d = await again(c);
  await wait(d, 1500);
  check((await d.evaluate(() => [...document.querySelectorAll("#panel details.xing")].map((x) => x.open))).join() === (await c.evaluate(() => [...document.querySelectorAll("#panel details.xing")].map((x) => x.open))).join(), "comfort: a crossing's open reasons reopen from the link");
  await d.locator("#panel details.xing summary").nth(1).click();
  await wait(d, 1200);
  check(!new URL(d.url()).searchParams.get("x"), "comfort: closing the crossing's reasons takes it out of the address");
});

await tool("side", async () => {
  const p = await open(`${BASE}/side-street-traffic/?v=-122.4153,37.7607,15.50`);
  await tap(p, ["st"]);
  const card = await textOf(p, ".maplibregl-popup-content");
  check(card !== "", `side-street traffic: a tap opens a block's card (${card.slice(0, 50)})`);
  await shared(p, "side-street traffic");
  const q = await again(p);
  check(await textOf(q, ".maplibregl-popup-content") === card, `side-street traffic: the block's card reopens from the link (${(await textOf(q, ".maplibregl-popup-content")).slice(0, 50)})`);
  await tap(q, ["st"], 6);
  const two = await textOf(q, ".maplibregl-popup-content");
  check(two !== "" && two !== card, "side-street traffic: a tap on a second block swaps the card");
  const r = await again(q);
  check(await textOf(r, ".maplibregl-popup-content") === two, "side-street traffic: the second block's card reopens from its link");
  await r.locator(".maplibregl-popup-close-button").click();
  await wait(r, 500);
  check(!new URL(r.url()).searchParams.get("pin"), "side-street traffic: closing the card takes it out of the address");
});

await tool("roles", async () => {
  const p = await open(`${BASE}/street-roles/?lat=37.7561&lng=-122.4156&z=15.00`);
  await tap(p, ["sr-hit"]);
  const card = await textOf(p, ".sr-card");
  check(card !== "", `street roles: a tap opens a street's card (${card.slice(0, 50)})`);
  await shared(p, "street roles");
  const q = await again(p);
  check(await textOf(q, ".sr-card") === card, `street roles: the street's card reopens from the link (${(await textOf(q, ".sr-card")).slice(0, 50)})`);
  await q.locator(".sr-x").click();
  await wait(q, 500);
  check(!new URL(q.url()).searchParams.get("sel"), "street roles: closing the card takes it out of the address");
});

await tool("muni", async () => {
  const p = await open(`${BASE}/muni/?area=hood`);
  const pick = (g, n) => p.evaluate(({ g, n }) => {
    const box = document.querySelector(`.mc-unit:not([hidden]) .mc-rider[data-group="${g}"]`);
    box.previousElementSibling.querySelectorAll(".mc-map")[n].querySelector("[data-d]").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }, { g, n });
  const shown = (q) => q.evaluate(() => [...document.querySelectorAll(".mc-rider")].map((b) => [...b.previousElementSibling.querySelectorAll(".mc-map")].map((m) => +m.classList.contains("has-flow")).join("") + " " + (b.querySelector(".rp h4, .rp b, .rp strong")?.textContent || "")).join(" | "));
  await pick("commute", 1);
  await wait(p, 2000);
  const one = await shown(p);
  check(/1/.test(one), `muni: a click on a neighborhood draws its riders' trips (${one})`);
  const q = await again(p);
  check(await shown(q) === one, `muni: the neighborhood's trips reopen on the same map from the link (${await shown(q)})`);
  await shared(q, "muni");
  check(await shown(q) === one, "muni: pressing Share keeps the neighborhood picked");
  await pick("school", 0);   // a pick in the other row closes the first
  await wait(p, 2000);
  const two = await shown(p), r = await again(p);
  check(/1/.test(two) && two !== one && await shown(r) === two, "muni: a pick in the school row reopens from its link");
  await r.evaluate(() => document.querySelector("h1").click());
  await wait(r, 400);
  check(!new URL(r.url()).searchParams.get("pick"), "muni: clearing the pick takes it out of the address");
});

await tool("crowded", async () => {
  const p = await open(`${BASE}/muni/crowded-trips/`);
  await p.locator(".cct-group button").nth(1).click();
  await wait(p, 800);
  await tap(p, ["cc"]);
  await p.mouse.move(5, 5);
  await wait(p, 1500);
  const panel = await textOf(p, ".cct-panel"), cam = await camera(p);
  const q = await again(p);
  await wait(q, 1500);
  check(/Close/.test(panel) && await textOf(q, ".cct-panel") === panel, `crowded trips: the neighborhood picked reopens from the link (${(await textOf(q, ".cct-panel")).slice(0, 40)})`);
  check(near(await camera(q), cam), "crowded trips: the map's view reopens from the link");
  await shared(q, "crowded trips");
  const s = await open(`${BASE}/muni/crowded-trips/?story=1`);
  check(await s.locator("#share:visible").count() === 0, "crowded trips: a story's frame shows no Share button");
});

await tool("safety", async () => {
  const box = vm.createContext({});
  vm.runInContext(fs.readFileSync(nodePath.join(HERE, "..", "src", "safety-map", "state.js"), "utf8"), box);
  const S = box.SafetyMapState;
  const st = S.merge(S.DEFAULTS, { view: "stress", pin: [-122.41901, 37.77001] });
  check(JSON.stringify(S.fromHash(S.toHash(st))) === JSON.stringify(st) && /pin=/.test(S.toHash(st)), "street safety: a tapped street is part of the address");
  const p = await open(`${BASE}/street-safety/`);
  await p.mouse.click(800, 420);   // zoomed out, a tap on the heat map zooms in
  await wait(p, 1800);
  const cam = await camera(p);
  check(cam[2] > 14, "street safety: a tap on the heat map zooms in");
  check(near(await camera(await again(p)), cam), "street safety: the view a tap zoomed to reopens from the link");
  // a corner with several crashes: the one paged to reopens
  const c = await open(`${BASE}/street-safety/#at=-122.41300,37.78300,16.50`);
  await wait(c, 2000);
  for (let k = 0; k < 10 && !(await c.locator(".cc-next").isVisible()); k++) await tap(c, ["fan"], k, 2).catch(() => {});
  await c.locator(".cc-next").click();
  await wait(c, 2000);
  const count = await textOf(c, ".cc-count");
  check(/^2 of /.test(count), `street safety: Next pages to a corner's second crash (${count})`);
  const c2 = await again(c);
  await wait(c2, 3000);
  check(await textOf(c2, ".cc-count") === count, `street safety: the crash paged to reopens from the link (${await textOf(c2, ".cc-count")})`);
  await c.close(); await c2.close();
  for (const [view, layers] of [["stress", ["stress-est", "stress-mod", "stress-meas"]], ["through", ["through", "through-low"]], ["crime", ["crime-dots"]]]) {
    const a = await open(`${BASE}/street-safety/#view=${view}&at=-122.41900,37.77000,15.50`);
    await wait(a, 2000);
    await tap(a, layers);
    const card = await textOf(a, ".maplibregl-popup-content");
    check(card !== "", `street safety, ${view}: a tap opens a card (${card.slice(0, 40)})`);
    const b = await again(a);
    await wait(b, 3000);
    check(await textOf(b, ".maplibregl-popup-content") === card, `street safety, ${view}: the card reopens from the link (${(await textOf(b, ".maplibregl-popup-content")).slice(0, 40)})`);
    if (view === "stress") {
      await tap(b, layers, 5);
      const two = await textOf(b, ".maplibregl-popup-content");
      check(two !== "" && two !== card, "street safety: a tap on a second street swaps the card");
      await shared(b, "street safety");
      await b.locator(".maplibregl-popup-close-button").click();
      await wait(b, 700);
      check(!/pin=/.test(b.url()), "street safety: closing the card takes it out of the address");
    }
    await a.close(); await b.close();
  }
});

await browser.close();
server.close();
console.log(failed ? `url-selection: ${failed} failed` : "url-selection: every pick reopens from its link");
if (failed) process.exit(1);
// The Street Safety map's own two suites go with its links, in the checks' job with the room for them.
if (!process.argv.slice(2).length || process.argv.includes("safety")) {
  // A tapped crash clear of the card, the date by layer, the count under a hovered bar, the chart's label, the Area list.
  await import("./street-safety-map-agrees-browser-test.mjs");
  // Each layer's folded chart and filters, headline and key, the cards, the ring on a tapped crash, the card clear of Share.
  await import("./street-safety-clear-layers-browser-test.mjs");
}
process.exit(0);
