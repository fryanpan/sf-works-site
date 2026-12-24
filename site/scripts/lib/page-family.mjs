// A page module's pages() worked out in a thread of its own, so the build draws other pages meanwhile
// (scripts/site-files.mjs, OWN_THREAD; tests/page-family-test.mjs).
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

/** The pages of the module at `url` (a file: address), just as its own pages(...args) gives them (or its export `fn`).
 *  Rejects if it throws. */
export function familyInThread(url, { fn = "pages", args = [] } = {}) {
  const pages = new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { pageFamily: url, fn, args } });
    w.once("message", resolve);
    w.once("error", reject);
    w.once("exit", (code) => reject(new Error(`build: the thread drawing ${url} ended with code ${code} and no pages`)));
  // A Buffer arrives as a plain Uint8Array, and the build tells a file to publish as it is by its being a Buffer.
  }).then((list) => list.map((p) => (p.html instanceof Uint8Array ? { ...p, html: Buffer.from(p.html) } : p)));
  pages.catch(() => {}); // the build awaits it later; a failure before then is reported there, not as an unhandled one
  return pages;
}

if (!isMainThread && workerData?.pageFamily) {
  const mod = await import(workerData.pageFamily);
  parentPort.postMessage([...mod[workerData.fn](...workerData.args)]);
}
