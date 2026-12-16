// The convenience story's "Not Yet Transit-First" step (Bryan, 2026-12-14, on the step text: "Highlight areas with 75%
// or more and fade the rest slightly", then "Highlight areas under 50% and fade the rest slightly"; and "There should
// be no MTC Equity Priority Community step"). Checks the page's step states and the grid's fade rule itself.
import fs from "node:fs";
import path from "node:path";
import { SITE as HERE } from "../scripts/lib/repo.mjs";
const SITE = process.env.SITE_ROOT || HERE;   // SITE_ROOT: run against another checkout

let failed = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok" : "FAIL"} ${msg}`); if (!ok) failed++; };

const page = fs.readFileSync(path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1/convenience.mdx"), "utf8");
const story = /^<MapStory map="convenience">\n([\s\S]*?)^<\/MapStory>/m.exec(page)?.[1] || "";
const steps = [...story.matchAll(/<MapStep state=\{(\{.*?\})\}(?: states=\{(\{.*?\})\})?>([\s\S]*?)<\/MapStep>/g)]
  .map((m) => ({ state: JSON.parse(m[1]), states: m[2] ? JSON.parse(m[2]) : {}, md: m[3] }));
const nyt = steps.filter((s) => s.md.includes("Transit-First"));
check(nyt.length === 1, `one "Not Yet Transit-First" step (${nyt.length})`);
const s = nyt[0] || { state: {}, states: {} };
check(s.state.over === 75 && !s.state.under, `its first panel highlights areas at 75% or more (${JSON.stringify(s.state)})`);
check(s.states["2"]?.over === null && s.states["2"]?.under === 50, `its second panel drops that and highlights areas under 50% (${JSON.stringify(s.states["2"])})`);
check(!steps.some((t) => t.state.district === "epc" || /Equity Priority/i.test(t.md)), "no Equity Priority Community step");

// Bryan, 2026-12-14: "Let's cut the story short and end it after District 10"
const last = steps.at(-1);
check(last?.state.district === 10 && last.state.overview === "multiples", `the story ends on the District 10 grid (${JSON.stringify(last?.state)})`);

// The fade rule, run as the map runs it
const html = fs.readFileSync(path.join(SITE, "data/convenience-map/page.html"), "utf8");
const src = /(C\.under = 0; C\.over = 0;[\s\S]*?C\.tileFill = tileFill;)/.exec(html)?.[1];
check(!!src, "the map's tileFill reads C.under and C.over");
if (src) {
  const shares = [0.3, 0.6, 0.8];
  const C = {};
  new Function("C", "colorFor", "SHARE", "cell", "shareOf", src)(C, () => "#336699", { work: 1 }, () => true, (i) => shares[i]);
  const faded = () => shares.map((_, i) => C.tileFill(i, "work") !== "#336699");
  C.over = 0.75; C.under = 0;
  check(JSON.stringify(faded()) === "[true,true,false]", `over 75: the 30% and 60% blocks fade, the 80% block keeps its colour (${faded()})`);
  C.over = 0; C.under = 0.5;
  check(JSON.stringify(faded()) === "[false,true,true]", `under 50: the 30% block keeps its colour, the rest fade (${faded()})`);
  C.under = 0;
  check(JSON.stringify(faded()) === "[false,false,false]", "off: nothing fades");
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
