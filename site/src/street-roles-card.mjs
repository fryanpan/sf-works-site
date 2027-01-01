// The words on a street's card on the Street Roles map: why Bike is greyed out, what a change does to the two citywide
// counts, and why. They live here, apart from the page, so tests/street-roles-card-test.mjs can read every sentence
// for every street and role and check it against the numbers it's about.

/**
 * ES5, because the page inlines its source as it stands. S is streets.json, C the page's config (slow, slowCars,
 * closed, way, busier: the percent the residents count adds to a through street's cars), M the model (street-roles.mjs). A stretch is a list of block indexes, and res is what a change does to
 * the citywide counts: {commutes, people, only, moves}, only false when the reader has changed other streets too, and
 * moves by CNN each changed block's comfort score with our network, after the change and today, in whole percent. Both
 * counts are set against our network, not today: a planned Slow Street the reader turns local loses the gain, not
 * today's comfort.
 *
 * Every reason is read off the blocks: which ones change rating or comfort score, and what differs on those same blocks
 * between the two roles. Where nothing on them differs that the card can name, it gives the result and no reason.
 * Each comparison names what it's set against: our network, or today.
 */
export function cardWords(S, C, M) {
  var B = S.blocks, BANDS = ["low stress", "stressful (3)", "most stressful (4)"];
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
  // Whether a role leaves a block busier (above 0) or calmer (below) than its default role does.
  function shift(role, j) { return BUSY[carsOn(role, j)] - BUSY[carsOn(def(j), j)]; }
  function some(sel, ft) { return ft >= 0.95 * sum(sel) ? "it" : ft > 0.5 * sum(sel) ? "most of it" : "about " + dist(ft) + " of it"; }
  // ---- cars, against today, then against the default role ----
  function cars(sel, role, compared) {
    var k = kinds(sel, role), who = k.share >= 0.95 ? "this street" : k.share > 0.5 ? "most of this street" : "part of this street", more = sum(sel, function (j) { return shift(role, j) > 0; }), c = C.slowCars[B.name[sel[0]]];
    var now = k.top === "same" ? cap(who) + " keeps the car traffic it has today." : "Compared with today, " + who + (k.top === "back" ? " gets busier. " + (c ? "SFMTA counted about " + sig2(c[0]) + " cars a day before it was a Slow Street" + (c[1] ? " and " + sig2(c[1]) + " in 2023." : ".") : "We don't know how much traffic would return.")
      : k.top === "through" ? " gets busier; we can't say by how much, so the residents count assumes " + C.busier + "% more cars." : k.top === "local" ? " gets calmer: diverters (barriers that make cars turn) keep through drivers out." : " gets calmer: it becomes a Slow Street.");
    return now + (more && !compared ? " Compared with our network, " + some(sel, more) + " has more cars." : "");
  }
  // Why the residents' count moves, from the blocks whose comfort score moves the same way: back to today's score,
  // without what our network adds; a Slow Street won or lost; or more or fewer cars. No cause on them, no reason.
  function why(sel, role, people, moves) {
    var of = function (j) { return moves && moves[B.cnn[j]] || [0, 0, 0]; }, less = people < 0;
    var on = sel.filter(function (j) { var m = of(j); return less ? m[1] < m[0] : m[1] > m[0]; }), at = !less ? 0 : part(sel, function (j) { var m = of(j); return m[1] < m[0] && Math.abs(m[1] - m[2]) <= 1; });
    if (at > 0.5) return "Biking comfort" + (at >= 0.95 ? "" : " on most of it") + " is about the same as today" + (part(sel, function (j) { return carsOn(role, j) === "local"; }) > 0.5 ? ", even with calmer traffic" : "") + "; our network would raise it.";
    var isNew = function (j) { return (carsOn(role, j) === "slow") !== (carsOn(def(j), j) === "slow"); }, moved = function (j) { return less ? shift(role, j) > 0 : shift(role, j) < 0; };
    // how much of the street the cause is on, then how much of it scores lower or higher there
    var so = function (cause, words) {
      var a = some(sel, sum(sel, cause)), b = some(sel, sum(on, cause));
      return "Compared with our network, " + a + words + ", so " + (a === b ? "it's" : b + " is") + (less ? " less" : " more") + " comfortable.";
    };
    if (sum(on, isNew) >= 0.95 * sum(on)) {
      var a = some(sel, sum(sel, isNew)), b = some(sel, sum(on, isNew)), makes = " " + a + " a new Slow Street; ";
      return (less ? "Our network makes" + makes + "this change" : "This change makes" + makes + "our network") + " doesn't, so " + (a !== b ? b + " is" : a === "it" ? "it's" : "that part is") + (less ? " less" : " more") + " comfortable.";
    }
    return on.some(moved) ? so(moved, " has " + (less ? "more" : "fewer") + " cars") : "";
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
  // The plan's separated bikeway is there whatever a street's role, so the card says so on every change to a street with one.
  function planned(j) { return /[SCP]/.test(B.plan[j]); }
  function bikeway(sel) {
    var ft = sum(sel, planned), on = some(sel, ft);
    return !ft ? "" : "The City's planned separated bikeway is built in either role" + (on === "it" ? "." : ", on " + on + ".");
  }
  // The same on a card before any change, where the street's reason doesn't name the bikeway already.
  function plans(sel, why) {
    var ft = sum(sel, planned);
    return !ft || /separated bikeway|protected bike lane/.test(why) ? "" : " The City's plan has a separated bikeway on " + some(sel, ft) + ".";
  }
  // What else the Bike role leaves as it is on a local street, on most of it.
  function bikeKeeps(sel) {
    var no = part(sel, function (j) { return same(j) && !B.plan[j]; }), open = part(sel, function (j) { return same(j) && B.plan[j] === "U"; }), slow = part(sel, isSlow);
    if (def(sel[0]) !== "local") return "";
    return slow > 0.5 ? cap(slow >= 0.95 ? "it's" : "most of it is") + " a Slow Street in either role."
      : no > 0.5 ? "The City plans no bike route on " + (no >= 0.95 ? "it" : "most of it") + ", so Bike matches Local there." : open > 0.5 ? "The City hasn't picked a kind of bike route for " + (open >= 0.95 ? "it" : "most of it") + ", so Bike matches Local there." : "";
  }
  // Why a local street made a bike street can lower a count: local streets get barriers against through cars, and this
  // kind of bike street doesn't. From the blocks that lose them, and those of them that score or rate worse for it.
  function barriers(sel, role, c, p, moves) {
    if (role !== "bike" || def(sel[0]) !== "local" || !(p < 0 || c < 0)) return "";
    var lose = function (j) { return carsOn("local", j) === "local" && carsOn("bike", j) === "same"; };
    var worse = sum(sel, function (j) {
      var m = moves && moves[B.cnn[j]] || [0, 0, 0], e = {}; e[B.cnn[j]] = role;
      return lose(j) && (p < 0 ? m[1] < m[0] : band(M.edited(S, C.slow, e, j)) > band(M.edited(S, C.slow, {}, j)));
    }), a = some(sel, sum(sel, lose)), b = some(sel, worse);
    return !worse ? "" : "As a bike street, " + a + " loses the barriers that keep through cars off local streets, so " + (a !== b ? b + " is" : a === "it" ? "it's" : "that part is") + (p < 0 ? " less comfortable" : " more stressful") + " than with our network.";
  }
  // The street's rating in one view, in words with its number: rate gives a block's, or null where it has none.
  function rating(sel, rate, when) {
    var ft = [0, 0, 0], has = {}, all = 0;
    sel.forEach(function (j) { var s = rate(j), b = band(s); if (b < 0) return; ft[b] += len1(j); all += len1(j); if (!b) has[s] = 1; });
    var low = Object.keys(has), name = ["low stress (" + (low.length > 1 ? "1 or 2" : low[0]) + ")", BANDS[1], BANDS[2]];
    var order = [0, 1, 2].filter(function (b) { return ft[b]; }).sort(function (a, z) { return ft[z] - ft[a]; }), top = order[0];
    if (!all) return "Biking " + when + ": not rated.";
    if (ft[top] >= 0.95 * all) return "Biking " + when + ": " + name[top] + ".";
    var parts = order.map(function (b, k) { return name[b] + " on " + (!k && ft[b] > 0.5 * all ? "most of it" : dist(ft[b])); });
    return "Biking " + when + ": " + parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] + ".";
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
  function ride(r) {
    if (!r.up && !r.down) return "";
    var top = Object.keys(r.pair).sort(function (a, z) { return r.pair[z] - r.pair[a]; })[0], a = +top.charAt(0), b = +top.charAt(1), ft = r.pair[top], out = [], than = "Compared with our network, ";
    var goes = a === b ? "stays " + BANDS[a] : "goes from " + BANDS[a] + " to " + BANDS[b];
    if (ft === r.all) return than + "biking " + goes + ".";
    var most = ft > 0.5 * r.all, won = r.won - (most && a && !b ? ft : 0), lost = r.lost - (most && !a && b ? ft : 0);
    var worse = r.up - r.lost - (most && a && b > a ? ft : 0), better = r.down - r.won - (most && b && b < a ? ft : 0);
    if (won) out.push(dist(won) + " reach" + (won < 1000 ? "es" : "") + " low stress");
    if (lost) out.push(dist(lost) + " stop" + (lost < 1000 ? "s" : "") + " being low stress");
    if (better) out.push(dist(better) + " get" + (better < 1000 ? "s" : "") + " calmer but not low stress");
    if (worse) out.push(dist(worse) + " get" + (worse < 1000 ? "s" : "") + " more stressful");
    // the rest moves the same way as most of it, or another way
    var along = a < b ? !won && !better : a > b && !lost && !worse;
    return than + (most ? "biking on most of it " + goes + (out.length ? along ? ", and another " : ", but " : "") : "") + out.join(" and ") + ".";
  }
  // Why a change leaves the commute count where it was. A commute counts only on low-stress blocks, so the count can't
  // move unless some block becomes or stops being one.
  function noChange(r) {
    return r.won && r.lost ? "some blocks become low stress, others stop, and the commutes come out even."
      : r.lost ? "no commute depends on the blocks that stop being low stress."
      : r.won ? "the blocks that become low stress connect no more commutes."
      : r.now[0] === r.all ? "it's low stress for biking, as with our network."
      : r.now[0] ? "the same blocks are low stress as with our network."
      : "it isn't low stress with our network either.";
  }
  // ---- the two counts ----
  // Small counts are round ones, since the model isn't good to the person. A gain in residents under 100 gets no number
  // at all: calming a busy street puts its cars nowhere, so a gain that small could be a loss.
  function about(x, least) { var a = Math.abs(x); return (a < least ? "Slightly " : "About " + (a < 100 ? Math.round(a / 10) * 10 : sig2(a)) + " ") + (x > 0 ? "more " : "fewer "); }
  // A change in residents the card would print as zero, to the nearest 10, is no change.
  function residents(p) { return Math.abs(p) < 5 ? 0 : Math.round(p); }
  // What both counts are set against. The residents' line says it, or the commutes' where residents don't move.
  function against(only) { return only ? " than with our network." : " than without this change."; }
  function commutes(c, end) { return !c ? "The commute count doesn't change." : about(c, 10) + "commutes have a low-stress bike route" + end; }
  function people(p, end) { return !p ? "" : about(p, p > 0 ? 100 : 10) + "residents would be comfortable biking" + end; }
  // Both effects, the larger first.
  function effects(c, p, only) {
    p = residents(p);
    if (!c && !p) return ["Our counts don't show a change."];
    var end = against(only), both = [commutes(c, p ? "." : end), people(p, end)];
    return (Math.abs(p) > Math.abs(c) ? both.reverse() : both).filter(Boolean);
  }
  // Neither count follows cars from one street to another, so a card for a street made through says whose cars it leaves
  // out, and so does one for a through street that takes another role. It's its own line: something left out, not why a
  // count moves or stays.
  var LEFT = "We don't count the cars other streets would send here.", GONE = "We don't count where its cars would go.";
  // Why a through street with another role gains commutes: the blocks that become low stress, where what makes them so is
  // the barriers a local street gets, or being a new Slow Street. Nothing where the blocks don't say.
  function calmer(sel, role) {
    if (role === "through" || def(sel[0]) !== "through") return "";
    var e = {}; sel.forEach(function (j) { e[B.cnn[j]] = role; });
    var won = sel.filter(function (j) { return band(M.edited(S, C.slow, {}, j)) > 0 && band(M.edited(S, C.slow, e, j)) === 0; }), kind = kinds(won, role);
    if (!won.length || kind.share < 0.95 || (kind.top !== "local" && kind.top !== "slow")) return "";
    var on = function (j) { return carsOn(role, j) === kind.top; }, a = some(sel, sum(sel, on)), b = some(sel, sum(won, on));
    return "As a " + role + " street, " + a + (kind.top === "local" ? " gets barriers that keep through cars off" : " becomes a Slow Street") + ", so " + (a !== b ? b : a === "it" ? "it" : "that part") + " becomes low stress for biking.";
  }
  // A street that takes more cars and scores the same on every block: that's why the residents' count holds.
  function steady(sel, role, moves) {
    return !!moves && sel.some(function (j) { return shift(role, j) > 0; }) && sel.every(function (j) { var m = moves[B.cnn[j]]; return m && m[1] === m[0]; });
  }
  function change(sel, role, res) {
    var r = rides(sel, role), c = res.commutes, p = residents(res.people), led = Math.abs(p) > Math.abs(c), lines = [];
    // With neither count moved, what a change does to the street's own rating is the news, so it leads.
    var rated = ride(r), own = !c && !p && !!rated, lost = barriers(sel, role, c, p, res.moves), because = p && !(lost && p < 0) ? why(sel, role, p, res.moves) : "", than = against(res.only), was = def(sel[0]);
    // a through street given another role has one reason, right under the result: for the count that leads, where it has one
    var calm = calmer(sel, role), first = was !== "through" || role === "through" || (!c && !p) ? "" : led ? because || calm || rated : calm || rated || because;
    if (lost) lines.push(lost);
    if (first) lines.push(first);
    else if (led && because) lines.push(because);
    // on a street that gains or loses residents, it doesn't add that the street isn't low stress either way
    if (led) lines.push(c ? commutes(c, than) : "The commute count doesn't change" + (r.won || r.lost || r.now[0] ? ": " + noChange(r) : "."));
    else if (c) { if (p) lines.push(people(p, than)); else if (!first) lines.push(rated); }
    else lines.push(own ? "Our counts don't change: " + noChange(r) : cap(noChange(r)).replace(/\.$/, steady(sel, role, res.moves) ? ", and more cars don't change its comfort score." : "."));
    lines = lines.concat(role === "bike" && bikeKeeps(sel) || [], role === "through" ? LEFT : was === "through" ? GONE : []);
    if (!res.only) lines.push("Counted with your other changes.");
    return { lead: own ? rated : led ? people(p, than) : c ? commutes(c, than) : "Our counts don't show a change.", lines: lines,
      details: [cars(sel, role, !!lost || /more cars/.test(because))].concat(!led && because && lines.indexOf(because) < 0 ? because : [], rated && !own && lines.indexOf(rated) < 0 ? rated : []) };
  }
  // All the reader's changes together, for the panel.
  function total(c, p, several) { var e = effects(c, p, true); if (several) e[0] = "Together, " + e[0].charAt(0).toLowerCase() + e[0].slice(1); return e.join(" "); }
  return { len1: len1, isSlow: isSlow, part: part, cap: cap, sig2: sig2, dist: dist, carsOn: carsOn, rides: rides, noBike: noBike, plans: plans, bikeway: bikeway, rating: rating, change: change, total: total, residents: residents };
}

export const CARD_SRC = cardWords.toString();
