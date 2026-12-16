#!/usr/bin/env node
// Two front page fixes from Bryan's review of the front page:
//   row 47: the chart source lines end after their links, with no "Details at the end of this doc."
//   row 50: the survey tree's citywide-survey link goes to SFCTA's copy of the FM3 slides, and GrowSF's
//           top item reads "More frequent, reliable buses and trains".
//
//   node site/tests/front-page-review-fixes-test.mjs
import fs from "node:fs";
import path from "node:path";
import { SURVEYS } from "../src/survey-blocks.mjs";

const fails = [];

const embeds = path.join(import.meta.dirname, "..", "data", "embeds");
const intro = fs.readdirSync(embeds).filter((f) => /^intro-.*\.html$/.test(f));
if (!intro.length) fails.push("no data/embeds/intro-*.html found");
for (const f of intro) {
  if (fs.readFileSync(path.join(embeds, f), "utf8").includes("Details at the end of this doc")) {
    fails.push(`data/embeds/${f} still says "Details at the end of this doc"`);
  }
}

const SFCTA = "https://www.sfcta.org/sites/default/files/2021-11/Item%207%20-%20SFMTA%20proposed%202022%20GO%20Bond%20PRESENTATION.pdf#page=5";
const citywide = SURVEYS.find((s) => s.name === "SFMTA citywide survey");
if (!citywide) fails.push("no SFMTA citywide survey panel");
else if (citywide.url !== SFCTA) fails.push(`citywide survey link is ${citywide.url}, want ${SFCTA}`);

const labels = SURVEYS.flatMap((s) => s.rows.map((r) => r[0]));
if (!labels.includes("More frequent, reliable buses and trains")) fails.push('no "More frequent, reliable buses and trains" row');
if (labels.includes("More frequent buses and trains")) fails.push('old label "More frequent buses and trains" still present');

if (fails.length) { console.error(`FAIL front-page-review-fixes:\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`front-page-review-fixes: ok (${intro.length} intro embeds, survey link and label)`);
