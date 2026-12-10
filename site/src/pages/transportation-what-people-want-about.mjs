// About the data for Survey Results on What People Want: who answered each citywide poll, how the four neighborhood
// plans' results were read and ranked.
//
// Bryan, 2026-12-05: "about this data pages that are split up to match each tool and page that needs one". Every
// figure here comes from the files the page itself reads: SURVEYS in and TREE_SURVEYS in src/survey-blocks.mjs (those the tree uses), the City Survey wave in
// data/city-survey-night.json, and data/community-plans/survey-results.json (the plans, read on its `read` date). The
// rank rule is ranked() in transportation-what-people-want.mjs. Published like its page, which is not a draft.

import { page } from "../layout.mjs";
import { esc } from "../html.mjs";
import { CITY_SURVEY, treeSurveys } from "../survey-tree.mjs";
import { D } from "./transportation-what-people-want.mjs";

export const path = "/transportation/what-people-want/about";
export const file = "transportation/what-people-want/about/index.html";

// The polls the tree shows, the City Survey apart, since it has its own read date and no poll report.
const POLLS = treeSurveys().filter((s) => s.name !== CITY_SURVEY.name);
const READS = [...new Set(POLLS.map((s) => s.read))].sort();
export const dataUpdated = [D.read, ...READS, CITY_SURVEY.read];
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"][POLLS.length] ?? POLLS.length;

const TITLE = "About the Survey Results on What People Want";
const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;

const SOURCES = [
  ...POLLS.map((s) => ({ label: `${s.name}, ${s.when}`, href: s.url, read: s.read, group: "Citywide Polls" })),
  { label: `City Controller's Office, City Survey ${CITY_SURVEY.when} (DataSF)`, href: CITY_SURVEY.url, read: CITY_SURVEY.read, group: "Citywide Polls" },
  ...D.plans.map((p) => ({ label: `${p.agency}, ${p.plan} (${p.plan_year})`, href: p.survey_url || p.plan_url, read: D.read, group: "Neighborhood Plans" })),
];

export function render() {
  const polls = POLLS.map((s) => `<li>${link(s.url, `${s.name}, ${s.when}`)}: ${esc(s.sample)}</li>`).join("\n");
  const body = `<div class="wpw-about">
<h1>${TITLE}</h1>
<p class="lede">Where the figures on <a href="/transportation/what-people-want">Survey Results on What People Want</a> come from, and how we ranked and grouped them.</p>

<h2>The Citywide Polls</h2>
<p>The tree at the top shows results from ${COUNT} citywide polls, read from each poll's own report on ${READS.join(" and ")}, and the night safety share from the Controller's ${link(CITY_SURVEY.url, `${CITY_SURVEY.when} City Survey`)}, read on ${CITY_SURVEY.read}. Who answered each poll:</p>
<ul>
${polls}
</ul>
<p>We placed each result under Safety or Convenience ourselves. A leaf shows only the results that fit it, so a poll's other items aren't on the tree.</p>

<h2>The Four Neighborhood Plans</h2>
<p>Each plan's chart shows the results its own document prints, read on ${D.read}. In the grid, an item's rank is its place in its own survey, and items that tie share a rank.</p>
</div>`;
  return page({
    title: TITLE,
    description: "Where the citywide polls and neighborhood plan surveys on Survey Results on What People Want come from, and how we ranked and grouped their results.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
