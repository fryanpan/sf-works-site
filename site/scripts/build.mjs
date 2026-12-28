#!/usr/bin/env node
// The whole build, `npm run build`: Astro writes every page into dist/ (astro.config.mjs) while the convenience map's
// route files are unpacked and checked beside it (scripts/convenience-routes.mjs --ahead); then the routes move into
// dist/. Either one failing fails the build, and stops the other.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SITE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const running = new Set();
const run = (cmd, args) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { cwd: SITE, stdio: "inherit", env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" } });
  running.add(p);
  p.once("error", reject);
  p.once("exit", (code, signal) => { running.delete(p); code === 0 ? resolve() : reject(new Error(`build: ${cmd} ${args.join(" ")} ended with ${signal ?? `code ${code}`}`)); });
});

try {
  await Promise.all([
    run(path.join(SITE, "node_modules", ".bin", "astro"), ["build"]),
    run(process.execPath, [path.join(SITE, "scripts", "convenience-routes.mjs"), "--ahead"]),
  ]);
  // No routes: a build with no data/convenience-map/routes.json, or with ROUTES_OFFLINE=1.
  const from = path.join(SITE, ".cache", "convenience-unpacked", "routes");
  if (fs.existsSync(from)) {
    const page = path.join(SITE, "dist", "transportation", "convenience-map");
    if (!fs.existsSync(page)) throw new Error(`build: ${page} is missing, so its route files have no page`);
    fs.rmSync(path.join(page, "routes"), { recursive: true, force: true });
    fs.renameSync(from, path.join(page, "routes"));
  }
} catch (e) {
  console.error(e.message);
  for (const p of running) p.kill();
  process.exit(1);
}
