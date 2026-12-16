// Who Rides Crowded Buses in a real browser: the explorable map's two controls, and the crowding stories Part 1 carries
// (the two <MapStory map="crowding"> blocks in content/transportation/safer-streets-whitepaper/part-1/transit.mdx)
// through the board's <MapStory> around the real page. Bryan, by voice,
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
// The stories, at 1366 by 768, 720 by 900 and 390 by 844, as the board draws them (a stand-in board,
// tests/board-flow-story.mjs), their words scrolling over the map (flow-story.mjs; Bryan, 2026-12-11): one panel per
// part, each with its words and no title; each panel, scrolled to, is alone and whole on screen with Skip to End (a
// "[n.m]" part's panel and the one before it share the screen, and each is checked as the newest panel in), sends
// the framed map its state, and the map sets its layer, district, group, measure and metric to it and draws something
// for it, clear of the panel on a wide screen; then Skip to End leaves a thumbnail and opens the story again.
//
// Run: node tests/crowded-trips-browser-test.mjs [--shots <dir>]. Needs Playwright's Chromium and the network
// (Scrollama from esm.sh, MapLibre and the basemap).

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { storyBlocks, panelsOf, boardHost, WHERE, LISTEN, ARRIVED, skipToEnd } from "./board-flow-story.mjs";

const SHOTS = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const COMPONENTS = path.join(SITE, "content/transportation/safer-streets-whitepaper/components");
// the morning commute, then school trips (Bryan, 2026-12-09: "Please edit and fill in parts of the story and then
// implement draft"): each its own <MapStory>, each panel checked for its map layers and its words
const BLOCKS = storyBlocks("content/transportation/safer-streets-whitepaper/part-1/transit.mdx", "crowding");
if (BLOCKS.length < 2) throw new Error(`part-1/transit.mdx has ${BLOCKS.length} <MapStory map="crowding"> blocks, not 2 or more`);
const PANELS_OF = BLOCKS.map(panelsOf);

const pg = await import("../src/pages/transportation-muni-crowded-trips.mjs");
const { measureId, tripShare } = await import("../src/muni-crowded-trips.mjs");
const { crowdedCommutes } = await import("../src/muni-crowded-commutes.mjs");
const sp = await import("../src/pages/transportation-muni-crowded-trips-story.mjs");
const PAGE = pg.render(), STORY_PAGE = sp.render();
const TOOL = pg.path + "/", STORY_TOOL = sp.path + "/";
const FLOWS = new Map([...pg.pages(), ...sp.pages()].map((f) => [f.path, f.html]));
const DOOR = "/workspaces/test/apps/site";

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  const send = (body, t, extra = {}) => { res.writeHead(200, { "content-type": t, ...extra }); res.end(body); };
  const dm = /^\/workspaces\/test\/docs\/d(\d)$/.exec(u);
  if (dm && BLOCKS[+dm[1]]) return send(boardHost("crowding", BLOCKS[+dm[1]]), "text/html; charset=utf-8");
  if (u === "/workspaces/test/embeds") return send(JSON.stringify({ embeds: { site: { appDocId: "site" } } }), "application/json");
  const m = /^\/components\/([\w-]+\.mjs)$/.exec(u);
  if (m && fs.existsSync(path.join(COMPONENTS, m[1]))) return send(fs.readFileSync(path.join(COMPONENTS, m[1])), "text/javascript; charset=utf-8");
  if (u === TOOL) return send(PAGE, "text/html; charset=utf-8");
  const fl = FLOWS.get(u);
  if (fl) return send(fl, "text/javascript");
  // the story frames the explorable map's page (src/muni-crowded-trips.mjs MAP)
  if (u === DOOR + TOOL) return send(PAGE, "text/html; charset=utf-8", { "content-security-policy": "sandbox allow-scripts" });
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
    pair: fig.querySelector(".cct-pair").hidden ? "" : fig.dataset.drawn || "",
    key: fig.querySelector(".cct-key").textContent, city: fig.querySelector(".cct-city").textContent,
    shown: ["cc", "cc-tract", "cc-dest", "cc-lines"].filter(vis).filter((id) => id !== "cc-tract" || map.getSource("cc-tract").serialize().data.features.length), district: map && map.getSource("cc-district").serialize().data.geometry.coordinates.length,
    rf: map && map.getSource("rf") ? map.getSource("rf").serialize().data.features.length : 0,
    school: map && map.getSource("cc-school") ? map.getSource("cc-school").serialize().data.features.map((f) => f.properties.name) : [] };
};
const NAMES = ["Outer Richmond", "Portola", "Castro/Upper Market"];
// In the frame, from now on: how many frames the map renders, and in how many of them none of the riders' marks (the
// bubbles, the lines, the flow) has a feature on screen. A step's change-over keeps the step before on screen until the
// next has loaded, so that count stays 0 (Bryan, 2026-12-12: "Built all transition in a way where there's no
// intermediate step").
const BLANKS = () => {
  const map = document.querySelector("figure.cct .cct-map").sfGL;
  if (window.__blankOff) window.__blankOff();
  window.__blank = { frames: 0, blank: 0 };
  const f = () => {
    const ids = ["cc", "cc-tract", "cc-dest", "cc-lines", "rf-line"].filter((id) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none");
    window.__blank.frames++;
    // marks counted from what the tiles draw, since MapLibre's query can answer 0 for a layer that is drawn
    const marks = (id) => map.style.tileManagers[map.getLayer(id).source]._inViewTiles.getAllTiles().reduce((n, t) => n + (t.buckets[id] && t.buckets[id].layoutVertexArray ? t.buckets[id].layoutVertexArray.length : 0), 0);
    if (!ids.some((id) => marks(id) > 0)) window.__blank.blank++;
  };
  map.on("render", f);
  window.__blankOff = () => map.off("render", f);
};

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
    check(v.measure === "wait" && v.label["Outer Richmond"] === orWait + " min" && /Average wait/.test(v.key), `${w}: Average wait switches the field: Outer Richmond ${orWait} min (${v.label["Outer Richmond"]})`);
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

  // the stories, as the board draws them: their words scroll over the map (flow-story.mjs), a panel a part
  // 720: a board story laid out wide in a frame the map alone would call a phone
  for (const [si, block] of BLOCKS.entries()) for (const [w, h] of [[1366, 768], [720, 900], [390, 844]]) {
    const PANELS = PANELS_OF[si], S = ["commute", "wait", "school trips"][si] || "story " + (si + 1);
    const label = (i) => `panel ${i + 1} (step ${PANELS[i].step + 1}${PANELS[i].beat > 1 ? ", part " + PANELS[i].beat : ""})`;
    const page = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    await page.addInitScript(LISTEN, "sfworks:cc-state");
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + "/workspaces/test/docs/d" + si, { waitUntil: "load" });
    const framed = await page.waitForFunction(() => document.querySelector(".ms-flow .fl-panel") && document.querySelector(".ms-flow .fl-graphic iframe"), null, { timeout: 15000 }).then(() => true, () => false);
    check(framed, `${w} ${S}: the story draws its panels and frames the map`);
    if (!framed) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = () => page.frames().find((f) => f.url().includes(DOOR + "/"));
    const texts = await page.evaluate(() => [...document.querySelectorAll(".ms-flow .fl-panel")].map((p) => p.textContent.replace(/\s+/g, " ").trim()));
    // On a phone a tall part's words split at paragraphs into boxes of their own (flow-story.mjs phoneSplit; Bryan,
    // 2026-12-14), so a part's boxes are found by their words: D[i] is part i's first box.
    const bare = (t) => t.replace(/\s+/g, ""), D = [];
    let k = 0;
    const joined = PANELS.map((p) => { D.push(k); let t = texts[k++] || ""; while (k < texts.length && bare(t) !== bare(p.text) && bare(p.text).startsWith(bare(t))) t += " " + texts[k++]; return t; });
    D.push(k);
    const wrong = PANELS.map((p, i) => (bare(joined[i]) === bare(p.text) ? null : `${label(i)}: "${(joined[i] || "").slice(0, 40)}"`)).filter(Boolean);
    check(k === texts.length && !wrong.length, `${w} ${S}: one panel per part, each with its words and no title (${texts.length} boxes for ${PANELS.length} parts${wrong.length ? "; " + wrong.join("; ") : ""})`);
    await page.evaluate(() => { const sc = document.querySelector(".prose"); sc.scrollTop += document.querySelector(".ms-flow").getBoundingClientRect().top - sc.getBoundingClientRect().top; });
    const loaded = await page.waitForFunction(() => document.querySelector(".ms-flow").sfShown != null, null, { timeout: 90000 }).then(() => true, () => false);
    check(loaded, `${w} ${S}: the framed map draws its first step`);
    for (let i = 0; i < PANELS.length; i++) {
      const n = label(i), d = D[i], dn = D[i + 1];
      const before = await page.evaluate(() => document.querySelector(".ms-flow").sfShown);
      // the pair step's two small maps cover the big one, so a change into or out of it isn't watched
      // a step showing an SFMTA slide covers the map with it, so as with the pair, the map under it is not checked
      const watch = i > 0 && PANELS[i].state.layer !== "pair" && PANELS[i - 1].state.layer !== "pair" && !PANELS[i].state.slide && !PANELS[i - 1].state.slide;
      if (watch) await frame().evaluate(BLANKS);
      await page.evaluate((i) => document.querySelector(".ms-flow").sfStep(i), d);
      // A "[n.m]" part's panel follows the one before it at a quarter screen, so it comes in while that one is only
      // halfway up (Bryan, 2026-12-11: "I want it in a separate text box appearing sooner than usual (when the first
      // textbox is only halfway up)"). Held at the middle, the pair are on screen together, and neither can be alone on
      // screen; each is read where it is the newest panel in, with the panel after it just below the screen's foot.
      const near = await page.evaluate((i) => { const ps = document.querySelectorAll(".ms-flow .fl-panel"); return [ps[i].classList.contains("fl-near"), i > 0 && ps[i - 1].classList.contains("fl-near")]; }, d);
      const paired = near[0] || near[1];
      // On a narrow screen (760 px and under) the panels rest one at a time at the screen's foot, clear of the stage's
      // focus above, so the pair share the screen while the partner rises over the first: the check is made there,
      // from the first of the pair, with the partner half way up its own height.
      const stack = w <= 760;
      if (paired && stack && near[0]) {
        await page.waitForTimeout(300);
        await page.evaluate((i) => {
          const sc = document.querySelector(".prose"), r = document.querySelectorAll(".ms-flow .fl-panel")[i].getBoundingClientRect(), foot = sc.getBoundingClientRect().top + sc.clientTop + sc.clientHeight;
          sc.scrollBy({ top: r.top - foot + r.height / 2, behavior: "instant" });
        }, dn);
        await page.waitForTimeout(300);
        const both = await page.evaluate(WHERE);
        check(both.showing.includes(d) && both.showing.includes(dn), `${w} ${S}: ${n}: as its [n.m] partner rises, the two share the screen (${both.showing.map((k) => k + 1)})`);
        await page.evaluate((i) => document.querySelector(".ms-flow").sfStep(i), d);
        await page.waitForTimeout(300);
      }
      if (paired && !stack) {
        await page.waitForTimeout(300);
        const both = await page.evaluate(WHERE), pair = near[0] ? dn : d - 1;
        check(both.showing.includes(d) && both.showing.includes(pair), `${w} ${S}: ${n}: held at the middle, it shares the screen with its [n.m] partner, panel ${pair + 1} (${both.showing.map((k) => k + 1)})`);
      }
      if (paired) {
        if (i + 1 < PANELS.length) await page.evaluate((i) => {
          const sc = document.querySelector(".prose"), r = document.querySelectorAll(".ms-flow .fl-panel")[i].getBoundingClientRect(), top = sc.getBoundingClientRect().top + sc.clientTop;
          sc.scrollBy({ top: r.top - (top + sc.clientHeight) - 12, behavior: "instant" });
        }, dn);
      }
      const arrived = await frame().waitForFunction(ARRIVED, PANELS[i].state, { timeout: 15000 }).then(() => true, () => false);
      if (i) await page.waitForFunction((b) => document.querySelector(".ms-flow").sfShown !== b, before, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(400);
      const sent = await frame().evaluate(() => (window.__states || []).slice(-1)[0]);
      check(arrived, `${w} ${S}: ${n}: the map gets the panel's state (${JSON.stringify(sent).slice(0, 120)})`);
      // the panel's words are on screen, alone and whole
      const at = await page.evaluate(WHERE);
      if (paired) {
        const own = await page.evaluate((i) => { const p = document.querySelectorAll(".ms-flow .fl-panel")[i], r = p.getBoundingClientRect(); return { text: p.textContent.replace(/\s+/g, " ").trim(), box: { top: r.top, bottom: r.bottom, left: r.left, right: r.right } }; }, d);
        check(at.showing.at(-1) === d && bare(PANELS[i].text).startsWith(bare(own.text)), `${w} ${S}: ${n}: its words are the newest on screen (panels ${at.showing.map((k) => k + 1)}; "${own.text.slice(0, 50)}...")`);
        at.box = own.box;
      } else check(at.showing.length === 1 && at.showing[0] === d && !!at.text && bare(PANELS[i].text).startsWith(bare(at.text)), `${w} ${S}: ${n}: only its words are on screen ("${at.text.slice(0, 50)}...")`);
      check(!!at.box && at.box.top >= at.view.top - 1 && at.box.bottom <= at.view.bottom + 1 && at.box.left >= 0 && at.box.right <= at.vw, `${w} ${S}: ${n}: its panel is whole on screen`);
      check(at.exit.top >= at.view.top && at.exit.right <= at.vw && at.exit.bottom - at.exit.top >= 44, `${w} ${S}: ${n}: Skip to End stays on screen`);
      const st = { layer: "areas", group: "commute", measure: "crowd", metric: "crowd", ...PANELS[i].state };
      const v = await frame().evaluate(VIEW, NAMES).catch((e) => ({ error: e.message.slice(0, 160) }));
      if (v.error) { check(false, `${w} ${S}: ${n}: the frame answers (${v.error})`); continue; }
      if (watch) {
        const b = await frame().evaluate(() => { window.__blankOff(); return window.__blank; });
        check(b.frames > 0 && b.blank === 0, `${w} ${S}: ${n}: no frame on the way from the step before is empty (${b.blank} of ${b.frames})`);
      }
      // the crowding step on the lines and the flow layer draw a riders' flow instead (src/muni-riders.mjs; Bryan's step 2 spec)
      const flowStep = (st.layer === "lines" && st.metric === "crowd") || st.layer === "flow";
      if (st.slide) check(await page.evaluate(() => !!document.querySelector(".ms-flow .fl-slide.fl-up")), `${w} ${S}: ${n} shows its slide over the map`);
      else if (st.layer === "pair") {
        const [a, b] = (v.pair || "").split("+").map(Number);
        // the two maps cover the big one, whatever it still draws underneath
        // a "pane" state shows the one small map it names (by high school, or by home district) across the frame
        const okPair = st.pane === "school" ? a > 0 : st.pane ? b > 0 : a > 0 && b > 0;
        check(v.layer === "pair" && okPair, `${w} ${S}: ${n} shows ${st.pane ? "its " + st.pane + " small map" : "its two small maps, by high school and by home district, each"} drawn (${v.layer}, ${v.pair})`);
      } else {
        // an areas step "by" tract shades the tracts (cc-tract) in place of the bubbles (Bryan, 2026-12-14: equity by the smallest area)
        const want = flowStep ? "" : st.layer === "areas" && st.by === "tract" ? "cc-tract" : { areas: "cc", dest: "cc-dest", lines: "cc-lines" }[st.layer];
        check(v.layer === st.layer && v.shown.join() === want && (flowStep ? v.rf > 0 : v.drawn > 0), `${w} ${S}: ${n} shows only its ${flowStep ? "flow" : st.layer + " layer"}, drawn (${v.layer}, ${v.shown}, ${flowStep ? v.rf : v.drawn} features)`);
        // an areas step that names a district outlines it (Bryan, 2026-12-12: "Highlight D9 and add a label for 'District 9'")
        if (st.layer === "areas") check(v.group === st.group && v.measure === measureId(st.measure) && (st.district || st.tract ? v.district > 0 : v.district === 0), `${w} ${S}: ${n} sets ${st.group} and ${st.measure}${st.district ? ", District " + st.district + " outlined" : st.tract ? ", tract " + st.tract + " outlined" : ""} (${v.group}, ${v.measure}, ${v.district} points)`);
        // (a story view may drop the map's title, as the commuters' flow does)
        else if (st.school) check(v.school.join() === st.school && v.district === 0 && v.key.trim().startsWith("% of students on standing-room only bus") && (!v.city.trim() || v.city.includes(st.school)), `${w} ${S}: ${n} rings ${st.school}, its title names it and its key is only "% of students on standing-room only bus" and the scale (${v.school}; ${v.key}; ${v.city})`);
        // the story's view of the commuters' flow drops the map's title, so only the outline names the district there
        // (Bryan, 2026-12-11, on "Crowding on the Commutes": "there's too many confusing numbers on the map")
        // a step on one tract (Bryan, 2026-12-14: the smallest area) outlines that tract and rings no schools
        else if (st.tract && !st.district) check(v.district > 0 && !v.school.length, `${w} ${S}: ${n} outlines tract ${st.tract} (${v.district} points)`);
        else if (flowStep && st.layer === "lines") check(v.district > 0 && !v.school.length, `${w} ${S}: ${n} outlines District ${st.district} (${v.district} points)`);
        // and rings the schools it names, none else (Bryan, 2026-12-12: "Mark and show labels for destination high schools")
        else check(v.district > 0 && new RegExp(`District ${st.district}`).test(v.key + v.city) && v.school.slice().sort().join() === (st.schools || []).slice().sort().join(), `${w} ${S}: ${n} outlines District ${st.district}${st.schools ? " and rings its " + st.schools.length + " schools" : ""} (${v.city}; ${v.school.join(", ")})`);
        if (st.layer === "flow" && st.group === "school" && !st.school) check(/high schoolers/.test(v.key + v.city), `${w} ${S}: ${n}'s flow is the district's high schoolers (${v.city})`);
        if (st.layer === "lines") check(st.metric === "crowd" ? /standing room/.test(v.key) : /excess wait/.test(v.key), `${w} ${S}: ${n}'s key is the ${st.metric} key (${v.key.slice(0, 60)})`);
      }
      // On a wide screen the map keeps the panels' column clear: the panel covers neither the key nor what the step
      // draws. On a phone the panels pass over the map. Only the dest layer draws flow arrows.
      const rect = await page.evaluate(() => {
        const g = document.querySelector(".fl-graphic").getBoundingClientRect(), r = [...document.querySelectorAll(".ms-flow .fl-panel")].map((p) => p.getBoundingClientRect()).find((r) => r.bottom > g.top && r.top < g.bottom);
        return r ? [r.left - g.left, r.top - g.top, r.right - g.left, r.bottom - g.top] : null;
      });
      const seen = await frame().evaluate((rc) => {
        const map = document.querySelector(".cct-map").sfGL, k = document.querySelector(".cct-key").getBoundingClientRect();
        const ids = ["cc", "cc-dest", "cc-lines"].filter((id) => map.getLayoutProperty(id, "visibility") !== "none");
        // what the step is about: on the dest layer the bubbles that print their riders, elsewhere everything drawn
        const fs = ids.length ? map.queryRenderedFeatures({ layers: ids }).filter((f) => !ids.includes("cc-dest") || f.properties.n >= 150) : [];
        const hit = fs.filter((f) => { const p = map.project(f.geometry.type === "Point" ? f.geometry.coordinates : f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)]); return p.x > rc[0] && p.x < rc[2] && p.y > rc[1] && p.y < rc[3]; });
        return { key: k.width > 0 && !(k.right <= rc[0] || k.left >= rc[2] || k.bottom <= rc[1] || k.top >= rc[3]), covered: hit.length, total: fs.length,
          flow: map.getLayoutProperty("cc-flow", "visibility") !== "none" ? map.queryRenderedFeatures({ layers: ["cc-flow"] }).length : 0 };
      }, rect || [0, 0, 0, 0]);
      if (w > 760 && !st.slide) {
        check(!seen.key, `${w} ${S}: ${n}'s panel covers none of the key`);
        // a step that frames a district or tract fills the whole frame with it, and the words may sit over part of it
        // (Bryan, 2026-12-14: "zoom the region in focus to fill the screen ... it's okay to be behind the text boxes")
        if (!st.district && !st.tract) check(seen.covered === 0, `${w} ${S}: ${n}'s panel covers none of what it draws (${seen.covered} of ${seen.total})`);
      }
      check(st.layer === "dest" ? seen.flow > 0 : seen.flow === 0, `${w} ${S}: ${n} draws flow arrows only on the dest layer (${seen.flow})`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `story${si}-${w}-${i + 1}.png`) });
    }
    // Skip to End leaves a thumbnail of the map with the text after the story just below it, and its button opens it again.
    const { left, again } = await skipToEnd(page);
    check(left.w <= 280 && left.h >= 60 && left.h <= 160 && left.opens && left.at >= 0 && left.at < 0.4 * h && left.below >= 0 && left.below < 200, `${w} ${S}: Skip to End leaves a thumbnail of the map with the text after the story just below it (${JSON.stringify(left)})`);
    check(Math.abs(again[0]) <= 2 && again[1] > 0.95, `${w} ${S}: and its button opens the story again from the start (${again})`);
    check(!errors.length, `${w}: no script errors${errors.length ? ": " + errors.join("; ") : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
