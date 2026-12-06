// The tree at the top of "Survey Results on What People Want": what citywide
// polls found, hung on the Safety and Convenience tree Bryan drew for Part 1.1
// of the safer streets white paper.
//
// Bryan, 2026-11-30, on Part 1.1: "Can you also add the citywide surveys into a
// similar top level diagram on the survey detail page?" His diagram: Safety to
// Low traffic stress and Low risk of crime. Convenience to Shorter trips and
// More frequent transit. Bryan, same day: "Remove easier parking and living
// closer to transit and faster transit from this diagram ... Move the faster
// transit survey request into shorter trips." So the tree is two roots over
// four leaves in one row, and Shorter trips carries the faster-transit polls.
//
// No figure is typed here. Each result names a survey and a row in
// src/survey-blocks.mjs SURVEYS (each survey's own report, read 2026-10-23),
// or the City Survey's citywide night safety share in
// data/neighborhood-travel.json, and the build fails if a row is missing. A
// leaf no citywide poll measured says so. The polls asked different
// questions, so the source line under the tree gives each one's question.
//
// Drawn as inline SVG twice, like the survey blocks: Bryan's shape for a wide
// column, an indented list for a phone. CSS picks one by width.

import fs from "node:fs";
import nodePath from "node:path";
import { SURVEYS } from "./survey-blocks.mjs";
import { esc } from "./html.mjs";

const NT = JSON.parse(fs.readFileSync(nodePath.join(import.meta.dirname, "..", "data", "neighborhood-travel.json"), "utf8"));

// Observable 10's first two colours, as the grid below uses them.
const COLOR = { Safety: "#efb118", Convenience: "#4269d0" };
const INK = "#15181c";
const MUTED = "#59626f";
const LINE = "#9aa1ab";
const RULE = "#d5d8dd";

// Short names on the leaves; the source line carries the full name and link.
const SHORT = {
  "GrowSF Pulse poll": "GrowSF poll, 2024",
  "SFCTA School Access Plan caregiver survey": "SFCTA caregivers, 2023",
  "SFMTA Travel Decision Survey": "SFMTA Travel Decision Survey, 2021",
  "SFMTA citywide survey": "SFMTA citywide poll, 2021",
};

// The SURVEYS question where it reads as a stem ("Very or extremely important to").
const QUESTION = { "SFMTA citywide survey": "Rated very or extremely important" };

const CITY_SURVEY = {
  name: "City Survey",
  when: NT.asof.city_survey,
  url: "https://data.sfgov.org/d/nufj-bfbw",
  question: "Feel unsafe walking alone at night, rated 1 or 2 of 5",
};

/** A result from SURVEYS by survey name and row label, shown under `text`. */
function poll(survey, row, text) {
  const s = SURVEYS.find((x) => x.name === survey);
  const r = s && s.rows.find(([label]) => label === row);
  if (!r) throw new Error(`survey-tree: no row "${row}" in survey "${survey}" (src/survey-blocks.mjs)`);
  return { pct: r[1], text, src: SHORT[survey] ?? `${survey}, ${s.when}`, survey: s };
}

function citySurveyNight() {
  const v = NT.city?.night;
  if (typeof v !== "number") throw new Error("survey-tree: data/neighborhood-travel.json has no city.night");
  return { pct: Math.round(v), text: "Feel unsafe walking alone at night", src: `City Survey, ${CITY_SURVEY.when}`, survey: CITY_SURVEY };
}

export function tree() {
  return [
    {
      k: "Safety",
      kids: [
        {
          k: "Low traffic stress",
          res: [
            poll("GrowSF Pulse poll", "Pedestrian safety", "Invest in pedestrian safety"),
            poll("SFMTA citywide survey", "Street safety for walking", "Street safety for walking"),
            poll("GrowSF Pulse poll", "Protected bike lanes", "Invest in protected bike lanes"),
          ],
        },
        {
          k: "Low risk of crime",
          res: [
            poll("SFMTA Travel Decision Survey", "Safety onboard or waiting", "Safety on board or waiting would get them riding more"),
            citySurveyNight(),
          ],
        },
      ],
    },
    {
      k: "Convenience",
      kids: [
        {
          k: "Shorter trips",
          res: [
            poll("SFCTA School Access Plan caregiver survey", "Long trips", "Long trips make the school trip stressful"),
            poll("SFMTA citywide survey", "Quick, convenient transit to all of SF", "Quick, convenient transit to all of SF"),
            poll("SFMTA citywide survey", "Fewer Muni delays", "Fewer Muni delays"),
          ],
        },
        {
          k: "More frequent transit",
          res: [
            poll("GrowSF Pulse poll", "More frequent buses and trains", "Invest in more frequent buses and trains"),
            poll("SFMTA Travel Decision Survey", "More frequent service", "More frequent service would get them riding more"),
          ],
        },
      ],
    },
  ];
}

// ---- text and boxes --------------------------------------------------------

// Public Sans runs about 0.5 em a character at these sizes; 0.53 leaves room.
const wrap = (text, width, size) => {
  const max = Math.max(8, Math.floor(width / (size * 0.53)));
  const lines = [];
  let cur = "";
  for (const w of String(text).split(/\s+/)) {
    if (cur && (cur + " " + w).length > max) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? cur + " " + w : w;
  }
  if (cur) lines.push(cur);
  return lines;
};

const PAD = 9;
const TITLE = 14;
const FIG = 16;
const LAB = 12.5;
const SRC = 11;
const FIG_W = 40;

/** One leaf's box at (x, y), width w: its height and its SVG. */
function box(node, g, x, y, w) {
  const out = [];
  let cy = y + PAD + TITLE;
  for (const line of wrap(node.k, w - 2 * PAD - 4, TITLE)) {
    out.push(`<text x="${x + PAD + 4}" y="${cy}" font-size="${TITLE}" font-weight="600" fill="${INK}">${esc(line)}</text>`);
    cy += TITLE + 3;
  }
  cy += 4;
  const tw = w - 2 * PAD - 4 - FIG_W;
  if (!node.res.length) {
    for (const line of wrap("No citywide survey figure", w - 2 * PAD - 4, LAB)) {
      out.push(`<text x="${x + PAD + 4}" y="${cy + LAB - 2}" font-size="${LAB}" font-style="italic" fill="${MUTED}">${esc(line)}</text>`);
      cy += LAB + 4;
    }
    cy += 2;
  }
  for (const r of node.res) {
    const top = cy;
    out.push(`<text x="${x + PAD + 4}" y="${top + FIG - 2}" font-size="${FIG}" font-weight="700" fill="${INK}">${r.pct}%</text>`);
    let ly = top + LAB;
    for (const line of wrap(r.text, tw, LAB)) {
      out.push(`<text x="${x + PAD + 4 + FIG_W}" y="${ly}" font-size="${LAB}" fill="${INK}">${esc(line)}</text>`);
      ly += LAB + 3;
    }
    for (const line of wrap(r.src, tw, SRC)) {
      out.push(`<text x="${x + PAD + 4 + FIG_W}" y="${ly}" font-size="${SRC}" fill="${MUTED}">${esc(line)}</text>`);
      ly += SRC + 3;
    }
    cy = Math.max(ly, top + FIG + 4) + 5;
  }
  const h = cy - y + PAD - 6;
  const frame =
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="5" fill="#ffffff" stroke="${RULE}"/>` +
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="4" height="${h - 1}" rx="2" fill="${COLOR[g]}"/>`;
  return { h, svg: frame + out.join("") };
}

const measure = (node, g, w) => box(node, g, 0, 0, w).h;

const curve = (x1, y1, x2, y2) => {
  const m = (y1 + y2) / 2;
  return `<path d="M${x1},${y1} C${x1},${m} ${x2},${m} ${x2},${y2}" fill="none" stroke="${LINE}" stroke-width="1.5"/>`;
};

const rootLabel = (x, y, text, anchor = "middle") =>
  `<text x="${x}" y="${y}" font-size="18" font-weight="700" fill="${INK}" text-anchor="${anchor}">${esc(text)}</text>` +
  `<rect x="${anchor === "middle" ? x - 24 : x}" y="${y + 6}" width="48" height="3" rx="1.5" fill="${COLOR[text]}"/>`;

const aria = (T) =>
  "What citywide surveys found, by need. " +
  T.flatMap((root) => {
    const leaves = root.kids.flatMap((k) => [k, ...(k.kids ?? [])]);
    return leaves.map((l) => `${root.k}, ${l.k}: ${l.res.length ? l.res.map((r) => `${r.pct}% ${r.text} (${r.src})`).join(", ") : "no citywide survey figure"}.`);
  }).join(" ");

const svgOpen = (cls, W, H, T) =>
  `<svg class="survey-tree ${cls}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(aria(T))}" font-family="inherit">`;

/**
 * Bryan's shape, for a column 560px wide or more. At 680 it fits the prose
 * column; at 1200 it fills the page's wide results block on a wide screen
 * (Bryan, 2026-12-06: "Let the survey results range a bit wider (e.g. up to
 * 1200px) on wider screens"), drawn at that width so its text stays the same size.
 */
export function wideSVG(T = tree(), W = 680, cls = "wide") {
  const gap = 12;
  const cw = (W - 3 * gap) / 4;
  const colX = (i) => i * (cw + gap);
  const [safety, conv] = T;
  const [shorter, frequent] = conv.kids;
  const row1 = [[safety.kids[0], "Safety"], [safety.kids[1], "Safety"], [shorter, "Convenience"], [frequent, "Convenience"]];
  const rootY = 22;
  const y1 = 92;
  const h1 = Math.max(...row1.map(([n, g]) => measure(n, g, cw)));
  const H = y1 + h1 + 2;
  const out = [];
  const sx = (colX(0) + colX(1) + cw) / 2;
  const cx = (colX(2) + colX(3) + cw) / 2;
  out.push(rootLabel(sx, rootY, "Safety"), rootLabel(cx, rootY, "Convenience"));
  for (let i = 0; i < 4; i++) out.push(curve(i < 2 ? sx : cx, rootY + 16, colX(i) + cw / 2, y1));
  row1.forEach(([n, g], i) => out.push(box(n, g, colX(i), y1, cw).svg));
  return `${svgOpen(cls, W, H, T)}${out.join("")}</svg>`;
}

/** An indented list, for a phone. */
export function narrowSVG(T = tree()) {
  const W = 360;
  const ind = 16;
  const out = [];
  let y = 4;
  for (const root of T) {
    y += 18;
    out.push(rootLabel(0, y, root.k, "start"));
    const trunkTop = y + 12;
    y += 22;
    const elbows = [];
    for (const k of root.kids) {
      const b = box(k, root.k, ind, y, W - ind);
      out.push(b.svg);
      elbows.push(y + 20);
      const kidTop = y + b.h;
      y += b.h + 8;
      if (k.kids) {
        const sub = [];
        for (const kk of k.kids) {
          const bb = box(kk, root.k, 2 * ind, y, W - 2 * ind);
          out.push(bb.svg);
          sub.push(y + 20);
          y += bb.h + 8;
        }
        out.push(`<path d="M${ind + 8},${kidTop} V${sub.at(-1)}" fill="none" stroke="${LINE}" stroke-width="1.5"/>`);
        for (const e of sub) out.push(`<path d="M${ind + 8},${e} H${2 * ind}" fill="none" stroke="${LINE}" stroke-width="1.5"/>`);
      }
    }
    out.push(`<path d="M6,${trunkTop} V${elbows.at(-1)}" fill="none" stroke="${LINE}" stroke-width="1.5"/>`);
    for (const e of elbows) out.push(`<path d="M6,${e} H${ind}" fill="none" stroke="${LINE}" stroke-width="1.5"/>`);
    y += 6;
  }
  return `${svgOpen("narrow", W, y, T)}${out.join("")}</svg>`;
}

const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;

/** The line under the tree: each poll, linked, with the question it asked. */
export function sourceLine(T = tree()) {
  const seen = new Map();
  for (const root of T) for (const k of root.kids) for (const n of [k, ...(k.kids ?? [])]) for (const r of n.res) seen.set(r.survey.name, r.survey);
  const q = (s) => QUESTION[s.name] ?? s.question;
  const parts = [...seen.values()].map((s) => `${link(s.url, s.name)} (${esc(s.when)}): ${esc(q(s))}`);
  return `<p class="chart-source">Each share answers its own survey's question. ${parts.join(". ")}.</p>`;
}

// The widest drawing shows once the page's wide block is its full 1200px
// (1200 plus the block's 24px margin each side), so it is never scaled down.
export const XWIDE_W = 1200;
const XWIDE_MIN = XWIDE_W + 48;

export const TREE_CSS = `
.md-page .survey-tree { display: block; max-width: 100%; height: auto; margin: 16px 0 10px; }
.md-page .survey-tree.narrow, .md-page .survey-tree.xwide { display: none; }
@media (max-width: 559px) {
  .md-page .survey-tree.wide { display: none; }
  .md-page .survey-tree.narrow { display: block; }
}
@media (min-width: ${XWIDE_MIN}px) {
  .md-page .survey-tree.wide { display: none; }
  .md-page .survey-tree.xwide { display: block; }
}
`;

/** The whole block: the three drawings and the source line. */
export function treeHTML() {
  const T = tree();
  return `<figure class="md-chart">${wideSVG(T)}${wideSVG(T, XWIDE_W, "xwide")}${narrowSVG(T)}</figure>\n\n${sourceLine(T)}`;
}
