#!/usr/bin/env node
// Tests for the convenience map's page logic (tools/travel/convenience-map-core.js, shared by the full map and the
// overview of small maps) over the draft page's data (site/data/convenience-map/data.json). Each test names the
// requirement it checks in tools/travel/convenience-map-requirements.md (R1, R2, ...).
//
//   node site/tests/convenience-map-test.mjs        # exits 1 on the first failure
//   CM_CORE=<core.js> CM_DATA=<data.json> node site/tests/convenience-map-test.mjs   # the same checks on another build
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";

import { ROOT } from "../scripts/lib/repo.mjs";

const CORE = process.env.CM_CORE || path.join(ROOT, "tools/travel/convenience-map-core.js");
const DATA = process.env.CM_DATA || path.join(ROOT, "site/data/convenience-map/data.json");
const TEMPLATES = ["tools/travel/convenience-map.html", "tools/travel/convenience-overview.html", "site/data/convenience-map/page.html"];
const STEP = /^const STEP = ([0-9e.]+);/m.exec(fs.readFileSync(path.join(ROOT, "site/src/maplibre.mjs"), "utf8"))[1];
const D = JSON.parse(fs.readFileSync(DATA, "utf8"));

// a fresh core over the data, as the page builds it
function core() {
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CORE, "utf8").replace("__STEP__", STEP), ctx);
  return ctx.window.CMCore(D);
}
const C = core();
const KINDS = C.KINDS, N = D.pop.length;
const BITS = { transit: 1, bike_c: 2, walk_c: 4 };   // the Muni, Bike and Walk boxes
const EPS = 1e-9;

let n = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); n++; console.log(`ok ${n} ${name}`); }
  catch (e) { failed++; console.log(`not ok ${name}\n  ${String(e.message).split("\n").join("\n  ")}`); }
};

// a block's figure for a trip type under the boxes checked: the share of its trips that are competitive for a trip
// type shaded by share (work, school), else 1 or 0 for its one trip
function figure(i, k, m = "best") {
  if (!C.cell(i, k)) return null;
  if (C.SHARE ? C.SHARE[k] : C.SCH[k] || k === "work") {
    if (C.shareOf) return C.shareOf(i, k, m);
    return k === "work" ? C.workShare(i, C.cell(i, k)) : C.schShare(i, k, m);
  }
  if (C.tierShare) return C.tierShare(i, k, m);
  const r = C.ratioOf(i, k, m);
  return r != null && r <= C.cutFor(k) + EPS ? 1 : 0;
}
const subsets = (mask) => [1, 2, 4].filter((b) => mask & b);
function citywide(k) {
  if (k === "work") return C.WS;
  const pk = C.perKind[k]; return pk[1] ? pk[0] / pk[1] : 0;
}

test("R6 the cuts are fixed: 2x the car for high school, 1.5x for every other trip", () => {
  C.setModes(7);
  assert.equal(C.CUT, 1.5);
  assert.equal(C.SCUT, 2);
  for (const k of KINDS) assert.equal(C.cutFor(k), k === "high" ? 2 : 1.5, k);
});

test("R7 no cutoff control: no Advanced options select on the map, the overview or the site page", () => {
  assert.equal(typeof C.advanced, "undefined", "the core still builds an Advanced options control");
  assert.equal(typeof C.setCut, "undefined", "the core still takes a cut from the URL");
  for (const t of TEMPLATES) {
    const s = fs.readFileSync(path.join(ROOT, t), "utf8");
    assert.ok(!/id="adv-w"|Advanced options|C\.setCut|C\.advanced/.test(s), `${t} still holds the cutoff control`);
  }
});

// Bryan, 2026-12-06, on the map's "46% people are free to not drive" line: "Make this number bigger -- it's hard to see."
// Bryan, 2026-12-14, on the board: the line reads "% of people have a competitive option", not "free to not drive".
test("the headline share is large and bold, and reads '% of people have a competitive option'", () => {
  assert.equal(C.SCALE_TITLE, "% of people with a competitive option", "the key's title");
  for (const t of ["tools/travel/convenience-map.html", "site/data/convenience-map/page.html"]) {
    const s = fs.readFileSync(path.join(ROOT, t), "utf8");
    const b = /\.stage-head \.sub b \{([^}]*)\}/.exec(s);
    assert.ok(b, `${t}: no style for the headline figure`);
    const px = /font-size:\s*(\d+(?:\.\d+)?)px/.exec(b[1]);
    assert.ok(px && +px[1] >= 22, `${t}: the headline figure is ${px ? px[1] + "px" : "body size"}, want at least 22px`);
    assert.match(b[1], /font-weight:\s*(700|bold)/, `${t}: the headline figure isn't bold`);
    const sub = /\.stage-head \.sub \{[^}]*height:\s*(\d+)px/.exec(s);
    assert.ok(sub && +sub[1] >= +px[1], `${t}: the headline row's height clips the figure`);
    assert.ok(s.includes("%</b> of people have a competitive option"), `${t}: the headline's wording`);
    assert.ok(!/%<\/b> of (people|residents|commuters|students)[^"]*free to not drive/.test(s) && !s.includes("%</b> people are free"), `${t}: "free to not drive" is gone from the headline`);
  }
});

// Bryan, 2026-10-08: figures about people lead with the count, the percent smaller; and one wording across the map
// (2026-12-14). A picked block's line, and the panel's lines, read "79 of 141 residents have a competitive option (56%)".
test("a block's line leads with its count of people, then the share, in the map's one wording", () => {
  for (const t of ["tools/travel/convenience-map.html", "site/data/convenience-map/page.html"]) {
    const src = /  function haveLine\(sh, m, noun, noPc\) \{[\s\S]*?\n  \}\n/.exec(fs.readFileSync(path.join(ROOT, t), "utf8"));
    assert.ok(src, `${t}: no haveLine()`);
    const ctx = { n0: (v) => Math.round(v).toLocaleString("en-US") };
    vm.createContext(ctx);
    vm.runInContext(src[0], ctx);
    assert.equal(ctx.haveLine(0.56, 141, "residents"), '<b>79</b> of 141 residents have a competitive option <span class="pc">(56%)</span>', t);
    assert.equal(ctx.haveLine(0.5, 2340, "commuters"), '<b>1,170</b> of 2,340 commuters have a competitive option <span class="pc">(50%)</span>', t);
    assert.equal(ctx.haveLine(1, 1, "residents"), '<b>1</b> of 1 resident has a competitive option <span class="pc">(100%)</span>', t);
    assert.equal(ctx.haveLine(0.4, 0, "students"), "<b>40%</b> of its students have a competitive option", `${t}: under one student, the share leads`);
    assert.equal(ctx.haveLine(0.56, 141, "residents", true), "<b>79</b> of 141 residents have a competitive option", `${t}: under the title, no share`);
    assert.ok(fs.readFileSync(path.join(ROOT, t), "utf8").includes('$("sub").innerHTML = haveLine(sh, m, noun, true);'), `${t}: the line under the title is count first`);
  }
});

// One measure, one wording (2026-12-14): no string a reader sees on the map, its grid or the two story embeds says
// "free to not drive" or "freedom to not drive", nor does the home page's image of it. Code comments and the About text's explanation of the average are left out of the check.
test("no reader-facing string on the convenience map or its story embeds says 'free to not drive'", () => {
  const files = ["tools/travel/convenience-map.html", "tools/travel/convenience-map-core.js", "tools/travel/convenience-overview.html",
    "site/data/convenience-map/page.html", "site/data/embeds/convenience-overview.html", "site/data/embeds/convenience-highlights.html",
    "site/src/convenience-map/story.mjs", "site/src/pages/home.mjs"];
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), "utf8")
      .replace(/"about":"(?:[^"\\]|\\.)*"/g, '"about":""')     // the About text, inline data in an embed
      .replace(/\/\*[\s\S]*?\*\//g, "")                       // block comments
      .split("\n").map((l) => l.replace(/(^|[^:"'\\])\/\/.*$/, "$1")).join("\n");   // line comments, not "https://"
    const at = s.search(/free(dom)? to not drive/i);
    assert.equal(at, -1, `${f}: "${s.slice(Math.max(0, at - 60), at + 30)}"`);
  }
  for (const [q, d] of [["am", D]]) assert.ok(!/free to not drive/i.test(JSON.stringify({ ...d, about: "" })), `${q}: the page data outside About`);
});

// Bryan, 2026-12-10: three driving choices, paid parking, typical and easy access to a car; and 2026-12-13, choosing
// "Plain + 1-hr parking": the choices are curves now, not cutoffs, so their names carry no multiplier
test("R8 the driving selector offers his three choices, plainly named, typical the default", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(C.carChoices())),
    [["2.4", "Expensive Paid Parking"], ["", "Typical Scenario"], ["1", "Easy Car Access"]]);
  for (const [, label] of C.carChoices()) assert.ok(!/\d(\.\d+)?\s*(x|×|times)|as long as driving/i.test(label), `"${label}" names no ratio`);
  assert.equal(C.car, null);
  assert.equal(C.CUT, 1.5);
  const el = { value: null, addEventListener() {} };
  const box = { innerHTML: "", style: {}, querySelector: () => el };
  C.carPicker(box, () => {});
  assert.match(box.innerHTML, /<select id="car">/);
  assert.equal(el.value, "", "the selector doesn't open on Typical");
  for (const t of [...TEMPLATES, "site/data/embeds/convenience-overview.html", "site/data/embeds/convenience-highlights.html"]) {
    const s = fs.readFileSync(path.join(ROOT, t), "utf8");
    assert.ok(!/Resident has easy access to a car|role="switch"/.test(s), `${t} still holds the old switch`);
  }
});

test("R8 each choice moves the 1.5x trips and leaves high school at 2x; an old link's car=1 opens at 1.1x", () => {
  for (const [v, cut] of [["2.4", 2.4], [null, 1.5], ["1", 1.1], [true, 1.1]]) {
    C.setCar(v);
    try { for (const k of KINDS) assert.equal(C.cutFor(k), k === "high" ? 2 : cut, `${v} ${k}`); } finally { C.setCar(null); }
  }
  C.setCar(C.parseCar("1")); assert.equal(C.carParam(), "1"); assert.equal(C.CUT, 1.1);
  C.setCar(C.parseCar("2.4")); assert.equal(C.carParam(), "2.4"); assert.equal(C.CUT, 2.4);
  // trips count on a curve (Bryan, 2026-12-13), so the time-against-driving key's bands stay on the ratio alone
  assert.equal(C.RBANDS[2][2], "Up to 2×", "the time-against-driving key doesn't move with the choice");
  C.setCar(C.parseCar("nonsense")); assert.equal(C.carParam(), null); assert.equal(C.CUT, 1.5);
  assert.equal(C.RBANDS[2][2], "Up to 2×");
});

test("R8 a looser choice never lowers a share: 2.4x >= 1.5x >= 1.1x, every trip type, city and block", () => {
  const bad = [];
  const at = (v) => { C.setCar(v); return KINDS.map((k) => ({ city: citywide(k), b: Array.from({ length: N }, (_, i) => figure(i, k)) })); };
  const overs = [null];
  try {
    for (const o of overs) {
      const [hi, mid, lo] = [at("2.4"), at(null), at("1")];
      KINDS.forEach((k, ki) => {
        for (const [x, y, t] of [[hi, mid, "2.4x < 1.5x"], [mid, lo, "1.5x < 1.1x"]]) {
          if (x[ki].city < y[ki].city - EPS) bad.push(`${k} city ${t}: ${x[ki].city} < ${y[ki].city}`);
          for (let i = 0; i < N; i++) if (x[ki].b[i] < y[ki].b[i] - 0.0015) bad.push(`${k} ${D.geoid[i]} ${t}`);
        }
        // every trip but high school moves to Expensive Paid Parking's 2.4x centre, school drop-offs included (Bryan,
        // 2026-12-13, "Smooth 1.5x curve": paid parking is only the centre now); high school stays centred at 2x
        const fixed = k === "high";
        if (fixed ? Math.abs(hi[ki].city - mid[ki].city) > 1e-12 : !(hi[ki].city > mid[ki].city)) bad.push(`${k} city: 2.4x ${hi[ki].city}, 1.5x ${mid[ki].city}`);
      });
    }
  } finally { C.setCar(null); }
  assert.equal(bad.length, 0, `${bad.length} cases:\n${bad.slice(0, 8).join("\n")}`);
});

test("R12 with one box checked, the best option's map is that mode's map, block by block, for every trip type", () => {
  const bad = [];
  for (const [m, b] of Object.entries(BITS)) {
    C.setModes(b);
    for (const k of KINDS) for (let i = 0; i < N; i++) {
      if (!C.cell(i, k)) continue;
      const cb = C.colorFor(i, k, "best"), cm = C.colorFor(i, k, m);
      if (cb !== cm && bad.length < 8) bad.push(`${m} ${k} block ${D.geoid[i]}: best ${cb}, ${m} ${cm} (figures ${figure(i, k)} vs ${figure(i, k, m)})`);
      else if (cb !== cm) bad.push(null);
    }
  }
  C.setModes(7);
  assert.equal(bad.length, 0, `${bad.length} blocks differ:\n${bad.filter(Boolean).join("\n")}`);
});

test("R12 the best option is at least as good as each checked mode alone, for every block and trip type", () => {
  const bad = [];
  for (let mask = 1; mask <= 7; mask++) {
    C.setModes(mask);
    for (const k of KINDS) for (let i = 0; i < N; i++) {
      const fb = figure(i, k); if (fb == null) continue;
      for (const b of subsets(mask)) {
        const m = Object.keys(BITS).find((q) => BITS[q] === b), fm = figure(i, k, m);
        if (fm != null && fm > fb + 0.0015) bad.push(`mask ${mask} ${k} ${D.geoid[i]}: best ${fb} < ${m} ${fm}`);
      }
    }
  }
  C.setModes(7);
  assert.equal(bad.length, 0, `${bad.length} cases:\n${bad.slice(0, 8).join("\n")}`);
});

test("R12 unchecking a mode never raises a share, for any block, trip type or the citywide figure", () => {
  const block = {}, city = {};
  for (let mask = 1; mask <= 7; mask++) {
    C.setModes(mask);
    block[mask] = KINDS.map((k) => Array.from({ length: N }, (_, i) => figure(i, k)));
    city[mask] = KINDS.map((k) => citywide(k));
  }
  C.setModes(7);
  const bad = [];
  for (let a = 1; a <= 7; a++) for (let b = 1; b <= 7; b++) {
    if (a === b || (a & b) !== a) continue;   // a is b with boxes unchecked
    KINDS.forEach((k, ki) => {
      if (city[a][ki] > city[b][ki] + 0.0015) bad.push(`${k} citywide: modes ${a} ${city[a][ki].toFixed(3)} > modes ${b} ${city[b][ki].toFixed(3)}`);
      for (let i = 0; i < N; i++) {
        const x = block[a][ki][i], y = block[b][ki][i];
        if (x != null && y != null && x > y + 0.0015) bad.push(`${k} ${D.geoid[i]}: modes ${a} ${x} > modes ${b} ${y}`);
      }
    });
  }
  assert.equal(bad.length, 0, `${bad.length} cases:\n${bad.slice(0, 8).join("\n")}`);
});

test("R13 a ridden bike trip the walk beats is kept, so it counts when Walk is unchecked", () => {
  // the walk-quicker flag marks a bike trip slower than the comfortable walk; it must still carry its minutes
  const kb = C.MI.bike_c, bad = [];
  KINDS.forEach((k, ki) => {
    for (let i = 0; i < N; i++) {
      const x = D.rows[i][ki];
      if (x && D.walk_quicker && (D.walk_quicker[i] >> ki) & 1 && x[kb] == null) bad.push(`${k} ${D.geoid[i]}`);
    }
  });
  assert.equal(bad.length, 0, `${bad.length} block trips dropped their ride because the walk was quicker, e.g. ${bad.slice(0, 4).join("; ")}`);
});

// the floor here catches a rule that drops rides, not the modelling question of how many ride
test("R12 with only Bike checked, short trips still have a competitive ride for some residents (restaurant, grocery, library)", () => {
  C.setModes(BITS.bike_c);
  const got = Object.fromEntries(["restaurant", "grocery", "library"].map((k) => [k, citywide(k)]));
  C.setModes(7);
  // the ratio curve carries no bike constant (Bryan, 2026-12-13, "Smooth 1.5x curve"), so a ride counts by its time
  // and its route's comfort share alone; 6% or more, the floor the 1.5x step held
  for (const [k, v] of Object.entries(got)) assert.ok(v >= 0.06, `${k}: ${(100 * v).toFixed(1)}% of residents with Bike only`);
});

test("R2 Work is shaded by its share of commuters, the commuter-weighted share over the block group's commutes", () => {
  const kw = KINDS.indexOf("work"), best = C.BEST, bad = [];
  C.setModes(7);
  for (let i = 0; i < N; i++) {
    const x = D.rows[i][kw]; if (!x) continue;
    const share = x[best + 2];
    // the same commuters counted under every box (7: all three) agree with the build's share
    if (D.subsets && Math.abs(D.subsets.work[i][6] / 1000 - share) > 0.0015) bad.push(`${D.geoid[i]}: subsets ${D.subsets.work[i][6]} vs share ${share}`);
    if (Math.abs(figure(i, "work") - share) > 0.0015) bad.push(`${D.geoid[i]}: page figure ${figure(i, "work")} vs share ${share}`);
    if (C.colorFor(i, "work", "best") !== C.scolor(share)) bad.push(`${D.geoid[i]}: shaded ${C.colorFor(i, "work", "best")}, share ${share} reads ${C.scolor(share)}`);
  }
  assert.equal(bad.length, 0, `${bad.length} blocks:\n${bad.slice(0, 8).join("\n")}`);
});

test("R2 the citywide Work figure is the commuter-weighted share, each home block group once", () => {
  const kw = KINDS.indexOf("work"), best = C.BEST, seen = new Set();
  let y = 0, w = 0;
  D.rows.forEach((row, i) => { const x = row[kw], g = D.geoid[i].slice(0, 12); if (!x || seen.has(g)) return; seen.add(g); w += x[best + 1]; y += x[best + 1] * x[best + 2]; });
  assert.equal(w, D.commuters, "commuters over the block groups");
  assert.ok(Math.abs(y / w - D.work_commuter_share) < 0.001, `${y / w} vs work_commuter_share ${D.work_commuter_share}`);
  C.setModes(7);
  assert.ok(Math.abs(C.WS - D.work_commuter_share) < 0.001);
});

test("R3 High school counts students: a block's figure is its share of students, the citywide one students over students", () => {
  C.setModes(7);
  let y = 0, w = 0;
  for (let i = 0; i < N; i++) { if (!C.cell(i, "high")) continue; const s = D.school.high.students[i] || 0; w += s; y += s * C.schShare(i, "high", "best"); }
  const pk = C.perKind.high;
  assert.ok(Math.abs(pk[1] - w) < 1e-6 && Math.abs(pk[0] - y) < 1e-6, `${pk} vs ${[y, w]}`);
});

test("R14 a block with a short comfortable walk to the nearest place of a kind is competitive by walking", () => {
  // a comfortable walk of 5 minutes or less beats 1.5x any drive that pays the home end's walk to the car (R5)
  const bad = {}, mi = C.MI;
  C.setModes(BITS.walk_c);
  for (const k of KINDS) {
    if (C.SHARE ? C.SHARE[k] : (C.SCH[k] || k === "work")) continue;
    for (let i = 0; i < N; i++) {
      const x = C.cell(i, k); if (!x || x[mi.walk_c] == null || x[mi.walk_c] > 5) continue;
      if (figure(i, k) < 0.70 - EPS) (bad[k] = bad[k] || []).push(`${D.geoid[i]} walk ${x[mi.walk_c]} car ${x[mi.car]}`);
    }
  }
  C.setModes(7);
  const msg = Object.entries(bad).map(([k, v]) => `${k}: ${v.length} blocks, e.g. ${v.slice(0, 3).join("; ")}`).join("\n");
  assert.equal(Object.keys(bad).length, 0, msg);
});

test("R9 each trip type's headline is its residents times their share, summed over blocks", () => {
  if (!D.headline) return;
  C.setModes(7);
  for (const k of KINDS) {
    const pk = C.perKind[k];
    const y = k === "work" ? C.WS * C.WC : pk[0];
    assert.ok(Math.abs(y - D.headline[k]) <= Math.max(1, 0.001 * pk[1]), `${k}: page ${y} vs build ${D.headline[k]}`);
  }
});

test("R12 the mode boxes are all checked by default; R17 the share line's wording", () => {
  assert.equal(C.parseModes(null), 7);
  assert.equal(C.parseModes("bike"), 2);
  assert.equal(C.parseModes("muni,walk"), 5);
  C.setModes(7);
  assert.match(C.shareText("work"), /% *<\/b> of commuters$/);
  assert.match(C.shareText("high"), /<\/b> of students$/);
  assert.match(C.shareText("grocery"), /<\/b> of residents$/);
});

// Bryan, 2026-12-14, on the all-trips table: "Best option: Bike, 19.6 min" sat beside Muni's 1.62x, because the
// build stored the quickest option at 70% comfort or more as the best ratio while the table names the quickest shown
// option. The ratio beside the best option is that option's own, in every block and trip type.
test("the ratio beside the best option is that option's own ratio, every block and trip type", () => {
  C.setModes(7); C.setDistrict(0);
  const ex = D.geoid.indexOf("060750206011010");
  assert.ok(ex >= 0, "block 0206011010 is in the data");
  const ec = D.rows[ex][KINDS.indexOf("caltrain")];
  assert.equal(ec[C.MI.bike_c], 19.6, "block 0206011010 to Caltrain: the bike's 19.6 minutes");
  assert.equal(C.ratioOf(ex, "caltrain", "best"), 0.91, "block 0206011010 to Caltrain: the best option's ratio");
  const OPTS = ["transit", "walk_c", "bike_c", "bt_c", "btb_c"];
  const sets = [["am", D.rows]];
  const bad = [];
  let seen = 0;
  for (const [q, rows] of sets) {
    rows.forEach((row, i) => KINDS.forEach((k, ki) => {
      const x = row[ki];
      if (!x || !x[C.MI.car]) return;
      const shown = OPTS.map((m) => x[C.MI[m]]).filter((v) => v != null);
      if (!shown.length) return;
      seen++;
      const want = Math.min(...shown) / x[C.MI.car];   // the build rounds it to two places
      if (x[C.BEST] == null || Math.abs(x[C.BEST] - want) > 0.005 + 1e-9) bad.push(`${q} ${D.geoid[i]} ${k}: stored ${x[C.BEST]}, best option's ${want.toFixed(3)}`);
    }));
  }
  assert.ok(seen > 100000, `only ${seen} trips checked`);
  assert.equal(bad.length, 0, `${bad.length} of ${seen} trips show another option's ratio, e.g.\n${bad.slice(0, 5).join("\n")}`);
});

// Bryan, 2026-12-10, on Part 1.6: "Can you change all titles to "Estimated Trips Competitive with
// Driving"", then: "Actually "Estimated Residents with Competitive Alternatives to Driving"". A picked district goes in as "Estimated Residents in District 3 with Competitive Alternatives to Driving"
// (R16), so the title keeps its place and its "Estimated".
const MAP_TITLE = "Estimated Residents with Competitive Alternatives to Driving";
const convPage = await import(path.join(ROOT, "site/src/pages/transportation-convenience-map.mjs"));
test("R16 every convenience map title reads 'Estimated Residents with Competitive Alternatives to Driving'", () => {
  C.setDistrict(0);
  assert.equal(C.title(), MAP_TITLE, "the core's title");
  C.setDistrict(3);
  assert.equal(C.title(), "Estimated Residents in District 3 with Competitive Alternatives to Driving", "the core's title with a district");
  // Bryan, 2026-12-09: the equity priority regions come first in the picker, under "Equity Priority"
  const opts = C.districtOptions();
  assert.ok(/^<option value="0">All of SF<\/option><optgroup label="Equity Priority">/.test(opts) && opts.indexOf("Equity Priority") < opts.indexOf("Supervisor Districts"), "equity priority regions come first");
  // and "Add 'Other Neighborhoods' after districts": the last group
  const after = opts.slice(opts.indexOf('<optgroup label="Supervisor Districts">')), other = after.slice(after.indexOf('<optgroup label="Other Neighborhoods">'));
  assert.ok(other.length < after.length && (other.match(/<option/g) || []).length === 28 && />Noe Valley</.test(other) && !/>Bayview</.test(other), "other neighborhoods come after the districts");
  // "take a full second to transition": a picked region zooms over 1,000 ms
  assert.ok(/if \(moved && !timed\) dur = 1000;/.test(fs.readFileSync(path.join(ROOT, "site/data/convenience-map/page.html"), "utf8")), "a region's zoom takes a second");
  for (const r of C.REGIONS) {
    assert.equal(C.parseDistrict(r.id), r.id, `${r.id} reads from a link`);
    C.setDistrict(r.id);
    const n = C.IN.filter(Boolean).length;
    assert.ok(n > 5 && n < C.IN.length / 2 && C.DBOX[r.id][0] < C.DBOX[r.id][2], `${r.name} holds ${n} blocks`);
  }
  C.setDistrict("epc");
  assert.equal(C.title(), "Estimated Residents in Equity Priority Communities with Competitive Alternatives to Driving");
  console.log("ok   equity regions: " + C.REGIONS.map((r) => { C.setDistrict(r.id); return r.id + " " + C.IN.filter(Boolean).length; }).join(", "));
  C.setDistrict(0);
  C.setDistrict(0);
  const files = ["tools/travel/convenience-map.html", "tools/travel/convenience-overview.html", "site/data/convenience-map/page.html",
    "site/data/embeds/convenience-overview.html", "site/data/embeds/convenience-highlights.html"];
  for (const t of files) {
    const s = fs.readFileSync(path.join(ROOT, t), "utf8");
    const h1 = /<h1 class="title" id="title">([^<]*)<\/h1>/.exec(s);
    assert.equal(h1 && h1[1].trim(), MAP_TITLE, `${t}: the map's heading`);
    assert.equal(/<title>([^<]*)<\/title>/.exec(s)?.[1], MAP_TITLE, `${t}: the page title`);
  }
  const page = String(convPage.render());
  const h1 = /<h1 class="title" id="title">([^<]*)</.exec(page);
  assert.equal(h1 && h1[1].trim(), MAP_TITLE, "the site page's map heading");
  assert.ok(page.includes(`<title>${MAP_TITLE} (Draft)`) || page.includes(`<title>${MAP_TITLE} —`), "the site page's <title>");
});

// Bryan, 2026-12-14, on 1.5: "The new color scale no longer highlights areas with less than 50 ... Please switch back
// to using a more diverging scale, that's still color blind friendly, and has a bigger discontinuity around 50." So the
// four steps below 50% are warm (oranges), the four above are cool (purples), each side gets lighter toward 50%, and
// the step across 50% is the biggest colour change on the scale.
test("the share scale diverges at 50%: warm below, cool above, biggest change at the break", () => {
  const lab = (h) => {
    const s2l = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = [1, 3, 5].map((i) => s2l(parseInt(h.slice(i, i + 2), 16) / 255)), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
  };
  for (const f of ["tools/travel/convenience-map-core.js", "site/data/convenience-map/page.html", "site/data/embeds/convenience-overview.html", "site/data/embeds/convenience-highlights.html"]) {
    const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(/var SRAMP = C\.SRAMP = (\[[^\]]*\])/);
    assert.ok(m, `${f}: no SRAMP`);
    const ramp = JSON.parse(m[1]), L = ramp.map(lab);
    assert.equal(ramp.length, 8, `${f}: eight steps`);
    L.slice(0, 4).forEach((c, j) => assert.ok(c[2] > 20, `${f}: step ${j} (below 50%) is warm, b* ${c[2].toFixed(0)}`));
    L.slice(4).forEach((c, j) => assert.ok(c[2] < 0, `${f}: step ${j + 4} (above 50%) is cool, b* ${c[2].toFixed(0)}`));
    for (let j = 0; j < 3; j++) assert.ok(L[j][0] < L[j + 1][0], `${f}: below 50% lightens toward the break`);
    for (let j = 4; j < 7; j++) assert.ok(L[j][0] > L[j + 1][0], `${f}: above 50% darkens away from the break`);
    const dE = ramp.slice(1).map((c, j) => Math.hypot(...L[j].map((v, i) => v - L[j + 1][i])));
    assert.ok(dE[3] >= 2 * Math.max(...dE.filter((_, j) => j !== 3)), `${f}: the change across 50% (${dE[3].toFixed(0)}) is at least twice any other step's`);
  }
});

// Bryan, 2026-12-14, on a block's mode rows: "Too much detail. Also it's getting cut off on the page. Please show
// minutes and % competitive. And if I click on one (e.g. Biking) give me extra details like 1.5x = 50% competitive
// Route is safe enough for 42%". So the rows carry minutes and a % competitive column and no distance or place hint,
// and the tapped row's details give the ratio's score and, for a ride, its comfort share.
test("a block's mode rows show minutes and % competitive; a tapped row gives the ratio's score and the ride's comfort", () => {
  for (const f of ["tools/travel/convenience-map.html", "site/data/convenience-map/page.html"]) {
    const s = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.ok(s.includes(' by</th><th class=\\"v\\">Minutes</th><th class=\\"v\\">Competitive</th>'), `${f}: the modes table's columns are Minutes and Competitive`);
    assert.ok(!s.includes(`' <span class="hint">· to ' + esc(dn[m])`), `${f}: no "· to <place>" hint in a row`);
    assert.ok(!/fmtMode\(v, m\)\) \+ wk/.test(s), `${f}: no distance hint in a row`);
    assert.ok(s.includes('" the drive = <b>" + Math.round(100 * p) + "%</b> competitive'), `${f}: the tapped row says "<ratio> the drive = N% competitive"`);
    assert.ok(s.includes("Route is safe enough for <b>"), `${f}: a tapped ride says "Route is safe enough for N%"`);
  }
});

// Bryan, 2026-12-14, on the full map's share key: "Give a range slider with a selector on both ends". One trip's map
// takes the site's key with Web Awesome's two-thumb slider; the steps outside it fade on the key and on the map. The
// story's key (C.scaleHTML() with no range) keeps no slider (tests/convenience-story-key-test.mjs).
const SKM = await import(path.join(ROOT, "site/src/seq-key.mjs"));
test("the share key's range slider: two thumbs on one trip's map, steps outside it faded on key and map", () => {
  const ctx = { window: {}, document: {}, navigator: {}, location: { href: "" } };
  vm.createContext(ctx);
  vm.runInContext(SKM.SEQ_KEY_JS.replace(/^<script>|<\/script>$/g, ""), ctx);
  vm.runInContext(fs.readFileSync(CORE, "utf8").replace("__STEP__", STEP), ctx);
  const C2 = ctx.window.CMCore(D);
  const plain = C2.scaleHTML();
  assert.ok(!/<wa-slider/.test(plain) && /role="img"/.test(plain), "no range, no slider");
  const h = C2.scaleHTML([2, 5]);
  assert.match(h, /<wa-slider class="sk-r sk-range" id="share-range" label="Shares shown" range min="0" max="8" step="1" min-value="2" max-value="5"/, "Web Awesome's range slider, its thumbs on boundaries 2 and 5");
  assert.equal([...h.matchAll(/class="sk-c([^"]*)"/g)].map((m) => (/\boff\b/.test(m[1]) ? 0 : 1)).join(""), "00111000", "the three steps between the thumbs shown, the rest faded");
  assert.match(h, /aria-valuetext="25% to 63%"/);
  assert.match(C2.scaleHTML([0, 8]), /aria-valuetext="All shares"/);
  for (const t of ["tools/travel/convenience-map.html", "site/data/convenience-map/page.html"]) {
    const src = fs.readFileSync(path.join(ROOT, t), "utf8");
    assert.ok(src.includes("S.range = [0, C.SBANDS.length];"), t + ": the page opens on the full range");
    assert.ok(src.includes("return C.SHARE[S.kind] ? rangeFade(c) : c;"), t + ": block fills fade outside the range");
    assert.ok(src.includes('S.range.join("-")].join("|");'), t + ": moving the range repaints the blocks");
    assert.ok(/C\.scaleHTML\(ranged \? S\.range : null\)/.test(src) && /seqKey\.bind\([^\n]*function \(lo, hi\) \{ S\.range = \[lo, hi\]; paint\(\); \}/.test(src), t + ": the key's slider sets the range");
    assert.ok(/var ranged = !!sk && !document\.documentElement\.classList\.contains\("cm-story"\)/.test(src), t + ": the grid and a story's frame keep the key without a slider");
    // the fade itself, run on its own
    const fn = /  function rangeFade\(c\) \{[\s\S]*?\n  \}/.exec(src)[0];
    const fctx = { C: C2, S: { range: [2, 5] } };
    vm.createContext(fctx); vm.runInContext(fn, fctx);
    assert.equal(fctx.rangeFade(C2.SRAMP[3]), C2.SRAMP[3], "a step inside the range keeps its colour");
    assert.notEqual(fctx.rangeFade(C2.SRAMP[0]), C2.SRAMP[0], "a step outside it fades");
    assert.notEqual(fctx.rangeFade(C2.SRAMP[5]), C2.SRAMP[5], "the step at the upper thumb is outside");
    fctx.S.range = [0, 8];
    assert.equal(fctx.rangeFade(C2.SRAMP[0]), C2.SRAMP[0], "the full range fades nothing");
  }
  const mod = fs.readFileSync(path.join(ROOT, "site/src/pages/transportation-convenience-map.mjs"), "utf8");
  assert.match(mod, /\["<\/head>", SEQ_KEY_HEAD \+/, "the page loads Web Awesome with the key");
});

console.log(failed ? `${failed} failed, ${n} passed` : `all ${n} passed`);
process.exit(failed ? 1 : 0);
