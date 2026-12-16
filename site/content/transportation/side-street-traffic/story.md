---
title: "More Than 1,000 San Francisco Side Street Blocks Carry Rush Hour Traffic"
summary: "Over a thousand residential blocks carry more than 2 cars a minute at rush hour. Crash reports and speed hump requests each pick out fewer than 1 in 5 of them."
status: draft
---

Here's what our [Rush Hour Traffic map](/transportation/side-street-traffic/) shows about San Francisco's residential streets.

<MapStory map="traffic">
<MapStep state={{"view": "counted", "sources": "counts"}}>

This map shows estimated traffic counts at rush hour.

First, we started with actual historical counts: [SFMTA's wire counter data](https://www.sfmta.com/TrafficCounts) from 2014 to 2023, its [2023 Slow Streets evaluation](https://www.sfmta.com/media/35298/download?inline), and residents’ [Telraam counters](https://telraam.net) from the past year.

</MapStep>
<MapStep state={{"view": "counted", "sources": "champ"}}>

Next, for streets without actual data, we used a traffic estimate from SFCTA’s [SF-CHAMP traffic model](https://www.sfcta.org/tools-data/tools/sf-champ)

</MapStep>
<MapStep state={{"focus": "busy"}}>

**{{ map.residential_over }} of the {{ map.residential_with_figure }} residential blocks we have a figure for carry more than 2 cars a minute at rush hour.** That's {{ map.residential_over_miles }} miles of side streets, in the busier of the weekday morning (6 to 9 am) and evening (3:30 to 6:30 pm) peaks. Each figure is an [SFMTA](https://www.sfmta.com/TrafficCounts) or [Telraam](https://telraam.net) volunteer count, a count further along the same street, or SFCTA's citywide travel model (SF-CHAMP), and {{ map.residential_no_figure }} residential blocks have no figure yet.

</MapStep>
<MapStep state={{"focus": "busy4", "street": "Laguna St", "camera": {"center": [-122.4300, 37.7855], "zoom": 13.7}}}>

**On {{ map.residential_over_4 }} of them it's over 4 cars a minute.** Laguna St is busy for {{ map.over_on_laguna_st }} blocks, {{ map.champ_on_laguna_st }} of them on SF-CHAMP's figures.

</MapStep>
<MapStep state={{"focus": "busy", "mark": "hurt"}}>

**{{ map.residential_over_with_injury }} busy blocks ({{ map.residential_over_injury_pct }}%) had someone hurt mid-block since 2021** in [police crash reports](https://data.sfgov.org/d/nwes-mmgh), against {{ map.residential_under_injury_pct }}% of quieter blocks. The reports put {{ map.injuries_corner_pct }}% of injuries at a corner, so a crash map points at corners, not the blocks between them.

</MapStep>
<MapStep state={{"focus": "busy", "mark": "request"}}>

**{{ map.residential_over_with_request }} busy blocks ({{ map.residential_over_request_pct }}%) are on [SFMTA's list](https://data.sfgov.org/d/abhw-ffzx) of resident traffic calming applications**, {{ map.residential_over_request_status_built }} of them already built, against {{ map.residential_under_request_pct }}% of quieter blocks. A block gets on that list only when its residents apply, and SFMTA doesn't publish the applications it turns down.

</MapStep>
<MapStep state={{"focus": "busy"}}>

**Crash reports and resident applications each find fewer than 1 in 5 busy blocks, so traffic belongs beside them when we pick areas to calm.**

[Open the full map](/transportation/side-street-traffic/) to find your block, see every counted street, or tap a block for its figures.

</MapStep>
</MapStory>
