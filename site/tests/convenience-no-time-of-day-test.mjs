// The convenience map has no Time of Day picker and shows the weekday AM peak only.
// Bryan, 2026-12-14, by voice: "It seems like the time of day and day of week doesn't really make that much of a
// difference. Can you review? If it doesn't really make that much of a difference, let's just remove that option."
// The review: midday, PM peak and evening move every citywide share by about a point at most,
// except Golden Gate Park (up to 3 points) and evening Caltrain. So the page carries no picker, loads no
// data-<period>.js, publishes none, and its About says which period it shows.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let fail = 0;
const bad = (m) => { console.error("FAIL", m); fail++; };
for (const f of ["tools/travel/convenience-map.html", "tools/travel/convenience-map-core.js", "site/data/convenience-map/page.html"]) {
  const s = readFileSync(path.join(root, f), "utf8");
  const hits = ["Time of Day", "period-w", "periodPicker", "setPeriodData", "__cmPeriod", "data-\" + id"].filter((t) => s.includes(t));
  if (hits.length) bad(`${f} still carries the time of day picker or its loader: ${hits.join(", ")}`);
  else console.log("ok", f);
}
const dir = path.join(root, "site/data/convenience-map");
const extra = readdirSync(dir).filter((f) => /^data-[a-z]+\.js$/.test(f));
if (extra.length) bad(`site/data/convenience-map still holds ${extra.join(", ")}`);
else console.log("ok no data-<period>.js beside the page");
const D = JSON.parse(readFileSync(path.join(dir, "data.json"), "utf8"));
if (D.periods && D.periods.length > 1) bad(`data.json lists ${D.periods.length} periods`);
else console.log("ok data.json lists one period");
if (!/weekday morning peak/.test(D.about || "")) bad("data.json's About doesn't say the map shows the weekday morning peak");
else console.log("ok About names the weekday morning peak");
const py = readFileSync(path.join(root, "tools/travel/convenience-map.py"), "utf8");
if (/data-%s\.js/.test(py)) bad("tools/travel/convenience-map.py still writes data-<period>.js");
else console.log("ok the build writes no data-<period>.js");
process.exit(fail ? 1 : 0);
