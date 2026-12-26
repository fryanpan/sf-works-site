// Each map a story scrolls over gives the board's list of steps a picture of a step's map (src/story-picture.mjs, asked
// through components/step-pictures.mjs), in a real browser around the real maps: for the first steps of each Part 1 story
// with states of their own, a picture comes, it isn't blank, and different maps give different pictures.
//
// Run: node tests/story-picture-browser-test.mjs [folder for the pictures]. Needs Playwright's Chromium and the network
// (MapLibre and the basemap).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { SITE } from "../scripts/lib/repo.mjs";
import { steps } from "../scripts/story-visuals.mjs";

process.env.CONVENIENCE_ROUTES_DIR = path.join(SITE, "tests/fixtures/convenience-map-routes-bike-m/routes");
const { respond } = await import("../scripts/dev-render.mjs");
const PART1 = path.join(SITE, "content/transportation/safer-streets-whitepaper/part-1"), COMPONENTS = path.join(PART1, "../components"), OUT = process.argv[2];
const HOST = '<!doctype html><title>t</title><body style="margin:0"><dialog open id="d" style="width:500px;height:500px"></dialog>';
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1"), c = /^\/components\/([\w-]+\.mjs)$/.exec(url.pathname);
    if (url.pathname === "/host") { res.writeHead(200, { "content-type": "text/html" }); res.end(HOST); return; }
    if (c) { res.writeHead(200, { "content-type": "text/javascript" }); res.end(fs.readFileSync(path.join(COMPONENTS, c[1]))); return; }
    url.searchParams.set("noreload", "1");
    const r = await respond(new Request(url));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

// The maps, as map-story.mjs names them, and three different states each from the stories that use them.
const MAPS = new Function(`${/\nconst MAPS = \{[\s\S]*?\n\};/.exec(fs.readFileSync(path.join(COMPONENTS, "map-story.mjs"), "utf8"))[0]}; return MAPS;`)();
const states = {};
for (const f of fs.readdirSync(PART1).filter((n) => n.endsWith(".mdx"))) for (const s of steps(fs.readFileSync(path.join(PART1, f), "utf8"), f)) {
  const all = (states[s.map] ??= []), st = s.state?.value ?? {};
  if (!st.slide && all.length < 3 && !all.some((x) => JSON.stringify(x) === JSON.stringify(st))) all.push(st);
}
let bad = 0;
const check = (what, ok, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || got === undefined ? "" : `: ${JSON.stringify(got).slice(0, 300)}`}`); if (!ok) bad++; };
const browser = await chromium.launch({ args: ["--mute-audio"] });
for (const [map, all] of Object.entries(states)) {
  if (map === "wait-sim") continue;   // a drawn bus stop, with no canvas to picture
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.on("pageerror", (e) => check(`${map}: no script error`, false, e.message));
  await page.goto(`${base}/host`);
  const got = await page.evaluate(async ([messages, all]) => {
    const { stepPictures, PICTURE_CSS } = await import("/components/step-pictures.mjs");
    document.head.append(Object.assign(document.createElement("style"), { textContent: PICTURE_CSS }));
    const round = () => new Promise((ok) => {
      const pics = stepPictures({ host: document.getElementById("d"), messages, onPicture: () => look(), frame: async () => { const f = document.createElement("iframe"); f.src = `${messages.path}&picture`; return f; } });
      const look = () => { const now = all.map((s) => pics.of(s)); if (now.every((u) => u !== "")) { pics.stop(); ok(now); } };
      look();
    });
    // a slow machine can miss a map's time to draw: once more, as opening the list again does
    let urls = await round();
    if (urls.some((u) => !u)) urls = await round();
    return Promise.all(urls.map(async (url) => {
      if (!url) return { url };
      const im = new Image(); im.src = url; await im.decode();
      const c = document.createElement("canvas"), x = c.getContext("2d"); c.width = im.width; c.height = im.height; x.drawImage(im, 0, 0);
      const px = x.getImageData(0, 0, c.width, c.height).data, kinds = new Set();
      for (let i = 0; i < px.length; i += 4) kinds.add((px[i] >> 4) * 256 + (px[i + 1] >> 4) * 16 + (px[i + 2] >> 4));
      return { url, size: [im.width, im.height], kinds: kinds.size };
    }));
  }, [MAPS[map], all]);
  got.forEach((g, i) => {
    check(`${map} ${i + 1}: a picture, not a blank one`, !!g.url && g.size[0] === 288 && g.kinds > 12, { ...g, url: g.url?.length });
    if (OUT && g.url) fs.writeFileSync(path.join(OUT, `picture-${map}-${i + 1}.jpg`), Buffer.from(g.url.split(",")[1], "base64"));
  });
  check(`${map}: each its own`, new Set(got.map((g) => g.url)).size === got.length);
  await page.close();
}
await browser.close();
server.close();
console.log(bad ? `story-picture-browser-test: ${bad} failed` : "story-picture-browser-test: ok");
process.exit(bad ? 1 : 0);
