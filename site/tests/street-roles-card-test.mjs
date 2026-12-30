// Every sentence a street's card can show, for every street a reader can change and every role, read back and checked
// against the blocks and the two counts it's about. A sentence this file doesn't know fails, so new words need a check
// here. The counts are the worker's own, one full recount for each change that can move them, on every core there is.
//
// Run: node tests/street-roles-card-test.mjs [--list]   (--list prints each kind of sentence with an example)
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";

import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { S, B, M, OPEN, roleOf, edits, read } from "./street-roles-data.mjs";
import { SLOW_CARS, SLOW_INDEX, SLOW_SHARES, SUMMARY } from "../src/street-roles.mjs";
import { cardWords } from "../src/street-roles-card.mjs";
import { residentCounter, residentLevel } from "../src/street-roles-residents.mjs";

const ROLES = ["through", "local", "bike"];
const W = cardWords(S, { slowCars: SLOW_CARS, slow: SLOW_INDEX }, M);
const changes = () => OPEN.flatMap((s) => ROLES.filter((r) => r !== roleOf[s[0]] && !(r === "bike" && W.noBike(s))).map((r) => [s, r]));

if (!isMainThread) {
  const R = read("residents"), C = read("commutes"), count = residentCounter(B, S.nodes, R), base = R.figures.network;
  const now = B.cnn.map((_, i) => M.edited(S, SLOW_INDEX, {}, i)), low = (s) => s !== null && s <= 2;
  const both = (e) => {
    const at = now.slice(), lv = residentLevel(S, R, SLOW_SHARES, e);
    let c = false, p = false;
    for (const k of Object.keys(e)) { const i = B.cnn.indexOf(k); at[i] = M.edited(S, SLOW_INDEX, e, i); c ||= low(at[i]) !== low(now[i]); p ||= lv(i) !== R.level.network[i]; }
    return [c ? M.connected(S, C, (i) => at[i])[0] - SUMMARY.connected_network : 0, p ? count(lv) - base : 0];
  };
  const out = [], same = (e) => { const lv = residentLevel(S, R, SLOW_SHARES, e); return Object.keys(e).filter((k) => { const i = B.cnn.indexOf(k); return Math.abs(lv(i) - R.level.today[i]) <= 1; }); };
  changes().forEach(([s, r], q) => {
    if (q % workerData.of !== workerData.at) return;
    out.push([q, ...both(edits(s, r)), same(edits(s, r))]);
  });
  parentPort.postMessage(out);
} else {
  const of = Math.max(1, os.availableParallelism()), all = changes(), counts = [];
  await Promise.all(Array.from({ length: of }, (_, at) => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { of, at } });
    w.on("message", (l) => { l.forEach(([q, c, p, same]) => { counts[q] = [c, p, same]; }); done(); }); w.on("error", fail);
  })));

  // ---- the blocks, by this file's own reading of the build's rules ----
  const ft = (j) => B.ft[j] / (S.half[j] === "1" ? 2 : 1), sum = (l) => l.reduce((t, j) => t + ft(j), 0);
  const slow = (j) => S.slow[j] === "1";
  // Traffic against today's: street-roles.py role_effect() gives through 1.04, local 0.68 and a new Slow Street 0.434; a
  // Slow Street keeps its own, unless it goes through and gets back what it had, 1 / 0.434.
  const traffic = (j, r) => {
    if (r === "through") return slow(j) ? 1.04 / 0.434 : 1.04;
    if (slow(j)) return 1;
    if (r === "local" || !B.plan[j] || B.plan[j] === "U") return 0.68;
    return B.plan[j] === "H" && !B.muni[j] && B.dir[j] === 1 && B.mph[j] <= 25 ? 0.434 : 1;
  };
  const BAND = { "low stress": 0, "stressful (3)": 1, "most stressful (4)": 2, 3: 1, 4: 2 }, band = (s) => (s <= 2 ? 0 : s - 2);
  const num = (t) => +t.replace(/,/g, ""), feet = (t) => (/miles/.test(t) ? parseFloat(t) * 5280 : num(t.replace(" ft", "")));
  const near = (t, ft) => Math.abs(feet(t) - ft) <= (/miles/.test(t) ? 265 : 10.1);
  const D = "([\\d.]+ miles|\\d+ ft)", kinds = new Map();
  let cards = 0;

  const verify = (s, r, c, p, today, t, only) => {
    const def = roleOf[s[0]], all = sum(s), share = (f) => sum(s.filter(f)) / all, name = `${B.name[s[0]]} ${B.cnn[s[0]]}, ${def} to ${r} (${c.toFixed(1)} commutes, ${p.toFixed(1)} residents)`;
    c = Math.round(c); p = Math.round(p);
    const e = edits(s, r), was = (j) => band(M.edited(S, SLOW_INDEX, {}, j)), is = (j) => band(M.edited(S, SLOW_INDEX, e, j));
    const up = (j) => is(j) > was(j), down = (j) => is(j) < was(j), won = (j) => down(j) && !is(j), lost = (j) => up(j) && !was(j), low = (j) => !is(j);
    const more = (j) => traffic(j, r) > traffic(j, def), fewer = (j) => traffic(j, r) < traffic(j, def), like = (j) => traffic(j, "bike") === traffic(j, "local") && M.stress("bike", B, j) === M.stress("local", B, j);
    const texts = [t.lead, ...t.lines, ...t.details], whole = texts.join(" | ");
    const ok = (yes, why) => assert.ok(yes, `${name}: ${why}\n  ${whole}`);
    const who = (w, x) => (/^(It|This street|this|it|here)$/.test(w) ? x >= 0.95 - 1e-9 : /^(Most|most)/.test(w) ? x > 0.5 : /^Part/.test(w) ? x > 0 && x <= 0.5 : false);
    const round2 = (x) => { const a = Math.abs(x), q = a < 100 ? 10 : 10 ** (String(Math.round(a)).length - 2); return Math.round(a / q) * q; };
    // more or fewer, with the number, or "Slightly" under 10, and for a gain in residents under 100
    const effect = (word, n, x, least) => ok(x !== 0 && (word === "more") === (x > 0) && (n ? Math.abs(x) >= least && num(n) === round2(x) : Math.abs(x) < least), `the figure should be ${x}`);
    const asToday = share((j) => today.has(j)), end = only ? "than with our network" : "than without this change";
    const same = (word, x) => ok(who(word, x), `"${word}" for ${(100 * x).toFixed(0)}% of it`);

    // the sentence about the street's own rating, taken apart clause by clause
    const rating = (t) => {
      const main = /^For biking, (it|most of it) (?:(stays) |goes from )(low stress|stressful \(3\)|most stressful \(4\)|3|4)(?: to (low stress|stressful \(3\)|most stressful \(4\)|3|4))?(, but |, and another |\.)/.exec(t), a = main && BAND[main[3]], b = main && (main[2] ? a : BAND[main[4]]);
      const inMain = main ? (j) => was(j) === a && is(j) === b : () => false;
      if (main) { ok(a !== undefined && b !== undefined, "names a rating"); ok(main[1] === "it" ? s.every(inMain) : share(inMain) > 0.5, "the rating's share"); if (main[1] === "it" || main[5] === ".") ok(main[5] === "." && (main[1] === "it" || !s.some((j) => !inMain(j) && is(j) !== was(j))), "leaves out blocks that change"); }
      const rest = main ? (main[5] === "." ? "" : t.slice(main[0].length)) : t.replace(/^For biking, /, "");
      const clause = [[/ reach(es)? low stress$/, won], [/ stops? being low stress$/, lost], [/ gets? calmer but not low stress$/, (j) => down(j) && !won(j)], [/ gets? more stressful$/, (j) => up(j) && !lost(j)]];
      const got = rest ? rest.replace(/\.$/, "").split(" and ") : [], used = new Set();
      for (const g of got) {
        const k = clause.findIndex(([re]) => re.test(g)); ok(k >= 0 && !used.has(k), `an unknown clause, "${g}"`); used.add(k);
        ok(near(g.replace(clause[k][0], ""), sum(s.filter((j) => clause[k][1](j) && !inMain(j)))), `the length in "${g}"`);
        if (main?.[5] === ", and another ") ok(b > a ? k === 1 || k === 3 : b < a && (k === 0 || k === 2), "another that moves the same way");
      }
      if (rest) clause.forEach(([, f], k) => ok(used.has(k) || !s.some((j) => f(j) && !inMain(j)), "leaves out blocks that change"));
    };
    // why the commute count stays: each reason's own facts
    const reason = (t) => ({
      "some blocks open for biking and others close, and the commutes even out.": () => s.some(won) && s.some(lost),
      "other low-stress streets connect the same trips.": () => s.some(lost) && !s.some(won),
      "its calmer blocks complete no new route.": () => s.some(won) && !s.some(lost),
      "it stays low stress for biking either way.": () => s.every((j) => !was(j) && !is(j)),
      "it's too stressful for biking either way.": () => s.every((j) => was(j) && is(j)),
      "the same blocks stay too stressful for biking.": () => s.every((j) => was(j) === is(j)) && s.some(low) && !s.every(low),
      "the blocks that change don't become low stress.": () => s.some(up) && s.some(down) && !s.some(won) && !s.some(lost),
      "the blocks that get more stressful weren't low stress before.": () => s.some(up) && !s.some(lost) && !s.some(down),
      "most of it is already low stress, and the calmer blocks don't get there.": () => share(low) > 0.5 && s.some(down) && !s.some(won),
      "some blocks get calmer, but none of them reaches low stress.": () => s.some(down) && !s.some(won) && share(low) <= 0.5,
    })[t.charAt(0).toLowerCase() + t.slice(1)];
    const city = {   // the City's plan where Bike does what Local does
      "the City plans no bike route on most of it.": () => share((j) => like(j) && !B.plan[j]) > 0.5,
      "the City hasn't picked its kind of bike route.": () => share((j) => like(j) && B.plan[j] === "U") > 0.5,
      "the City has no set plan for most of it.": () => share((j) => like(j) && (!B.plan[j] || B.plan[j] === "U")) > 0.5,
      "it's a Slow Street in both.": () => s.filter(like).every(slow),
    };
    const KNOWN = [
      [/^(?:About ([\d,]+)|Slightly) (more|fewer) commutes have a low-stress bike route( than [a-z ]+)?\.$/, (m) => { effect(m[2], m[1], c, 10); ok((m[3] || "") === (p ? "" : " " + end), "says what it's set against once"); }],
      [/^(?:About ([\d,]+)|Slightly) (more|fewer) residents would be comfortable biking (than [a-z ]+)\.$/, (m) => { effect(m[2], m[1], p, p > 0 ? 100 : 10); ok(m[3] === end, "says what it's set against"); }],
      [/^Our counts don't show a change\.$/, () => ok(!c && !p, "both counts stay")],
      [/^(?:Our counts don't change\. )?They leave out cars that would move here\.$/, () => ok(r === "through" && !c && !p, "a street made through, and neither count moves")],
      [/^Our counts don't change(?:\.|: (.*))$/, (m) => { ok(r !== "through" && !c && !p && s.some((j) => is(j) !== was(j)), "neither count moves, and the rating does"); ok(m[1] ? reason(m[1])?.() : r === "bike", `the reason "${m[1]}"`); }],
      [/^The residents count can't show this: it leaves out cars that would move here\.$/, () => ok(r === "through" && c && !p, "a street made through, and no resident moves")],
      [/^The commute count doesn't change(?:: it leaves out cars that would move here|, for the same reason)\.$/, (m, t) => ok(r === "through" && !c && p && !s.some(lost) && /same reason/.test(t) === /Cars that would move here aren't counted\./.test(whole), "a street made through, and no commute moves")],
      [/^Biking comfort( on most of it)? is about the same as today(, even with calmer traffic)?; our network would raise it\.( Cars that would move here aren't counted\.)?$/, (m) => {
        ok(p < 0 && (!m[1] ? asToday >= 0.95 - 1e-9 : asToday > 0.5 && asToday < 0.95), "the score is about today's"); ok(!!m[3] === (r === "through"), "why");
        ok(!!m[2] === share((j) => traffic(j, r) === 0.68) > 0.5, "calmer than today"); }],
      [/^The commute count doesn't change: (.*)$/, (m) => { ok(!c && p, "only the residents move"); ok(reason(m[1])?.(), `the reason "${m[1]}"`); }],
      [/^For biking, /, (m, t) => rating(t)],
      [/^(It|Most of it|About ([\d.]+ miles|\d+ ft) of it) has (more|fewer) cars than as a (through|local|bike) street, so it's (less|more) comfortable\.$/, (m) => {
        const f = m[3] === "more" ? more : fewer; ok(m[4] === def && (m[3] === "more") === (m[5] === "less") && (p < 0) === (m[5] === "less"), "the way the residents move");
        if (m[2]) ok(near(m[2], sum(s.filter(f))) && share(f) <= 0.5, "the length"); else same(m[1], share(f)); }],
      [/^Counted with your other changes\.$/, () => ok(!only, "there are other changes")],
      [/^Bike matches Local (here|on most of it): (.*)$/, (m) => { ok(r === "bike", "the Bike role"); same(m[1] === "here" ? "here" : "most", share(like)); ok(city[m[2]]?.(), `the reason "${m[2]}"`); }],
      [/^Bike keeps (it|most of it) a Slow Street\.$/, (m) => { ok(r === "bike", "the Bike role"); same(m[1], share(slow)); }],
      [/^Bike makes (this|most of this) a Slow Street, with fewer cars than Local\.$/, (m) => { ok(r === "bike", "the Bike role"); same(m[1], share((j) => traffic(j, "bike") === 0.434)); }],
      [/^Bike keeps today's cars, and the plan's separated bikeway keeps bikes apart from them\.$/, () => ok(r === "bike" && share((j) => traffic(j, "bike") === 1) > 0.5 && share((j) => /[SCP]/.test(B.plan[j])) > 0.5, "a separated bikeway on most of it")],
      [/^Bike keeps today's cars: it adds no diverters on busy streets or Muni lines\.$/, () => ok(r === "bike" && share((j) => traffic(j, "bike") === 1) > 0.5, "today's cars on most of it")],
      [/^Bike follows the City's plan, which changes from block to block\.$/, () => ok(r === "bike" && new Set(s.map((j) => traffic(j, "bike"))).size > 1, "more than one kind of block")],
      [/^(This street|Most of this street|Part of this street) (gets busier|gets calmer: diverters \(barriers that make cars turn\) keep through drivers out|gets calmer: it becomes a Slow Street|keeps the car traffic it has today)(; we can't say by how much)?\.(?: SFMTA counted about ([\d,]+) cars a day before it was a Slow Street(?: and ([\d,]+) in 2023)?\.| (We don't know how much traffic would return)\.)?(?: As a (through|local|bike) street, (it|([\d.]+ miles|\d+ ft) of it) would have fewer cars\.)?$/, (m) => {
        const f = { "gets busier": (j) => traffic(j, r) > 1 && slow(j) === !m[3], "gets calmer: it becomes a Slow Street": (j) => traffic(j, r) === 0.434, "keeps the car traffic it has today": (j) => traffic(j, r) === 1 }[m[2]] || ((j) => traffic(j, r) === 0.68);
        same(m[1], share(f));
        const k = SLOW_CARS[B.name[s[0]]];
        if (m[4]) ok(num(m[4]) === round2(k[0]) && (m[5] ? num(m[5]) === round2(k[1]) : !k[1]), "SFMTA's counts");
        ok(!m[6] || !k, "no count to give");
        if (m[7]) { ok(m[7] === def, "the default role"); if (m[9]) ok(near(m[9], sum(s.filter(more))) && share(more) <= 0.5, "the length"); else ok(share(more) > 0.5, "most of it has more cars"); }
        else ok(!s.some(more) || /has more cars than/.test(whole), "says nothing of the cars its default role would spare it");
      }],
      [/./, (m, t) => { ok(!c && reason(t), `an unknown sentence, "${t}"`); ok(reason(t)(), `the reason "${t}"`); }],
    ];
    for (const t of texts) {
      const [re, look] = KNOWN.find(([re]) => re.test(t)); look(re.exec(t), t);
      const k = t.replace(/About [\d,]+(?= (more )?(commutes|residents))/, "About N").replace(new RegExp(D, "g"), "D"); kinds.set(k, [(kinds.get(k)?.[0] || 0) + 1, `${name}: ${t}`]);
      ok(!/undefined|NaN|null/.test(t) && /^[A-Z].*\.$/.test(t), "reads as a sentence");
    }
    // it never says people lose the comfort they have today where the score is today's, or that a street gets calmer
    // beside a loss with nothing to square the two
    ok(!/no longer|lose their/.test(whole), "reads as a loss from today");
    if (p < 0 && asToday > 0.5) ok(/Biking comfort( on most of it)? is about the same as today/.test(whole), "says the score is today's");
    if (p < 0 && /gets calmer/.test(whole)) ok(/even with calmer traffic|has more cars than/.test(whole), "squares calmer traffic with the loss");
    // a street made through moves cars onto it that neither count follows, so a count that stays says so
    if (r === "through" && (!p || (!c && !s.some(lost)))) ok(/cars that would move here/i.test(whole), "says what the counts leave out");
    // the larger effect leads, both show, and nothing is said twice
    ok(!p || texts.slice(0, 1 + t.lines.length).some((x) => /residents/.test(x)), "the residents show outside Details");
    ok(/residents/.test(t.lead) === Math.abs(p) > Math.abs(c), "the larger effect leads");
    ok(new Set(texts).size === texts.length && !(/stays low stress for biking either way/i.test(whole) && /it stays low stress\./.test(whole)), "says a thing twice");
    ok(!/none of them reaches/.test(whole) || !/most of it stays low stress/.test(whole), "contradicts itself");
    ok(t.lines.length >= 1, "gives a reason");
    // with neither count moved, the street's own rating leads if it changes, in words, and isn't said again
    const own = !c && !p && s.some((j) => is(j) !== was(j));
    ok(/^For biking, /.test(t.lead) === own && (!own || (!/(from|to|stays) [34]\b/.test(t.lead) && texts.filter((x) => /^For biking/.test(x)).length === 1)), "leads with the street's rating where no count moves");
    ok(!/Cars moved to nearby streets/.test(whole), "says what's beside the figure already");
    const panel = W.total(c, p, false), plain = (x) => x.replace(/ than without this change/, " than with our network"); ok(own ? panel === "Our counts don't show a change." : panel === [t.lead, ...t.lines.filter((x) => /(commutes|residents) (have|would)/.test(x))].map(plain).join(" ") || (!c && p && panel === `${plain(t.lead)} The commute count doesn't change.`), `the panel says "${panel}"`);
    cards++;
  };

  const wrong = [];
  all.forEach(([s, r], q) => {
    const [c, p, ids] = counts[q], today = Object.fromEntries(ids.map((k) => [k, 1])), at = new Set(s.filter((j) => today[B.cnn[j]]));
    for (const only of [true, false]) try { verify(s, r, c, p, at, W.change(s, r, { commutes: Math.round(c), people: Math.round(p), only, today }), only); } catch (e) { wrong.push(e.message); }
  });
  // Why Bike is greyed out, on every street it is.
  let grey = 0;
  for (const s of OPEN) if (roleOf[s[0]] !== "bike") {
    const t = W.noBike(s); if (!t) continue;
    grey++;
    const like = s.filter((j) => traffic(j, "bike") === traffic(j, "local") && M.stress("bike", B, j) === M.stress("local", B, j)), x = (f) => sum(like.filter(f)) / sum(s);
    const why = { "Bike: the City plans no route here.": () => s.every((j) => !B.plan[j]), "Bike would match Local: the City plans no bike route on most of it.": () => x((j) => !B.plan[j]) > 0.5, "Bike would match Local: the City hasn't picked its kind of bike route.": () => x((j) => B.plan[j] === "U") > 0.5,
      "Bike would match Local: the City has no set plan for most of it.": () => x((j) => !B.plan[j] || B.plan[j] === "U") > 0.5, "Bike would match Local: it's a Slow Street in both.": () => like.every(slow) }[t];
    if (!why?.() || (/match/.test(t) && sum(like) < 0.95 * sum(s))) wrong.push(`${B.name[s[0]]} ${B.cnn[s[0]]}: "${t}"`);
  }
  if (process.argv.includes("--list")) for (const [k, [n, eg]] of [...kinds].sort((a, b) => b[1][0] - a[1][0])) console.log(String(n).padStart(6), k, "\n         ", eg);
  if (process.argv.includes("--counts")) fs.writeFileSync(process.argv[process.argv.indexOf("--counts") + 1], JSON.stringify(all.map(([s, r], q) => [B.name[s[0]], B.cnn[s[0]], roleOf[s[0]], r, ...counts[q].slice(0, 2)])));
  assert.equal(wrong.length, 0, `${wrong.length} cards are wrong, the first of them:\n${wrong.slice(0, 12).join("\n")}`);
  // Every bike street whose residents fall as a local street, the case that once read as people losing comfort they never had.
  const back = all.map(([s, r], q) => [s, r, q]).filter(([s, r, q]) => r === "local" && roleOf[s[0]] === "bike" && counts[q][1] < -0.5);
  assert.ok(back.length >= 138 && back.some(([s]) => B.name[s[0]] === "41ST AVE"), `${back.length} bike streets lose residents as local ones`);
  // The card a reviewer read: Page's residents lead, and its commutes follow.
  const pq = all.findIndex(([s, r]) => B.name[s[0]] === "PAGE ST" && r === "through" && s.length > 5), pg = W.change(...all[pq], { commutes: Math.round(counts[pq][0]), people: Math.round(counts[pq][1]), only: true });
  assert.deepEqual([pg.lead, pg.lines.includes("About 20 fewer commutes have a low-stress bike route.")], ["About 340 fewer residents would be comfortable biking than with our network.", true], JSON.stringify(pg));
  assert.match(W.total(...counts[pq].slice(0, 2).map(Math.round), false), /^About 340 fewer residents .* About 20 fewer commutes have/);
  console.log(`street-roles-card-test: ok, ${cards} cards for ${OPEN.length} streets and ${grey} greyed-out Bike roles, ${kinds.size} kinds of sentence`);
}
