// Safe and Convenient Trips from Each Community: for each trip type, whether a comfortable walk, ride or Muni trip from
// each census block is competitive with driving.
//
// Bryan, 2026-12-03: "release ... both the comfort score map and also ... the safety and convenience map as drafts
// onto the public site? I think they're good enough to go out." The page and its data are written by
// tools/travel/convenience-map.py --html --site into site/data/convenience-map/; src/travel-maps.mjs turns its
// page.html into this page, with data.json inlined where the template asks for it. The draft draws no routes (the
// generator's docstring says why). Published as a draft like the Muni dashboard: live, out of the sitemap and every list.

import fs from "node:fs";
import nodePath from "node:path";
import { mapPage, DATA, readJSON } from "../travel-maps.mjs";

export const path = "/transportation/convenience-map";
export const file = "transportation/convenience-map/index.html";
export const sitemap = false;
export const listing = { draft: true, title: "Safe and Convenient Trips", line: "Where walking, biking or Muni is a comfortable trip that competes with driving, for each kind of trip.", parent: "section", order: 6, crumb: "Convenience Map" };

const RAW = fs.readFileSync(nodePath.join(DATA, "convenience-map", "data.json"), "utf8").trim();
const D = readJSON("convenience-map", "data.json");
// The date the lists show beside this page, the one its "Data updated" line gives: the day Muni's schedule was read.
export const dataUpdated = D.updated.transit_read;

export function render() {
  return mapPage("convenience-map", {
    fill: { __DATA__: RAW.replace(/</g, "\\u003c") },
    edits: [["<title>Safe and Convenient Trips from Each Community</title>", "<title>Safe and Convenient Trips from Each Community — SF Works</title>"]],
  });
}

/** markers.json, which the page fetches beside itself. */
export function pages() {
  return [{ path: `${path}/markers.json`, file: `${path.slice(1)}/markers.json`, html: fs.readFileSync(nodePath.join(DATA, "convenience-map", "markers.json")), sitemap: false }];
}
