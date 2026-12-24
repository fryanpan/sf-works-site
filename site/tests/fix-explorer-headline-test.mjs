// The Fix Explorer's injury headline is the model's, every step of a stack adds someone, no budget beats its stack, the
// page counts a reader's own stack the same way, its text shows no internal notes, and no page quotes the headline from
// before one fix of each kind counted on a crash.
//
//     node tests/fix-explorer-headline-test.mjs
//
// It runs the page's own script (data/fix-explorer/page.html and its side files) in a DOM with no browser, and reads
// the model from out/crash-augment/profiles/fix-map.json, which analysis/crash-profiles/fix-map.py writes.
import fs from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";

const SITE = path.join(import.meta.dirname, "..");
const DIR = path.join(SITE, "data", "fix-explorer");
const MODEL = path.join(SITE, "..", "out", "crash-augment", "profiles", "fix-map.json");
let bad = 0;
const ok = (yes, what) => { if (!yes) { bad++; console.error("FAIL " + what); } };
const whole = (x) => Math.round(x).toLocaleString("en-US");

/** The page at an address's hash, drawn: its document and the functions the checks call. */
async function open(hash, wide = 1366) {
  const { document, window } = parseHTML(fs.readFileSync(path.join(DIR, "page.html"), "utf8"));
  const code = [...document.querySelectorAll("script")].map((s) => s.textContent).find((t) => t.includes("const D = JSON.parse"));
  const at = { hash, pathname: "/transportation/fix-explorer/", search: "", href: "http://test/" + hash };
  window.innerWidth = wide; window.innerHeight = 768; window.location = at;
  const pull = (u) => Promise.resolve({ ok: true, json: () => JSON.parse(fs.readFileSync(path.join(DIR, u), "utf8")) });
  const page = new Function("window", "document", "location", "history", "fetch", "navigator", "CSS",
    code + "\nreturn { D, S, U, load, render, customSteps, stackEnd: typeof stackEnd === 'function' ? stackEnd : null, headline: typeof headline === 'function' ? headline : null, bandNote: typeof bandNote === 'function' ? bandNote : () => '', stepsOf, about, count: typeof count === 'function' ? count : null, span, canStack, CUTSET, F: () => F };")(
    window, document, at, { replaceState() {} }, pull, {}, { escape: String });
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));   // the files the view fetches
  return { ...page, document, text: (id) => (document.getElementById(id)?.textContent || "").replace(/\s+/g, " ").trim() };
}

// ---- the headline is the model's
const model = JSON.parse(fs.readFileSync(MODEL, "utf8"));
const end = model.stacks.greedy_by_people_hurt.steps.at(-1);
const years = model.inputs.years[1] - model.inputs.years[0] + 1, people = model.inputs.people_hurt_total / years;
const [low, mid, high] = ["_low", "", "_high"].map((q) => end["cumulative_hurt_avoided" + q]);
const want = `About ${whole(mid)} fewer people hurt a year, out of ${whole(people)}, and it could be as few as ${whole(low)} or as many as ${whole(high)}.`;
const p = await open("#v=stack&m=h&s=acr");
const head = p.text("stackHead");
ok(head.startsWith(want), `the headline should start "${want}"; the page says "${head || "(no headline)"}"`);
ok(p.document.getElementById("stackChart").textContent.includes(whole(mid)), `the chart's end label isn't ${whole(mid)}`);
const steps = p.D.stacks.acr.steps.h;
ok(Math.abs(steps.reduce((a, s) => a + s.dh, 0) - mid) < 2, `the steps add to ${steps.reduce((a, s) => a + s.dh, 0).toFixed(1)}, the model has ${mid}`);

// ---- a reader's own stack
const { D, S } = p;
await Promise.all([p.load(p.U.cells), ...D.cells.ids.map((i) => p.load(p.U.cuts(i)))]);
S.custom = steps.map((s) => s.id); S.measure = "h";
const own = p.customSteps(S.custom, false).at(-1).end;
ok(own && [low, mid, high].every((x, q) => Math.abs(own.h[q] - x) < 0.5), `the package rebuilt by hand gives ${own && own.h.map(whole)}, the model ${[low, mid, high].map(whole)}`);
const back = p.customSteps(S.custom.slice().reverse(), false).at(-1).end;
ok(own && Math.abs(back.h[1] - own.h[1]) < 1e-6, "the order of a stack changes its total");
if (own) {
  const cam = "rotating-mobile-camera-coverage";
  const part = own.h[1] - p.customSteps(S.custom.filter((i) => i !== cam), false).at(-1).end.h[1];
  ok(head.endsWith(`Without rotating speed cameras (one study, in Canberra, Australia), it's about ${whole(own.h[1] - part)}.`), `the headline should say it's about ${whole(own.h[1] - part)} without the cameras: "${head}"`);
  let alone = 0;
  for (const id of D.cells.ids) {
    const f = D.fixes[id];
    if (!p.canStack(id) || !f.ah) continue;
    const e = p.customSteps([id], false)[0].end.h;
    alone++;
    ok(["low", "mid", "high"].every((q, j) => Math.abs(e[j] - f.ah[q]) <= Math.max(0.06, 0.01 * Math.abs(f.ah[q]))), `${id} picked alone gives ${e}, its own effect is ${JSON.stringify(f.ah)}`);
  }
  ok(alone > 40, `only ${alone} fixes were checked alone`);
  // two fixes of one kind never give more than each crash's stronger one, and two kinds multiply
  const total = (ids) => p.customSteps(ids, false).at(-1).end.h[1];
  const [a, b, c] = ["isa-new-vehicles-mandate", cam, "protected-left-turn-phase"].map((i) => total([i]));
  const ab = total(["isa-new-vehicles-mandate", cam]), bc = total([cam, "protected-left-turn-phase"]);
  ok(ab < a + b - 0.5 && ab >= Math.max(a, b), `two speed fixes give ${ab}, alone ${a} and ${b}`);
  ok(bc < b + c && bc > Math.max(b, c), `a speed and a turning fix give ${bc}, alone ${b} and ${c}`);
}

// ---- each stack, in both views: every step adds someone, and a budget reads no more than the stack's own headline
{
  const q = await open("#v=stack&m=h&s=acr");
  let rows = 0;
  for (const [key, st] of Object.entries(q.D.stacks)) for (const m of ["h", "k"]) {
    q.S.stack = key; q.S.measure = m; q.S.custom = null;
    for (const s of st.steps[m]) { rows++; ok(s["d" + m] > 0, `${key}, ${m}: ${s.id} adds ${s["d" + m]}`); }
    const top = q.stackEnd(m).n[1];
    for (const b of st.budgets) ok(b[m] <= top + 0.02 && Number(q.count(b[m]).replace(/,/g, "")) <= Number(q.count(top).replace(/,/g, "")), `${key}, ${m}: $${b.b} reads ${q.count(b[m])}, the whole stack ${q.count(top)}`);
    if (m === "h") ok(st.regroup && st.regroup[0] <= Math.ceil(top) && st.regroup[1] >= Math.floor(top) && q.bandNote(m, st.steps[m]).includes(`other groupings give about ${whole(st.regroup[0])} to ${whole(st.regroup[1])}`), `${key}: the band note should give the range over other groupings`);
  }
  ok(rows > 100, `only ${rows} steps were checked`);
}
const budget = p.text("budTable");
for (const b of p.D.stacks.acr.budgets) ok(budget.includes(p.count(b.h) + (b.h >= mid - 0.02 ? ", the whole stack" : "")), `the budget table should read ${p.count(b.h)} at $${b.b}: ${budget}`);
// a low end below zero: the headline says more, and the note under the chart says the band stops at zero
{
  const q = await open("#v=stack&m=h&s=r");
  const lo = q.stackEnd("h").n[0], txt = q.text("stackHead");
  ok(lo < 0 && txt.includes(`it could be anywhere from ${q.count(-lo)} more to `), `street only should range from ${q.count(-lo)} more: "${txt}"`);
  ok(q.document.body.textContent.includes(`It's cut off at zero, but the low goes to ${q.count(-lo)} more people hurt.`), "street only should say its band is cut off at zero");
}
// a range wholly below zero says "more" once
for (const [r, t] of [[[-25, -10, -3.4], "3.4 to 25 more"], [[-25, 5, 40], "between 25 more and 40 fewer"], [[-25, -9, 0], "0 to 25 more"], [[3.4, 10, 25], "3.4 to 25"], [[-3, -3, -3], "3 more"]])
  ok(p.span({ low: r[0], mid: r[1], high: r[2] }) === t, `a range of ${r} should read "${t}", not "${p.span({ low: r[0], mid: r[1], high: r[2] })}"`);
{
  const q = await open("#fix=mini-roundabout-traffic-circle"), t = q.document.body.textContent.replace(/\s+/g, " ");
  ok(/\b61 ?more people hurt a year/.test(t) && !/-\d+ ?fewer/.test(t), "the mini-roundabout's entry should say 61 more people hurt a year");
}
// a step far below the fix's effect alone shows both, in the view's own words, and the camera row explains its two figures
for (const m of ["h", "k"]) {
  const q = await open(`#v=stack&m=${m}&s=acr`);
  const list = [...q.document.querySelectorAll(".steps li")].map((e) => e.textContent.replace(/\s+/g, " "));
  const far = q.D.stacks.acr.steps[m].filter((s) => { const a = q.D.fixes[s.id][m === "h" ? "ah" : "ak"]; return a && a.mid >= 0.05 && s["d" + m] < a.mid / 2; });
  ok(far.length > 3, `${m}: only ${far.length} steps are far below their fix alone`);
  for (const s of far) ok(list.some((t) => t.includes(q.D.fixes[s.id].name) && / fewer(?: hurt)? alone/.test(t)), `${m}: ${s.id}'s row should show its effect alone`);
  ok(!/\bKSI\b/.test(q.text("stackHead") + list.join(" ")), `${m}: the stack says KSI`);
}

// the vehicle rules' part of the headline, the six biggest fixes and the overlapping fixes' step numbers
{
  const cars = steps.filter((s) => s.id === "isa-new-vehicles-mandate" || s.id === "aeb-fleet-and-mandate").reduce((a, s) => a + s.dh, 0);
  ok(cars > 0 && head.includes(`About ${p.count(cars)} of those come from speed assistance and automatic braking, which SF can't require on all new cars (a federal rule requires braking from September 2029).`), `the headline should say about ${p.count(cars)} come from the vehicle rules: "${head}"`);
  ok(head.split(/\. (?=[A-Z])/).length === 3, `the headline should be three sentences: "${head}"`);
  const six = steps.map((s) => s.dh).sort((a, b) => b - a).slice(0, 6).reduce((a, b) => a + b, 0);
  ok(p.text("stepTop").startsWith(`Six fixes add ${whole(six)} of the ${whole(mid)}: `), `the list should open with the six biggest: "${p.text("stepTop")}"`);
  const rows = [...p.document.querySelectorAll("#stepList li")].map((e) => e.textContent.replace(/\s+/g, " ").trim());
  for (const [by, ids] of Object.entries(p.D.stacks.acr.covered.h)) for (const id of ids)
    ok(rows.some((t) => t.startsWith(`${p.D.fixes[id].name}. Not added: overlaps step ${steps.findIndex((s) => s.id === by) + 1}`)), `${id} should say which step it overlaps`);
  ok(!p.document.body.textContent.includes("already counted under"), "a fix left out reads as counted");
}
// what the stack holds: the fixes in it, those left out, and what other versions of its fixes would bring
{
  p.about();
  const t = p.document.body.textContent.replace(/\s+/g, " "), [hurt, cost, n] = p.D.about.swaps;
  ok(hurt > mid && t.includes(`holds ${steps.length} of the ${steps.length + model.stacks.greedy_by_people_hurt.not_added.length} fixes we could count and price`) && t.includes(`${n} swaps would bring it to about ${whole(hurt)} fewer people hurt, at $${Math.round(cost / 1e7) * 10}M a year`), "About should say what the stack holds and leaves out");
  ok(!/holds every fix|Every fix: the end of the line|finished stack/.test(t), "the page still says the stack holds every fix");
}
// the vehicle rules' cost at a step: whole dollars, and whose costs it leaves out
{
  const t = p.document.querySelector("#stepList li").textContent;
  ok(/About \$\d+ per person hurt avoided at this step, leaving out what car buyers pay\./.test(t), `step 1's cost should be whole dollars and say what it leaves out: "${t.slice(0, 300)}"`);
}
// a tap on a numbered marker opens that step, at phone and laptop widths and on both charts
for (const [wide, box] of [[390, 366], [1366, 720]]) for (const m of ["h", "k", "c"]) {
  const q = await open(`#v=stack&m=${m}&s=acr`, wide), chart = q.document.getElementById("stackChart");
  Object.defineProperty(chart, "clientWidth", { value: box });
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(q.document.querySelector("li")));
  if (!proto.scrollIntoView) proto.scrollIntoView = () => {};
  q.S.step = 0; q.render();
  const marks = () => [...chart.innerHTML.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="(?:9|7\.5)"[^>]*\/?>(?:<\/circle>)?<text[^>]*>(\d+)</g)].map((x) => x.slice(1).map(Number));
  const first = marks();
  ok(first.length > 4 && (m !== "h" || [4, 8, 29].every((n) => first.some((x) => x[2] === n))), `${m} at ${wide}: the chart has too few numbered markers: ${first.map((x) => x[2])}`);
  for (const [x, y, n] of first) for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6]]) {
    q.S.step = 0; q.render();
    chart.querySelector("svg").getBoundingClientRect = () => ({ left: 0, top: 0 });
    chart.querySelector(".hit").onclick({ clientX: x + dx, clientY: y + dy });
    ok(q.S.step === n - 1, `${m} at ${wide}: a tap ${dx},${dy} from marker ${n} opens step ${q.S.step + 1}`);
  }
}
// in a neighborhood, the steps that add no one there share one line
{
  const q = await open("#v=stack&m=h&s=acr&d=Mission"), list = [...q.document.querySelectorAll("#stepList li")];
  const idle = q.stepsOf("acr").filter((s) => Math.abs(s.dh) < 0.005).length;
  ok(idle > 1 && list.filter((e) => /Adds? no one/.test(e.textContent)).length === 1 && list.filter((e) => e.hasAttribute("data-i")).length === q.stepsOf("acr").length - idle, `Mission's ${idle} steps that add no one should share one line`);
}

// ---- no text a reader sees cites our own notes or files, or says KSI
{
  const NOTES = /\brepo\b|this session|studies\.json|lane research|candidate cells|\b[\w-]+\.(?:py|json|mdx?)\b|sf-works\b(?!\.org)|\bBryan\b|\bKSI\b|applies_to/i;
  const METRIC = /\bkm\/h\b|\b(?:kilo)?metres?\b|\bkilometers?\b|(?<![$\w.,])\d[\d.]*[ -]?(?:km|m|meters?)(?![\w²³]|\/s)|multiple-threat|\ba lower per se\b/i;
  ok(METRIC.test("5 metres behind") && METRIC.test("within 0.5 km") && METRIC.test("up to 50 m from") && !METRIC.test("about $4.0M a year") && !METRIC.test("40 miles"), "the metric check is off");
  ok(NOTES.test("a repo script sketches a rotation") && NOTES.test("via candidate cells note"), "the check misses the notes it was written for");
  const see = (o, at, k) => {
    if (typeof o === "string") { if (k !== "slug" && k !== "u" && k !== "img" && !/^(?:https?:|data:)/.test(o)) { const got = NOTES.exec(o.replace(/https?:\S+/g, "").replace(/\[[^\]]*\]/g, "")); ok(!got, `${at} shows an internal note: "${got && o.slice(Math.max(0, got.index - 60), got.index + 60)}"`); const far = METRIC.exec(o); ok(!far, `${at} is in metres or km, or needs plain words: "${far && o.slice(Math.max(0, far.index - 60), far.index + 60)}"`); } return; }
    if (o && typeof o === "object") for (const [i, v] of Object.entries(o)) see(v, `${at}.${i}`, i);
  };
  let files = 0;
  const each = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) each(f); else if (/^fix(es)?$|details?$|^groups$/.test(path.basename(d)) && e.name.endsWith(".json")) { files++; see(JSON.parse(fs.readFileSync(f, "utf8")), path.relative(DIR, f), ""); } } };
  each(DIR);
  ok(files > 40, `only ${files} fix files were read`);
  see(p.D.fixes, "fixes", "");
}

// ---- no page quotes the old headline: 1,812 people (49%), 254 to 2,568
const OLD = [/\b1,?812\b(?=[^.\n]{0,60}\b(?:people|fewer|hurt|injur))/i, /\b(?:people|hurt|injur\w*|prevents?|avoids?)\b[^.\n]{0,60}\b1,812\b/i, /\b254\b\s*(?:\([^)]*\)\s*)?(?:to|and|–|-)\s*2,?568\b/i, /\b2,568\b[^.\n]{0,60}\b(?:people|fewer|hurt|injur)/i,
  /\b49%[^.\n]{0,40}\b(?:fewer (?:people hurt|injuries)|of (?:everyone|the people|people) hurt)/i];
const quotes = (t) => OLD.map((re) => re.exec(t)).filter(Boolean).map((m) => m[0]);
for (const t of ["About 1,812 fewer people hurt a year", "would prevent 1,812 a year", "254 (7%) to 2,568", "254 to 2,568", "49% fewer people hurt"])
  ok(quotes(t).length, `the check misses "${t}"`);
ok(!quotes("block 1812 and 49% of trips").length, "the check flags what isn't the headline");
let read = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) { walk(f); continue; }
    if (!/\.(md|mdx|html|mjs|js|astro|txt)$/.test(e.name) || fs.statSync(f).size > 30e6) continue;
    read++;
    const got = quotes(fs.readFileSync(f, "utf8"));
    ok(!got.length, `${path.relative(SITE, f)} quotes the old headline: ${got.join(" | ")}`);
  }
};
for (const d of ["content", "src", "static", "data"]) walk(path.join(SITE, d));
ok(read > 100, `only ${read} files were read`);
// the page's chart data and About too
ok(Math.round(D.about.dist_sum[3]) === Math.round(mid), `About says the citywide figure is ${D.about.dist_sum[3]}, the model ${mid}`);

if (bad) process.exit(1);
console.log(`the Fix Explorer's headline is the model's: ${head} (${read} files, none with the old one)`);
