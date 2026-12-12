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
  assert.ok(/<details class="acc" id="acc-legend" open><summary>Legend<\/summary>[\s\S]*id="kv"[\s\S]*<\/details>\s*<details class="acc" id="acc-layers" open><summary>Layers<\/summary>[\s\S]*id="lreq"[\s\S]*<\/details>/.test(emb), "the legend and layers are accordions");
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

const legend = html.match(/<h2 id="kvt">([^<]*)<\/h2>/);
assert.ok(legend, "no legend title (h2#kvt)");
assert.match(legend[1], /all streets/i, `legend title "${legend[1]}" doesn't cover all streets`);
assert.ok(!/id="vcnt"/.test(html), "the All counted switch is still on the page");

console.log(`side-street traffic: ${coloured.length} of ${main.length} main-street blocks coloured`);

// 4. Bryan, 2026-12-09: "The styles make the map hard to read. Instead don't use dots and give me a range filter to
//    choose which counts to include. Actuals, SF-CHaMp model, our estimates". So no line is dashed, and a Show filter
//    with three boxes, all on by default, hides each group: actual counts (p[2] 0), SF-CHAMP (1), our estimates (2, a
//    count further along the street; 4, our block model).
{
  assert.ok(!/line-dasharray/.test(html), "a map layer is still dashed");
  assert.ok(!/class="sw dash"|\.sw\.dash/.test(html), "the legend still has a dashed swatch");
  for (const [id, label] of [["fa", "Actual counts"], ["fm", "SF-CHAMP model"], ["fe", "Our estimates"]])
    assert.match(html, new RegExp(`<input type="checkbox" id="${id}" checked>${label}</label>`), `no "${label}" box (#${id}), on by default`);
  const f = html.match(/\/\/ BEGIN showFilter[^\n]*\n([\s\S]*?)\n\s*\/\/ END showFilter/);
  assert.ok(f, "page.html has no showFilter block");
  const boxes = { fa: { checked: true }, fm: { checked: true }, fe: { checked: true } };
  const $ = (sel) => boxes[sel.slice(1)];
  const { stFilter, GKEY } = new Function("$", "embed", "Q", f[1] + "\nreturn { stFilter, GKEY };")($, false, new URLSearchParams(""));
  assert.deepEqual(GKEY, ["actual", "champ", "ours"]);
  // The filter is a MapLibre expression of this one shape: ["all", [">=", c, 0], ["in", g, ["literal", groups]]].
  const shows = (expr, props) => expr[1][2] <= props.c && expr[2][2][1].includes(props.g);
  const feats = D.p.map((p) => { const t = blockStyle(p, false); return { c: t.k, g: t.g, kind: p[2] }; });
  const GROUP = { 0: 0, 1: 1, 2: 2, 4: 2 };
  for (const [id, g] of [["fa", 0], ["fm", 1], ["fe", 2]]) {
    for (const b of Object.values(boxes)) b.checked = true;
    boxes[id].checked = false;
    const expr = stFilter();
    const kinds = Object.keys(GROUP).filter((k) => GROUP[k] === g).map(Number);
    const hit = feats.filter((x) => x.c >= 0 && kinds.includes(x.kind));
    assert.ok(hit.length > 0, `no coloured block in group ${g}`);
    assert.ok(hit.every((x) => !shows(expr, x)), `unchecking #${id} leaves some of its blocks drawn`);
    const rest = feats.filter((x) => x.c >= 0 && GROUP[x.kind] !== undefined && GROUP[x.kind] !== g);
    assert.ok(rest.every((x) => shows(expr, x)), `unchecking #${id} hides blocks of another group`);
  }
  console.log("side-street traffic: no dashed lines; the Show filter hides each of its three groups and nothing else");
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

// 5. With no "modelled" key row (2026-12-09), a colour's row counts every block drawn in it except our
// block model's (p[2] 4, never in the totals), so in the embed's residential view the rows over 2 a minute add up to
// the headline's blocks over 2 a minute. The headline and rows follow the Show filter (Fable review of 16040536):
// layers() redraws them, and with a group off they drop that group's blocks.
{
  const lc = html.match(/\/\/ BEGIN legendCounts[^\n]*\n([\s\S]*?)\n\s*\/\/ END legendCounts/);
  assert.ok(lc, "page.html has no legendCounts block");
  assert.match(html, /map\.setFilter\("st", stFilter\(\)\);\s*legendV\(\);/, "layers() doesn't redraw the headline and key when the Show filter changes");
  const counts = (embed, groups) => new Function("ST", "D", "blockStyle", lc[1] + "\nreturn legendCounts;")(D.p.map((p) => blockStyle(p, embed)), D, blockStyle)(groups);
  const all = counts(true, [0, 1, 2]);
  assert.equal(all.over, D.fig.over, `with every group shown the headline (${all.over}) isn't D.fig.over (${D.fig.over})`);
  assert.equal(all.cnt[2] + all.cnt[3] + all.cnt[4], D.fig.over, `the key rows over 2 a minute (${all.cnt.slice(2)}) don't add up to the headline's ${D.fig.over}`);
  for (const g of [0, 1, 2]) {
    const L = counts(true, [0, 1, 2].filter((x) => x !== g));
    assert.ok(L.over < all.over, `turning off group ${g} doesn't lower the headline`);
    assert.equal(L.cnt[2] + L.cnt[3] + L.cnt[4], L.over, `with group ${g} off the key rows over 2 a minute don't add up to the headline`);
  }
  console.log(`side-street traffic: key rows over 2 a minute add up to the headline's ${D.fig.over}, and both follow the Show filter`);
}

// 6. The embed tells the doc its own height (Bryan, 2026-12-09: "White block is too long"). scrollHeight is never less
// than the frame's height, so a frame sized from it can only grow and leaves white space below the map.
{
  const SITE = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  for (const f of ["data/side-street-traffic/page.html", "data/embeds/side-street-traffic.html"]) {
    const t = fs.readFileSync(path.join(SITE, f), "utf8");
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
    const t = fs.readFileSync(path.join(SITE, f), "utf8"), at = ['id="lreq"', 'id="kr"', 'id="linj"'].map((x) => t.indexOf(x));
    assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], `${f}: Built, Accepted and Not yet reviewed aren't right under Speed hump requests (${at})`);
  }
  console.log("side-street traffic: the request rows sit under Speed hump requests");
}
