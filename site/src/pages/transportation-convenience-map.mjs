// Estimated Residents with Competitive Alternatives to Driving: for each trip type, whether a comfortable walk, ride or Muni trip from
// each census block is competitive with driving.
//
// Bryan, 2026-12-03: "release ... both the comfort score map and also ... the safety and convenience map as drafts
// onto the public site? I think they're good enough to go out." The page and its data are written by
// tools/travel/convenience-map.py --html --site into site/data/convenience-map/; src/travel-maps.mjs turns its
// page.html into this page, with data.json inlined where the template asks for it. The draft draws no routes (the
// generator's docstring says why), and this module turns them on when data/convenience-map/routes.json names route
// files for the same blocks: scripts/convenience-routes.mjs unpacks those beside the page after the build, and a tap
// fetches one block's file (tools/travel/convenience-routes-pack.py). A listed draft (src/directory.mjs): marked Draft on the page and "(Draft)" in its
// title, and listed like a published page (Bryan, 2026-12-03: "I meant to start publishing them as listed drafts. But
// mark them as draft in the title.").
//
// The map's method lives on its own page, /transportation/convenience-map/about
// (transportation-convenience-map-about.mjs), so the About dialog the generator writes is taken out here and its link
// goes to that page.

import fs from "node:fs";
import nodePath from "node:path";
import crypto from "node:crypto";
import { mapPage, DATA, readJSON, dropDialog } from "../travel-maps.mjs";
import { draftTitle } from "../directory.mjs";
import { EARLY_PREVIEW, licenseLine } from "../layout.mjs";
import { liteData } from "../convenience-lite.mjs";
import { STORY_HEAD, STORY_HOOK } from "../convenience-map/story.mjs";
import { storyPicture } from "../story-picture.mjs";
import { routeBadges } from "../muni-riders.mjs";
import { SEQ_KEY_HEAD } from "../seq-key.mjs";
import { githubLinks } from "../github-link.mjs";

export const path = "/transportation/convenience-map";
export const file = "transportation/convenience-map/index.html";
export const listing = { draft: true, listed: true, title: "Safe and Convenient Trips", line: "Where walking, biking or Muni is a comfortable trip that competes with driving, for each kind of trip.", parent: "section", order: 6, crumb: "Convenience Map" };

const D = readJSON("convenience-map", "data.json");

// The route files, when routes.json lists them for this page's blocks in this order (the pack's geoid hash): the
// page carries their build stamp in place of "routes":false, and About gets back the sentence the --site build drops
// (convenience-map.py about(), "The map draws the route ...").
const ROUTES_FILE = nodePath.join(DATA, "convenience-map", "routes.json");
const ROUTES = fs.existsSync(ROUTES_FILE) ? JSON.parse(fs.readFileSync(ROUTES_FILE, "utf8")) : null;
const geoidHash = crypto.createHash("sha256").update(JSON.stringify(D.geoid)).digest("hex").slice(0, 16);
export const routesOn = !!ROUTES && ROUTES.geoid === geoidHash && ROUTES.blocks === D.geoid.length;
const NO_ROUTES = "This draft doesn't draw the route, or the circle for each work or high school destination: those files are too large for the site for now. ";
const DRAWS = "The map draws the route of the best option most people are comfortable on (or the mode picked), at the 70% level below, and a yellow mark shows its least comfortable block or crossing with the share of people comfortable there. For work and high school a block has many destinations: one circle per work block group or school, sized by its share of the block's commuters or students and shaded by the best comfortable option against the car; tap a circle for its minutes. ";
/** About's text with the route sentence back when the page draws routes (the About page reads it too) */
export const aboutText = (t) => (routesOn ? t.replace(NO_ROUTES, DRAWS) : t);
// The page's data, light (src/convenience-lite.mjs): each block's minutes in rows/<n>.json beside the page, fetched
// when its panel opens, and nothing the page doesn't show.
const LITE = liteData(D);
if (routesOn) {
  if (LITE.data.routes !== false) throw new Error("convenience map: data.json no longer carries routes: false");
  LITE.data.routes = ROUTES.v;
  LITE.data.about = aboutText(LITE.data.about);
} else if (ROUTES) {
  console.warn(`convenience map: routes.json (build ${ROUTES.v}) is for other blocks than data.json; the page draws no routes`);
}
// each block's street, for the ride's callout (streetsFile() below), at an address that changes with the file
const STREETS = streetsFile();
LITE.data.streets = "streets.json?h=" + crypto.createHash("sha256").update(STREETS).digest("hex").slice(0, 12);
// the generator's links to our code, as the site's Open in GitHub button (src/github-link.mjs)
if (typeof LITE.data.about === "string") LITE.data.about = githubLinks(LITE.data.about);
const RAW = JSON.stringify(LITE.data);
// The data loads beside the page (data.json) rather than inline, so the page's heading and controls draw while it
// arrives, and the map starts when it lands. The address carries a hash of it, so a cached copy never outlives a build.
const DATA_V = crypto.createHash("sha256").update(RAW).digest("hex").slice(0, 12);
const START = 'fetch("data.json?v=' + DATA_V + '").then(function (r) { if (!r.ok) throw new Error("data.json " + r.status); return r.json(); }).then(function (d) { setTimeout(function () { window.__cmStart(d); }); }, function () { var p = document.getElementById("panel"); if (p) p.innerHTML = \'<p class="route">The map didn\\\'t load. <a href="#" onclick="location.reload();return false">Reload</a></p>\'; });';
// The date the lists show beside this page, the one its "Data updated" line gives: the day Muni's schedule was read.
export const dataUpdated = D.updated.transit_read;

// Each Muni line's badge, SFMTA's colours and shape from its GTFS (site/data/muni-map.json), as the Muni pages draw them:
// the route view labels a ride with its line's badge (tools/travel/convenience-map.html lineBadge()).
const MUNI_BADGES = routeBadges(Object.keys(readJSON("muni-map.json").lines).sort());

// Each block's street, for a ride's callout at its least comfortable stretch (tools/travel/convenience-map.html
// worstText()): the route files carry the stretch's line and share, not its street, so the page looks the street up by
// position in streets.json beside it, fetched once a callout is drawn. The streets are the comfort map's blocks
// (site/data/comfort-map/blocks.json, the same street network the routes are scored on), each block as its two ends,
// in 1e-5 degrees, each value the difference from the one four places before it (the first block's from zero), and its
// name's index: { names, b: [x1, y1, x2, y2, name, ...] }. Unnamed blocks are left out.
/** A DataSF street name as people write it: "01ST ST" -> "1st St", "MCALLISTER ST" -> "McAllister St". */
export function streetName(n) {
  return String(n).toLowerCase().replace(/\b0+(?=\d)/g, "").replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (m, d, x) => d + x.toLowerCase()).replace(/\bMc([a-z])/g, (m, c) => "Mc" + c.toUpperCase())
    .replace(/\bO'([a-z])/g, (m, c) => "O'" + c.toUpperCase()).replace(/\bTi\b/g, "TI").replace(/\bOf\b/g, "of");
}
function streetsFile() {
  const B = readJSON("comfort-map", "blocks.json"), d = B.lines.d, n = B.lines.n;
  const names = [], idx = new Map(), out = [];
  let x = 0, y = 0, k = 0, prev = [0, 0, 0, 0];
  n.forEach((cnt, i) => {
    const pts = [];
    for (let j = 0; j < cnt; j++, k += 2) { x += d[k]; y += d[k + 1]; pts.push([x, y]); }
    const nm = B.names[B.nm[i]];
    if (!nm || /^UNNAMED\b/.test(nm) || pts.length < 2) return;
    const name = streetName(nm);
    if (!idx.has(name)) { idx.set(name, names.length); names.push(name); }
    const a = pts[0], b = pts[pts.length - 1], v = [a[0], a[1], b[0], b[1]];
    out.push(v[0] - prev[0], v[1] - prev[1], v[2] - prev[2], v[3] - prev[3], idx.get(name));
    prev = v;
  });
  return JSON.stringify({ names, b: out });
}

// The template's last lines: the link's view set, and the page script's end.
const VIEW_LINE = "  VIEW0 = setViewState(stateFromQuery(new URLSearchParams(location.search)), { animate: false, fit: false });\n";
const END = VIEW_LINE + "})();\n</script>\n</body></html>";

// The binned keys are the site's sequential key (src/seq-key.mjs). The template (tools/travel/convenience-map.html)
// holds a __SEQ_KEY__ slot for its style and script; a page.html written before the slot existed takes them at </head>.
const SEQ_SLOT = fs.readFileSync(nodePath.join(DATA, "convenience-map", "page.html"), "utf8").includes("__SEQ_KEY__");

export function render() {
  return dropDialog("convenience-map", mapPage("convenience-map", {
    fill: { ...(SEQ_SLOT ? { "__SEQ_KEY__": SEQ_KEY_HEAD } : {}), "(function () {\n  var D = __DATA__;": "window.__cmStart = (function (D) {" },
    edits: [
      ["<title>Estimated Residents with Competitive Alternatives to Driving</title>", `<title>${draftTitle("Estimated Residents with Competitive Alternatives to Driving")} — SF Works</title>`],
      ['<h1 class="title" id="title">Estimated Residents with Competitive Alternatives to Driving</h1>', `<h1 class="title" id="title">Estimated Residents with Competitive Alternatives to Driving ${EARLY_PREVIEW}</h1>`],
      // The map rewrites its title as the district in view changes; it rewrites only the title's text, so the label stays.
      ['$("title").textContent = ttl;', '$("title").firstChild.nodeValue = ttl + " ";'],
      // The About dialog's link goes to the About page instead, and the script that filled and opened the dialog goes.
      ['<a href="#about" id="about-open">About this data</a>', '<a href="about/" id="about-open">About the data</a>'],
      // The license line ends the side column; on a phone, where the column's parts are laid out one by one, the page.
      ['<p class="note" id="key-note"></p>\n    </div>\n', `<p class="note" id="key-note"></p>\n    </div>\n    ${licenseLine()}\n`],
      ["</head>", "<style>.side > .site-license { grid-column: 1 / -1; } @media (max-width: 760px) { .side > .site-license { order: 6; padding: 4px 12px 16px; } }</style>\n</head>"],
      ['\n  $("about-open").addEventListener("click", function (e) { e.preventDefault(); $("about").showModal(); });', ""],
      ['\n  $("about-close").addEventListener("click", function () { $("about").close(); });', ""],
      ['\n  $("about-body").innerHTML = "<p>" + esc(D.lede || "") + "</p>" + D.about; cutText();', "\n  cutText();"],
      // the page script runs once data.json lands (DATA_V above); in story mode it first listens for the story's
      // steps (src/convenience-map/story.mjs)
      [END, STORY_HOOK + VIEW_LINE + "});\n" + START + "\n</script>\n</body></html>"],
      // story mode's class and layout, for a story page that frames this one with ?story=1
      ["</head>", STORY_HEAD + "\n" + storyPicture([".app.multi #multi canvas", "#map canvas"]) + "\n</head>"],
      // the share scale is the site's range key (C.scaleHTML), with Web Awesome's range slider on one trip's map, so the
      // page carries its styles, script and Web Awesome (here when page.html has no __SEQ_KEY__ slot)
      ...(SEQ_SLOT ? [] : [["</head>", SEQ_KEY_HEAD + "\n</head>"]]),
      ["</head>", `<script>window.__muniBadges = ${JSON.stringify(MUNI_BADGES)};</script>\n</head>`],
    ],
  }));
}

/** markers.json, which the page fetches beside itself, and the blocks'
 * minutes in rows/<n>.json and each other driving choice's shares in tshare/<cut>.json (src/convenience-lite.mjs), and each block's street in streets.json (streetsFile()). */
export function pages() {
  const dir = nodePath.join(DATA, "convenience-map");
  return [{ path: `${path}/data.json`, file: `${path.slice(1)}/data.json`, html: RAW, sitemap: false },
    { path: `${path}/streets.json`, file: `${path.slice(1)}/streets.json`, html: STREETS, sitemap: false },
    { path: `${path}/markers.json`, file: `${path.slice(1)}/markers.json`, html: fs.readFileSync(nodePath.join(dir, "markers.json")), sitemap: false }]
    .concat(LITE.chunks.map((rows, n) => ({ path: `${path}/rows/${n}.json`, file: `${path.slice(1)}/rows/${n}.json`, html: JSON.stringify(rows), sitemap: false })))
    .concat(Object.entries(LITE.shares).map(([c, x]) => ({ path: `${path}/tshare/${c}.json`, file: `${path.slice(1)}/tshare/${c}.json`, html: JSON.stringify(x), sitemap: false })));
}
