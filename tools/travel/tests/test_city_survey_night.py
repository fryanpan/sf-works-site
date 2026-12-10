"""city-survey-night.py's checks stop bad rows before they reach the page. Run: python3 tools/travel/tests/test_city_survey_night.py"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402

csn = paths.load("city-survey-night.py", "csn")


def wave(year, counts, blanks=0):
    """Rows for one wave: counts[i] people answering i + 1, plus blanks, each with weight 1."""
    return ([{"year": year, "safe_night": str(i + 1), "weight": "1"} for i, n in enumerate(counts) for _ in range(n)]
            + [{"year": year, "weight": "1"}] * blanks)


Y23 = wave("2023", [380, 550, 660, 640, 300])   # averages 2.97
GOOD = Y23 + wave("2026", [160, 310, 543, 1010, 479], 3)


def fails(rows, words):
    try:
        csn.build(rows, "2026-12-10")
    except ValueError as e:
        assert words in str(e), "%r isn't about %r" % (str(e), words)
        return
    raise AssertionError("passed bad rows: " + words)


out = csn.build(GOOD, "2026-12-10")
assert (out["wave"], out["answers"], out["unsafe_or_very"]) == ("2026", 2502, 18.8), out   # (160 + 310) / 2,502
fails(Y23, "no 2026 answers")
fails(Y23 + wave("2026", [16, 31, 54, 101, 48]), "answers from")                      # a short read
fails(Y23 + wave("2026", [160, 310, 543, 1010, 479], 200), "answers from")            # too many blanks
fails(Y23 + wave("2026", [479, 1010, 543, 310, 160]), "Controller's report")          # the scale reversed
fails(GOOD + [{"year": "2026", "safe_night": "9", "weight": "1"}], "1 to 5 scale")
fails(GOOD + wave("2028", [160, 310, 543, 1010, 479]), "new wave")
print("city-survey-night: ok")
