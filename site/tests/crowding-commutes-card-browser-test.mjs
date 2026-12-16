#!/usr/bin/env node
// Bryan, 2026-12-11, on the white paper's "Crowding on the Commutes" card (District 11's commuter
// flow, state layer "lines", metric "crowd"): "there's too many confusing numbers on the map and the callouts are
// missing", and "you didn't switch to using a cleaner, more compact legend for the range of values". His map notes ask
// for line badges, a sequential grid legend, and at [1.5] "N riders on board" on the 14R plus a "14R Mission Rapid"
// callout, at [2] "NN% buses are standing room only" on a crowded 14R stretch and "NN% standing room" on an uncrowded one.
// His revised notes, 2026-12-12: at [1.5] "1,560 riders pass through here" on the 14R and the same on the M, counted the
// same way; at [2] "NN% buses are standing room only here" and "NN% are standing room only here", both in the key's
// colours. And "Crowding by Community" prints each neighborhood's standing-room minutes like "31 min".
//
// In the story frame (?story=1&flow), at 1366 and 390 wide, for each of the card's three states:
//   the line badges carry no riders figure and the branch points' riders are hidden
//   the key is one row of adjoining swatches with the breaks written once under them, not a line of text per range
//   the callouts are the ones the state names, and their figures are the flow data's own (window.__riderFlows)
// And the explorable map (no ?flow) keeps its badges' riders and branch-point figures.
//
//   node tests/crowding-commutes-card-browser-test.mjs [--shots <dir>]
//
// Needs Playwright's Chromium and the network (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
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

let failed = 0;
const check = (cond, msg) => { if (cond) console.log(`ok   ${msg}`); else { failed++; console.error(`FAIL ${msg}`); } };
const card = { layer: "lines", metric: "crowd", district: 11 };
const steps = [["1", card], ["1.5", { ...card, callout: "riders", compare: "M" }], ["2", { ...card, callout: "crowd" }]];

async function open(browser, w, h, query, st, flow = true) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + ct.path + "/" + query);
  await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
  await page.evaluate((s) => window.ccSetState(s), st);
  if (flow) await page.waitForFunction(() => +document.querySelector("figure.cct").dataset.flow > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  return { page, errors };
}

const browser = await chromium.launch();
try {
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    for (const [k, st] of steps) {
      const { page, errors } = await open(browser, w, h, "?story=1&flow", st);
      const r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, key = document.querySelector(".cct-key");
        // the figures straight from the flow file: the busiest line's widest stretch, its most crowded stretch among
        // those with at least half its most riders, and the flow's least crowded stretch with a fifth of its most
        const g = window.__riderFlows["district-11"].commute, top = g.lines[0][0];
        const own = g.f.filter((s) => s[0] === top), lmax = Math.max(...own.map((s) => s[3])), all = Math.max(...g.f.map((s) => s[3]));
        const hot = Math.max(...own.filter((s) => s[3] >= 0.5 * lmax && s[2] != null).map((s) => s[2]));
        const low = Math.min(...g.f.filter((s) => s[3] >= 0.2 * all && s[2] != null).map((s) => s[2]));
        const mmax = Math.max(...g.f.filter((s) => s[0] === "M").map((s) => s[3]));
        // the key's colour for a share: its swatch, by the breaks written under the key
        const sw = [...key.querySelectorAll(".cct-ramp i")].map((i) => getComputedStyle(i).backgroundColor);
        const cuts = [...key.querySelectorAll(".cct-ramp-x em")].map((e) => parseFloat(e.textContent) / 100);
        const keyColour = (v) => { let k = 0; while (k < cuts.length && v >= cuts[k] - 1e-9) k++; return sw[k]; };
        return {
          top, lmax, hot, low, mmax, hotKey: keyColour(Math.round(100 * hot) / 100), lowKey: keyColour(Math.round(100 * low) / 100),
          badgeText: JSON.stringify(map.getLayoutProperty("rf-label", "text-field")),
          branch: map.getLayoutProperty("rf-br", "visibility"),
          ramp: key.querySelectorAll(".cct-ramp").length, swatches: key.querySelectorAll(".cct-ramp i").length,
          breaks: [...key.querySelectorAll(".cct-ramp-x em")].map((e) => e.textContent),
          rangeLines: [...key.querySelectorAll(":scope > span")].filter((s) => !s.matches(".cct-ramp, .cct-ramp-x") && /\d/.test(s.textContent)).map((s) => s.textContent),
          title: document.querySelector(".cct-city").textContent,
          callouts: [...document.querySelectorAll(".cct-callout")].map((e) => [e.dataset.k, e.textContent, getComputedStyle(e.querySelector("span")).color]),
        };
      });
      const tag = `${w} [${k}]`;
      check(r.badgeText === '""', `${tag}: line badges carry no riders figure (text-field ${r.badgeText})`);
      check(r.branch === "none", `${tag}: branch-point riders hidden`);
      check(r.ramp === 1 && r.swatches >= 5 && r.breaks.length === r.swatches - 1, `${tag}: key is one row of ${r.swatches} swatches with ${r.breaks.length} breaks (${r.breaks.join(" ")})`);
      check(!r.rangeLines.length, `${tag}: no line of text per range in the key (${r.rangeLines.join(" | ")})`);
      check(!/\d/.test(r.title), `${tag}: no figures in the map title ("${r.title}")`);
      const texts = r.callouts.map((c) => c[1]);
      // every number drawn on the map is a callout's
      const nums = texts.join(" ").match(/\d[\d,]*/g) || [];
      if (k === "1") check(!r.callouts.length, `${tag}: no callouts (${texts.join(" | ")})`);
      if (k === "1.5") {
        check(r.top === "14R", `${tag}: District 11's busiest line is the 14R (${r.top})`);
        const t14 = `${Math.round(r.lmax).toLocaleString("en-US")} riders pass through here`, tM = `${Math.round(r.mmax).toLocaleString("en-US")} riders pass through here`;
        check(texts.length === 2 && texts[0] === t14 && texts[1] === tM, `${tag}: "${t14}" on the 14R and "${tM}" on the M, from the data (${texts.join(" | ")})`);
        check(r.callouts.map((c) => c[0]).join() === "riders,compare", `${tag}: the labels are the 14R's and the M's (${r.callouts.map((c) => c[0]).join()})`);
        check(nums.length === 2, `${tag}: only the callouts' numbers on the map (${nums.join(", ")})`);
      }
      if (k === "2") {
        const hotT = `${Math.round(100 * r.hot)}% buses are standing room only here`, lowT = `${Math.round(100 * r.low)}% are standing room only here`;
        check(texts.length === 2 && texts.includes(hotT) && texts.includes(lowT), `${tag}: "${hotT}" and "${lowT}" from the data (${texts.join(" | ")})`);
        check(!texts.some((t) => /riders|Mission Rapid/.test(t)), `${tag}: the 14R callouts are hidden`);
        const hc = r.callouts.find((c) => c[0] === "crowded"), lc = r.callouts.find((c) => c[0] === "uncrowded");
        check(hc && hc[2] === r.hotKey, `${tag}: the crowded callout is in the key's colour for ${Math.round(100 * r.hot)}% (${hc && hc[2]}, key ${r.hotKey})`);
        check(lc && lc[2] === r.lowKey, `${tag}: the uncrowded callout is in the key's colour for ${Math.round(100 * r.low)}% (${lc && lc[2]}, key ${r.lowKey})`);
      }
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `card2-${w}-${k}.png`) });
      check(!errors.length, `${tag}: no script errors ${errors.join("; ")}`);
      await page.close();
    }
  }
  // "School Trips: Crowding on Key Routes" (Bryan, 2026-12-12): Lincoln High's students' flow with no numbers on it, then
  // two labels on the 48, "About N of M students here ride a standing-room bus", the stretches' own figures
  const lincoln = { layer: "flow", school: "Lincoln High" };
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    for (const [k, st] of [["1", lincoln], ["2", { ...lincoln, callout: "students", calloutLine: "48" }]]) {
      const { page, errors } = await open(browser, w, h, "?story=1&flow", st);
      const r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL;
        const g = window.__riderFlows["school-lincoln-high"].school, on = g.f.filter((s) => s[0] === "48" && s[2] != null), m = Math.max(...on.map((s) => s[3]));
        const busy = on.filter((s) => s[2] >= 0 && s[3] >= 0.25 * m);
        return {
          peak: busy.reduce((a, s) => (s[2] > a[2] ? s : a)), most: busy.reduce((a, s) => (s[3] > a[3] ? s : a)),
          badgeText: JSON.stringify(map.getLayoutProperty("rf-label", "text-field")), branch: map.getLayoutProperty("rf-br", "visibility"),
          callouts: [...document.querySelectorAll(".cct-callout")].map((e) => [e.dataset.k, e.textContent]),
        };
      });
      const tag = `${w} Lincoln [${k}]`;
      check(r.badgeText === '""' && r.branch === "none", `${tag}: no numbers on the flow (badges ${r.badgeText}, branch figures ${r.branch})`);
      const texts = r.callouts.map((c) => c[1]);
      if (k === "1") check(!texts.length, `${tag}: no labels (${texts.join(" | ")})`);
      else {
        // "About N of M students here ride a standing-room bus" (Bryan, 2026-12-13: "we want to focus on students")
        const lab = (x) => `About ${Math.round(x[3] * x[2])} of ${Math.round(x[3])} students here ride a standing-room bus`;
        const want = (r.peak[3] === r.most[3] && r.peak[2] === r.most[2] ? [r.most] : [r.peak, r.most]).map(lab);
        check(JSON.stringify(texts) === JSON.stringify(want), `${tag}: ${want.join(" and ")} on the 48, from the data (${texts.join(" | ")})`);
      }
      check(!errors.length, `${tag}: no script errors ${errors.join("; ")}`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `school1-${w}-${k}.png`) });
      await page.close();
    }
  }
  // "School Trips: Crowding by Home Community" (Bryan, 2026-12-12): [2] District 9 outlined and named on the
  // neighborhoods' map, [3] its high schoolers' flow with the same name, their schools ringed and named, no numbers on it
  const d9 = { group: "school", district: 9 }, d9schools = ["Lincoln High", "Lowell High", "Galileo High", "Mission High", "Balboa High", "Asawa SOTA High", "O'Connell High"];
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    for (const [k, st, fl] of [["2", { ...d9, layer: "areas", measure: "crowd" }, false], ["3", { ...d9, layer: "flow", schools: d9schools }, true]]) {
      const { page, errors } = await open(browser, w, h, "?story=1&flow", st, fl);
      const r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, names = (l) => map.queryRenderedFeatures({ layers: [l] }).map((f) => f.properties.name);
        return { dname: [...new Set(names("cc-dname"))], schools: [...new Set(names("cc-school-label"))], outline: map.queryRenderedFeatures({ layers: ["cc-district"] }).length,
          badgeText: map.getLayer("rf-label") ? JSON.stringify(map.getLayoutProperty("rf-label", "text-field")) : null, branch: map.getLayer("rf-br") ? map.getLayoutProperty("rf-br", "visibility") : null };
      }).catch((e) => ({ err: e.message }));
      const tag = `${w} District 9 [${k}]`;
      check(!r.err && r.dname.join() === "District 9" && r.outline > 0, `${tag}: District 9 outlined and named (${r.err || r.dname.join() + ", outline " + r.outline})`);
      if (k === "3") {
        check(d9schools.every((n) => r.schools.includes(n)), `${tag}: its schools ringed and named (${r.schools.join(", ")})`);
        check(r.badgeText === '""' && r.branch === "none", `${tag}: no numbers on the flow (${r.badgeText}, ${r.branch})`);
      }
      check(!errors.length, `${tag}: no script errors ${errors.join("; ")}`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `d9-${w}-${k}.png`) });
      await page.close();
    }
  }
  // "Most Crowding" (Bryan, 2026-12-12): the two small maps fill the room beside the story's words box, side by side on a
  // laptop, one above the other on a phone, none under the box's column or the key, and their minutes whole, "16 min".
  // The pads are the ones flow-story.mjs's pad() sends: the box's column on a wide screen (a 400px box at 24px, plus
  // 30), a margin on a phone.
  for (const [w, h, pad, col] of [[1366, 768, { top: 72, right: 24, bottom: 30, left: 454 }, [24, 424]], [390, 844, { top: 84, right: 12, bottom: 36, left: 12 }, null]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + ct.path + "/?story=1&flow");
    await page.waitForFunction(() => window.ccSetState, null, { timeout: 30000 });
    await page.evaluate((p) => window.ccSetState({ layer: "pair", group: "school", measure: "crowd" }, { padding: p }), pad);
    await page.waitForFunction(() => /\d\+\d/.test(document.querySelector("figure.cct").dataset.drawn || ""), null, { timeout: 30000 });
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
      const maps = [...document.querySelectorAll(".cct-pair [data-pair]")].map(box), key = box(document.querySelector(".cct-key"));
      const gl = [...document.querySelectorAll(".cct-pair [data-pair]")].map((d) => d.sfGL).filter(Boolean);
      const labels = [].concat(...gl.map((m) => m.queryRenderedFeatures({ layers: ["pl", "pf"] }).map((f) => f.properties.label || f.properties.out)));
      // each drawn bubble with a figure shows it, inside or beside
      const missing = [].concat(...gl.map((m) => {
        const shown = new Set(m.queryRenderedFeatures({ layers: ["pl", "pf"] }).map((f) => f.properties.name));
        return m.queryRenderedFeatures({ layers: ["p"] }).filter((f) => f.properties.label || f.properties.out).map((f) => f.properties.name).filter((n) => !shown.has(n));
      }));
      return { maps, key, W: innerWidth, H: innerHeight, labels: labels.filter(Boolean), missing };
    });
    const [a, b] = r.maps, apart = (p, q) => p.r <= q.l || q.r <= p.l || p.b <= q.t || q.b <= p.t;
    check(r.maps.length === 2 && apart(a, b), `${w} Most Crowding: two maps that don't overlap`);
    check(r.maps.every((m) => apart(m, r.key)), `${w} Most Crowding: neither map under the key`);
    if (col) {
      check(a.t === b.t && a.r <= b.l, `${w} Most Crowding: side by side (${Math.round(a.l)}-${Math.round(a.r)}, ${Math.round(b.l)}-${Math.round(b.r)})`);
      check(r.maps.every((m) => m.l >= col[1]), `${w} Most Crowding: both clear of the words box's column (x ${col[0]} to ${col[1]})`);
      check(b.r - a.l >= 0.9 * (r.W - pad.left - pad.right) && r.maps.every((m) => m.h >= 0.75 * (r.H - pad.top - pad.bottom)), `${w} Most Crowding: the maps fill the room beside it (${Math.round(a.w)}x${Math.round(a.h)} each)`);
    } else {
      check(a.b <= b.t, `${w} Most Crowding: one above the other`);
      check(r.maps.every((m) => m.w >= 0.9 * r.W), `${w} Most Crowding: each map at least 90% of the width (${r.maps.map((m) => Math.round(m.w)).join(", ")} of ${r.W})`);
    }
    check(!r.missing.length, `${w} Most Crowding: every bubble shows its figure (missing: ${r.missing.join(", ")})`);
    const mins = r.labels.join(" ").match(/\d[\d.]*(?= min)/g) || [];
    check(mins.length > 5 && mins.every((m) => /^\d+$/.test(m)) && !/\d\.\d/.test(r.labels.join(" ")), `${w} Most Crowding: whole minutes, "${mins[0]} min" (${r.labels.slice(0, 4).join(" | ")})`);
    check(!errors.length, `${w} Most Crowding: no script errors ${errors.join("; ")}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pair-${w}.png`) });
    await page.close();
  }
  // "Crowding by Community": each neighborhood's standing-room minutes, whole, like "31 min"
  // and every bubble shows its figure, inside where it fits, else beside it (Bryan, 2026-12-12: "Can't see the numbers
  // here?"); the average-wait map the same
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    for (const measure of ["wait"]) {
      const { page, errors } = await open(browser, w, h, "?story=1&flow", { layer: "areas", measure }, false);
      const r = await page.evaluate(() => {
        const map = document.querySelector(".cct-map").sfGL, names = (ls) => new Set(map.queryRenderedFeatures({ layers: ls }).map((f) => f.properties.name));
        const bubbles = [...names(["cc"])].filter((n) => map.queryRenderedFeatures({ layers: ["cc"] }).some((f) => f.properties.name === n && !f.properties.few)), shown = names(["cc-label", "cc-label-out"]);
        return { n: bubbles.length, missing: bubbles.filter((n) => !shown.has(n)) };
      });
      check(r.n > 20 && !r.missing.length, `${w} ${measure} map: all ${r.n} bubbles show their figure (missing: ${r.missing.join(", ")})`);
      check(!errors.length, `${w} ${measure} map: no script errors ${errors.join("; ")}`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${measure}-${w}.png`) });
      await page.close();
    }
  }
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    const { page, errors } = await open(browser, w, h, "?story=1&flow", { layer: "areas", measure: "crowd" }, false);
    const r = await page.evaluate(() => {
      const map = document.querySelector(".cct-map").sfGL, D = JSON.parse(document.getElementById("cct-data").textContent);
      const seen = {}, f = map.queryRenderedFeatures({ layers: ["cc"] }).filter((x) => !x.properties.few && !seen[x.properties.name] && (seen[x.properties.name] = 1));
      const want = Object.fromEntries(D.hoods.map((h) => [h[0], h[2][2]]));
      const shown = new Set(map.queryRenderedFeatures({ layers: ["cc-label", "cc-label-out"] }).map((x) => x.properties.name));
      return f.map((x) => [x.properties.name, x.properties.label, want[x.properties.name], shown.has(x.properties.name)]);
    });
    const hidden = r.filter((x) => !x[3]).map((x) => x[0]);
    check(!hidden.length, `${w} Crowding by Community: every bubble shows its figure (missing: ${hidden.join(", ")})`);
    const bad = r.filter(([, l, v]) => l !== `${Math.round(v)} min`).map((x) => x.slice(0, 3));
    check(r.length > 20 && !bad.length, `${w} Crowding by Community: ${r.length} bubbles read like "${r[0] && r[0][1]}", whole standing-room minutes (${bad.slice(0, 3).map((b) => b.join(" ")).join("; ")})`);
    check(!errors.length, `${w} Crowding by Community: no script errors ${errors.join("; ")}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `card3-${w}.png`) });
    await page.close();
  }
  // the explorable map keeps its figures
  const { page, errors } = await open(browser, 1366, 768, "?story=1", card);
  const r = await page.evaluate(() => { const map = document.querySelector(".cct-map").sfGL; return { t: JSON.stringify(map.getLayoutProperty("rf-label", "text-field")), b: map.getLayoutProperty("rf-br", "visibility"), c: document.querySelectorAll(".cct-callout").length }; });
  check(r.t !== '""' && r.b !== "none" && !r.c, `outside the story: badges keep their riders, branch figures show, no callouts (${r.t}, ${r.b}, ${r.c})`);
  check(!errors.length, `outside the story: no script errors ${errors.join("; ")}`);
  await page.close();
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
