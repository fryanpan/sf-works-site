// Who Rides Crowded Buses in a real browser: the explorable map's two controls, and the crowding story Part 1 carries
// (tests/fixtures/crowding-part-1-story.mdx) through the board's <MapStory> around the real page. Bryan, by voice,
// 2026-12-07: "show either commutes or school trips, and ... either percent of people that experience crowded ride and
// the average number of minutes that they're on a crowded ride", "another map that shows excess wait", "and then
// create a story around it".
//
// The explorable map, at 1366 by 768 and 390 by 844:
//   - it opens on Commutes and crowded minutes, and each bubble prints its area's figure from the data;
//   - the measure control switches the field the bubbles print and shade, and the
//     group control switches to school trips, each in the address;
//   - on a phone the key sits above the map, covering none of it.
// Step 2 (District 11, lines by crowding) draws the district's riders' flow, tested in tests/muni-rider-flow-browser-test.mjs.
// The story, at 1366 by 768 and 390 by 844, as the board draws it (a stand-in board, as in
// tests/board-convenience-story-browser-test.mjs): each step, scrolled to, sets the framed map's layer, district,
// group, measure and metric to its state, and the map draws something for it.
//
// Run: node tests/crowded-trips-browser-test.mjs [--shots <dir>]. Needs Playwright's Chromium and the network
// (Scrollama from esm.sh, MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { parseSteps } from "../src/safety-map/story.mjs";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
const story = fs.readFileSync(path.join(SITE, "tests/fixtures/crowding-part-1-story.mdx"), "utf8");
// the morning commute, then school trips (Bryan, 2026-12-09: "Please edit and fill in parts of the story and then
// implement draft"): each its own <MapStory>, each step checked for its map layers and its words
const blocks = [...story.matchAll(/^<MapStory map="crowding">\n([\s\S]*?)^<\/MapStory>/gm)];
if (blocks.length !== 2) throw new Error(`the fixture has ${blocks.length} <MapStory map="crowding"> blocks, not 2`);
const STORIES = blocks.map((b) => parseSteps(b[1], "crowding-part-1-story.mdx"));

const pg = await import("../src/pages/transportation-muni-crowded-trips.mjs");
const { measureId, tripShare } = await import("../src/muni-crowded-trips.mjs");
const { crowdedCommutes } = await import("../src/muni-crowded-commutes.mjs");
const sp = await import("../src/pages/transportation-muni-crowded-trips-story.mjs");
const PAGE = pg.render(), STORY_PAGE = sp.render();
const TOOL = pg.path + "/", STORY_TOOL = sp.path + "/";
const FLOWS = new Map([...pg.pages(), ...sp.pages()].map((f) => [f.path, f.html]));
const DOOR = "/workspaces/test/apps/site";

const HOST = (steps) => `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
html, body { margin: 0; height: 100%; overflow: hidden; font: 16px/1.5 Georgia, serif; }
header { height: 80px; background: #eee; }
.prose { position: absolute; top: 80px; bottom: 0; left: 0; right: 0; overflow-y: auto; padding: 24px 16px; box-sizing: border-box; }
.col { max-width: 1010px; margin: 0 auto; }
.filler { height: 900px; }
</style></head><body><header></header><div class="prose"><div class="col">
<p class="filler">Text above the story.</p>
<div class="mdx-block has-component"><div class="mdx-view"><div class="mdx-live"><div id="host"></div></div></div></div>
<p class="filler">Text below the story.</p>
</div></div>
<script type="module">
import MapStory from "/components/map-story.mjs";
import MapStep from "/components/map-step.mjs";
const steps = ${JSON.stringify(steps.map((s) => ({ state: s.state, md: s.md })))};
const tag = (fn, props, children) => { const el = document.createElement("div"); el.className = "mdx-component"; fn(el, { ...props, children }); return el; };
const kids = steps.map((s) => tag(MapStep, { state: s.state }, [document.createTextNode("\\n" + s.md + "\\n")]));
document.getElementById("host").replaceWith(tag(MapStory, { map: "crowding" }, kids));
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  const send = (body, t, extra = {}) => { res.writeHead(200, { "content-type": t, ...extra }); res.end(body); };
  const dm = /^\/workspaces\/test\/docs\/d(\d)$/.exec(u);
  if (dm && STORIES[+dm[1]]) return send(HOST(STORIES[+dm[1]]), "text/html; charset=utf-8");
  if (u === "/workspaces/test/embeds") return send(JSON.stringify({ embeds: { site: { appDocId: "site" } } }), "application/json");
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return send(fs.readFileSync(path.join(COMPONENTS, m[1])), "text/javascript; charset=utf-8");
  if (u === TOOL) return send(PAGE, "text/html; charset=utf-8");
  const fl = FLOWS.get(u);
  if (fl) return send(fl, "text/javascript");
  if (u === DOOR + STORY_TOOL) return send(STORY_PAGE, "text/html; charset=utf-8", { "content-security-policy": "sandbox allow-scripts" });
  res.writeHead(404);
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

// What the framed or explorable map shows: its figure's state and the label each named bubble prints.
const VIEW = (names) => {
  const fig = document.querySelector("figure.cct"), map = fig.querySelector(".cct-map").sfGL;
  const src = map && map.getSource("cc"), data = src && src.serialize().data;
  const label = {};
  (data ? data.features : []).forEach((f) => { if (names.includes(f.properties.name)) label[f.properties.name] = f.properties.label; });
  const vis = (id) => map && map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none";
  return { group: fig.dataset.group, measure: fig.dataset.measure, layer: fig.dataset.layer, drawn: +fig.dataset.drawn || 0, label,
    key: fig.querySelector(".cct-key").textContent, city: fig.querySelector(".cct-city").textContent,
    shown: ["cc", "cc-dest", "cc-lines"].filter(vis), district: map && map.getSource("cc-district").serialize().data.geometry.coordinates.length,
    rf: map && map.getSource("rf") ? map.getSource("rf").serialize().data.features.length : 0,
    school: map && map.getSource("cc-school") ? map.getSource("cc-school").serialize().data.features.map((f) => f.properties.name) : [] };
};
const NAMES = ["Outer Richmond", "Portola", "Castro/Upper Market"];

const browser = await chromium.launch();
try {
  // the explorable map
  for (const [w, h] of [[1366, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + TOOL, { waitUntil: "load" });
    const drew = await page.waitForFunction(() => +document.querySelector("figure.cct").dataset.drawn > 0, null, { timeout: 60000 }).then(() => true, () => false);
    check(drew, `${w}: the map draws its bubbles`);
    if (!drew) { console.log(errors.join("\n")); await page.close(); continue; }
    let v = await page.evaluate(VIEW, NAMES);
    check(v.group === "commute" && v.measure === "crowd", `${w}: opens on Commutes and crowded minutes (${v.group}, ${v.measure})`);
    const D = crowdedCommutes(), hood = (n) => D.hoods.find((h) => h.name === n);
    const orMin = hood("Outer Richmond").min[0].toFixed(1), orShare = `${Math.round(100 * tripShare(hood("Outer Richmond"), "commute"))}%`, poMin = hood("Portola").smin[0].toFixed(1);
    check(v.label["Outer Richmond"] === orMin, `${w}: the Outer Richmond's bubble prints its ${orMin} crowded minutes (${v.label["Outer Richmond"]})`);
    const cityMin = D.city.min[0];
    check(/Citywide/.test(v.city) && v.city.includes(`${cityMin} minutes a day`), `${w}: the map's title gives the city's ${cityMin} crowded minutes (${v.city})`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `map-${w}.png`) });
    const click = async (sel) => { await page.click(sel); await page.waitForTimeout(400); return page.evaluate(VIEW, NAMES); };
    v = await click('.cct-measure button[data-v="share"]');
    check(v.measure === "share" && v.label["Outer Richmond"] === orShare && /Share on a standing-room bus/.test(v.key), `${w}: Share switches the field: Outer Richmond ${orShare} (${v.label["Outer Richmond"]})`);
    v = await click('.cct-measure button[data-v="wait"]');
    // average wait prints in whole minutes (Bryan, 2026-12-11; tests/muni-wait-whole-minutes-test.mjs)
    const orWait = String(Math.round(crowdedCommutes().hoods.find((h) => h.name === "Outer Richmond").min[5]));
    check(v.measure === "wait" && v.label["Outer Richmond"] === orWait && /Average wait/.test(v.key), `${w}: Average wait switches the field: Outer Richmond ${orWait} (${v.label["Outer Richmond"]})`);
    v = await click('.cct-measure button[data-v="crowd"]');
    v = await click('.cct-group button[data-v="school"]');
    check(v.group === "school" && v.label["Portola"] === poMin && /high schoolers/.test(v.city), `${w}: School trips switches the riders: Portola ${poMin} (${v.label["Portola"]})`);
    check(/[?&]group=school/.test(page.url()), `${w}: the choice is in the address (${page.url().replace(base, "")})`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `map-school-${w}.png`) });
    const cover = await page.evaluate(() => {
      const k = document.querySelector(".cct-key").getBoundingClientRect(), m = document.querySelector(".cct-map").getBoundingClientRect();
      return { overlap: !(k.bottom <= m.top || k.top >= m.bottom || k.right <= m.left || k.left >= m.right), controls: document.querySelectorAll(".cct-top .seg").length };
    });
    check(!cover.overlap && cover.controls === 2, `${w}: two controls, and the key covers none of the map (${JSON.stringify(cover)})`);
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }

  // the story, as the board draws it
  // 720: a board story laid out wide in a frame the map alone would call a phone
  for (const [si, steps] of STORIES.entries()) for (const [w, h] of [[1366, 768], [720, 900], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const S = si ? "school trips" : "commute";
    await page.goto(base + "/workspaces/test/docs/d" + si, { waitUntil: "load" });
    const framed = await page.waitForFunction(() => document.querySelector(".ms-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(framed, `${w} ${S}: the story frames the map`);
    if (!framed) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    const toStep = (i) => page.evaluate((i) => {
      const step = document.querySelectorAll(".ms-step")[i], sc = document.querySelector(".prose");
      sc.scrollTop += step.getBoundingClientRect().top - sc.getBoundingClientRect().top;
    }, i);
    await toStep(0);
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-graphic").dataset.shown, null, { timeout: 90000 }).then(() => true, () => false);
    check(loaded, `${w} ${S}: the framed map draws its first step`);
    for (let i = 0; i < steps.length; i++) {
      const before = await page.evaluate(() => document.querySelector(".ms-graphic").dataset.shown);
      if (i) await toStep(i);
      if (i) await page.waitForFunction((b) => document.querySelector(".ms-graphic").dataset.shown !== b, before, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(400);
      const st = { layer: "areas", group: "commute", measure: "crowd", metric: "crowd", ...steps[i].state };
      const v = await frame().evaluate(VIEW, NAMES).catch((e) => ({ error: e.message.slice(0, 160) }));
      if (v.error) { check(false, `${w} ${S}: step ${i + 1}: the frame answers (${v.error})`); continue; }
      // the step's words are on screen: its bold title and its first words
      const said = await page.evaluate(() => { const b = document.querySelector(".ms-box"); return b ? b.textContent.replace(/\s+/g, " ") : ""; });
      const title = (/\*\*(.+?)\*\*/.exec(steps[i].md) || [])[1] || "", first = steps[i].md.replace(/\*\*.+?\*\*/, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim().slice(0, 40);
      check(said.includes(title) && said.includes(first), `${w} ${S}: step ${i + 1}'s words are on screen ("${title}")`);
      // the crowding step on the lines and the flow layer draw a riders' flow instead (src/muni-riders.mjs; Bryan's step 2 spec)
      const flowStep = (st.layer === "lines" && st.metric === "crowd") || st.layer === "flow";
      const want = flowStep ? "" : { areas: "cc", dest: "cc-dest", lines: "cc-lines" }[st.layer];
      check(v.layer === st.layer && v.shown.join() === want && (flowStep ? v.rf > 0 : v.drawn > 0), `${w} ${S}: step ${i + 1} shows only its ${flowStep ? "flow" : st.layer + " layer"}, drawn (${v.layer}, ${v.shown}, ${flowStep ? v.rf : v.drawn} features)`);
      if (st.layer === "areas") check(v.group === st.group && v.measure === measureId(st.measure) && v.district === 0, `${w} ${S}: step ${i + 1} sets ${st.group} and ${st.measure} (${v.group}, ${v.measure})`);
      else if (st.school) check(v.school.join() === st.school && v.district === 0 && v.key.includes(st.school) && v.city.includes(st.school), `${w} ${S}: step ${i + 1} rings ${st.school} and its key and title name it (${v.school}; ${v.city})`);
      else check(v.district > 0 && new RegExp(`District ${st.district}`).test(v.key + v.city) && !v.school.length, `${w} ${S}: step ${i + 1} outlines District ${st.district} (${v.city})`);
      if (st.layer === "flow" && st.group === "school" && !st.school) check(/high schoolers/.test(v.key + v.city), `${w} ${S}: step ${i + 1}'s flow is the district's high schoolers (${v.city})`);
      if (st.layer === "lines") check(st.metric === "crowd" ? /standing room/.test(v.key) : /excess wait/.test(v.key), `${w} ${S}: step ${i + 1}'s key is the ${st.metric} key (${v.key.slice(0, 60)})`);
      // the words box sits where the step puts it on a laptop, and at the foot on a phone, and covers neither the key
      // nor what the step draws; the dest step draws its flow arrows
      const lay = await page.evaluate(() => {
        const b = document.querySelector(".ms-box"), r = b.getBoundingClientRect(), g = document.querySelector(".ms-graphic").getBoundingClientRect();
        return { box: b.dataset.box, left: r.left - g.left, right: g.right - r.right, top: r.top - g.top, bottom: g.bottom - r.bottom, rect: [r.left - g.left, r.top - g.top, r.right - g.left, r.bottom - g.top] };
      });
      const seen = await frame().evaluate((rc) => {
        const map = document.querySelector(".cct-map").sfGL, k = document.querySelector(".cct-key").getBoundingClientRect();
        const ids = ["cc", "cc-dest", "cc-lines"].filter((id) => map.getLayoutProperty(id, "visibility") !== "none");
        // what the step is about: on the dest layer the bubbles that print their riders, elsewhere everything drawn
        const fs = map.queryRenderedFeatures({ layers: ids }).filter((f) => !ids.includes("cc-dest") || f.properties.n >= 150), hit = fs.filter((f) => { const p = map.project(f.geometry.type === "Point" ? f.geometry.coordinates : f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)]); return p.x > rc[0] && p.x < rc[2] && p.y > rc[1] && p.y < rc[3]; });
        return { key: !(k.right <= rc[0] || k.left >= rc[2] || k.bottom <= rc[1] || k.top >= rc[3]), covered: hit.length, total: fs.length,
          flow: map.getLayoutProperty("cc-flow", "visibility") !== "none" ? map.queryRenderedFeatures({ layers: ["cc-flow"] }).length : 0 };
      }, lay.rect);
      const wantBox = w > 640 ? steps[i].state.box || "middle-left" : null;
      if (wantBox) {
        check(lay.box === wantBox && (wantBox.startsWith("top") ? lay.top < 30 : true) && (wantBox.endsWith("right") ? lay.right < 30 : lay.left < 30), `${w} ${S}: step ${i + 1}'s box sits ${wantBox} (${lay.box}, ${Math.round(lay.left)}/${Math.round(lay.top)})`);
        check(!seen.key, `${w} ${S}: step ${i + 1}'s box covers none of the key`);
        check(seen.covered === 0, `${w} ${S}: step ${i + 1}'s box covers none of what it draws (${seen.covered} of ${seen.total})`);
      } else check(lay.bottom < 30 && lay.left < 20 && lay.right < 20, `${w} ${S}: step ${i + 1}'s box sits at the foot of the map`);
      check(st.layer === "dest" ? seen.flow > 0 : seen.flow === 0, `${w} ${S}: step ${i + 1} draws flow arrows only on the dest layer (${seen.flow})`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `story${si}-${w}-${i + 1}.png`) });
    }
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
