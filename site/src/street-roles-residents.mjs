// The Street Roles Map's count of residents comfortable biking to daily places after a reader's change. Every trip may
// take its new best route, as the build's own count lets it (tools/travel/residents-travel.py comfort_access()), so the
// card and the citywide figure count people the same way. The page runs it in a worker, off the map's thread.
import { MODEL_SRC } from "./street-roles.mjs";

/**
 * ES5, because the page inlines its source as it stands. B is streets.json's blocks (a, b, ft), nodes its corners, and
 * R residents.json (tools/street-roles/street-roles.py residents_file()). Returns count(level, today): expected
 * residents comfortable, averaged over the kinds of place by R.weights, with level(i) block i's comfort in whole percent (-1: not
 * ridden). today: with the one-way directions bikes may ride today.
 *
 * A trip's comfort is the best over its routes within the ride limit of the route's worst block. So each kind of place
 * takes one search outward from its corners that adds blocks from the most comfortable down, keeping the feet from the
 * start of each block direction to the nearest place. A home counts at the first level that brings a place in reach.
 * A ride doesn't turn back onto the block it just rode. A home at the place's own corner counts at the best block there.
 */
export function residentCounter(B, nodes, R) {
  var n = B.a.length, N = 2 * n, tail = new Int32Array(N), head = new Int32Array(N), ft = new Float64Array(N), i;
  for (i = 0; i < n; i++) {
    tail[2 * i] = head[2 * i + 1] = B.a[i]; head[2 * i] = tail[2 * i + 1] = B.b[i];
    ft[2 * i] = ft[2 * i + 1] = Math.max(1, B.ft[i]);
  }
  function rows(end) {   // the block directions at each corner
    var off = new Int32Array(nodes + 1), v, fill, of = new Int32Array(N);
    for (v = 0; v < N; v++) off[end[v] + 1]++;
    for (v = 0; v < nodes; v++) off[v + 1] += off[v];
    fill = off.slice(0, nodes);
    for (v = 0; v < N; v++) of[fill[end[v]]++] = v;
    return { off: off, of: of };
  }
  function sums(steps) { var t = 0; return steps.map(function (x) { return t += x; }); }
  var out = rows(tail), into = rows(head), shut = new Uint8Array(N), shutToday, limit = R.limit_ft;
  sums(R.closed).forEach(function (v) { shut[v] = 1; });
  shutToday = shut.slice();
  R.closed_today.forEach(function (v) { shutToday[v] ^= 1; });
  var home = sums(R.homes.at), hgap = R.homes.gap, pop = R.homes.pop;
  var kinds = Object.keys(R.places).map(function (k) {
    var gap = new Float64Array(nodes).fill(Infinity);
    sums(R.places[k].at).forEach(function (c, j) { gap[c] = R.places[k].gap[j]; });
    return { gap: gap, w: R.weights[k] };
  });
  var far = new Float64Array(N), from = new Float64Array(nodes), best = new Int16Array(nodes), on = new Uint8Array(N), left = new Int32Array(home.length);
  var hk = new Float64Array(8 * N), hv = new Int32Array(8 * N), size = 0;
  function push(k, v) {
    if (size === hk.length) { var a = new Float64Array(2 * size), b = new Int32Array(2 * size); a.set(hk); b.set(hv); hk = a; hv = b; }
    var j = size++;
    while (j > 0) { var p = (j - 1) >> 1; if (hk[p] <= k) break; hk[j] = hk[p]; hv[j] = hv[p]; j = p; }
    hk[j] = k; hv[j] = v;
  }
  function pop1() {
    var top = hv[0], k = hk[--size], v = hv[size], j = 0;
    while (true) {
      var l = 2 * j + 1;
      if (l >= size) break;
      if (l + 1 < size && hk[l + 1] < hk[l]) l++;
      if (hk[l] >= k) break;
      hk[j] = hk[l]; hv[j] = hv[l]; j = l;
    }
    hk[j] = k; hv[j] = v;
    return top;
  }
  return function count(level, today) {
    var no = today ? shutToday : shut, at = [], total = 0, v, lv;
    for (lv = 0; lv <= 100; lv++) at.push([]);
    best.fill(-1);
    for (i = 0; i < n; i++) {
      lv = level(i);
      if (lv < 0 || B.a[i] === B.b[i]) continue;
      for (v = 2 * i; v < 2 * i + 2; v++) if (!no[v]) {
        at[lv].push(v);
        if (lv > best[tail[v]]) best[tail[v]] = lv;
        if (lv > best[head[v]]) best[head[v]] = lv;
      }
    }
    kinds.forEach(function (kind) {
      var gap = kind.gap, sum = 0, todo = home.length, h, e, k, u, d;
      far.fill(Infinity); from.fill(Infinity); on.fill(0);
      for (h = 0; h < todo; h++) left[h] = h;
      for (lv = 100; lv >= 0 && todo; lv--) {
        if (!at[lv].length) continue;
        at[lv].forEach(function (v) { on[v] = 1; });
        at[lv].forEach(function (v) {
          var c = head[v], d = gap[c];
          for (var e = out.off[c]; e < out.off[c + 1]; e++) { var w = out.of[e]; if (far[w] < d && w >> 1 !== v >> 1) d = far[w]; }
          d += ft[v];
          if (d < far[v] && d <= limit) { far[v] = d; push(d, v); }
        });
        while (size) {
          d = hk[0]; v = pop1();
          if (d > far[v]) continue;
          k = tail[v];
          if (d < from[k]) from[k] = d;
          for (e = into.off[k]; e < into.off[k + 1]; e++) {
            u = into.of[e];
            if (on[u] && u >> 1 !== v >> 1 && d + ft[u] < far[u] && d + ft[u] <= limit) { far[u] = d + ft[u]; push(far[u], u); }
          }
        }
        for (h = k = 0; h < todo; h++) {
          u = home[left[h]]; d = best[u] >= lv && gap[u] < from[u] ? gap[u] : from[u];
          if (d + hgap[left[h]] <= limit) sum += pop[left[h]] * lv; else left[k++] = left[h];
        }
        todo = k;
      }
      total += kind.w * sum;
    });
    return total / 100;
  };
}

/** A block's comfort level with a reader's changes: its default one, or the one it has as the role they gave it.
 *  shares: by CNN, the shares (1e-4) of Slow Streets made through that SFMTA counted before (slow-index.json). */
export function residentLevel(S, R, shares, edits) {
  var B = S.blocks, L = R.level;
  return function (i) {
    var c = B.cnn[i], r = edits[c];
    if (!r || S.roles[B.role[i]] === "walk" || S.roles[B.role[i]] === r) return L.network[i];
    return r === "through" && shares[c] !== undefined ? Math.floor((shares[c] + 50) / 100) : L[r][i];
  };
}

/** The worker: both counts for a set of changes, off the page's thread. First it gets the streets, the two files as they
 *  came and the build's commute count; then {key, edits} for each count, and answers {key, commutes, residents, moves}:
 *  the commutes connected, the change in residents from the default roles, averaged over the kinds of place by their share of trips, and by CNN
 *  each changed block's comfort level with our network, after the change and today, so the card's reasons come from the blocks. */
function counter(M, make, levels) {
  var S, C, R, X, count, lows = {};
  // the commutes turn on which blocks are low stress and nothing else, so the same ones give the same count
  function low(edits) { return S.blocks.cnn.map(function (_, i) { var s = M.edited(S, X.slow, edits, i); return s !== null && s <= M.LOW ? "1" : "0"; }).join(""); }
  self.onmessage = function (e) {
    var d = e.data;
    if (d.S) { S = d.S; C = JSON.parse(d.commutes); R = JSON.parse(d.residents); X = d; count = make(S.blocks, S.nodes, R); lows[low({})] = d.network; return; }
    var k = low(d.edits);
    if (!(k in lows)) lows[k] = M.connected(S, C, function (i) { return k.charAt(i) === "1" ? 1 : 4; })[0];
    var level = levels(S, R, X.shares, d.edits), moves = {};
    S.blocks.cnn.forEach(function (c, i) { if (d.edits[c]) moves[c] = [R.level.network[i], level(i), R.level.today[i]]; });
    self.postMessage({ key: d.key, commutes: lows[k], residents: Math.round(100 * (count(level) - R.figures.network)) / 100 || 0, moves: moves });
  };
}
export const WORKER_SRC = `(${counter.toString()})(${MODEL_SRC}, ${residentCounter.toString()}, ${residentLevel.toString()});`;
