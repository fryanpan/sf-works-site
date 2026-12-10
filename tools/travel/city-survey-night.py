#!/usr/bin/env python3
"""The City Survey's citywide share who feel unsafe walking alone at night, from its newest wave, in site/data/city-survey-night.json.

    python3 tools/travel/city-survey-night.py

The survey tree on Survey Results on What People Want, and the white paper's Part 1 figure, read it
(site/src/survey-tree.mjs). Source: DataSF nufj-bfbw, San Francisco City Survey Data, through lib/sfdata.py.
pipeline/transportation-update.py runs it daily as "city-survey-night", after its socrata step has asked DataSF whether
the dataset changed and re-read the held rows if so.

The question, in the 2023 and 2026 waves: "how safe do you feel while walking alone in your neighborhood at night?",
1 = Very unsafe to 5 = Very safe (safe_night). The share is the 1s and 2s of everyone who answered, weighted by
`weight`, with blanks left out. The waves aren't comparable as a trend: 2023 included in-person interviews and 2026 was
by phone and online only.

Checks before it writes; a failure exits 1 and leaves the last file in place:
  * every answer is 1 to 5 and carries a positive weight;
  * the newest wave has at least MIN_ANSWERS answers and at most MAX_BLANK of its people left it blank;
  * each wave in PUBLISHED reproduces the Controller's published average rating to one decimal, and the newest wave is
    one of them, so a new wave reaches the page only once someone has read its report and added its figure here.
"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import os

sys.path.insert(0, paths.LIB)
import sfdata  # noqa: E402
from lib import stable  # noqa: E402

OUT_REL = "site/data/city-survey-night.json"
FXF = "nufj-bfbw"
SELECT = "year,safe_night,weight"
WHERE = "year >= '2023'"
# Controller's Office, City Survey 2026 report: "The average nighttime safety rating improved from 3.0 (C+) in 2023 to 3.5 (B-) in 2026."
PUBLISHED = {"2023": 3.0, "2026": 3.5}
MIN_ANSWERS = 2000
MAX_BLANK = 0.02


def build(rows, read):
    """The file's contents from the dataset's rows; raises ValueError on a failed check."""
    waves = {}
    for r in rows:
        waves.setdefault(r["year"], []).append(r)
    answers = {}
    for y, rs in waves.items():
        got = [(float(r["safe_night"]), float(r["weight"])) for r in rs if r.get("safe_night") not in (None, "")]
        bad = [g for g in got if g[0] not in (1, 2, 3, 4, 5) or not g[1] > 0]
        if bad:
            raise ValueError("%s: %d answers off the 1 to 5 scale or without a weight, such as %s" % (y, len(bad), bad[0]))
        answers[y] = got
    for y, pub in PUBLISHED.items():
        if not answers.get(y):
            raise ValueError("no %s answers" % y)
        mean = sum(v * w for v, w in answers[y]) / sum(w for _, w in answers[y])
        if abs(mean - pub) > 0.0501:
            raise ValueError("%s: average rating %.3f, the Controller's report says %.1f" % (y, mean, pub))
    wave = max(answers)
    got, n = answers[wave], len(waves[wave])
    if wave not in PUBLISHED:
        raise ValueError("%s is a new wave: check its question and add the Controller's published rating to PUBLISHED" % wave)
    if len(got) < MIN_ANSWERS or len(got) < n * (1 - MAX_BLANK):
        raise ValueError("%s: %d answers from %d people" % (wave, len(got), n))
    total = sum(w for _, w in got)
    share = lambda *vs: 100 * sum(w for v, w in got if v in vs) / total  # noqa: E731
    return {
        "note": "Written by tools/travel/city-survey-night.py. Share of San Franciscans who feel unsafe (2) or very "
                "unsafe (1) walking alone in their neighborhood at night, weighted, blanks left out.",
        "source": "https://data.sfgov.org/d/" + FXF,
        "read": read,
        "wave": wave,
        "answers": len(got),
        "very_unsafe": round(share(1), 1),
        "unsafe": round(share(2), 1),
        "unsafe_or_very": round(share(1, 2), 1),
    }


def main():
    r = sfdata.fetch(FXF, select=SELECT, where=WHERE, floor=4000)
    try:
        out = build(r.rows, r.fetched_on.isoformat())
    except ValueError as e:
        sys.exit("city-survey-night: %s; kept the last %s" % (e, OUT_REL))
    wrote = stable.write_json(os.path.join(paths.ROOT, OUT_REL), out, indent=1)
    print("%s City Survey: %.1f%% unsafe or very unsafe at night, %d answers; %s"
          % (out["wave"], out["unsafe_or_very"], out["answers"], "written" if wrote else "unchanged"))


if __name__ == "__main__":
    main()
