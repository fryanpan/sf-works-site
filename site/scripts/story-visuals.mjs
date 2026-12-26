// Turn a story step's "What to show" into its map settings. A writer describes a step in plain English and taps Update
// visual, which leaves an ask in the comment beside the step (src/story-descriptions.mjs). An agent reads the asks here,
// works out the settings, and gets back the one replacement to make, checked against what the map can take. The words of
// a description and a step are never changed, and a description the map can't show in full changes nothing but its answer.
//
//   node scripts/story-visuals.mjs list <file or folder ...>     every ask, one JSON line each: { file, step, for, map, show, state, states }
//   node scripts/story-visuals.mjs watch <file or folder ...>    the same, each as it is made, until stopped
//   node scripts/story-visuals.mjs done <file> <story.step> <for> --state '{...}' [--states '{...}']
//   node scripts/story-visuals.mjs cannot <file> <story.step> <for> "The convenience map has no parking layer"
//
// done and cannot write no file: a file open on the board is changed through the board, so they print { find, replace },
// whose find is in the file once, to pass to the board's find_and_replace as it is. The safe order is in HELP below, which
// --help prints. <for> is the ask's own code, so an
// answer is never given to a later ask. If the writer has changed the words since without asking again, the answer says
// which words it was made from, and the card says the visual is out of date; changed words aren't listed as an ask.
//
// tests/story-visuals-test.mjs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findDescriptions, hashDescription, serializeDescription, tagEnd } from "../src/story-descriptions.mjs";
import { figures } from "../src/convenience-map/story.mjs";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STORIES = path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1");

const files = (args) => args.flatMap((a) => (fs.statSync(a).isDirectory() ? fs.readdirSync(a, { recursive: true }).filter((f) => f.endsWith(".mdx")).map((f) => path.join(a, f)) : [a])).sort();

// A tag's JSON property: { from, to, value } of all of name={...}, or null.
function prop(text, start, end, name) {
  const at = text.slice(start, end).search(new RegExp(`\\s${name}=\\{`));
  if (at < 0) return null;
  const from = start + at + 1, open = text.indexOf("{", from) + 1;
  for (let z = text.indexOf("}", open); z > 0 && z < end; z = text.indexOf("}", z + 1)) try { return { from, to: z + 2, value: JSON.parse(text.slice(open, z + 1)) }; } catch {}
  throw new Error(`${name}={...} isn't JSON`);
}

/** Every step of a page's stories: { story, step, map, start, open, state, states, show }, show as findDescriptions gives it. */
export function steps(text, owner = "the text") {
  const shows = findDescriptions(text, owner), out = [];
  let story = 0, step = 0, map = "";
  for (const m of text.matchAll(/<MapStory map="([^"]+)"|<MapStep\b/g)) {
    if (shows.some((d) => m.index > d.start && m.index < d.end)) continue;   // a tag named in a description
    if (m[1]) { story++; step = 0; map = m[1]; continue; }
    const open = tagEnd(text, m.index);
    step++;
    out.push({ story, step, map, start: m.index, open, state: prop(text, m.index, open, "state"), states: prop(text, m.index, open, "states"), show: shows.find((d) => d.story === story && d.step === step) ?? null });
  }
  return out;
}

/** The asks still open: the words are the ones that were asked for. */
export const asks = (text, owner) => steps(text, owner).filter((s) => s.show?.marker === "asked" && s.show.of === hashDescription(s.show.description)).map((s) => ({ file: owner, step: `${s.story}.${s.step}`, for: s.show.of, map: s.map, asked: s.show.at, show: s.show.description, state: s.state?.value ?? {}, states: s.states?.value ?? {} }));

// ---- What each map can take

const whole = (lo, hi) => (v) => Number.isInteger(v) && v >= lo && v <= hi, oneOf = (...all) => (v) => all.includes(v), yes = (v) => v === true;
const camera = (v) => !!v && typeof v === "object" && (v.bounds ? JSON.stringify(v.bounds).match(/-?\d+(\.\d+)?/g)?.length === 4 : Array.isArray(v.center) && v.center.length === 2 && typeof v.zoom === "number");
const kinds = () => [...new Set(Object.keys(figures()).map((k) => k.split("_")[0]))];
const some = (names) => (v) => (typeof v === "string" ? v.split(",") : []).length > 0 && String(v).split(",").every((x) => names.includes(x));
// The convenience map's settings, as its page reads them (src/convenience-map/story.mjs STORY_HOOK). For the other maps a
// setting must be one that a published story on the same map already uses.
const CONVENIENCE = {
  overview: [oneOf("multiples"), '"multiples", the grid of small maps'], kind: [(v) => kinds().includes(v), () => `one of ${kinds().join(", ")}`],
  mode: [oneOf("best", "muni", "bike", "walk"), "best, muni, bike or walk"], modes: [some(["muni", "bike", "walk"]), 'some of "muni,bike,walk"'], car: [oneOf("1"), '"1"'],
  district: [whole(1, 11), "a district, 1 to 11"], over: [whole(1, 99), "a percent, 1 to 99"], under: [whole(1, 99), "a percent, 1 to 99"],
  block: [(v) => typeof v === "string", '"auto" or a block\'s code'], dest: [(v) => v !== "", "a destination"], route: [(v) => v !== "", "a route"], camera: [camera, "{ center, zoom } or { bounds }"],
  tour: [yes, "true"], controls: [yes, "true"], clicks: [(v) => Array.isArray(v) && v.every((x) => ["muni", "bike", "walk", "car"].includes(x)), "a list of muni, bike, walk and car"],
};
const STORY_KEYS = ["slide", "after", "click", "box"];   // the story's own, on any map
function used(map) {
  const keys = new Set(STORY_KEYS);
  for (const f of files([STORIES])) for (const s of steps(fs.readFileSync(f, "utf8"), f)) if (s.map === map) for (const st of [s.state?.value ?? {}, ...Object.values(s.states?.value ?? {})]) for (const k of Object.keys(st)) keys.add(k);
  return keys;
}

/** What is wrong with a step's settings, each in a sentence; none if the map can take them. */
export function problems(map, state, states = {}) {
  const out = [], known = map === "convenience" ? null : used(map);
  const plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  if (!plain(state)) return ["state must be an object"];
  if (!plain(states)) return ["states must be an object"];
  const look = (st, where, part) => {
    if (!plain(st)) { out.push(`${where} must be an object`); return; }
    for (const [k, v] of Object.entries(st)) {
      if (part && v === null) continue;   // a part may take a setting off
      if (known) { if (!known.has(k)) out.push(`${where}: no story on the ${map} map sets "${k}"`); continue; }
      if (STORY_KEYS.includes(k)) continue;
      const rule = CONVENIENCE[k];
      if (!rule) out.push(`${where}: the convenience map has no setting "${k}"`);
      else if (!rule[0](v)) out.push(`${where}: "${k}" must be ${typeof rule[1] === "function" ? rule[1]() : rule[1]}, not ${JSON.stringify(v)}`);
    }
  };
  look(state, "state", false);
  for (const [k, st] of Object.entries(states)) {
    if (!/^[1-9]\d?(\.[1-9]\d?)?$/.test(k)) out.push(`states: "${k}" isn't a part, like "2" or "2.1"`);
    look(st, `states "${k}"`, true);
  }
  return out;
}

// ---- The answer

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/**
 * The one replacement that answers the ask `for` those words: with { state, states } its settings, made from the words as they were asked;
 * with { why } the reason the map can't. Throws where nobody asked, or the settings aren't ones the map can take.
 */
export function answer(text, at, { for: words, state, states, why }, owner = "the text") {
  const s = steps(text, owner).find((x) => `${x.story}.${x.step}` === at);
  if (!s) throw new Error(`${owner} has no step ${at}`);
  if (s.show?.marker !== "asked") throw new Error(`nobody has asked for step ${at}'s visual`);
  if (s.show.of !== words) throw new Error(`step ${at} was asked for again with other words, ${s.show.of}: read the ask again`);
  const { of, code, description } = s.show, comment = serializeDescription(why ? { code, marker: "cannot", of, why, description } : { code: of, description });
  const head = (c) => c.slice(0, c.indexOf("\n")), to = s.show.start + head(text.slice(s.show.start)).length;
  if (why) return once(text, s.show.start, to, head(comment));
  if (!s.state) throw new Error(`step ${at} has no state={{...}} to change`);
  const wrong = problems(s.map, state, states);
  if (wrong.length) throw new Error(wrong.join("\n"));
  // From the step's first setting on, so the tag's own name, by which an open step is followed, isn't touched.
  const from = s.start + "<MapStep ".length, set = (name, was, now) => (was && same(was.value, now) ? text.slice(was.from, was.to) : `${name}={${JSON.stringify(now)}}`);
  let tag = text.slice(from, s.open);
  const cut = (p) => { if (p) tag = tag.replace(text.slice(p.from, p.to), "").replace(/^\s+/, ""); };
  cut(s.state);
  cut(s.states);
  const now = [set("state", s.state, state), ...(states && Object.keys(states).length ? [set("states", s.states, states)] : [])].join(" ");
  return once(text, from, to, now + (/^\/?>/.test(tag) ? "" : " ") + tag.replace(/\s+>$/, ">") + text.slice(s.open, s.show.start) + head(comment));
}
function once(text, from, to, replace) {
  // Where another step reads the same, on through the lines after it until it doesn't.
  for (let end = to; end >= to; end = text.indexOf("\n", end + 1)) {
    const find = text.slice(from, end);
    if (text.indexOf(find) === from && text.indexOf(find, from + 1) < 0) return { find, replace: replace + text.slice(to, end) };
  }
  throw new Error("the rest of the file is there twice, so a replacement could land on the wrong step");
}

const HELP = `usage:
  story-visuals.mjs list <file or folder ...>     the open asks, one line of JSON each
  story-visuals.mjs watch <file or folder ...>    one line for each ask as it is made, until stopped
  story-visuals.mjs done <file> <story.step> <for> --state '{...}' [--states '{...}']
  story-visuals.mjs cannot <file> <story.step> <for> "why"

To answer an ask in a doc that is open on the board, in this order:
  1. Read the doc again with get_doc, just before answering, and save the text of the block that starts <MapStory
     to a scratch file. That story is number 1 there, so step 2.3 of the doc is 1.3 in the scratch file.
  2. Run done or cannot on the scratch file. It prints { find, replace }, and refuses an ask that has been replaced.
  3. Pass both to find_and_replace as they are, without confirmOverwriteHumanEdits.
  4. Only if the board refuses because a person edited lately: do 1 and 2 again, then send the new { find, replace }
     once with confirmOverwriteHumanEdits: true. Never set it on the first try, or with text read before the refusal.
  5. If find isn't in the doc any more, the words have changed: start again from 1.
Never write the bound file itself.`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2), opt = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : JSON.parse(args[i + 1]); };
  const say = (o) => console.log(JSON.stringify(o));
  try {
    if (cmd === "--help" || cmd === "help") console.log(HELP);
    else if (cmd === "list" && args.length) for (const f of files(args)) asks(fs.readFileSync(f, "utf8"), f).forEach(say);
    else if (cmd === "watch" && args.length) {
      const told = new Set(), wrong = new Map();
      const trying = (what, fn) => {   // a file half written or gone for a moment is read again next time, and said once
        try { const v = fn(); wrong.delete(what); return v; } catch (e) { if (wrong.get(what) !== e.message) console.error(`${what}: ${e.message}`); wrong.set(what, e.message); return []; }
      };
      const look = () => {
        for (const f of args.flatMap((a) => trying(`${a} (list)`, () => files([a])))) for (const a of trying(f, () => asks(fs.readFileSync(f, "utf8"), f))) {
          const key = [f, a.step, a.for, a.asked].join(" ");
          if (!told.has(key)) { told.add(key); say(a); }
        }
      };
      look();
      setInterval(look, 5000);
    } else if (cmd === "done" && args.length >= 5 && opt("state")) say(answer(fs.readFileSync(args[0], "utf8"), args[1], { for: args[2], state: opt("state"), states: opt("states") }, args[0]));
    else if (cmd === "cannot" && args.length === 4 && args[3].trim()) say(answer(fs.readFileSync(args[0], "utf8"), args[1], { for: args[2], why: args[3] }, args[0]));
    else throw new Error(HELP);
  } catch (e) { console.error(e.message); process.exit(1); }
}
