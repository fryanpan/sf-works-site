#!/usr/bin/env node
// Fails a production build that has no GOOGLE_MAPS_KEY. Without the key the maps silently draw over OpenFreeMap's
// Positron (src/maplibre.mjs, BASEMAP), so a missing or misnamed secret would ship a different basemap with every
// check passing. The deploy runs this before the build; local and preview builds do not, and keep the fallback.
// Prints only whether the key is set, never its value.
//
//   GOOGLE_MAPS_KEY=... node site/scripts/require-maps-key.mjs
import { fileURLToPath } from "node:url";

/** The error message when the key is missing, or "" when it is set. */
export function mapsKeyError(env = process.env) {
  const key = (env.GOOGLE_MAPS_KEY || "").trim();
  if (key) return "";
  return "GOOGLE_MAPS_KEY is empty, so the maps would fall back to OpenFreeMap. Set the repository secret GOOGLE_MAPS_KEY and rerun the deploy.";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const error = mapsKeyError();
  if (error) {
    console.error(`::error::${error}`);
    process.exit(1);
  }
  console.log("GOOGLE_MAPS_KEY is set.");
}
