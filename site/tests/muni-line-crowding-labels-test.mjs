#!/usr/bin/env node
// Tests that a Muni line page keeps SFMTA's over-capacity measure and the buses' own occupancy levels apart by name.
// Bryan, 2026-12-08, on the 14R's page, asking how "Crowded 1%" can sit beside "Standing room 37%": the monthly chart is
// SFMTA's share of trips over capacity at a tenth or more of stops, and the "How full the buses are" charts are each
// bus's own 511 occupancy level. So the monthly chart's series is "Over capacity", never a bare "Crowded", its title
// says it's SFMTA's, the level is "Seats full, standing", and one line under the first level chart says how they differ.
//
//   node site/tests/muni-line-crowding-labels-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";
const line = await import(path.join(ROOT, "site", "src", "pages", "transportation-muni-line.mjs"));
const { PERIODS, DEFAULT } = await import(path.join(ROOT, "site", "src", "muni.mjs"));

for (const l of ["14R", "38R"]) {
  const html = String(line.pageFor(`transportation/muni/lines/${l}/index.html`).html);
  const frags = PERIODS.filter((w) => w !== DEFAULT).map((w) => String(line.pageFor(`transportation/muni/lines/${l}/p-${w}.json`)?.html || ""));
  for (const [i, h] of [html, ...frags].entries()) {
    const where = i ? `${l} p-${PERIODS.filter((w) => w !== DEFAULT)[i - 1]}.json` : `${l} page`;
    assert.doesNotMatch(h, /Crowded trips, each month/, `${where}: the SFMTA chart's old title "Crowded trips, each month" is back`);
    // The monthly chart's series label: Plot text marks, or the legend, reading "Crowded" on its own
    assert.doesNotMatch(h, />\s*Crowded\s*(<|\d)/, `${where}: a bare "Crowded" label on the SFMTA chart`);
    assert.doesNotMatch(h, /Standing room</, `${where}: the occupancy level still reads "Standing room"`);
  }
  assert.match(html, /Trips over capacity, each month \(SFMTA\)/, `${l}: the SFMTA chart should be titled "Trips over capacity, each month (SFMTA)"`);
  assert.match(html + frags.join(""), /Over capacity/, `${l}: the SFMTA chart's series should read "Over capacity"`);
  assert.match(html, /Seats full, standing/, `${l}: the occupancy level should read "Seats full, standing"`);
  assert.equal((html.match(/is short of SFMTA&#39;s over-capacity line|is short of SFMTA's over-capacity line/g) || []).length, 1, `${l}: the line saying how the two measures differ should appear once`);
}
console.log("muni-line-crowding-labels-test: ok");
