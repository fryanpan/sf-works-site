// Rush-Hour Traffic on San Francisco Streets colours main streets, not only residential ones. Bryan, on the board,
// 2026-12-06: "This map should show through traffic on residential and non-residential streets. Please color main
// streets too". And "For all issues I find, please make sure we have automated tests."
//
// Reads the map's page and data as tools/street-safety/side-street-traffic.py writes them (site/data/side-street-traffic/)
// and runs the page's own blockStyle(), the function that gives each block its class and its Show filter group. Checks:
//
//   1. In the default view (the site page, not the embed), counted and SF-CHAMP blocks of Market St and Mission St
//      get a colour from the ramp.
//   2. Most main-street blocks are coloured, so the map isn't residential only.
//   3. The legend's title covers every street, and the old Residential / All counted switch is gone.
//   4. No line is dashed, and the Show filter (Actual counts, SF-CHAMP model, Our estimates) hides each group alone.
//   5. The key rows over 2 a minute add up to the headline.
//   6. Every block with a figure links its exact source in one short plain-English line; none says "carried".
//
// Run: node tests/side-street-traffic-test.mjs (its own step in .github/workflows/checks.yml)

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "data", "side-street-traffic");
const html = fs.readFileSync(path.join(DIR, "page.html"), "utf8");
const D = JSON.parse(fs.readFileSync(path.join(DIR, "data.json"), "utf8"));

// Bryan, 2026-12-07, on the doc embed: "it's still short". A doc frame stays at the board's 320px default unless the
// page posts its height, so the page must post {type: "sfworks:height"} with its block name.
assert.match(html, /parent\.postMessage\(\{ type: "sfworks:height", block: [^}]*"side-street-traffic", height: h \}/, "the page doesn't post its height to a doc frame");

// The doc embed's map is tall enough to read: 860px from 761px wide up (the app's height), 560px at a phone's width.
{
  const emb = fs.readFileSync(path.join(path.dirname(DIR), "embeds", "side-street-traffic.html"), "utf8");
  // the map's box (.mapbox) carries the height in both layouts, as side-street-traffic.py writes it
  // Bryan, 2026-12-09: "Please put the legend and layers in an accordion on the left on desktop"
  assert.ok(/<details class="acc" id="acc-legend" open><summary>Legend<\/summary>[\s\S]*id="kv"[\s\S]*<\/details>\s*<details class="acc" id="acc-layers" open><summary>Layers<\/summary>[\s\S]*id="treq"[\s\S]*<\/details>/.test(emb), "the legend and layers are accordions");
  assert.ok(/\.embed \.app \{ height: \d+px; grid-template-columns: 250px/.test(emb), "on desktop the accordions sit left of the map");
  const wide = emb.match(/@media \(min-width: 761px\)[\s\S]*?\.embed \.mapbox \{ height: (\d+)px/);
  assert.ok(wide && +wide[1] >= 700, `the embed's map is under 700px tall on a wide screen (${wide && wide[1]})`);
  const narrow = emb.match(/@media \(max-width: 760px\)[\s\S]*?\.embed \.mapbox \{ height: (?:min\(\d+px, max\()?(\d+)px/);
  assert.ok(narrow && +narrow[1] >= 560, `the embed's map is under 560px tall at a phone's width (${narrow && narrow[1]})`);
}

const src = html.match(/\/\/ BEGIN blockStyle[^\n]*\n([\s\S]*?)\n\s*\/\/ END blockStyle/);
assert.ok(src, "page.html has no blockStyle() between its BEGIN and END markers");
const blockStyle = new Function(src[1] + "\nreturn blockStyle;")();
const VC = JSON.parse(html.match(/var VC = (\[[^\]]*\])/)[1]);
const colour = (t) => (t.k >= 0 ? VC[t.k] : null);

const named = (i, name) => D.names[D.p[i][6][0]] === name;
for (const street of ["Market St", "Mission St"]) {
  const blocks = D.p.map((p, i) => i).filter((i) => named(i, street) && typeof D.p[i][8] === "number");
  const counted = blocks.filter((i) => D.p[i][2] === 0);
  const modelled = blocks.filter((i) => D.p[i][2] === 1);
  assert.ok(counted.length > 0, `${street}: no counted main-street block in data.json`);
  for (const i of counted) assert.ok(colour(blockStyle(D.p[i], false)), `${street} block ${i}: counted but no colour in the default view`);
  assert.ok(modelled.length > 0, `${street}: no SF-CHAMP block in data.json`);
  for (const i of modelled) assert.ok(colour(blockStyle(D.p[i], false)), `${street} block ${i}: SF-CHAMP figure but no colour`);
}

const main = D.p.filter((p) => typeof p[8] === "number");
const coloured = main.filter((p) => colour(blockStyle(p, false)));
assert.ok(main.length >= 4000, `only ${main.length} main-street blocks in data.json`);
assert.ok(coloured.length >= 0.8 * main.length, `only ${coloured.length} of ${main.length} main-street blocks coloured`);

// 3. Bryan, 2026-12-12, on the Part 1 embed: "Please update this map to use standard sequential categorical legend". The
//    legend is a short title over the site's range key (src/seq-key.mjs): one swatch per class, in the map's own ramp
//    order, a number at each boundary, its slider the range filter, no key rows and no note under it. Both the site page and the embed.
const emb0 = fs.readFileSync(path.join(path.dirname(DIR), "embeds", "side-street-traffic.html"), "utf8");
for (const [name, t] of [["page.html", html], ["embed", emb0]]) {
  const legend = t.match(/<h2 id="kvt">([^<\u2060]*)\u2060?<button type="button" class="ii"/);
  assert.ok(legend, `${name}: no legend title (h2#kvt)`);
  assert.equal(legend[1], "Cars a minute at rush hour", `${name}: legend title "${legend[1]}"`);
  const key = t.match(/<div class="seq-key" style="--n:(\d+)" id="kv">([\s\S]*?)<\/div>\s*<\/details>/);
  assert.ok(key, `${name}: the legend isn't the site's range key (div.seq-key#kv)`);
  assert.equal(+key[1], VC.length, `${name}: the key has ${key[1]} steps, the map ${VC.length}`);
  const sw = [...key[2].matchAll(/class="sk-c[^"]*" style="background:(#[0-9a-f]{6})"/g)].map((m) => m[1]);
  assert.deepEqual(sw, VC, `${name}: the key's swatches aren't the map's ramp in order`);
  const labels = [...key[2].matchAll(/class="sk-l[^"]*"[^>]*>([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(labels, ["0", "1.5", "3", "6", "12", "21", ""], `${name}: the key's boundary numbers`);
  // The range filter is the range key's own slider (Bryan, 2026-12-13: "Not standard design. Please follow standard
  // design and encode it into a shared component that we always use"): no checkbox in the key, no note under it.
  assert.match(key[2], /<wa-slider class="sk-r" id="kvr" label="Lowest class shown"/, `${name}: the key has no slider`);
  assert.ok(!/type="checkbox"|class="sk-cb"|class="sk-g"/.test(key[2]), `${name}: the key still has checkboxes or a note`);
  assert.match(t, /window\.seqKey = \(function/, `${name}: the range key's script isn't on the page`);
  assert.ok(!/id="keynote"|<ul class="key" id="kv"/.test(t), `${name}: the old key rows or the note under the key are still there`);
  assert.match(t, /\.seq-key \{ display: grid;/, `${name}: the range key's CSS isn't on the page`);
}
// Bryan, 2026-12-12: "a diverging categorical scale instead that makes 0-1.5 "good" and everything else above
// increasingly bad. Let's please pick a differnt color scheme and breakpoint". The good class (under 1.5 a minute,
// SFMTA's Slow Streets level) is a cool teal; the four busier classes are warm to plum, each darker than the one before
// (lightness carries the order); no colour is a saturated red; the old purple ramp is gone.
{
  // Bryan, 2026-12-13: "doesn't have enough contrast between residential and background", and "split up the 12+
  // segment in roughly half": strong amber through rust to deep plum, a sixth class at the dark end.
  assert.deepEqual(VC, ["#66aa9f", "#a47600", "#9c4510", "#6c2632", "#3a1640", "#08040c"], "the traffic scale isn't the diverging teal / amber-to-plum palette");
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lum = (h) => { const [r, g, b] = rgb(h).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const hsl = (h) => { const [r, g, b] = rgb(h), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)); let hu = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hu = (hu * 60 + 360) % 360; return [hu, s, l]; };
  assert.ok(hsl(VC[0])[0] > 150 && hsl(VC[0])[0] < 200, `the good class ${VC[0]} isn't a teal`);
  for (let k = 2; k < VC.length; k++) assert.ok(lum(VC[k]) < lum(VC[k - 1]), `busy class ${k} (${VC[k]}) isn't darker than class ${k - 1}`);
  for (const c of VC) { const [hu, sa, l] = hsl(c); assert.ok(!((hu < 15 || hu > 345) && sa > 0.6 && l > 0.3 && l < 0.7), `${c} is a saturated red`); }
  assert.ok(!/#dadaeb|#24003d|#ecd39b|#d69a5a/.test(html + emb0), "an old ramp is still on a page");
  // Contrast on the basemap (WCAG): every busy class 3:1 or more on each grey the map shows under it (sampled from a
  // 1366 screenshot: water #e0e0e0, park #e7ece5, land #eeeeee and #f4f4f4, road #ffffff), the good teal 2:1.
  const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const bg of ["#e0e0e0", "#e7ece5", "#eeeeee", "#f4f4f4", "#ffffff"]) {
    assert.ok(cr(VC[0], bg) >= 2, `the good class ${VC[0]} is only ${cr(VC[0], bg).toFixed(2)}:1 on ${bg}`);
    for (const c of VC.slice(1)) assert.ok(cr(c, bg) >= 3, `${c} is only ${cr(c, bg).toFixed(2)}:1 on the basemap's ${bg}`);
  }
  assert.ok(lum(VC[0]) > lum(VC[1]), "the good teal isn't lighter than the first busy class");
  const VL = JSON.parse(html.match(/VL = (\[[^\]]*\])/)[1]);
  assert.match(VL[0], /^Under 1\.5 .*Slow Street level/, `the good class's label is "${VL[0]}"`);
}
// The classes are 1.5 a minute and doublings to 12, then 21 (90, 180, 360, 720, 1,260 cars an hour): every coloured block's class is its own
// figure p[1] against those edges, on main streets (p[8]) and residential blocks (p[0]) alike.
{
  const E = [90, 180, 360, 720, 1260];
  let n = 0;
  D.p.forEach((p) => { const k = typeof p[8] === "number" ? p[8] : p[0]; if (k < 0) return; n++; assert.equal(k, E.filter((e) => p[1] > e).length, `a block at ${p[1]} an hour is in class ${k}`); });
  assert.ok(n > 10000, `only ${n} coloured blocks`);
}
assert.ok(!/id="vcnt"/.test(html), "the All counted switch is still on the page");

console.log(`side-street traffic: ${coloured.length} of ${main.length} main-street blocks coloured`);

// 4. Bryan, 2026-12-09: "The styles make the map hard to read. Instead don't use dots and give me a range filter to
//    choose which counts to include. Actuals, SF-CHaMp model, our estimates". So no line is dashed, and a Show filter
//    with three boxes, all on by default, hides each group: actual counts (p[2] 0), SF-CHAMP (1), our estimates (2, a
//    count further along the street; 4, our block model).
{
  assert.ok(!/line-dasharray/.test(html), "a map layer is still dashed");
  assert.ok(!/class="sw dash"|\.sw\.dash/.test(html), "the legend still has a dashed swatch");
  // Bryan, 2026-12-13: "split up actual counts into its sources", "Make each of these top level ones a hierarchy too.
  // And make Speed hump requests similar", "Make all of these hierarchies collapsible, and by default, have Actual
  // counts collapsed, our estimates also collapsed and don't use our block model by default". One tree component for
  // Traffic Counts and Speed Hump Requests: a parent toggles every leaf under it and shows a mixed state when only some
  // are on, and folds in a native <details>. Unchecking a leaf hides only its blocks.
  const blk = (name) => { const m = html.match(new RegExp(`// BEGIN ${name}[^\\n]*\\n([\\s\\S]*?)\\n\\s*// END ${name}`)); assert.ok(m, `page.html has no ${name} block`); return m[1]; };
  const f = [blk("region"), blk("tree"), blk("showFilter"), blk("typeFilter"), blk("counts")].join("\n");
  const tf = [null, blk("typeFilter")];
  const IDS = ["fa", "fs", "fx", "fm", "fc", "fb"];
  const boxes = { fsrc: {}, ftype: {}, treq: {}, kv: {} };
  const box = () => ({ checked: false, indeterminate: false });
  ["tc", "fact", "fe", "lreq", "rq0", "rq1", "rq2"].concat(IDS).forEach((id) => { boxes[id] = box(); });
  D.stypes.forEach((t, k) => { boxes["ft" + k] = box(); });
  const VCp = JSON.parse(html.match(/var VC = (\[[^\]]*\])/)[1]), KEYL = JSON.parse(html.match(/var KEYL = (\[[^\]]*\])/)[1]);
  const VLp = JSON.parse(html.match(/VL = (\[[^\]]*\])/)[1]);
  // A fake panel: innerHTML writes set each box's default from its markup, as the browser would.
  const $ = (sel) => {
    const id = sel.slice(1);
    if (["fsrc", "ftype", "treq"].includes(id)) {
      const o = boxes[id];
      return new Proxy(o, { set(t, k, v) { t[k] = v; if (k === "innerHTML") for (const m of v.matchAll(/<input type="checkbox" id="([^"]+)"( checked)?>/g)) { boxes[m[1]] = boxes[m[1]] || box(); boxes[m[1]].checked = !!m[2]; } return true; } });
    }
    return boxes[id] || (boxes[id] = { textContent: "" });
  };
  const srcT = (i) => (D.src[D.ps[i]] || {}).t;
  const ST0 = D.p.map((p, i) => blockStyle(p, false, p[2] === 0 ? srcT(i) : null));
  const RCp = JSON.parse(html.match(/var RC = (\[[^\]]*\])/)[1]), RLp = JSON.parse(html.match(/RL = (\[[^\]]*\])/)[1]);
  const fakeKey = { render(el, o) { el.rendered = o; } };
  const II0 = { tc: { b: "", p: "" }, lreq: { b: "", p: "" } };
  const T = new Function("$", "embed", "Q", "D", "esc", "n0", "ST", "RC", "RL", "VC", "VL", "KEYL", "II", "seqKey", f + "\nreturn { stFilter, greyFilter, reqFilter, GKEY, GLAB, TC, RQ, treeChange, KEYO, regionCounts, counts, setReg: function (v) { REG = regionOf(v); }, regionValue: function () { return regionValue(REG); } };")(
    $, false, new URLSearchParams(""), D, String, (v) => Math.round(v).toLocaleString("en-US"), ST0, RCp, RLp, VCp, VLp, KEYL, II0, fakeKey);
  const { stFilter, greyFilter, GKEY, GLAB, TC, RQ, treeChange, KEYO } = T;
  assert.deepEqual(GKEY, ["sfmta", "slow", "telraam", "champ", "along", "model"]);
  assert.deepEqual(GLAB, ["SFMTA traffic counts", "Slow Streets 2023", "Telraam counters", "SF-CHAMP model", "From a count along the street", "Our block model"]);
  const shape = (n) => (n.kids ? { [n.id]: n.kids.map(shape) } : n.id);
  assert.deepEqual(TC.map(shape), [{ tc: [{ fact: ["fa", "fs", "fx"] }, "fm", { fe: ["fc", "fb"] }] }]);
  assert.deepEqual(RQ.map(shape), [{ lreq: ["rq0", "rq1", "rq2"] }]);
  assert.equal(TC[0].label, "Traffic Counts");
  assert.equal(RQ[0].label, "Speed Hump Requests");
  // Every parent folds in a native <details>, Actual counts and Our estimates folded by default, the roots open.
  const fh = boxes.fsrc.innerHTML, rh = boxes.treq.innerHTML;
  for (const [id, open] of [["tc", true], ["fact", false], ["fe", false]]) assert.match(fh, new RegExp(`<details class="tn d\\d" id="dt-${id}"${open ? " open" : ""}><summary class="frow`), `${id} isn't a <details>${open ? " open" : " folded"} by default`);
  assert.match(rh, /<details class="tn d0" id="dt-lreq" open><summary class="frow/, "Speed Hump Requests isn't an open <details>");
  // Our block model is off by default and everything else on, so Our estimates and Traffic Counts start mixed.
  assert.ok(!boxes.fb.checked && IDS.slice(0, 5).every((id) => boxes[id].checked), "the default boxes aren't every source but our block model");
  assert.ok(boxes.fe.indeterminate && boxes.tc.indeterminate && boxes.fact.checked && !boxes.fact.indeterminate, "the parents' default states are wrong");
  // The source each coloured block should fall under, worked out here from the data, not from the page's blockStyle.
  const want = (p, i) => (p[2] === 0 ? { sfmta: 0, slow: 1, telraam: 2 }[srcT(i)] : { 1: 3, 2: 4, 4: 5 }[p[2]]);
  const feats = D.p.map((p, i) => ({ i, c: ST0[i].k, g: ST0[i].g, w: want(p, i), s: D.sc[i], kind: p[2] }));
  const col = feats.filter((x) => x.c >= 0);
  assert.ok(col.every((x) => x.g === x.w), "a coloured block sits under the wrong source box");
  // The filter is a MapLibre expression of this shape: ["all", c >= 0, g in groups, s in types, c in classes].
  const shows = (expr, x) => expr[1][2] <= x.c && expr[2][2][1].includes(x.g) && expr[3][2][1].includes(x.s) && expr[4][2][1].includes(x.c);
  // By default the block model's blocks are hidden and every other coloured block drawn; ticking it shows them.
  { const e = stFilter(); assert.ok(col.filter((x) => x.w === 5).length > 1000 && col.filter((x) => x.w === 5).every((x) => !shows(e, x)), "our block model's blocks are drawn by default");
    assert.ok(col.filter((x) => x.w !== 5).every((x) => shows(e, x)), "a block from another source is hidden by default"); }
  boxes.fb.checked = true; treeChange(TC, TC[0].kids[2].kids[1]);
  { const e = stFilter(); assert.ok(col.every((x) => shows(e, x)), "ticking Our block model doesn't show its blocks");
    assert.ok(boxes.tc.checked && !boxes.tc.indeterminate && !boxes.fe.indeterminate, "with every source on the parents are still mixed"); }
  const reset = () => { for (const id of IDS.concat(["tc", "fact", "fe", "lreq", "rq0", "rq1", "rq2"]).concat(D.stypes.map((t, k) => "ft" + k))) { boxes[id].checked = true; boxes[id].indeterminate = false; } KEYO.level = 0; };
  const every = (nodes, out = []) => { nodes.forEach((n) => { out.push(n); if (n.kids) every(n.kids, out); }); return out; };
  IDS.forEach((id, g) => {
    reset();
    boxes[id].checked = false;
    treeChange(TC, every(TC).find((n) => n.id === id));
    const expr = stFilter();
    assert.ok(col.filter((x) => x.w === g).every((x) => !shows(expr, x)), `unchecking ${GLAB[g]} leaves some of its blocks drawn`);
    assert.ok(col.filter((x) => x.w !== g).every((x) => shows(expr, x)), `unchecking ${GLAB[g]} hides blocks from another source`);
    const parent = g < 3 ? "fact" : g > 3 ? "fe" : null;
    if (parent) assert.ok(!boxes[parent].checked && boxes[parent].indeterminate, `${parent} isn't mixed with ${id} off`);
    assert.ok(!boxes.tc.checked && boxes.tc.indeterminate, `Traffic Counts isn't mixed with ${id} off`);
  });
  reset();
  boxes.fact.checked = false; treeChange(TC, TC[0].kids[0]);
  assert.ok(["fa", "fs", "fx"].every((id) => !boxes[id].checked) && boxes.fm.checked && boxes.fc.checked, "Actual counts doesn't toggle exactly its three sources");
  assert.ok(col.filter((x) => x.w < 3).every((x) => !shows(stFilter(), x)) && col.filter((x) => x.w >= 3).every((x) => shows(stFilter(), x)), "Actual counts off doesn't hide exactly the counted blocks");
  boxes.tc.checked = false; treeChange(TC, TC[0]);
  assert.ok(IDS.every((id) => !boxes[id].checked) && col.every((x) => !shows(stFilter(), x)), "Traffic Counts off doesn't hide every block");
  boxes.tc.checked = true; treeChange(TC, TC[0]);
  assert.ok(IDS.every((id) => boxes[id].checked) && ["tc", "fact", "fe"].every((id) => boxes[id].checked && !boxes[id].indeterminate), "Traffic Counts on doesn't restore every leaf");
  // Speed Hump Requests: the same parent, child and mixed states, and the request layer's filter follows its leaves.
  reset();
  boxes.rq1.checked = false; treeChange(RQ, RQ[0].kids[1]);
  assert.ok(!boxes.lreq.checked && boxes.lreq.indeterminate, "Speed Hump Requests isn't mixed with one status off");
  assert.deepEqual(T.reqFilter(), ["in", ["get", "s"], ["literal", [0, 2]]]);
  boxes.lreq.checked = false; treeChange(RQ, RQ[0]);
  assert.deepEqual(T.reqFilter(), ["in", ["get", "s"], ["literal", []]]);
  boxes.lreq.checked = true; treeChange(RQ, RQ[0]);
  assert.deepEqual(T.reqFilter(), ["in", ["get", "s"], ["literal", [0, 1, 2]]]);
  // The range filter is the key's slider: it draws the classes at and over its level, through the same layer filter,
  // and combines with Street type. The key is drawn with the page's own colours, boundary numbers and labels.
  reset();
  assert.deepEqual(boxes.kv.rendered && [boxes.kv.rendered.colors, boxes.kv.rendered.labels, boxes.kv.rendered.titles], [VCp, KEYL, VLp], "the key isn't drawn by seqKey with the map's classes");
  for (let k = 0; k < VCp.length; k++) {
    reset(); KEYO.level = k;
    const e = stFilter();
    assert.ok(col.every((x) => shows(e, x) === (x.c >= k)), `the slider at ${KEYL[k]} doesn't draw exactly the classes from there up`);
  }
  reset(); KEYO.level = 2; boxes.ft0.checked = false;
  { const e = stFilter(); assert.ok(col.every((x) => shows(e, x) === (x.c >= 2 && x.s !== 0)), "the range filter and Street type don't combine"); }
  reset();
  assert.match(html, /if \(KEYO\.level\) q\.set\("min", KEYL\[KEYO\.level\]\);/, "the range filter isn't kept in the URL as ?min=");
  assert.match(html, /KEYO\.level = Math\.max\(0, KEYL\.indexOf\(Q\.get\("min"\)\)\);/, "a shared ?min= link doesn't set the slider");
  // The Region selector (Bryan, 2026-12-13: "replace it with a 'Region' selector like the other maps"): All of SF, the
  // 11 Supervisor districts and the 41 neighborhoods, from the shared control; a pick scopes the panel's counts to the
  // region's blocks and goes in the URL. The old intro and source line above it are gone.
  for (const [name, t] of [["page.html", html], ["embed", emb0]]) {
    assert.match(t, /<p class="ss-lab" id="ss-area-lab">Region<\/p>/, `${name}: no Region selector`);
    const opts = [...t.matchAll(/class="ss-opt" id="[^"]+" data-value="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(opts[0], "all", `${name}: the first region isn't All of SF`);
    assert.equal(opts.filter((v) => /^district:\d+$/.test(v)).length, 11, `${name}: not 11 districts`);
    assert.equal(opts.filter((v) => v !== "all" && !/^district:/.test(v)).length, 41, `${name}: not 41 neighborhoods`);
    assert.ok(!opts.includes("draw"), `${name}: offers a drawn area, which this map can't do`);
    assert.ok(!/blocks have a count|id="fig"|id="src"/.test(t), `${name}: the old intro and source line are still there`);
    assert.match(t, /Data updated <span id="upd">/, `${name}: no Data updated line`);
  }
  T.setReg("district:7");
  assert.equal(T.regionValue(), "district:7");
  const inD7 = (i) => D.rg.d[i] === 7;
  const rc = T.regionCounts(), rc0 = (() => { T.setReg("all"); return T.regionCounts(); })();
  assert.deepEqual(rc.t, D.stypes.map((t, k) => feats.filter((x) => inD7(x.i) && x.s === k).length), "District 7's street type counts aren't its blocks'");
  assert.deepEqual(rc.g, [0, 1, 2, 3, 4, 5].map((g) => col.filter((x) => inD7(x.i) && x.g === g).length), "District 7's source counts aren't its blocks'");
  assert.deepEqual(rc.q, [0, 1, 2].map((s) => D.req.filter((r, k) => r[2] === s && D.rg.qd[k] === 7).length), "District 7's request counts aren't its requests'");
  assert.ok(rc.t[0] < rc0.t[0] / 4 && rc.t[0] > 100, "District 7's residential count isn't a part of the city's");
  T.setReg("Sunset/Parkside");
  assert.equal(T.regionCounts().t.reduce((a, b) => a + b, 0), feats.filter((x) => D.rg.h[x.i] === D.rg.hoods.indexOf("Sunset/Parkside")).length);
  T.setReg("all");
  assert.match(html, /if \(REG && REG\.d\) q\.set\("district", String\(REG\.d\)\); else if \(REG\) q\.set\("hood", D\.rg\.hoods\[REG\.h\]\.replace\(\/ \/g, "_"\)\);/, "the region isn't kept in the URL");
  // Info icons only on the section headers (Bryan, 2026-12-13: "Too noisy. Please only have an (i) on the headers"),
  // the shared component (site/src/info-icon.mjs): a button and a Web Awesome popover anchored to it, each holding
  // a line per item with a source link. No inline info rows.
  for (const [name, t] of [["page.html", html], ["embed", emb0]]) {
    const II = JSON.parse(t.match(/var II = (\{[\s\S]*?\});\s/)[1]);
    const all = t + II.tc.b + II.tc.p + II.lreq.b + II.lreq.p;
    const btns = [...all.matchAll(/<button type="button" class="ii" id="(ii-[a-z]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(btns, ["ii-key", "ii-lreq", "ii-tc", "ii-type"], `${name}: the (i) buttons are ${btns}`);
    for (const id of btns) {
      const pop = all.match(new RegExp(`<wa-popover for="${id}" class="ii-pop"[^>]*>([\\s\\S]*?)</wa-popover>`));
      assert.ok(pop && /<a href="https:\/\//.test(pop[1]), `${name}: ${id} has no popover with a source link`);
    }
    assert.ok(!/class="ib"|class="inf/.test(t), `${name}: inline info rows are still there`);
    assert.match(t, /webawesome@[\d.]+\/dist-cdn\/webawesome\.loader\.js/, `${name}: Web Awesome isn't loaded`);
  }
  console.log(`side-street traffic: trees fold (Actual counts, Our estimates folded), block model off by default, range key slider, Region selector, header (i) popovers`);
  console.log("side-street traffic: no dashed lines");

  // 4b. Bryan, 2026-12-12, on the Part 1 embed: "don't just show residential streets, we switched a long time ago to all
  //     streets", then "Add a filter to choose residential streets and other categories". Every street type is in the
  //     data and coloured in the embed (not grey), and unchecking one type's box hides exactly that type's coloured and
  //     grey blocks, nothing else. Every type's box is on by default and prints its block count.
  assert.equal(D.sc.length, D.p.length, "D.sc doesn't give every block a street type");
  // Bryan, 2026-12-12, on the second row: "Just say 'Through-route'".
  assert.deepEqual(D.stypes, ["Residential", "Through-route", "Collector", "Arterial or major street"]);
  assert.match(tf[1], /<input type="checkbox" id="ft' \+ k \+ '" checked>/, "a Street type box isn't on by default");
  assert.match(tf[1], /<span class="n" id="n-ft' \+ k \+ '"><\/span>/, "a Street type box has no count for counts() to fill");
  const embFeats = D.p.map((p, i) => { const t = blockStyle(p, true); return { c: t.k, g: t.g, s: D.sc[i] }; });
  for (let s = 0; s < D.stypes.length; s++) {
    const of = embFeats.filter((x) => x.s === s);
    assert.equal(of.length, D.nsc[s], `${D.stypes[s]}: D.nsc says ${D.nsc[s]} blocks, D.sc ${of.length}`);
    const col = of.filter((x) => x.c >= 0);
    assert.ok(of.length >= 150 && col.length >= 0.5 * of.length, `${D.stypes[s]}: only ${col.length} of ${of.length} blocks coloured in the embed`);
  }
  // Grey blocks follow the same street type filter; greyFilter is ["all", c < 0, c >= -2, ["in", s, ["literal", types]]].
  for (const id of IDS) boxes[id].checked = true;
  const greyShows = (expr, x) => x.c < 0 && x.c >= -2 && expr[3][2][1].includes(x.s);
  for (let s = 0; s < D.stypes.length; s++) {
    for (let k = 0; k < D.stypes.length; k++) boxes["ft" + k].checked = k !== s;
    const e = stFilter(), ge = greyFilter();
    assert.ok(embFeats.every((x) => x.s !== s || (!shows(e, x) && !greyShows(ge, x))), `unchecking ${D.stypes[s]} leaves some of its blocks drawn`);
    assert.ok(embFeats.filter((x) => x.s !== s && x.c >= 0).every((x) => shows(e, x)), `unchecking ${D.stypes[s]} hides coloured blocks of another type`);
    assert.ok(embFeats.filter((x) => x.s !== s && x.c < 0 && x.c >= -2).every((x) => greyShows(ge, x)), `unchecking ${D.stypes[s]} hides grey blocks of another type`);
  }
  for (let k = 0; k < D.stypes.length; k++) boxes["ft" + k].checked = true;
  assert.match(html, /map\.setFilter\("st-grey", greyFilter\(\)\);/, "layers() doesn't apply the Street type filter to the grey blocks");
  console.log(`side-street traffic: every street type coloured in the embed (${D.nsc.join(", ")} blocks); the Street type filter hides each type and nothing else`);

  // 4c. Bryan, 2026-12-12: "Our estimates should have the same line width and coloring". The coloured layer's colour,
  //     width and order read the block's class c and nothing else, so an estimated block and a counted block with the
  //     same figure class draw identically: evaluate the page's own paint expressions for one of each.
  {
    const lay = html.match(/map\.addLayer\(\{ id: "st", type: "line", source: "st", filter: stFilter\(\), layout: (\{[^\n]*\}),\n\s*paint: (\{[\s\S]*?\}) \}, b\);/);
    assert.ok(lay, "can't find the coloured street layer");
    const k = ["get", "c"];
    const layout = new Function("k", "return " + lay[1])(k), paint = new Function("k", "VC", "return " + lay[2])(k, VC);
    const gets = JSON.stringify([layout, paint]).match(/\["get","[^"]+"\]/g);
    assert.ok(gets.every((g) => g === '["get","c"]'), `the street layer's style reads more than the class: ${[...new Set(gets)]}`);
    const ev = (e, props, zoom) => {
      if (!Array.isArray(e)) return e;
      if (e[0] === "get") return props[e[1]];
      if (e[0] === "zoom") return zoom;
      if (e[0] === "match") { const v = ev(e[1], props, zoom); for (let j = 2; j < e.length - 1; j += 2) if (e[j] === v) return ev(e[j + 1], props, zoom); return ev(e[e.length - 1], props, zoom); }
      if (e[0] === "interpolate") { const z = ev(e[2], props, zoom); const st = []; for (let j = 3; j < e.length; j += 2) st.push([e[j], ev(e[j + 1], props, zoom)]); if (z <= st[0][0]) return st[0][1]; for (let j = 1; j < st.length; j++) if (z <= st[j][0]) return st[j - 1][1] + (st[j][1] - st[j - 1][1]) * (z - st[j - 1][0]) / (st[j][0] - st[j - 1][0]); return st[st.length - 1][1]; }
      throw new Error("unhandled expression " + e[0]);
    };
    let pairs = 0;
    for (let c = 0; c < VC.length; c++) {
      const counted = feats.findIndex((x) => x.c === c && x.kind === 0), est = feats.findIndex((x) => x.c === c && (x.kind === 4 || x.kind === 2));
      if (counted < 0 || est < 0) continue;
      pairs++;
      for (const z of [11, 12.5, 14, 16, 17]) {
        const a = { c: feats[counted].c, g: feats[counted].g }, b = { c: feats[est].c, g: feats[est].g };
        assert.equal(ev(paint["line-color"], a, z), ev(paint["line-color"], b, z), `class ${c}: an estimate's colour differs from a count's`);
        assert.equal(ev(paint["line-width"], a, z), ev(paint["line-width"], b, z), `class ${c}: an estimate's width differs from a count's at zoom ${z}`);
        assert.equal(ev(paint["line-color"], a, z), VC[c], `class ${c}: colour isn't the ramp's step`);
      }
      assert.equal(ev(layout["line-sort-key"], { c: feats[counted].c }), ev(layout["line-sort-key"], { c: feats[est].c }));
    }
    assert.ok(pairs >= 3, `only ${pairs} classes have both a counted and an estimated block to compare`);
    assert.ok(!/line-opacity/.test(lay[2]), "the street layer has an opacity, so a class could draw paler");
    console.log(`side-street traffic: estimated and counted blocks draw at the same colour and width in ${pairs} classes`);
  }
}

// 6. Bryan, 2026-12-09: "Can you represent sources in the dataset and link each count to a source? And make the sources
//    make sense in plain English. 'Carried' makes no sense". Then: "Too much explanatory text". Every block with a figure
//    points at a source record with a link, its card's source line is one short sentence with that link, and no card
//    says "carried".
{
  const T0 = JSON.parse(fs.readFileSync(path.join(DIR, "..", "..", "..", "data", "extract", "residential-traffic", "blocks.json"), "utf8"));
  const sl = html.match(/\/\/ BEGIN sourceLine[^\n]*\n([\s\S]*?)\n\s*\/\/ END sourceLine/);
  assert.ok(sl, "page.html has no sourceLine block");
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const n0 = (v) => Math.round(v).toLocaleString("en-US");
  const sourceLine = new Function("D", "esc", "n0", "embed", sl[1] + "\nreturn sourceLine;")(D, esc, n0, false);
  assert.ok(!/carried/i.test(sl[1].replace(/\/\/.*$/gm, "")), "the card's source wording still says carried");
  const seen = {};
  D.p.forEach((p, i) => {
    if (![0, 1, 2, 4].includes(p[2])) return;
    if (p[2] !== 4) {
      const r = D.src[D.ps[i]];
      assert.ok(r && (/^https:\/\//.test(r.u || (D.src[r.c] || {}).u) || (r.t === "champ" && /^\d+_\d+$/.test(r.l))), `block ${i} (kind ${p[2]}) has no linked source record`);
    }
    const line = sourceLine(p, i);
    assert.match(line, /<a href="[^"]+"/, `block ${i}: source line has no link: ${line}`);
    assert.ok(!/carried/i.test(line), `block ${i}: source line says carried: ${line}`);
    const words = line.replace(/<[^>]+>/g, "").split(/\s+/).length;
    assert.ok(words <= 16, `block ${i}: source line is ${words} words, over 16: ${line}`);
    const t = p[2] === 4 ? "ours" : D.src[D.ps[i]].t;
    seen[t] = (seen[t] || 0) + 1;
  });
  for (const t of ["sfmta", "slow", "telraam", "champ", "along", "ours"]) assert.ok(seen[t] > 0, `no block's source is ${t}`);

  // Fable review of 16040536, 2026-12-09. The card's figure is the comfort map's rush hour, shaped by time of day, so
  // it never matches the count's own peak hour: every figure reads "About" and a count's line "Based on" the count.
  // Each card has one source line (the block model's card had two). The SF-CHAMP link opens the block's own link
  // record, not the API root. The block model's About link works from the embed too.
  assert.equal((html.match(/'<div class="srcl">' \+ sourceLine\(p, i\)/g) || []).length, 1, "blockHtml doesn't print exactly one source line per card");
  assert.ok(!/\(p\[2\] === 0 \? "" : "About "\)/.test(html), "a counted block's figure doesn't start with About");
  D.p.forEach((p, i) => {
    if (![0, 1].includes(p[2]) || !D.src[D.ps[i]]) return;
    const r = D.src[D.ps[i]], line = sourceLine(p, i);
    if (r.t !== "along") assert.match(line, /^Based on /, `block ${i}: a ${r.t} figure's line doesn't read "Based on": ${line}`);
    if (r.t === "champ") assert.match(line, /href="https:\/\/api\.sfcta\.org\/api\/hwynet_weekday\?a=eq\.\d+&amp;b=eq\.\d+/, `block ${i}: SF-CHAMP line doesn't link its link record: ${line}`);
  });
  const ours = D.p.findIndex((p) => p[2] === 4);
  assert.match(new Function("D", "esc", "n0", "embed", sl[1] + "\nreturn sourceLine;")(D, esc, n0, true)(D.p[ours], ours), /href="https:\/\/sf-works\.org\/transportation\/side-street-traffic\/about\/"/, "the embed's block-model line links a relative About");
  // An SFMTA count's dates are the dates its rows carry in the linked file (Elizabeth St, Castro to Diamond: February
  // 2020 as filed, which count_years() reads as 2021 for the computation).
  const eliz = T0.blocks.find((b) => b.street === "ELIZABETH ST" && b.from === "CASTRO ST" && b.to === "DIAMOND ST");
  assert.ok(eliz && eliz.source.dates.every((d) => d.startsWith("2020-02")), `Elizabeth St, Castro to Diamond, cites ${eliz && eliz.source.dates} rather than its filed February 2020`);
  assert.ok(!/carried/i.test(html.match(/<dialog id="about">([\s\S]*?)<\/dialog>/)[1]), "About still says carried");
  // The Street Safety map's traffic card reads the same figures and names the same source plainly.
  const sm = fs.readFileSync(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "src", "safety-map", "map.js"), "utf8");
  assert.ok(!/["']Carried along/.test(sm), "the Street Safety map's traffic card still says Carried along");
  // The upstream dataset: every block with a figure in hin-cut-through.py's blocks.json carries its source record.
  const T = T0;
  const bad = T.blocks.filter((b) => ["measured", "modelled", "carried", "estimated"].includes(b.kind) &&
    !((b.source || {}).url || ((b.source || {}).count || (b.source || {}).main_source || {}).url));
  assert.equal(bad.length, 0, `${bad.length} blocks in blocks.json have a figure but no linked source record`);
  console.log(`side-street traffic: every block's source line links its source (${JSON.stringify(seen)})`);

  // The same wording everywhere else a traffic figure is shown: no site page, page script, embed or published data file
  // says a figure was "carried" along or from a count (Street Safety's About, How Residents Travel's prose and block
  // cards, the Part 1 injuries embed). Comments are skipped, and so are other meanings ("the feed carried", "the pace
  // carried forward"): the pattern is "carried along", "carried from" or "count carried". The comfort map's tiles are
  // left out until its next rebuild; comfort-map.py already writes the plain wording.
  const SITE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const CARRIED = /\bcarried\s+(?:along|from)\b|\bcount\s+carried\b/i;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return p.endsWith(path.join("comfort-map", "tiles")) ? [] : walk(p);
    return /\.(mjs|js|html|json|md)$/.test(e.name) ? [p] : [];
  });
  const hits = [];
  for (const f of ["src", "content", "data"].flatMap((d) => walk(path.join(SITE, d)))) {
    let t = fs.readFileSync(f, "utf8");
    if (/\.m?js$/.test(f)) t = t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
    const m = CARRIED.exec(t);
    if (m) hits.push(`${path.relative(SITE, f)}: ...${t.slice(Math.max(0, m.index - 60), m.index + 50)}...`);
  }
  assert.equal(hits.length, 0, `traffic figures still described as carried:\n${hits.join("\n")}`);
  console.log("side-street traffic: no site page or embed describes a traffic figure as carried");
}

// 5. The panel has no headline figure now (Bryan, 2026-12-13: "Drop all of the stuff above here and replace it with a
// 'Region' selector"); its counts follow the region (section 4). The totals the story and About print are meta.json's.
{
  assert.ok(!/legendV|legendCounts|D\.fig\.over/.test(html), "the page still draws the old headline");
  const byValue = D.p.filter((p) => typeof p[8] !== "number" && p[0] >= 0 && p[2] !== 4 && p[1] > D.thr).length;
  assert.equal(D.thr, 120);
  assert.equal(byValue, D.fig.over, `residential blocks over 120 an hour (${byValue}) aren't meta's ${D.fig.over}`);
}

// 5b. Bryan, 2026-12-13: residential streets carry local traffic plus Muni ("Muni typically adds less than 0.2 cars a
//     minute...it's not significant"). A class 5 block with a Muni line that SF-CHAMP doesn't code as a main road is
//     Residential: its street type is 0, it's drawn on the residential layer (p[0], no p[8]), and it counts toward the
//     headline. Only the main-street layer (hin-cut-through.py road main) makes a Through-route.
{
  const ROOTD = path.join(DIR, "..", "..", "..");
  const S = JSON.parse(fs.readFileSync(path.join(ROOTD, "site", "data", "street-roles", "streets.json"), "utf8")).blocks;
  const L = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(ROOTD, "data", "extract", "residential-traffic", "blocks.json"), "utf8")).blocks.map((b) => [b.cnn, b]));
  const mainTag = (i) => (L[S.cnn[i]] || {}).road === "main";
  const shown = [];
  for (let i = 0; i < S.cnn.length; i++) {
    const c = S.cls[i], counted = (L[S.cnn[i]] || {}).kind === "measured";
    if (c === 5 || counted || [2, 3, 4].includes(c)) shown.push(i);
  }
  shown.sort((a, b) => (S.cnn[a] < S.cnn[b] ? -1 : S.cnn[a] > S.cnn[b] ? 1 : a - b));
  assert.equal(shown.length, D.p.length, "can't line streets.json up with data.json's blocks");
  const muniOnly = shown.map((i, k) => [i, k]).filter(([i]) => S.cls[i] === 5 && S.muni[i] && !mainTag(i));
  assert.ok(muniOnly.length >= 1000, `only ${muniOnly.length} Muni-only residential blocks`);
  for (const [i, k] of muniOnly) {
    assert.equal(D.sc[k], 0, `${S.name[i]} (cnn ${S.cnn[i]}) has a Muni line and no main-road coding, but its street type is ${D.stypes[D.sc[k]]}`);
    assert.ok(typeof D.p[k][8] !== "number", `${S.name[i]} (cnn ${S.cnn[i]}) is drawn as a main street`);
  }
  const busy = muniOnly.filter(([, k]) => D.p[k][0] >= 0 && D.p[k][2] !== 4 && D.p[k][1] > D.thr).length;
  assert.ok(busy > 0, "no Muni-only residential block counts toward the headline");
  for (const [i, k] of shown.map((i, k) => [i, k]).filter(([i]) => S.cls[i] === 5 && mainTag(i))) assert.equal(D.sc[k], 1, `${S.name[i]}: on the main-street layer but not a Through-route`);
  console.log(`side-street traffic: ${muniOnly.length} Muni-only blocks are Residential, ${busy} of them over 2 a minute`);
}

// 6. The embed tells the doc its own height (Bryan, 2026-12-09: "White block is too long"). scrollHeight is never less
// than the frame's height, so a frame sized from it can only grow and leaves white space below the map.
{
  const SITE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  for (const f of ["data/side-street-traffic/page.html", "data/embeds/side-street-traffic.html"]) {
    const t = fs.readFileSync(path.resolve(SITE, f), "utf8");
    const post = t.match(/function post\(\) \{[\s\S]*?sfworks:height/);
    assert.ok(post, `${f} doesn't post its height`);
    assert.doesNotMatch(post[0].replace(/\/\/.*$/gm, ""), /scrollHeight/, `${f} sizes its frame from scrollHeight, so the frame never shrinks`);
  }
  console.log("side-street traffic: the embed's frame is sized from the map's own height");
}

// 7. The request rows sit right under their own layer, above the next one (Bryan, 2026-12-10, on the layers list).
{
  const SITE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  for (const f of ["data/side-street-traffic/page.html", "data/embeds/side-street-traffic.html", "../tools/street-safety/side-street-traffic.py"]) {
    // The requests' tree (#treq, built by treeHtml with its three statuses under it) comes right before People hurt.
    const t = fs.readFileSync(path.resolve(SITE, f), "utf8"), at = ['id="treq"', 'id="linj"'].map((x) => t.indexOf(x));
    assert.ok(at[0] > 0 && at[0] < at[1] && !/id="kr"/.test(t), `${f}: the Speed Hump Requests tree isn't right above People hurt (${at})`);
  }
  console.log("side-street traffic: the request rows sit under Speed hump requests");
}
