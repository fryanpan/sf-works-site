# Census 2020 DHC P12: residents 65 and over by block group, San Francisco

**What it is.** Table P12, "Sex by Age for Selected Age Categories", of the 2020 Census Demographic and Housing Characteristics file (DHC), for San Francisco County's 681 block groups, read from data.census.gov's keyless table API: [DECENNIALDHC2020.P12, block groups in 06075](https://data.census.gov/api/access/data/table?id=DECENNIALDHC2020.P12&g=050XX00US06075$1500000).^[U.S. Census Bureau, 2020 DHC, table P12. [primary — read 2026-12-09]] The repo's copy is `data/extract/census-dhc/p12-blockgroups.json`: one record per block group with `geoid` (12 digits), `total` and `a65`, 681 records, fetched 2026-12-09.

**Fields we use.** Labels from the Census API's [P12 variable list](https://api.census.gov/data/2020/dec/dhc/groups/P12.json):^[api.census.gov, 2020/dec/dhc, group P12. [primary — read 2026-12-09]]
- `P12_001N`, "Total:", stored as `total`.
- `P12_020N` to `P12_025N`, "Male:" from "65 and 66 years" to "85 years and over", and `P12_044N` to `P12_049N`, the same bands for "Female:", added together as `a65`.

**How often it updates.** It doesn't. The 2020 DHC is a final decennial release; the next count is 2030.

**Written by.** `tools/travel/census-seniors.py`, registered as the `census-seniors` step in `pipeline/transportation-update.py`. Its checks in `pipeline/transportation-quality.py` (`census_seniors_checks`) hold the row floor, unique GEOIDs, 65+ within each total, the county sums below, and every 2020 block with residents falling in a block group the extract holds.

**Used by.** `lib/signal_comfort.py` (docstring, section 3): each signal crossing's seniors' points take the 65+ share of residents of the 2020 blocks within a quarter mile, each block weighted by its residents ([DataSF p2fw-hsrv](https://data.sfgov.org/d/p2fw-hsrv), `data/extract/census-blocks/2020.json`) and carrying its block group's share.

## Published total

The Census Bureau's P12 for San Francisco County, California ([data.census.gov](https://data.census.gov/table?id=DECENNIALDHC2020.P12&g=050XX00US06075)) gives 873,965 residents, 65,137 men and 76,962 women 65 and over: 142,099 people, 16.3%.^[U.S. Census Bureau, 2020 DHC, table P12, San Francisco County. [primary — queried 2026-11-30]]

The extract's 681 block groups add to exactly those figures: 873,965 residents, 65,137 men and 76,962 women 65 and over. Five block groups have no residents.

```python
r = json.load(open("data/extract/census-dhc/p12-blockgroups.json"))["records"]
sum(x["total"] for x in r), sum(x["a65"] for x in r)   # (873965, 142099), 16.3%
```

Rule adopted: one row is one 2020 block group; its 65+ share is `a65 / total`. The share near a point is residents-weighted over the blocks within the radius, never an unweighted mean of block group shares.
