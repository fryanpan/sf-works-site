// The LTN diagram carries only its street labels (thread fblch63m3fuc).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

test("the LTN diagram has no title, key or paragraphs around it", () => {
  const body = fs.readFileSync(new URL("../data/embeds/ltn-london.html", import.meta.url), "utf8").split("<body>")[1];
  assert.doesNotMatch(body, /<h\d|<p[ >]|<ul|<li[ >]/);
  assert.match(body, /Traffic filter/);
});
