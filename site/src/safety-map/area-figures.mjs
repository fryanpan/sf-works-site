// Each Supervisor district's and neighborhood's people severely injured or killed as the Street Safety map opens, its
// share of the city's and the count per mile of street, for the About page. The rules are the map's own (map.js
// figures(), areaFigures(), districtOf()), so a figure here is the one the map counts with that area picked;
// tests/street-safety-clear-layers-browser-test.mjs compares the two.

const STEP = 1e5; // maplibre.mjs encodeRuns
function decode(enc) {
  const out = [];
  let x = 0, y = 0, k = 0;
  for (const n of enc.n) {
    const run = [];
    for (let i = 0; i < n; i++, k += 2) { x += enc.d[k]; y += enc.d[k + 1]; run.push([x / STEP, y / STEP]); }
    out.push(run);
  }
  return out;
}

/** { districts, hoods }: rows of { name, people, share (percent), perMile (null under a tenth of a mile) }.
 *  D is map.json, `districts` is districtsData(), S is state.js's SafetyMapState. */
export function areaFigures(D, districts, S) {
  const L = D.light, first = (Date.parse(`${S.INLINE_FROM}-01-01`) - Date.parse(L.d0)) / 864e5, np = new Set(L.np || []);
  const geoms = districts.map((d) => ({ type: "MultiPolygon", coordinates: d.coords }));
  // the first district whose outline holds the point, or the one with the nearest vertex
  const districtOf = (c) => {
    const i = geoms.findIndex((g) => S.inside(c, g));
    if (i >= 0) return i;
    let best = -1, bd = Infinity;
    geoms.forEach((g, j) => g.coordinates.forEach((poly) => poly[0].forEach((q) => {
      const e = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2;
      if (e < bd) { bd = e; best = j; }
    })));
    return best;
  };
  const row = (name) => ({ name, people: 0, miles: 0 });
  const dist = districts.map((d) => row(`District ${d.district}`)), hoods = D.hoods.map((h) => row(h.name));
  const byName = new Map(hoods.map((h) => [h.name, h]));
  let city = 0;
  // a person with no place in the police record (`c` null) counts in the city and in no area
  const add = (c, hood) => { city++; if (!c) return; dist[districtOf(c)].people++; if (hood) hood.people++; };
  for (const p of D.people) if (!p.lg && +p.d.slice(0, 4) >= S.INLINE_FROM) add(p.c, byName.get(p.hood));
  L.sv.forEach((sv, i) => { if (sv <= 1 && L.dd[i] >= first) add(np.has(i) ? null : [L.x[i] / STEP, L.y[i] / STEP], hoods[L.hood[i]]); });
  decode(D.traffic.runs).forEach((run, i) => {
    const m = S.mid(run), mi = S.runMiles(run), d = geoms.findIndex((g) => S.inside(m, g)), h = hoods[D.traffic.hood[i]];
    if (d >= 0) dist[d].miles += mi;
    if (h) h.miles += mi;
  });
  const out = (r) => ({ name: r.name, people: r.people, share: (100 * r.people) / city, perMile: r.miles >= 0.1 ? r.people / r.miles : null });
  return { districts: dist.map(out), hoods: hoods.map(out).sort((a, b) => a.name.localeCompare(b.name)) };
}
