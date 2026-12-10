// /transportation, the Mobility index until 2026-12-10, sends the reader to the front page. Bryan, 2026-12-09: "we
// don't need a nested Mobility page yet -- unpublish that one." The pages under /transportation/ keep their addresses.
// The worker sends the address on with a 301 as well (src/worker.mjs).
import { redirectPage } from "../redirect.mjs";

export const path = "/transportation";
export const file = "transportation/index.html";
export const redirect = "/";
export const render = () => redirectPage(redirect, "the SF Works front page");
