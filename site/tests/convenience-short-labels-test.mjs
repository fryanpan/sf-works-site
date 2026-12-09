// The convenience map's small-map titles name the place plainly: "Middle school", not "Middle" (Bryan, 2026-12-09:
// "Should say Middle school. Middle is not clear").
//
// Run: node tests/convenience-short-labels-test.mjs
import { readFileSync } from "node:fs";

let fail = 0;
const check = (ok, msg) => { if (!ok) { fail++; console.error("FAIL", msg); } };
for (const f of ["../tools/travel/convenience-map-core.js", "data/convenience-map/page.html"]) {
  const t = readFileSync(new URL("../" + f, import.meta.url), "utf8");
  const m = t.match(/var SHORT = (\{[^}]*\})/);
  check(m, `${f}: has the SHORT title map`);
  if (!m) continue;
  const short = Function(`return ${m[1]}`)();
  check(short.middle === "Middle school", `${f}: middle reads "Middle school", got "${short.middle}"`);
  check(!Object.values(short).includes("Middle"), `${f}: no bare "Middle" title`);
}
console.log(fail ? `${fail} failed` : "ok: convenience small-map titles are plain");
process.exit(fail ? 1 : 0);
