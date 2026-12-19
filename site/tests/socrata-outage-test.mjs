// DataSF not answering keeps the last good copy: on 2026-12-19 one HTTP 503 on the refresh's last step threw away a
// four-hour run. lib/socrata.mjs now retries, then uses the held rows and records the source as failed; any other
// error, and an outage with nothing held, still stops the step.
//   node tests/socrata-outage-test.mjs
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "socrata-outage-"));
process.env.PIPELINE_STATE_DIR = path.join(dir, "state");
process.env.SOCRATA_RETRY_MS = "1,1,1";
const { fetchAllCached, UpstreamDown } = await import("../scripts/lib/socrata.mjs");
const state = () => JSON.parse(fs.readFileSync(path.join(dir, "state", "sources.json"), "utf8"))["site-socrata:abcd-1234"];
const cacheDir = path.join(dir, "cache");
const read = () => fetchAllCached("abcd-1234", { cacheDir });

let calls = 0, answer;
globalThis.fetch = async (url) => { calls++; return answer(String(url)); };
const ok = (body) => new Response(JSON.stringify(body));
const serve = (marker, rows) => (url) =>
  ok(url.includes("/api/views/") ? { rowsUpdatedAt: marker } : url.includes("count(1)") ? [{ count_1: String(rows.length) }] : rows);
const down = (status) => () => new Response("Site Currently Unavailable", { status });

// Nothing held: an outage stops the step rather than publishing from nothing.
answer = down(503);
await assert.rejects(read(), UpstreamDown);
assert.equal(calls, 4, "one try and three retries");

// A good read, then an unchanged one.
answer = serve(1, [{ a: 1 }, { a: 2 }]);
assert.equal((await read()).fromCache, false);
assert.equal(state().status, "changed");
assert.equal((await read()).fromCache, true);
const good = state();
assert.equal(good.status, "unchanged");

// One 503, then an answer: the retry is enough.
let first = true;
answer = (url) => (first ? ((first = false), down(503)()) : serve(1, [{ a: 1 }, { a: 2 }])(url));
assert.equal((await read()).upstreamFailed, undefined);

// Down throughout, each way: the held rows, with the source recorded as failed since its last good check.
for (const [name, a] of [
  ["503", down(503)], ["429", down(429)], ["403", down(403)],
  ["dropped connection", () => { throw new TypeError("fetch failed"); }],
  ["timeout", () => { throw new DOMException("timed out", "TimeoutError"); }],
  ["down after the marker moved", (url) => (url.includes("/api/views/") ? ok({ rowsUpdatedAt: 2 }) : down(503)())],
]) {
  answer = a;
  const r = await read();
  assert.deepEqual(r.rows, [{ a: 1 }, { a: 2 }], name);
  assert.ok(r.upstreamFailed, name);
  assert.equal(state().status, "failed", name);
  assert.ok(state().last_good >= good.checked, name);
}
// With the record gone (a killed run drops it), the source ages from the day its held rows were read, not from never.
fs.rmSync(path.join(dir, "state"), { recursive: true });
answer = down(503);
assert.equal((await read(), state().last_good), `${JSON.parse(fs.readFileSync(path.join(cacheDir, "abcd-1234.json"), "utf8")).fetchedOn}T00:00:00`);
// The held copy kept its own marker, so the next good answer is read.
answer = serve(2, [{ a: 1 }, { a: 2 }, { a: 3 }]);
assert.equal((await read()).rows.length, 3);
assert.equal(state().status, "changed");

// Not an outage: a 404, a 200 that isn't JSON, and a short read still stop the step.
for (const a of [down(404), () => new Response("<html>"),
  (url) => ok(url.includes("/api/views/") ? { rowsUpdatedAt: 9 } : url.includes("count(1)") ? [{ count_1: "5" }] : [])]) {
  answer = a;
  await assert.rejects(read(), (e) => !(e instanceof UpstreamDown));
}
// refresh-socrata.py reads "socrata:<id>" to decide whether its own copy is current, so this never writes it.
assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, "state", "sources.json"), "utf8"))), ["site-socrata:abcd-1234"]);
fs.rmSync(dir, { recursive: true });
console.log("DataSF outage: retried, held copy kept, source recorded as failed; other errors still stop the step");
