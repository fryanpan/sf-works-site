---
title: "Rush Hour Traffic Fills San Francisco's Side Streets"
summary: "Over a thousand residential blocks carry more than 2 cars a minute at rush hour, and neither the crash data nor the speed hump requests point the city at most of them."
status: draft
---

Here's what our [Rush-Hour Traffic map](/transportation/side-street-traffic/) shows about the residential streets we live on.

<MapStory map="traffic">
<MapStep state={{"focus": "busy"}}>

**{{ map.residential_over }} residential blocks carry more than 2 cars a minute at rush hour.** That's {{ map.residential_over_miles }} miles of side streets, out of the {{ map.residential_with_figure }} residential blocks with a traffic figure from [SFMTA's counts](https://www.sfmta.com/TrafficCounts) or the city's travel model scaled to them.

</MapStep>
<MapStep state={{"focus": "busy", "street": "Laguna St", "camera": {"center": [-122.4300, 37.7855], "zoom": 13.7}}}>

**On {{ map.residential_over_4 }} of them it's over 4 a minute, a car every 15 seconds.** Laguna St is busy on {{ map.over_on_laguna_st }} blocks, more than any other side street, and Webster, Buchanan and Scott run busy beside it.

</MapStep>
<MapStep state={{"focus": "busy", "street": "25th St", "camera": {"center": [-122.4110, 37.7510], "zoom": 13.4}}}>

**It's the evening rush.** {{ map.residential_over_pm }} blocks pass 2 a minute between 3:30 and 6:30 pm, against {{ map.residential_over_am }} between 6 and 9 am. In Noe Valley and the Mission, 25th St is busy on {{ map.over_on_25th_st }} blocks.

</MapStep>
<MapStep state={{"focus": "busy", "injuries": true}}>

**Crash data misses most of them.** {{ map.residential_over_with_injury }} of the {{ map.residential_over }} busy blocks had someone hurt mid-block since 2021, from [police crash reports](https://data.sfgov.org/d/nwes-mmgh). A map of where people were hurt doesn't show the rest.

</MapStep>
<MapStep state={{"focus": "busy", "requests": true}}>

**Speed hump requests don't find them either.** {{ map.residential_over_with_request }} busy blocks have a resident's request in [SFMTA's list](https://data.sfgov.org/d/abhw-ffzx). Among counted blocks, {{ map.counted_busy_request_pct }}% of the {{ map.residential_by_source_request_rate_measured_over_1 }} busy ones have one and {{ map.counted_quiet_request_pct }}% of the {{ map.residential_by_source_request_rate_measured_under_1 }} quieter ones, about the same.

</MapStep>
<MapStep state={{"focus": "busy"}}>

**So we'd pick the blocks to calm from the traffic itself.** The busy blocks are on this map today, without waiting for a crash or an application.

[Open the full map](/transportation/side-street-traffic/) to find your block, see every counted street, or tap a block for its figures.

</MapStep>
</MapStory>
