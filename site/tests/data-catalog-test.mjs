#!/usr/bin/env node
// Every data file Part 1 uses is in datapackage.json, the catalog at the repo's top folder, and every file it lists exists.
//
// It finds the files three ways: the maps and figures each Part 1 page frames, the data files those pages' code names,
// and the data files named by the Python scripts docs/part-1.md links. A file counts as listed when a resource gives it
// in `path`, or gives a folder above it in `folder`.
//
// Run: node tests/data-catalog-test.mjs (needs no node_modules)

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, SITE } from "../scripts/lib/repo.mjs";
import { STORY_TOOLS, FRAME_TOOLS } from "../src/tool-code.mjs";

const rel = (f) => path.relative(ROOT, f);
const exists = (f) => fs.existsSync(path.join(ROOT, f));
const isFile = (f) => exists(f) && fs.statSync(path.join(ROOT, f)).isFile();
const pathsOf = (r) => [r.path].flat();

/** What's wrong with the catalog itself. */
function catalogErrors(pkg) {
  const out = [], seen = new Set();
  for (const r of pkg.resources) {
    const bad = (m) => out.push(`${r.name}: ${m}`);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(r.name || "")) bad("name isn't lowercase words and dashes");
    if (seen.has(r.name)) bad("name used twice");
    seen.add(r.name);
    for (const k of ["title", "terms"]) if (!r[k]) bad(`no ${k}`);
    if (!["page", "data", "source"].includes(r.kind)) bad("kind isn't page, data or source");
    if (!r.sections?.length || !r.sections.every((s) => /^1\.[1-9]$/.test(s))) bad("no Part 1 sections");
    if (!r.sources?.length && !r.sourceNote) bad("no sources or sourceNote");
    for (const s of r.sources || []) if (!s.title || !/^https:\/\//.test(s.path || "")) bad("a source has no title or link");
    if (!r.script && !r.scriptNote && !r.description) bad("no script, and nothing says why");
    if (r.script && !isFile(r.script)) bad(`no script at ${r.script}`);
    if (!pathsOf(r).length) bad("no path");
    for (const p of pathsOf(r)) {
      if (/^https:\/\//.test(p || "")) { if (r.kind !== "source") bad(`${p} isn't a file here`); continue; }
      if (!p || p.startsWith("/") || p.split("/").includes("..") || !isFile(p)) bad(`no file at ${p}`);
    }
    if (r.folder && (!exists(r.folder) || isFile(r.folder) || !pathsOf(r).every((p) => p.startsWith(`${r.folder}/`)))) bad(`folder ${r.folder} doesn't hold its path`);
  }
  return out;
}

/** The needed files the catalog leaves out, each with what uses it. */
function unlisted(pkg, needed) {
  const files = new Set(pkg.resources.flatMap(pathsOf)), folders = pkg.resources.flatMap((r) => (r.folder ? [`${r.folder}/`] : []));
  return [...needed].filter(([f]) => !files.has(f) && !folders.some((d) => f.startsWith(d))).map(([f, by]) => `${f} (used by ${by})`);
}

const needed = new Map();
function need(f, by) {
  const full = path.join(ROOT, f);
  if (fs.statSync(full).isFile()) return needed.has(f) || needed.set(f, by);
  for (const e of fs.readdirSync(full)) if (!e.startsWith(".")) need(`${f}/${e}`, by);
}

// ---- 1. the maps and figures Part 1's pages frame
/** Each tool Part 1 shows, and the module that draws it. A new one goes here. */
const TOOL_CODE = {
  "/transportation/street-safety": ["pages/transportation-street-safety.mjs"],
  "/transportation/side-street-traffic": ["pages/transportation-side-street-traffic.mjs"],
  "/transportation/comfort-map": ["pages/transportation-comfort-map.mjs"],
  "/transportation/convenience-map": ["pages/transportation-convenience-map.mjs"],
  "/transportation/how-residents-travel": ["pages/neighborhood-travel.mjs"],
  "/transportation/muni/crowded-trips": ["pages/transportation-muni-crowded-trips.mjs", "pages/transportation-muni-crowded-trips-story.mjs"],
  "/transportation/what-people-want": ["pages/transportation-what-people-want.mjs", "survey-tree.mjs"],
  "/transportation/muni/wait-time-simulation": ["pages/transportation-muni-wait-time-simulation.mjs", "wait-sim.mjs"],
};
const PART = path.join(SITE, "content/transportation/safer-streets-whitepaper");
const docs = [path.join(PART, "part-1.mdx"), ...fs.readdirSync(path.join(PART, "part-1")).filter((f) => f.endsWith(".mdx")).map((f) => path.join(PART, "part-1", f))];
const tools = new Set(["/transportation/how-residents-travel", "/transportation/what-people-want"]); // linked, not framed
for (const f of docs) {
  const text = fs.readFileSync(f, "utf8");
  for (const [, map] of text.matchAll(/<MapStory\s[^>]*?map="([\w-]+)"/g)) {
    assert.ok(STORY_TOOLS[map], `${rel(f)}: the map ${map} is in site/src/tool-code.mjs`);
    tools.add(STORY_TOOLS[map]);
  }
  for (const [, block] of text.matchAll(/^::scratch\{block="([\w-]+)"/gm)) {
    assert.ok(FRAME_TOOLS[block] || exists(`site/data/embeds/${block}.html`), `${rel(f)}: the figure ${block} is in site/src/tool-code.mjs or site/data/embeds`);
    if (FRAME_TOOLS[block]) tools.add(FRAME_TOOLS[block]);
    if (exists(`site/data/embeds/${block}.html`)) need(`site/data/embeds/${block}.html`, rel(f));
  }
}

// ---- 2. the data files those tools' code names
const uncomment = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** Code every page shares: its data (page dates, other pages' lists) isn't Part 1's. */
const SHARED = new Set(["layout.mjs", "directory.mjs", "md-pages.mjs", "md-components.mjs", "page-dates.mjs", "page-versions.mjs", "features.mjs", "tool-code.mjs", "transportation.mjs"]);
function codeNeeds(file, seen = new Set()) {
  if (seen.has(file) || SHARED.has(path.basename(file)) || !fs.existsSync(file)) return;
  seen.add(file);
  const s = uncomment(fs.readFileSync(file, "utf8")), by = rel(file), at = (f) => `site/data/${f}`;
  const strings = (re) => [...s.matchAll(re)].map((m) => m.slice(1).filter(Boolean).join("/"));
  // "street-safety", "map.json" or "muni-peak.json": a file
  for (const f of [...strings(/["'`]([\w-]+)["'`],\s*["'`]([\w.-]+)["'`]/g), ...strings(/["'`](?:(?:\.\.\/)*data\/)?([\w./-]+\.(?:json|js|html|csv|geojson|svg))["'`]/g)]) if (isFile(at(f))) need(at(f), by);
  // join(..., "data", "muni-area-planner"), readJSON("comfort-map", ...), dataFiles("comfort-map", ...): a folder
  for (const f of strings(/(?:(?:"data"|\bDATA),\s*(?="[\w-]+"(?!,\s*"[\w-]+\.\w))|\b(?:readJSON|dataFiles)\()"([\w-]+)"/g)) if (exists(at(f))) need(at(f), by);
  for (const m of s.matchAll(/(?:from|import)\s*\(?["'](\.[^"']+\.mjs)["']/g)) codeNeeds(path.resolve(path.dirname(file), m[1]), seen);
}
for (const t of tools) {
  assert.ok(TOOL_CODE[t], `${t}: add its page to TOOL_CODE in this test`);
  for (const m of TOOL_CODE[t]) {
    assert.ok(fs.existsSync(path.join(SITE, "src", m)), `site/src/${m} exists`);
    codeNeeds(path.join(SITE, "src", m));
  }
}

// ---- 3. the data files the scripts in docs/part-1.md name
const guide = fs.readFileSync(path.join(ROOT, "docs/part-1.md"), "utf8");
const scripts = [...new Set([...guide.matchAll(/\]\(\.\.\/([\w./-]+\.py)\)/g)].map((m) => m[1]))].filter((f) => !f.includes("/tests/"));
assert.ok(scripts.length > 20, "docs/part-1.md links Part 1's scripts");
for (const f of scripts) {
  const s = fs.readFileSync(path.join(ROOT, f), "utf8").replace(/^\s*#.*$/gm, "").replace(/["']\s*\/\s*f?["']/g, "/");
  for (const [, p] of s.matchAll(/["']((?:data|out|site\/data)\/[\w./-]+\.\w+)["']/g)) if (isFile(p)) need(p, f);
}
// and the files the guide links as data
for (const [, f] of guide.matchAll(/\]\(\.\.\/((?:data|out|site\/data)\/[\w./-]+)\)/g)) if (exists(f)) need(f.replace(/\/$/, ""), "docs/part-1.md");

// Files git ignores, which a script makes as it runs, aren't part of the repo.
const IGNORED = /^data\/(socrata-cache|osm-cache|pipeline-state)\//;
for (const f of needed.keys()) if (IGNORED.test(f)) needed.delete(f);

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "datapackage.json"), "utf8"));
const errors = catalogErrors(pkg);
assert.deepEqual(errors, [], "datapackage.json is complete, and every file it lists exists");
assert.ok(needed.size > 300, `found Part 1's data files (${needed.size})`);
assert.deepEqual(unlisted(pkg, needed), [], "every data file Part 1 uses is in datapackage.json. Add a resource for it");

// The checks fail when they should.
const edit = (fn) => { const p = structuredClone(pkg); fn(p.resources); return p; };
const find = (rs, n) => rs.find((r) => r.name === n);
assert.match(catalogErrors(edit((rs) => { find(rs, "block-traffic").path = "data/gone.json"; })).join(), /block-traffic: no file at data\/gone\.json/);
assert.match(catalogErrors(edit((rs) => { find(rs, "block-traffic").path = "../x.json"; })).join(), /no file at/);
assert.match(catalogErrors(edit((rs) => { delete find(rs, "block-traffic").terms; })).join(), /no terms/);
for (const [name, file] of [["page-comfort-map", "site/data/comfort-map/corners.json"], ["page-muni-peak", "site/data/muni-peak.json"], ["page-city-survey-night", "site/data/city-survey-night.json"], ["page-bike-comfort-types", "site/data/embeds/bike-comfort-types.html"], ["block-traffic", "data/extract/residential-traffic/blocks.json"], ["page-residents-travel", "site/data/residents-travel.json"]]) {
  const gaps = unlisted(edit((rs) => rs.splice(rs.indexOf(find(rs, name)), 1)), needed);
  assert.ok(gaps.some((g) => g.startsWith(`${file} `)), `leaving out ${name} fails the test`);
}
console.log(`data-catalog-test: all ${needed.size} data files Part 1 uses are in datapackage.json's ${pkg.resources.length} resources`);
