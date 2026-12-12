// A wordless story step (no card, the map alone) is only for staging a zoom: the step after it carries words and
// flies the map to a camera or a corner. Anywhere else it reads as the story stalling with no card (Bryan, 2026-12-08,
// on the convenience story's empty step after District 3: "This stalls and there's no card while scrolling").
//
// Run: node tests/story-wordless-content-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "content");
const files = [];
(function walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.mdx?$/.test(e.name)) files.push(p);
  }
})(root);

let fail = 0, seen = 0;
const check = (ok, msg) => { if (!ok) { fail++; console.error("FAIL", msg); } };
for (const f of files) {
  const t = readFileSync(f, "utf8");
  const steps = [...t.matchAll(/<MapStep state=\{(\{.*?\})\}(?: states=[^\n]*\})?>([\s\S]*?)<\/MapStep>/g)].map((m) => ({ state: JSON.parse(m[1]), words: m[2].trim() }));
  steps.forEach((s, i) => {
    if (s.words) return;
    seen++;
    const next = steps[i + 1];
    check(next && next.words && (next.state.camera || next.state.corner), `${f.slice(root.length + 1)}: wordless step ${i + 1} doesn't stage a zoom into the next step`);
  });
}
// The guard itself: the convenience story's old empty step fails it.
const bad = [{ state: { overview: "multiples" }, words: "" }, { state: { overview: "multiples", district: 10 }, words: "District 10" }];
check(!(bad[1].words && (bad[1].state.camera || bad[1].state.corner)), "the guard fails a wordless step before a step with no zoom");
console.log(fail ? `${fail} failed` : `ok: ${files.length} docs, ${seen} wordless step(s), each staging a zoom`);
process.exit(fail ? 1 : 0);
