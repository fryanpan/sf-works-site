// How we measure wait time: an animated bus stop the white paper's wait-time story scrolls over (<MapStory
// map="wait-sim">), in place of a map. Bryan's script, 2026-12-11 (his crowding story
// text, "Story #2: 1. Measuring Wait Time"): buses due every 6 minutes, 30 passengers walking up at
// random over half an hour, a clock; then wait timers on each passenger feeding an average; then the same schedule
// with uneven gaps of 1 to 10 minutes; then average wait = scheduled wait + excess wait; then SFMTA's on-time check
// per bus; then the two verdicts side by side.
//
// Excess wait is Transport for London's: the average wait the actual gaps give, minus the one the timetable's gaps
// give, each sum(h^2) / (2 sum(h)) for riders who turn up at random. The 30 passengers are drawn from a fixed seed,
// picked so their own measured average matches that formula to one decimal in both runs, so the clock-by-clock
// average a reader watches lands on the figure the text gives. tests/wait-sim-test.mjs holds the two together.
//
// A step's state is { scene }: "schedule" | "timers" | "expected" | "uneven" | "split" | "adherence" | "summary", or
// { scene: "map", map: {...} }: the crowding map (src/muni-crowded-trips.mjs), framed under the stop, in that state. The page takes it
// by postMessage ("sfworks:ws-state"), answering "sfworks:ws-ready" and "sfworks:ws-idle", like the maps it stands in
// for, and replays the scene's animation each time it arrives. With no parent it shows a row of buttons instead.

import { flowStoryGlue, FLOW_STORY_CSS } from "./safety-map/flow-story.mjs";
import { FONTS } from "./layout.mjs";
import { TOOL_PATH as CROWD_PATH } from "./muni-crowded-trips.mjs";

const BASE = (process.env.SITE_BASE_PATH || "").replace(/\/+$/, "");
export const TOOL_PATH = "/transportation/muni/wait-time-simulation/";

/**
 * The simulation, run the same in Node and in the page (it is printed into the page as text, so it uses nothing
 * outside itself). Returns the passengers' arrival minutes and, for the even and uneven runs, each bus's minute,
 * each passenger's wait, their average and the formula's.
 */
export function waitSim() {
  var SEED = 170, N = 30, SPAN = 30, SCHEDULED = [6, 6, 6, 6, 6], UNEVEN = [2, 10, 1, 10, 7], SLACK = 5;
  var s = SEED >>> 0;
  var rnd = function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  var arrive = [];
  for (var i = 0; i < N; i++) arrive.push(Math.round(rnd() * SPAN * 100) / 100 || 0.01);
  arrive.sort(function (a, b) { return a - b; });
  var formula = function (gaps) { return gaps.reduce(function (x, h) { return x + h * h; }, 0) / (2 * gaps.reduce(function (x, h) { return x + h; }, 0)); };
  function run(gaps) {
    var t = 0, buses = gaps.map(function (g) { return t += g; });
    var board = arrive.map(function (a) { for (var k = 0; k < buses.length; k++) if (buses[k] >= a) return k; return buses.length - 1; });
    var waits = arrive.map(function (a, j) { return buses[board[j]] - a; });
    var avg = waits.reduce(function (x, y) { return x + y; }, 0) / waits.length;
    return { gaps: gaps, buses: buses, board: board, waits: waits, avg: avg, formula: formula(gaps),
      ok: gaps.map(function (g, k) { return g <= SCHEDULED[k] + SLACK; }) };
  }
  var even = run(SCHEDULED), uneven = run(UNEVEN);
  var r1 = function (x) { return Math.round(x * 10) / 10; };
  return { n: N, span: SPAN, slack: SLACK, headway: SCHEDULED[0], arrive: arrive, even: even, uneven: uneven,
    scheduledWait: r1(even.formula), averageWait: r1(uneven.formula), excessWait: r1(uneven.formula - even.formula),
    okCount: uneven.ok.filter(Boolean).length };
}

/** The figures a story's words may print: {{ map.excessWait }} and the like. */
export function figures() {
  var w = waitSim();
  return { passengers: w.n, headway: w.headway, scheduledWait: w.scheduledWait, averageWait: w.averageWait, excessWait: w.excessWait,
    excessShare: Math.round((w.excessWait / w.scheduledWait) * 100), okBuses: w.okCount, buses: w.uneven.buses.length };
}

const CSS = `
.ws-map { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; opacity: 0; transition: opacity .5s; pointer-events: none; }
body.ws-on-map .ws-map { opacity: 1; }
body.ws-on-map #ws { opacity: 0; }
@media (prefers-reduced-motion: reduce) { #ws, .ws-map { transition: none; } }
html, body { margin: 0; height: 100%; background: #f4f6f8; color: #16191d; font: 400 16px/1.4 "Public Sans", system-ui, sans-serif; }
#ws { position: absolute; inset: 0; transition: opacity .5s; box-sizing: border-box; padding: var(--t, 24px) var(--r, 24px) var(--b, 24px) var(--l, 24px); display: flex; flex-direction: column; justify-content: center; }
.ws-box { width: 100%; max-width: 960px; max-height: 600px; margin: 0 auto; display: flex; flex-direction: column; gap: 4px; }
.ws-title { font: 700 1.25rem/1.2 Archivo, system-ui, sans-serif; margin: 0; }
.ws-sub { margin: 0; color: #3b434c; font-size: 0.95rem; }
.ws-status { margin: 0; min-height: 1.5em; font-size: 0.95rem; color: #3b434c; font-variant-numeric: tabular-nums; }
.ws-avg b { color: #16191d; font-size: 1.1rem; }
.ws-avg[hidden], .ws-ok[hidden] { display: none; }
.ws-ok { font-weight: 600; color: #1d6b38; }
.ws-main { position: relative; display: flex; flex-direction: column; gap: 2px; }
.ws-tlrow { display: flex; align-items: center; gap: 12px; }
.ws-clock { flex: none; font: 700 1.4rem/1 Archivo, system-ui, sans-serif; font-variant-numeric: tabular-nums; }
.ws-tl { flex: 1 1 auto; min-width: 0; height: 60px; display: block; overflow: visible; }
.ws-scene { display: block; width: 100%; height: 160px; overflow: hidden; }
.ws-card { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(96%, 560px); box-sizing: border-box; padding: 16px 18px; border-radius: 12px; background: #fff; box-shadow: 0 6px 24px rgba(10,15,20,.14); opacity: 0; pointer-events: none; transition: opacity .4s; }
.ws-card.on { opacity: 1; }
.ws-card h3 { margin: 0 0 10px; font: 700 1.05rem/1.25 Archivo, system-ui, sans-serif; }
.ws-bar { display: flex; height: 44px; border-radius: 6px; overflow: hidden; background: #e7ebef; }
.ws-bar span { display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; white-space: nowrap; overflow: hidden; width: 0; transition: width 1s ease; }
.ws-bar .sch { background: #4269d0; }
.ws-bar .exc { background: #efb118; color: #16191d; transition-delay: .9s; }
.ws-keys { display: flex; margin-top: 6px; font-size: 0.9rem; color: #3b434c; }
.ws-keys span { box-sizing: border-box; padding-right: 8px; }
.ws-bar span[hidden], .ws-keys span[hidden] { display: none; }
.ws-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.ws-two div { padding: 12px 14px; border-radius: 8px; background: #f4f6f8; }
.ws-two b { display: block; font: 700 1.3rem/1.15 Archivo, system-ui, sans-serif; margin: 0 0 4px; }
.ws-pick { display: flex; flex-wrap: wrap; gap: 6px; }
.ws-pick button { font: 600 0.85rem/1 "Public Sans", system-ui, sans-serif; padding: 8px 12px; border: 1px solid #b9c2cc; border-radius: 16px; background: #fff; cursor: pointer; }
.ws-pick button[aria-pressed="true"] { background: #4269d0; border-color: #4269d0; color: #fff; }
.ws-pick[hidden] { display: none; }
text { font-family: "Public Sans", system-ui, sans-serif; }
@media (max-width: 600px) { .ws-title { font-size: 1.05rem; } .ws-sub, .ws-status { font-size: 0.85rem; } .ws-clock { font-size: 1.05rem; } .ws-scene { height: 125px; } .ws-two b { font-size: 1.05rem; } .ws-card { padding: 12px 14px; } }
`;

// The page's own script: draws a scene and plays it. It reads the simulation from SIM, printed beside it.
/**
 * How rider j looks: a body (a child, an adult short or tall, slight or broad, an older person with a cane), a skin
 * tone, a hair colour and a coat colour, each varied across the 30. Bryan, 2026-12-11, a standing rule for every
 * simulation of people: "Please use different skin tones and hair colors for the simulation" and "Please show people
 * with different sizes, body shapes, ages, etc." Coats are Observable 10 without its red. Printed into the page.
 */
export function riderLook(j) {
  var KINDS = [{ h: 30, w: 7, head: 4.5 }, { h: 44, w: 9, head: 5 }, { h: 48, w: 13, head: 5.5 }, { h: 52, w: 9, head: 5 }, { h: 41, w: 11, head: 5, cane: 1, old: 1 }, { h: 40, w: 15, head: 5.5 }];
  var SKIN = ["#f1d3b8", "#e0b493", "#c68e64", "#a86f47", "#7e4f2f", "#5b3720", "#d9a77c"];
  var HAIR = ["#1f1a17", "#4a2f1e", "#7a4b2a", "#a0522d", "#d9b55a"], GREY = ["#b9b9b9", "#e4e2dc"];
  var COLS = ["#4269d0", "#efb118", "#6cc5b0", "#3ca951", "#ff8ab7", "#a463f2", "#97bbf5", "#9c6b4e", "#9498a0"];
  var k = KINDS[(j * 7 + 3) % KINDS.length], size = 0.92 + ((j * 11) % 5) * 0.04;
  return { h: k.h * size, w: k.w * size, head: k.head, cane: !!k.cane, skin: SKIN[(j * 3 + 2) % SKIN.length],
    hair: k.old ? GREY[j % 2] : HAIR[(j * 3 + 1) % HAIR.length], col: COLS[(j * 5 + 1) % COLS.length] };
}

// A wait in minutes as m:ss, counting whole seconds (Bryan, 2026-12-11: "Show wait time for each person as m:ss").
export function mss(min) {
  var sec = Math.floor(Math.max(0, min) * 60 + 1e-6);
  return Math.floor(sec / 60) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60);
}

function wsScript() {
  var W = SIM, root = document.getElementById("ws"), svg = root.querySelector(".ws-scene"), tl = root.querySelector(".ws-tl"), NS = "http://www.w3.org/2000/svg";
  var clock = root.querySelector(".ws-clock"), avgEl = root.querySelector(".ws-avg"), okEl = root.querySelector(".ws-ok"), sub = root.querySelector(".ws-sub");
  var split = root.querySelector(".ws-split"), sum = root.querySelector(".ws-sum");
  var raf = 0, scene = "schedule", seq = 0;
  var still = function () { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; };
  function el(name, attrs, parent) { var e = document.createElementNS(NS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); (parent || svg).appendChild(e); return e; }
  function fmt(t) { var m = Math.floor(t), sec = Math.floor((t - m) * 60); return "8:" + String(m).padStart(2, "0") + ":" + String(sec).padStart(2, "0") + " AM"; }
  function size(e) { var r = e.getBoundingClientRect(); return [Math.max(260, r.width), Math.max(40, r.height)]; }
  function hm(m) { return "8:" + String(m).padStart(2, "0"); }
  function person(x, y, j, sc, walking, t, parent) {
    var p = riderLook(j), H = p.h * sc, bw = p.w * sc, hr = p.head * sc;
    var leg = H * 0.42, hip = y - leg, top = y - H + hr * 2, step = walking ? Math.sin(t * 40 + j) * bw * 0.45 : 0, lean = p.cane ? bw * 0.25 : 0;
    var g = el("g", {}, parent);
    el("line", { x1: x - bw * 0.22, y1: hip, x2: x - bw * 0.22 - step, y2: y, stroke: "#3b434c", "stroke-width": Math.max(2, bw * 0.28), "stroke-linecap": "round" }, g);
    el("line", { x1: x + bw * 0.22, y1: hip, x2: x + bw * 0.22 + step, y2: y, stroke: "#3b434c", "stroke-width": Math.max(2, bw * 0.28), "stroke-linecap": "round" }, g);
    el("rect", { x: x - bw / 2 + lean, y: top, width: bw, height: hip - top + 2, rx: Math.min(bw / 2, 5), fill: p.col }, g);
    var hx = x + lean * 1.6, hy = top - hr - 1;
    el("circle", { cx: hx, cy: hy, r: hr, fill: p.skin }, g);
    // hair: a cap over the top of the head
    el("path", { d: "M" + (hx - hr * 1.08) + "," + (hy + hr * 0.1) + "A" + hr * 1.08 + "," + hr * 1.08 + " 0 0 1 " + (hx + hr * 1.08) + "," + (hy + hr * 0.1) + "Z", fill: p.hair, "data-hair": p.hair }, g);
    if (p.cane) el("line", { x1: x + bw / 2 + lean + 2, y1: hip - 2, x2: x + bw / 2 + lean + 5, y2: y, stroke: "#59626c", "stroke-width": 1.8, "stroke-linecap": "round" }, g);
    return top - hr * 2 - 2;   // the top of the head, for a timer above it
  }
  // Draw minute t of a run: the timeline (with the clock beside it) and, under it, the stop, with the buses coming in a
  // line along the road and the riders walking up and waiting.
  function draw(run, t, o) {
    svg.textContent = ""; tl.textContent = "";
    var S = size(svg), w = S[0], h = S[1], narrow = w < 520, sc = narrow ? 0.72 : 1;
    var BH = narrow ? 24 : 32, roadY = h - BH - 10, stopX = Math.round(w * (narrow ? 0.8 : 0.74)), walkY = roadY - 8;
    // the road is the buses' line: a bus due in m minutes is m minutes' drive from the stop
    var perMin = (stopX - 10) / (narrow ? 9 : 11), L = narrow ? 50 : 76;
    el("rect", { x: 0, y: roadY - 22, width: w, height: 22, fill: "#e3e7eb" });
    el("rect", { x: 0, y: roadY, width: w, height: BH + 8, fill: "#c9d0d7" });
    el("line", { x1: 0, x2: w, y1: roadY + BH + 4, y2: roadY + BH + 4, stroke: "#fff", "stroke-width": 2, "stroke-dasharray": "14 12" });
    var signW = narrow ? 46 : 60, signH = narrow ? 15 : 19, signY = roadY - 96 * sc;
    el("line", { x1: stopX + 14, x2: stopX + 14, y1: signY + signH, y2: roadY - 4, stroke: "#59626c", "stroke-width": 3 });
    el("rect", { x: stopX + 14 - signW / 2, y: signY, width: signW, height: signH, rx: 4, fill: "#2f7d76" });
    var lab = el("text", { x: stopX + 14, y: signY + signH * 0.72, "text-anchor": "middle", fill: "#fff", "font-size": narrow ? 8.5 : 10.5, "font-weight": 700 }); lab.textContent = "BUS STOP";
    // buses: each front at the stop at its minute, waits there 0.4 minutes, then pulls away; a bus behind never drives
    // through the one ahead, so a bunched pair arrives nose to tail
    var DWELL = 0.4, AT = stopX + 26, fronts = [];
    run.buses.forEach(function (b, k) {
      var d = t - b, f = d < 0 ? AT + d * perMin : d <= DWELL ? AT : AT + (d - DWELL) * perMin * 2.5;
      if (k && fronts[k - 1] != null && d < 0) f = Math.min(f, fronts[k - 1] - L - 6);
      fronts.push(f);
    });
    // riders: each walks up the sidewalk from the left in the minute before they reach the stop, joins the back of the
    // line and waits. When their bus stands at the stop the line moves up quickly to the front place, and each rider in
    // turn steps straight down into the bus, which covers them.
    var gap = narrow ? 15 : 22, WALK = 1.2, BOARD = 0.28, DROP = 0.06, waiting = [];
    W.arrive.forEach(function (a, j) { var b = run.buses[run.board[j]]; if (a <= t && b > t) waiting.push(j); });
    var spot = function (q) { return stopX - 6 - q * gap; };
    var defs = el("defs", {}), clip = el("clipPath", { id: "ws-clip" }, defs);
    el("rect", { x: 0, y: -200, width: w, height: roadY + BH * 0.5 + 200 }, clip);
    var boarding = el("g", { "clip-path": "url(#ws-clip)" });
    W.arrive.forEach(function (a, j) {
      var b = run.buses[run.board[j]], x, y = walkY, walking = false, q = waiting.indexOf(j);
      if (t < a - WALK || t > b + DWELL) return;
      if (t < a) {   // walking up, to the place at the back of the line they'll take
        var back = W.arrive.filter(function (a2, j2) { return a2 < a && run.buses[run.board[j2]] > a; }).length;
        var k = (t - (a - WALK)) / WALK; x = -20 + (spot(back) + 20) * k; walking = true;
      } else if (t < b) x = spot(q);
      else {         // boarding
        var mates = W.arrive.filter(function (a2, j2) { return run.board[j2] === run.board[j]; }).length;
        var r = W.arrive.filter(function (a2, j2) { return a2 < a && run.board[j2] === run.board[j]; }).length;
        var v = Math.max(1, (mates - 1) * gap) / BOARD, tau = t - b, dist = r * gap, at = dist / v;
        x = spot(r) + Math.min(dist, v * tau); walking = tau < at;
        var drop = Math.max(0, Math.min(1, (tau - at) / DROP));
        if (drop >= 1) return;
        y = walkY + drop * (60 * sc + BH * 0.5 + 10);
        person(x, y, j, sc, walking, t, boarding);
        return;
      }
      person(x, y, j, sc, walking, t);
      // m:ss is wider than the gap between riders, so the timers sit in two rows above the tallest head, every other
      // place in the line on the upper one
      if (o.timers && t >= a) { var n = el("text", { x: x, y: walkY - 56 * sc - (q % 2 === 1 ? (narrow ? 10 : 12) : 0), "text-anchor": "middle", "font-size": narrow ? 8 : 10, "font-weight": 600, fill: "#16191d" }); n.textContent = mss(Math.min(t, b) - a); }
    });
    run.buses.forEach(function (b, k) {
      var f = fronts[k];
      if (f < -10 || f - L > w + 10) return;
      var g = el("g", { transform: "translate(" + (f - L).toFixed(1) + "," + (roadY + 2) + ")" });
      el("rect", { x: 0, y: 0, width: L, height: BH, rx: 6, fill: "#4269d0" }, g);
      for (var wx = 6; wx < L - 14; wx += L / 4.4) el("rect", { x: wx, y: BH * 0.18, width: L / 6, height: BH * 0.3, rx: 2, fill: "#dfe8fb" }, g);
      el("circle", { cx: L * 0.2, cy: BH + 1, r: BH * 0.16, fill: "#16191d" }, g); el("circle", { cx: L * 0.8, cy: BH + 1, r: BH * 0.16, fill: "#16191d" }, g);
    });
    // the timeline, in clock times: each scheduled bus (ticks), each bus that came (dots), now (a black mark)
    var T = size(tl), tw = T[0], lineY = 38, x0 = 14, x1 = tw - 14, xOf = function (m) { return x0 + (x1 - x0) * m / W.span; };
    el("line", { x1: x0, x2: x1, y1: lineY, y2: lineY, stroke: "#9aa3ad", "stroke-width": 2 }, tl);
    [0, 6, 12, 18, 24, 30].forEach(function (m) {
      el("line", { x1: xOf(m), x2: xOf(m), y1: lineY - 6, y2: lineY + 6, stroke: "#9aa3ad", "stroke-width": 2 }, tl);
      var tx = el("text", { x: xOf(m), y: lineY + 20, "text-anchor": "middle", "font-size": narrow ? 10 : 11, fill: "#59626c" }, tl); tx.textContent = hm(m);
    });
    run.buses.forEach(function (b, k) {
      if (b > t) return;
      el("circle", { cx: xOf(b), cy: lineY, r: 5.5, fill: "#4269d0" }, tl);
      // SFMTA's check, bus by bus, above its dot; a bus close behind the one before takes the upper row
      if (!o.ok) return;
      var up = k && run.gaps[k] < 3 ? 18 : 0;
      el("rect", { x: xOf(b) - 14, y: lineY - 26 - up, width: 28, height: 16, rx: 8, fill: run.ok[k] ? "#3ca951" : "#59626c" }, tl);
      var ok = el("text", { x: xOf(b), y: lineY - 14.5 - up, "text-anchor": "middle", "font-size": 10, "font-weight": 700, fill: "#fff" }, tl);
      ok.textContent = run.ok[k] ? "OK" : "LATE";
    });
    el("line", { x1: xOf(Math.min(t, W.span)), x2: xOf(Math.min(t, W.span)), y1: lineY - 10, y2: lineY + 10, stroke: "#16191d", "stroke-width": 2 }, tl);
    clock.textContent = fmt(t);
  }
  // the riders who have boarded by minute t, and their average wait so far
  function boarded(run, t) {
    var n = 0, total = 0;
    W.arrive.forEach(function (a, j) { if (run.buses[run.board[j]] <= t) { n++; total += run.waits[j]; } });
    return [n, n ? total / n : 0];
  }
  function show(name, duration) {
    if (name === "map") return;
    cancelAnimationFrame(raf);
    scene = name;
    var run = name === "schedule" || name === "timers" || name === "expected" ? W.even : W.uneven;
    var o = { timers: name === "timers" || name === "uneven", ok: name === "adherence" };
    sub.textContent = run === W.even ? "Buses arrive on schedule every " + W.headway + " minutes" : "Buses arrive on " + W.headway + " minute schedule, but with uneven gaps";
    avgEl.hidden = !(o.timers);
    okEl.hidden = !o.ok;
    split.classList.remove("on");
    sum.classList.toggle("on", name === "summary");
    [].slice.call(split.querySelectorAll(".sch, .exc")).forEach(function (s) { s.style.width = "0"; });
    var animate = name !== "expected" && name !== "split" && name !== "summary" && duration !== 0 && !still();
    var MS = 800;   // a simulated minute, in the browser's milliseconds: half an hour plays in 24 seconds (Bryan: "have them move less quickly")
    function frame(t) {
      draw(run, t, o);
      var b = boarded(run, t);
      avgEl.innerHTML = "Average wait so far: <b>" + b[1].toFixed(1) + " min</b> (" + b[0] + " of " + W.n + " boarded)";
      if (o.ok) { var k = run.buses.filter(function (x) { return x <= t; }).length; okEl.textContent = "SFMTA's check: " + run.ok.slice(0, k).filter(Boolean).length + " of " + k + " buses OK"; }
    }
    // At the end of a timed run, the average wait as a bar (Bryan's story script, 2026-12-11): on schedule, the 3.0
    // minutes the schedule promises; with uneven gaps, those 3.0 and the 1.2 minutes of excess wait. Both on one scale.
    function ended() {
      if (name !== "timers" && name !== "expected" && name !== "uneven" && name !== "split") return;
      var excess = name === "uneven" || name === "split";
      split.classList.add("on");
      [].slice.call(split.querySelectorAll(".exc")).forEach(function (e) { e.hidden = !excess; });
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        var max = W.averageWait;
        [].slice.call(split.querySelectorAll(".sch")).forEach(function (e) { e.style.width = (W.scheduledWait / max * 100) + "%"; });
        [].slice.call(split.querySelectorAll(".exc")).forEach(function (e) { e.style.width = (W.excessWait / max * 100) + "%"; });
      }); });
    }
    if (!animate) {
      frame(W.span + 0.6);   // past the last bus's dwell, so its riders have boarded
      ended();
      return;
    }
    var start = performance.now();
    (function tick(now) {
      var t = Math.min(W.span + 0.6, (now - start) / MS);
      frame(t);
      if (scene !== name) return;
      if (t < W.span + 0.6) raf = requestAnimationFrame(tick);
      else ended();
    })(start);
  }
  window.wsShow = show;   // for tests
  var post = function (m) { if (window.parent !== window) window.parent.postMessage(m, "*"); };
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== window.parent || !m || m.type !== "sfworks:ws-state") return;
    var p = m.pad || {}, narrow = window.innerWidth <= 760;
    root.style.setProperty("--t", (p.top || 24) + (narrow ? 0 : 0) + "px");
    root.style.setProperty("--l", (narrow ? 12 : p.left || 24) + "px");
    root.style.setProperty("--r", (narrow ? 12 : 80) + "px");
    root.style.setProperty("--b", (narrow ? Math.round(window.innerHeight * 0.42) : p.bottom || 24) + "px");
    // the story's last card is the map: the same screen cross-fades from the stop to it (Bryan, 2026-12-11: "The story
    // should transition from the bus simulation diagram to the map in the same full screen view. Cross fade quickly to
    // the map"), and back again on the way up
    var onMap = !!(m.state && m.state.scene === "map");
    document.body.classList.toggle("ws-on-map", onMap);
    if (onMap) { cancelAnimationFrame(raf); scene = "map"; mapSend({ type: "sfworks:cc-state", state: m.state.map || {}, pad: m.pad, duration: m.duration }); }
    else show((m.state && m.state.scene) || "schedule", m.duration);
    post({ type: "sfworks:ws-idle", n: ++seq });
  });
  // The map, framed under the stop and loaded with it, so the fade has it drawn. It answers this page, its parent. Its
  // data-src is root-relative: the build adds the base path to it, as to every other root-relative attribute.
  var mapFrame = document.querySelector(".ws-map"), mapReady = false, mapLast = null;
  function mapSend(msg) { mapLast = msg; if (mapReady && mapFrame) mapFrame.contentWindow.postMessage(msg, "*"); }
  window.addEventListener("message", function (e) {
    if (!mapFrame || e.source !== mapFrame.contentWindow || !e.data) return;
    if (e.data.type === "sfworks:cc-ready") { mapReady = true; if (mapLast) mapFrame.contentWindow.postMessage(mapLast, "*"); }
  });
  if (window.parent !== window) {
    if (mapFrame) mapFrame.src = mapFrame.getAttribute("data-src");
    show("schedule", 0); post({ type: "sfworks:ws-ready" });
  }
  else {
    var pick = root.querySelector(".ws-pick");
    pick.hidden = false;
    [].slice.call(pick.querySelectorAll("button")).forEach(function (b) {
      b.addEventListener("click", function () { [].slice.call(pick.querySelectorAll("button")).forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); show(b.getAttribute("data-scene")); });
    });
    show("schedule");
  }
  var rz = 0; window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { show(scene, 0); }, 150); });
}

const SCENES = [["schedule", "On schedule"], ["timers", "Wait timers"], ["expected", "Average wait"], ["uneven", "Uneven gaps"], ["split", "Excess wait"], ["adherence", "SFMTA's check"], ["summary", "Summary"]];

/** The page: the stop, its clock and counters, and the two cards later scenes lay over it. */
export function waitSimPage() {
  const w = waitSim(), f0 = figures(), d1 = (x) => x.toFixed(1);
  const f = { ...f0, scheduledWait: d1(f0.scheduledWait), averageWait: d1(f0.averageWait), excessWait: d1(f0.excessWait) };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>How We Measure Wait Time: A Simulated Bus Stop | SF Works</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="${FONTS}">
<style>${CSS}</style></head><body>
<iframe class="ws-map" title="Map of average wait time per day by neighborhood" tabindex="-1" aria-hidden="true" data-src="${CROWD_PATH}?story=1&amp;flow"></iframe>
<div id="ws"><div class="ws-box">
  <h2 class="ws-title">${w.span} Minutes at a Simulated Bus Stop</h2>
  <p class="ws-sub">Buses arrive on schedule every ${w.headway} minutes</p>
  <p class="ws-status"><span class="ws-avg" hidden></span><span class="ws-ok" hidden></span></p>
  <div class="ws-pick" hidden>${SCENES.map(([k, l], i) => `<button type="button" data-scene="${k}" aria-pressed="${i === 0}">${l}</button>`).join("")}</div>
  <div class="ws-main">
    <div class="ws-tlrow"><span class="ws-clock" aria-live="off">8:00:00 AM</span><svg class="ws-tl" aria-hidden="true"></svg></div>
    <svg class="ws-scene" role="img" aria-label="A bus stop where ${w.n} passengers arrive at random and buses come by"></svg>
    <div class="ws-card ws-split">
      <h3>Average wait</h3>
      <div class="ws-bar"><span class="sch">${f.scheduledWait} min</span><span class="exc">${f.excessWait} min</span></div>
      <div class="ws-keys"><span class="sch">Expected wait from schedule</span><span class="exc">Excess wait</span></div>
    </div>
    <div class="ws-card ws-sum">
      <div class="ws-two">
        <div><b>SFMTA: ${f.okBuses} buses OK</b></div>
        <div><b>Excess wait: ${f.excessWait} min</b>${f.excessShare}% higher than expected</div>
      </div>
    </div>
  </div>
</div></div>
<script>
var mss = ${mss}; var riderLook = ${riderLook}; var SIM = (${waitSim})();
(${wsScript})();
</script>
</body></html>`;
}

// The story's adapter: the page, framed, as a map would be. In the board's sandbox the page can't frame its own
// address, so the page is written in as JSON the glue reads (src/safety-map/flow-story.mjs).
const GLUE = flowStoryGlue({ story: "wait-sim", stage: ".ws-story-stage", src: "data-frame", title: "A simulated bus stop, set by the step being read",
  state: "sfworks:ws-state", ready: "sfworks:ws-ready", idle: "sfworks:ws-idle" });

export const MAP = {
  attrs: ` data-frame="${BASE}${TOOL_PATH}?story=1&flow"`,
  stage: `<div class="ws-story-stage"></div>`,
  eachBlock: true, flow: true,
  figures,
  read: () => "",
  head: FLOW_STORY_CSS + `<style>
.ws-story-stage { position: absolute; inset: 0; }
.ws-story-stage iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }
</style>`,
  scripts: () => `${GLUE}\n<script type="application/json" data-frame-page="wait-sim">${JSON.stringify(waitSimPage()).replace(/</g, "\\u003c")}</script>`,
};
