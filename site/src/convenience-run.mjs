// The run stamp of the convenience map's data: lib/convenience_run.py's run_stamp(), which says why, in JavaScript.
// The route files' pointer (data/convenience-map/routes.json) carries the stamp of the run they were exported from.
import crypto from "node:crypto";

const KEYS = ["geoid", "kinds", "modes", "rows", "tshare"];

function flat(x, out) {
  if (x == null) out.push("-");
  else if (typeof x === "number") out.push(String(Math.floor(x * 1000 + 0.5)));
  else if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) { out.push("["); for (const y of x) flat(y, out); out.push("]"); }
  else { out.push("{"); for (const k of Object.keys(x).sort()) { out.push(k); flat(x[k], out); } out.push("}"); }
}

/** The run stamp of the page's data.json, D. */
export function runStamp(D) {
  const out = [];
  for (const k of KEYS) { out.push(k); flat(D[k], out); }
  return crypto.createHash("sha256").update(out.join(",")).digest("hex").slice(0, 16);
}
