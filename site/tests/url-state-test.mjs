// Every tool keeps its view in its URL and has a share button that copies that URL. Bryan, by voice, 2026-12-06:
// "Please make sure all tools keep URL state and have share buttons for sharing specific views. Please add this to our
// conventions and make sure it's checked. And let's follow the same conventions for links." The convention is rule 18
// of docs/product/tool-ux-guidelines.md in the research repo.
//
// The tool pages are the ones tests/tool-pages.mjs lists (the same list early-preview-test.mjs reads, so a new tool is
// covered here as soon as it gets its label), rendered as the build renders them (scripts/site-files.mjs) and served
// from memory. One page of each kind is opened: the tool's own page, each page beside it, and the first of a folder
// of many pages made from one template (one Muni line, one bike project). In Chromium at a laptop's width, each page is checked for:
//
//   1. share: a Share button in the page's top right, which copies the address in the browser bar (the clipboard is
//      read back) and shows it.
//   2. controls: each main control on the page (a menu, a checkbox, a radio group, a slider, a pressed-button group, a
//      tab list) is changed as a reader would change it. The URL must change, and the page opened fresh at that URL
//      must show the control as it was left.
//   3. map: each interactive map is moved and zoomed. The URL must change, and the page opened fresh at that URL must
//      show the same centre and zoom.
//   4. selection: on a tool with a SELECT step below (tap a block, pick a project), the selection must change the URL
//      and come back on a fresh open.
//
// A failure names the page and the control that didn't survive. A control that is not part of the view (a "show the
// method" toggle, say) goes in EXEMPT with the reason; the list is the place a reviewer reads to see what was let off.
//
// Then the links: every link in the rendered site to a tool page that carries a query string must use only parameter
// names that tool reads (READS below, collected from each tool's own state code by reading which names the page
// script asks URLSearchParams for), so an article link can't silently open the default view.
//
// Run: node tests/url-state-test.mjs [--list] [path ...]. --list prints the controls found without changing them; one
// or more paths limit the run to those pages. Needs Playwright's Chromium: npx playwright install chromium.

import http from "node:http";
import { chromium } from "playwright";
import { siteFiles } from "../scripts/site-files.mjs";
import { ORIGIN } from "../src/layout.mjs";
import { TOOLS, notTool } from "./tool-pages.mjs";

const args = process.argv.slice(2);
const LIST = args.includes("--list");
const ONLY = args.filter((a) => a.startsWith("/"));
// --shard i/n opens every nth tool page, starting at the ith, so CI can split the pages over n machines; the first
// shard also checks the links.
const [shardI, shardN] = args.includes("--shard") ? args[args.indexOf("--shard") + 1].split("/").map(Number) : [1, 1];
if (!(shardN >= 1 && shardI >= 1 && shardI <= shardN)) throw new Error("--shard wants i/n with 1 <= i <= n");

// Controls that are not part of a shareable view, by page and the control's name as this test prints it. Each with
// its reason.
const EXEMPT = {
  // An action, not a setting: picking a fix adds it to the stack and the menu goes back to "Add a fix". The stack it
  // builds is in the URL (st=), and the reload check on the other controls carries it.
  "/transportation/fix-explorer": { "menu #addSel": "adds a fix to the stack, then resets" },
};

// A tool's selection step: select one item the way a reader would, and return a short name for it. Optional; a map
// tool without one is still checked for its controls and its map view.
const SELECT = {
};

// -- the site, served from memory --------------------------------------------------------------------------------
const pathOf = (file) => "/" + file.replace(/(^|\/)index\.html$/, "").replace(/\/$/, "");
const files = new Map();
const all = await siteFiles();
for (const f of all) {
  const body = typeof f.body === "string" ? Buffer.from(f.body) : f.body;
  files.set("/" + f.file, body);
}
const typeOf = (p) => (/\.json$/.test(p) ? "application/json" : /\.m?js$/.test(p) ? "text/javascript" : /\.css$/.test(p) ? "text/css"
  : /\.svg$/.test(p) ? "image/svg+xml" : /\.png$/.test(p) ? "image/png" : /\.pbf$/.test(p) ? "application/x-protobuf" : "text/html; charset=utf-8");
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let body = files.get(p);
  if (!body) body = files.get(p.replace(/\/?$/, "/index.html")), p = p.replace(/\/?$/, "/index.html");
  if (!body) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": typeOf(p), "cache-control": "no-store" });
  res.end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port;

// The pages to open: each tool's own page, and the first page of each folder under it.
const under = (p, h) => p === h || p.startsWith(`${h}/`);
const htmlPages = all
  .filter((f) => f.file.endsWith(".html") && typeof f.body === "string")
  .map((f) => ({ path: pathOf(f.file), html: f.body }))
  .filter((p) => !/http-equiv="refresh"/.test(p.html) && !notTool(p));
// A folder of more than MANY pages is one template filled per item (a Muni line, a bike project): one of them stands
// for the rest. A smaller folder holds pages of different kinds, and each is opened.
const MANY = 5;
const toolPages = [];
const seen = new Set();
for (const t of TOOLS) {
  const mine = htmlPages.filter((x) => under(x.path, t)).sort((a, b) => a.path.localeCompare(b.path));
  const folder = (p) => p.replace(/\/[^/]+$/, "");
  for (const p of mine) {
    if (seen.has(p.path)) continue;
    const kin = mine.filter((x) => x.path !== t && folder(x.path) === folder(p.path));
    if (p.path !== t && kin.length > MANY && kin.some((x) => seen.has(x.path))) continue;
    seen.add(p.path);
    toolPages.push({ tool: t, path: p.path, html: p.html });
  }
}

// -- checks ------------------------------------------------------------------------------------------------------
let failures = 0, passes = 0;
const fails = [];
function check(ok, what) { if (ok) passes++; else { failures++; fails.push(what); console.log("  FAIL " + what); } }

// The address a reader would share: the page's own address on sf-works.org, the query and the fragment.
const here = (page) => page.evaluate(() => location.search + location.hash);
const settle = (page, ms = 700) => page.waitForTimeout(ms);
async function open(page, url) {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  // menus and sliders are web components: until each is defined, its value reads undefined
  await page.waitForFunction(() => !document.querySelector(":is(wa-select, wa-option, wa-checkbox, wa-switch, wa-slider, sl-select, sl-option, sl-checkbox, sl-switch, sl-range):not(:defined)"), null, { timeout: 30000 })
    .catch(() => check(false, `${url}: its menus and sliders didn't load within 30 seconds`));
  // maps finish their first draw
  await page.waitForFunction(() => [...document.querySelectorAll(".maplibregl-map")].every((m) => !m.sfGL || m.sfGL.sfLoaded || m.sfGL.sfGone), null, { timeout: 30000 }).catch(() => {});
  await settle(page, 900);
}

// The page's main controls, each with a name (its label, id or name) and its current value. Chrome is left out: the
// masthead, the share and feedback buttons, the map's own zoom buttons, and the phone's condensed control bar.
function controls() {
  const CHROME = "header.masthead, footer, .share-wrap, #share, #cbar, .crumbs, .maplibregl-ctrl, claude-feedback-widget, [data-feedback-open], .site-nav, dialog:not([open])";
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const ok = (e) => !e.closest(CHROME) && !e.disabled && !e.closest("[hidden]") && (visible(e) || (e.type === "radio" || e.type === "checkbox") && e.closest("label") && visible(e.closest("label")));
  const text = (s) => (s || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const labelOf = (e) => {
    if (e.getAttribute("aria-label")) return text(e.getAttribute("aria-label"));
    if (e.id) { const l = document.querySelector(`label[for="${CSS.escape(e.id)}"]`); if (l && text(l.innerText)) return text(l.innerText); }
    const wrap = e.closest("label"); if (wrap && text(wrap.innerText)) return text(wrap.innerText);
    if (e.getAttribute("label")) return text(e.getAttribute("label"));
    return text(e.innerText || e.value || e.name || e.id);
  };
  const out = [];
  const used = new Set();
  const add = (c) => { let k = c.key, n = 2; while (used.has(k)) k = `${c.key} #${n++}`; used.add(k); c.key = k; out.push(c); };
  const idOf = (e) => e.id ? `#${e.id}` : e.name ? `[name=${e.name}]` : "";
  // menus
  document.querySelectorAll("select, sl-select, wa-select").forEach((e) => {
    if (!ok(e)) return;
    const opts = e.tagName === "SELECT" ? [...e.options].filter((o) => !o.disabled).map((o) => o.value) : [...e.querySelectorAll("sl-option, wa-option")].filter((o) => !o.disabled).map((o) => o.value);
    if (opts.length < 2) return;
    add({ el: e, kind: "menu", key: `menu ${idOf(e) || labelOf(e)}`, label: labelOf(e), value: String(e.value), opts });
  });
  // checkboxes, one control each
  document.querySelectorAll('input[type="checkbox"], sl-checkbox, sl-switch, wa-checkbox, wa-switch').forEach((e) => {
    if (!ok(e)) return;
    add({ el: e, kind: "check", key: `checkbox ${idOf(e) || labelOf(e)}`, label: labelOf(e), value: String(!!e.checked) });
  });
  // radio groups, one control per group
  const groups = new Map();
  document.querySelectorAll('input[type="radio"]').forEach((e) => { if (ok(e)) { const g = e.name || idOf(e.parentElement); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(e); } });
  for (const [g, es] of groups) {
    if (es.length < 2) continue;
    const on = es.find((e) => e.checked);
    const legend = es[0].closest("fieldset")?.querySelector("legend");
    add({ el: es, kind: "radio", key: `radio group ${g}`, label: text(legend?.innerText) || g, value: on ? on.value : "", opts: es.map((e) => e.value) });
  }
  // sliders
  document.querySelectorAll('input[type="range"], sl-range, wa-slider').forEach((e) => {
    if (!ok(e)) return;
    // a two-thumb slider (wa-slider range) reads as "from-to"
    const two = e.hasAttribute("range");
    add({ el: e, kind: "range", two, key: `slider ${idOf(e) || labelOf(e)}`, label: labelOf(e), value: two ? `${e.minValue}-${e.maxValue}` : String(e.value), min: +e.min || 0, max: +e.max || 100, step: +e.step || 1 });
  });
  // pressed-button groups and tab lists: buttons with aria-pressed or role=tab / role=radio under one parent
  const bgroups = new Map();
  document.querySelectorAll('button[aria-pressed], [role="tab"], [role="radio"]:not(input)').forEach((e) => {
    if (!ok(e)) return;
    const p = e.closest('[role="tablist"], [role="radiogroup"], [role="group"], fieldset') || e.parentElement;
    if (!bgroups.has(p)) bgroups.set(p, []);
    bgroups.get(p).push(e);
  });
  for (const [p, es] of bgroups) {
    if (es.length < 2) continue;
    const on = es.findIndex((e) => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-selected") === "true" || e.getAttribute("aria-checked") === "true");
    const name = p.getAttribute("aria-label") || (p.id ? `#${p.id}` : es.map((e) => text(e.innerText)).join("/"));
    add({ el: es, kind: "buttons", key: `buttons ${text(name)}`, label: text(name), value: String(on), opts: es.map((e) => text(e.innerText)) });
  }
  return out;
}

// Change control c to a new value as a reader would. Returns the value it was set to, or null if it couldn't be.
async function change(page, c) {
  return page.evaluate(async (c) => {
    // find the control again by the same walk
    const found = window.__urlState().find((x) => x.key === c.key);
    if (!found) return null;
    const el = found.el;
    const fire = (e, ...types) => types.forEach((t) => e.dispatchEvent(new Event(t, { bubbles: true })));
    if (c.kind === "menu") {
      const v = c.opts.find((o) => o !== c.value);
      el.value = v;
      fire(el, "input", "change", "sl-change", "sl-input");
      return v;
    }
    if (c.kind === "check") { el.click(); return String(!!el.checked); }
    if (c.kind === "radio") {
      const v = c.opts.find((o) => o !== c.value);
      const r = el.find((x) => x.value === v);
      if (!r) return null;
      r.click();
      return v;
    }
    if (c.kind === "range" && c.two) {
      // move the lower thumb a third of the way up
      const hi = +el.maxValue, lo = Math.min(hi - (c.step || 1), Math.round(c.min + (hi - c.min) / 3));
      if (lo === +el.minValue) return null;
      el.minValue = lo;
      fire(el, "input", "change");
      return `${el.minValue}-${el.maxValue}`;
    }
    if (c.kind === "range") {
      const cur = +c.value, step = c.step || 1;
      let v = cur + step * Math.max(1, Math.round((c.max - c.min) / step / 3));
      if (v > c.max) v = cur - step * Math.max(1, Math.round((c.max - c.min) / step / 3));
      if (v < c.min) v = c.min === cur ? c.max : c.min;
      // a native slider takes the new value through its setter, as a drag would
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
      if (set && set.set) set.set.call(el, String(v)); else el.value = String(v);
      fire(el, "input", "change", "sl-input", "sl-change");
      return String(el.value);
    }
    if (c.kind === "buttons") {
      const i = c.opts.findIndex((_, j) => String(j) !== c.value);
      el[i].click();
      return String(i);
    }
    return null;
  }, c);
}

// Install the control walk in the page: __urlState() returns the controls with their elements.
const install = (page) => page.evaluate(`window.__urlState = ${controls.toString()};`);
const walk = async (page) => { await install(page); return page.evaluate(() => window.__urlState().map(({ el, ...c }) => c)); };

// -- the map views -----------------------------------------------------------------------------------------------
const mapViews = (page) => page.evaluate(() => [...document.querySelectorAll(".maplibregl-map")]
  .map((m, i) => {
    // shown, and not covered by something else at its centre (a grid of small maps drawn over it, say)
    m.scrollIntoView({ block: "center" });
    const r = m.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { i, id: m.id, ok: !!(m.sfGL && m.sfGL.sfLoaded && m.sfGL.dragPan && m.sfGL.dragPan.isEnabled()) && r.width > 0 && !!top && m.contains(top) };
  })
  .filter((m) => m.ok)
  .map((m) => { const g = document.querySelectorAll(".maplibregl-map")[m.i].sfGL; const c = g.getCenter(); return { i: m.i, id: m.id, lng: c.lng, lat: c.lat, zoom: g.getZoom() }; }));

// A reader's move: drag the map with the mouse, then zoom in with Ctrl and the wheel, so the map sees real gestures (a tool may
// keep only the reader's own moves, not its own flights, in the URL).
async function moveMap(page, i) {
  const box = await page.evaluate((i) => {
    const m = document.querySelectorAll(".maplibregl-map")[i];
    m.scrollIntoView({ block: "center" });
    const r = m.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }, i);
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(cx - 15 * k, cy - 8 * k);
  await page.mouse.up();
  await settle(page, 500);
  // zoom in with the wheel and Ctrl held, as a trackpad pinch sends it (the site's maps leave a plain wheel to the page)
  await page.mouse.move(cx, cy);
  await page.keyboard.down("Control");
  for (let k = 0; k < 3; k++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(60); }
  await page.keyboard.up("Control");
  await settle(page, 800);
  return page.evaluate((i) => {
    const g = document.querySelectorAll(".maplibregl-map")[i].sfGL;
    const c = g.getCenter();
    return { lng: c.lng, lat: c.lat, zoom: g.getZoom() };
  }, i);
}

// -- the run -----------------------------------------------------------------------------------------------------
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ["clipboard-read", "clipboard-write"] });
const pages = (ONLY.length ? toolPages.filter((p) => ONLY.some((o) => p.path === o || p.tool === o)) : toolPages).filter((_, j) => j % shardN === shardI - 1);
console.log(`url-state-test: ${pages.length} tool pages (${pages.map((p) => p.path).join(", ")})`);

for (const tp of pages) {
  const P = tp.path;
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, BASE + P);
  const cs = await walk(page);
  if (LIST) {
    console.log(`\n${P}`);
    for (const c of cs) console.log(`  ${c.key}  = ${c.value}`);
    for (const m of await mapViews(page)) console.log(`  map ${m.id || m.i}  @ ${m.lng.toFixed(4)},${m.lat.toFixed(4)} z${m.zoom.toFixed(2)}`);
    await page.close();
    continue;
  }

  // 1. the share button, top right, copies the address. The site's pages draw it in the masthead (layout.mjs,
  // [data-share-open]); a tool page written whole by its generator draws its own, #share.
  const share = page.locator("[data-share-open], button#share").first();
  if (!(await share.count())) check(false, `${P}: no Share button (layout.mjs page() draws one at the top right; a generated tool page draws button#share)`);
  else {
    // or, on a full-screen map tool, beside its title, in the title's row (maplibre.mjs .map-title-row)
    const box = await share.boundingBox(), besideTitle = await share.evaluate((e) => !!e.closest(".map-title-row"));
    check(box && box.y < 260 && (box.x + box.width > 1366 * 0.6 || besideTitle), `${P}: the Share button is at the page's top right or beside its title (at ${box ? `${Math.round(box.x)},${Math.round(box.y)}` : "nowhere"})`);
  }
  const shareCopies = async (when) => {
    if (!(await share.count())) return;
    // the address in the bar, as the page's own (local) address or as the same address on sf-works.org
    const at = await page.evaluate(() => ({ origin: location.origin, path: location.pathname, search: location.search, hash: location.hash }));
    const search = at.search.replace(/[?&]cw-embed=1(?=&|$)/, "").replace(/^&/, "?");
    const local = at.origin + at.path + search + at.hash, live = ORIGIN + at.path + search + at.hash;
    const norm = (x) => x.replace(/\/(?=[?#]|$)/, "");
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await share.click();
    await settle(page, 400);
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    check([local, live].map(norm).includes(norm(copied)), `${P}: Share copies the current address ${when} (copied "${copied}", want "${live}")`);
    if (await page.locator("[data-share-url]").count()) {
      const shown = (await page.locator("[data-share-url]").first().textContent()).trim();
      check(norm(shown) === norm(live), `${P}: Share shows the current address ${when} (shows "${shown}", want "${live}")`);
    }
    await page.keyboard.press("Escape");
  };
  await shareCopies("on opening");

  // 2. each control changes the URL, and comes back from it
  let changedOne = false;
  for (const c of cs) {
    const name = `${c.key}${c.label && !c.key.includes(c.label) ? ` ("${c.label}")` : ""}`;
    if ((EXEMPT[P] || {})[c.key]) continue;
    await open(page, BASE + P);
    await install(page);
    const before = await here(page);
    const v = await change(page, c);
    if (v === null) { check(false, `${P}: couldn't change ${name}`); continue; }
    await settle(page);
    let after = await here(page);
    // a tool that fades or fetches before it writes gets a little longer
    if (after === before) { await settle(page, 2000); after = await here(page); }
    if (after === before) { check(false, `${P}: changing ${name} to ${v} doesn't change the URL`); continue; }
    passes++;
    if (!changedOne) { await shareCopies(`after changing ${name}`); changedOne = true; }
    await open(page, BASE + P + after);
    const back = (await walk(page)).find((x) => x.key === c.key);
    check(back && back.value === v, `${P}: ${name} doesn't survive a reload from its URL (${P}${after}: set to ${v}, came back ${back ? back.value : "missing"})`);
  }

  // 3. each map's view
  await open(page, BASE + P);
  for (const m of await mapViews(page)) {
    const name = `map ${m.id ? "#" + m.id : m.i}`;
    if ((EXEMPT[P] || {})[name]) continue;
    const before = await here(page);
    const to = await moveMap(page, m.i);
    await settle(page);
    let after = await here(page);
    if (after === before) { await settle(page, 2000); after = await here(page); }
    if (after === before) { check(false, `${P}: moving and zooming ${name} doesn't change the URL`); await open(page, BASE + P); continue; }
    await open(page, BASE + P + after);
    const back = (await mapViews(page)).find((x) => x.i === m.i);
    const near = back && Math.abs(back.lng - to.lng) < 0.002 && Math.abs(back.lat - to.lat) < 0.002 && Math.abs(back.zoom - to.zoom) < 0.15;
    check(near, `${P}: ${name}'s centre and zoom don't survive a reload from its URL (${P}${after}: set ${to.lng.toFixed(4)},${to.lat.toFixed(4)} z${to.zoom.toFixed(2)}, came back ${back ? `${back.lng.toFixed(4)},${back.lat.toFixed(4)} z${back.zoom.toFixed(2)}` : "no map"})`);
    await open(page, BASE + P);
  }

  // 4. the selection
  const sel = SELECT[tp.tool] && (SELECT[tp.tool].pages ? SELECT[tp.tool].pages.includes(P) : P === tp.tool) ? SELECT[tp.tool] : null;
  if (sel) {
    await open(page, BASE + P);
    const before = await here(page);
    const what = await sel.select(page);
    if (!what) check(false, `${P}: the selection step found nothing to select`);
    else {
      await settle(page);
      const after = await here(page);
      if (after === before) check(false, `${P}: selecting ${what} doesn't change the URL`);
      else {
        await open(page, BASE + P + after);
        check(await sel.selected(page, what), `${P}: the selection (${what}) doesn't survive a reload from its URL (${P}${after})`);
      }
    }
  }
  check(!errors.length, `${P}: no script errors (${errors.slice(0, 2).join("; ")})`);
  await page.close();
}

// -- the links ---------------------------------------------------------------------------------------------------
// Each tool's parameter names, read from its page's own script: every name it asks a URLSearchParams for (get, has,
// getAll), sets or deletes, or writes as a "name=" string (a fragment built by hand, as the Street Safety map's is).
// A link to the tool with any other name opens the default view.
function reads(html) {
  const names = new Set(["cw-embed"]);
  for (const m of html.matchAll(/\.(?:get|has|getAll|set|delete)\(\s*["']([A-Za-z][A-Za-z0-9_-]*)["']/g)) names.add(m[1]);
  for (const m of html.matchAll(/["'][?&#]?([A-Za-z][A-Za-z0-9_-]*)=["']/g)) names.add(m[1]);
  // a table of the names a fragment writes and reads by key (the Street Safety map's HASH_KEY: severity, where, ...)
  for (const m of html.matchAll(/HASH_KEY\s*=\s*\{([^}]*)\}/g)) for (const n of m[1].matchAll(/:\s*["']([A-Za-z][A-Za-z0-9_-]*)["']/g)) names.add(n[1]);
  // a list of the keys a writer clears: ["kind", "mode", ...].forEach(... u.delete(k))
  for (const m of html.matchAll(/\[((?:\s*"[A-Za-z][A-Za-z0-9_-]*",?)+)\s*\]\.forEach\(function \(k\) \{ [a-z]\.delete\(k\)/g)) for (const n of m[1].matchAll(/"([^"]+)"/g)) names.add(n[1]);
  return names;
}
if (!LIST && !ONLY.length && shardI === 1) {
  const READS = new Map();
  for (const p of htmlPages) if (TOOLS.some((t) => under(p.path, t))) READS.set(p.path, reads(p.html));
  let links = 0;
  for (const f of all) {
    if (!f.file.endsWith(".html") || typeof f.body !== "string") continue;
    const from = pathOf(f.file);
    for (const m of f.body.matchAll(/(?:href|src)="((?:https:\/\/sf-works\.org)?\/[^"#?]*)(?:\?([^"#]*))?(?:#([^"]*))?"/g)) {
      const to = m[1].replace(/^https:\/\/sf-works\.org/, "").replace(/\/$/, "") || "/";
      const r = READS.get(to);
      // a query, or a fragment that carries state (k=v) rather than naming a heading
      const parts = [m[2], m[3] && m[3].includes("=") ? m[3] : null].filter(Boolean);
      if (!r || !parts.length) continue;
      links++;
      for (const part of parts) {
        for (const k of new URLSearchParams(part.replace(/&amp;/g, "&")).keys()) {
          check(r.has(k), `${from}: the link to ${m[0].slice(m[0].indexOf('"') + 1, -1)} uses "${k}", which ${to} doesn't read, so it opens the default view`);
        }
      }
    }
  }
  console.log(`url-state-test: ${links} links to tool pages with a view in their address checked`);
}

await browser.close();
server.close();
if (LIST) process.exit(0);
if (failures) {
  console.log(`\nurl-state-test: ${failures} failure(s), ${passes} passed`);
  process.exit(1);
}
console.log(`url-state-test: ${pages.length} tool pages keep their view in the URL and share it (${passes} checks)`);
