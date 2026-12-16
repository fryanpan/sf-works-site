// legends-part1-charts-test.mjs: holds every colour legend in white paper Part 1
// (intro, 1.1 surveys, 1.2 costs, 1.3 data-driven approach, and the unlisted
// comfort-score and economic-costs pages) to the site's legend standard. Bryan,
// 2026-12-12: "make the Average wait time per day a standard range legend with
// sequential categorical colors ... Please make sure all legends comply with this".
//
// The standard for a <PlotChart>: a mark whose fill or stroke is a data field (so
// the chart needs a colour key) either takes a ramp legend from Plot, color.type
// threshold, quantize or linear with a sequential scheme and legend: true, or is a
// genuinely unordered set on observable10. A constant colour needs no key. The
// survey tree's two-way Safety and Convenience split is unordered and must stay on
// Observable 10's first two colours.
//
// Run: node site/tests/legends-part1-charts-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SITE = path.join(import.meta.dirname, "..");
const WP = path.join(SITE, "content", "transportation", "safer-streets-whitepaper");
const FILES = [
  "part-1.mdx",
  "part-1/surveys.mdx",
  "part-1/costs.mdx",
  "part-1/data-driven-approach.mdx",
  "part-1/comfort-score.mdx",
  "part-1/economic-costs.mdx",
];
const SEQUENTIAL = new Set([
  "blues", "greens", "greys", "oranges", "purples", "reds", "bugn", "bupu", "gnbu", "orrd", "pubu", "pubugn",
  "purd", "rdpu", "ylgn", "ylgnbu", "ylorbr", "ylorrd", "cividis", "inferno", "magma", "plasma", "viridis",
  "turbo", "warm", "cool", "cubehelix",
]);
const RAMP_TYPES = new Set(["threshold", "quantize", "quantile", "linear", "sequential", "log", "sqrt", "pow"]);
const HEX = /^#[0-9a-f]{3,8}$/i;

// The JSON inside `name={...}` of one <PlotChart>, by brace matching.
function prop(block, name) {
  const at = block.indexOf(`${name}={`);
  if (at < 0) return undefined;
  let i = at + name.length + 1, depth = 0, start = i + 1;
  for (; i < block.length; i++) {
    if (block[i] === "{") depth++;
    else if (block[i] === "}" && --depth === 0) break;
  }
  return JSON.parse(block.slice(start, i));
}

let charts = 0;
for (const rel of FILES) {
  const text = fs.readFileSync(path.join(WP, rel), "utf8");
  for (const m of text.matchAll(/<PlotChart[\s\S]*?\/>/g)) {
    charts++;
    const title = /title="([^"]*)"/.exec(m[0])?.[1] ?? "(untitled)";
    const marks = prop(m[0], "marks") ?? [];
    const options = prop(m[0], "options") ?? {};
    const keyed = marks.some((mk) => ["fill", "stroke"].some((ch) => {
      const v = mk.options?.[ch];
      return typeof v === "string" && !HEX.test(v) && v !== "none" && v !== "currentColor";
    }));
    const color = options.color;
    // No per-range text legend: a legend is Plot's own, not marks spelling out ranges.
    assert.ok(!marks.some((mk) => mk.data && /legend|key/i.test(String(mk.data))),
      `${rel} "${title}": a legend drawn as text marks; use Plot's color legend`);
    if (!keyed) continue;
    assert.ok(color && typeof color === "object", `${rel} "${title}": colour by field with no color scale`);
    if (color.scheme === "observable10") continue; // unordered set, distinct hues
    assert.ok(RAMP_TYPES.has(color.type), `${rel} "${title}": color.type ${color.type} is not a ramp`);
    assert.ok(SEQUENTIAL.has(String(color.scheme).toLowerCase()) || Array.isArray(color.range),
      `${rel} "${title}": color scheme ${color.scheme} is not sequential`);
    assert.equal(color.legend, true, `${rel} "${title}": ramp colour without legend: true`);
  }
}
// 7 since Economic Costs split its chart in two (the costs, then the health gain; Bryan's edits, 2026-12-16)
assert.equal(charts, 7, `expected the 7 PlotCharts in Part 1's intro and pages, found ${charts}`);

// The survey tree (::scratch{block="survey-tree"} on 1.1): a two-way unordered
// split, which takes Observable 10's first two colours.
const tree = fs.readFileSync(path.join(SITE, "src", "survey-tree.mjs"), "utf8");
const COLOR = /const COLOR = (\{[^}]*\});/.exec(tree)?.[1];
assert.ok(COLOR, "survey-tree.mjs: COLOR map not found");
const colors = Object.values(Function(`return ${COLOR}`)()).map((c) => c.toLowerCase()).sort();
assert.deepEqual(colors, ["#4269d0", "#efb118"], "survey tree: Safety/Convenience must be observable10's first two");

console.log(`legends-part1-charts-test: ${charts} PlotCharts and the survey tree pass`);
