// Checks the Street Roles Map's browser model (site/src/street-roles.mjs, model()) against the Python build
// (tools/street-roles/street-roles.py route): on the default roles, both must count the same commuters connected
// today and with the network, and rate every block's stress with the network the same; and the page's calm shares
// (model().calmShare) must match tools/street-roles/street-roles.py calm today, with the default roles and on two
// other role maps. Exits 1 on any difference.
//
//     node tools/street-roles/parity.mjs
import fs from "node:fs";
import path from "node:path";
import { model, SUMMARY, STREETS_FILE, COMMUTES_FILE, CALM_FILE } from "../../site/src/street-roles.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const S = JSON.parse(fs.readFileSync(path.join(ROOT, STREETS_FILE), "utf8"));
const C = JSON.parse(fs.readFileSync(path.join(ROOT, COMMUTES_FILE), "utf8"));
const K = JSON.parse(fs.readFileSync(path.join(ROOT, CALM_FILE), "utf8"));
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
for (let i = 0; i < B.cnn.length; i++) { const s = net(i); if (s !== null) miles[s] = (miles[s] || 0) + B.ft[i] / 5280; }
for (const [k, v] of Object.entries(SUMMARY.miles_by_stress.network)) {
  if (Math.abs((miles[k] || 0) - v) > 0.1) fails.push(`stress ${k} with the network: browser ${(miles[k] || 0).toFixed(1)} mi, build ${v}`);
}
const t3 = Date.now();
const maps = {
  today: null,
  network: (i) => roles[B.role[i]],
  all_local: (i) => (roles[B.role[i]] === "walk" ? "walk" : "local"),
  all_through: (i) => (roles[B.role[i]] === "walk" ? "walk" : "through"),
};
for (const [k, roleOf] of Object.entries(maps)) for (const m of ["bike", "walk"]) {
  const got = M.calmShare(S, K, m, roleOf), want = (K.shares[m] || {})[k] ?? K.checks[k][m];
  if (!(Math.abs(got - want) <= 0.0001)) fails.push(`${m} calm share, ${k}: browser ${got.toFixed(4)}, build ${want}`);
}
const t4 = Date.now();
if (fails.length) { console.error("street-roles parity failed:\n  " + fails.join("\n  ")); process.exit(1); }
console.log(`street-roles parity: today ${c0}, with the network ${c1} of ${tot0}, as the build counts. Browser time ${t1 - t0} ms and ${t2 - t1} ms; calm shares match on 4 role maps (${Math.round((t4 - t3) / 8)} ms each).`);
