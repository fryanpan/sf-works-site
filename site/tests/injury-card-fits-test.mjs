// In the scrolling injury story on a laptop, the crash card starts 66px down to clear Skip to End, so its height
// limit must leave room for that offset or its bottom is cut off. Bryan approved this fix on 2026-12-12 after the
// injury story browser test found the card running 30px past the frame.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/pages/embed-street-safety.mjs", import.meta.url), "utf8");
const top = css.match(/html\.sst-flow:not\(\.sst-narrow\)[^{]*\.sm-cardslot \{ top: (\d+)px; \}/);
assert.ok(top, "the wide story view moves the card down");
const max = css.match(/html\.sst-flow:not\(\.sst-narrow\) \.sst \.sm-cardslot \{ max-height: calc\(100% - (\d+)px\); \}/);
assert.ok(max, "the wide story view sets the card's height limit");
assert.ok(Number(max[1]) >= Number(top[1]) + 26, `the limit leaves room for the ${top[1]}px offset plus the bottom margin`);
console.log("injury-card-fits-test: ok");
