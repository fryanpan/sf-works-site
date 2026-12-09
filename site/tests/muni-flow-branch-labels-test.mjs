// Bryan, 2026-12-09, thread emx8d2r9nkcd on the crowding story step text: "Drop the percent labels for the sankey flow…too noisy".
// The flow's branch labels print riders only, and the panel's legend no longer promises a share.
import { RIDERS_JS } from "../src/muni-riders.mjs";
let failed = 0;
const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) failed++; };
const js = RIDERS_JS.split("<script>").find((x) => x.includes("window.sfRiders"));
const label = (js.match(/properties: \{ r: x\[2\], t: ([^}]*)\}/) || [])[1] || "";
check(label.trim() === "fmt(x[2])", `branch labels print riders only (${label.trim()})`);
check(!/each way's riders and share/.test(js), "the flow legend no longer mentions each way's share");
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
