// The injury story's Area control is the Street Safety map's own (Bryan, 2026-12-15, on Part 1.6 at the step that picks
// District 5: "The dropdown looks weird, cause most of the districts are missing. please use the actual dropdown and
// label where possible."). The story frame (src/pages/embed-street-safety.mjs storyFrame()) had a hand-built list of
// All of San Francisco and Districts 4 to 6; it now draws src/area-select.mjs areaControl(), the field and Web Awesome
// popover the full map (src/pages/transportation-street-safety.mjs) draws.
//
// In a real browser, with the frame given the story's step that picks a district (tests/fixtures/
// injury-part-1-story.mdx, the first step with controls ["area"] and filter.area), at 1366 and 390:
//   - the control is the shared one: the #ss-area-btn field and its wa-popover.ss-area-pop;
//   - its label is the full map's label, and it lists the same choices: All of San Francisco, all 11 Supervisor
//     districts in order and every neighborhood;
//   - acting the step out, the pointer opens that popover and points at the step's district, in sight in the frame;
//   - once the step has drawn, the popover is closed and the field reads the step's district, marked selected.
//
// The same frame's camera steps (Bryan, 2026-12-15: "Move the speed camera label somewhere where it's not under the
// text boxes and use highlight color for callouts", and on Running Red Lights: "Running red lights shouldn't have a
// callout labeling illegal right turns? And put the red light camera callout on a camera that's not under the text
// box"), with the room the flow story's words box takes sent as the step's pad, as flow-story.mjs pad() sends it:
//   - one callout per step, "Speed camera" or "Red light camera", and none naming right turns;
//   - no callout's box is in the words box's room (nor the top strip under the Skip to End button), nor runs off the frame;
//   - the callouts take the map stories' callout colour (src/map-callouts.mjs LABEL.ink).
//
// Run: node tests/injury-story-area-control-browser-test.mjs. Needs Playwright's Chromium and the network (Web Awesome,
// MapLibre and the basemap). SHOTS=<dir> also saves a picture of the open popover at each width.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";

const DOOR = "/workspaces/test/apps/site";
process.env.SITE_BASE_PATH = DOOR;   // the frame's data rides inline under an app door, as on the board
const { parseSteps, stopsOf } = await import("../src/safety-map/story.mjs");
const embed = await import("../src/pages/embed-street-safety.mjs");
const full = await import("../src/pages/transportation-street-safety.mjs");

const story = fs.readFileSync(path.join(SITE, "tests/fixtures/injury-part-1-story.mdx"), "utf8");
const block = /^<MapStory map="street-safety"([^\n]*)>\n([\s\S]*?)^<\/MapStory>/m.exec(story);
if (!block) throw new Error("the fixture has no <MapStory map=\"street-safety\"> block");
const stop = parseSteps(block[2], "injury-part-1-story.mdx").flatMap((s) => stopsOf(s).map((b) => b.state))
  .find((s) => (s.controls || []).includes("area") && s.filter && s.filter.area && s.filter.area.district && s.click === "area");
if (!stop) throw new Error("the fixture has no step that picks a district with the Area control");
const district = stop.filter.area.district;

// The full map's own Area control: its label and its choices, in order.
const fullHtml = full.render();
const lab = /id="ss-area-lab">([^<]*)</.exec(fullHtml);
if (!lab) throw new Error("the full Street Safety map has no #ss-area-lab");
const listHtml = /<div role="listbox" id="ss-area-list"[\s\S]*?<\/wa-popover>/.exec(fullHtml)[0];
const fullOpts = [...listHtml.matchAll(/class="ss-opt"[^>]*data-value="([^"]*)" data-label="([^"]*)"/g)].map((m) => [m[1], m[2]]).filter(([v]) => v !== "draw");
const FULL_DISTRICTS = fullOpts.filter(([v]) => /^district:/.test(v)).map(([, l]) => l);

const { LABEL } = await import("../src/map-callouts.mjs");
const INK = "rgb(" + [1, 3, 5].map((i) => parseInt(LABEL.ink.slice(i, i + 2), 16)).join(", ") + ")";
// Part 1.6's two camera steps (content/transportation/safer-streets-whitepaper/part-1/injuries.mdx, Unsafe Speed [2]
// and Running Red Lights [2]).
const CAMERA_STEPS = [
  ["speed", ["Speed camera"], { view: "injuries", hin: ["2024"], filter: { years: [2021, 2026], cause: ["unsafe-speed"] }, chart: { id: "by-cause", top: true }, cameras: true }],
  ["red light", ["Red light camera"], { view: "injuries", hin: ["2024"], filter: { years: [2021, 2026], cause: ["red-light"] }, chart: { id: "by-cause" }, click: "bar:red-light", cameras: "red-light" }],
];
// The flow story's pad (flow-story.mjs pad()): a wide story's words column on the left, a phone's panel at the foot.
const PAD = { wide: { top: 72, right: 24, bottom: 30, left: 450 }, narrow: { top: 64, right: 12, bottom: 330, left: 12 } };
const framePage = embed.pages().find((p) => p.path === embed.STORY_PATH.replace(/\/$/, ""));
const DATA = path.join(SITE, "data/street-safety");
const HOST = (kind) => `<!doctype html><html><head><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style></head><body>
<iframe src="${DOOR}${embed.STORY_PATH}?story=1&flow"></iframe>
<script>
var f = document.querySelector("iframe");
window.send = function (state, duration) { f.contentWindow.postMessage({ type: "sfworks:sm-state", state: state, duration: duration, pad: ${JSON.stringify(PAD[kind])} }, "*"); };
window.addEventListener("message", function (e) { if (e.data && e.data.type === "sfworks:sm-ready") window.ready = true; if (e.data && e.data.type === "sfworks:sm-idle") window.idle = e.data.n; });
</script></body></html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x").pathname;
  const send = (body, t) => { res.writeHead(200, { "content-type": t }); res.end(body); };
  if (u === "/wide" || u === "/narrow") return send(HOST(u.slice(1)), "text/html; charset=utf-8");
  if (u === DOOR + embed.STORY_PATH) return send(framePage.html, "text/html; charset=utf-8");
  const d = /^\/workspaces\/test\/apps\/site\/(?:transportation\/street-safety\/data|data\/street-safety)\/(.+)$/.exec(u);
  if (d && !d[1].includes("..") && fs.existsSync(path.join(DATA, d[1])) && fs.statSync(path.join(DATA, d[1])).isFile()) return send(fs.readFileSync(path.join(DATA, d[1])), "application/json");
  res.writeHead(404);
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};

check(FULL_DISTRICTS.length === 11, `the full map lists the 11 Supervisor districts (${FULL_DISTRICTS.length})`);

const browser = await chromium.launch();
try {
  for (const [w, h, kind] of [[1366, 768, "wide"], [390, 844, "narrow"]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}/${kind}`, { waitUntil: "load" });
    const ready = await page.waitForFunction(() => window.ready, null, { timeout: 120000 }).then(() => true, () => false);
    check(ready, `${w}: the story frame loads its data`);
    if (!ready) { console.log(errors.join("\n")); await page.close(); continue; }
    const frame = page.frames().find((f) => f.url().includes(embed.STORY_PATH));
    await frame.waitForFunction(() => customElements.get("wa-popover"), null, { timeout: 30000 }).catch(() => {});

    // Act the step out: the pointer opens the popover and points at the district.
    await page.evaluate((s) => window.send(s, 1400), stop);
    const open = await frame.waitForFunction((v) => {
      const pop = document.querySelector('[data-ctl="area"] wa-popover.ss-area-pop'), o = document.querySelector('.ss-opt[data-value="' + v + '"]');
      if (!pop || !pop.open || !o) return false;
      const r = o.getBoundingClientRect();
      return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    }, `district:${district}`, { timeout: 8000 }).then(() => true, () => false);
    check(open, `${w}: acting the step out opens the Area popover with District ${district} in sight`);
    if (open && process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SHOTS, `injury-area-open-${w}.png`) }); }

    await page.waitForFunction(() => window.idle, null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(400);
    const got = await frame.evaluate(() => {
      const ctl = document.querySelector('[data-ctl="area"]');
      const pop = ctl && ctl.querySelector("wa-popover.ss-area-pop");
      const opts = ctl ? [...ctl.querySelectorAll(".ss-opt")].map((o) => [o.dataset.value, o.dataset.label]) : [];
      const sel = ctl ? [...ctl.querySelectorAll('.ss-opt[aria-selected="true"]')].map((o) => o.dataset.value) : [];
      const lab = ctl && ctl.querySelector("#ss-area-lab");
      return {
        shown: !!ctl && !ctl.hidden && ctl.getBoundingClientRect().height > 0,
        button: !!(ctl && ctl.querySelector("#ss-area-btn")), popover: !!pop, popOpen: !!(pop && pop.open),
        label: lab ? lab.textContent.trim() : null, field: ctl && ctl.querySelector("[data-area-label]") ? ctl.querySelector("[data-area-label]").textContent.trim() : null,
        opts, sel,
      };
    });
    const districts = got.opts.filter(([v]) => /^district:/.test(v)).map(([, l]) => l);
    check(got.shown && got.button && got.popover, `${w}: the step shows the shared Area control, its field and Web Awesome popover (shown ${got.shown}, field ${got.button}, popover ${got.popover})`);
    check(got.label === lab[1].trim(), `${w}: its label is the full map's, "${lab[1].trim()}" (got ${JSON.stringify(got.label)})`);
    check(districts.length === 11 && JSON.stringify(districts) === JSON.stringify(FULL_DISTRICTS), `${w}: it lists all 11 districts in order (${districts.join(", ")})`);
    check(JSON.stringify(got.opts) === JSON.stringify(fullOpts), `${w}: it lists the full map's ${fullOpts.length} choices (got ${got.opts.length})`);
    check(got.field === `District ${district}` && JSON.stringify(got.sel) === JSON.stringify([`district:${district}`]), `${w}: the field reads District ${district}, marked selected (${got.field}, ${got.sel})`);
    check(!got.popOpen, `${w}: the popover closes once the step has drawn`);
    // The camera steps.
    for (const [name, labels, state] of CAMERA_STEPS) {
      const before = await page.evaluate(() => window.idle || 0);
      await page.evaluate((s) => window.send(s, 0), state);
      await page.waitForFunction((b) => (window.idle || 0) > b, before, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(800);
      const pad = PAD[kind];
      const seen = await frame.evaluate((pad) => {
        const W = innerWidth, H = innerHeight;
        const room = [{ left: 0, top: 0, right: pad.left, bottom: H }, { left: 0, top: H - pad.bottom, right: W, bottom: H }, { left: 0, top: 0, right: W, bottom: pad.top }];
        const hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        // every camera label, the shared callouts and any drawn on a camera's own marker
        const spans = [...document.querySelectorAll(".sf-callout span, .sst-cam span")];
        return {
          icons: document.querySelectorAll(".sst-cam").length,
          labels: spans.map((x) => x.textContent),
          under: spans.filter((x) => room.some((r) => hit(x.getBoundingClientRect(), r))).map((x) => x.textContent),
          off: spans.filter((x) => { const r = x.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > W || r.bottom > H; }).length,
          colours: spans.map((x) => getComputedStyle(x).backgroundColor),
        };
      }, pad);
      check(seen.labels.join() === labels.join(), `${w}: ${name} cameras: one callout, ${labels.join()} (${seen.icons} cameras, callouts ${JSON.stringify(seen.labels)})`);
      check(!seen.labels.some((l) => /right turn/i.test(l)), `${w}: ${name} cameras: no callout names right turns`);
      check(seen.under.length === 0 && seen.off === 0, `${w}: ${name} cameras: no callout under the words box or off the frame (under ${JSON.stringify(seen.under)}, off ${seen.off})`);
      check(seen.colours.length > 0 && seen.colours.every((c) => c === INK), `${w}: ${name} cameras: callouts in the highlight colour ${LABEL.ink} (${seen.colours})`);
    }
    check(errors.length === 0, `${w}: no page errors${errors.length ? ": " + errors.join("; ").slice(0, 200) : ""}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.log(`\n${failures.length} failed`);
  process.exit(1);
}
console.log("\nall passed");
