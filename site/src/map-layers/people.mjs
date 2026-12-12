// How badly hurt each injured person was and how they were travelling, from the Street Safety map's published data
// (site/data/street-safety/map.json), for a map whose own data holds only the points: injuries.js draws an icon from the
// two. Matched by place, one person to a point, so a page carries one letter a person and no second copy of the records.
import fs from "node:fs";
import path from "node:path";

const FILE = path.join(import.meta.dirname, "..", "..", "data/street-safety/map.json");

/**
 * One letter per point (injuries.js decode()): "a" + 4 * the road user's place in injuryLayer.USERS + the severity.
 * points are [lng, lat] to four decimals; from and to are the dates, and worst the highest severity number, they cover.
 * A point with no record within about 40 ft gets "Other", complaint of pain, which draws as a plain dot.
 */
export function peopleCodes(points, { from, to, worst = 3 }) {
  const D = JSON.parse(fs.readFileSync(FILE, "utf8")), L = D.light, np = new Set(L.np || []);
  const day = (iso) => Math.round((Date.parse(iso) - Date.parse(L.d0)) / 864e5), a = day(from), b = day(to);
  const at = new Map(), key = (x, y) => x * 1e7 + y;
  const put = (lng, lat, sv, u) => {
    if (sv > worst) return;
    const k = key(Math.round((lng + 123) * 1e4), Math.round((lat - 37) * 1e4));
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(String.fromCharCode(97 + 4 * Math.max(0, L.users.indexOf(u)) + sv));
  };
  for (const p of D.people) if (p.c && !p.np && p.d >= from && p.d <= to) put(p.c[0], p.c[1], p.sv ?? (p.k ? 0 : 1), p.u);
  for (let i = 0; i < L.n; i++) if (!np.has(i) && L.dd[i] >= a && L.dd[i] <= b) put(L.x[i] / 1e5, L.y[i] / 1e5, L.sv[i], L.users[L.u[i]]);
  for (const l of at.values()) l.sort().reverse();   // a fixed order, so a rebuild writes the same letters
  const cell = points.map(([lng, lat]) => [Math.round((lng + 123) * 1e4), Math.round((lat - 37) * 1e4)]);
  const out = cell.map(([x, y]) => at.get(key(x, y))?.pop());
  cell.forEach(([x, y], i) => {
    for (let dx = -1; dx <= 1 && !out[i]; dx++) for (let dy = -1; dy <= 1 && !out[i]; dy++) out[i] = at.get(key(x + dx, y + dy))?.pop();
    if (!out[i]) out[i] = String.fromCharCode(97 + 4 * 5 + 3);
  });
  return out.join("");
}
