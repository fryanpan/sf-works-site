// A chart's title must say something its page heading doesn't. Bryan, 2026-12-09, on Part 1.2: "No title on the
// chart below" when the chart's title repeated the page's H1 word for word. Every <PlotChart title> in content/
// must differ from its page's front-matter title and its H1.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] || new URL("../content", import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".mdx") ? [p] : []; });
const norm = (s) => s.replace(/[’']/g, "'").replace(/^Estimated\s+/i, "").trim().toLowerCase();
const bad = [];
for (const f of walk(root)) {
  const t = readFileSync(f, "utf8");
  const heads = [(t.match(/^title:\s*"?(.+?)"?\s*$/m) || [])[1], (t.match(/^# (.+)$/m) || [])[1]].filter(Boolean).map(norm);
  for (const m of t.matchAll(/<PlotChart\b[\s\S]*?\btitle="([^"]+)"/g)) if (heads.includes(norm(m[1]))) bad.push(`${f}: "${m[1]}"`);
}
assert.deepEqual(bad, [], `chart titles that repeat their page heading:\n${bad.join("\n")}`);
console.log("chart-title-not-page-title: ok");
