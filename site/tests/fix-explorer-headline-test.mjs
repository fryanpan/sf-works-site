// The Fix Explorer's injury headline is the model's, the page counts a reader's own stack the same way, and no page
// quotes the headline from before one fix of each kind counted on a crash.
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
async function open(hash) {
  const { document, window } = parseHTML(fs.readFileSync(path.join(DIR, "page.html"), "utf8"));
  const code = [...document.querySelectorAll("script")].map((s) => s.textContent).find((t) => t.includes("const D = JSON.parse"));
  const at = { hash, pathname: "/transportation/fix-explorer/", search: "", href: "http://test/" + hash };
  window.innerWidth = 1366; window.innerHeight = 768; window.location = at;
  const pull = (u) => Promise.resolve({ ok: true, json: () => JSON.parse(fs.readFileSync(path.join(DIR, u), "utf8")) });
  const page = new Function("window", "document", "location", "history", "fetch", "navigator", "CSS",
    code + "\nreturn { D, S, U, load, render, customSteps, stackEnd: typeof stackEnd === 'function' ? stackEnd : null, canStack, CUTSET, F: () => F };")(
    window, document, at, { replaceState() {} }, pull, {}, { escape: String });
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));   // the files the view fetches
  return { ...page, document, text: (id) => (document.getElementById(id)?.textContent || "").replace(/\s+/g, " ").trim() };
}

// ---- the headline is the model's
const model = JSON.parse(fs.readFileSync(MODEL, "utf8"));
const end = model.stacks.greedy_by_people_hurt.steps.at(-1);
const years = model.inputs.years[1] - model.inputs.years[0] + 1, people = model.inputs.people_hurt_total / years;
const [low, mid, high] = ["_low", "", "_high"].map((q) => end["cumulative_hurt_avoided" + q]);
const want = `About ${whole(mid)} fewer people hurt a year, of ${whole(people)} (${Math.round((100 * mid) / people)}%). The range is ${whole(low)} to ${whole(high)}.`;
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
  ok(head.includes(`About ${whole(part)} of them rest on one study, of mobile speed cameras in Canberra`), `the headline should say about ${whole(part)} rest on the Canberra study: "${head}"`);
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
