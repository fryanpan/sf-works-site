// The wait-time story's simulated bus stop (src/wait-sim.mjs). Bryan, 2026-12-11, on the crowding story page: "Please
// update Story 1 and also prototype Story 2 for review", Story 2 being an animated stop that shows average wait =
// scheduled wait + excess wait, Transport for London's measure, against SFMTA's on-time check.
// Checks: the excess-wait arithmetic on known gaps; that the simulated riders' own average lands on that arithmetic,
// so the counter a reader watches ends on the figure the words give; that the story's words carry the simulation's
// figures; and that each of the six scenes draws.
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseHTML } from "linkedom";
import { spawnSync } from "node:child_process";
import { waitSim, figures, waitSimPage, mss, riderLook } from "../src/wait-sim.mjs";

// TfL's arithmetic: riders who arrive at random wait sum(h^2) / (2 sum(h)) on average.
const formula = (g) => g.reduce((x, h) => x + h * h, 0) / (2 * g.reduce((x, h) => x + h, 0));
assert.equal(formula([6, 6, 6, 6, 6]), 3, "even 6-minute gaps: 3 minutes");
assert.equal(formula([2, 10, 1, 10, 7]), 254 / 60, "the uneven gaps: 254/60 minutes");

// Each rider's timer reads m:ss (Bryan, 2026-12-11: "Show wait time for each person as m:ss").
assert.deepEqual([0, 59 / 60, 1, 12 + 5 / 60, 2 + 7 / 60, 0.1].map(mss), ["0:00", "0:59", "1:00", "12:05", "2:07", "0:06"]);

const w = waitSim(), f = figures();
assert.equal(w.n, 30, "30 passengers (Bryan: \"have maybe only 30 people arrive randomly\")");
assert.equal(w.arrive.length, 30);
assert.ok(w.arrive.every((a) => a > 0 && a <= 30), "every passenger arrives in the half hour");
assert.deepEqual(w.uneven.buses, [2, 12, 13, 23, 30], "the uneven buses keep 5 in the half hour");
assert.ok(w.uneven.gaps.every((g) => g >= 1 && g <= 10), "gaps between 1 and 10 minutes");
assert.equal(w.even.formula, formula(w.even.gaps));
assert.equal(w.uneven.formula, formula(w.uneven.gaps));
const r1 = (x) => Math.round(x * 10) / 10;
assert.equal(r1(w.even.avg), r1(w.even.formula), "the riders' own average matches the schedule's wait to a decimal");
assert.equal(r1(w.uneven.avg), r1(w.uneven.formula), "and the uneven run's");
assert.deepEqual([f.scheduledWait, f.averageWait, f.excessWait, f.okBuses, f.buses], [3, 4.2, 1.2, 5, 5]);
assert.equal(r1(f.scheduledWait + f.excessWait), f.averageWait, "average = scheduled + excess");
assert.ok(w.uneven.waits.every((x, j) => x >= 0 && Math.abs(w.uneven.buses[w.uneven.board[j]] - w.arrive[j] - x) < 1e-9), "each rider waits for the next bus");

// The simulation is archived, off the page. Bryan, 2026-12-14, by voice: "in story 2 I want to remove the simulation.
// It's pretty cool, but please archive it and store it somewhere else." Its story block and his step text are kept in
// the research repo's white paper archive and this code stays, so it can come back;
// the checks above and below still run against the code. Part 1.4 has no wait-sim story, and the wait map with
// districts follows the section's intro, then SFMTA's Figure 13.
const mdx = fs.readFileSync(new URL("../content/transportation/safer-streets-whitepaper/part-1/transit.mdx", import.meta.url), "utf8");
assert.ok(!mdx.includes('map="wait-sim"') && !/"scene": "/.test(mdx), "Part 1.4 has no wait-sim story and no simulation scene");
const waitSection = mdx.split("## Wait Time on Commutes")[1].split(/\n## /)[0];
const waitStory = waitSection.match(/<MapStory map="([\w-]+)">([\s\S]*?)<\/MapStory>/);
assert.ok(waitStory && waitStory[1] === "crowding", "the wait section's story is the crowding map");
assert.ok(/^\s*\n[^<\n][^\n]*\n\s*\n<MapStory map="crowding">/.test(waitSection), "the story follows the section's one intro paragraph");
const waitSteps = [...waitStory[2].matchAll(/<MapStep state=\{(\{.*?\})\}(?: states=\{(\{.*?\})\})?>/g)].map((m) => JSON.parse(m[1]));
assert.ok(waitSteps[0] && waitSteps[0].layer === "areas" && waitSteps[0].group === "commute" && waitSteps[0].measure === "wait" && !waitSteps[0].slide, "its first step is the commuters' average-wait map");
assert.ok(waitSteps.some((st) => st.measure === "wait" && st.slide && /Figure 13/.test(st.slide.credit)), "then SFMTA's Figure 13 over the same map");

// Each scene draws, run in a document with no browser.
const html = waitSimPage();
const { window, document } = parseHTML(html);
const script = [...document.querySelectorAll("script")].map((s) => s.textContent).find((t) => t.includes("var SIM"));
document.querySelector(".ws-scene").getBoundingClientRect = () => ({ width: 900, height: 160 });
document.querySelector(".ws-tl").getBoundingClientRect = () => ({ width: 760, height: 60 });
window.matchMedia = () => ({ matches: false });
window.innerWidth = 1366; window.innerHeight = 768;
window.parent = window;
let clock = 0, frameFn = null;
new Function("window", "document", "performance", "requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout", script)(
  window, document, { now: () => clock }, (f) => { frameFn = f; return 1; }, () => {}, () => 0, () => {});
const $ = (q) => document.querySelector(q);
const draws = (scene) => { window.wsShow(scene, 0); return document.querySelectorAll("svg circle").length; };
assert.ok(draws("schedule") >= 5, "on schedule: the buses' dots on the timeline");
assert.ok($(".ws-avg").hidden, "no average before the timers");
draws("timers");
assert.match($(".ws-avg").innerHTML, /<b>3\.0 min<\/b> \(30 of 30/, "the timers end on a 3.0-minute average, every rider boarded");
// Bryan's script: at the end of the timed run, the average wait as a bar of the 3.0 minutes the schedule promises
assert.ok($(".ws-split").classList.contains("on"), "the timed run ends on the average-wait bar");
assert.ok($(".ws-split .ws-bar .exc").hidden && !$(".ws-split .ws-bar .sch").hidden, "on schedule: only the expected wait");
draws("uneven");
assert.ok($(".ws-split").classList.contains("on") && !$(".ws-split .ws-bar .exc").hidden, "the uneven run ends on expected wait plus excess wait");
assert.match($(".ws-avg").innerHTML, /<b>4\.2 min<\/b>/, "uneven gaps end on 4.2 minutes");
draws("split");
assert.ok($(".ws-split").classList.contains("on"), "the excess wait card shows");
// Bryan's scene 4: titled "Average wait", a bar of 3.0 min expected wait from schedule and 1.2 min excess wait
assert.equal($(".ws-split h3").textContent, "Average wait");
assert.deepEqual([...document.querySelectorAll(".ws-split .ws-bar span")].map((e) => e.textContent), ["3.0 min", "1.2 min"]);
assert.deepEqual([...document.querySelectorAll(".ws-split .ws-keys span")].map((e) => e.textContent), ["Expected wait from schedule", "Excess wait"]);
draws("adherence");
assert.equal($(".ws-ok").textContent, "SFMTA's check: 5 of 5 buses OK");
assert.equal([...document.querySelectorAll("svg text")].filter((t) => t.textContent === "OK").length, 5, "an OK on each bus");
draws("summary");
assert.ok($(".ws-sum").classList.contains("on") && !$(".ws-split").classList.contains("on"), "the summary card shows alone");
assert.deepEqual([...document.querySelectorAll(".ws-sum b")].map((b) => b.textContent), ["SFMTA: 5 buses OK", "Excess wait: 1.2 min"], "Bryan's item 8");
assert.match($(".ws-sum").textContent, /Excess wait: 1\.2 min40% higher than expected/);

// The riders are people of different shapes walking up to the stop: mid-run, some stand at the stop and some walk in.
window.wsShow("uneven", 1);
clock = 11.5 * 800; frameFn(clock);
const people = [...document.querySelectorAll("svg g")].filter((g) => g.querySelector("rect") && g.querySelector("circle") && g.querySelectorAll("line").length >= 2);
assert.ok(people.length >= 3, `riders drawn as people at minute 11.5 (${people.length})`);
assert.ok(new Set(people.map((g) => g.querySelector("rect").getAttribute("height"))).size >= 3, "of different heights");
assert.ok(new Set(people.map((g) => g.querySelector("rect").getAttribute("fill"))).size >= 3, "and different colours");
const timers = [...document.querySelectorAll("svg text")].map((t) => t.textContent).filter((x) => /^\d+:\d\d$/.test(x));
assert.ok(timers.length >= 3, `riders' timers read m:ss (${timers.join(" ")})`);
assert.ok(![...document.querySelectorAll("svg text")].some((t) => /^\d+\.\d$/.test(t.textContent)), "no rider timer in decimal minutes");
assert.ok(people.every((g) => !/#d62728|#e15759|#ff0000|red/i.test(g.innerHTML)), "no red");

// The last card cross-fades, in the same frame, from the stop to the average-wait map, and back on the way up.
const css = $("style").textContent;
assert.match(css, /\.ws-map \{[^}]*opacity: 0; transition: opacity \.5s/, "the map fades in over half a second");
assert.match(css, /body\.ws-on-map #ws \{ opacity: 0; \}/, "as the stop fades out");
assert.match($(".ws-map").getAttribute("data-src"), /\/transportation\/muni\/crowded-commutes\/\?story=1&flow$|crowded[^?]*\?story=1&flow$/, "the map is the crowding map in story mode");
// Under a base path the map's address is root-relative, so the build adds the base once (it was doubled, and the
// fade showed the home page).
const based = spawnSync(process.execPath, ["--input-type=module", "-e", `import { waitSimPage } from ${JSON.stringify(new URL("../src/wait-sim.mjs", import.meta.url).href)}; console.log(waitSimPage().match(/class="ws-map"[^>]*data-src="([^"]*)"/)[1]);`], { env: { ...process.env, SITE_BASE_PATH: "/base" }, encoding: "utf8" });
assert.equal(based.stdout.trim(), "/transportation/muni/crowded-trips/?story=1&amp;flow", "the map's data-src carries no base path of its own");
const send = (state) => { const e = new window.Event("message"); Object.defineProperty(e, "data", { value: { type: "sfworks:ws-state", state, pad: {}, duration: 0 } }); Object.defineProperty(e, "source", { value: window }); window.dispatchEvent(e); };
send({ scene: "map", map: { layer: "areas", group: "commute", measure: "wait" } });
assert.ok(document.body.classList.contains("ws-on-map"), "the map card shows the map");
send({ scene: "summary" });
assert.ok(!document.body.classList.contains("ws-on-map") && $(".ws-sum").classList.contains("on"), "scrolling back shows the stop again");

// Bryan, 2026-12-11: at most about 600px tall with minimal gaps; the title, the subtitle, the
// timeline in clock times with the clock to its left, a "Bus Stop" sign, riders boarding down into the bus.
assert.match(css, /\.ws-box \{[^}]*max-height: 600px/, "the simulation is at most 600px tall");
assert.match(css, /#ws \{[^}]*justify-content: center/, "centred in the story's graphic area");
assert.equal($(".ws-title").textContent, "30 Minutes at a Simulated Bus Stop");
window.wsShow("schedule", 0);
assert.equal($(".ws-sub").textContent, "Buses arrive on schedule every 6 minutes");
const tlText = [...document.querySelectorAll(".ws-tl text")].map((t) => t.textContent);
assert.deepEqual(tlText.slice(0, 6), ["8:00", "8:06", "8:12", "8:18", "8:24", "8:30"], "the timeline reads in clock times");
assert.ok($(".ws-tlrow").firstElementChild.classList.contains("ws-clock") && $(".ws-tlrow").lastElementChild.classList.contains("ws-tl"), "the clock sits left of the timeline");
assert.ok([...document.querySelectorAll(".ws-scene text")].some((t) => t.textContent === "BUS STOP"), "the sign reads Bus Stop");
assert.ok(!/dots show when|passengers boarded|schedule promises \+/.test(html), "no extra explanatory text");
window.wsShow("uneven", 0);
assert.equal($(".ws-sub").textContent, "Buses arrive on 6 minute schedule, but with uneven gaps", "the uneven scenes' subtitle says what changed");
window.wsShow("expected", 0);
assert.ok($(".ws-split").classList.contains("on") && $(".ws-split .exc").hidden, "the expected scene: the 3.0-minute bar alone");
// Boarding: the bus at minute 12 takes its riders; partway through, some have gone down into it and the rest stand in
// the bus-covered strip or in line; after the dwell, none of them is drawn.
const busAt = w.uneven.buses[1], riders = w.arrive.filter((a, j) => w.uneven.board[j] === 1).length;
clock = 0; window.wsShow("uneven", 1);
const peopleAt = (m) => { clock = m * 800; frameFn(clock); return [...document.querySelectorAll(".ws-scene g")].filter((g) => g.querySelector("rect") && g.querySelector("circle") && g.querySelectorAll("line").length >= 2).length; };
const before = peopleAt(busAt - 0.01), after = peopleAt(busAt + 0.39);
assert.ok(riders >= 2 && before - after >= riders - 1, `the ${riders} riders for the 8:${busAt} bus board within its stop (${before} drawn before, ${after} after)`);
assert.ok($(".ws-scene g[clip-path]"), "boarding riders are clipped so the bus covers them");

// Bryan, 2026-12-11, a standing rule for simulations of people: different skin tones and hair colours, sizes, body
// shapes and ages.
const looks = w.arrive.map((a, j) => riderLook(j));
assert.ok(new Set(looks.map((l) => l.skin)).size >= 4, "at least 4 skin tones among the 30");
assert.ok(new Set(looks.map((l) => l.hair)).size >= 4, "at least 4 hair colours");
assert.ok(new Set(looks.map((l) => `${l.h.toFixed(1)}x${l.w.toFixed(1)}`)).size > 1 && looks.some((l) => l.cane) && looks.some((l) => l.h < 35), "more than one body size, an older rider and a child");
assert.ok(new Set([...document.querySelectorAll(".ws-scene path[data-hair]")].map((p) => p.getAttribute("fill"))).size >= 1, "hair is drawn");
console.log("wait-sim-test: ok");
