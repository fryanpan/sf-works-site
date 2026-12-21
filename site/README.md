# site

The website at [sf-works.org](https://sf-works.org): Astro pages in `src/pages/`, markdown pages in `content/`, the data they read in `data/`, and the build's checks in `scripts/`. `tests/` holds the site's tests and their fixtures. `src/` also holds the code each chart and map shares, one file per tool. Except for `content/` and `data/street-safety/arrangements/`, these folders have no README of their own. `src/plot-chart/` is the one copy of the shared chart code (`plot-spec.mjs`).

    cd site && npm ci
    npm run build      # pages land in site/dist/
    npm run check      # every check and test
    npm run dev        # build, then serve locally
    npm run preview:live   # astro dev: each page rendered on request, so an edit shows on the next load

## Data the white paper's Part 1 loads

| In `data/` | For |
| --- | --- |
| `city-survey-night.json`, `community-plans/` | 1.1, surveys |
| `comfort-map/`, `residents-travel.json`, `neighborhood-travel.json` | 1.4, comfort |
| `muni-crowded-commutes.json`, `muni-peak.json`, `muni-equity-areas.json` | 1.5, transit |
| `stories/crowding/` | The fixed copy of the Muni data that 1.5's story draws |
| `convenience-map/` | 1.6, convenience |
| `side-street-traffic/` | 1.7, through traffic |
| `street-safety/` | 1.8, injuries |

[`docs/part-1.md`](../docs/part-1.md) says which script writes each one.

## Live preview

`npm run preview:live` runs `scripts/dev.mjs` on port 8814 (`PREVIEW_PORT` changes it). It renders a page when it's asked for, so a change to a `.mdx` page under `content/`, to `data/` or to `src/` shows on the next load, and an open page shows a "This page has been updated" bar. Drafts (`status: draft`) and hidden tools show here, never on sf-works.org.

To serve it under a path prefix, such as a review board that proxies the server at `/workspaces/<board>/apps/<app>/`, set `SITE_BASE_PATH` to that prefix. Every link and the reload stream move under it.

The pages are written as board docs: each page's `.mdx` file in the live preview's checkout is bound to a doc on the board. An edit accepted on the board is saved to the file within about a second, and the next page load shows it (about 1.3 seconds from edit to page, measured on 2026-12-05). So the board doc, the preview and the next deploy all read the same file.

Keep that checkout on its own branch and don't switch it: switching would rewrite the bound files on disk, and the board would read the old text back. `npm run live:sync` brings it up to `main`: files with no local edit come from `main`, and a file with an undeployed board edit keeps it.

## Deploying

A merge to `main` deploys sf-works.org (`.github/workflows/deploy.yml`, live within about a minute and a half). To deploy again without a new commit:

    gh workflow run deploy.yml -R fryanpan/sf-works-site --ref main

The same run also deploys staging when the repository variable `DEPLOY_STAGING` is `true`.

To publish board edits, run this in the live preview's checkout:

    npm run deploy-docs              # copy figures, run the checks, build, check each rendered page
    npm run deploy-docs -- --push    # then open a PR of the changed pages and merge it once checks pass
    npm run live:sync                # after the merge, bring the checkout up to main

`--push` commits from a throwaway worktree cut from `origin/main`, so the live checkout keeps its branch and files. A page publishes when its front matter says `status: published`. With `draft: true` it carries the Draft band and isn't listed anywhere, and `listed: true` lists it with "(Draft)" after its title (`src/md-pages.mjs`).

Before a page goes out, check it for anything private: no city staff email addresses, no links to the board or to private notes, no local paths. `npm run check` runs `scripts/check-public.mjs`, which catches paths into private notes but not links.
