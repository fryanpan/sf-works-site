# SF Works

The source of [sf-works.org](https://sf-works.org): pages that use San Francisco's own data to show how the city works, the scripts and data that build them, and the research notes the pages cite.

Just want to read? Go to [sf-works.org](https://sf-works.org). Found a mistake? [Tell us](CONTRIBUTING.md).

## Guides

| Guide | What's in it |
| --- | --- |
| [Part 1 of the white paper](docs/part-1.md) | The scripts, data and tests behind each section |
| [Rerunning the data](docs/rerun.md) | How to redo our numbers on your own computer, including the big jobs we ran in the cloud |
| [Data sources and licenses](docs/data-licenses.md) | Where the data comes from, and what you can do with it |
| [Contributing](CONTRIBUTING.md) | How to report a mistake or send a fix |
| [Instructions for AI agents](AGENTS.md) | How a coding agent, like Claude Code or Codex, should work in this repo |

## What's here

| Path | Holds |
| --- | --- |
| `site/` | The website and its tests. It uses Astro, and Observable Plot for charts. |
| `pipeline/` | The refresh runner that fetches each source and rebuilds what changed, its quality checks, audit and freshness check, and `pipeline/sources/` for the city base data every tool shares. |
| `tools/` | One folder per tool on the site (street safety, school trips, bike network, Muni, travel, projects, meetings, toolkit, grand juries): the scripts that write its data. |
| `analysis/` | Analyses that read the pipeline's outputs and write a results file, one folder each, e.g. [`analysis/crash-profiles/`](analysis/crash-profiles/README.md). |
| `lib/` | Python modules two or more folders import, and `paths.py`, which finds the repo root and any script by file name. |
| `data/`, `out/` | Fetched source data and generated outputs, one folder per source or tool. Most come from DataSF, SFMTA and other public sources; each script's docstring names its source. Files of 1 MB or more are in Git LFS. |
| `docs/` | The guides above. |
| `scripts/` | One script that doesn't sit in a tool's folder. |
| `research/` | The research notes and source descriptions that published pages cite, one folder per thread. |

Each top folder and most tools have a README that says what they hold and which command runs them.

## Not on the site yet

We develop in the open, so some of what's here isn't finished. These aren't on sf-works.org, and their numbers may be wrong:

- Part 2 of the white paper, and its tools (the Fix Explorer and the through streets map)
- Housing, Permits, Grand Juries and Daily Trips
- Safer School Trips, which we took off the site in November 2026

[`site/src/features.mjs`](site/src/features.mjs) lists the hidden tools. Pages on the site marked Early Preview aren't finished either.

## Getting started

You need [Git](https://git-scm.com), [Git LFS](https://git-lfs.com), which downloads the big data files, [Node.js](https://nodejs.org) 22 or newer, and, for the tests, [Python](https://www.python.org) 3.12 or newer. Allow about 4 GB of disk space.

```sh
git lfs install
git clone https://github.com/fryanpan/sf-works-site.git
cd sf-works-site/site
npm ci
npm run build
```

The build needs the internet, because it downloads the convenience map's routes. To skip them, run `ROUTES_OFFLINE=1 npm run build`. The finished site is in `site/dist/`. To look at it, run `npx astro preview` and open the address it prints.

You don't need any accounts or keys. Without a `GOOGLE_MAPS_KEY`, the maps use a free base map from OpenFreeMap.

### Run the tests

```sh
npm run check
```

This takes 15 to 40 minutes. Some other tests open a browser. For example:

```sh
npx playwright install --with-deps chromium
node tests/comfort-walk-panel-browser-test.mjs
```

To run the Python tests, start from the repo's top folder. On Ubuntu, first run `sudo apt install python3-venv`.

```sh
python3 -m venv .venv
.venv/bin/pip install duckdb numpy scipy
.venv/bin/python lib/tests/test_walk_comfort.py
```

[checks.yml](.github/workflows/checks.yml) lists every test we run.

## What you can rerun

All the finished data is in this repo, so you can check our numbers without rerunning anything. If you'd like to redo them:

| What | Where you can run it |
| --- | --- |
| The website, its charts and its tests | Any laptop |
| Comfort, traffic and injury maps | Any laptop, in minutes |
| Convenience map | We rented a cloud computer with 16 CPUs and 64 GB of memory. The morning rush takes about an hour |
| Muni waits | The same cloud computer. Allow a few hours for one month of data |
| Muni crowding | A small cloud computer that saves live data for at least four weeks |

[Rerunning the data](docs/rerun.md) has the steps for each.

## License

The code is free to use under the MIT license; see [LICENSE](LICENSE).

The pages and charts on sf-works.org (the writing, charts and maps we made) are free to reuse or remix with credit, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Other people's data, base maps and photos keep their own licenses. Each page names its sources.
