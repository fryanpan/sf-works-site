// Each publish tags the next patch version, and never a new minor or major one (site/scripts/next-version.mjs).
import assert from "node:assert/strict";
import { nextVersion } from "../scripts/next-version.mjs";

assert.equal(nextVersion([]), "v0.1.0", "the first release");
assert.equal(nextVersion(["v0.1.0"]), "v0.1.1");
assert.equal(nextVersion(["v0.1.2", "v0.1.10", "v0.1.9"]), "v0.1.11", "compares as numbers, not text");
assert.equal(nextVersion(["v0.1.99", "v0.2.0"]), "v0.2.1", "continues from a minor version a person tagged");
assert.equal(nextVersion(["convenience-routes-f91f41255343", "v1", "v0.1", "v0.1.0-rc1", ""]), "v0.1.0", "ignores other tags");
console.log("next-version-test: ok");
