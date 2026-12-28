#!/usr/bin/env node
// Every link to our code on GitHub is the site's standard "Open in GitHub" button (src/github-link.mjs): the GitHub
// mark and "Open in GitHub", opening in a new tab. The one exception is the footer's MIT license link, which names a
// licence rather than opening code. Bryan, 2026-12-15: "For all links to code, can you use a github icon and "Open in
// Github" call to action and make that a standard component."
//
//   node tests/github-link-test.mjs          the component, the shared code links and the markdown pages, no build
//   node tests/github-link-test.mjs dist     the same, then every published file in the build
//
// The build check reads every .html, .js and .json file under dist (a generator's HTML inside a JSON string too) and
// fails on any <a> to github.com/fryanpan that isn't the button, and on any page that shows the button without its
// styles.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SITE = path.resolve(import.meta.dirname, "..");
const SRC = path.join(SITE, "src");
const { githubLinks, githubLink, isCodeUrl } = await import(path.join(SRC, "github-link.mjs"));
const { REPO, codeLink, codeLine, withCodeLinks } = await import(path.join(SRC, "tool-code.mjs"));
const { CSS, licenseLine } = await import(path.join(SRC, "layout.mjs"));
const { loadPages, renderParts } = await import(path.join(SRC, "md-pages.mjs"));

const LICENSE = /\/blob\/main\/LICENSE$/;
// A link to our code that is not the button: an <a> to github.com/fryanpan/ without class="gh-link", bar the licence.
const bare = (html) =>
  [...String(html).matchAll(/<a\b[^>]*\shref=(["'])(https?:\/\/(?:www\.)?github\.com\/fryanpan\/[^"']*)\1[^>]*>/gi)]
    .filter((m) => !/\bclass=["'][^"']*\bgh-link\b/.test(m[0]) && !LICENSE.test(m[2]))
    .map((m) => m[0]);
const BUTTON = /<a class="gh-link" href="https:\/\/github\.com\/fryanpan\/[^"]+" target="_blank" rel="noopener"><svg class="gh-mark"[^>]*aria-hidden="true"[^>]*><path fill="currentColor" d="M8 0c4\.42[^"]*"\/><\/svg><span>Open in GitHub<\/span><\/a>/;

// The component.
{
  assert.ok(isCodeUrl("https://github.com/fryanpan/sf-works-site/tree/main/analysis/economic-costs"));
  assert.ok(isCodeUrl("https://github.com/fryanpan/sf-works-site"));
  assert.ok(!isCodeUrl("https://github.com/BayAreaMetro/modeling-website/wiki/TravelModes"));
  assert.ok(!isCodeUrl("https://example.com/fryanpan/x"));
  assert.match(githubLink("https://github.com/fryanpan/sf-works-site/blob/main/lib/comfort.py"), BUTTON);
  assert.match(CSS, /a\.gh-link \{[^}]*white-space: nowrap/, "the site stylesheet carries the button's styles");
  // A generator's HTML in a JSON string quotes its href with single quotes.
  const sq = githubLinks(`over 2026 (<a href='https://github.com/fryanpan/sf-works-site/blob/main/tools/muni/muni-ewt/ewt_aggregate.py'>TfL's method</a>).`);
  assert.deepEqual(bare(sq), []);
  assert.match(sq, /TfL's method <a class="gh-link"/);
  assert.equal(githubLinks(sq), sq, "idempotent");
}

// The shared code links: a tool's Code link, the line under a story, an article's note, and the footer.
{
  assert.match(codeLink("/transportation/street-safety"), BUTTON);
  assert.ok(codeLink("/transportation/street-safety").includes(`href="${REPO}/tree/main/tools/street-safety"`));
  assert.match(codeLine("/transportation/comfort-map"), BUTTON);
  assert.match(withCodeLinks('<p>See the <a href="/transportation/comfort-map/">map</a>.</p>'), BUTTON);
  const foot = licenseLine();
  assert.deepEqual(bare(foot), [], "the footer's link to the repo is the button");
  assert.ok(foot.includes(githubLink(REPO)), "the footer carries the button to the repo");
  assert.ok(foot.includes(`<a href="${REPO}/blob/main/LICENSE">MIT license</a>`), "the MIT license link stays a plain link");
}

// A markdown page as the board writes it: a "(more details here)" tree link, blob links in prose and in a footnote,
// and another organisation's GitHub page, which is a source and keeps its link.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "github-link-test-"));
  process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: tmp });
  const body = `Built from public data and research [(more details here)](https://github.com/fryanpan/sf-works-site/tree/main/analysis/economic-costs).

[My script](https://github.com/fryanpan/sf-works-site/blob/main/analysis/economic-costs/economic_costs.py) works out every bar.^[USDOT values. [My script](https://github.com/fryanpan/sf-works-site/blob/main/analysis/economic-costs/economic_costs.py) works out the deaths.]

Trips from [MTC's model](https://github.com/BayAreaMetro/modeling-website/wiki/TravelModes).
`;
  fs.mkdirSync(path.join(tmp, "w"));
  fs.writeFileSync(path.join(tmp, "w", "doc.mdx"), `---\ntitle: Doc\nstatus: published\nupdated: 2026-12-15\n---\n\n${body}`);
  const html = renderParts(loadPages({ dir: tmp })[0]).html;
  const shown = githubLinks(html); // as page() (src/layout.mjs) runs it over every body
  assert.deepEqual(bare(shown), [], "no bare link to our code");
  assert.equal((shown.match(/class="gh-link" href="[^"]*\/(?:tree|blob)\//g) || []).length, 3, "three buttons in the text: the tree link and both script links");
  assert.match(shown, /research <a class="gh-link" href="https:\/\/github\.com\/fryanpan\/sf-works-site\/tree\/main\/analysis\/economic-costs"/, "\"(more details here)\" becomes the button alone");
  assert.ok(!shown.includes("more details here"), "the pointer words are gone");
  assert.match(shown, /My script <a class="gh-link" href="[^"]*economic_costs\.py" target="_blank" rel="noopener">/, "other words stay, with the button after them");
  assert.match(shown, /<a href="https:\/\/github\.com\/BayAreaMetro\/modeling-website\/wiki\/TravelModes"[^>]*>MTC(?:&#39;|')s model<\/a>/, "another organisation's page keeps its link");
}

// The page() wrapper rewrites the body: the Comfort Map's About page names its scripts with plain links in its source.
{
  const { render } = await import(path.join(SRC, "pages", "transportation-comfort-map-about.mjs"));
  const out = render();
  const html = typeof out === "string" ? out : out.html ?? String(out);
  assert.deepEqual(bare(html), [], "the Comfort Map's About page has no bare link to our code");
  assert.match(html, /lib\/comfort\.py <a class="gh-link"/);
}

// Every published file, as the site builds it.
const DIST = process.argv[2] && path.resolve(process.argv[2]);
if (DIST) {
  assert.ok(fs.existsSync(path.join(DIST, "index.html")), `no built site at ${DIST}: run npm run build first`);
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(html|js|json)$/.test(e.name)) files.push(p);
    }
  })(DIST);
  const problems = [];
  let buttons = 0, pages = 0;
  for (const f of files) {
    const raw = fs.readFileSync(f, "utf8");
    if (!/github\.com\/fryanpan/.test(raw)) continue;
    // HTML inside a JSON or script string: undo the string escapes so its links read as HTML.
    const text = raw.replace(/\\u003c/gi, "<").replace(/\\u003e/gi, ">").replace(/\\u0026/gi, "&").replace(/\\"/g, '"');
    const rel = path.relative(DIST, f);
    for (const a of bare(text)) problems.push(`${rel}: ${a}`);
    const n = (raw.match(/class="gh-link"/g) || []).length;
    buttons += n;
    if (n && f.endsWith(".html")) {
      pages++;
      if (!/a\.gh-link \{/.test(raw)) problems.push(`${rel}: shows the Open in GitHub button without its styles`);
    }
  }
  assert.deepEqual(problems, [], `\n  ${problems.slice(0, 40).join("\n  ")}${problems.length > 40 ? `\n  ...and ${problems.length - 40} more` : ""}`);
  assert.ok(pages > 20 && buttons > 20, `only ${buttons} buttons on ${pages} pages`);
  console.log(`github-link-test: ok (${buttons} Open in GitHub buttons on ${pages} built pages, no plain link to our code)`);
} else {
  console.log("github-link-test: ok (component, shared code links and markdown pages; pass dist to check the build)");
}
