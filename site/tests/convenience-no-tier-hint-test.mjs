// The convenience map's route panel has no leftover "streets at least 70% comfortable" hint.
// Bryan, 2026-12-07, on the walk route panel: "Why is there still a message about this?" The map counts comfort as a
// share (no 70% gate since 2026-12-04), so the example-route hint described a rule the map no longer uses.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let fail = 0;
for (const f of ["tools/travel/convenience-map.html", "site/data/convenience-map/page.html"]) {
  const s = readFileSync(path.join(root, f), "utf8");
  if (s.includes("One example route")) { console.error("FAIL", f, "still carries the 70% example-route hint"); fail++; }
  else console.log("ok", f);
}
process.exit(fail ? 1 : 0);
