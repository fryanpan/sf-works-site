// The dev server's answer to one request (scripts/dev.mjs, `astro dev`).
//
// In dev the catch-all endpoint, astro/pages/[...file].ts, renders on request
// rather than from a list made up front: it hands the address here, and only
// the page asked for is rendered (scripts/site-files.mjs, renderFile). Vite
// loads this file and everything it imports, so an edit to a page module,
// src/, content/ or data/ is picked up on the next request (astro.config.mjs,
// devServer, drops the loaded modules on every such edit).
//
// The geometry and mile-basis checks run once per edit. A failure stops
// `astro build`; here it is shown on the page instead, so the server stays up
// and the page comes back when the data is fixed.
import fs from "node:fs";
import nodePath from "node:path";
import { execFile } from "node:child_process";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { BASE, checkSite, renderFile } from "./site-files.mjs";
import { RELOAD } from "./dev-reload.mjs";

// The convenience map's route files. `npm run build` unpacks them into dist/ after `astro build`
// (scripts/convenience-routes.mjs), a step the dev server never runs, so on the board's staging copy every
// routes/<block>.json answered 404 and no block drew its route. Here they come from the same
// release archive, unpacked once per build stamp into .cache/convenience-routes/dev-<stamp>/; the first request
// starts it. CONVENIENCE_ROUTES_DIR names a folder of route files to serve instead (the browser test's fixtures).
const SITE = nodePath.dirname(nodePath.dirname(fileURLToPath(import.meta.url)));
const ROUTES_AT = "transportation/convenience-map/routes/";
// The folder is kept per build stamp, so a merge that moves routes.json to a new archive is served without a restart.
let routesDir = null, routesV = null;
function devRoutes() {
  if (process.env.CONVENIENCE_ROUTES_DIR) return Promise.resolve(process.env.CONVENIENCE_ROUTES_DIR);
  const pointer = nodePath.join(SITE, "data", "convenience-map", "routes.json");
  if (!fs.existsSync(pointer)) return Promise.resolve(null);
  const v = JSON.parse(fs.readFileSync(pointer, "utf8")).v;
  if (routesDir && routesV === v) return routesDir;
  routesV = v;
  const dist = nodePath.join(SITE, ".cache", "convenience-routes", "dev-" + v);
  const dir = nodePath.join(dist, ROUTES_AT);
  if (fs.existsSync(nodePath.join(dir, "version.json"))) return (routesDir = Promise.resolve(dir));
  fs.mkdirSync(nodePath.join(dist, "transportation", "convenience-map"), { recursive: true });
  routesDir = new Promise((ok, no) =>
    execFile(process.execPath, [nodePath.join(SITE, "scripts", "convenience-routes.mjs"), "--dist", dist], (e) => (e ? no(e) : ok(dir))),
  );
  routesDir.catch((e) => { console.warn("dev: convenience routes not unpacked: " + e.message); routesDir = null; });
  return routesDir;
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".geojson": "application/geo+json",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};
// Every file a page fetches is sent with `Access-Control-Allow-Origin: *`. The board shows this server through its app
// door in a sandboxed frame whose origin is "null", so a fetch from the page there, even of a file beside it, is a
// cross-origin request: without the header the browser refuses it unless the board relays the fetch, and the
// convenience map in a bare sandboxed frame loaded no data, no blocks and no routes. The files are the public site's data
// (src/worker.mjs sends the same header for the Street Safety map's data for the same reason). Pages stay without it.
const OPEN = { "Access-Control-Allow-Origin": "*" };

// Text sent gzipped when the browser takes it, as Cloudflare sends the public site. Bryan, 2026-12-14, on the comfort
// story's map on staging: "Loading time was really slow on the map? It was blank for a while". The map's blocks.json
// went out as 911 KB of plain JSON, 166 KB gzipped; over a remote link that was most of the blank wait.
// tests/story-first-paint-test.mjs checks it.
const SQUEEZE = /^(text\/|application\/(json|geo\+json|xml|javascript))|image\/svg/;
export function squeezed(request, body, headers, status = 200) {
  const size = typeof body === "string" ? Buffer.byteLength(body) : body?.byteLength || 0;
  if (size < 1024 || !SQUEEZE.test(headers["Content-Type"] || "") || !/\bgzip\b/.test(request.headers.get("accept-encoding") || "")) return new Response(body, { status, headers });
  return new Response(zlib.gzipSync(typeof body === "string" ? body : Buffer.from(body), { level: 6 }), { status, headers: { ...headers, "Content-Encoding": "gzip", Vary: "Accept-Encoding" } });
}

const typeOf = (file) => TYPES[(file.match(/\.[^./]+$/) || [""])[0]] || "application/octet-stream";

let checked = null;

const escape = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

// `request` is the one the catch-all was given; the address comes from its URL.
export async function respond(request) {
  const url = new URL(request.url);
  const reload = !url.searchParams.has("noreload");
  // A figure page comes back as a Buffer (src/md-pages.mjs), so it is read as
  // text before the reload script goes in.
  const html = (status, body) =>
    squeezed(request, reload ? String(body).replace(/<\/body>/i, RELOAD + "</body>") : body, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store" }, status);

  checked ??= checkSite();
  const errors = await checked;
  if (errors.length) {
    return html(
      500,
      `<!doctype html><meta charset="utf-8"><title>Site check failed</title><body style="font:15px/1.4 system-ui,sans-serif;margin:24px">` +
        `<h1>The geometry or mile-basis check failed</h1><p>${errors.length} error(s). <code>astro build</code> stops on these; fix the data and this page updates.</p>` +
        `<pre style="white-space:pre-wrap">${errors.map(escape).join("\n")}</pre></body>`,
    );
  }

  // The address as asked, slash and all (the parameter drops a trailing
  // slash), less the base path.
  let tail = decodeURI(url.pathname);
  if (BASE && (tail === BASE || tail.startsWith(BASE + "/"))) tail = tail.slice(BASE.length);
  tail = tail.replace(/^\/+/, "");
  const routes = devRoutes().catch(() => null);
  if (tail.startsWith(ROUTES_AT)) {
    const dir = await routes, name = tail.slice(ROUTES_AT.length);
    const file = dir && /^[\w.-]+\.json$/.test(name) ? nodePath.join(dir, name) : null;
    if (file && fs.existsSync(file)) return squeezed(request, fs.readFileSync(file), { "Content-Type": TYPES[".json"], "Cache-Control": "no-store", ...OPEN });
  }
  let hit = null;
  if (tail === "" || tail.endsWith("/")) hit = await renderFile(`${tail}index.html`);
  else {
    hit = await renderFile(tail);
    // A directory's page asked for without its slash goes to the slash, as
    // the Worker and the old dev server both did, so relative links resolve.
    if (!hit && (await renderFile(`${tail}/index.html`))) {
      return new Response(null, { status: 302, headers: { Location: `${BASE}/${tail}/${url.search}` } });
    }
  }
  if (!hit) {
    const notFound = await renderFile("404.html");
    return html(404, notFound.body);
  }
  if (typeOf(hit.file).startsWith("text/html")) return html(200, hit.body);
  return squeezed(request, hit.body, { "Content-Type": typeOf(hit.file), "Cache-Control": "no-store", ...OPEN });
}
