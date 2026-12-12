// Part 1's "A Safety & Convenience Map" had its own section page from 2026-12-07
// until it was folded into the Convenient Safe Routes section the same day
// (Bryan: "Merge this with 1.7"). Links to the old address exist, so it sends
// the reader on to the heading the map sits under on the merged page.
import { redirectPage } from "../redirect.mjs";

export const path = "/transportation/safer-streets-whitepaper/part-1/convenience-map";
export const file = "transportation/safer-streets-whitepaper/part-1/convenience-map/index.html";
export const redirect = "/transportation/safer-streets-whitepaper/part-1/convenience#what-does-it-mean-to-have-a-good-alternative";

export const render = () => redirectPage(redirect, "Convenient Safe Routes");
