"""city-survey-night.py's checks stop bad rows before they reach the page. Run: python3 tools/travel/tests/test_city_survey_night.py"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402

csn = paths.load("city-survey-night.py", "csn")


def wave(year, counts, blanks=0):
    """Rows for one wave: counts[i] people answering i + 1, plus blanks, each with weight 1."""
    return ([{"year": year, "safe_night": str(i + 1), "weight": "1"} for i, n in enumerate(counts) for _ in range(n)]
            + [{"year": year, "weight": "1"}] * blanks)


Y26 = wave("2026", [160, 310, 543, 1010, 479], 3)
GOOD = wave("2023", [380, 550, 660, 640, 300], 10)   # averages 2.97


def fails(rows, words):
    try:
        csn.build(rows, "2026-12-10")
    except ValueError as e:
        assert words in str(e), "%r isn't about %r" % (str(e), words)
        return
    raise AssertionError("passed bad rows: " + words)


out = csn.build(GOOD + Y26, "2026-12-10")   # a newer wave in the rows changes nothing
assert (out["wave"], out["answers"], out["unsafe_or_very"]) == ("2023", 2530, 36.8), out   # (380 + 550) / 2,530
assert "'2023'" in csn.WHERE, csn.WHERE
fails(Y26, "0 answers from")                                                    # no 2023 rows
fails(wave("2023", [38, 55, 66, 64, 30]), "answers from")                       # a short read
fails(wave("2023", [380, 550, 660, 640, 300], 200), "answers from")             # too many blanks
fails(wave("2023", [160, 310, 543, 1010, 479]), "Controller's report")          # ratings that average 2026's 3.5
fails(GOOD + [{"year": "2023", "safe_night": "9", "weight": "1"}], "1 to 5 scale")
print("city-survey-night: ok")
