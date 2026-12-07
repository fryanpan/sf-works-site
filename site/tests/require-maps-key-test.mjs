#!/usr/bin/env node
// Tests the deploy's maps-key guard (site/scripts/require-maps-key.mjs): it exits 1 with no key, an empty key or a
// blank one, exits 0 with a key, and never prints the key.
//
//   node site/tests/require-maps-key-test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";
const script = path.join(ROOT, "site", "scripts", "require-maps-key.mjs");
const { mapsKeyError } = await import(script);

function run(key) {
  const env = { ...process.env };
  delete env.GOOGLE_MAPS_KEY;
  if (key !== undefined) env.GOOGLE_MAPS_KEY = key;
  return spawnSync(process.execPath, [script], { env, encoding: "utf8" });
}

for (const [label, key] of [["unset", undefined], ["empty", ""], ["blank", "  \n"]]) {
  const r = run(key);
  assert.equal(r.status, 1, `exits 1 when the key is ${label}`);
  assert.match(r.stderr, /GOOGLE_MAPS_KEY is empty/, `says why when the key is ${label}`);
  assert.notEqual(mapsKeyError({ GOOGLE_MAPS_KEY: key }), "", `mapsKeyError reports a ${label} key`);
}

const dummy = "dummy-test-key-not-real";
const ok = run(dummy);
assert.equal(ok.status, 0, "exits 0 with a key");
assert.equal(mapsKeyError({ GOOGLE_MAPS_KEY: dummy }), "", "mapsKeyError accepts a key");
assert.ok(!(ok.stdout + ok.stderr).includes(dummy), "never prints the key");
console.log("require-maps-key: ok");
