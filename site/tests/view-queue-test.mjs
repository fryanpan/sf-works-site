// The rendered-page check that gates each release runs every page's two views exactly once, the long ones first, and
// reports them in page order (scripts/lib/view-queue.mjs). The deploy waited on it for over 30 seconds when a long story
// page started late.
import assert from "node:assert/strict";
import { runViews, viewWeight } from "../scripts/lib/view-queue.mjs";

const views = [["a", 0], ["b", 0], ["c", 3], ["d", 9], ["e", 3]].map(([name, weight]) => ({ name, weight }));
const started = [], closed = [];
let now = 0, most = 0;
const results = await runViews(views, {
  lanes: 2,
  open: async (lane) => lane,
  run: async (lane, v) => {
    started.push(v.name); most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 5));
    now--;
    return `checked ${v.name}`;
  },
  close: (lane) => closed.push(lane),
});
assert.deepEqual(started, ["d", "c", "e", "a", "b"], "the heaviest view starts first, equal ones in the order given, each once");
assert.deepEqual(results, ["a", "b", "c", "d", "e"].map((n) => `checked ${n}`), "the results come back in the order of the views");
assert.equal(most, 2, "no more views at once than lanes");
assert.deepEqual(closed.sort(), [0, 1], "each lane is closed");

// A view that throws fails the run rather than leaving a hole in the report.
await assert.rejects(runViews(views, { lanes: 2, open: async () => 0, run: async (_, v) => { if (v.name === "e") throw new Error("tab died"); } }), /tab died/);

assert.equal(viewWeight('<div class="sm-step" data-step="0"></div><div class="sm-step" data-step="1"></div><div class="sm-step-card"></div>'), 2);
console.log("view-queue-test: every view runs once, the longest first, and a view that throws fails the check");
