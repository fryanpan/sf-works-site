---
title: "Where Muni Riders Stand and Where You Wait Longest"
summary: "At weekday rush hour, standing-room buses and long waits mostly fall on different stretches of Muni. Here's where, from SFMTA's own live data."
status: draft
---

Here's where Muni riders stand at weekday rush hour, and where they wait longest.

<MapStory map="muni">
<MapStep state={{"metric": "crowd"}}>

At weekday rush hour, a quarter or more of bus readings showed standing room only or fuller on **{{ map.crowdedPct }}%** of route miles on the {{ map.busLines }} bus lines we map. A route mile counts each line and direction on its own, so Geary counts for the 38 and the 38R, both ways. The readings are SFMTA's live occupancy in [511 SF Bay's feed](https://511.org/open-data/transit), at [SFMTA's peak hours](https://www.sfmta.com/media/43785/download), 6 to 9 am and 4 to 7 pm.

</MapStep>
<MapStep state={{"metric": "crowd", "lines": ["38R Geary Rapid", "14R Mission Rapid", "5R Fulton Rapid", "9R San Bruno Rapid", "28R 19th Avenue Rapid", "8AX Bayshore A Express", "8BX Bayshore B Express", "15 Bayview Hunters Point Express"]}}>

The Rapid and Express lines make up **{{ map.fastCrowdedPct }}%** of the standing-room miles but only {{ map.fastMilesPct }}% of route miles.

</MapStep>
<MapStep state={{"metric": "crowd", "lines": ["38R Geary Rapid"]}}>

On the 38R Geary Rapid's fullest stretch, **{{ map.gearyPeak }}%** of readings showed standing room only or fuller.

</MapStep>
<MapStep state={{"metric": "ewt"}}>

On **{{ map.longWaitPct }}%** of route miles, riders waited 2 or more minutes longer on average than the schedule would give, by [London's excess wait method](https://foi.tfl.gov.uk/FOI-0143-2122/QSI%20Statistics%20Explained%20v2.0%2009.12.13.pdf) on [511's record of every arrival](https://511.org/open-data/transit). That covers every line but SFMTA's Connector and Owl lines, which SFMTA judges by on time instead.

</MapStep>
<MapStep state={{"metric": "ewt", "lines": ["29 Sunset"], "toward": "Bowley St & Lincoln Blvd"}}>

On the 29 Sunset heading to the Presidio, the extra wait climbs from **{{ map.sunsetFrom }} minutes** near the start to **{{ map.sunsetTo }} minutes** near the end, past the 2 minute line.

</MapStep>
<MapStep state={{"metric": "split"}}>

Standing room and the longest waits rarely land on the same stretch. Of the {{ map.longWaitBusMiles }} bus route miles with 2 or more minutes of extra wait, only **{{ map.bothMiles }}** also had standing room.

</MapStep>
<MapStep state={{"metric": "crowd"}}>

Want every line, waits by hour of day and bus speeds? [Open the full Muni dashboard](/transportation/muni/), or read [how we measure](/transportation/muni/about/).

</MapStep>
</MapStory>
