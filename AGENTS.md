# Instructions for AI agents

How to work in this repo. People should start with the [README](README.md).

## Where things are

Read these before changing anything:

- [README](README.md#whats-here): what each folder holds
- [Guide to Part 1](docs/part-1.md): which script, data and test is behind each section of the white paper
- [Rerunning the data](docs/rerun.md): every data job, the computer it needs and the keys it uses
- [Data sources and licenses](docs/data-licenses.md)
- A folder's own `README.md`, where it has one

Page text is in `site/content/`. Python scripts find the repo and each other through `lib/paths.py`.

## Commands

Run these from `site/`:

| To | Run |
| --- | --- |
| Install | `npm ci` |
| Build without downloading routes | `ROUTES_OFFLINE=1 npm run build` |
| Run one test | `node tests/<name>.mjs` |
| Run every main check (15 to 40 minutes) | `npm run check` |

While you work, run only the tests near your change. Run `npm run check` once before you open a pull request. Tests named `*browser-test.mjs` need Playwright's Chromium, and GitHub runs them on every pull request.

## Rules

**Data and numbers**

- Change the script that writes a file, not the file. The next run overwrites it.
- Every number on a page comes from a script or a linked source. If you can't find a source, say so. Don't make one up.
- Don't rerun the cloud jobs in `docs/rerun.md` unless someone asks. The finished data is already here.
- Running a data step twice with no new data must leave `git status` clean.
- Project ids in `data/project-ids.json` never change or go away, because web addresses use them.
- Give distances in feet or miles.

**Tests**

- A bug fix comes with a test that fails before the fix and passes after.
- Add a new test to the `check` script in `site/package.json`, or to `.github/workflows/checks.yml` if it needs a browser. Otherwise it won't run.
- Don't loosen or skip a test to make it pass. Say what failed.

**Pages**

- The white paper is one person's writing. Fix facts and typos. Ask before you change the argument or tone.
- Maps use `sfMap` in `site/src/maplibre.mjs`. Charts use Observable Plot.
- Check every page you change at 1366 and 390 pixels wide.

**Privacy**

- Never commit keys, tokens, or anyone's private information, including city staff's email addresses. Link to the city's page instead.
- Everything here is public, including commit messages and code comments.

**Git**

- Work on a branch and open a pull request. Don't push to `main`.
- Stage files by name. Files of 1 MB or more go in Git LFS.

**Versions**

- Every publish to sf-works.org tags the next patch version (0.1.1, 0.1.2) by itself. Don't tag one by hand.
- Only people start a new minor version, like 0.2.0.
- The white paper has its own version, in [CITATION.cff](CITATION.cff). Don't change it unless someone asks.
- When you publish a white paper edit, suggest an update to its [changelog](site/content/transportation/safer-streets-whitepaper/changelog.mdx): rewrite the current version's entry into a clean summary, rather than adding a line per edit. A person edits it before it goes out.
- The current version's entry says "in progress" until a person says that version is done. Then start the next one.
