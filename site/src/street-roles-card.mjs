// The words on a street's card on the Street Roles map: why Bike is greyed out, what a change does to the two citywide
// counts, and why. They live here, apart from the page, so tests/street-roles-card-test.mjs can read every sentence
// for every street and role and check it against the numbers it's about.

/**
 * ES5, because the page inlines its source as it stands. S is streets.json, C the page's config (slow, slowCars,
 * closed, way), M the model (street-roles.mjs). A stretch is a list of block indexes, and res is what a change does to
 * the citywide counts: {commutes, people, only, today}, only false when the reader has changed other streets too, and
 * today by CNN the changed blocks whose comfort score is then what it is today, give or take a point. Both counts are
 * set against our network, not today: a planned Slow Street the reader turns local loses the gain, not today's comfort.
 */
export function cardWords(S, C, M) {
  var B = S.blocks, BANDS = ["low stress", "stressful (3)", "most stressful (4)"], NUMBERS = ["low stress", "3", "4"], AS = { through: "a through", local: "a local", bike: "a bike" };
  // How busy each kind of change leaves a block, least first (street-roles.py role_effect()).
  var BUSY = { slow: 1, local: 2, same: 3, through: 4, back: 5 };
  function len1(j) { return B.ft[j] / (S.half.charAt(j) === "1" ? 2 : 1); }
  function def(j) { return S.roles[B.role[j]]; }
  function band(s) { return s === null ? -1 : s <= 2 ? 0 : s === 3 ? 1 : 2; }
  function isSlow(j) { return S.slow.charAt(j) === "1"; }
  function sum(sel, test) { return sel.reduce(function (t, j) { return t + (!test || test(j) ? len1(j) : 0); }, 0); }
  function part(sel, test) { return sum(sel, test) / sum(sel); }
  function dist(ft) { return ft < 1000 ? Math.max(10, Math.round(ft / 10) * 10) + " ft" : (ft / 5280).toFixed(1) + " miles"; }
  function cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); }
  function sig2(n) { var p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(n) || 1)) - 1)); return (Math.round(n / p) * p).toLocaleString("en-US"); }
  // What a role does to one block's cars, by the build's own rule: a Slow Street today keeps its traffic unless it goes
  // through ("back"); diverters thin a local street's; the model moves no cars to the streets beside it.
  function carsOn(role, j) {
    var p = B.plan[j];
    return role === "through" ? (isSlow(j) ? "back" : "through") : isSlow(j) ? "same" : role === "local" || !p || p === "U" ? "local"
      : p === "H" && !B.muni[j] && B.dir[j] < 2 && B.mph[j] <= 25 ? "slow" : "same";
  }
  // The feet each kind covers, and the kind that covers most.
  function kinds(sel, role) {
    var ft = {}, top = null;
    sel.forEach(function (j) { var k = carsOn(role, j); ft[k] = (ft[k] || 0) + len1(j); if (!top || ft[k] > ft[top]) top = k; });
    return { ft: ft, top: top, share: ft[top] / sum(sel) };
  }
  // The feet busier, or calmer, than with the street's default role.
  function busier(sel, role) { return sum(sel, function (j) { return BUSY[carsOn(role, j)] > BUSY[carsOn(def(j), j)]; }); }
  function calmer(sel, role) { return sum(sel, function (j) { return BUSY[carsOn(role, j)] < BUSY[carsOn(def(j), j)]; }); }
  function some(sel, ft) { return ft >= 0.95 * sum(sel) ? "It" : ft > 0.5 * sum(sel) ? "Most of it" : "About " + dist(ft) + " of it"; }
  // ---- cars, against today, then against the default role ----
  function cars(sel, role, compared) {
    var k = kinds(sel, role), who = k.share >= 0.95 ? "This street" : k.share > 0.5 ? "Most of this street" : "Part of this street", more = busier(sel, role), c = C.slowCars[B.name[sel[0]]];
    var now = k.top === "back" ? who + " gets busier. " + (c ? "SFMTA counted about " + sig2(c[0]) + " cars a day before it was a Slow Street" + (c[1] ? " and " + sig2(c[1]) + " in 2023." : ".") : "We don't know how much traffic would return.")
      : who + (k.top === "through" ? " gets busier; we can't say by how much." : k.top === "local" ? " gets calmer: diverters (barriers that make cars turn) keep through drivers out."
        : k.top === "slow" ? " gets calmer: it becomes a Slow Street." : " keeps the car traffic it has today.");
    return now + (more && !compared ? " As " + AS[def(sel[0])] + " street, " + (more > 0.5 * sum(sel) ? "it" : dist(more) + " of it") + " would have fewer cars." : "");
  }
  // Why the residents' count moves: back to today's score, without what our network adds, or more or fewer cars than
  // with the default role.
  function why(sel, role, people, today) {
    var at = people < 0 && today ? part(sel, function (j) { return today[B.cnn[j]]; }) : 0;
    if (at > 0.5) return "Biking comfort" + (at >= 0.95 ? "" : " on most of it") + " is about the same as today" + (part(sel, function (j) { return carsOn(role, j) === "local"; }) > 0.5 ? ", even with calmer traffic" : "")
      + "; our network would raise it." + (role === "through" ? " Cars that would move here aren't counted." : "");
    var ft = people < 0 ? busier(sel, role) : calmer(sel, role);
    return !ft ? "" : some(sel, ft) + " has " + (people < 0 ? "more" : "fewer") + " cars than as " + AS[def(sel[0])] + " street, so it's " + (people < 0 ? "less" : "more") + " comfortable.";
  }
  // ---- the Bike role ----
  function same(j) { return carsOn("bike", j) === carsOn("local", j) && M.stress("bike", B, j) === M.stress("local", B, j); }
  // Why Bike does what Local does on a block, most common first: the plan has no route there, or no kind of route yet,
  // or it's a Slow Street already and keeps its cars in both.
  function sameWhy(sel) {
    var on = sel.filter(same), none = part(on, function (j) { return !B.plan[j]; }), open = part(on, function (j) { return B.plan[j] === "U"; });
    return none > 0.5 ? "the City plans no bike route on most of it." : open > 0.5 ? "the City hasn't picked its kind of bike route." : none + open > 0.5 ? "the City has no set plan for most of it."
      : "it's a Slow Street in both.";
  }
  function noBike(sel) {
    return !sel.some(function (j) { return B.plan[j]; }) ? "Bike: the City plans no route here." : part(sel, same) >= 0.95 ? "Bike would match Local: " + sameWhy(sel) : "";
  }
  function bikeAdds(sel) {
    var like = part(sel, same), k = kinds(sel, "bike"), sep = part(sel, function (j) { return /[SCP]/.test(B.plan[j]); }), slow = part(sel, isSlow);
    if (like > 0.5) return "Bike matches Local " + (like >= 0.95 ? "here: " : "on most of it: ") + sameWhy(sel);
    if (slow > 0.5) return "Bike keeps " + (slow >= 0.95 ? "it" : "most of it") + " a Slow Street.";
    if (k.top === "slow" && k.share > 0.5) return "Bike makes " + (k.share >= 0.95 ? "this" : "most of this") + " a Slow Street, with fewer cars than Local.";
    if (k.top === "same" && k.share > 0.5) return sep > 0.5 ? "Bike keeps today's cars, and the plan's separated bikeway keeps bikes apart from them." : "Bike keeps today's cars: it adds no diverters on busy streets or Muni lines.";
    return "Bike follows the City's plan, which changes from block to block.";
  }
  // ---- the street's own bike rating with our network, from its default role to the one picked ----
  function rides(sel, role) {
    var r = { all: 0, pair: {}, now: [0, 0, 0], up: 0, down: 0, won: 0, lost: 0 };
    sel.forEach(function (j) {
      var e = {}; if (role !== def(j)) e[B.cnn[j]] = role;
      var a = band(M.edited(S, C.slow, {}, j)), b = band(M.edited(S, C.slow, e, j)), ft = len1(j), k = a + "" + b;
      if (a < 0 || b < 0) return;
      r.all += ft; r.pair[k] = (r.pair[k] || 0) + ft; r.now[b] += ft;
      if (b > a) r.up += ft; if (b < a) r.down += ft;
      if (a && !b) r.won += ft; if (!a && b) r.lost += ft;
    });
    return r;
  }
  // full: every rating in words, for the sentence that leads the card.
  function ride(r, full) {
    var SHORT = full ? BANDS : NUMBERS;
    var top = Object.keys(r.pair).sort(function (a, z) { return r.pair[z] - r.pair[a]; })[0], a = +top.charAt(0), b = +top.charAt(1), ft = r.pair[top], out = [];
    if (ft === r.all) return "For biking, it " + (a === b ? "stays " + BANDS[a] : "goes from " + BANDS[a] + " to " + BANDS[b]) + ".";
    var goes = a === b ? "stays " + SHORT[a] : "goes from " + SHORT[a] + " to " + SHORT[b];   // with more to say, a stressful rating is its number
    if (ft <= 0.5 * r.all && !r.up && !r.down) return "";   // a mix of ratings that all stay
    var most = ft > 0.5 * r.all, won = r.won - (most && a && !b ? ft : 0), lost = r.lost - (most && !a && b ? ft : 0);
    var worse = r.up - r.lost - (most && a && b > a ? ft : 0), better = r.down - r.won - (most && b && b < a ? ft : 0);
    if (won) out.push(dist(won) + " reach" + (won < 1000 ? "es" : "") + " low stress");
    if (lost) out.push(dist(lost) + " stop" + (lost < 1000 ? "s" : "") + " being low stress");
    if (better) out.push(dist(better) + " get" + (better < 1000 ? "s" : "") + " calmer but not low stress");
    if (worse) out.push(dist(worse) + " get" + (worse < 1000 ? "s" : "") + " more stressful");
    // the rest moves the same way as most of it, or another way
    var along = a < b ? !won && !better : a > b && !lost && !worse;
    return "For biking, " + (most ? "most of it " + goes + (out.length ? along ? ", and another " : ", but " : "") : "") + out.join(" and ") + ".";
  }
  // Why a change leaves the commute count where it was.
  function noChange(r) {
    return r.won && r.lost ? "some blocks open for biking and others close, and the commutes even out."
      : r.lost ? "other low-stress streets connect the same trips."
      : r.won ? "its calmer blocks complete no new route."
      : r.now[0] === r.all ? "it stays low stress for biking either way."
      : !r.now[0] ? "it's too stressful for biking either way."
      : !r.up && !r.down ? "the same blocks stay too stressful for biking."
      : r.up && r.down ? "the blocks that change don't become low stress."
      : r.up ? "the blocks that get more stressful weren't low stress before."
      : r.now[0] > 0.5 * r.all ? "most of it is already low stress, and the calmer blocks don't get there."
      : "some blocks get calmer, but none of them reaches low stress.";
  }
  // ---- the two counts ----
  // Small counts are round ones, since the model isn't good to the person. A gain in residents under 100 gets no number
  // at all: calming a busy street puts its cars nowhere, so a gain that small could be a loss.
  function about(x, least) { var a = Math.abs(x); return (a < least ? "Slightly " : "About " + (a < 100 ? Math.round(a / 10) * 10 : sig2(a)) + " ") + (x > 0 ? "more " : "fewer "); }
  // What both counts are set against. The residents' line says it, or the commutes' where residents don't move.
  function against(only) { return only ? " than with our network." : " than without this change."; }
  function commutes(c, end) { return !c ? "The commute count doesn't change." : about(c, 10) + "commutes have a low-stress bike route" + end; }
  function people(p, end) { return !p ? "" : about(p, p > 0 ? 100 : 10) + "residents would be comfortable biking" + end; }
  // Both effects, the larger first.
  function effects(c, p, only) {
    if (!c && !p) return ["Our counts don't show a change."];
    var end = against(only), both = [commutes(c, p ? "." : end), people(p, end)];
    return (Math.abs(p) > Math.abs(c) ? both.reverse() : both).filter(Boolean);
  }
  function change(sel, role, res) {
    var r = rides(sel, role), e = effects(res.commutes, res.people, res.only), led = Math.abs(res.people) > Math.abs(res.commutes), lines = [], gone = role === "through" && !r.lost;
    // With neither count moved, what a change does to the street's own rating is the news, so it leads.
    var own = !res.commutes && !res.people && (r.up || r.down), said = !!own;
    var because = role === "bike" ? bikeAdds(sel) : led ? why(sel, role, res.people, res.today) : "";
    if (because && !(role === "local" && res.people > 0)) lines.push(because);   // Details says how Local gets calmer
    if (role === "bike" && led && res.people < 0) lines = lines.concat(why(sel, role, res.people, res.today) || []);
    // Neither count follows cars onto a street made through, so a count that doesn't move says that, not that all is well.
    if (led) lines.push(res.commutes ? e[1] : "The commute count doesn't change" + (!gone ? ": " + noChange(r) : /aren't counted/.test(because) ? ", for the same reason." : ": it leaves out cars that would move here."));
    else if (role === "through" && !res.people) {
      if (res.commutes) { lines.push(ride(r)); said = true; }
      lines.push(res.commutes ? "The residents count can't show this: it leaves out cars that would move here." : (own ? "Our counts don't change. " : "") + "They leave out cars that would move here.");
    } else {
      if (e[1]) lines.push(e[1]);
      if (own) lines.push("Our counts don't change" + (because ? "." : ": " + noChange(r)));
      else if (!res.commutes) { if (!because) lines.push(cap(noChange(r))); }
      else if (!because && !e[1]) { lines.push(ride(r)); said = true; }   // with both counts to read, it waits in Details
    }
    if (!res.only) lines.push("Counted with your other changes.");
    var score = !led && res.people < 0 ? why(sel, role, res.people, res.today) : "";   // a smaller loss says so in Details
    return { lead: own ? ride(r, true) : e[0], lines: lines, details: [cars(sel, role, /more cars than/.test(because))].concat(/today/.test(score) ? score : [], !said && (r.up || r.down || gone) ? ride(r) || [] : []) };
  }
  // All the reader's changes together, for the panel.
  function total(c, p, several) { var e = effects(c, p, true); if (several) e[0] = "Together, " + e[0].charAt(0).toLowerCase() + e[0].slice(1); return e.join(" "); }
  return { len1: len1, isSlow: isSlow, part: part, cap: cap, sig2: sig2, dist: dist, carsOn: carsOn, busier: busier, calmer: calmer, rides: rides, noBike: noBike, change: change, total: total };
}

export const CARD_SRC = cardWords.toString();
