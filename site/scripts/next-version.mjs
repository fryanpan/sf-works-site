// The site's next version number, from the version tags already in the repo: one patch above the highest, or
// v0.1.0 when there are none. Never a new minor or major version: a person starts one by making its tag
// (for example, `gh release create v0.2.0`), and the next publish continues from there.
//
//   git tag -l 'v*' | node site/scripts/next-version.mjs
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function nextVersion(tags) {
  const top = tags.map((t) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(t.trim())).filter(Boolean)
    .map((m) => m.slice(1).map(Number))
    .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0];
  return top ? `v${top[0]}.${top[1]}.${top[2] + 1}` : "v0.1.0";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(nextVersion(readFileSync(0, "utf8").split("\n")));
}
