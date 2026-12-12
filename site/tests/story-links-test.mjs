// A link from the Street Safety story to the full map opens the view the text beside it describes, not the bare
// dashboard. Bryan, 2026-12-06: "make sure all tools keep URL state and have share buttons for sharing specific views
// ... And let's follow the same conventions for links." url-state-test.mjs checks that a link's parameter names are
// ones the tool reads; this checks the values: each link below is parsed with the map's own state code (state.js
// fromHash, laid over its defaults) and must give the view named here.
//
// Run: node tests/story-links-test.mjs

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SITE = path.join(import.meta.dirname, "..");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(SITE, "src/safety-map/state.js"), "utf8"), ctx);
const S = ctx.SafetyMapState;

// [file, the link's text, what the opened state must hold]
const LINKS = [
  ["content/transportation/street-safety/story.md", "Open the full Street Safety map", { view: "stress" }],
  ["content/transportation/street-safety/story-draft.md", "Open the full map", { view: "injuries", chart: "by-cause" }],
];

let failures = 0;
const fail = (m) => { failures++; console.log("FAIL " + m); };
for (const [file, text, want] of LINKS) {
  const md = fs.readFileSync(path.join(SITE, file), "utf8");
  const esc = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = [...md.matchAll(new RegExp(`\\[${esc}\\]\\(([^)\\s]+)\\)`, "g"))].map((m) => m[1]);
  if (found.length !== 1) { fail(`${file}: expected one link "${text}", found ${found.length}`); continue; }
  const href = found[0];
  const u = new URL(href, "https://sf-works.org");
  if (u.pathname.replace(/\/$/, "") !== "/transportation/street-safety") { fail(`${file}: "${text}" goes to ${u.pathname}, not the Street Safety map`); continue; }
  if (!u.hash) { fail(`${file}: "${text}" goes to the bare map (${href}), so it opens the default view`); continue; }
  const s = S.merge(S.DEFAULTS, S.fromHash(u.hash));
  const got = { view: s.view, chart: s.chart ? s.chart.id : null };
  for (const k of Object.keys(want)) {
    if (got[k] !== want[k]) fail(`${file}: "${text}" (${href}) opens ${k}=${got[k]}, not ${want[k]}`);
  }
  // the fragment round-trips: the map writes the same address back, so a reader's Share gives this link
  if (S.toHash(s) !== u.hash) fail(`${file}: "${text}" (${href}) is written back by the map as ${S.toHash(s) || "(bare)"}`);
}
// A collapsed story's button, on the board and on the site (Bryan, 2026-12-10: "Story is jargon.  On all of these, the
// call to action should be "Replay the analysis"").
for (const f of ["src/safety-map/story.mjs", "content/transportation/safer-streets-whitepaper/components/map-story.mjs"]) {
  const t = fs.readFileSync(path.join(SITE, f), "utf8");
  if (!t.includes("Replay the analysis")) fail(`${f}: the collapsed story's button doesn't say "Replay the analysis"`);
  if (/Open the map story/.test(t)) fail(`${f}: "Open the map story" is back`);
}
if (failures) { console.log(`story-links-test: ${failures} failure(s)`); process.exit(1); }
console.log(`story-links-test: ${LINKS.length} story links open the view their text describes`);
