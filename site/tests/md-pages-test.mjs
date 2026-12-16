#!/usr/bin/env node
// Tests the site's markdown pages (site/src/md-pages.mjs): front matter checked against
// site/content/.workspaces/doc-metadata.schema.json, the Updated date (front matter, then git, then mtime),
// the front page's Recent Changes order, teaser rendering, drafts left out of the public build, published drafts built but unlisted, and a
// board .mdx doc published as it is: <PlotChart>, <Carousel>, ::scratch frames, inline ^[...] notes with
// ¶ paragraph breaks, and images beside the doc.
//
//   node site/tests/md-pages-test.mjs
//
// Part of `npm run check` in site/. Each case writes its pages into a throwaway git repository
// under the OS temp directory, so the dates it checks are commits it made itself.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { ROOT } from "../scripts/lib/repo.mjs";
const { loadPages, renderPage, renderParts, mdPageFiles, recentChanges, lastUpdated, stripTags, docAddress, mdListings } = await import(path.join(ROOT, "site", "src", "md-pages.mjs"));
const { shownFor, draftTitle } = await import(path.join(ROOT, "site", "src", "directory.mjs"));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "md-pages-test-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
// A fresh content folder in its own git repository. `files` maps a path under it to its text.
function repo(files) {
  const dir = path.join(tmp, `r${n++}`);
  fs.mkdirSync(dir);
  execFileSync("git", ["init", "-q"], { cwd: dir });
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}
function commit(dir, files, date) {
  const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  execFileSync("git", ["add", ...files], { cwd: dir, env });
  execFileSync("git", ["commit", "-q", "-m", "x"], { cwd: dir, env });
}
const md = (front, body = "Body.\n") => `---\n${front}\n---\n\n${body}`;

// A page with front matter is published at the matching address; index.md is its folder's.
// Files with no front matter (prose a page module reads) and posts/ (fryanpan.com posts) are not pages.
{
  const dir = repo({
    "a/part-one.md": md("title: Part One\nstatus: published\nupdated: 2026-01-02"),
    "a/index.md": md("title: A\nstatus: published\nupdated: 2026-01-01"),
    "home.md": "# Home\n\nNo front matter.\n",
    "posts/p.md": md('title: "Post"\ndescription: not in the schema'),
  });
  const pages = loadPages({ dir, showDrafts: false });
  assert.deepEqual(pages.map((p) => [p.path, p.file]), [["/a", "a/index.html"], ["/a/part-one", "a/part-one/index.html"]]);
}

// Front matter that fails the schema stops the build, naming the file and every problem.
{
  const bad = {
    "missing-title.md": md("summary: no title\nstatus: published"),
    "bad-status.md": md("title: X\nstatus: live"),
    "bad-date.md": md("title: X\nstatus: published\nupdated: 12 Nov 2026"),
    "extra-field.md": md("title: X\nstatus: published\ndescription: not a schema field"),
    "bad-yaml.md": md("title: [unclosed"),
    "Bad_Name.md": md("title: X\nstatus: published"),
  };
  for (const [f, text] of Object.entries(bad)) {
    const dir = repo({ [f]: text });
    assert.throws(() => loadPages({ dir, showDrafts: true }), (e) => e.message.includes(`content/${f}`), `${f} should fail`);
  }
  // Front matter the parser might miss still counts as a page: a BOM, spaces after the fence, an
  // empty block (which then fails for lacking a title). A board .mdx doc is a page like any other.
  assert.equal(loadPages({ dir: repo({ "bom.md": "\uFEFF---  \ntitle: X\nstatus: published\n---\nhi\n" }) }).length, 1);
  assert.throws(() => loadPages({ dir: repo({ "empty.md": "---\n---\nhi\n" }) }), /content\/empty\.md: front matter must have required property 'title'/);
  assert.deepEqual(loadPages({ dir: repo({ "w/doc.mdx": md("title: X\nstatus: published") }) }).map((p) => [p.path, p.file]), [["/w/doc", "w/doc/index.html"]]);
  // Every problem in one run, not just the first.
  const dir = repo(bad);
  assert.throws(() => loadPages({ dir }), /6 invalid page\(s\)/);
  // A field left blank by the editor is the same as no field.
  const ok = repo({ "blank.md": md("title: X\nstatus: published\nupdated:\nsummary: ''") });
  assert.equal(loadPages({ dir: ok }).length, 1);
}

// Updated: the front matter's date wins; blank means the file's last commit; a file git has no
// commit for falls back to its mtime.
{
  const dir = repo({
    "dated.md": md("title: Dated\nstatus: published\nupdated: 2026-05-06"),
    "from-git.md": md("title: From Git\nstatus: published"),
  });
  commit(dir, ["dated.md", "from-git.md"], "2026-03-04T12:00:00-08:00");
  fs.writeFileSync(path.join(dir, "new.md"), md("title: New\nstatus: published"));
  const t = new Date(2026, 6, 8, 12);
  fs.utimesSync(path.join(dir, "new.md"), t, t);
  const byTitle = Object.fromEntries(loadPages({ dir }).map((p) => [p.front.title, [p.updated, p.updatedFrom]]));
  assert.deepEqual(byTitle, { Dated: ["2026-05-06", "front matter"], "From Git": ["2026-03-04", "git"], New: ["2026-07-08", "mtime"] });
  // A later commit moves the git date.
  fs.appendFileSync(path.join(dir, "from-git.md"), "More.\n");
  commit(dir, ["from-git.md"], "2026-04-01T09:00:00-07:00");
  assert.equal(lastUpdated(path.join(dir, "from-git.md")).date, "2026-04-01");
  // The date is printed under the title.
  const page = loadPages({ dir }).find((p) => p.front.title === "Dated");
  assert.match(renderPage(page), /<h1>Dated<\/h1>\n<p class="data-updated">Updated <time datetime="2026-05-06">6 May 2026<\/time><\/p>/);
}

// Recent Changes: published and teaser pages and the listed dashboards passed in, newest first, a tie broken by
// title, drafts left out, only the 30 days up to the newest change, at most n entries; nothing at all when there is
// nothing to list.
{
  const dir = repo({
    "old.md": md("title: Old\nstatus: published\nupdated: 2026-01-31\nsummary: The oldest."),
    "stale.md": md("title: Stale\nstatus: published\nupdated: 2026-01-20"),
    "new.md": md("title: Newest\nstatus: published\nupdated: 2026-03-01"),
    "tie-b.md": md("title: Bravo\nstatus: teaser\nupdated: 2026-02-01"),
    "tie-a.md": md("title: Alpha\nstatus: published\nupdated: 2026-02-01"),
    "draft.md": md("title: Draft\nstatus: draft\nupdated: 2026-12-01"),
  });
  const pages = loadPages({ dir, showDrafts: true });
  const order = (html) => [...html.matchAll(/<li><a href="[^"]+">([^<]+)<\/a>/g)].map((m) => m[1]);
  const html = recentChanges(pages);
  assert.deepEqual(order(html), ["Newest", "Alpha", "Bravo", "Old"]);
  assert.match(html, /Bravo<\/a> <span class="tag">coming soon<\/span>/);
  assert.match(html, /<span class="line">The oldest\.<\/span>/);
  assert.deepEqual(order(recentChanges(pages, 2)), ["Newest", "Alpha"]);
  // A dashboard dated by its code joins the list; one with no date is left out.
  const extra = [{ path: "/dash", title: "Dashboard", summary: "", updated: "2026-02-15" }, { path: "/undated", title: "Undated", updated: "" }];
  assert.deepEqual(order(recentChanges(pages, 12, extra)), ["Newest", "Dashboard", "Alpha", "Bravo", "Old"]);
  assert.equal(recentChanges([]), "");
}

// A teaser shows its title, summary and "Coming soon" with the two asks, and never its body.
{
  const dir = repo({ "t.md": md("title: Coming Part\nsummary: What it will cover.\nstatus: teaser\nupdated: 2026-02-01", "UNFINISHED DRAFT TEXT\n") });
  const [p] = loadPages({ dir });
  const on = renderPage(p, { feedbackOn: true });
  assert.match(on, /<p class="coming">Coming soon<\/p>\n<h1>Coming Part<\/h1>/);
  assert.match(on, /<p class="lede">What it will cover\.<\/p>/);
  assert.match(on, /data-feedback-open data-ask="next">Ask for this part next</);
  assert.match(on, /data-feedback-open data-ask="help">Offer to help</);
  assert.ok(!on.includes("UNFINISHED DRAFT TEXT"));
  // With no feedback form on this build, a marked placeholder stands in for the buttons.
  const off = renderPage(p, { feedbackOn: false });
  assert.match(off, /data-placeholder="ask">\[Placeholder:/);
  assert.ok(!off.includes("data-ask="));
}

// Drafts are not built for sf-works.org; staging and dev (showDrafts) build them under a band.
{
  const dir = repo({
    "d.md": md("title: Draft Page\nstatus: draft\nupdated: 2026-02-01"),
    "default.md": md("title: No Status\nupdated: 2026-02-01"),
  });
  assert.equal(loadPages({ dir, showDrafts: false }).length, 0);
  const shown = loadPages({ dir, showDrafts: true });
  assert.equal(shown.length, 2);
  assert.match(renderPage(shown[0]), /<p class="draft-band"><strong>Draft, not public\.<\/strong>/);
}

// A published draft (`draft: true`) is built for sf-works.org under a Draft band, and is left out of
// Recent Changes and the sitemap, so nothing else on the site links to it.
{
  const dir = repo({
    "pd.md": md("title: Public Draft\nstatus: published\ndraft: true\nupdated: 2026-02-02"),
    "pub.md": md("title: Listed\nstatus: published\nupdated: 2026-02-01"),
  });
  const pages = loadPages({ dir, showDrafts: false });
  assert.deepEqual(pages.map((p) => p.path), ["/pd", "/pub"]);
  const html = renderPage(pages[0]);
  assert.match(html, /<p class="draft-band"><strong>Draft\.<\/strong> A work in progress, shared for feedback\.<\/p>/);
  assert.ok(!html.includes("not public"));
  assert.ok(!renderPage(pages[1]).includes(`class="draft-band"`));
  assert.ok(!recentChanges(pages).includes("Public Draft"));
  assert.match(recentChanges(pages), /Listed/);
  const files = mdPageFiles(pages, {});
  assert.deepEqual(files.filter((f) => !Buffer.isBuffer(f.html)).map((f) => [f.path, f.sitemap]), [["/pd", false], ["/pub", true]]);
}

// A listed draft (`listed: true` beside `draft: true`) keeps its Draft band, ends its title "(Draft)" on its page
// and in Recent Changes, and is in the sitemap and the directory, nested under the listed page above its address.
// A title that already says draft is not marked twice. An unlisted draft listing stays hidden from other pages.
{
  const dir = repo({
    "paper/page.mdx": md("title: The Paper\nsummary: About it.\nstatus: published\ndraft: true\nlisted: true\norder: 0\nupdated: 2026-02-03"),
    "paper/part-1.mdx": md("title: Part 1 DRAFT\nstatus: published\ndraft: true\nlisted: true\nupdated: 2026-02-03"),
    "pd.md": md("title: Public Draft\nstatus: published\ndraft: true\nupdated: 2026-02-02"),
  });
  const pages = loadPages({ dir, showDrafts: false });
  const paper = pages.find((p) => p.path === "/paper");
  const html = renderPage(paper);
  assert.match(html, /<h1>The Paper \(Draft\)<\/h1>/);
  assert.match(html, /<title>The Paper \(Draft\)/);
  assert.match(html, /<p class="draft-band"><strong>Draft\.<\/strong>/);
  assert.match(renderPage(pages.find((p) => p.path === "/paper/part-1")), /<h1>Part 1 DRAFT<\/h1>/);
  const rc = recentChanges(pages);
  assert.match(rc, /The Paper \(Draft\)/);
  assert.ok(!rc.includes("Public Draft"));
  const files = mdPageFiles(pages, {});
  assert.deepEqual(files.filter((f) => !Buffer.isBuffer(f.html)).map((f) => [f.path, f.sitemap]), [["/paper", true], ["/paper/part-1", true], ["/pd", false]]);
  assert.deepEqual(mdListings(pages).map((e) => [e.path, e.title, e.line, e.order, e.draft, e.listed, e.date.date]), [
    ["/paper", "The Paper (Draft)", "About it.", 0, true, true, "2026-02-03"],
    ["/paper/part-1", "Part 1 DRAFT", "", undefined, true, true, "2026-02-03"],
  ]);
  assert.equal(draftTitle("Map"), "Map (Draft)");
  assert.equal(draftTitle("Map (DRAFT)"), "Map (DRAFT)");
  const entries = [{ path: "/a", draft: true, listed: true }, { path: "/b", draft: true }, { path: "/c" }];
  assert.deepEqual(shownFor(entries, "/").map((e) => e.path), ["/a", "/c"]);
  assert.deepEqual(shownFor(entries, "/b/x").map((e) => e.path), ["/a", "/b", "/c"]);
}

// A published page renders its markdown with marked, takes its <h1> from the front matter (dropping
// the body's own), and turns an ::sfworks line into that block, with credits for it at the end.
{
  const dir = repo({ "p.md": md("title: Front Title\nstatus: published\nupdated: 2026-02-01", '# Body Title\n\nSome *text*.\n\n::sfworks{block="goal-chart"}\n') });
  const html = renderPage(loadPages({ dir })[0]);
  assert.ok(!html.includes("Body Title"));
  assert.match(html, /<p>Some <em>text<\/em>\.<\/p>/);
  assert.match(html, /<div class="sfw" id="sfw-goal-chart-1" data-block="goal-chart">/);
  assert.match(html, /Photo and Data Credits/);
  const misspelt = repo({ "q.md": md("title: Q\nstatus: published", '::sfworks{block="no-such-block"}\n') });
  assert.throws(() => renderPage(loadPages({ dir: misspelt })[0]), /content\/q\.md: no block named "no-such-block"/);
}

// A board doc publishes as the board wrote it. <PlotChart> props are JSON literals, drawn to SVG with
// the board's own plot-spec.mjs; <Carousel> stacks its charts and its import line goes; ::scratch frames
// the site's copy of the figure page, which is published with the page; ^[...] notes become numbered
// footnotes, ¶ splitting a note's paragraphs; an image beside the doc is published beside the page.
{
  const chart = `<PlotChart
  title="Two Bars"
  data={{"a": [{"k": "One", "v": 1}, {"k": "Two", "v": 2}]}}
  marks={[{"mark": "barX", "data": "a", "options": {"y": "k", "x": "v"}}]}
  options={{"width": 400, "height": 120}}
/>`;
  const body = `# Board Title

Text with a note.^[First paragraph, with [a link](https://example.com) and a [primary — read 2026-11-17] tag. ¶ Second paragraph.]

${chart}

import Carousel from './components/carousel.tsx'

<Carousel label="Two charts">
${chart}
${chart}
</Carousel>

::scratch{block="intro-vmt"}

::scratch{block="intro-vmt" wide}

![A picture](images/pic.png)

| A | B |
| --- | --- |
| 1 | 2 |

Another note.^[Only one paragraph.]
`;
  const dir = repo({ "w/doc.mdx": md("title: Board Doc\nstatus: published\nupdated: 2026-11-17", body), "w/images/pic.png": "not really a png" });
  const page = loadPages({ dir })[0];
  const { html, assets } = renderParts(page);
  assert.ok(!html.includes("Board Title"));
  assert.equal((html.match(/<figure class="md-chart">/g) || []).length, 3);
  assert.equal((html.match(/<svg\b/g) || []).length >= 3, true);
  assert.match(html, /<div class="chart-stack" role="group" aria-label="Two charts">/);
  // a wide frame (Part 1's Rush-Hour Traffic map) is the same frame with the wide class, never left as raw text
  assert.match(html, /<iframe class="md-embed wide" src="[^"]*intro-vmt\/\?block=intro-vmt"/);
  assert.match(html, /<iframe class="md-embed" src="[^"]*intro-vmt\/\?block=intro-vmt"/);
  for (const raw of ["<PlotChart", "<Carousel", "import Carousel", "::scratch", "^[", "¶"]) assert.ok(!html.includes(raw), `raw ${raw} leaked`);
  assert.match(html, /<iframe class="md-embed" src="\/embed\/figures\/intro-vmt\/\?block=intro-vmt"/);
  assert.match(html, /<img src="\/w\/images\/pic\.png" alt="A picture">/);
  assert.match(html, /<table>/);
  assert.match(html, /<sup class="fn"><a href="#fn-inline-1" id="fnref-inline-1">1<\/a><\/sup>/);
  assert.match(html, /<sup class="fn"><a href="#fn-inline-2" id="fnref-inline-2">2<\/a><\/sup>/);
  assert.match(html, /<li id="fn-inline-1"><p>First paragraph, with <a href="https:\/\/example\.com"[^>]*>a link<\/a> and a tag\.<\/p>\s*<p>Second paragraph\.<\/p>/);
  assert.deepEqual(assets.map((a) => [a.file, Buffer.isBuffer(a.html), a.sitemap]), [["embed/figures/intro-vmt/index.html", true, false], ["w/images/pic.png", true, false]]);
  // The build's list carries each figure page and image once, after the pages, out of the sitemap.
  const files = mdPageFiles([page, { ...page, path: "/w/copy", file: "w/copy/index.html" }], {});
  assert.deepEqual(files.map((f) => f.file), ["w/doc/index.html", "w/copy/index.html", "embed/figures/intro-vmt/index.html", "w/images/pic.png"]);
  // What the site cannot draw stops the build, naming the page.
  const bad = (b) => () => renderPage(loadPages({ dir: repo({ "x.mdx": md("title: X\nstatus: published", b) }) })[0]);
  assert.throws(bad('::scratch{block="no-such-figure"}\n'), /content\/x\.mdx: ::scratch\{block="no-such-figure"\} has no figure page/);
  assert.throws(bad("<Mystery foo=\"1\" />\n"), /content\/x\.mdx: <Mystery> is a board component the site does not draw/);
  assert.throws(bad('<PlotChart data={{"a": [1]}} marks={[{"mark": "nope", "data": "a"}]} />\n'), /content\/x\.mdx: <PlotChart> cannot be drawn/);
  assert.throws(bad("![](images/missing.png)\n"), /content\/x\.mdx: image images\/missing\.png is not there/);
  assert.throws(bad("A note that never closes.^[oops\n"), /never closes/);
  // Only image files beside the doc are published: not another doc's source, not a file reached through a symlink.
  assert.throws(bad("![](other.mdx)\n"), /content\/x\.mdx: other\.mdx is not an image file/);
  const linked = repo({ "w/x.mdx": md("title: X\nstatus: published", "![](images/secret.png)\n") });
  const outside = fs.mkdtempSync(path.join(tmp, "outside-"));
  fs.writeFileSync(path.join(outside, "secret.png"), "x");
  fs.symlinkSync(outside, path.join(linked, "w", "images"));
  assert.throws(() => renderPage(loadPages({ dir: linked })[0]), /image images\/secret\.png is outside content\//);
  // Board syntax inside code is an example, left as written.
  const code = renderPage(loadPages({ dir: repo({ "c.mdx": md("title: C\nstatus: published", "A regex `^[a-z]` and `<PlotChart />`.\n\n```\n::scratch{block=\"nope\"}\n<Mystery />\n```\n") }) })[0]);
  assert.match(code, /<code>\^\[a-z\]<\/code>/);
  assert.match(code, /<code>&lt;PlotChart \/&gt;<\/code>/);
  assert.match(code, /::scratch\{block=&quot;nope&quot;\}/);
  assert.ok(!code.includes('class="fn"'));
  // <ToolGallery> is a row of thumbnails: each image published beside the page, each a link to its tool,
  // and the page carries GLightbox (pinned, with its hash) only when it has a row.
  {
    const g = `import ToolGallery from './components/tool-gallery.mjs'

<ToolGallery items={[{"label": "Map", "image": "images/a.webp", "frame": "/embed/figures/m/", "href": "https://sf-works.org/m/", "caption": "A map."}, {"label": "Part", "image": "images/b.webp", "href": "part-1.mdx"}]} />
`;
    const gdir = repo({ "w/g.mdx": md("title: G\nstatus: published", g), "w/images/a.webp": "x", "w/images/b.webp": "x", "w/part-1.mdx": md("title: P1\nstatus: published") });
    const { html: gh, assets: ga } = renderParts(loadPages({ dir: gdir }).find((p) => p.src === "w/g.mdx"));
    assert.ok(!gh.includes("<ToolGallery") && !gh.includes("import ToolGallery"));
    assert.match(gh, /<ul class="tool-gallery"><li class="tg-item"><a class="tg-thumb" href="https:\/\/sf-works\.org\/m\/" data-label="Map" data-frame="\/embed\/figures\/m\/" data-caption="A map\."><span class="tg-label">Map<\/span><img src="\/w\/images\/a\.webp" alt="Map" loading="lazy">/);
    assert.match(gh, /glightbox@3\.3\.1\/dist\/js\/glightbox\.min\.js" integrity="sha384-/);
    assert.deepEqual(ga.map((a) => a.file), ["w/images/a.webp", "w/images/b.webp"]);
    assert.ok(!renderPage(loadPages({ dir: repo({ "p.md": md("title: P\nstatus: published") }) })[0]).includes("glightbox.min.js"));
    assert.throws(bad('<ToolGallery items={[{"label": "X", "image": "images/a.webp"}]} />\n'), /<ToolGallery> item 1 has no href/);
    assert.throws(bad('<ToolGallery items={[{"label": "X", "image": "images/a.webp", "href": "javascript:alert(1)"}]} />\n'), /href must be/);
    assert.throws(bad('<ToolGallery items={[{"label": "X", "image": "images/a.webp", "href": "/x/", "frame": "javascript:alert(1)"}]} />\n'), /frame must be/);
  }
  // A figure page no built page frames is not published.
  assert.ok(!mdPageFiles(loadPages({ dir: repo({ "plain.md": md("title: P\nstatus: published") }) }), {}).some((f) => f.file.startsWith("embed/")));
  // A draft's figures and images stay out of a production build with the draft.
  const draftDir = repo({ "w/d.mdx": md("title: D\nstatus: draft", '::scratch{block="intro-vmt"}\n\n![](images/pic.png)\n'), "w/images/pic.png": "x" });
  assert.deepEqual(mdPageFiles(loadPages({ dir: draftDir, showDrafts: false }), {}), []);
}

// Provenance tags stay in the board doc and leave the published page; the source links beside them stay.
{
  const cases = [
    ["Figure.^[SFMTA, [Report](https://x.org). [primary — read 2026-11-12]]", "Figure.^[SFMTA, [Report](https://x.org).]"],
    ["A [web search — verify] claim.", "A claim."],
    ["Rows [DataSF ubvf-ztfx — queried 2026-11-01].", "Rows."],
    ["[Legistar — read 2026-10-01] [settled — last confirmed 2026-09-01] [model knowledge — verify]", ""],
    ["Mine [inference — mine], gap [unretrieved — verify], quote [verify exact quote — cite pending].", "Mine, gap, quote."],
    ["[secondary — verify] and [web fetch — verify]", " and"],
  ];
  for (const [inp, out] of cases) assert.equal(stripTags(inp), out, inp);
  // A markdown link whose text looks like a tag is a link, and plain brackets stay.
  for (const keep of ["[primary — read the plan](https://x.org)", "a [note] here", "[primary] alone"]) assert.equal(stripTags(keep), keep);
  const dir = repo({ "t.mdx": md("title: T\nstatus: published", "Claim.^[Source, [link](https://s.org). [primary — read 2026-11-12]]\n\nBody [web search — verify] text.\n") });
  const html = renderPage(loadPages({ dir })[0]);
  assert.ok(!/primary —|web search —/.test(html), "a tag reached the page");
  assert.match(html, /<a href="https:\/\/s\.org"[^>]*>link<\/a>/);
}

// A relative link to a sibling doc's file becomes that page's address, on the page and in its notes,
// so one link works on the board and on the site. A missing target or a left-out draft stops the build.
{
  assert.equal(docAddress("paper/part-1.mdx"), "/paper/part-1");
  assert.equal(docAddress("paper/page.mdx"), "/paper");
  assert.equal(docAddress("paper/index.md"), "/paper");
  const files = {
    "paper/page.mdx": md("title: Paper\nstatus: published", "## [Part 1](part-1.mdx)\n\nSee [section 2](./part-1/2-hin.mdx#zoom) and [ext](https://e.org/a.mdx).^[Also [Part 1](part-1.mdx).]\n"),
    "paper/part-1.mdx": md("title: Part 1\nstatus: teaser", "Body.\n"),
    "paper/part-1/2-hin.mdx": md("title: HIN\nstatus: published", "Body.\n"),
  };
  const pages = loadPages({ dir: repo(files), showDrafts: false });
  const html = renderPage(pages.find((p) => p.path === "/paper"));
  assert.match(html, /<a href="\/paper\/part-1">Part 1<\/a>/);
  assert.match(html, /<a href="\/paper\/part-1\/2-hin#zoom">section 2<\/a>/);
  assert.match(html, /href="https:\/\/e\.org\/a\.mdx"/);
  assert.equal((html.match(/href="\/paper\/part-1"/g) || []).length, 2);
  const one = (f) => () => renderPage(loadPages({ dir: repo(f), showDrafts: false }).find((p) => p.path === "/paper"));
  assert.throws(one({ "paper/page.mdx": md("title: P\nstatus: published", "[gone](part-9.mdx)\n") }), /link part-9\.mdx is not there/);
  assert.throws(one({ "paper/page.mdx": md("title: P\nstatus: published", "[d](d.mdx)\n"), "paper/d.mdx": md("title: D\nstatus: draft") }), /goes to a draft/);
  assert.throws(one({ "paper/page.mdx": md("title: P\nstatus: published", `[x](${["..", "..", "x.mdx"].join("/")})\n`) }), /outside content/);
}

// The white paper's quoted blocks are callouts (CALLOUT_PAGES): the article
// carries the class, and a bold first line becomes the box's title. Elsewhere
// a blockquote stays a quotation.
{
  const quote = "> **Safe Route Criteria**\n>\n> - Shorter\n";
  const files = {
    "transportation/safer-streets-whitepaper/part-1.mdx": md("title: Part 1\nstatus: published", quote),
    "elsewhere.mdx": md("title: Elsewhere\nstatus: published", quote),
  };
  const pages = loadPages({ dir: repo(files), showDrafts: false });
  const paper = renderPage(pages.find((p) => p.path === "/transportation/safer-streets-whitepaper/part-1"));
  assert.match(paper, /<article class="post md-page callouts">/);
  assert.match(paper, /<blockquote>\s*<p class="callout-title">Safe Route Criteria<\/p>/);
  const other = renderPage(pages.find((p) => p.path === "/elsewhere"));
  assert.match(other, /<article class="post md-page">/);
  assert.doesNotMatch(other, /class="callout-title"/);
}

// A scroll story stays off sf-works.org (`status: draft`, shown on staging only) until it has been reviewed and named
// here. A published draft (`status: published` with `draft: true`) is built for sf-works.org, unlisted but public, so a
// story marked that way went out before anyone had seen it, as the convenience story did on 2026-12-06.
{
  // Bryan, 2026-12-07: "Please publish everything we have even if we're still editing".
  const PUBLISHED_STORIES = new Set([
    "transportation/safer-streets-whitepaper/part-1/comfort.mdx",
    "transportation/safer-streets-whitepaper/part-1/transit.mdx",
    "transportation/safer-streets-whitepaper/part-1/convenience.mdx",
    "transportation/safer-streets-whitepaper/part-1/injuries.mdx",
    // Part 1.7's story went into its article on 2026-12-13 at Bryan's request, while he edits its words on the board;
    // the article was already a published draft.
    "transportation/safer-streets-whitepaper/part-1/through-traffic.mdx",
  ]);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const content = path.join(ROOT, "site", "content");
  const stories = walk(content).filter((f) => /\.mdx?$/.test(f) && fs.readFileSync(f, "utf8").includes("<MapStory"));
  assert.ok(stories.length >= 5, `${stories.length} scroll stories found`);
  for (const f of stories) {
    const rel = path.relative(content, f), fm = fs.readFileSync(f, "utf8").match(/^---\n([\s\S]*?)\n---/)[1];
    if (PUBLISHED_STORIES.has(rel)) continue;
    assert.match(fm, /^status: draft$/m, `${rel}: a scroll story nobody has reviewed is status: draft`);
    assert.doesNotMatch(fm, /^draft: true$/m, `${rel}: draft: true publishes the story unlisted on sf-works.org`);
  }
}

// The page's <h1> is its front-matter title (src/md-pages.mjs) and the body's own "# " heading is dropped, so a
// heading that says more than the title vanishes from the page. The white paper's "(Early Preview)" label did.
{
  const content = path.join(ROOT, "site", "content");
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name.startsWith(".") ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
  for (const f of walk(content).filter((x) => /\.mdx?$/.test(x))) {
    const src = fs.readFileSync(f, "utf8"), m = src.match(/^---\n([\s\S]*?)\n---\n/);
    if (!m) continue;
    const title = (m[1].match(/^title:\s*(.+)$/m) || [])[1], h1 = (src.slice(m[0].length).match(/^# (.+)$/m) || [])[1];
    if (title && h1) assert.equal(h1.trim(), title.trim().replace(/^(["'])(.*)\1$/, "$2"), `${path.relative(content, f)}: its "# " heading differs from its title, and the page shows only the title`);
  }
}

// A gallery that opens a site figure page publishes it, as a ::scratch frame does (src/md-components.mjs, opened):
// the 2026-12-08 deploy failed when three gallery figures had no page on sf-works.org.
{
  const { mdComponents } = await import("../src/md-components.mjs");
  const g = (frame) => `<ToolGallery items={[{"label": "Muni", "image": "images/k.webp", "frame": "${frame}", "href": "/transportation/muni/"}]} />\n`;
  const d = mdComponents(g("https://sf-works.org/embed/figures/muni-key/"), "test.mdx", { embeds: ["muni-key"] });
  assert.deepEqual(d.opened, ["muni-key"], "a gallery item opening /embed/figures/muni-key/ publishes muni-key");
  assert.deepEqual(d.framed, [], "a gallery item is not a ::scratch frame");
  assert.deepEqual(mdComponents(g("https://sf-works.org/transportation/muni/"), "test.mdx", { embeds: ["muni-key"] }).opened, [], "a gallery item opening a page publishes nothing");
  assert.deepEqual(mdComponents(g("/embed/figures/muni-kee/"), "test.mdx", { embeds: ["muni-key"] }).opened, [], "a figure the site lacks publishes nothing");
}

console.log("md-pages-test: all passed");
