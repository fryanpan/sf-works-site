# whitepaper-figures

Figures in [Part 1 of the white paper](https://sf-works.org/transportation/safer-streets-whitepaper/part-1/) that sit in a page's chart as typed numbers. Each script here works them out, and [`whitepaper-figures-test.mjs`](../../site/tests/whitepaper-figures-test.mjs) fails when a page and its script disagree.

| Page | Figure | Script | Output |
| --- | --- | --- | --- |
| [surveys.mdx](../../site/content/transportation/safer-streets-whitepaper/part-1/surveys.mdx) | People in collisions, hurt, severely injured and killed | [`surveys_focus.py`](surveys_focus.py) | [`surveys-focus.json`](../../out/whitepaper-figures/surveys-focus.json) |
| [comfort-score.mdx](../../site/content/transportation/safer-streets-whitepaper/part-1/comfort-score.mdx) | Corners by walking grade, morning rush | [`corners_by_grade.py`](corners_by_grade.py) | [`corners-by-grade.json`](../../out/whitepaper-figures/corners-by-grade.json) |
| [convenience.mdx](../../site/content/transportation/safer-streets-whitepaper/part-1/convenience.mdx) | Share for whom a trip is competitive, by scenario | [`convenience_curve.py`](convenience_curve.py) | [`convenience-curve.json`](../../out/whitepaper-figures/convenience-curve.json) |

    python3 analysis/whitepaper-figures/surveys_focus.py      # reads DataSF
    python3 analysis/whitepaper-figures/corners_by_grade.py   # reads site/data/comfort-map
    python3 analysis/whitepaper-figures/convenience_curve.py  # reads tools/travel/convenience-mode-choice.json
    node site/tests/whitepaper-figures-test.mjs

The collisions chart's count of cars damaged with nobody hurt is typed from the Budget and Legislative Analyst's report, a PDF table; `surveys_focus.py` names the exhibit and page.
