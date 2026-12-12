// Bryan, 2026-12-11, on the story's move into the biking streets: "the callout lines show up, but they're kind of, like,
// randomly pointing off into the distance in the map. Until the map scroll gets far enough, it was really weird."
// A callout card is placed for where the map stands, so while the map is moving it stays hidden, and it shows again,
// placed, once the move ends.
import assert from "node:assert/strict";
import { render } from "../src/pages/transportation-comfort-map.mjs";

const html = render();
const src = html.match(/function calloutPlace\(\) \{[\s\S]*?\n  \}\n/);
assert.ok(src, "the comfort map page has calloutPlace()");
const el = () => {
  const line = { setAttribute() {} }, card = { offsetWidth: 100, offsetHeight: 40, style: {} };
  return { style: {}, querySelector: (q) => (q === "span" ? card : q === "line" ? line : null) };
};
const run = (moving) => {
  const m = { el: el(), at: [0, 0], c: { to: [50, 50], phone: [50, 50] } };
  const map = { isMoving: () => moving, project: () => ({ x: 300, y: 300 }), getCanvas: () => ({ clientWidth: 1200, clientHeight: 800 }) };
  const f = new Function("map", "calloutMarks", "storyPad", "window", "document", "curIms", "storyPhoto", src[0] + "; calloutPlace();");
  f(map, { A: m }, {}, (() => { const w = { origin: "https://x" }; w.parent = w; return w; })(), { documentElement: { classList: { contains: () => false } } }, null, () => ({}));
  return m.el.style.visibility;
};
assert.equal(run(true), "hidden", "a callout is hidden while the map moves");
assert.equal(run(false), "", "and shown once it stops");
// The map sends the story every photo a step may show as it loads, so they are fetched ahead of their steps.
assert.match(html, /type: "sfworks:story-preload", photos: Object\.keys\(CALLOUTS\)/, "the map sends its photos to preload");
console.log("comfort-callout-move-test: ok");
