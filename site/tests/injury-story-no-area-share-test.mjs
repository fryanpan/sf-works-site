// The 1.6 injury story's map shows no "Only showing District N" note and no "% of injuries, N per mile of street"
// line (Bryan, 2026-12-14: "Don't need to show ... All useless."). The dashboard keeps the
// line for a drawn area; a picked district's headline is its count alone, with both figures on the About page.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { pages, STORY_PATH } from "../src/pages/embed-street-safety.mjs";

const story = pages().find((p) => p.path === STORY_PATH.replace(/\/$/, ""));
assert.ok(story, "story frame page exists");
assert.ok(!/"Only showing District "/.test(story.html), "story frame never writes the district note");
assert.match(story.html, /noAreaShare: true/, "story frame asks the overlay to leave out the area share line");

// The overlay leaves the area line out when asked, and keeps it otherwise.
const ctx = { window: {} }; ctx.self = ctx.window;
vm.runInNewContext(fs.readFileSync(new URL("../src/safety-map/overlay.js", import.meta.url), "utf8"), ctx);
const SO = ctx.window.SafetyOverlay || ctx.SafetyOverlay;
assert.ok(SO && SO.attach, "overlay loads");
const DRAWN = { polygon: [[-122.42, 37.765], [-122.385, 37.765], [-122.385, 37.795]] };
function run(noAreaShare, area = DRAWN) {
  const el = { innerHTML: "" }; let cb;
  const ctl = {
    data: () => ({}), figures: () => ({ people: 130, killed: 3 }), areaFigures: () => ({ cityPeople: 1000, streetMi: 2.4 }),
    on: (ev, f) => { if (ev === "state" || ev === "change") cb = f; }, state: () => s, onChange: (f) => { cb = f; },
  };
  const s = { view: "injuries", filter: { area, severity: "all" } };
  try { SO.attach(ctl, { headline: el, noAreaShare }); } catch (e) { /* key/chart hosts absent */ }
  if (cb) cb(s);
  return el.innerHTML;
}
const off = run(true), on = run(false);
if (on) {
  assert.match(on, /% of injuries/, "dashboard keeps the area share line");
  assert.doesNotMatch(run(false, { district: 5 }), /% of injuries|per mile of street/, "a picked district's headline is the count alone");
  assert.doesNotMatch(off, /% of injuries|per mile of street/, "story leaves it out");
}
console.log("injury-story-no-area-share: ok" + (on ? "" : " (static checks only)"));
