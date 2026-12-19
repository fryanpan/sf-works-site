// Fetch a whole Socrata dataset, or fail loudly — never a short answer.
//
// Every collector here used to fetch with a fixed `$limit` and check the result
// against a floor. A floor catches an empty or broken response and cannot catch
// the failure that actually happened: the plan-review table passed 400,000 rows,
// the fetch asked for exactly that many, and 54,438 rows were dropped with no
// error and no notice. The permits page then published a filing-year series with
// 2018 and 2019 missing — 19,460 and 21,128 rows that exist in the source — and
// nothing about the page looked wrong.
//
// So the row count is not guessed. `count(1)` is asked first, the rows are paged
// until that many have arrived, and a short result raises. A cap that nobody can
// hit by accident is the only kind worth having.
//
// Paging needs a stable sort or the pages overlap and skip. `:id` is Socrata's
// own row identifier and is the only field guaranteed to be present and unique.

import { execFileSync } from "node:child_process";
import path from "node:path";

const HOST = "https://data.sf.gov";
const PAGE = 50000;
const REPO = path.resolve(import.meta.dirname, "..", "..", "..");
// Waits before each retry. SOCRATA_RETRY_MS (comma-separated) shortens them in a test.
const WAITS = (process.env.SOCRATA_RETRY_MS ?? "5000,20000,60000").split(",").map(Number);
const TIMEOUT = 120000;

/** The publisher did not answer (a 403, 429 or 5xx, a timeout or a dropped connection), after every retry. */
export class UpstreamDown extends Error {}

async function json(url) {
  for (let tries = 0; ; tries++) {
    let why;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
      if (res.ok) return JSON.parse(await res.text());
      why = `HTTP ${res.status}`;
      // Any other status (a 404, a 400) is an error in the request, which a retry or a held copy would hide.
      if (![403, 429].includes(res.status) && res.status < 500) throw new Error(`${url}: ${why}`);
    } catch (e) {
      // fetch() raises a TypeError when the connection fails, and a TimeoutError when the signal fires.
      if (!why && !(e instanceof TypeError) && e.name !== "TimeoutError") throw e;
      if (why && e.message.startsWith(url)) throw e;
      why = why ?? `${e.name}: ${e.cause?.code ?? e.message}`;
    }
    if (tries >= WAITS.length) throw new UpstreamDown(`${url}: ${why}`);
    await new Promise((r) => setTimeout(r, WAITS[tries]));
  }
}

// What the daily refresh reads to name a source that did not answer: lib/pipeline_state.py's record, which also
// keeps the time of the last good check, so the freshness check ages the source from it. The name is not
// `socrata:<id>`: pipeline/refresh-socrata.py skips a dataset whose version there matches, and its copy is not this one.
// `lastGood` stands in when no good check is on record: the day the held rows were read, the latest date known.
function recordState(id, status, version, detail, lastGood) {
  execFileSync("python3", ["-c",
    "import sys; sys.path.insert(0, sys.argv[1]); from lib import pipeline_state as p; " +
    "p.record(sys.argv[2], sys.argv[3], version=sys.argv[4] or None, detail=sys.argv[5] or None, last_good=sys.argv[6] or None)",
    REPO, `site-socrata:${id}`, status, String(version ?? ""), detail ?? "", lastGood ?? ""], { stdio: "inherit" });
}

/** How many rows the dataset says it has, right now. */
export async function rowCount(id) {
  const r = await json(`${HOST}/resource/${id}.json?%24select=count(1)`);
  const n = Number(r?.[0]?.count_1);
  if (!Number.isFinite(n)) throw new Error(`${id}: no count in ${JSON.stringify(r)}`);
  return n;
}

/**
 * Every row of a dataset.
 *
 * `minRows` stays as a floor against a source that has quietly emptied — it
 * answers "is this still the dataset we think it is", which a count cannot,
 * because a count of zero is internally consistent.
 */
export async function fetchAll(id, { minRows = 1 } = {}) {
  const total = await rowCount(id);
  if (total < minRows) {
    throw new Error(`${id}: ${total} rows, below the floor of ${minRows}`);
  }

  const out = [];
  for (let offset = 0; offset < total; offset += PAGE) {
    const page = await json(
      `${HOST}/resource/${id}.json?%24order=%3Aid&%24limit=${PAGE}&%24offset=${offset}`,
    );
    out.push(...page);
    // A page shorter than asked for, before the end, means the source moved
    // under us. Stopping here would silently truncate, which is the bug.
    if (page.length === 0) break;
  }

  // The dataset can gain rows between the count and the last page; that is fine
  // and common. Losing them is not — it is the truncation this exists to catch.
  if (out.length < total) {
    throw new Error(
      `${id}: fetched ${out.length} rows but the dataset reports ${total}. ` +
        `This is the silent-truncation failure: do not publish from a short read.`,
    );
  }
  return out;
}

/**
 * `fetchAll`, re-read only when the dataset has changed.
 *
 * Keeps each dataset's rows in `cacheDir/<id>.json` beside the dataset's own
 * `rowsUpdatedAt`, read from the metadata endpoint in one small request. When
 * that marker has not moved, the cached rows are returned and nothing else is
 * fetched. When it has, the whole dataset is re-read; rows identical to the
 * cached ones keep the cached `fetchedOn`, so a figure dated by it only moves
 * when the data does. `cacheDir` is gitignored (`.cache/` at the repo root).
 *
 * When DataSF does not answer, after the retries, the cached rows are returned with `upstreamFailed` set and
 * the source is recorded as failed, as every other source in the pipeline does. With no cached rows it raises.
 *
 * Returns { rows, fetchedOn, rowsUpdatedAt, fromCache, upstreamFailed }.
 */
export async function fetchAllCached(id, { cacheDir, minRows = 1 } = {}) {
  const file = `${cacheDir}/${id}.json`;
  const fs = await import("node:fs");
  let cached = null;
  try {
    cached = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    cached = null;
  }
  let marker, rows;
  try {
    const meta = await json(`${HOST}/api/views/${id}.json`);
    marker = meta?.rowsUpdatedAt ?? null;
    if (cached && marker !== null && cached.rowsUpdatedAt === marker) {
      recordState(id, "unchanged", marker);
      return { rows: cached.rows, fetchedOn: cached.fetchedOn, rowsUpdatedAt: marker, fromCache: true };
    }
    rows = await fetchAll(id, { minRows });
  } catch (e) {
    if (!(e instanceof UpstreamDown) || !cached) throw e;
    recordState(id, "failed", cached.rowsUpdatedAt, `upstream did not answer (${e.message}); last good copy kept`,
      `${cached.fetchedOn}T00:00:00`);
    return { rows: cached.rows, fetchedOn: cached.fetchedOn, rowsUpdatedAt: cached.rowsUpdatedAt, fromCache: true, upstreamFailed: e.message };
  }
  const same = cached && JSON.stringify(cached.rows) === JSON.stringify(rows);
  const fetchedOn = same ? cached.fetchedOn : new Date().toISOString().slice(0, 10);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify({ id, rowsUpdatedAt: marker, fetchedOn, rows }));
  fs.renameSync(file + ".tmp", file);
  recordState(id, "changed", marker);
  return { rows, fetchedOn, rowsUpdatedAt: marker, fromCache: false };
}
