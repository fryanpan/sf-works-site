// Runs the commands of `npm run check` several at a time, for CI: the commands come from package.json's "check", so a
// check added there runs here too. Every command runs even after one fails, each one's output prints whole when it
// ends, and the run fails if any failed.
//
//   node scripts/run-checks.mjs [--shard i/n] [--jobs k] [--skip "<command>"]
//
// --shard i/n runs every nth command, starting at the ith, so CI can split them over n machines; the n shards
// together run every command. --skip leaves out a command that runs elsewhere, and fails if "check" no longer has it.
// Run from site/.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

const args = process.argv.slice(2);
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or);
const [i, n] = opt("--shard", "1/1").split("/").map(Number);
if (!(n >= 1 && i >= 1 && i <= n)) throw new Error("--shard wants i/n with 1 <= i <= n");
const jobs = Number(opt("--jobs", os.availableParallelism()));
const skip = opt("--skip", null);
let all = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts.check.split(" && ");
if (skip) {
  if (!all.includes(skip)) throw new Error(`npm run check no longer runs "${skip}": update what skips it`);
  all = all.filter((c) => c !== skip);
}
const queue = all.filter((_, j) => j % n === i - 1);
const total = queue.length, failed = [];
const env = { ...process.env, PATH: `${process.cwd()}/node_modules/.bin:${process.env.PATH}` };

const run = (cmd) => new Promise((done) => {
  const t = Date.now(), out = [];
  const p = spawn("bash", ["-e", "-c", cmd], { env, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (d) => out.push(d));
  p.stderr.on("data", (d) => out.push(d));
  p.on("error", (e) => { out.push(Buffer.from(`${e.message}\n`)); });
  p.on("close", (code) => {
    if (code !== 0) failed.push(cmd);
    console.log(`\n== ${code === 0 ? "ok" : "FAILED"}, ${((Date.now() - t) / 1000).toFixed(1)} s: ${cmd.slice(0, 120)}\n${Buffer.concat(out).toString()}`);
    done();
  });
});
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await run(queue.shift()); }));
console.log(failed.length ? `\n${failed.length} of ${total} checks FAILED:\n  ${failed.join("\n  ")}` : `\nall ${total} checks passed`);
process.exit(failed.length ? 1 : 0);
