// Turn a map story's script (the step text page Bryan edits) into the article's <MapStory> block, and check the two
// agree. Bryan, 2026-12-11: "start building more structured, scripted tools to do it ... have a script that helps you
// translate into dynamic components in the mdx page and on site".
//
//   node scripts/story-script.mjs <script.mdx> [--article <article.mdx>]          per-card differences (the default)
//   node scripts/story-script.mjs <script.mdx> --unmapped                          map lines it couldn't read
//   node scripts/story-script.mjs <script.mdx> --block                             the <MapStory> block it would write
//   node scripts/story-script.mjs <script.mdx> --apply-staging [--article <f>]     write that block into the article
//
// A script is a list of cards. It reads two forms of card:
//
//   the structured one, a <StoryCard> tag:
//     <StoryCard n="6" title="Intro to Biking Comfort Map">
//     Map: bike; streets; whole city
//     1.1: callout JFK Promenade
//     1.2 (3s): callout Slow Sanchez
//     2: only 70%+ comfortable
//     Ask: anything the map can't do yet, in words
//
//     Switching from walking to biking, ...
//     </StoryCard>
//
//   and the free-text one the comfort script uses today ("## 6. Title", then "Map: 1. ... 1.1 ..." and the text), read
//   as well as it can be, with every phrase it couldn't place listed rather than guessed.
//
// A map line is phrases split by ";". Each phrase is one of the map's words (MAPS below); a phrase that is none of them
// is reported, and --apply-staging refuses to write while any is left. "callout X" adds X to the callouts already shown,
// so 1.1, 1.2, 1.3 bring them in one after another; "factors N" marks the corner panel's top N; "(Ns)" or "after Ns" sets
// the wait before a timed change. The card's words keep their [2] and [1.2] marks as typed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findDescriptions } from "../src/story-descriptions.mjs";
import { CALLOUTS } from "../src/comfort-map/callouts.mjs";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ARTICLES = { comfort: path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/comfort.mdx") };

// The words each map's script may use, as [pattern, what it sets]. A pattern is tried against one phrase, lower-cased.
const DISTRICT = /\bdistrict\s+(\d{1,2})\b/;
export const MAPS = {
  comfort: {
    callouts: Object.keys(CALLOUTS),
    // short names the free-text script uses for a callout
    aliases: { "JFK Promenade": ["jfk"], "Portola painted lane": ["portola"], "Slow Sanchez": ["sanchez"], "Valencia": ["valencia"], "17th Street Quick Build": ["17th street quick build", "17th st quick build"] },
    words: [
      [/^(walk|walking)( comfort)?\b/, () => ({ mode: "walk" })],
      [/^(bike|biking|bicycle)( comfort)?\b/, () => ({ mode: "bike" })],
      [/^(whole city|citywide|all of sf)$/, () => ({})],
      [DISTRICT, (m) => ({ d: Number(m[1]) })],
      [/\b(high injury network|hin)\b/, () => ({ ctx: ["hin"] })],
      [/^traffic( layer)?( on top)?$/, () => ({ top: "traffic" })],
      [/^(streets|blocks only|streets only)$/, () => ({ lay: "streets" })],
      [/\b(\d{2})%\+|^only (\d{2})%( comfortable)?$|^min (\d{2})$/, (m) => ({ min: Number(m[1] || m[2] || m[4]) })],
      [/^corner\s+(-?\d+\.\d+),\s*(-?\d+\.\d+)$/, (m) => {
        // typed as Google gives it, latitude first
        const a = Number(m[1]), b = Number(m[2]), [lat, lng] = Math.abs(a) < 90 && Math.abs(b) > 90 ? [a, b] : [b, a];
        return { corner: [lng, lat], camera: { center: [lng, lat], zoom: 17 } };
      }],
      [/^(with its )?(score )?panel( open)?$/, () => ({ panel: true })],
      [/^(top )?(\d) factors?$|^factors? (\d)$/, (m) => ({ factors: Number(m[2] || m[3]) })],
      [/^fade( in)?( the)? text$|^text$/, () => ({})],
    ],
    // the order a state's keys are written in
    order: ["mode", "d", "ctx", "top", "lay", "streets", "min", "corner", "panel", "camera", "callouts", "factors"],
  },
};

// ---- the article's block ----

// The {...} after `name=` in a tag, braces balanced and strings skipped.
function braced(s, from) {
  let depth = 0, inStr = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return s.slice(from, i + 1);
  }
  throw new Error("unbalanced braces at " + from);
}
function prop(tag, name) {
  const at = tag.indexOf(name + "={");
  if (at < 0) return undefined;
  return JSON.parse(braced(tag, at + name.length + 1).slice(1, -1));
}

/** The article's story: its open tag, and per step the tag's state and states, the title, the paragraphs and, as `show`,
 * the comment saying what it should show (src/story-descriptions.mjs), where it has one. */
export function parseArticle(text) {
  // A description may name any tag, so the story's end is looked for with the descriptions blanked, their length kept.
  const all = findDescriptions(text, "the article");
  const plain = all.reduce((t, d) => t.slice(0, d.start) + " ".repeat(d.end - d.start) + t.slice(d.end), text);
  const start = plain.indexOf("<MapStory"), end = plain.indexOf("</MapStory>");
  if (start < 0 || end < 0) throw new Error("no <MapStory> block");
  const block = text.slice(start, end + "</MapStory>".length);
  const open = block.slice(0, block.indexOf(">") + 1);
  const shows = all.filter((d) => d.start > start && d.end < end).map((d) => ({ ...d, start: d.start - start, end: d.end - start }));
  const cards = [];
  let at = 0;
  while ((at = block.indexOf("<MapStep", at)) >= 0) {
    const tagEnd = (() => { let i = at, depth = 0; for (; i < block.length; i++) { if (block[i] === "{") depth++; else if (block[i] === "}") depth--; else if (block[i] === ">" && !depth) return i; } return -1; })();
    const tag = block.slice(at, tagEnd + 1), d = shows.find((x) => x.step === cards.length + 1), close = block.indexOf("</MapStep>", d ? d.end : tagEnd);
    const paras = block.slice(d ? d.end : tagEnd + 1, close).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    const title = /^\*\*(.+)\*\*$/.test(paras[0] || "") ? paras.shift().slice(2, -2) : "";
    cards.push({ state: prop(tag, "state") || {}, states: prop(tag, "states") || {}, title, paras, ...(d && { show: block.slice(d.start, d.end) }) });
    at = close;
  }
  return { block, open, cards };
}

// JSON as the articles write it: a space after each ":" and ",".
export function json(v) {
  if (Array.isArray(v)) return "[" + v.map(json).join(", ") + "]";
  if (v && typeof v === "object") return "{" + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ": " + json(x)).join(", ") + "}";
  return JSON.stringify(v);
}

export function buildBlock(open, cards) {
  const steps = cards.map((c) => {
    const states = Object.keys(c.states || {}).length ? ` states={${json(c.states)}}` : "";
    return `<MapStep state={${json(c.state)}}${states}>\n\n` + (c.show ? `${c.show}\n\n` : "") + (c.title ? `**${c.title}**\n\n` : "") + c.paras.join("\n\n") + "\n\n</MapStep>";
  });
  return open + "\n" + steps.join("\n") + "\n</MapStory>";
}

// ---- the script ----

function ordered(map, st) {
  const out = {};
  for (const k of map.order) if (k in st) out[k] = st[k];
  for (const k of Object.keys(st)) if (!(k in out)) out[k] = st[k];
  return out;
}
const norm = (s) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

// The callouts a phrase names: a name in quotes or in full, or a short name the map knows.
function calloutsIn(map, text) {
  const t = norm(text).toLowerCase(), found = [];
  for (const name of map.callouts) {
    const short = (map.aliases[name] || []).map((a) => a.toLowerCase());
    const at = [name.toLowerCase(), ...short].map((a) => t.search(new RegExp("(^|[^a-z0-9])" + a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9])"))).filter((i) => i >= 0);
    if (at.length) found.push([Math.min(...at), name]);
  }
  return found.sort((a, b) => a[0] - b[0]).map((f) => f[1]);
}

/**
 * One step's map words, on top of the state before it. Returns { state, after, unmapped }: what it sets, the wait it
 * names, and the phrases it couldn't place.
 */
export function readStep(map, words, prev, opts = {}) {
  let state = { ...prev }, after, unmapped = [];
  let text = norm(words).replace(/\(\s*(\d+(?:\.\d+)?)\s*s\s*\)|\bafter (\d+(?:\.\d+)?)\s*s\b/i, (_, a, b) => { after = Number(a || b); return ""; });
  for (let phrase of text.split(/;|\.(?:\s|$)/)) {
    phrase = phrase.trim().replace(/^[-–:]+\s*/, "");
    if (!phrase) continue;
    const low = phrase.toLowerCase();
    const names = calloutsIn(map, phrase);
    if (/^\+?\s*callouts?\b/.test(low) && !names.length) { unmapped.push(phrase); continue; }
    let hit = false;
    if (names.length && (opts.free || /^\+?\s*callouts?\b/.test(low))) {
      state.callouts = [...(state.callouts || []), ...names.filter((n) => !(state.callouts || []).includes(n))];
      hit = true;
      if (!opts.free) continue;
    }
    // a phrase of several map words joined by "," still reads as one each
    const parts = low.split(/,(?!\s*[-\d])\s*/);
    for (const part of parts) {
      const w = map.words.find(([re]) => re.test(part.trim()));
      if (w) { Object.assign(state, w[1](part.trim().match(w[0]))); hit = true; }
    }
    if (!hit) unmapped.push(phrase);
  }
  return { state, after, unmapped };
}

// The steps a map text names: "1." or "1" at a line's start or the text's, and "1.1" anywhere.
function stepsOf(mapText) {
  const out = [];
  // a step number typed straight after a word ("highlighted2. Fade") still starts a step when a capital follows
  const re = /(?:^|\n)\s*(?:[-*]\s*)?(\d)(?:\.0)?[.:)]?\s+(?=\S)|(?<=[a-z])(\d)\.\s+(?=[A-Z])|(?<![\d.])(\d\.[1-9]\d?)(?![\d])\s*(?:\([^)]*\))?[.:]?\s*/g;
  let m, last = null, base = "";
  const marks = [];
  while ((m = re.exec(mapText))) marks.push({ key: m[1] || m[2] || m[3], at: m.index, end: re.lastIndex, raw: m[0] });
  if (!marks.length || marks[0].at > 0 && mapText.slice(0, marks[0].at).trim()) base = mapText.slice(0, marks.length ? marks[0].at : mapText.length).replace(/[\s\-*]+$/, "");
  marks.forEach((k, i) => {
    let body = mapText.slice(k.end, i + 1 < marks.length ? marks[i + 1].at : mapText.length).replace(/[\s\-*]+$/, "");
    const wait = /\((\d+(?:\.\d+)?)\s*s\)/.exec(k.raw);
    if (wait) body = `(${wait[1]}s) ` + body;
    out.push({ key: k.key, body });
  });
  if (base.trim()) out.unshift({ key: "1", body: base });
  // two bodies for one step (a "1" line and a "1.0" line) are one step
  const merged = [];
  for (const s of out) { const same = merged.find((x) => x.key === s.key); if (same) same.body += "; " + s.body; else merged.push({ ...s }); }
  return merged;
}

/** A card's map text and paragraphs read into the article's state and states, with what couldn't be placed. */
export function readCard(map, mapText, opts = {}) {
  const steps = stepsOf(mapText);
  let state = {}, states = {}, unmapped = [], prev = {};
  for (const s of steps.length ? steps : [{ key: "1", body: mapText }]) {
    const beat = s.key.split(".")[0];
    if (s.key === "1") { const r = readStep(map, s.body, {}, opts); state = r.state; prev = r.state; unmapped.push(...r.unmapped.map((u) => `${s.key}: ${u}`)); continue; }
    const r = readStep(map, s.body, prev, opts);
    // a timed or later step writes only what it changes
    const diff = {};
    for (const [k, v] of Object.entries(r.state)) if (JSON.stringify(prev[k]) !== JSON.stringify(v)) diff[k] = v;
    if (r.after !== undefined) diff.after = r.after;
    states[s.key] = ordered(map, diff);
    prev = r.state;
    unmapped.push(...r.unmapped.map((u) => `${s.key}: ${u}`));
    void beat;
  }
  return { state: ordered(map, state), states, unmapped };
}

/** The script's cards: { n, title, mapText, paras, ask } in order, from <StoryCard> tags or "## N. Title" sections. */
export function parseScript(text) {
  const cards = [];
  const tags = [...text.matchAll(/<StoryCard\b([^>]*)>([\s\S]*?)<\/StoryCard>/g)];
  if (tags.length) {
    for (const [, attrs, body] of tags) {
      const n = Number((/\bn="?(\d+)"?/.exec(attrs) || [])[1]), title = (/\btitle="([^"]*)"/.exec(attrs) || [])[1] || "";
      const lines = body.split("\n"), mapLines = [], rest = [];
      let ask = [];
      for (const line of lines) {
        const m = /^\s*(Map|\d(?:\.\d+)?(?:\s*\([^)]*\))?|Ask)\s*:\s*(.*)$/.exec(line);
        if (!m) { rest.push(line); continue; }
        if (m[1] === "Ask") ask.push(m[2]);
        else mapLines.push(m[1] === "Map" ? "1: " + m[2] : `${m[1]}: ${m[2]}`);
      }
      cards.push({ n, title, mapText: mapLines.join("\n"), paras: rest.join("\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), ask, structured: true });
    }
    return cards;
  }
  // the free-text form: "## 6. Title", a Map part, then the words
  const parts = text.split(/^##\s+(?=\d+\.)/m).slice(1);
  for (const part of parts) {
    const head = /^(\d+)\.\s*(.*)\n/.exec(part), n = Number(head[1]), title = head[2].trim();
    let body = part.slice(head[0].length);
    let mapText = "", words = body;
    const mapAt = /(^|\n)\s*(?:\*\*Map\*\*:?|#{3}\s*Map\s*|Map:)/.exec(body);
    if (mapAt) {
      const after = body.slice(mapAt.index + mapAt[0].length);
      const textAt = /(^|\n)\s*(?:\*\*Text:?\*\*:?|#{3}\s*Text\s*|Text:)\s*\n/.exec(after);
      if (textAt) { mapText = after.slice(0, textAt.index); words = after.slice(textAt.index + textAt[0].length); }
      else {
        // no Text marker: the map is the first paragraph after "Map:", or the list under it
        const paraEnd = after.search(/\n\s*\n(?!\s*[-*]\s)/);
        const first = after.replace(/^\s*\n/, "");
        const cut = first.search(/\n\s*\n(?!\s*[-*]\s)/);
        mapText = cut < 0 ? first : first.slice(0, cut);
        words = cut < 0 ? "" : first.slice(cut);
        void paraEnd;
      }
    }
    cards.push({ n, title, mapText: mapText.trim(), paras: words.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), ask: [], structured: false });
  }
  return cards;
}

/** The script read into article cards, and every phrase it couldn't place, per card. */
export function scriptCards(text, mapName = "comfort") {
  const map = MAPS[mapName];
  let before = {};
  return parseScript(text).map((c) => {
    const r = readCard(map, c.mapText, { free: !c.structured });
    // a card that doesn't name the mode or the layer keeps the card before's
    for (const k of ["mode", "lay"]) if (!(k in r.state) && k in before) r.state = ordered(map, { ...r.state, [k]: before[k] });
    before = r.state;
    return { n: c.n, title: c.title, paras: c.paras, state: r.state, states: r.states, unmapped: r.unmapped, ask: c.ask };
  });
}

/** Per card, what differs between the script and the article: title, words, state, timed states. */
export function diffCards(script, article) {
  const out = [], same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
  const n = Math.max(script.length, article.cards.length);
  for (let i = 0; i < n; i++) {
    const s = script[i], a = article.cards[i], d = [];
    if (!s) { out.push({ card: i + 1, diffs: ["in the article, not the script"] }); continue; }
    if (!a) { out.push({ card: i + 1, diffs: ["in the script, not the article"] }); continue; }
    if (norm(s.title) !== norm(a.title)) d.push(`title: script "${s.title}", article "${a.title}"`);
    const sw = norm(s.paras.join(" ")), aw = norm(a.paras.join(" "));
    if (sw !== aw) d.push(`words: script "${sw}"\n          article "${aw}"`);
    if (!same(s.state, a.state)) d.push(`state: script ${json(s.state)}, article ${json(a.state)}`);
    if (!same(s.states, a.states)) d.push(`states: script ${json(s.states)}, article ${json(a.states)}`);
    if (s.unmapped.length) d.push(`(the script's map has ${s.unmapped.length} line(s) the tool couldn't read, so its state may be short)`);
    if (d.length) out.push({ card: i + 1, diffs: d });
  }
  return out;
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

// ---- the command ----

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--article");
  if (!file) { console.error("usage: story-script.mjs <script.mdx> [--article <article.mdx>] [--unmapped | --block | --apply-staging]"); process.exit(2); }
  const articleFile = args.includes("--article") ? args[args.indexOf("--article") + 1] : ARTICLES.comfort;
  const script = scriptCards(fs.readFileSync(file, "utf8"));
  const articleText = fs.readFileSync(articleFile, "utf8"), article = parseArticle(articleText);
  const unmapped = script.flatMap((c) => c.unmapped.map((u) => `card ${c.n}: ${u}`).concat(c.ask.map((a) => `card ${c.n}: ask: ${a}`)));
  if (args.includes("--unmapped")) { console.log(unmapped.length ? unmapped.join("\n") : "every map line read"); process.exit(0); }
  // A step's description lives only in the article, so it goes to the script's card of the same title.
  const homeless = article.cards.filter((a) => {
    const c = a.show && script.find((s) => !s.show && norm(s.title) === norm(a.title));
    if (c) c.show = a.show;
    return a.show && !c;
  });
  const block = buildBlock(article.open, script);
  if (args.includes("--block")) { console.log(block); process.exit(unmapped.length ? 1 : 0); }
  if (args.includes("--apply-staging")) {
    if (unmapped.length) { console.error("not written: these map lines need reading or building first:\n" + unmapped.join("\n")); process.exit(1); }
    if (homeless.length) { console.error("not written: no card in the script has these steps' titles, so their descriptions would be lost:\n" + homeless.map((a) => a.title || "(no title)").join("\n")); process.exit(1); }
    fs.writeFileSync(articleFile, articleText.replace(article.block, () => block));
    console.log(`wrote ${script.length} cards into ${path.relative(process.cwd(), articleFile)}`);
    process.exit(0);
  }
  const diffs = diffCards(script, article);
  for (const d of diffs) console.log(`card ${d.card}:\n  ` + d.diffs.join("\n  "));
  if (unmapped.length) console.log("\nmap lines not read:\n  " + unmapped.join("\n  "));
  console.log(diffs.length ? `\n${diffs.length} of ${Math.max(script.length, article.cards.length)} cards differ` : "script and article agree");
  process.exit(diffs.length ? 1 : 0);
}
