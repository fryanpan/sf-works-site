# Guide to Part 1

[Part 1 of the white paper](https://sf-works.org/transportation/safer-streets-whitepaper/part-1/) says San Francisco should set safety goals that match what people want. This page lists the scripts, data and tests behind each section. The words are in [`part-1/`](../site/content/transportation/safer-streets-whitepaper/part-1), and the maps share the code in [`site/src/`](../site/src).

- To rerun a step, see [Rerunning the data](rerun.md).
- For every data file and where it comes from, see the [data catalog](../datapackage.json). For each dataset's terms, see [Data sources and licenses](data-licenses.md).
- Some numbers are typed into a page instead of computed. They're marked **typed** below.

## Sections

| Section | Page | Tool | Code |
| --- | --- | --- | --- |
| 1.1 What people want | [surveys.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/surveys.mdx) | [Survey charts](https://sf-works.org/transportation/what-people-want/) | [Surveys](#surveys) |
| 1.2 Costs | [costs.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/costs.mdx), [economic-costs.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/economic-costs.mdx) | Charts on the page | [Costs](#costs) |
| 1.3 Data-driven approach | [data-driven-approach.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/data-driven-approach.mdx) | None | [The daily refresh](../pipeline/README.md) |
| 1.4 Comfort | [comfort.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/comfort.mdx), [comfort-score.mdx](../site/content/transportation/safer-streets-whitepaper/part-1/comfort-score.mdx) | [Comfort map](https://sf-works.org/transportation/comfort-map/), [How Residents Travel](https://sf-works.org/transportation/how-residents-travel/) | [Comfort](#comfort) |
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
| What people want against what the city works on | [surveys_focus.py](../analysis/whitepaper-figures/surveys_focus.py) counts people in collisions, hurt, severely injured and killed, into [surveys-focus.json](../out/whitepaper-figures/surveys-focus.json) |
| Tests | [survey-tree-test.mjs](../site/tests/survey-tree-test.mjs), [test_city_survey_night.py](../tools/travel/tests/test_city_survey_night.py), [whitepaper-figures-test.mjs](../site/tests/whitepaper-figures-test.mjs), and [survey-width-browser-test.mjs](../site/tests/survey-width-browser-test.mjs) for layout |

## Costs

| What | Where |
| --- | --- |
| Crashes, driving and health | [economic_costs.py](../analysis/economic-costs/economic_costs.py) |
| Data | [inputs.json](../analysis/economic-costs/inputs.json), with a source for each number |
| Tests | [test_economic_costs.py](../analysis/economic-costs/tests/test_economic_costs.py) |

The figures on the pages are **typed**. The test checks what the script computes, but doesn't read the pages.

## Comfort

How many people would feel comfortable biking each block, and a walking grade from A to F for each corner.

| What | Where |
| --- | --- |
| Biking score | [comfort.py](../lib/comfort.py) |
| Walking grades | [walk_comfort.py](../lib/walk_comfort.py), [signal_comfort.py](../lib/signal_comfort.py) |
| Traffic on each block | [hin-cut-through.py](../tools/street-safety/hin-cut-through.py), [block-volume-model.py](../tools/street-safety/block-volume-model.py) |
| Street details | [walk-inputs.py](../tools/travel/walk-inputs.py), [crossing-markings.py](../tools/travel/crossing-markings.py), [calm-inputs.py](../analysis/crash-profiles/calm-inputs.py) |
| Builds the map | [comfort-map.py](../tools/travel/comfort-map.py) |
| How Residents Travel | [residents-travel.py](../tools/travel/residents-travel.py), [neighborhood-travel.py](../tools/travel/neighborhood-travel.py) |
| Drawing of the four levels of traffic stress | [traffic-stress-levels.svg](../site/content/transportation/safer-streets-whitepaper/images/traffic-stress-levels.svg), drawn by hand |
| Data the pages load | [comfort-map/](../site/data/comfort-map), [residents-travel.json](../site/data/residents-travel.json), [neighborhood-travel.json](../site/data/neighborhood-travel.json) |
| Corners by walking grade | [corners_by_grade.py](../analysis/whitepaper-figures/corners_by_grade.py), from the comfort map's data, into [corners-by-grade.json](../out/whitepaper-figures/corners-by-grade.json) |
| Tests | [whitepaper-figures-test.mjs](../site/tests/whitepaper-figures-test.mjs), [test_walk_comfort.py](../lib/tests/test_walk_comfort.py), [test_signal_comfort.py](../lib/tests/test_signal_comfort.py), [test_comfort.py](../lib/tests/test_comfort.py), [test_comfort_bike_cap.py](../tools/travel/tests/test_comfort_bike_cap.py), [comfort-map-data-test.mjs](../site/tests/comfort-map-data-test.mjs), [residents-walk-count-test.mjs](../site/tests/residents-walk-count-test.mjs) |

## Transit

Who rides crowded buses, and how long they wait past the timetable.

| What | Where |
| --- | --- |
| Crowding on each line | [crowding_levels.py](../tools/muni/muni-ewt/crowding_levels.py), then [muni_peak_data.py](../tools/muni/muni-ewt/muni_peak_data.py) |
| Waits | [ewt_month.py](../tools/muni/muni-ewt/ewt_month.py), one month of 511's records at a time. It has no test of its own; [Rerunning the data](rerun.md) shows how to compare your run with our published waits |
| Crowded commutes and school trips | [crowded-commutes.py](../tools/muni/crowded-commutes.py) |
| Data the pages load | [muni-crowded-commutes.json](../site/data/muni-crowded-commutes.json), [muni-peak.json](../site/data/muni-peak.json) |
| Tests | [test_crowded_commutes.py](../tools/muni/tests/test_crowded_commutes.py), [test_crowding_levels.py](../tools/muni/tests/test_crowding_levels.py), [muni-crowded-trips-test.mjs](../site/tests/muni-crowded-trips-test.mjs), [muni-crowded-school-trips-test.mjs](../site/tests/muni-crowded-school-trips-test.mjs) |

## Convenience

For each kind of trip, how many people could go without a car on a route that feels safe and doesn't take much longer than driving.

| What | Where |
| --- | --- |
| Times every trip | [convenience-map.py](../tools/travel/convenience-map.py), with [r5_fast.py](../lib/r5_fast.py) for transit |
| Adds Muni's real waits and crowding | [muni-actual-waits.py](../tools/travel/muni-actual-waits.py) |
| Car speeds | [champ_speeds.py](../lib/champ_speeds.py) |
| Runs all the steps | [convenience-map-rerun.py](../tools/travel/convenience-map-rerun.py) |
| Data the pages load | [convenience-map/](../site/data/convenience-map). Each block's routes are in a [release file](https://github.com/fryanpan/sf-works-site/releases), which the build downloads |
| Libraries with their own lot | [library-parking.csv](../data/convenience-map/library-parking.csv) |
| Share for whom a trip is competitive, by scenario | [convenience_curve.py](../analysis/whitepaper-figures/convenience_curve.py), from the map's own curve, into [convenience-curve.json](../out/whitepaper-figures/convenience-curve.json) |
| Tests | [test_convenience_map.py](../tools/travel/tests/test_convenience_map.py), [test_long_routes_count.py](../tools/travel/tests/test_long_routes_count.py), [test_library_parking.py](../tools/travel/tests/test_library_parking.py), [whitepaper-figures-test.mjs](../site/tests/whitepaper-figures-test.mjs), [convenience-map-test.mjs](../site/tests/convenience-map-test.mjs), [convenience-story-figures-test.mjs](../site/tests/convenience-story-figures-test.mjs) |

## Through traffic

| What | Where |
| --- | --- |
| Rush-hour cars on each block | [hin-cut-through.py](../tools/street-safety/hin-cut-through.py) |
| Builds the map | [side-street-traffic.py](../tools/street-safety/side-street-traffic.py) |
| Share of cars just passing through | [through-traffic.py](../tools/street-safety/through-traffic.py) |
| Its raw inputs | [through-traffic-fetch-mtc.py](../tools/street-safety/through-traffic-fetch-mtc.py), [through-traffic-fetch-lodes.py](../tools/street-safety/through-traffic-fetch-lodes.py) and [through-traffic-fetch-champ.py](../tools/street-safety/through-traffic-fetch-champ.py) download them and check each against [inputs-manifest.json](../data/extract/through-traffic/inputs-manifest.json) |
| Data the page loads | [side-street-traffic/](../site/data/side-street-traffic) |
| Tests | [side-street-traffic-test.mjs](../site/tests/side-street-traffic-test.mjs), [traffic-story-test.mjs](../site/tests/traffic-story-test.mjs), [test_through_traffic_inputs.py](../tools/street-safety/tests/test_through_traffic_inputs.py) |

## Injuries

| What | Where |
| --- | --- |
| Reads the crash records | [street-safety-crashes.py](../tools/street-safety/street-safety-crashes.py) |
| Builds the map | [street-safety-map.py](../tools/street-safety/street-safety-map.py), with [hin-people-map.py](../tools/street-safety/hin-people-map.py) |
| Builds each crash's card | [street-safety-cards.py](../tools/street-safety/street-safety-cards.py) |
| Data the page loads | [street-safety/](../site/data/street-safety) |
| Tests | [safety-map-test.mjs](../site/tests/safety-map-test.mjs), [injury-view-test.mjs](../site/tests/injury-view-test.mjs) |

The counts in the page's words are **typed**. The map's counts update daily.

## All sections

| What | Test |
| --- | --- |
| Each map credits its data | [map-credits-test.mjs](../site/tests/map-credits-test.mjs) |
| The data catalog lists every file | [data-catalog-test.mjs](../site/tests/data-catalog-test.mjs) |
