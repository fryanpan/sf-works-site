# Guide to Part 1

[Part 1 of the white paper](https://sf-works.org/transportation/safer-streets-whitepaper/part-1/) says San Francisco should set safety goals that match what people want. This page lists the scripts, data and tests behind each section. The words are in [`part-1/`](../site/content/transportation/safer-streets-whitepaper/part-1), and the maps share the code in [`site/src/`](../site/src).

- To rerun a step, see [Rerunning the data](rerun.md).
- For every data file and where it comes from, see the [data catalog](../datapackage.json). For each dataset's terms, see [Data sources and licenses](data-licenses.md).
- Most numbers are typed into the page's words, then checked against our scripts' saved output by [part-1-figures-test.mjs](../site/tests/part-1-figures-test.mjs) and [economic-costs-figures-test.mjs](../site/tests/economic-costs-figures-test.mjs). [Numbers with no test](#numbers-with-no-test) lists the rest, and why.

## Sections

| Section | Page | Tool | Code |
| --- | --- | --- | --- |
| 1.1 What people want | [surveys.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/surveys.mdx) | [Survey charts](https://sf-works.org/transportation/what-people-want/) | [Surveys](#surveys) |
| 1.2 Costs | [costs.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/costs.mdx), [economic-costs.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/economic-costs.mdx) | Charts on the page | [Costs](#costs) |
| 1.3 Data-driven approach | [data-driven-approach.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/data-driven-approach.mdx) | None | [The daily refresh](../pipeline/README.md) |
| 1.4 Comfort | [comfort.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/comfort.mdx), [comfort-score.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/comfort-score.mdx) | [Comfort map](https://sf-works.org/transportation/comfort-map/) | [Comfort](#comfort) |
| 1.5 Transit | [transit.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/transit.mdx) | [Crowded trips](https://sf-works.org/transportation/muni/crowded-trips/story/) | [Transit](#transit) |
| 1.6 Convenience | [convenience.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/convenience.mdx) | [Convenience map](https://sf-works.org/transportation/convenience-map/) | [Convenience](#convenience) |
| 1.7 Through traffic | [through-traffic.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/through-traffic.mdx) | [Rush-hour traffic map](https://sf-works.org/transportation/side-street-traffic/) | [Through traffic](#through-traffic) |
| 1.8 Injuries | [injuries.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/injuries.mdx) | [Injury map](https://sf-works.org/transportation/street-safety/) | [Injuries](#injuries) |
| 1.9 What's next | [whats-next.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/whats-next.mdx) | None | None |

## Surveys

| What | Where |
| --- | --- |
| Draws the charts | [survey-tree.mjs](../site/src/survey-tree.mjs), [survey-blocks.mjs](../site/src/survey-blocks.mjs) |
| Feeling unsafe at night | [city-survey-night.py](../tools/travel/city-survey-night.py) |
| Data | [city-survey-night.json](../site/data/city-survey-night.json). Other results are **typed** from each survey's report, in [survey-blocks.mjs](../site/src/survey-blocks.mjs) and [survey-results.json](../site/data/community-plans/survey-results.json) |
| People hurt a day, a week and a month | The injury map's data; see [Injuries](#injuries) |
| Tests | [survey-tree-test.mjs](../site/tests/survey-tree-test.mjs), [test_city_survey_night.py](../tools/travel/tests/test_city_survey_night.py), [part-1-figures-test.mjs](../site/tests/part-1-figures-test.mjs) for the people hurt, and [survey-width-browser-test.mjs](../site/tests/survey-width-browser-test.mjs) for layout |

## Costs

| What | Where |
| --- | --- |
| Crashes, driving and health | [economic_costs.py](../analysis/economic-costs/economic_costs.py) |
| Data | [inputs.json](../analysis/economic-costs/inputs.json), with a source for each number |
| Tests | [test_economic_costs.py](../analysis/economic-costs/tests/test_economic_costs.py) for what the script computes, and [economic-costs-figures-test.mjs](../site/tests/economic-costs-figures-test.mjs) for what both pages print |

## Comfort

How many people would feel comfortable biking each block, and a walking grade from A to F for each corner.

| What | Where |
| --- | --- |
| Biking score | [comfort.py](../lib/comfort.py) |
| Walking grades | [walk_comfort.py](../lib/walk_comfort.py), [signal_comfort.py](../lib/signal_comfort.py) for corners, [block_grade.py](../lib/block_grade.py) for blocks |
| Traffic on each block | [hin-cut-through.py](../tools/street-safety/hin-cut-through.py), [block-volume-model.py](../tools/street-safety/block-volume-model.py) |
| Street details | [walk-inputs.py](../tools/travel/walk-inputs.py), [crossing-markings.py](../tools/travel/crossing-markings.py), [crossing-lanes.py](../tools/travel/crossing-lanes.py), [calm-inputs.py](../analysis/crash-profiles/calm-inputs.py) |
| Lanes, where a one-way or divided block had one by default | [one-lane-blocks.py](../tools/street-roles/one-lane-blocks.py), and [every block checked](../tools/street-roles/one-lane-blocks.csv) |
| Speed limits and parked cars, where SFMTA's tables have no row for a block | [street-gaps.py](../tools/street-roles/street-gaps.py) |
| Lanes, where a two-way street has more one way than the other | [uneven-lanes.py](../tools/street-roles/uneven-lanes.py), and [the blocks where our sources disagree](../tools/street-roles/lane-disagreements.csv) |
| Sidewalk widths | [sidewalks.py](../tools/travel/sidewalks.py) |
| Builds the map | [comfort-map.py](../tools/travel/comfort-map.py), then [block-grades.py](../tools/travel/block-grades.py) for the walking grade of each block |
| How many residents could bike to each kind of place | [residents-travel.py](../tools/travel/residents-travel.py), with [neighborhood-travel.py](../tools/travel/neighborhood-travel.py) for the census tracts. Both also feed How Residents Travel, a tool that isn't on the site yet |
| Picture of the four levels of traffic stress | [stress-levels.png](../site/content/transportation/safer-streets-whitepaper/part-1/stress-levels.png), by Alta Planning + Design and not covered by our license |
| Data the pages load or their charts come from | [comfort-map/](../site/data/comfort-map), [residents-travel.json](../site/data/residents-travel.json), [neighborhood-travel.json](../site/data/neighborhood-travel.json) |
| Tests | [test_walk_comfort.py](../lib/tests/test_walk_comfort.py), [test_block_grades.py](../tools/travel/tests/test_block_grades.py), [test_sidewalks.py](../tools/travel/tests/test_sidewalks.py), [comfort-block-grades-test.mjs](../site/tests/comfort-block-grades-test.mjs), [test_signal_comfort.py](../lib/tests/test_signal_comfort.py), [test_comfort.py](../lib/tests/test_comfort.py), [test_uneven_lanes.py](../lib/tests/test_uneven_lanes.py), [test_one_lane_blocks.py](../lib/tests/test_one_lane_blocks.py), [test_street_gaps.py](../lib/tests/test_street_gaps.py), [test_comfort_bike_cap.py](../tools/travel/tests/test_comfort_bike_cap.py), [comfort-map-data-test.mjs](../site/tests/comfort-map-data-test.mjs), [comfort-yield-no-record-test.mjs](../site/tests/comfort-yield-no-record-test.mjs), [residents-walk-count-test.mjs](../site/tests/residents-walk-count-test.mjs), and [part-1-figures-test.mjs](../site/tests/part-1-figures-test.mjs) for the figures on both pages |

## Transit

Who rides crowded buses, and how long they wait past the timetable.

| What | Where |
| --- | --- |
| Crowding on each line | [crowding_levels.py](../tools/muni/muni-ewt/crowding_levels.py), then [muni_peak_data.py](../tools/muni/muni-ewt/muni_peak_data.py) |
| Waits | [ewt_month.py](../tools/muni/muni-ewt/ewt_month.py), one month of 511's records at a time. [Rerunning the data](rerun.md) shows how to compare your run with our published waits |
| Crowded commutes and school trips | [crowded-commutes.py](../tools/muni/crowded-commutes.py) |
| Equity-priority areas | [muni-equity-areas.py](../scripts/muni-equity-areas.py), which writes [muni-equity-areas.json](../site/data/muni-equity-areas.json) |
| Data the tool loads | [muni-crowded-commutes.json](../site/data/muni-crowded-commutes.json), [muni-peak.json](../site/data/muni-peak.json) |
| Data the page's story loads | [stories/crowding/](../site/data/stories/crowding), a fixed copy, so the story's words and maps stay in step when the tool's data moves |
| Tests | [part-1-figures-test.mjs](../site/tests/part-1-figures-test.mjs) for the figures on the page, [test_ewt_month.py](../tools/muni/tests/test_ewt_month.py) for the waits, [test_crowded_commutes.py](../tools/muni/tests/test_crowded_commutes.py), [test_crowding_levels.py](../tools/muni/tests/test_crowding_levels.py), [muni-crowded-trips-test.mjs](../site/tests/muni-crowded-trips-test.mjs), [muni-crowded-school-trips-test.mjs](../site/tests/muni-crowded-school-trips-test.mjs) |

## Convenience

For each kind of trip, how many people could go without a car on a route that feels safe and doesn't take much longer than driving.

| What | Where |
| --- | --- |
| Times every trip | [convenience-map.py](../tools/travel/convenience-map.py), with [r5_fast.py](../lib/r5_fast.py) for transit |
| Adds Muni's real waits and crowding | [muni-actual-waits.py](../tools/travel/muni-actual-waits.py) |
| Car speeds | [champ_speeds.py](../lib/champ_speeds.py) |
| Runs all the steps | [convenience-map-rerun.py](../tools/travel/convenience-map-rerun.py) |
| Data the pages load | [convenience-map/](../site/data/convenience-map). Each block's routes are in a [release file](https://github.com/fryanpan/sf-works-site/releases), which the build downloads |
| Tests | [test_convenience_map.py](../tools/travel/tests/test_convenience_map.py), [test_long_routes_count.py](../tools/travel/tests/test_long_routes_count.py), [convenience-map-test.mjs](../site/tests/convenience-map-test.mjs), [convenience-curve-test.mjs](../site/tests/convenience-curve-test.mjs), [convenience-about-figures-test.mjs](../site/tests/convenience-about-figures-test.mjs), [convenience-story-figures-test.mjs](../site/tests/convenience-story-figures-test.mjs), and [part-1-figures-test.mjs](../site/tests/part-1-figures-test.mjs) for the figures on the page |

## Through traffic

| What | Where |
| --- | --- |
| Rush-hour cars on each block | [hin-cut-through.py](../tools/street-safety/hin-cut-through.py) |
| Builds the map | [side-street-traffic.py](../tools/street-safety/side-street-traffic.py) |
| Share of cars just passing through | [through-traffic.py](../tools/street-safety/through-traffic.py), for the Through Traffic layer of the injury map. No number on the page comes from it. It has no test file, but it checks its own inputs and results each time it runs |
| Data the page loads | [side-street-traffic/](../site/data/side-street-traffic) |
| Tests | [side-street-traffic-test.mjs](../site/tests/side-street-traffic-test.mjs), [traffic-story-test.mjs](../site/tests/traffic-story-test.mjs) for the count of busy residential blocks, and [part-1-figures-test.mjs](../site/tests/part-1-figures-test.mjs) for the speed hump requests |

## Injuries

| What | Where |
| --- | --- |
| Reads the crash records | [street-safety-crashes.py](../tools/street-safety/street-safety-crashes.py) |
| Builds the map | [street-safety-map.py](../tools/street-safety/street-safety-map.py), with [hin-people-map.py](../tools/street-safety/hin-people-map.py) |
| Builds each crash's card | [street-safety-cards.py](../tools/street-safety/street-safety-cards.py) |
| Programs table: the share of people killed or severely hurt that speed cameras, red light cameras, no right turn on red and daylighting reach | [program-coverage.py](../tools/street-safety/program-coverage.py), with [speed-camera-distance-bands.py](../tools/street-safety/speed-camera-distance-bands.py) for the street graph. It writes [program-coverage.json](../out/program-coverage/program-coverage.json); the DataSF reads it used are in [inputs-manifest.json](../data/extract/program-coverage/inputs-manifest.json) |
| Data the page loads | [street-safety/](../site/data/street-safety) |
| Tests | [safety-map-test.mjs](../site/tests/safety-map-test.mjs), [injury-view-test.mjs](../site/tests/injury-view-test.mjs), [test_program_coverage.py](../tools/street-safety/tests/test_program_coverage.py), and [part-1-figures-test.mjs](../site/tests/part-1-figures-test.mjs) for the counts in the words and the programs table |

The map's counts update daily, and the counts in the page's words don't. The test allows a small gap between them, and fails when a page falls well behind.

## Numbers with no test

Figures we quote from someone else's study or report link to it on the page, and aren't listed here. These are ours, or typed from a source by hand:

| Section | Number | Why there's no test |
| --- | --- | --- |
| 1.1 | About 70 people a day in collisions | Typed from the Budget and Legislative Analyst's report |
| 1.3 | SFMTA's budget: $286 million, $316.4 million, and the $13 million and $37 million we estimate the city could move | Typed from SFMTA's documents. The last two are our own estimates |
| 1.3 | About 46 injury crashes a year in a typical neighborhood | A one-time query of DataSF. No script saves it |
| 1.4 | How much of the traffic and speed data is counted or measured, in the How Sure We Are table | Typed. No script saves these shares |
| 1.5 | 59% of residents use transit at least once a week, and 20% daily | Typed from the 2026 City Survey's data |
| 1.5 | About two in three of the Bayview tract's transit commuters ride the 29 | Typed. The test covers the tract's riders, but no script saves the share for one line |
| 1.5 | Nearly a third of transit commuters in the most crowded Outer Richmond tracts earn under $35,000 | Typed. No script in this repo computes it, and the page doesn't name a source |
| 1.5 | Roughly 1,100 students ride transit to Lincoln High | Typed. No script saves this count |

## All sections

| What | Test |
| --- | --- |
| Each map credits its data | [map-credits-test.mjs](../site/tests/map-credits-test.mjs) |
| The data catalog lists every file | [data-catalog-test.mjs](../site/tests/data-catalog-test.mjs) |
