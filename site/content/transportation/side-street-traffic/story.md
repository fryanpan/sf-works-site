---
title: "Rush Hour Traffic Fills San Francisco's Side Streets"
summary: "Over a thousand residential blocks carry more than 2 cars a minute at rush hour. Few of them show up in mid-block crash reports or speed hump requests."
status: draft
---

Here's what our [Rush-Hour Traffic map](/transportation/side-street-traffic/) shows about the residential streets we live on.

<MapStory map="traffic">
<MapStep state={{"focus": "busy"}}>

**{{ map.residential_over }} residential blocks carry more than 2 cars a minute at rush hour.** That's {{ map.residential_over_miles }} miles of side streets. A block's figure is counted by [SFMTA](https://www.sfmta.com/TrafficCounts) or a resident's [Telraam](https://telraam.net) counter, modelled from SFCTA's SF-CHAMP travel model, or carried along the street from a count.

</MapStep>
<MapStep state={{"focus": "busy", "street": "Laguna St", "camera": {"center": [-122.4300, 37.7855], "zoom": 13.7}}}>

**On {{ map.residential_over_4 }} of them it's over 4 cars a minute.** Laguna St is busy for {{ map.over_on_laguna_st }} blocks, most of them on SF-CHAMP's figures.

</MapStep>
<MapStep state={{"focus": "busy", "mark": "hurt"}}>

**Only {{ map.residential_over_with_injury }} busy blocks had someone hurt mid-block since 2021**, in [police crash reports](https://data.sfgov.org/d/nwes-mmgh). Most reports are placed at an intersection, so a crash map points at corners, not the blocks between them.

</MapStep>
<MapStep state={{"focus": "busy", "mark": "request"}}>

**{{ map.residential_over_with_request }} busy blocks have a speed hump request** in [SFMTA's list](https://data.sfgov.org/d/abhw-ffzx). A block gets on that list only when its residents apply.

</MapStep>
<MapStep state={{"focus": "busy"}}>

**So we'd pick the blocks to calm from the traffic itself.** The busy blocks are on this map today, without waiting for a crash or an application.

[Open the full map](/transportation/side-street-traffic/) to find your block, see every counted street, or tap a block for its figures.

</MapStep>
</MapStory>
