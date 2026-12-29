// The Street Roles Map's data and its streets as the page picks them, for the tests that go through every street.
import fs from "node:fs";
import path from "node:path";
import { CLOSED, WAY, model } from "../../src/street-roles.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
export const read = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, `site/data/street-roles/${n}.json`), "utf8"));
export const S = read("streets"), B = S.blocks, M = model();
export const roleOf = B.role.map((r) => S.roles[r]);

// Every stretch the page can pick (its stretch()): blocks of one name and one role joined end to end.
const at = Array.from({ length: S.nodes }, () => []);
B.cnn.forEach((_, i) => { at[B.a[i]].push(i); at[B.b[i]].push(i); });
const ours = (k) => (CLOSED[B.cnn[k]] || "") + (WAY[B.cnn[k]] || "") + (/-gap$/.test(B.why[k]) ? B.why[k] : "");
const seen = new Uint8Array(B.cnn.length);
export const STRETCHES = [];
B.cnn.forEach((_, i) => {
  if (seen[i]) return;
  const out = [], todo = [i];
  seen[i] = 1;
  while (todo.length) {
    const j = todo.pop();
    out.push(j);
    for (const n of [B.a[j], B.b[j]]) for (const k of at[n]) if (!seen[k] && B.name[k] === B.name[i] && B.role[k] === B.role[i] && ours(k) === ours(i)) { seen[k] = 1; todo.push(k); }
  }
  STRETCHES.push(out);
});
// The ones whose role a reader can change.
export const OPEN = STRETCHES.filter((s) => roleOf[s[0]] !== "walk" && !CLOSED[B.cnn[s[0]]]);
export const edits = (s, r) => Object.fromEntries(s.map((j) => [B.cnn[j], r]));
