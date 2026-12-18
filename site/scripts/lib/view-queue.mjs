// Runs the rendered-page check's views (each page at 1366 and at 390) several at a time, the longest first, so a long
// page never starts last and holds the deploy on its own (scripts/check-rendered-docs.mjs; tests/view-queue-test.mjs).

// About how long a page's view takes, from its built HTML. Most of it is the scroll through the page, and a scroll story
// is a screen or more per step, so its steps tell the long pages from the short ones.
export const viewWeight = (html) => (html.match(/class="sm-step"/g) || []).length;

/**
 * Run every view once, `lanes` at a time, the heaviest first and equal ones in the order given.
 * `open(lane)` gives what a lane works with (a browser tab), `run(opened, view)` checks one view, and `close(opened)`
 * ends the lane. Resolves to the results in the order of `views`. A view that throws rejects the whole run.
 */
export async function runViews(views, { lanes, open, run, close = () => {}, weight = (v) => v.weight }) {
  const order = views.map((v, i) => i).sort((a, b) => weight(views[b]) - weight(views[a]) || a - b);
  const results = new Array(views.length);
  await Promise.all(Array.from({ length: Math.min(lanes, views.length) }, async (_, lane) => {
    const opened = await open(lane);
    while (order.length) {
      const i = order.shift();
      results[i] = await run(opened, views[i]);
    }
    close(opened);
  }));
  return results;
}
