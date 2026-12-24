// A failed release check stops the release (.github/workflows/deploy.yml).
//
// The checks run beside each other and beside the upload, so this holds the wiring: every check is there, its failure
// can't be ignored, the job waits for it before the release step, and the release step itself refuses to release
// unless each one passed by name. The release step's own script is run here with a stand-in for wrangler.
//
//   node tests/deploy-gates-test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import yaml from "js-yaml";

const FILE = path.join(import.meta.dirname, "..", "..", ".github", "workflows", "deploy.yml");
const read = () => yaml.load(fs.readFileSync(FILE, "utf8")).jobs.production.steps;
const RELEASE = "Release the checked version to sf-works.org";
// Every step that must pass before a release, by what it runs. Those with an id are also asked for by the release step.
const GATES = [
  { id: "public", runs: "node site/scripts/check-public.mjs" },
  { runs: "node site/scripts/require-maps-key.mjs" },
  { runs: "node site/scripts/thumbnails.mjs" },
  { runs: "npm run build" },
  { id: "rendered", runs: "node site/scripts/check-rendered-docs.mjs" },
  { id: "versions", runs: "node scripts/check-versions.mjs --dist dist" },
  { id: "unpublished", runs: "node tests/unpublished-pages-test.mjs dist" },
  { id: "upload", runs: "wrangler versions upload" },
];

/** What is wrong with the job's gates, [] when a failure of any of them stops the release. */
function problems(steps) {
  const out = [];
  const release = steps.findIndex((s) => s.name === RELEASE);
  if (release < 0) return ["no release step"];
  // By default a step runs only while every step before it passed; any `if` on it could undo that.
  if (steps[release].if || steps[release].background || steps[release]["continue-on-error"]) out.push("the release step runs only after a pass, in the foreground");
  steps.forEach((s, i) => { if (i !== release && /wrangler (versions )?deploy/.test(s.run ?? "")) out.push(`${s.name} releases`); });
  for (const { id, runs } of GATES) {
    const at = steps.findIndex((s) => (s.run ?? "").includes(runs));
    if (at < 0) { out.push(`nothing runs ${runs}`); continue; }
    const s = steps[at];
    if (at > release) out.push(`${runs} runs after the release`);
    if (s.if || s["continue-on-error"] || (id !== "upload" && /\|\||;/.test(s.run))) out.push(`${runs} can fail or be skipped unnoticed`);
    if (id && s.id !== id) out.push(`${runs} has the id ${s.id}, not ${id}`);
    if (s.background) {
      const waits = steps.findIndex((w, i) => i > at && i < release && [].concat(w.wait ?? []).includes(id) && !w["continue-on-error"]);
      if (waits < 0) out.push(`nothing waits for ${runs} before the release`);
    }
    if (id && !steps[release].env.GATES.includes(`${id}=\${{ steps.${id}.outcome }}`)) out.push(`the release step doesn't ask for ${id}`);
  }
  return out;
}
assert.deepEqual(problems(read()), []);

// The test itself catches each way a gate could stop gating.
const broken = {
  "a check removed": (s) => s.splice(s.findIndex((x) => x.id === "rendered"), 1),
  "a check whose failure is ignored": (s) => { s.find((x) => x.id === "versions")["continue-on-error"] = true; },
  "a wait removed": (s) => s.splice(s.findIndex((x) => [].concat(x.wait ?? []).includes("rendered")), 1),
  "a wait whose failure is ignored": (s) => { s.find((x) => [].concat(x.wait ?? []).includes("unpublished"))["continue-on-error"] = true; },
  "a check moved after the release": (s) => s.push(...s.splice(s.findIndex((x) => x.id === "public"), 1)),
  "a release whatever happened": (s) => { s.find((x) => x.name === RELEASE).if = "always()"; },
  "a release that doesn't ask": (s) => { const r = s.find((x) => x.name === RELEASE); r.env.GATES = r.env.GATES.replace(/rendered=\S+ \S+ \S+/, ""); },
  "a second release step": (s) => s.unshift({ name: "x", run: "npx wrangler deploy" }),
};
for (const [what, how] of Object.entries(broken)) {
  const steps = read();
  how(steps);
  assert.notDeepEqual(problems(steps), [], `not caught: ${what}`);
}

// The release step's script: with every gate passed it releases the uploaded version; with any one failed, cancelled,
// skipped or missing it exits 1 and calls wrangler for nothing.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-gates-"));
try {
  const calls = path.join(dir, "calls");
  fs.writeFileSync(path.join(dir, "npx"), `#!/bin/sh\necho "$@" >> "${calls}"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "git"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const step = read().find((s) => s.name === RELEASE);
  const release = (outcomes) => {
    fs.rmSync(calls, { force: true });
    const GATED = step.env.GATES.replace(/\$\{\{ steps\.(\w+)\.outcome \}\}/g, (_, id) => outcomes[id] ?? "success");
    const script = step.run.replace(/\$\{\{ steps\.upload\.outputs\.version \}\}/g, "v-checked");
    const r = spawnSync("bash", ["-e", "-c", script], { env: { PATH: `${dir}:${process.env.PATH}`, GATES: GATED, BEFORE: "abc", GITHUB_SHA: "0123456789abcdef" }, encoding: "utf8" });
    return { code: r.status, called: fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "", out: r.stdout + r.stderr };
  };
  const ok = release({});
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.called, /wrangler versions deploy v-checked@100%/);
  for (const { id } of GATES.filter((g) => g.id)) {
    for (const outcome of ["failure", "cancelled", "skipped", ""]) {
      const r = release({ [id]: outcome });
      assert.equal(r.code, 1, `${id} ${outcome || "missing"}: the release step must fail`);
      assert.equal(r.called, "", `${id} ${outcome || "missing"}: nothing may be released`);
      assert.match(r.out, new RegExp(`Nothing was released: ${id}`));
    }
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`deploy-gates-test: ${GATES.length} steps gate the release, and a failure in any one releases nothing`);
