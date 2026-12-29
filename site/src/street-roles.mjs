// The Street Roles Map's shared parts: its data, its words, and the model the page runs in the browser.
//
// The model is one function, `model()`, written once. The page inlines its source (MODEL_SRC), so a reader's
// change of a street's role recomputes stress and the stat row in the browser, and
// tools/street-roles/parity.mjs calls the same function to check it against the Python build
// (tools/street-roles/street-roles.py), which applies the same rules on its own.

import fs from "node:fs";
import path from "node:path";

import { pathShown } from "./features.mjs";
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

export const SUMMARY = read("out/street-roles/summary.json");
export const STREETS_FILE = "site/data/street-roles/streets.json";
export const COMMUTES_FILE = "site/data/street-roles/commutes.json";
export const COMFORT_FILE = "site/data/street-roles/comfort.json";
// What a block that is a Slow Street today is rated once a reader makes it a through street, by CNN: SFMTA's index
// (tools/street-roles/street-roles.py slow). The build's own ratings and the default figures never use it.
export const SLOW_FILE = "site/data/street-roles/slow-index.json";
const SLOW = read(SLOW_FILE);
export const SLOW_INDEX = SLOW.ratings;
// Cars a day SFMTA counted before each street was a Slow Street and in 2023 (null: not counted), and the share of
// people comfortable biking its blocks with the count from before, used only where a reader makes one a through street.
export const SLOW_CARS = SLOW.cars, SLOW_SHARES = SLOW.shares;
// The official maps in the list, by whose each one is.
export const OFFICIAL_WHOSE = { map6: "SF Planning: Map 6", pw: "Public Works: Street Classes", datasf: "Public Works: Arterials", caltrans: "Caltrans: Road Classes", bsp: "SFMTA: Better Streets Plan" };
// The comfort figures the build wrote (tools/street-roles/street-roles.py comfort, lib/comfort.py on How Residents
// Travel's trips), today and with the default roles: everything but the per-trip tables the page loads.
export const COMFORT = (({ figures, kinds, residents, params, factor_basis, checks, data_read }) => ({ figures, kinds, residents, params, factor_basis, checks, data_read }))(read(COMFORT_FILE));

// The role colours: an unordered set, so Observable 10's first, second, fourth and seventh hues (CLAUDE.md,
// colour rule: observable10 for categories; its third, a coral, is left out because red is not a category).
export const ROLE_COLOURS = { through: "#4269d0", local: "#b28201", bike: "#3f9986", walk: "#a463f2" };
export const ROLE_LABELS = { through: "Through", local: "Local", bike: "Bike", walk: "Walk" };
// The official maps a reader can switch to (tools/street-roles/official-sources.py). A map on its own is ordered, its
// main class dark and the next lighter. Compared with ours the classes are an unordered set, through on both, only on
// theirs and only on ours, in three hues clear of the role colours' gold and green.
export const OFFICIAL_FILE = "site/data/street-roles/official-sources.json";

export const OFFICIAL_COLOURS = ["#1b2f6b", "#4269d0"];
export const COMPARE_COLOURS = ["#4269d0", "#b4532a", "#8a1c7c"];
export const ROLE_LINES = {
  through: "through traffic",
  local: "local trips",
  bike: "bikes",
  walk: "people on foot",
};
// Stress is ordered, so it takes the site's sequential tokens: low stress (1 or 2) the calm end. The names say how the
// street is rated, not who would ride it: the comfort score puts under half of adults at ease on a quiet shared street.
export const STRESS_BANDS = [
  ["low", "Low stress (1 or 2)", "--seq-3"],
  ["3", "Stressful (3)", "--seq-2"],
  ["4", "Most stressful (4)", "--seq-1"],
];

// Each source's read date, from the tags the build wrote into streets.json's meta ("[... — queried YYYY-MM-DD]").
const META = read(STREETS_FILE).meta;
const longDate = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const readOf = (tag) => (String(tag).match(/\d{4}-\d{2}-\d{2}/) || [""])[0];
const newest = (...d) => d.filter(Boolean).sort().at(-1);

// The official maps (tools/street-roles/official-sources.py): when each was made, or for one with no date of its own
// (Public Works' classes, a column of the street centerlines) the day we read it.
const OFFICIAL_DATA = read(OFFICIAL_FILE);
export const OFFICIAL_READ = OFFICIAL_DATA.read;
export const OFFICIAL = OFFICIAL_DATA.sources.map((o) => (o.when ? o : { ...o, when: `read ${longDate(readOf(META.centerlines))}` }));
// Blocks closed to private cars (tools/street-roles/car-free.json), by CNN: 1 with no cars at all, 2 where Muni, taxis
// and commercial vehicles still run (Market Street). Their roles can't be changed on the map.
export const CLOSED = Object.fromEntries(read("tools/street-roles/car-free.json").blocks.map((b) => [b.cnn, b.keep_role ? 2 : 1]));
// The closed blocks whose bikeway already is what the Biking and Rolling Plan calls for (site/data/north-star/status.json).
export const MET = Object.fromEntries(read("site/data/north-star/status.json").blocks.filter((b) => b.status === "meets" && CLOSED[b.cnn]).map((b) => [b.cnn, 1]));
// Where one side of a street is closed to private cars and the other is open, the way each side's traffic runs, by CNN:
// the centerlines' oneway field on the block's line. A diagonal such as Market is eastbound or westbound, as the City says.
export const WAY = (() => {
  const S = read(STREETS_FILE), way = read("tools/street-roles/one-side-closed.json").oneway, out = {};
  let k = 0, x = 0, y = 0;
  S.lines.n.forEach((n, i) => {
    let a = null;
    for (let j = 0; j < n; j++, k += 2) { x += S.lines.d[k]; y += S.lines.d[k + 1]; a ??= [x, y]; }
    const w = way[S.blocks.cnn[i]];
    if (!w) return;
    const s = w === "F" ? 1 : -1, east = s * (x - a[0]) * Math.cos(37.76 * Math.PI / 180), north = s * (y - a[1]);
    out[S.blocks.cnn[i]] = Math.abs(north) > 1.2 * Math.abs(east) ? (north > 0 ? "northbound" : "southbound") : east > 0 ? "eastbound" : "westbound";
  });
  return out;
})();
// The date under the map's title while an official map shows, in the words the (i) and About give it.
export const mapDate = (o) => (/^read /.test(o.when) ? `Map ${o.when}` : `Map from ${/^(\w+ )?\d{4}/.exec(o.when)[0]}`);
export const OURS_DATE = () => `Ours updated ${longDate(DATA_UPDATED)}`;
// The page's "Data updated" date: the newest read of anything it shows, the official maps included.
export const DATA_UPDATED = newest(SUMMARY.data_read, OFFICIAL_READ);

// A source on a page not yet released (src/features.mjs) is named without a link on sf-works.org, and linked on staging.
const shown = (href) => (pathShown(href) ? href : undefined);

const OFFICIAL_LABEL = {
  map6: "SF Planning, General Plan Transportation Element, Map 6 (vehicular street map, 1995; we read each street's class by eye from the scan)",
  datasf: "DataSF, Arterial Streets of San Francisco (Public Works staff's list, October 2023)",
  caltrans: "Caltrans, California Road System functional classification (July 2024)",
  bsp: "SFMTA, Better Streets Plan throughways (2013 layer)",
};
export const SOURCES = [
  { label: "DataSF, street centerlines (the city's street classification)", href: "https://data.sfgov.org/d/3psu-pn9h", read: readOf(META.centerlines) },
  { label: "SFMTA and Toole Design, 2023 draft Bike Comfort Index (each block's bike level of traffic stress)", href: "https://services6.arcgis.com/bom7L4u7y1k0qkF1/arcgis/rest/services/Bike_Comfort_Index_Score/FeatureServer/4", read: readOf(META.bci) },
  { label: "SFMTA, Biking and Rolling Plan, March 2025 (the North Star network and its facility types)", href: "https://www.sfmta.com/media/41810/download", read: "2026-09-29" },
  { label: "SFMTA, traffic lanes (lanes on each block)", href: "https://services.sfmta.com/arcgis/rest/services/DataSF/master/MapServer/54", read: readOf(META.lanes) },
  { label: "SF Works, bikeway data (SFMTA's bikeway layer plus work its project pages report; blocks with a path, protected lane or Slow Street)", href: "/transportation/bike/about", read: "2026-11-21" },
  { label: "SFMTA, Muni GTFS feed (the streets a Muni route runs along)", href: "https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip", read: "2026-11-21" },
  { label: "DataSF, Census 2020 blocks (the block each trip starts and ends on)", href: "https://data.sfgov.org/d/p2fw-hsrv", read: "2026-09-22" },
  { label: "DataSF, speed limits", href: "https://data.sfgov.org/d/3t7b-gebn", read: readOf(META.speed) },
  { label: "U.S. Census Bureau, LODES 8 origin-destination data, 2023 (jobs in SF held by SF residents, by home and work block)", href: "https://lehd.ces.census.gov/data/lodes/LODES8/ca/od/", read: "2026-11-06" },
  { label: "SF Works comfort score (lib/comfort.py), the one How Residents Travel uses, on the same trips", href: shown("/transportation/how-residents-travel/about"), read: COMFORT.data_read },
  { label: "EMC Research for SFMTA, 2023 survey of residents' comfort on bike facilities", href: "https://www.sfmta.com/media/36093/download?inline", read: "2026-11-29" },
  { label: "S. U. Jensen, Pedestrian and Bicycle Level of Service on Roadway Segments (2007), and at Intersections, Roundabouts and other Crossings", href: "https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf", read: "2026-11-29" },
  { label: "SF Works, Daily Trips map's places (schools, libraries, parks, grocery stores and commercial districts)", href: shown("/daily-trips/about"), read: "2026-11-29" },
  { label: "SFMTA, corridor counts (car speeds)", href: "https://www.sfmta.com/media/40635", read: "2026-11-29" },
  { label: "SFMTA, stop signs and traffic signals (DataSF)", href: "https://data.sfgov.org/d/4542-gpa3", read: "2026-12-01" },
  { label: "SFMTA, Slow Streets Evaluation Report, 2023 (traffic and speed on Slow Streets)", href: "https://www.sfmta.com/sites/default/files/reports-and-documents/2023/12/2023_slow_streets_evaluation_report_accessible.pdf", read: "2026-10-05" },
  { label: "Furlong and others, Injury Prevention, 2025, reporting Thomas and Aldred 2024 on motor traffic inside London's low traffic neighborhoods and on their boundary roads", href: "https://researchonline.lshtm.ac.uk/id/eprint/4676732/1/Furlong-etal-2025-Low-traffic-neighbourhoods.pdf", read: "2026-11-29" },
  { label: "Mekuria, Furth and Nixon, Low-Stress Bicycling and Network Connectivity, Mineta Transportation Institute, 2012 (the stress and connectivity method)", href: "https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-connectivity.pdf", read: "2026-11-27" },
  // Public Works' classes are the street centerlines', the first source above
  ...OFFICIAL.filter((o) => OFFICIAL_LABEL[o.id]).map((o) => ({ label: OFFICIAL_LABEL[o.id], href: o.url, read: OFFICIAL_READ })),
];

/** Two significant figures, as the tool rules ask (tool UX rule 30). */
export function sig2(n) {
  if (!n) return "0";
  const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(n))) - 1));
  return (Math.round(n / p) * p).toLocaleString("en-US");
}

// Market Street's bike rating is an open question (MARKET_GRADE in tools/street-roles/street-roles.py), and it decides
// more of the commute counts than their ranges cover. About takes these words from here. Once a grade is set, the
// counts and ranges include it and the words go.
const MARKET_IF = SUMMARY.market_if["2"];
export const MARKET = SUMMARY.market_grade !== null ? { about: "" } : {
  about: `Market Street's rating decides much of today's count: SFMTA's index rates most of it 4, and at level 2 both ways from Steuart Street to Van Ness Avenue, about ${sig2(MARKET_IF.today)} commutes would connect today and ${sig2(MARKET_IF.network)} with our network, both above the ranges we show.`,
};

// The share of rides to daily places, with the default roles, whose least comfortable block is under `level` percent
// comfortable, and the rides comfortable in all, which must equal figures.bike.network (lowest share on each route in
// whole points, as MODEL_SRC comfortable() takes it).
export function ridesUnder(level, Q = read(COMFORT_FILE)) {
  const tr = Q.trips.bike, d = Q.el.bike.d, low = [];
  tr.p.forEach((p, i) => { low[i] = Math.min(d[tr.e[i]], p ? low[i - p] : Infinity); });
  let at = 0, rides = 0, under = 0, comfortable = 0;
  tr.at.forEach((step, i) => {
    at += step;
    const w = tr.w[i], share = Math.floor((low[at] + 50) / 100);
    rides += w; comfortable += w * share / 100;
    if (share < level) under += w;
  });
  return { share: under / rides, comfortable };
}

/**
 * The model. ES5, because the page inlines its source as it stands.
 *   stress(role, B, i)                        block i's stress with the network as role; null where it isn't ridden
 *   edited(S, X, edits, i)                   the same with a reader's changes, roles by CNN: a Slow Street they make a
 *                                            through street is rated by X, the index's rating by CNN
 *   connected(S, C, stressOf)                [commutes connected at stress 2 or lower, commutes counted]
 *   lowShare(S, use, stressOf)               share of trip length on blocks of stress 2 or lower
 *   comfortable(S, Q, mode, roleOf, X)       expected trips comfortable with the roles as roleOf gives them; X, for
 *                                            biking, the shares by CNN of Slow Streets made through (slow-index.json)
 *   official(S, O, src, roleOf)              official map src: own, its class for each block (0 not on it, else its place
 *                                            in the source's classes), and of, 1 through on both, 2 only on theirs, 3 only
 *                                            on ours, 0 neither, with the street miles of each class (ownMiles, ofMiles)
 * O is official-sources.json. S is streets.json, C commutes.json, Q comfort.json, stressOf(i) a block's stress (null: not ridden), roleOf(i) a
 * block's role.
 */
export function model() {
  var LOW = 2, MILE = 5280, MIN_FT = 0.5 * MILE, MAX_FT = Math.round(30 * 21.9 * 1000 * 3.28084 / 60), RATIO = 1.25, EXTRA = 1760;
  // Mekuria, Furth and Nixon, Table 4, mixed traffic, as tools/street-roles/street-roles.py mixed() reads it.
  function mixed(mph, total, dir, low) {
    if (mph > 30 || total >= 6) return 4;
    if (total >= 4) return mph <= 25 ? 3 : 4;
    var lower = low && total < 3, v = mph <= 25 ? (lower ? 1 : 2) : (lower ? 2 : 3);
    return dir >= 2 ? Math.max(v, 3) : v;
  }
  function stress(role, B, i) {
    var t = B.today[i], plan = B.plan[i], sep = plan === "S" || plan === "C" || plan === "P", v;
    if (role === "walk") return null;
    if (sep) return 1;   // the plan builds its separated bikeway whatever the street's role
    if (role === "through") return t;
    if (role === "bike" && plan && plan !== "U") v = plan === "H" && !B.muni[i] && B.dir[i] < 2 ? 1 : mixed(B.mph[i], B.lanes[i], B.dir[i], false);
    else v = mixed(B.mph[i], B.lanes[i], B.dir[i], true);
    return Math.min(t, v);
  }
  function edited(S, X, edits, i) {
    var B = S.blocks, c = B.cnn[i], role = edits[c], s = stress(role || S.roles[B.role[i]], B, i);
    // the plan's separated bikeway is built whatever the role, so it keeps its 1
    return role === "through" && X[c] && !/^[SCP]$/.test(B.plan[i]) ? X[c] : s;
  }
  // The traffic beside a walking route, as tools/street-roles/street-roles.py walk_stress() rates it: speed and lanes
  // only, no credit for a bike facility; the light-traffic value only for a local street with the network.
  function walkStress(role, B, i, network) {
    if (role === "walk") return 1;
    var base = mixed(B.mph[i], B.lanes[i], B.dir[i], false), p = B.plan[i];
    if (!network) return base;
    if (role === "local" || (role === "bike" && (p === "U" || !p))) return Math.min(base, mixed(B.mph[i], B.lanes[i], B.dir[i], true));
    if (role === "bike" && p === "H" && !B.muni[i] && B.dir[i] < 2) return 1;
    return base;
  }
  // The network as compressed rows, keeping only blocks keep(i) admits.
  function graph(S, keep) {
    var B = S.blocks, n = S.nodes, deg = new Int32Array(n + 1), i;
    for (i = 0; i < B.cnn.length; i++) if (keep(i)) { deg[B.a[i] + 1]++; deg[B.b[i] + 1]++; }
    for (i = 0; i < n; i++) deg[i + 1] += deg[i];
    var to = new Int32Array(deg[n]), w = new Float64Array(deg[n]), fill = deg.slice(0, n);
    for (i = 0; i < B.cnn.length; i++) if (keep(i)) {
      var a = B.a[i], b = B.b[i], ft = Math.max(1, B.ft[i]);
      to[fill[a]] = b; w[fill[a]++] = ft; to[fill[b]] = a; w[fill[b]++] = ft;
    }
    return { n: n, off: deg, to: to, w: w };
  }
  // Shortest feet from a set of ends ([node, feet it starts with]), out to limit, with a binary heap.
  function dijkstra(G, ends, limit, dist) {
    var hk = [], hv = [], seen = new Uint8Array(G.n), i;
    for (i = 0; i < G.n; i++) dist[i] = Infinity;
    function push(k, v) {
      var j = hk.length; hk.push(k); hv.push(v);
      while (j > 0) { var p = (j - 1) >> 1; if (hk[p] <= k) break; hk[j] = hk[p]; hv[j] = hv[p]; j = p; }
      hk[j] = k; hv[j] = v;
    }
    function pop() {
      var top = hv[0], k = hk.pop(), v = hv.pop(), n = hk.length, j = 0;
      if (n) {
        while (true) {
          var l = 2 * j + 1, r = l + 1, m = j, mk = k;
          if (l < n && hk[l] < mk) { m = l; mk = hk[l]; }
          if (r < n && hk[r] < mk) { m = r; mk = hk[r]; }
          if (m === j) break;
          hk[j] = hk[m]; hv[j] = hv[m]; j = m;
        }
        hk[j] = k; hv[j] = v;
      }
      return top;
    }
    for (i = 0; i < ends.length; i++) { dist[ends[i][0]] = ends[i][1]; push(ends[i][1], ends[i][0]); }
    while (hk.length) {
      var d = hk[0], u = pop();
      if (seen[u]) continue;
      seen[u] = 1;
      if (d > limit) break;
      for (var e = G.off[u]; e < G.off[u + 1]; e++) {
        var v = G.to[e], nd = d + G.w[e];
        if (!seen[v] && nd < dist[v]) { dist[v] = nd; push(nd, v); }
      }
    }
    for (i = 0; i < G.n; i++) if (!seen[i]) dist[i] = Infinity;
    return dist;
  }
  // A trip leaves its home block and reaches its work block through any corner around them (C.ends).
  function connected(S, C, stressOf) {
    var bad = {};   // blocks that end at a stressful crossing with no signal
    C.crossings.forEach(function (x) { if (x[1] > LOW) bad[x[0]] = 1; });
    var counts = function (ft) { return ft === null || (ft >= MIN_FT && ft <= MAX_FT); };   // no route counts, as not connected
    var G = graph(S, function (i) { var s = stressOf(i); return s !== null && s <= LOW && !bad[i]; });
    var dist = new Float64Array(G.n), conn = 0, tot = 0;
    for (var o = 0; o < C.pairs.length; o++) {
      var row = C.pairs[o], any = false, r;
      for (r = 0; r < row.length; r++) if (counts(row[r][2])) { any = true; break; }
      if (!any) continue;
      dijkstra(G, C.ends.home[o], MAX_FT * RATIO + EXTRA, dist);
      for (r = 0; r < row.length; r++) {
        var l4 = row[r][2];
        if (!counts(l4)) continue;
        tot += row[r][1];
        if (l4 === null) continue;
        var to = C.ends.work[row[r][0]], lk = Infinity, k;
        for (k = 0; k < to.length; k++) lk = Math.min(lk, dist[to[k][0]] + to[k][1]);
        if (lk < RATIO * l4 || lk - l4 < EXTRA) conn += row[r][1];
      }
    }
    return [conn, tot];
  }
  // Share of commuter-feet on low-stress blocks: use[i] commuters run along block i on their shortest route
  // (commutes.json use.bike or use.walk), stressOf(i) its stress (null: not low).
  function lowShare(S, use, stressOf) {
    var ft = S.blocks.ft, tot = 0, low = 0;
    for (var i = 0; i < use.length; i++) if (use[i]) {
      var f = use[i] * ft[i], s = stressOf(i);
      tot += f;
      if (s !== null && s <= LOW) low += f;
    }
    return tot ? low / tot : 0;
  }
  // Expected trips comfortable (lib/comfort.py, summed over How Residents Travel's daily places), as
  // tools/street-roles/street-roles.py comfort and fixed_route_estimate() compute it: the build's figure with the
  // default roles, plus the change the roles as they stand make with every trip kept on its default route. A block
  // not at its default role takes its default share plus its role's change on the role tables, and a corner move
  // does the same by its key block's role. Shares are in 1e-4, a trip's level its lowest share in whole points, rounded to the nearest. The
  // routes are a tree grown from their ends (encode_routes()), so one pass down it gives every route's lowest share.
  function decode(el, tr) {
    if (tr.parent) return;
    var i, acc = 0, n = tr.p.length;
    el.block = new Int32Array(el.c.length);
    for (i = 0; i < el.c.length; i++) { acc += el.c[i]; el.block[i] = acc; }
    tr.parent = new Int32Array(n);
    for (i = 0; i < n; i++) tr.parent[i] = tr.p[i] ? i - tr.p[i] : -1;
    tr.start = new Int32Array(tr.at.length); acc = 0;
    for (i = 0; i < tr.at.length; i++) { acc += tr.at[i]; tr.start[i] = acc; }
    tr.lo0 = new Int32Array(n); tr.lo1 = new Int32Array(n);
  }
  function comfortable(S, Q, mode, roleOf, X) {
    var B = S.blocks, n = B.cnn.length, el = Q.el[mode], tr = Q.trips[mode], i;
    var to = new Array(n), any = false;
    for (i = 0; i < n; i++) {
      var r0 = S.roles[B.role[i]], r1 = roleOf ? roleOf(i) : r0;
      if (r1 !== r0 && r0 !== "walk") { to[i] = r1; any = true; }
    }
    if (!any) return Q.figures[mode].network;
    decode(el, tr);
    var d = el.d, dt = el.dt, blk = el.block, par = tr.parent, es = tr.e, lo0 = tr.lo0, lo1 = tr.lo1;
    for (i = 0; i < par.length; i++) {
      var x = es[i], c = blk[x], r = to[c], s0 = d[x], s1 = s0;
      if (r) {
        var own = X && r === "through" ? X[B.cnn[c]] : undefined;
        s1 = (own === undefined ? s0 + dt[r][x] : own) - dt[S.roles[B.role[c]]][x];
        s1 = s1 < 0 ? 0 : s1 > 10000 ? 10000 : s1;
      }
      var p = par[i];
      if (p >= 0) { if (lo0[p] < s0) s0 = lo0[p]; if (lo1[p] < s1) s1 = lo1[p]; }
      lo0[i] = s0; lo1[i] = s1;
    }
    var out = 0, w = tr.w, st = tr.start;
    for (i = 0; i < w.length; i++) out += w[i] * (Math.floor((lo1[st[i]] + 50) / 100) - Math.floor((lo0[st[i]] + 50) / 100));
    return Q.figures[mode].network + out / 100;
  }
  // A divided street is two lines, each counted at half its length (S.half), so its miles count once.
  function official(S, O, src, roleOf) {
    var B = S.blocks, k = O.class[src], n = B.cnn.length, own = new Array(n), of = new Array(n), ownMiles = [0, 0, 0], ofMiles = [0, 0, 0, 0];
    for (var i = 0; i < n; i++) {
      var ours = roleOf(i) === "through", mi = B.ft[i] / (S.half.charAt(i) === "1" ? 2 : 1) / MILE;
      own[i] = +k.charAt(i);
      of[i] = own[i] ? (ours ? 1 : 2) : ours ? 3 : 0;
      ownMiles[own[i]] += mi; ofMiles[of[i]] += mi;
    }
    return { own: own, of: of, ownMiles: ownMiles, ofMiles: ofMiles };
  }
  return { stress: stress, edited: edited, official: official, walkStress: walkStress, connected: connected, lowShare: lowShare, comfortable: comfortable, LOW: LOW };
}

export const MODEL_SRC = `(${model.toString()})()`;
