---
title: "Where Muni Is Crowded and Where You Wait"
summary: "At weekday rush hour, crowded buses cover far more of Muni than long waits do, and the two mostly hit different streets. Here's where, from SFMTA's own live data."
status: draft
---

A trip on Muni is only as good as the wait at the stop and the ride once you're on. Here's where each one goes wrong at weekday rush hour.

<MapStory map="muni">
<MapStep state={{"metric": "crowd"}}>

At weekday rush hour, at least 1 in 4 buses was standing room only or fuller on **{{ map.crowdedPct }}%** of Muni's bus route miles. That's from SFMTA's live occupancy readings in [511 SF Bay's feed](https://511.org/open-data/transit), at [SFMTA's peak hours](https://www.sfmta.com/media/43785/download), 6 to 9 am and 4 to 7 pm.

</MapStep>
<MapStep state={{"metric": "crowd", "lines": ["38R Geary Rapid", "14R Mission Rapid", "5R Fulton Rapid", "9R San Bruno Rapid", "28R 19th Avenue Rapid", "8AX Bayshore A Express", "8BX Bayshore B Express"]}}>

The Rapid and Express lines run **{{ map.fastCrowdedPct }}%** of the crowded miles but only {{ map.fastMilesPct }}% of route miles. On the 38R Geary Rapid's most crowded stretch, {{ map.gearyPeak }}% of buses were standing room or fuller.

</MapStep>
<MapStep state={{"metric": "ewt"}}>

Long waits are rarer. Riders on frequent lines waited 2 or more minutes longer than the schedule promised on **{{ map.longWaitPct }}%** of route miles, by [London's excess wait method](https://foi.tfl.gov.uk/FOI-0143-2122/QSI%20Statistics%20Explained%20v2.0%2009.12.13.pdf) on [511's record of every arrival](https://511.org/open-data/transit).

</MapStep>
<MapStep state={{"metric": "ewt", "lines": ["29 Sunset"], "toward": "Bowley St & Lincoln Blvd"}}>

The wait grows along a line. On the 29 Sunset heading to the Presidio, the extra wait climbs from **{{ map.sunsetFrom }} minutes** near the start to **{{ map.sunsetTo }}** near the end. Over the past year, buses bunching up caused {{ map.bunchPct }}% of the extra wait on frequent lines, and buses that never came {{ map.missingPct }}% ([Muni dashboard](/transportation/muni/#wait)).

</MapStep>
<MapStep state={{"metric": "split"}}>

Crowding and long waits mostly hit different streets: only **{{ map.bothMiles }}** of the {{ map.crowdedMiles }} crowded miles also had a long wait. So we think they need different fixes, more room on the crowded Rapids and Expresses, and buses kept evenly spaced on the long lines where they bunch.

</MapStep>
<MapStep state={{"metric": "crowd"}}>

Want every line, waits by hour of day and bus speeds? [Open the full Muni dashboard](/transportation/muni/).

</MapStep>
</MapStory>

<p><small>A route mile counts each line and direction on its own, so Geary counts for the 38 and the 38R, both ways. Crowding covers buses only, since light rail and cable cars don't report it. <a href="/transportation/muni/about/">How we measure</a>.</small></p>
