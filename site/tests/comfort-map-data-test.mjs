// The comfort map's published data (site/data/comfort-map/, written by tools/travel/comfort-map.py --site).
//
// Bryan, 2026-12-08: "Do what we were doing yesterday, but don't bother using a block model": biking blocks keep their
// share comfortable; walking is graded at corners only, A (calmest) to F on HCM 2010's letter grades, never as a
// percent. So blocks.json and the period files hold no walking score, corners.json holds a walking grade per corner
// (0 for A to 5 for F, or null) and no biking score, and the tiles' crossing rows hold grades, never shares. Every
// ridden block still has its biking share, held to the car-free street's 81%.
import fs from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";

const DIR = nodePath.join(nodePath.dirname(fileURLToPath(import.meta.url)), "..", "data", "comfort-map");
const read = (...p) => JSON.parse(fs.readFileSync(nodePath.join(DIR, ...p), "utf8"));
let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };
const grade = (g) => g === null || (Number.isInteger(g) && g >= 0 && g <= 5);

const b = read("blocks.json");
check(!("walk" in b), "blocks.json has no walking scores");
const ridden = b.bike.filter(Boolean).length;
check(ridden > 10000, `${ridden} blocks have a biking score`);
const top = Math.max(...b.bike.filter(Boolean).flat().map((p) => p[2]));
check(top <= 810, `no biking share above 81% (highest ${top / 10}%)`);

const c = read("corners.json");
check(!("bike" in c), "corners.json has no biking scores");
check(c.walk.every(grade), "every corner's walking grade is A to F (0 to 5) or none");
const graded = c.walk.filter((g) => g !== null);
check(graded.length >= 1000, `${graded.length} corners graded for walking`);
const mix = [0, 1, 2, 3, 4, 5].map((g) => graded.filter((x) => x === g).length);
check(mix.filter(Boolean).length >= 3, `the grades spread over at least three letters (A to F: ${mix.join(", ")})`);

const periods = fs.readdirSync(nodePath.join(DIR, "periods")).sort();
check(periods.length === 7, `seven times of day (${periods.join(", ")})`);
for (const f of periods) {
  const p = read("periods", f);
  const keys = Object.keys(p).sort().join(",");
  check(keys === "bike,cw,mph,vph", `${f}: biking, corner walking grades, traffic and speed only (${keys})`);
  check(p.cw.length === c.walk.length && p.cw.every(grade), `${f}: a walking grade, A to F or none, per corner`);
}

// the tiles: no walking rows on blocks; each corner's crossing rows carry a grade (cell [1]) and no share
let walkRows = 0, rows = 0;
const bad = [];
for (const f of fs.readdirSync(nodePath.join(DIR, "tiles"))) {
  const t = read("tiles", f);
  walkRows += Object.values(t.b || {}).filter((v) => "w" in v).length;
  for (const cd of Object.values(t.c || {})) {
    for (const r of cd.r) {
      rows++;
      const cell = r[5];
      if (cell && !grade(cell[1] ?? null)) bad.push(JSON.stringify(cell).slice(0, 80));
      if (cell && cell[3] && Object.keys(cell[3]).some((k) => /share/.test(k))) bad.push("share in " + JSON.stringify(cell[3]).slice(0, 80));
    }
  }
}
check(!walkRows, `no walking rows on blocks (${walkRows})`);
check(rows > 1000 && !bad.length, `${rows} crossing rows hold grades and no shares (${bad.length} don't: ${bad.slice(0, 2).join("; ")})`);
check(!!read("meta.json").counts.corners_walk_by_grade, "meta.json counts corners by walking grade");

// Corner photos: every corner panel said "No image within 250 ft" after the 2026-12-08 VM build wrote each of the
// 7,581 corners an empty image list (t-RBF_F1oItK-g). Most corners, like most blocks, carry their nearest Mapillary
// images; a corner image is [id, "YYYY-MM-DD", pano 0/1, feet, lon 1e-5, lat 1e-5, heading, faces 0/1].
{
  let corners = 0, withImg = 0, blocks = 0, blocksImg = 0, far = 0;
  for (const f of fs.readdirSync(nodePath.join(DIR, "tiles"))) {
    const t = read("tiles", f);
    for (const cd of Object.values(t.c || {})) {
      corners++;
      if (cd.m && cd.m.length) withImg++;
      for (const im of cd.m || []) if (!(im[3] >= 0 && im[3] <= 250) || !/^\d{4}-\d{2}-\d{2}$/.test(im[1])) far++;
    }
    for (const bd of Object.values(t.b || {})) { blocks++; if (bd.m && bd.m.some((pt) => pt[2] && pt[2].length)) blocksImg++; }
  }
  check(withImg > 0, `some corner has a Mapillary image (${withImg} of ${corners})`);
  check(withImg >= 0.8 * corners, `most corners have a Mapillary image within 250 ft (${withImg} of ${corners})`);
  check(!far, `every corner image is within 250 ft and dated (${far} aren't)`);
  check(blocksImg >= 0.8 * blocks, `most blocks have a Mapillary image (${blocksImg} of ${blocks})`);
}
process.exit(fails ? 1 : 0);
