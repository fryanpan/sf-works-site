---
title: "Few San Francisco Streets Feel Comfortable to Bike, and Many Corners Feel Hard to Cross"
summary: "We scored every block and corner in the city by the share of people who'd feel comfortable walking or riding a bike there. Riding falls short almost everywhere, and walking falls short at the crossings."
status: draft
---

We scored San Francisco's blocks and corners by the share of people who'd feel comfortable walking or riding a bike there ([how we score them](/transportation/comfort-map/about/)). We call a place comfortable when at least 70% of people would be. That's our own threshold, set against [SFMTA's 2023 survey](https://www.sfmta.com/media/36093/download?inline).

<MapStory map="comfort">
<MapStep state={{"mode": "bike"}}>

At the morning peak, only {{ map.bike_ok_miles }} of the {{ map.bike_miles }} miles of San Francisco street you can ride on are comfortable.

</MapStep>
<MapStep state={{"mode": "bike", "ctx": ["fac"], "camera": {"bounds": [[-122.452, 37.752], [-122.392, 37.792]]}}}>

Most of those miles, {{ map.ok_separated_pct }}%, are paths or lanes separated from traffic, counting lanes behind plastic posts. Painted lanes are comfortable on only {{ map.painted_ok_pct }}% of their miles. We score each kind of lane from SF residents' answers to that survey.

</MapStep>
<MapStep state={{"camera": {"center": [-122.412, 37.777], "zoom": 14.6}}}>

Walking along the sidewalk is fine: on every block, at least {{ map.walk_block_min_pct }}% of people would be comfortable. Crossing is the problem: {{ map.walk_corners_hard }} of the {{ map.walk_corners }} corners we score have a crossing that isn't comfortable. Our walking scores come from Danish ratings and a US signal model and aren't calibrated to SF yet, which a survey of SF walkers would do.

</MapStep>
<MapStep state={{"camera": {"center": [-122.47642, 37.75424], "zoom": 16.3}, "corner": [-122.47642, 37.75424]}}>

Corners with a traffic signal score worst, since our signal model counts the lanes, traffic and speed you cross: {{ map.signals_hard }} of {{ map.signals }} have a crossing that isn't comfortable. Most of the 10 hardest are on 19th Avenue, like this one at Noriega.

</MapStep>
<MapStep state={{"t": "nt", "camera": {"center": [-122.412, 37.777], "zoom": 14.6}}}>

Late at night, when traffic is light, hard corners across the city fall from {{ map.walk_corners_hard }} to {{ map.walk_corners_hard_night }}, though {{ map.signals_hard_night }} of the {{ map.signals }} with a signal stay hard. [Open the full map](/transportation/comfort-map/) to look up any block or corner.

</MapStep>
</MapStory>
