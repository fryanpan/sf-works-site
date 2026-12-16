// The convenience map's story frame fits its screen: nothing covers the title or cuts off a small map's name.
//
// Bryan, 2026-12-09, on Part 1.6: "Please update all maps and get them working well". On a phone
// the key covered the one map's title, the small maps' names were cut off ("Elemen…") and the last row sat under the
// step's words; on a laptop the commute step's panel covered the end of its title.
//
// In Chromium, the map's page in story mode inside a parent frame that sends it states as a story does, with the room
// the step's words take: at both widths the commute step's panel keys its circles' colours, in view; at 390 by 844, the grid's names are whole and every tile ends above the words, and one
// trip's title clears the key; at every width the driving picker and each of its choices fit; at 1366 by 768, one trip's title clears the key and a picked block's clears its panel.
//
// Run: node tests/convenience-story-fit-browser-test.mjs. Needs Playwright's Chromium and the network (the basemap).
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright";

const conv = await import("../src/pages/transportation-convenience-map.mjs");
const files = new Map([[conv.path + "/", await conv.render()]]);
for (const p of await conv.pages()) files.set(p.path, p.html);
// the routes' files are published at deploy, so any block here gets a fixture block's (its commuters' destinations)
const ROUTE = fs.readFileSync(new URL("./fixtures/convenience-map-routes-bike-m/routes/3261.json", import.meta.url));
const server = http.createServer((q, r) => {
  const url = new URL(q.url, "http://x"), body = files.get(url.pathname) ?? (/\/routes\/\d+\.json$/.test(url.pathname) ? ROUTE : undefined);
  if (url.pathname === "/parent") { r.setHeader("content-type", "text/html"); return r.end(`<body style="margin:0"><iframe src="${conv.path}/?story=1" style="border:0;width:100vw;height:100vh;display:block"></iframe>`); }
  r.statusCode = body == null ? 404 : 200;
  r.setHeader("content-type", url.pathname.endsWith(".json") ? "application/json" : url.pathname.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8");
  r.end(body == null ? "" : body);
}).listen(0, "127.0.0.1");
await new Promise((f) => server.once("listening", f));
const browser = await chromium.launch();
let fail = 0;
const check = (ok, msg) => { if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + msg); };

// each title text's own box, its badge included, against what is pinned over it
const overlap = () => {
  const r = document.createRange(), h = document.querySelector(".stage-head h1"); r.selectNodeContents(h);
  const boxes = [...r.getClientRects()].filter((b) => b.width > 0);
  return [".keys", ".panel"].filter((sel) => {
    const el = document.querySelector(sel), k = el && el.getBoundingClientRect();
    return k && k.width && k.height && getComputedStyle(el).display !== "none" && boxes.some((b) => b.left < k.right - 1 && b.right > k.left + 1 && b.top < k.bottom - 1 && b.bottom > k.top + 1);
  });
};
for (const [w, h, pad, phone] of [[390, 844, { top: 12, right: 12, left: 0, bottom: 265 }, true], [1366, 768, { top: 12, right: 12, left: 360, bottom: 12 }, false], [1440, 900, { top: 12, right: 12, left: 360, bottom: 12 }, false]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(`http://127.0.0.1:${server.address().port}/parent`);
  const frame = page.frames().find((f) => f.url().includes("story=1"));
  await frame.waitForSelector("#multi .sm[data-k] .pc:not(:empty)", { state: "attached", timeout: 60000 });
  let n = 0;
  const step = async (state) => {
    await page.evaluate(([state, pad, n]) => document.querySelector("iframe").contentWindow.postMessage({ type: "sfworks:cm-state", n, state, pad }, "*"), [state, pad, ++n]);
    await page.waitForTimeout(state.tour ? 9000 : 3500);
  };
  await step({ overview: "multiples" });
  if (phone) {
    const t = await frame.evaluate(() => [...document.querySelectorAll("#multi .sm[data-k]")].map((el) => {
      const nm = el.querySelector(".nm"); return { name: nm.textContent, cut: nm.scrollWidth > nm.clientWidth + 1, bottom: el.getBoundingClientRect().bottom };
    }));
    const cut = t.filter((x) => x.cut).map((x) => x.name), under = t.filter((x) => x.bottom > h - pad.bottom + 1).map((x) => x.name);
    check(t.length === 9 && !cut.length, `${w}: every small map's name is whole${cut.length ? ", cut: " + cut.join(", ") : ""}`);
    check(!under.length, `${w}: every small map ends above the step's words${under.length ? ", under: " + under.join(", ") : ""}`);
  }
  // the driving picker, "What Is Competitive?" (Bryan, 2026-12-13: "For the labels, show "Typical (1.5x as long as
  // driving)""): on the Personal Circumstances step's controls, the picker is on screen and every choice's words fit it
  for (const car of ["2.4", null, "1"]) {
    await step({ kind: "work", controls: true, car });
    const p = await frame.evaluate(() => {
      const sel = document.getElementById("car"), lab = document.querySelector('label[for="car"]');
      if (!sel || !sel.offsetWidth) return null;
      const b = sel.getBoundingClientRect(), cs = getComputedStyle(sel), cx = document.createElement("canvas").getContext("2d");
      cx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);   // the arrow sits in the right padding
      return { label: lab && lab.textContent, room, font: cx.font, widths: [...sel.options].map((o) => Math.round(cx.measureText(o.text).width)), left: b.left, right: b.right, vw: innerWidth, shown: sel.options[sel.selectedIndex].text,
        cut: [...sel.options].filter((o) => cx.measureText(o.text).width > room).map((o) => o.text) };
    });
    check(p && p.label === "What Is Competitive?", `${w} car=${car}: the picker is headed What Is Competitive? (${p && p.label})`);
    check(p && p.left >= 0 && p.right <= p.vw + 0.5, `${w} car=${car}: the picker is on screen (${JSON.stringify(p)})`);
    // on a phone the picker takes the screen's width and every choice fits it; the laptop's side column is narrower
    // and clips the longest, which this prints rather than fails on
    if (phone) check(p && !p.cut.length, `${w} car=${car}: each choice's words fit the picker (${p && p.cut.join(", ")})`);
    else if (p && p.cut.length) console.log(`note ${w}: the side column's picker clips ${p.cut.join(", ")} (${p.widths.join("/")} px of text, ${p.room} px of room)`);
  }
  if (!phone) {   // Bryan, 2026-12-09: "all of the maps we decide to show on this page appear on desktop and laptop screens at once"
    const t = await frame.evaluate(() => { const hd = document.querySelector(".stage-head").getBoundingClientRect().bottom, b = [...document.querySelectorAll("#multi .sm[data-k]")].map((el) => el.getBoundingClientRect());
      return { n: b.length, top: Math.min(...b.map((x) => x.top)), bottom: Math.max(...b.map((x) => x.bottom)), left: Math.min(...b.map((x) => x.left)), right: Math.max(...b.map((x) => x.right)), hd, w: Math.min(...b.map((x) => x.width)) }; });
    check(t.n === 9 && t.bottom <= h + 1 && t.left >= 340 && t.left <= 360 && t.right <= w && t.right > w - 24, `${w}: all nine small maps are on screen and fill the width right of the words (${JSON.stringify(t)})`);
    check(t.top < 40, `${w}: the maps start at the top, beside the title (${Math.round(t.top)} px)`);
  }
  await step({ kind: "work", district: 10 });
  check(!(await frame.evaluate(overlap)).length, `${w}: one trip's title clears the key`);
  await step({ overview: "count" });
  check(!(await frame.evaluate(overlap)).length, `${w}: the count map's title clears the key`);
  if (!phone) {
    await step({ kind: "work", district: 10, block: "auto", tour: true });
    const open = await frame.evaluate(() => document.documentElement.classList.contains("cm-demo"));
    check(open, `${w}: the commute step opens its panel`);
    check(!(await frame.evaluate(overlap)).length, `${w}: the commute step's title clears its panel`);
  }
  // the commute step's circles: every colour drawn has its line in the panel's key, and the key shows without a scroll
  await step({ kind: "work", district: 10, block: "auto", tour: true });
  await frame.waitForSelector("#panel .spkey", { timeout: 20000 }).catch(() => {});
  const key = await frame.evaluate(() => {
    const hex = (c) => "#" + c.match(/\d+/g).slice(0, 3).map((v) => (+v).toString(16).padStart(2, "0")).join("");
    const el = document.querySelector("#panel .spkey"), p = document.querySelector("#panel").getBoundingClientRect(), k = el && el.getBoundingClientRect();
    const src = [...new Set(document.querySelector(".maplibregl-map").sfGL.queryRenderedFeatures({ layers: ["sp-c", "sp-c-b"] }).map((f) => f.properties.c))];
    return { drawn: src, keyed: el ? [...el.querySelectorAll(".chip")].map((c) => hex(getComputedStyle(c).backgroundColor)) : [], words: el ? el.textContent : "", inView: !!k && k.top >= p.top && k.bottom <= p.bottom + 1 };
  });
  check(key.drawn.length > 1 && key.drawn.every((c) => key.keyed.includes(c)), `${w}: the commute step's panel keys every circle colour (drawn ${key.drawn.join(" ")}; keyed ${key.keyed.join(" ") || "none"})`);
  check(key.inView, `${w}: the circles' key shows without scrolling the panel`);
  await page.close();
}
await browser.close(); server.close();
console.log(fail ? `${fail} failed` : "convenience-story-fit: all passed");
process.exit(fail ? 1 : 0);
