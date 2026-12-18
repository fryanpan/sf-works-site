# scripts

One script that doesn't sit in a tool's folder. The rest are in [`tools/`](../tools/README.md), [`analysis/`](../analysis/README.md) and [`pipeline/`](../pipeline/README.md).

- [`muni-equity-areas.py`](muni-equity-areas.py) writes `site/data/muni-equity-areas.json`, the census tracts and neighborhoods on an equity list, for the Muni maps and Part 1.5 of the white paper.

```
python3 scripts/muni-equity-areas.py
```
