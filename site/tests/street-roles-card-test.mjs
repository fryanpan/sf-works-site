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
import { COMFORT, SLOW_CARS, SLOW_INDEX, SLOW_SHARES, SUMMARY } from "../src/street-roles.mjs";
import { cardWords } from "../src/street-roles-card.mjs";
import { residentCounter, residentLevel } from "../src/street-roles-residents.mjs";

const ROLES = ["through", "local", "bike"];
const W = cardWords(S, { slowCars: SLOW_CARS, slow: SLOW_INDEX, busier: Math.round(100 * (COMFORT.factor_basis.through - 1)) }, M);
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
  const out = [], moves = (e) => { const lv = residentLevel(S, R, SLOW_SHARES, e); return Object.keys(e).map((k) => { const i = B.cnn.indexOf(k); return [k, [R.level.network[i], lv(i), R.level.today[i]]]; }); };
  changes().forEach(([s, r], q) => {
    if (q % workerData.of !== workerData.at) return;
    out.push([q, ...both(edits(s, r)), moves(edits(s, r))]);
  });
  parentPort.postMessage(out);
} else {
  const of = Math.max(1, os.availableParallelism()), all = changes(), counts = [];
  await Promise.all(Array.from({ length: of }, (_, at) => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { of, at } });
    w.on("message", (l) => { l.forEach(([q, c, p, moves]) => { counts[q] = [c, p, Object.fromEntries(moves)]; }); done(); }); w.on("error", fail);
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
  const printed = (p) => (Math.abs(p) < 5 ? 0 : Math.round(p));   // residents: a change that prints as zero, to the nearest 10, is none
  const D = "([\\d.]+ miles|\\d+ ft)", kinds = new Map();
  let cards = 0;
  const noReason = [];   // a residents' count that moves with nothing on its blocks the card can name

  // ---- eleven things a card may not get wrong, read off the words alone, so they hold whatever else a card says ----
  // The change on one block between the two roles: its rating, its comfort score, its cars, whether it's a new Slow
  // Street, and its separated bikeway, which the plan builds in either role.
  const extent = (w, x, all) => (/^(it|here)$/i.test(w) ? x >= 0.95 * all - 1e-6 : /^most/i.test(w) ? x > 0.5 * all : near(/([\d.]+ miles|\d+ ft)/.exec(w)[1], x));
  // whether the blocks that become low stress do so for different causes, so no one cause covers them
  const mixed = (s, r) => { const e = edits(s, r), won = s.filter((j) => M.edited(S, SLOW_INDEX, {}, j) > 2 && M.edited(S, SLOW_INDEX, e, j) <= 2), by = [0.68, 0.434].map((x) => sum(won.filter((j) => traffic(j, r) === x))); return won.length > 0 && Math.max(...by) < 0.95 * sum(won); };
  const faults = (s, r, c, p, moves, t) => {
    const def = roleOf[s[0]], all = sum(s), out = new Set(), texts = [t.lead, ...t.lines, ...t.details], e = edits(s, r);
    const low = (j) => M.edited(S, SLOW_INDEX, {}, j) <= 2, lvl = (j) => moves[B.cnn[j]], newSlow = (j) => traffic(j, r) === 0.434 || traffic(j, def) === 0.434;
    const unbarred = (j) => !slow(j) && traffic(j, "local") === 0.68 && traffic(j, "bike") === 1;
    const cross = s.some((j) => low(j) !== (M.edited(S, SLOW_INDEX, e, j) <= 2));
    const parts = texts.flatMap((x) => x.split(/(?<=\.) (?=[A-Z])/));
    for (const x of parts) {
      let m;
      if ((m = /(?:Our network|This change) makes (it|most of it|about (?:[\d.]+ miles|\d+ ft) of it) a new Slow Street; .*, so /.exec(x)) && (!extent(m[1], sum(s.filter(newSlow)), all) || !s.some((j) => newSlow(j) && lvl(j)[1] !== lvl(j)[0]))) out.add(1);
      if ((m = /^As a bike street, (it|most of it|about (?:[\d.]+ miles|\d+ ft) of it) loses the barriers/.exec(x)) && !(def === "local" && r === "bike" && extent(m[1], sum(s.filter(unbarred)), all))) out.add(1);
      // 1. a cause the card names must differ between the two roles, on the blocks it names, where comfort moves with it
      const some = "(it|most of it|about (?:[\\d.]+ miles|\\d+ ft) of it)";
      if ((m = new RegExp(`${some} (?:has (more|fewer) cars(?: than as an? \\w+ street)?|(isn't|becomes) a Slow Street), so .* (less|more) comfortable`, "i").exec(x))) {
        const cause = m[2] ? (j) => (m[2] === "more" ? traffic(j, r) > traffic(j, def) : traffic(j, r) < traffic(j, def)) : newSlow, moves = (j) => (m[4] === "less" ? lvl(j)[1] < lvl(j)[0] : lvl(j)[1] > lvl(j)[0]);
        if (!extent(m[1], sum(s.filter(cause)), all) || !s.some((j) => cause(j) && moves(j))) out.add(1);
      }
      if (/separated bikeway/.test(x) && !/either role/.test(x)) out.add(1);   // it's built whatever the role
      if (/^Bike (makes|keeps (it|most of it) a)/.test(x) && !s.some((j) => (slow(j) ? 0 : traffic(j, r) !== traffic(j, def)))) out.add(1);
      // cars left out are no reason for a commute count that couldn't move: no block of it was low stress to lose
      if (!c && !cross && !s.some(low) && (/^The commute count doesn't change(: it leaves out cars|, for the same reason)/.test(x) || /^They leave out cars/.test(x))) out.add(1);
      // 2. a count that moves, on a street called too stressful in both roles
      if ((c || p) && /too stressful .*either way|isn't low stress with our network either|(isn't|not) low stress (either way|in either role)/i.test(x)) out.add(2);
    }
    // 3. where a card compares with our network and with today, each comparison names its own
    const compared = parts.filter((x) => /\b(more|fewer|goes from|gets?|reach(es)?|stops?|same as|raise it)\b/.test(x) && !/^(Our counts|The commute count|The residents count|We don't|Cars|SFMTA|It's|Counted|Bike|Some blocks|The blocks|No commute|The same blocks|Other|Its|They|The City|Most of it is|It )/.test(x)).map((x) => {
      const names = [/our network|without this change|than as an? \w+ street|[Aa]s an? \w+ street/.test(x) && "network", /today/.test(x) && "today"].filter(Boolean);
      return [names, /(This|Most of this|Part of this|this|most of this|part of this) street/.test(x) || names.join() === "today" ? "today" : "network"];
    });
    if (new Set(compared.map(([, on]) => on)).size > 1 && compared.some(([names, on]) => !names.includes(on))) out.add(3);
    // 4. the plan's separated bikeway is there in any role, so every change on a street with one says so
    const whole = texts.join(" ");
    if (s.some((j) => /[SCP]/.test(B.plan[j])) && !/separated bikeway is built in either role/.test(whole)) out.add(4);
    // 5. a local street loses its barriers as a bike street of this kind, so where a count falls for it the card says so
    const drop = (j) => unbarred(j) && (p < 0 ? lvl(j)[1] < lvl(j)[0] : low(j) && M.edited(S, SLOW_INDEX, e, j) > 2);
    if (def === "local" && r === "bike" && (c < 0 || p < 0) && s.some(drop) && !/loses the barriers/.test(whole)) out.add(5);
    // 6. every street made through draws cars that neither count follows. 7. The residents count does add 4% to its own.
    if (r === "through" && !/We don't count the cars other streets would send here\./.test(whole)) out.add(6);
    if (/can't say by how much/.test(whole) && !/can't say by how much, so the residents count assumes 4% more cars\./.test(whole)) out.add(7);
    // 8. a new Slow Street is said to be our network's or this change's, never that a stretch "isn't a Slow Street"
    if (/isn't a Slow Street/.test(whole)) out.add(8);
    // 9. a through street given another role has its reason in the main text, once, from the blocks that change: a cause,
    // or what the street's rating does. 10. And it says the cars it sends elsewhere aren't counted; no other card does.
    const main = [t.lead, ...t.lines].flatMap((x) => x.split(/(?<=\.) (?=[A-Z])/)), gone = def === "through" && r !== "through";
    const cause = main.filter((x) => /, so .* (more|less) comfortable\.$|, so .* low stress for biking\.$/.test(x)), says = main.some((x) => /^Compared with our network, biking|low stress with our network either|low stress for biking, as with|same blocks are low stress|^Compared with our network, .*(low stress|stressful|calmer)/.test(x));
    if (gone && (cause.length > 1 || !(cause.length || says))) out.add(9);
    if (gone && !cause.length && ((c > 0 && s.some((j) => !low(j) && M.edited(S, SLOW_INDEX, e, j) <= 2 && traffic(j, r) < 1)) || (!c && p > 0 && s.some((j) => lvl(j)[1] > lvl(j)[0] && traffic(j, r) < traffic(j, def)))) && !mixed(s, r)) out.add(9);
    if (gone !== /We don't count where its cars would go\./.test(main.join(" "))) out.add(10);
    // 11. a street that takes more cars while no block's comfort score or rating moves says that's why the residents hold
    const holds = !c && !p && s.some((j) => traffic(j, r) > traffic(j, def)) && s.every((j) => lvl(j)[1] === lvl(j)[0] && M.edited(S, SLOW_INDEX, e, j) === M.edited(S, SLOW_INDEX, {}, j));
    if (holds && !/more cars don't change its comfort score/.test(whole)) out.add(11);
    return out;
  };

  const verify = (s, r, c, p, moves, t, only) => {
    const def = roleOf[s[0]], all = sum(s), share = (f) => sum(s.filter(f)) / all, name = `${B.name[s[0]]} ${B.cnn[s[0]]}, ${def} to ${r} (${c.toFixed(1)} commutes, ${p.toFixed(1)} residents)`;
    c = Math.round(c); p = printed(p);
    const e = edits(s, r), was = (j) => band(M.edited(S, SLOW_INDEX, {}, j)), is = (j) => band(M.edited(S, SLOW_INDEX, e, j)), lvl = (j) => moves[B.cnn[j]];
    const up = (j) => is(j) > was(j), down = (j) => is(j) < was(j), won = (j) => down(j) && !is(j), lost = (j) => up(j) && !was(j), low = (j) => !is(j);
    const more = (j) => traffic(j, r) > traffic(j, def), fewer = (j) => traffic(j, r) < traffic(j, def), like = (j) => traffic(j, "bike") === traffic(j, "local") && M.stress("bike", B, j) === M.stress("local", B, j);
    const texts = [t.lead, ...t.lines, ...t.details], whole = texts.join(" | ");
    const ok = (yes, why) => assert.ok(yes, `${name}: ${why}\n  ${whole}`);
    const who = (w, x) => (/^(It|This street|this street|this|it|here)$/.test(w) ? x >= 0.95 - 1e-9 : /^(Most|most)/.test(w) ? x > 0.5 : /^[Pp]art/.test(w) ? x > 0 && x <= 0.5 : false);
    const round2 = (x) => { const a = Math.abs(x), q = a < 100 ? 10 : 10 ** (String(Math.round(a)).length - 2); return Math.round(a / q) * q; };
    // more or fewer, with the number, or "Slightly" under 10, and for a gain in residents under 100
    const effect = (word, n, x, least) => ok(x !== 0 && (word === "more") === (x > 0) && (n ? Math.abs(x) >= least && num(n) === round2(x) : Math.abs(x) < least), `the figure should be ${x}`);
    // back at today's score, having lost what our network adds
    const asToday = share((j) => lvl(j)[1] < lvl(j)[0] && Math.abs(lvl(j)[1] - lvl(j)[2]) <= 1), end = only ? "than with our network" : "than without this change";
    const same = (word, x) => ok(who(word, x), `"${word}" for ${(100 * x).toFixed(0)}% of it`);
    // blocks a reason names: how much of the street it says, where the comfort score moves that way
    const moved = (word, less, f) => { ok(p && less === (p < 0), "the way the residents move"); ok(extent(word, sum(s.filter((j) => f(j) && (less ? lvl(j)[1] < lvl(j)[0] : lvl(j)[1] > lvl(j)[0]))), all), `the length in "${word}"`); };

    // the sentence about the street's own rating, taken apart clause by clause
    const rating = (t) => {
      const main = /^Compared with our network, biking( on most of it)? (?:(stays) |goes from )(low stress|stressful \(3\)|most stressful \(4\))(?: to (low stress|stressful \(3\)|most stressful \(4\)))?(, but |, and another |\.)/.exec(t), a = main && BAND[main[3]], b = main && (main[2] ? a : BAND[main[4]]);
      const inMain = main ? (j) => was(j) === a && is(j) === b : () => false;
      if (main) { ok(a !== undefined && b !== undefined, "names a rating"); ok(!main[1] ? s.every(inMain) : share(inMain) > 0.5, "the rating's share"); if (!main[1] || main[5] === ".") ok(main[5] === "." && (!main[1] || !s.some((j) => !inMain(j) && is(j) !== was(j))), "leaves out blocks that change"); }
      const rest = main ? (main[5] === "." ? "" : t.slice(main[0].length)) : t.replace(/^Compared with our network, /, "");
      const clause = [[/ reach(es)? low stress$/, won], [/ stops? being low stress$/, lost], [/ gets? calmer but not low stress$/, (j) => down(j) && !won(j)], [/ gets? more stressful$/, (j) => up(j) && !lost(j)]];
      const got = rest ? rest.replace(/\.$/, "").split(" and ") : [], used = new Set();
      for (const g of got) {
        const k = clause.findIndex(([re]) => re.test(g)); ok(k >= 0 && !used.has(k), `an unknown clause, "${g}"`); used.add(k);
        ok(near(g.replace(clause[k][0], ""), sum(s.filter((j) => clause[k][1](j) && !inMain(j)))), `the length in "${g}"`);
        if (main?.[5] === ", and another ") ok(b > a ? k === 1 || k === 3 : b < a && (k === 0 || k === 2), "another that moves the same way");
      }
      if (rest) clause.forEach(([, f], k) => ok(used.has(k) || !s.some((j) => f(j) && !inMain(j)), "leaves out blocks that change"));
    };
    // why the commute count stays: each reason's own facts. Low-stress blocks only added, or only lost, can't cancel out.
    const steady = ", and more cars don't change its comfort score.";
    const reason = (t) => (t.endsWith(steady) ? () => { ok(!c && !p && s.some(more) && s.every((j) => lvl(j)[1] === lvl(j)[0]), "more cars, and the same comfort score on every block"); return reason(t.replace(steady, "."))(); } : ({
      "some blocks become low stress, others stop, and the commutes come out even.": () => s.some(won) && s.some(lost),
      "no commute depends on the blocks that stop being low stress.": () => s.some(lost) && !s.some(won),
      "the blocks that become low stress connect no more commutes.": () => s.some(won) && !s.some(lost),
      "it's low stress for biking, as with our network.": () => s.every((j) => !was(j) && !is(j)),
      "the same blocks are low stress as with our network.": () => s.every((j) => !was(j) === !is(j)) && s.some(low) && !s.every(low),
      "it isn't low stress with our network either.": () => !c && !p && s.every((j) => was(j) && is(j)),
    })[t.charAt(0).toLowerCase() + t.slice(1)]);
    const part = (w, a) => (/^(it's|that part is)$/.test(w) ? a : w.replace(/ is$/, ""));   // "that part" is the length just named
    const sep = (j) => /[SCP]/.test(B.plan[j]);
    const KNOWN = [
      [/^(?:About ([\d,]+)|Slightly) (more|fewer) commutes have a low-stress bike route (than [a-z ]+)\.$/, (m) => { effect(m[2], m[1], c, 10); ok(m[3] === end, "says what it's set against"); }],
      [/^(?:About ([\d,]+)|Slightly) (more|fewer) residents would be comfortable biking (than [a-z ]+)\.$/, (m) => { effect(m[2], m[1], p, p > 0 ? 100 : 10); ok(m[3] === end, "says what it's set against"); }],
      [/^Our counts don't show a change\.$/, () => ok(!c && !p, "both counts stay")],
      [/^We don't count the cars other streets would send here\.$/, () => ok(r === "through", "a street made through")],
      [/^We don't count where its cars would go\.$/, () => ok(def === "through" && r !== "through", "a through street given another role")],
      [/^As a (local|bike) street, (it|most of it|about (?:[\d.]+ miles|\d+ ft) of it) (gets barriers that keep through cars off|becomes a Slow Street), so (it|that part|most of it|about (?:[\d.]+ miles|\d+ ft) of it) becomes low stress for biking\.$/, (m) => {
        const cause = (j) => traffic(j, r) === (/^gets/.test(m[3]) ? 0.68 : 0.434);
        ok(def === "through" && r === m[1], "a through street given that role"); ok(extent(m[2], sum(s.filter(cause)), all), `the cause's length, "${m[2]}"`);
        ok(sum(s.filter((j) => won(j) && cause(j))) >= 0.95 * sum(s.filter(won)) - 1e-6 && extent(m[4] === "that part" ? m[2] : m[4], sum(s.filter((j) => won(j) && cause(j))), all), `the length that becomes low stress, "${m[4]}"`);
      }],
      [/^Our counts don't change: (.*)$/, (m) => { ok(!c && !p && s.some((j) => is(j) !== was(j)), "neither count moves, and the rating does"); ok(reason(m[1])?.(), `the reason "${m[1]}"`); }],
      [/^The commute count doesn't change\.$/, () => ok(!c && p && s.every((j) => was(j) && is(j)), "only the residents move, and no block is low stress to count")],
      [/^The commute count doesn't change: (.*)$/, (m) => { ok(!c && p, "only the residents move"); ok(reason(m[1])?.(), `the reason "${m[1]}"`); }],
      [/^Biking comfort( on most of it)? is about the same as today(, even with calmer traffic)?; our network would raise it\.$/, (m) => {
        ok(p < 0 && (!m[1] ? asToday >= 0.95 - 1e-9 : asToday > 0.5 && asToday < 0.95), "the score is about today's"); ok(!!m[2] === share((j) => traffic(j, r) === 0.68) > 0.5, "calmer than today"); }],
      [/^Compared with our network, (it|most of it|about (?:[\d.]+ miles|\d+ ft) of it) has (more|fewer) cars, so (it's|that part is|(?:most of it|about (?:[\d.]+ miles|\d+ ft) of it) is) (less|more) comfortable\.$/, (m) => {
        const less = m[4] === "less"; ok(less === (m[2] === "more"), "the cause and the comfort go together");
        ok(extent(m[1], sum(s.filter(less ? more : fewer)), all), `the cause's length, "${m[1]}"`); moved(part(m[3], m[1]), less, less ? more : fewer);
      }],
      [/^(Our network|This change) makes (it|most of it|about (?:[\d.]+ miles|\d+ ft) of it) a new Slow Street; (this change|our network) doesn't, so (it's|that part is|(?:most of it|about (?:[\d.]+ miles|\d+ ft) of it) is) (less|more) comfortable\.$/, (m) => {
        const less = m[5] === "less", cause = (j) => traffic(j, less ? def : r) === 0.434 && traffic(j, less ? r : def) !== 0.434; ok(less === (m[1] === "Our network") && less === (m[3] === "this change"), "who makes it a Slow Street");
        ok(extent(m[2], sum(s.filter(cause)), all), `the Slow Street's length, "${m[2]}"`); moved(part(m[4], m[2]), less, cause);
      }],
      [/^As a bike street, (it|most of it|about (?:[\d.]+ miles|\d+ ft) of it) loses the barriers that keep through cars off local streets, so (it's|that part is|(?:most of it|about (?:[\d.]+ miles|\d+ ft) of it) is) (less comfortable|more stressful) than with our network\.$/, (m) => {
        const lose = (j) => !slow(j) && traffic(j, "local") === 0.68 && traffic(j, "bike") === 1, calm = m[3] === "less comfortable";
        ok(def === "local" && r === "bike" && (calm ? p < 0 : c < 0 && p >= 0), "a local street made a bike street, and a count that falls"); ok(extent(m[1], sum(s.filter(lose)), all), `the barriers' length, "${m[1]}"`);
        ok(extent(part(m[2], m[1]), sum(s.filter((j) => lose(j) && (calm ? lvl(j)[1] < lvl(j)[0] : up(j)))), all), `the length that's worse, "${m[2]}"`);
      }],
      [/^Compared with our network, /, (m, t) => rating(t)],
      [/^Counted with your other changes\.$/, () => ok(!only, "there are other changes")],
      [/^The City's planned separated bikeway is built in either role(?:, on (most of it|about (?:[\d.]+ miles|\d+ ft) of it))?\.$/, (m) => ok(extent(m[1] || "it", sum(s.filter(sep)), all), "the bikeway's length")],
      [/^(It's|Most of it is) a Slow Street in either role\.$/, (m) => { ok(r === "bike" && def === "local", "the Bike role, from Local"); same(m[1] === "It's" ? "it" : "most", share(slow)); }],
      [/^The City (plans no bike route on|hasn't picked a kind of bike route for) (it|most of it), so Bike matches Local there\.$/, (m) => { ok(r === "bike" && def === "local", "the Bike role, from Local"); same(m[2], share((j) => like(j) && (/plans/.test(m[1]) ? !B.plan[j] : B.plan[j] === "U"))); }],
      [/^(?:Compared with today, )?([Tt]his street|[Mm]ost of this street|[Pp]art of this street) (gets busier|gets calmer: diverters \(barriers that make cars turn\) keep through drivers out|gets calmer: it becomes a Slow Street|keeps the car traffic it has today)(; we can't say by how much, so the residents count assumes 4% more cars)?\.(?: SFMTA counted about ([\d,]+) cars a day before it was a Slow Street(?: and ([\d,]+) in 2023)?\.| (We don't know how much traffic would return)\.)?(?: Compared with our network, (it|most of it|about (?:[\d.]+ miles|\d+ ft) of it) has more cars\.)?$/, (m, t) => {
        const f = { "gets busier": (j) => traffic(j, r) > 1 && slow(j) === !m[3], "gets calmer: it becomes a Slow Street": (j) => traffic(j, r) === 0.434, "keeps the car traffic it has today": (j) => traffic(j, r) === 1 }[m[2]] || ((j) => traffic(j, r) === 0.68);
        ok(/today/.test(t), "names today"); same(m[1], share(f));
        const k = SLOW_CARS[B.name[s[0]]];
        if (m[4]) ok(num(m[4]) === round2(k[0]) && (m[5] ? num(m[5]) === round2(k[1]) : !k[1]), "SFMTA's counts");
        ok(!m[6] || !k, "no count to give");
        if (m[7]) ok(extent(m[7], sum(s.filter(more)), all), "how much has more cars"); else ok(!s.some(more) || /has more cars, so|loses the barriers/.test(whole), "says nothing of the cars its default role would spare it");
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
    if (p < 0 && asToday > 0.5) ok(/Biking comfort( on most of it)? is about the same as today|loses the barriers/.test(whole), "says the score is today's");
    if (p < 0 && /gets calmer/.test(whole)) ok(/even with calmer traffic|has more cars|a new Slow Street; this change doesn't|loses the barriers/.test(whole), "squares calmer traffic with the loss");
    // the larger effect leads, both show, and nothing is said twice
    ok(!p || texts.slice(0, 1 + t.lines.length).some((x) => /residents/.test(x)), "the residents show outside Details");
    ok(/residents/.test(t.lead) === Math.abs(p) > Math.abs(c), "the larger effect leads");
    ok(new Set(texts).size === texts.length, "says a thing twice");
    ok(!/\b(from|to|stays) [34]\b/.test(whole), "a stress number without its words");
    if (p && !/, so .* (less|more) comfortable( than with our network)?\.|our network would raise it/.test(whole)) noReason.push(name);
    ok(t.lines.length >= 1, "gives a reason");
    // with neither count moved, the street's own rating leads if it changes, in words, and isn't said again
    const own = !c && !p && s.some((j) => is(j) !== was(j));
    ok(/^Compared with our network, /.test(t.lead) === own, "leads with the street's rating where no count moves");
    ok(!/Cars moved to nearby streets/.test(whole), "says what's beside the figure already");
    const lines = [t.lead, ...t.lines].filter((x) => /(commutes|residents) (have|would)/.test(x)).map((x) => x.replace(/ than without this change/, " than with our network"));
    const panel = W.total(c, p, false), want = !lines.length ? "Our counts don't show a change." : !c ? `${lines[0]} The commute count doesn't change.` : lines.map((x) => (lines.length > 1 && /commutes/.test(x) ? x.replace(/ than with our network/, "") : x)).join(" "); ok(panel === want, `the panel says "${panel}"`);
    cards++;
  };

  // The words for one change. The page writes the plan's bikeway after the
  // street's own reason. today is what the card took before moves, so this file can read an older one too.
  const words = (q, only) => { const [c, p, moves] = counts[q]; const t = W.change(...all[q], { commutes: Math.round(c), people: p, only, moves, today: Object.fromEntries(Object.entries(moves).filter(([, m]) => Math.abs(m[1] - m[2]) <= 1).map(([k]) => [k, 1])) }), lane = W.bikeway?.(all[q][0]); return { ...t, lines: t.lines.concat(lane || []) }; };
  // First the eleven things no card may get wrong, on every card, all counted before any fails.
  const bad = Object.fromEntries(Array.from({ length: 11 }, (_, k) => [k + 1, []])), any = new Set();
  all.forEach(([s, r], q) => { for (const only of [true, false]) for (const k of faults(s, r, Math.round(counts[q][0]), printed(counts[q][1]), counts[q][2], words(q, only))) { bad[k].push(`${B.name[s[0]]} ${B.cnn[s[0]]} to ${r}`); any.add(q + "" + only); } });
  const RULES = { 1: "name a cause that didn't change", 2: "move a count on a street they call too stressful either way", 3: "compare with two things without naming each",
    4: "leave out the plan's separated bikeway", 5: "lower a count without saying the barriers go", 6: "leave out the cars other streets would send", 7: "leave out the 4% more cars", 8: "say a stretch isn't a Slow Street",
    9: "take a street's through traffic without one reason in the main text", 10: "leave out where a through street's cars go, or say it of another", 11: "take more cars without saying why the residents hold" };
  for (const k of Object.keys(RULES)) console.log(`${bad[k].length} of ${2 * all.length} cards ${RULES[k]}${bad[k].length ? `: ${[...new Set(bad[k])].slice(0, 6).join("; ")}` : ""}`);
  assert.equal(any.size, 0, `${any.size} of ${2 * all.length} cards fail one of the eleven rules`);

  const wrong = [];
  all.forEach(([s, r], q) => {
    const [c, p, moves] = counts[q];
    for (const only of [true, false]) try { verify(s, r, c, p, moves, words(q, only), only); } catch (e) { wrong.push(e.message); }
  });
  // What a card adds before any change: the plan's separated bikeway, where the street's reason doesn't name it, and in the
  // two bike views the street's rating today and with our network, in words with its number.
  let lanes = 0;
  for (const s of OPEN) {
    const name = `${B.name[s[0]]} ${B.cnn[s[0]]}`, all = sum(s), sep = s.filter((j) => /[SCP]/.test(B.plan[j])), told = W.plans(s, S.rules.loc);
    const m = /^ The City's plan has a separated bikeway on (it|most of it|about .* of it)\.$/.exec(told);
    if (sep.length ? !m || !extent(m[1], sum(sep), all) : told) wrong.push(`${name}: "${told}"`); if (told) lanes++;
    if (sep.length && W.plans(s, S.rules["art-sep"])) wrong.push(`${name}: says the bikeway twice`);
    for (const [when, rate] of [["today", (j) => B.today[j]], ["with our network", (j) => M.edited(S, SLOW_INDEX, {}, j)]]) {
      const t = W.rating(s, rate, when), on = s.filter((j) => rate(j) !== null), parts = [...t.matchAll(/(low stress \((?:1|2|1 or 2)\)|stressful \(3\)|most stressful \(4\))(?: on (most of it|[\d.]+ miles|\d+ ft))?/g)];
      const has = (w) => on.filter((j) => (/^low/.test(w) ? rate(j) <= 2 : rate(j) === +/\d/.exec(w)[0])), len = sum(on), lows = [...new Set(has("low").map(rate))];
      const right = parts.length && t.startsWith(`Biking ${when}: `) && t.endsWith(".") && parts.every(([, w, x]) => { const l = sum(has(w)); return (!x ? l >= 0.95 * len - 1e-6 && parts.length === 1 : x === "most of it" ? l > 0.5 * len : near(x, l)) && (!/^low/.test(w) || (/or/.test(w) ? lows.length === 2 : lows.join() === /\d/.exec(w)[0])); })
        && (!parts[0][2] || Math.abs(parts.reduce((x, [, w]) => x + sum(has(w)), 0) - len) < 1);
      if (!(on.length ? right : t === `Biking ${when}: not rated.`)) wrong.push(`${name}: "${t}"`);
    }
  }
  for (const n of ["FOLSOM ST", "HOWARD ST"]) assert.ok(OPEN.some((s) => B.name[s[0]] === n && roleOf[s[0]] === "local" && W.plans(s, S.rules[B.why[s[0]]])), `${n}'s card names its bikeway before any change`);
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
  // Dolores made through: 2 residents print as zero, so nothing changes, and 5 are "slightly fewer".
  const dq = all.findIndex(([s, r]) => B.name[s[0]] === "DOLORES ST" && roleOf[s[0]] === "local" && r === "through" && s.length > 5), dol = (people) => W.change(...all[dq], { commutes: 0, people, only: true, moves: counts[dq][2] });
  for (const p of [0, -2, 4]) {
    assert.match(dol(p).lead, /^Compared with our network, biking /, `${p} residents leads with the street's rating`); assert.ok(dol(p).lines.some((x) => /^Our counts don't change: /.test(x)) && !/residents would/.test(JSON.stringify(dol(p))), JSON.stringify(dol(p)));
    assert.equal(W.total(0, p, false), "Our counts don't show a change.");
  }
  assert.equal(dol(-5).lead, "Slightly fewer residents would be comfortable biking than with our network."); assert.match(W.total(0, -5, false), /^Slightly fewer residents/);
  // The card a reviewer read: Page's residents lead, and its commutes follow.
  const pq = all.findIndex(([s, r]) => B.name[s[0]] === "PAGE ST" && r === "through" && s.length > 5), pg = words(pq, true);
  assert.deepEqual([pg.lead, pg.lines.includes("About 20 fewer commutes have a low-stress bike route than with our network.")], ["About 340 fewer residents would be comfortable biking than with our network.", true], JSON.stringify(pg));
  assert.match(W.total(...counts[pq].slice(0, 2).map(Math.round), false), /^About 340 fewer residents .* About 20 fewer commutes have/);
  console.log(`street-roles-card-test: ok, ${cards} cards for ${OPEN.length} streets and ${grey} greyed-out Bike roles, ${kinds.size} kinds of sentence, ${lanes} streets that name a separated bikeway; ${new Set(noReason).size} changes move the residents with no reason to give`);
  if (process.argv.includes("--cards")) {   // random cards with the blocks behind them, to read by eye
    let seed = +process.argv[process.argv.indexOf("--cards") + 1]; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647, moving = all.map((_, q) => q).filter((q) => Math.round(counts[q][0]) || Math.round(counts[q][1]));
    for (let k = 0; k < 40; k++) {
      const q = k % 4 ? moving[Math.floor(rand() * moving.length)] : Math.floor(rand() * all.length), [s, r] = all[q], e = edits(s, r), t = words(q, true), by = {};
      s.forEach((j) => { const m = counts[q][2][B.cnn[j]], k = `plan ${B.plan[j] || "-"}${slow(j) ? " slow" : ""}, rated ${M.edited(S, SLOW_INDEX, {}, j)}>${M.edited(S, SLOW_INDEX, e, j)}, cars ${traffic(j, roleOf[j]).toFixed(2)}>${traffic(j, r).toFixed(2)}, comfort ${m[0]}>${m[1]} (today ${m[2]})`; by[k] = (by[k] || 0) + ft(j); });
      console.log(`\n${k + 1}. ${B.name[s[0]]} ${B.cnn[s[0]]} ${roleOf[s[0]]} to ${r}: ${counts[q][0].toFixed(0)} commutes, ${counts[q][1].toFixed(1)} residents\n   ${[t.lead, ...t.lines, "/", ...t.details].join(" ")}\n${Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, f]) => `     ${Math.round(f)} ft: ${k}`).join("\n")}`);
    }
  }
}
