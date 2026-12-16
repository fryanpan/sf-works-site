#!/usr/bin/env node
// Bryan, 2026-12-14, on Part 1.4's School Trips story: "Drop the 1,149 SFUSD high schoolers up top from subtitle and add
// it to the story", then: "No, drop the whole subtitle that says 'SFUSD high schoolers ride Muni to Lincoln High'. Not
// useful!" So in the story frame (?flow) a school's flow step (Key Routes [1] and [2], Lincoln High) has no line up top.
// On [2], one callout: "Callouts need to be shorter. 'average of 12 min. per student daily on standing-room bus'
// pointing at 48. And that's it".
//
//   node tests/muni-school-flow-header-browser-test.mjs [--shots <dir>] [--mdx <transit.mdx to read the steps from>]
//
// Needs Chrome (system Chrome if present, else Playwright's Chromium) and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };

const MDX = process.argv.includes("--mdx") ? process.argv[process.argv.indexOf("--mdx") + 1] : path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/transit.mdx");
const mdx = fs.readFileSync(MDX, "utf8");
const i = mdx.indexOf("**School Trips: Crowding on Key Routes**"), j = mdx.lastIndexOf("<MapStep state={", i);
const head = mdx.slice(j, i), st = JSON.parse(/<MapStep state=\{(\{.*?\})\}(?: states=|>)/.exec(head)[1]);
const more = /states=\{(\{.*\})\}>/s.exec(head), states = { 1: st, ...(more ? JSON.parse(more[1]) : {}) };
const FLOWS = Object.entries(states).filter(([, s]) => s.layer === "flow" && s.school);
check(FLOWS.length > 0, `Key Routes has a school flow step (${FLOWS.map(([k, s]) => `[${k}] ${s.school}`)})`);

const ct = await import("../src/pages/transportation-muni-crowded-trips.mjs");
const files = new Map([[ct.path + "/", ct.render()]]);
for (const f of typeof ct.pages === "function" ? ct.pages() : []) files.set(f.path, f.html);
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname, body = files.get(u);
  if (body == null) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": u.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(body);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
const SYS = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch(fs.existsSync(SYS) ? { executablePath: SYS } : {});

try {
  for (const [k, s] of FLOWS) {
    for (const [w, h] of [[1366, 768], [390, 844]]) {
      const tag = `Key Routes [${k}] (${s.school}) @${w}`;
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      const errors = []; page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(base + ct.path + "/?story=1&flow");
      await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
      await page.evaluate(([x, wide]) => window.postMessage({ type: "sfworks:cc-state", state: x, duration: 0,
        pad: wide ? { top: 20, right: 20, bottom: 20, left: 440 } : { top: 12, right: 12, bottom: 12, left: 12 },
        cover: wide ? { top: 20, left: 20, right: 420, bottom: 220 } : null }, "*"), [s, w > 500]);
      await page.waitForTimeout(4000);
      const top = await page.evaluate(() => {
        const e = document.querySelector(".cct-city"), t = e && e.closest(".cct-title");
        return { text: e ? e.textContent.trim() : "", shown: !!(t && t.getBoundingClientRect().height > 0 && getComputedStyle(t).display !== "none") };
      });
      check(errors.length === 0, `${tag}: no page errors (${errors.join("; ")})`);
      check(top.text === "" && !top.shown, `${tag}: no subtitle up top ("${top.text}", shown: ${top.shown})`);
      if (k === "2") {
        // Bryan, 2026-12-14, on this step: "Callouts need to be shorter. 'average of 12 min. per student daily on
        // standing-room bus' pointing at 48. And that's it": one callout, the step's own words (its line break drops out of
        // textContent), on the 48
        const c = await page.evaluate(() => {
          const map = document.querySelector(".cct-map").sfGL, els = [...document.querySelectorAll(".cct-callout")];
          return els.map((el) => {
            // the leader's tip, where the marker is anchored (its top left, the box and leader set off from it): the
            // 48's stretches drawn under it
            const r = el.getBoundingClientRect(), x = r.left, y = r.top, mr = map.getCanvas().getBoundingClientRect();
            const near = map.queryRenderedFeatures([[x - mr.left - 6, y - mr.top - 6], [x - mr.left + 6, y - mr.top + 6]]).map((f) => f.properties.l).filter(Boolean);
            return { text: el.textContent.trim(), near };
          });
        });
        check(c.length === 1, `${tag}: exactly one callout (${JSON.stringify(c.map((x) => x.text))})`);
        check(c.length === 1 && c[0].text === String(states["2"].calloutText || "").replace(/\n/g, ""), `${tag}: the callout reads Bryan's words ("${c[0] && c[0].text}")`);
        check(c.length === 1 && c[0].near.includes("48"), `${tag}: the callout points at the 48 (under its tip: ${c[0] && c[0].near})`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `school-flow-${k}-${w}.png`) });
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`${failed} check(s) failed`); process.exit(1); }
console.log("all checks passed");
