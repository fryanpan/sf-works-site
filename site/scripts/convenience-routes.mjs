// The convenience map's route files, into dist/ beside the page, after the build. A tap on a block fetches that
// block's file only (about 15 KB compressed, 25 KB at most), so the route files never load as a whole.
//
// Bryan, 2026-12-05: "Tap to route us important. Please find a way to handle routes so they're available without
// having to ever download 400MB of data."
//
// The files are too large for the repository, so tools/travel/convenience-routes-pack.py publishes them as one
// GitHub release asset and writes data/convenience-map/routes.json: its URL, SHA-256 and build stamp. This step
// downloads that archive once into site/.cache/ (CI caches it by routes.json), checks its SHA-256, and unpacks it
// into dist/transportation/convenience-map/routes/. The page turns routes on only when routes.json matches its own
// blocks (src/pages/transportation-convenience-map.mjs), so a page and its route files never come from two builds
// of different blocks.
//
// No routes.json: nothing to do. A download or checksum failure fails the build, since the page would otherwise
// promise routes it can't draw. ROUTES_OFFLINE=1 skips the step for a local build with no network.
//
//   node scripts/convenience-routes.mjs [--dist dist]
//   node scripts/convenience-routes.mjs --ahead    unpack and check them in site/.cache/ while the pages are still being
//                                                  built; scripts/build.mjs then moves them into dist/

import fs from "node:fs";
import nodePath from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runStamp } from "../src/convenience-run.mjs";

const SITE = nodePath.dirname(nodePath.dirname(fileURLToPath(import.meta.url)));
const POINTER = nodePath.join(SITE, "data", "convenience-map", "routes.json");
const CACHE = nodePath.join(SITE, ".cache", "convenience-routes");
const at = process.argv.indexOf("--dist");
const DIST = nodePath.resolve(SITE, at > 0 ? process.argv[at + 1] : "dist");
const ahead = process.argv.includes("--ahead");
const OUT = ahead ? nodePath.join(SITE, ".cache", "convenience-unpacked") : nodePath.join(DIST, "transportation", "convenience-map");
// Emptied before anything else, so routes left by an earlier build are never the ones moved into dist/.
if (ahead) { fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true }); }

if (!fs.existsSync(POINTER)) { console.log("convenience routes: no data/convenience-map/routes.json, nothing to unpack"); process.exit(0); }
const P = JSON.parse(fs.readFileSync(POINTER, "utf8"));
if (process.env.ROUTES_OFFLINE === "1") { console.log(`convenience routes: ROUTES_OFFLINE=1, ${P.v} not unpacked`); process.exit(0); }
if (!fs.existsSync(OUT)) throw new Error(`convenience routes: ${OUT} is missing; run the build first`);

// The site build (not the dev server's --dist) fails where the route files are of another run than the page's minutes.
const run = runStamp(JSON.parse(fs.readFileSync(nodePath.join(SITE, "data", "convenience-map", "data.json"), "utf8")));
if (P.run !== run && at < 0) throw new Error(`convenience routes: routes.json is of run ${P.run}, data.json of run ${run}; re-export the route files from the page's run (tools/travel/convenience-routes-pack.py)`);

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
fs.mkdirSync(CACHE, { recursive: true });
const file = nodePath.join(CACHE, nodePath.basename(new URL(P.url).pathname));
let blob = fs.existsSync(file) ? fs.readFileSync(file) : null;
if (!blob || sha(blob) !== P.sha256) {
  const r = await fetch(P.url, { redirect: "follow" });
  if (!r.ok) throw new Error(`convenience routes: ${P.url} answered ${r.status}`);
  blob = Buffer.from(await r.arrayBuffer());
  if (sha(blob) !== P.sha256) throw new Error(`convenience routes: ${P.url} doesn't match routes.json's SHA-256`);
  fs.writeFileSync(file, blob);
}
fs.rmSync(nodePath.join(OUT, "routes"), { recursive: true, force: true });
execFileSync("tar", ["-xzf", file, "-C", OUT]);
const dir = nodePath.join(OUT, "routes");
const n = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).length;
const v = JSON.parse(fs.readFileSync(nodePath.join(dir, "version.json"), "utf8")).v;
if (n !== P.blocks || v !== P.v) throw new Error(`convenience routes: unpacked ${n} blocks of build ${v}, routes.json says ${P.blocks} of ${P.v}`);
console.log(`convenience routes: ${n} block files of build ${v} into ${nodePath.relative(SITE, dir)}/`);
