// What a scroll story's step should show, in plain English, kept beside the step's settings as an MDX comment:
//
//   <MapStep state={{"overview": "multiples", "over": 75}}>
//
//   {/* show 4c1e09
//   1. Highlight areas with 75% or more and fade the rest slightly
//   2. Highlight areas under 50% and fade the rest slightly.
//   */}
//
//   **The step's title**
//
// The description is markdown, over as many lines as it needs. The 6-character code is the hash (hashDescription) of the
// description the step's visual was last built from, so a code that isn't the current description's hash means the
// visual is out of date. One marker may follow the code:
//
//   draft                              a description the author hasn't approved
//   asked 4c1e09 2026-12-26T22:05Z     the author asked for the visual, for the description with that hash, at that time
//   cannot 4c1e09: No parking layer    the map can't show what the description with that hash says, and why
//
// Each numbered item is what one of the step's boxes shows (descriptionItems). An item may run over several lines, the
// later ones indented under it.
//
// Anyone can read a description in the repo, but no reader of the site sees one: src/md-pages.mjs takes them out as it
// reads a page (stripDescriptions), and tests/story-descriptions-built-test.mjs looks for them in the built site.
//
// This file imports nothing, so a page in a browser can use it too: the board's story editor (story-editor.mjs) does.
// The site reads it as src/story-descriptions.mjs.

const MARKERS = ["draft", "asked", "cannot"];
const COMMENT = /^\{\/\*[ \t]*show[ \t]+([0-9a-f]{6})(?:[ \t]+(\S[^\n]*?))?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\*\/\}/;
const LIKE = /\{\s*\/\*\s*show\b/; // anything meant as a description
const FORM = "{/* show <6-character code>, or {/* show <code> draft, then the description on its own lines, then */} on its own line";

// A "*/" in a description is stored as "*\/", since it would end the comment; nothing else is changed. One that already
// has backslashes there gets one more, so unescape(escape(s)) is always s.
const escape = (s) => s.replace(/\*(\\*)\//g, "*$1\\/");
const unescape = (s) => s.replace(/\*(\\*)\\\//g, "*$1/");
const lf = (s) => String(s).replace(/\r\n/g, "\n");

/** The 6-character code of a description: 32-bit FNV-1a over its UTF-8 bytes, folded to 24 bits. */
export function hashDescription(description) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(lf(description))) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return (((h >>> 24) ^ h) & 0xffffff).toString(16).padStart(6, "0");
}

// A marker as it is written, { marker, of, at, why } as parseMarker gives it.
function markerText({ marker, of, at, why }) {
  if (marker === null) return "";
  if (!MARKERS.includes(marker)) throw new Error(`a description's marker is ${MARKERS.join(" or ")}, not "${marker}"`);
  if (marker === "draft") return " draft";
  const text = marker === "asked" ? `asked ${of} ${at}` : `cannot ${of}: ${escape(String(why ?? "").replace(/\s+/g, " ").trim())}`;
  if (!parseMarker(text)) throw new Error(`"${text}" isn't "asked <code> <time>", or "cannot <code>: <the reason>"`);
  return ` ${text}`;
}
function parseMarker(text) {
  let m;
  if (text === "draft") return { marker: "draft" };
  if ((m = /^asked ([0-9a-f]{6}) (\d{4}-\d\d-\d\dT\d\d:\d\dZ)$/.exec(text))) return { marker: "asked", of: m[1], at: m[2] };
  if ((m = /^cannot ([0-9a-f]{6}): (\S.*)$/.exec(text))) return { marker: "cannot", of: m[1], why: unescape(m[2]) };
  return null;
}

/** The comment for { code, marker, description }, and a marker's own of, at and why. parseDescription gives them back. */
export function serializeDescription({ code, marker = null, description, ...more }) {
  if (!/^[0-9a-f]{6}$/.test(code)) throw new Error(`a description's code is 6 characters, 0-9 and a-f, not "${code}"`);
  return `{/* show ${code}${markerText({ marker, ...more })}\n${escape(lf(description))}\n*/}`;
}

/** The description comment that opens `text`, as { code, marker, description, length }, with of, at or why where its
 *  marker has them. Throws on a malformed one. */
export function parseDescription(text) {
  const end = text.indexOf("*/");
  if (end < 0) throw new Error("the description never closes with */}");
  if (text[end + 2] !== "}") throw new Error('the description has "*/" in its text, which ends the comment early: write it as *\\/');
  const m = COMMENT.exec(text);
  const marker = m && (m[2] === undefined ? { marker: null } : parseMarker(m[2]));
  if (m && !marker && !/\s/.test(m[2])) throw new Error(`the description's marker "${m[2]}" is not ${MARKERS.join(" or ")}`);
  if (!marker) throw new Error(`"${text.slice(0, text.search(/\n|$/)).slice(0, 60)}" is not a description: it reads ${FORM}`);
  return { code: m[1], ...marker, description: unescape(lf(m[3])), length: m[0].length };
}

/**
 * What each box shows, in order: a description's numbered items, their numbers and indents taken off. Words before the
 * first number are an item of their own, so a description with no numbers is one item.
 */
export function descriptionItems(description) {
  const items = [];
  let indent = 0;
  for (const line of lf(description).split("\n")) {
    const m = /^(\d+\.) /.exec(line);
    if (m) {
      indent = m[0].length;
      items.push(line.slice(indent));
    } else if (items.length) items[items.length - 1] += "\n" + line.replace(new RegExp(`^ {0,${indent}}`), "");
    else items.push(line);
  }
  return items;
}

/** The description of a list of items, numbered from 1. descriptionItems gives the same list back. */
export const joinItems = (items) => items.map((text, i) => {
  const n = `${i + 1}. `;
  return n + lf(text).replace(/\n(?=[^\n])/g, "\n" + " ".repeat(n.length));
}).join("\n");

// The index just past the ">" of the tag that opens at `at`, skipping props' braces and strings, or -1.
export function tagEnd(s, at) {
  let depth = 0, inStr = false;
  for (let i = at; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; }
    else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return i + 1;
  }
  return -1;
}

/**
 * Every description in a page's text, in order, as { code, marker, description, start, end, story, step }: start and end
 * are the comment's place in the text, and story and step count from 1 (story is 0 in a story's inner text alone).
 * Throws, naming `owner` and the step, on a malformed description or one that isn't right after a step's opening tag.
 */
export function findDescriptions(text, owner) {
  const found = [];
  if (!/\{\s*\/\*/.test(text)) return found;
  let story = 0, step = 0;
  const where = () => `${owner}: ${story > 1 ? `story ${story}, ` : ""}${step ? `step ${step}` : "before the first step"}`;
  const stray = (from, to) => {
    if (LIKE.test(text.slice(from, to))) throw new Error(`${where()}: a description goes right after its <MapStep> tag, one to a step`);
  };
  let from = 0;
  const TAG = /<Map(Story|Step)\b/g;
  for (let m; (m = TAG.exec(text)); ) {
    stray(from, m.index);
    from = m.index;
    if (m[1] === "Story") { story++; step = 0; continue; }
    step++;
    const open = tagEnd(text, m.index);
    if (open < 0) continue;
    const start = open + /^\s*/.exec(text.slice(open))[0].length;
    if (!/^\{\s*\/\*/.test(text.slice(start, start + 40))) continue; // any comment here is a description, or a typo of one
    let d;
    try {
      d = parseDescription(text.slice(start));
    } catch (e) {
      throw new Error(`${where()}: ${e.message}`);
    }
    const { length, ...rest } = d;
    found.push({ ...rest, start, end: start + length, story, step });
    from = TAG.lastIndex = start + length;
  }
  stray(from, text.length);
  return found;
}

/** `text` with every description, and the blank space before it, taken out: the text as it was before they were added. */
export function stripDescriptions(text, owner) {
  let out = "", from = 0;
  for (const d of findDescriptions(text, owner)) {
    out += text.slice(from, d.start).trimEnd();
    from = d.end;
  }
  return out + text.slice(from);
}
