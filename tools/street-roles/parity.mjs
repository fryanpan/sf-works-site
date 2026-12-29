// Checks the Street Roles Map's browser model (site/src/street-roles.mjs, model()) against the Python build
// (tools/street-roles/street-roles.py route): on the default roles, both must count the same commuters connected
// today and with the network, and rate every block's stress with the network the same. The page's count of residents
// comfortable biking (site/src/street-roles-residents.mjs) must give the build's figure today, with the default roles
// and on two other role maps, every street local and every street through. A reader's Slow Streets made through streets
// must connect the same commutes too (slow-index.json). Exits 1 on any difference.
//
//     node tools/street-roles/parity.mjs
import fs from "node:fs";
import path from "node:path";
import { model, SUMMARY, STREETS_FILE, COMMUTES_FILE, COMFORT_FILE, SLOW_FILE } from "../../site/src/street-roles.mjs";
import { residentCounter } from "../../site/src/street-roles-residents.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const S = JSON.parse(fs.readFileSync(path.join(ROOT, STREETS_FILE), "utf8"));
const C = JSON.parse(fs.readFileSync(path.join(ROOT, COMMUTES_FILE), "utf8"));
const Q = JSON.parse(fs.readFileSync(path.join(ROOT, COMFORT_FILE), "utf8"));
const M = model();
const B = S.blocks, roles = S.roles;
const today = (i) => (roles[B.role[i]] === "walk" ? null : B.today[i]);
const net = (i) => M.stress(roles[B.role[i]], B, i);

const fails = [];
const t0 = Date.now();
const [c0, tot0] = M.connected(S, C, today);
const t1 = Date.now();
const [c1, tot1] = M.connected(S, C, net);
const t2 = Date.now();
if (tot0 !== SUMMARY.commuters_in_window || tot1 !== SUMMARY.commuters_in_window) fails.push(`commuters counted: browser ${tot0}/${tot1}, build ${SUMMARY.commuters_in_window}`);
if (c0 !== SUMMARY.connected_today) fails.push(`connected today: browser ${c0}, build ${SUMMARY.connected_today}`);
if (c1 !== SUMMARY.connected_network) fails.push(`connected with the network: browser ${c1}, build ${SUMMARY.connected_network}`);
const onFoot = (network) => (i) => M.walkStress(roles[B.role[i]], B, i, network);
const shares = {
  bike: { today: M.lowShare(S, C.use.bike, today), network: M.lowShare(S, C.use.bike, net) },
  walk: { today: M.lowShare(S, C.use.walk, onFoot(false)), network: M.lowShare(S, C.use.walk, onFoot(true)) },
};
for (const k of ["bike", "walk"]) for (const w of ["today", "network"]) {
  const want = SUMMARY.trip_low_share[k][w];
  if (Math.abs(shares[k][w] - want) > 0.0001) fails.push(`${k} trips on low-stress streets ${w}: browser ${shares[k][w].toFixed(4)}, build ${want}`);
}
const miles = {};
for (let i = 0; i < B.cnn.length; i++) { const s = net(i); if (s !== null) miles[s] = (miles[s] || 0) + B.ft[i] / (S.half[i] === "1" ? 2 : 1) / 5280; }
for (const [k, v] of Object.entries(SUMMARY.miles_by_stress.network)) {
  if (Math.abs((miles[k] || 0) - v) > 0.1) fails.push(`stress ${k} with the network: browser ${(miles[k] || 0).toFixed(1)} mi, build ${v}`);
}
// A reader's change of a Slow Street to a through street: rated by the index, as the build's slow stage counts it.
const X = JSON.parse(fs.readFileSync(path.join(ROOT, SLOW_FILE), "utf8"));
for (const [k, want] of Object.entries(X.connected)) {
  const edits = Object.fromEntries(B.cnn.map((c, i) => [c, i]).filter(([c, i]) => X.ratings[c] && (k === "every Slow Street" || B.name[i] === k)).map(([c]) => [c, "through"]));
  const got = M.connected(S, C, (i) => M.edited(S, X.ratings, edits, i))[0];
  if (got !== want) fails.push(`connected with ${k} made through: browser ${got}, build ${want}`);
}
const R = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/street-roles/residents.json"), "utf8"));
const count = residentCounter(B, S.nodes, R), F = Q.figures.bike, L = R.level;
const t3 = Date.now();
for (const [k, got, want, by] of [
  ["today", count((i) => L.today[i], true), F.today, 0.51],
  ["with the default roles", count((i) => L.network[i]), F.network, 0.51],
  ["with every street local", count((i) => L.local[i]), R.figures.network + Q.checks.bike.all_local.rerouted, 0.06],
  ["with every street through", count((i) => L.through[i]), R.figures.network + Q.checks.bike.all_through.rerouted, 0.06],
]) if (!(Math.abs(got - want) <= by)) fails.push(`comfortable biking ${k}: browser ${got}, build ${want}`);
const t4 = Date.now();
if (fails.length) { console.error("street-roles parity failed:\n  " + fails.join("\n  ")); process.exit(1); }
console.log(`street-roles parity: today ${c0}, with the network ${c1} of ${tot0}, as the build counts. Browser time ${t1 - t0} ms and ${t2 - t1} ms; Slow Streets made through match on ${Object.keys(X.connected).length} commute counts; residents comfortable biking match on 4 role maps (${Math.round((t4 - t3) / 4)} ms each).`);
