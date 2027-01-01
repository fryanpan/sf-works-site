// The Street Roles map's official maps (tools/street-roles/official-sources.py): the page opens on our own roles, each
// official map is drawn alone until Compare with ours is on, and the comparison follows the roles on screen.
//
// The miles below are from a separate comparison of the five sources with the roles the rules alone give, before any
// stretch was set by hand (streets.json rulings' `was`), so this checked the page's sums against figures it didn't make. They were
// summed again, up to 1.0 mile lower, when lib/divided_streets.py began to catch both sides of Alemany, 13th St and
// O'Shaughnessy, and moved by the lengths of the eight blocks beside park roads (0.36 mile on Fulton, 0.21 on Frederick and
// Moraga) when those became through streets. Caltrans' miles also count the eight South Van Ness blocks its US 101 line runs on.
//
// Run: node tests/street-roles-official-test.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../scripts/lib/repo.mjs";
import { model, OFFICIAL, OFFICIAL_FILE } from "../src/street-roles.mjs";
import * as SR from "../src/street-roles.mjs";
import { residentCounter, residentLevel } from "../src/street-roles-residents.mjs";
const { DATA_UPDATED, OFFICIAL_READ, SUMMARY, mapDate, CLOSED, MET, WAY } = SR;
import * as about from "../src/pages/transportation-street-roles-about.mjs";
import * as tool from "../src/pages/transportation-street-roles.mjs";

const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
const S = read("site/data/street-roles/streets.json"), O = read(OFFICIAL_FILE), M = model(), B = S.blocks;
const now = B.role.map((r) => S.roles[r]), rules = now.slice();
for (const r of S.rulings) r.blocks.forEach((b, i) => { rules[b] = S.roles[r.was[i][0]]; });

assert.equal(S.half.length, B.cnn.length, "a half or whole for each block");
const WANT = { map6: [107.5, 43.1, 66.9], pw: [173.6, 59.0, 0.8], datasf: [108.6, 28.3, 65.8], caltrans: [143.5, 84.5, 30.9], bsp: [108.7, 46.7, 65.7] };
assert.deepEqual(OFFICIAL.map((o) => o.id), Object.keys(WANT));
for (const [id, want] of Object.entries(WANT)) {
  const r = M.official(S, O, id, (i) => rules[i]);
  want.forEach((w, k) => assert.ok(Math.abs(r.ofMiles[k + 1] - w) < 0.1, `${id} class ${k + 1}: ${r.ofMiles[k + 1].toFixed(2)} miles, want ${w}`));
  // the map alone and the comparison are the same streets
  assert.ok(Math.abs(r.ownMiles[1] + r.ownMiles[2] - r.ofMiles[1] - r.ofMiles[2]) < 1e-6, id);
}

// It follows the roles: a stretch made through moves from "only on theirs" to "through on both", and nothing else moves.
const oak = S.rulings.find((r) => r.id === "oak").blocks;
const a = M.official(S, O, "map6", (i) => rules[i]), b = M.official(S, O, "map6", (i) => (oak.includes(i) ? "through" : rules[i]));
assert.ok(oak.every((i) => a.of[i] === 2 && b.of[i] === 1), "Oak: only on Map 6, then through on both");
assert.equal(a.of.filter((c, i) => c !== b.of[i]).length, oak.length);
assert.deepEqual(a.own, b.own, "Map 6 itself doesn't move");

// The page opens on our map with the switch off, and says how old each source is.
const html = await tool.render();
assert.match(html, /<wa-select[^>]*value="ours"[^>]*data-map/);
assert.match(html, /<wa-switch(?![^>]*checked)[^>]*data-cmp[^>]*>Compare with ours</);
for (const o of OFFICIAL) assert.ok(html.includes(`<wa-option value="${o.id}">${o.name}</wa-option>`) && html.includes(`>${o.name}</a>: ${o.when}`), `${o.name} and ${o.when} on the page`);
// Each map has one name, which says whose it is, in the list, the title, the (i), the cards, About and the sources.
assert.deepEqual(OFFICIAL.map((o) => o.name), ["SF Planning Map 6", "Public Works Classes", "Public Works Arterials", "Caltrans Classes", "SFMTA Better Streets"]);
for (const o of OFFICIAL) assert.ok(SR.SOURCES.some((s) => s.label.includes(o.name)), `${o.name} is in the sources`);
// The date the title shows for each map, in the words the (i) and About give.
assert.deepEqual(OFFICIAL.map(mapDate), ["Map from 1995", "Map read November 25, 2026", "Map from October 2023", "Map from July 2024", "Map from 2013"]);
const aboutText = await about.render();
for (const o of OFFICIAL) { const d = mapDate(o).replace(/^Map (from )?/, ""); assert.ok(o.when.includes(d) && aboutText.includes(`>${o.name}</a> (${o.when})`), `${o.name}: ${d}`); }
assert.ok(tool.pages().some((p) => p.path.endsWith("/official-sources.json")), "the page's data file is served");

// The page knows every block the build reads as closed to cars, so its card offers no change.
const shut = read("tools/street-roles/car-free.json").blocks;
assert.deepEqual(Object.keys(CLOSED).sort(), shut.map((b) => b.cnn).sort());
B.why.forEach((w, i) => { if (w === "carfree") assert.equal(CLOSED[B.cnn[i]], 1, B.cnn[i]); });
assert.ok(shut.every((b) => B.cnn.includes(b.cnn) && now[B.cnn.indexOf(b.cnn)] !== "through"), "none is a through street");
// Where one side of a street is closed and the other open, both sides have a direction, and it's the one the City's notice
// gives: Market is closed "westbound Steuart Street to Van Ness Avenue" and, eastbound, only from 10th to Main.
assert.ok(WAY, "the page knows which way each side runs");
const mixed = [];
for (const c of Object.keys(CLOSED)) for (let k = 1; k < 10; k++) {
  const o = c.slice(0, -3) + { 1: 2, 2: 1 }[c.at(-3)] + "0" + k, i = B.cnn.indexOf(o);
  if (i >= 0 && !CLOSED[o] && B.name[i] === B.name[B.cnn.indexOf(c)]) mixed.push([c, o]);
}
assert.deepEqual([...new Set(mixed.flat())].sort(), Object.keys(WAY).sort(), "each street closed on one side only is in one-side-closed.json");
for (const [c, o] of mixed) assert.deepEqual([WAY[c], WAY[o]], ["westbound", "eastbound"], `${c} and ${o}`);
// A closed block the plan calls built says so: JFK, MLK and Twin Peaks meet the plan, Market doesn't.
for (const c of ["7531000", "11996000", "12768000"]) assert.equal(MET[c], 1, c);
assert.ok(!MET["8748101"]);
assert.ok(html.includes('"closed":{') && html.includes('"6436201":1'), "and the page carries the list");

// Every button, option, switch and hint is five words or fewer, and the network has one name.
const labels = [...html.matchAll(/<(?:button|wa-button(?!-)|wa-option|wa-switch|p data-edits)\b[^>]*>([^<]+)</g)].map((m) => m[1].trim()).filter(Boolean)
  .concat([...html.matchAll(/"(Tap a [^"]+|Compare with [^"]+)"/g)].map((m) => m[1]));
assert.ok(labels.length > 12 && labels.includes("Tap a colored street") && labels.includes("Compare with ours to edit"), labels.join(" | "));
labels.push(...[...html.matchAll(/<p class="sr-q">([^<\u2060]+)/g)].map((m) => m[1].trim()));
assert.ok(labels.includes("Commutes with low-stress biking") && labels.includes("Residents comfortable reaching daily places"), "the two headings");
// and every heading, tab, key entry, card button, summary and the few words beside a figure
labels.push(...[...html.matchAll(/<(?:h2|summary|th|span class="when"|p class="sr-note" data-small)(?=[ =>])[^>]*>(?:<span>)?([^<\u2060]+)/g)].map((m) => m[1].trim()), ...SR.STRESS_BANDS.map((b) => b[1].replace(/ \(.*/, "")), "Zoom in, tap a street", "With your changes", "How bikeable with your changes", "Rerouted cars aren't counted", "Changed by you", "Your changes, not included", "Market Street's rating is uncertain", "Through on both", "Only on theirs", "Only on ours");
assert.ok(labels.includes("Small changes don't show") && html.split("mall changes don't show").length === 2 && html.includes("Your changes, not included") && html.includes("<span>Market Street's rating is uncertain</span>"), "the words beside the figures");
for (const l of labels) assert.ok(l.split(/\s+/).length <= 5, `"${l}" is over five words`);
assert.ok(!/with (this|the) network/i.test(html.replace(/^ *\/\/.*$/gm, "")), "the network is always our network");

// No date on the page is newer than its Data updated line, and Public Works' streets carry the day they were read.
const long = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const reads = [SUMMARY.data_read, OFFICIAL_READ, ...SR.SOURCES.map((x) => x.read).filter(Boolean)].sort();
assert.equal(DATA_UPDATED, reads.at(-1), "Data updated is the newest date any source on the page was read");
assert.ok(html.includes(`Data updated ${long(reads.at(-1))}`) && reads.every((d) => /^\d{4}-\d\d-\d\d$/.test(d)), "and the page prints it");
const readAt = OFFICIAL.map((o) => /read (\w+ \d+, \d{4})/.exec(o.when)?.[1]).filter(Boolean);
assert.equal(readAt.length, 1, "Public Works' read date");
assert.ok(Date.parse(readAt[0]) <= Date.parse(long(DATA_UPDATED)));

// About gives the hand-set miles summed from the blocks' own lengths, and a table row for every stretch.
const say = (await about.render()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const set = { through: 0, local: 0 };
for (const r of S.rulings) for (const b of r.blocks) set[now[b]] += B.ft[b] / (S.half[b] === "1" ? 2 : 1) / 5280;
for (const role of ["through", "local"]) {
  assert.ok(Math.abs(set[role] - SUMMARY.set_by_hand_miles[role]) < 0.006, `${role}: ${set[role]} against ${SUMMARY.set_by_hand_miles[role]}`);
}
assert.ok(say.includes(`We set ${Math.round(set.through)} of the`) && say.includes(`${Math.round(set.local)} miles we set by hand`), "About's hand-set miles");
// One rule for miles: About's through miles are the key's, through on both plus only on ours, whichever map it's set against.
const cmp = M.official(S, O, "map6", (i) => now[i]), keyMi = cmp.ofMiles[1] + cmp.ofMiles[3];
const aboutMi = +/That's ([\d,]+) miles on \d+ streets/.exec(say)?.[1].replace(",", "");
assert.equal(aboutMi, Math.round(keyMi), `About gives ${aboutMi} through miles, the key ${keyMi.toFixed(1)}`);
assert.match(say, /can't change the role of a street closed to private cars/);
for (const w of ["Upper Great Highway", "Golden Gate Park", "JFK Promenade", "MLK Drive", "Twin Peaks Boulevard", "Bernal Heights Boulevard", "Buchanan Street Mall", "Jack Kerouac Alley", "Market Street"]) {
  assert.ok(/You also can't change the role[^]*?which direction it means/.exec(say)?.[0].includes(w), `About's closed streets include ${w}`);
}
assert.match(say, /We round each figure, so the parts may not add up to the total/);
// One date style on the map and on About: December 25, 2026.
for (const [k, t] of [["map", html], ["About", await about.render()]]) assert.ok(/Data updated [A-Z][a-z]+ \d+, \d{4}/.test(t) && !/\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}/.test(t), `${k}: one date style`);
assert.equal(say.match(/miles count once/g)?.length, 1, "About states the rule once");
assert.ok(!/verify\]|\[secondary/.test(say), "no working tag on the public page");
assert.match(say, /diverters, barriers such as/); assert.match(say, /North Star network, the bike routes the City aims to build/);
assert.match(S.rules.brp, /bike routes/); for (const r of S.rulings) if (/iverters/.test(S.rules["set-" + r.id])) assert.match(S.rules["set-" + r.id], /barriers that make cars turn/);

// The commute counts are two figures, each with its range, and no percent.
const figs = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ""), num = (x) => +x.replace(/,/g, "");
assert.match(figs, /of about 220,000 inside SF/); assert.match(figs, /We count commutes of half a mile to 6\.8 miles\./);   // jobs, not people, and most of them
for (const [k, t] of [["map", html], ["About", await about.render()]]) assert.ok(!/SF residents with a (short )?commute|short commute|where (SF )?residents work/i.test(t), `${k}: commutes aren't people, and aren't called short`);
const Y = JSON.parse(fs.readFileSync(path.join(ROOT, "out/street-roles/summary.json"), "utf8"));
const k = (n) => { const p = 10 ** (String(Math.round(n)).length - 2); return (Math.round(n / p) * p).toLocaleString("en-US"); };
assert.ok(say.includes(`${k(Y.commuters_in_window)} commutes, ${Math.round(100 * Y.commuters_in_window / Y.sf_to_sf_jobs)}% of the jobs SF residents hold in SF`), "About says what share of the jobs count");
assert.ok(say.includes(`about ${k(Y.no_route)}, to or from Treasure Island, with no route on city streets`), "and the commutes with no route");
assert.ok(say.includes(`leave out about ${k(Y.left_out.under_half_mile)} commutes under half a mile`) && say.includes(`${k(Y.left_out.inside_one_block_group)} inside one block group`), "and what it leaves out");
assert.ok(say.includes(`That covers ${Y.stressful_crossings} blocks`), "and the crossings");
// A trip can use any corner around its block, as in the 2012 report, so few fail at the door.
const C = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/street-roles/commutes.json"), "utf8")), many = C.ends.work.filter((e) => e.length > 2).length;
assert.ok(many > 0.8 * C.bg.length, `${many} of ${C.bg.length} work ends have three corners or more`);
{
  // One stressful street, 1 to 2, with a calm way round from the block's other corner, 0: connected, though corner 1 is not.
  const S = { nodes: 4, blocks: { cnn: [0, 1, 2], a: [0, 1, 0], b: [3, 3, 1], ft: [4000, 4000, 300] } }, stress = [1, 4, 4];
  const trips = (home) => ({ crossings: [], ends: { home: [home, []], work: [[], [[3, 100]]] }, pairs: [[[1, 10, 4200]], []] });
  assert.deepEqual(M.connected(S, trips([[1, 100]]), (i) => stress[i]), [0, 10], "stuck at its one corner");
  const calm = trips([[0, 150]]);
  calm.crossings = [[0, 4]]; assert.deepEqual(M.connected(S, calm, (i) => stress[i]), [0, 10], "a stressful crossing breaks the route");
  calm.crossings = []; calm.pairs[0][0][2] = null; assert.deepEqual(M.connected(S, calm, (i) => stress[i]), [0, 10], "no route counts, as not connected");
  assert.deepEqual(M.connected(S, trips([[1, 100], [0, 150]]), (i) => stress[i]), [10, 10], "out by the other");
}
// The commute count can't fall when a street goes local, since no traffic moves to nearby streets: the card and About say
// so. It holds block by block against every role a reader could change from, a Slow Street made through included.
{
  const X = SR.SLOW_INDEX, cap = fs.readFileSync(path.join(ROOT, "site/src/pages/transportation-street-roles.mjs"), "utf8");
  B.cnn.forEach((c, i) => { for (const r of ["through", "bike", now[i]]) assert.ok(M.edited(S, X, { [c]: "local" }, i) <= Math.max(2, M.edited(S, X, { [c]: r }, i)), `${c}: local against ${r}`); });
  assert.equal((html.match(/Rerouted cars aren't counted|Cars moved to nearby streets aren't counted/g) || []).length, 1, "said once, beside the figure it limits"); assert.match(html, /<p class="sr-q">Commutes with low-stress biking(?:(?!<\/p>)[^])*Rerouted cars aren't counted/); assert.match(html, /We don't count those cars, so these figures may run high\./);   // on the opening screen, and in its (i)
  assert.ok(!/% fewer cars|about a third|C\.traffic/.test(html) && html.includes(" gets busier; we can't say by how much, so the residents count assumes ") && html.includes('"busier":4,'), "the one percent of traffic a card gives is the 4% the residents count assumes");
  assert.equal(Math.round(100 * (SR.COMFORT.factor_basis.through - 1)), 4);
  assert.ok(!/OFFICIAL_WHOSE/.test(cap));
}
// Why Page St loses residents as a local street: one block isn't a Slow Street today, and the plan would make it one.
{
  const page = B.cnn.map((c, i) => i).filter((i) => B.name[i] === "PAGE ST" && now[i] === "bike"), odd = page.filter((i) => S.slow[i] !== "1");
  assert.deepEqual(odd.map((i) => [B.cnn[i], B.plan[i], B.ft[i]]), [["10169000", "H", 481]]);
  const R = read("site/data/street-roles/residents.json"), count = residentCounter(B, S.nodes, R), lose = (ix) => count(residentLevel(S, R, SR.SLOW_SHARES, Object.fromEntries(ix.map((i) => [B.cnn[i], "local"])))) - R.figures.network;
  assert.ok(lose(odd) < 0 && Math.abs(lose(page) - lose(odd)) < 0.01 && Math.abs(lose(page.filter((i) => !odd.includes(i)))) < 0.01, "all of the loss is on that block");
}

B.cnn.forEach((c, i) => { for (const r of ["through", "bike"]) assert.ok(M.stress("local", B, i) <= Math.max(2, M.stress(r, B, i)), `${c}: local rates worse than ${r}`); });
assert.ok(Y.connected_all_local > Y.connected_network, "every street local connects more than our map");
assert.ok(say.includes(`With every street local, about ${k(Y.connected_all_local)} commutes would connect, more than the ${k(Y.connected_network)} with our network`), "About says so");
for (const [k, t] of [["map", html]]) assert.ok(!/Going local never lowers|where those cars come from|figures look too good/.test(t), `${k}: how the estimate works is on About, not the card`);
assert.match(say, /making a street local never lowers our commute count\./); assert.match(say, /When you make a street through, our estimate doesn't show where the extra cars come from\./);
{
  // a changed street's reason leaves out the job it no longer has
  const theirs = new Function("t", /function theirs\(t\) \{([^]*?)\n  \}/.exec(html)[1]);
  assert.equal(theirs(S.rules.art), "An arterial or major street in the city's street classification.");
  assert.equal(theirs(S.rules.col), "A collector street in the city's street classification.");
  assert.equal(theirs(S.rules.loc), "A residential street in the city's street classification.");
  for (const [id, t] of Object.entries(S.rules)) assert.ok(!/so (it|this one|this street) (carries|serves)|so it's a|It carries|make it a bike|carries the through traffic|[Dd]iverters/.test(theirs(t)) && /\.$/.test(theirs(t)), `${id}: ${theirs(t)}`);
}
// A plan route's reason says what follows from being one, as the other two roles' reasons do.
{
  const rule = new Function("S", "k", /function rule\(k\) \{([^]*?)\n?  ?\}\n/.exec(html)[1]);
  assert.match(rule(S, "brp"), /, so it's a bike street\.$/); assert.equal(rule(S, "art"), S.rules.art);
}
// Once there are changes, every label that named our network names them, and back.
{
  const twin = [...html.matchAll(/data-ours="([^"]+)" data-yours="([^"]+)"[^>]*>([^<]+)</g)].map((m) => m.slice(1));
  assert.deepEqual(twin.map((t) => t[1]).sort(), ["How bikeable with your changes", "With your changes", "With your changes"]); assert.ok(twin.every((t) => t[0] === t[2]), JSON.stringify(twin));
}
const cards = [...figs.matchAll(/class="big"[^>]*>([\d,]+)<\/span><span class="pct"[^>]*>\(([\d,]+) to ([\d,]+)\)</g)];
assert.deepEqual(cards.map((c) => c.slice(1)), ["network", "today"].map((w) => [Y["connected_" + w], ...Y.range[w]].map(k)));
for (const [, n, lo, hi] of cards) assert.ok(num(lo) < num(n) && num(n) < num(hi), `${n} within ${lo} to ${hi}`);
assert.equal((figs.replace(/href="[^"]*"/g, "").match(/%/g) || []).length, 0, "no percent");
// The (i) on the commutes says Market Street's rating alone could take today's figure past its range, and what the City
// calls its bigger streets is with the official maps, which use the words.
const note = (id) => new RegExp(`<wa-popover for="${id}"[^]*?</wa-popover>`).exec(html)[0].replace(/<[^>]+>/g, " ");
assert.equal(note("sr-q-i").includes(`SFMTA's index rates most of Market Street 4, the most stressful. If it counted as low stress, today's figure would be about ${k(Y.market_if["2"].today)}, above the range we show.`), Y.market_grade === null, "Market's rating is in the commutes' (i)");
if (Y.market_grade === null) assert.ok(Y.market_if["2"].today > Y.range.today[1], "and it is above the range");
assert.equal(figs.includes("Market Street's rating is uncertain"), Y.market_grade === null, "and the words beside the range name it");
assert.ok(!/arterial/.test(note("sr-q-i")) && /arterials and the next size down collectors/.test(note("sr-off-i")), "arterials are explained with the official maps");
// Every source is for the one map, so none carries its name while others don't.
assert.ok(!/<span class="for">/.test(html.slice(html.indexOf("<h2>Data Sources</h2>"))) && /How we worked out the <a href="\/transportation\/street-roles\/about">/.test(html), "no source is marked for the map while others aren't");

// The commute test rates streets, so nothing says who would ride them: our own comfort score puts a quiet shared street
// under half of adults. The page says so between its two bike figures, and About gives the figures it rests on.
const words = figs.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
for (const [k, t] of [["map", html], ["About", say]]) assert.ok(!/(most|few) (adults |people )?will ride|confident riders/i.test(t), `${k}: no claim about who would ride a street`);
assert.match(words, /low stress when every block is rated 1 or 2 out of 4 for the stress of biking/);
// The commutes' (i) says only the figures with our network are rounded to 10,000, since today's isn't; and by the page's own
// rounding a change under 5,000 never moves one, whichever way, while one over it does.
assert.match(note("sr-q-i"), /We round the figures with our network to 10,000, so a change under 5,000 doesn't move them\./); assert.ok(!/each figure/.test(note("sr-q-i")));
assert.ok([Y.connected_today, ...Y.range.today].some((n) => num(k(n)) % 1e4) && [Y.connected_network, ...Y.range.network, SR.COMFORT.figures.bike.today, SR.COMFORT.figures.bike.network].every((n) => num(k(n)) % 1e4 === 0), "which figures are round");
{
  const src = ["sig2", "rounded", "shown"].map((f) => new RegExp(`^  function ${f}\\(.*\\}$`, "m").exec(html)[0]).join("\n"), shown = new Function(src + "; return shown;")();
  for (const [n, top] of [Y.connected_network, ...Y.range.network].map((x) => [x, Y.commuters_in_window]).concat([[SR.COMFORT.figures.bike.network, SR.COMFORT.residents]])) for (const d of [1, 340, 2500, 4999]) {
    assert.equal(shown(n, d, top), k(n)); assert.equal(shown(n, -d, top), k(n)); assert.notEqual(shown(n, -5001, top), k(n)); assert.notEqual(shown(n, 5001, top), k(n));
  }
}
// How we measured opens with what the two main figures mean, before the roles, in a few lines.
{
  const first = say.slice(0, say.indexOf("The Three Roles")), top = first.slice(first.indexOf("What the Two Main Figures Mean"));
  assert.ok(first.includes("What the Two Main Figures Mean") && top.split(" ").length < 130, `a short summary first (${top.split(" ").length} words)`);
  for (const t of ["Commutes with low-stress biking", "Residents comfortable reaching daily places", k(Y.connected_today), k(Y.connected_network), k(SR.COMFORT.figures.bike.today), k(SR.COMFORT.figures.bike.network)]) assert.ok(top.includes(t), `the summary has ${t}`);
}
// A phone's hint says to zoom in first.
assert.ok(html.includes('narrow.matches ? "Zoom in, tap a street" : "Tap a street to edit"'));
assert.equal(M.LOW, 2, "the commute test is stress 1 or 2");
assert.deepEqual(SR.STRESS_BANDS.map((b) => b[1]), ["Low stress (1 or 2)", "Stressful (3)", "Most stressful (4)"]);
const score = fs.readFileSync(path.join(ROOT, "lib/comfort.py"), "utf8"), quiet = Math.round(100 * +/^QUIET_ANCHOR = ([\d.]+)/m.exec(score)[1]);
assert.ok(quiet < 50, `a quiet street is ${quiet}% comfortable, so "under half" is wrong`);
assert.match(words, /Today With our network Biking 380,000 400,000 Small changes don't show (?!Walking)/, "biking today and with our network, and no walking row");
assert.match(words, /nearest grocery store, shopping street, park, library, elementary school or high school\. It's an average over these six kinds of place, each counted by how often people go\. Commutes jump because one fixed block can open a route\. Residents rise less: we estimate under half of adults are comfortable sharing quiet streets\./);
for (const id of ["sr-q-i", "sr-t-i", "sr-off-i"]) assert.ok(html.includes(`id="${id}"`) && html.includes(`<wa-popover for="${id}" class="ii-pop"`), `${id}: the shared popover`);
assert.ok(say.includes(`we estimate ${quiet}% of SF adults would be comfortable on one shared with cars`), "About gives the quiet street's share");
const type = (t) => new RegExp(`^  ${t} .* (\\d+)%$`, "m").exec(score)[1];
assert.ok(say.includes(`a Slow Street at ${type("slow")}% and a lane with flexible posts at ${type("flex")}%`), "and the survey's");
// A Slow Street a reader makes a through street takes SFMTA's index rating in place of the 1 for being a Slow Street.
// Nothing by default does, so the published counts don't move.
{
  const st = read("site/data/street-roles/streets.json"), Bk = st.blocks, X = read("site/data/street-roles/slow-index.json");
  assert.deepEqual([Y.connected_network, Y.connected_today].map(k), ["160,000", "56,000"], "the published counts");
  assert.deepEqual(Object.keys(X.ratings).sort(), Bk.cnn.filter((c, i) => st.slow[i] === "1").sort(), "a rating for every Slow Street block");
  assert.deepEqual(X.unrated, [], "the index rates every Slow Street block, so About names no other source");
  assert.ok(html.includes("return M.edited(S, C.slow, st.edits, i);") && html.includes("M.edited(S, X.slow, edits, i)") && html.includes("level = levels(S, R, X.shares, d.edits)") && html.includes("count(level) - R.figures.network"), "the map and the counts use it");
  // Its cars are SFMTA's own counts, never the 4% of a boundary road; a street with no count from before gets no figure.
  assert.deepEqual([X.cars["LAKE ST"], X.cars["GOLDEN GATE AVE"], X.cars["CLAY ST"]], [[5310, 820], [1770, 790], undefined]);
  assert.ok(say.includes("Lake St 5,310 and 820") && say.includes("not a forecast"), "About gives the counts");
  const roleOf = (i) => st.roles[Bk.role[i]], m = SR.model();
  Bk.cnn.forEach((c, i) => assert.equal(m.edited(st, X.ratings, {}, i), m.stress(roleOf(i), Bk, i), `${c} by default`));
  const feet = (name) => { const e = {}, out = { 1: 0, 2: 0, 3: 0, 4: 0 }, on = Bk.cnn.map((c, i) => i).filter((i) => Bk.name[i] === name && st.slow[i] === "1"); on.forEach((i) => { e[Bk.cnn[i]] = "through"; }); on.forEach((i) => { out[m.edited(st, X.ratings, e, i)] += Bk.ft[i]; }); return out; };
  const lake = feet("LAKE ST"), pg = feet("PAGE ST"), sum = (o) => o[1] + o[2] + o[3] + o[4];
  assert.ok(lake[4] > 0.9 * sum(lake), `Lake is mostly the most stressful (${JSON.stringify(lake)})`);
  assert.ok(pg[1] + pg[2] > 0.9 * sum(pg), `Page is mostly low stress (${JSON.stringify(pg)})`);
  const lost = X.connected.none - X.connected["LAKE ST"];
  assert.ok(X.connected.none === Y.connected_network && lost > 150 && lost < 250, `Lake loses about 200 commutes, not ${lost}`);
  assert.match(say, /The one exception is a Slow Street you make a through street: it stops being a Slow Street, so its blocks take their rating in SFMTA's index instead of 1\./);
}
const Q = read("site/data/street-roles/comfort.json"), under = SR.ridesUnder(50), bike = Q.figures.bike;
assert.ok(Math.abs(under.comfortable - bike.network) < 1, `the rides add up to ${under.comfortable}, not ${bike.network}`);
assert.ok(say.includes(`about ${Math.round(100 * under.share)}% of these rides still use a block where under half would be comfortable`), "and the rides that still meet one");
assert.ok(say.includes(`commutes reach ${(Y.connected_network / Y.connected_today).toFixed(1)} times today's count while this figure grows ${Math.round(100 * (bike.network / bike.today - 1))}%`), "and how differently the two grow");
// The places the comfort question names are the ones counted, and the panel says what "with our network" assumes: the
// model gives every local street a light-traffic rating and every planned bikeway and shared bike route its built one.
assert.deepEqual(Q.kinds, ["grocery", "library", "park", "commercial", "elementary", "high"]);
assert.match(words, /With our network: barriers keep through cars off local streets, and the City's planned bike routes are built\./);
{
  const B1 = { today: [4], plan: [""], mph: [25], lanes: [2], dir: [1], muni: [0] };
  assert.equal(M.stress("through", B1, 0), 4); assert.equal(M.stress("local", B1, 0), 1, "a local street gets the light-traffic rating");
  assert.equal(M.stress("through", { ...B1, plan: ["S"] }, 0), 1, "a planned separated bikeway is built whatever the role");
  assert.equal(M.stress("bike", { ...B1, plan: ["H"] }, 0), 1, "and so is a planned shared route");
}
// While Market Street has no grade of its own, both pages say its rating moves the counts past their ranges.
const mkt = Y.market_if["2"], open = Y.market_grade === null;
if (open) for (const w of ["today", "network"]) assert.ok(num(k(mkt[w])) > num(k(Y.range[w][1])) && mkt[w] > Y.range[w][1], `Market at 2 is above the ${w} range`);
// and it is rated stressful: most of its length between Steuart and Van Ness is 3 or 4 today
if (open) { let ft = 0, bad = 0; B.name.forEach((n, i) => { if (n === "MARKET ST" && B.cnn[i] in CLOSED) { ft += B.ft[i]; if (B.today[i] > 2) bad += B.ft[i]; } }); assert.ok(bad > 0.8 * ft, `${bad} of ${ft} ft`); }
assert.ok(!/Market Street is rated/.test(words), "Market's rating is on About, not the map");
assert.equal(say.includes(`about ${k(mkt.today)} commutes would connect today and ${k(mkt.network)} with our network, both above the ranges we show`), open, "and About gives the counts");
const reasons = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/street-roles/rulings.json"), "utf8")).rulings;
for (const r of reasons) assert.ok(say.includes(r.reason.replace(/<[^>]+>/g, "")), `About's table has ${r.id}`);
// What the residents' figure is, and what it can't say: each of these is on "How we measured", and the two counts'
// different rules are behind the question's (i) too.
const K = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/street-roles/residents-cases.json"), "utf8")), near = K.near_ties, tens = (n) => Math.round(n / 10) * 10, pageOne = K.cases.find((c) => c.name === "PAGE ST to through");
assert.deepEqual([tens(bike.network - pageOne.residents), tens(near.network - near.residents)], [340, 540]);
for (const [what, re] of [
  ["an expected count", /That's an expected count, not a head count: 100 residents whose route scores 42% count as 42\./],
  ["weighted by trips", /weights each by its share of the weekday trips SF residents make to them: commercial districts 39%, parks 30%, grocery stores 20%, libraries 3%, elementary schools 5% and high schools 3%\./],
  ["the weights' sources", /MTC's 2023 Bay Area Travel Study \(Table 32\).*2017 National Household Travel Survey and the American Time Use Survey split those purposes further, for dense parts of the SF and Oakland metro and for the whole country\./],
  ["weekdays only", /on Tuesdays, Wednesdays and Thursdays, so it leaves out weekend trips to parks and shops\./],
  ["the library's own count", /San Francisco Public Library's own count ?, 4,315,363 visits in the year to June 2025\./],
  ["what's our choice", /Two splits are our choice\. Trips for exercise stand in for park visits, because the travel surveys count parks together with outings such as movies and museums\. .* any shopping trip except groceries, so hardware stores and pharmacies count\./],
  ["the two choices that matter most", /Two of these move one street's result the most: what counts as a commercial district, and how many trips go to libraries\. .* lowers the count by about 340\. .* left out it's about 400, and .* added it's about 290\. With library trips at half to one and a half times the library's count, it's about 320 to 360\./],
  ["every choice together", /With all our choices varied together, parks and groceries too, Page Street's figure runs from about 250 to 460, today's count from 380,000 to 390,000, and the count with our network from 400,000 to 410,000\./],
  ["no walking figure", /We don't give a walking figure\./],
  ["set against our network", /compares the result with our network, not with today\./],
  ["homes at the nearest corner", /We place each Census block's residents at its nearest corner/],
  ["what near ties do to Page", /lowers the count by about 340\b.*split them among all the corners nearly as close \(within 25 feet\), Page Street's figure is about 540\./],
  ["no limit on detours", /We set no limit on detours beyond that/],
  ["no number for a small gain", /We give no number for a gain under 100 residents, only "slightly more"\. Making a street like Geary Boulevard local .* could really be a loss\./],
  ["two rules", /The two counts on a card follow different rules, so one can move a lot while the other stays put\./],
  ["cars left out", /Neither count adds the cars that would move onto a street you make a through street\./],
  ["two bases for Slow Streets", /these streets are scored on two bases, SFMTA's own counts for some and the average for the rest, and a counted street's result can't be ranked against an uncounted one's\./],
]) assert.match(say, re, `How we measured says: ${what}`);
assert.ok(!/\b(18|20) (more )?residents/.test(say), "and it gives no number for Geary's gain");
assert.match(words, /The two counts follow different rules, so one can move without the other\. A commute needs every block to be low stress\. Residents count by the comfort of their route's least comfortable block\./);
console.log("street-roles-official-test: ok");
