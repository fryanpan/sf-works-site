// The plan outline (src/plan-places.js) as a page takes it: its script, and its label in the map labels' own colours.
import fs from "node:fs";
import path from "node:path";
import { LABEL } from "./map-callouts.mjs";

export const PLAN_PLACES_JS = fs.readFileSync(path.join(import.meta.dirname, "plan-places.js"), "utf8");
export const PLAN_PLACES_LOOK = { colour: LABEL.ink, halo: LABEL.halo };
export const PLAN_PLACES_CSS = `<style>
.sf-plan-label { z-index: 2; display: flex; align-items: stretch; width: max-content; max-width: min(300px, 74vw); background: ${LABEL.ink}; color: ${LABEL.on}; border: 1px solid ${LABEL.halo}; border-radius: 4px; box-shadow: 0 1px 5px rgba(20,30,40,0.18); font: 700 12.5px/1.25 var(--sans, "Public Sans", system-ui), sans-serif; }
.sf-plan-label span { padding: 5px 2px 5px 8px; align-self: center; }
.sf-plan-label button { flex: none; width: 30px; min-height: 28px; border: 0; background: none; color: inherit; font: 400 18px/1 system-ui, sans-serif; cursor: pointer; }
.sf-plan-label button:focus-visible { outline: 2px solid ${LABEL.on}; outline-offset: -4px; }
@media (max-width: 760px) { .sf-plan-label button { width: 44px; min-height: 44px; } }
</style>`;
