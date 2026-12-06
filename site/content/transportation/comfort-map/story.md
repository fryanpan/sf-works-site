---
title: "Few San Francisco Streets Feel Comfortable to Bike, and Many Corners Feel Hard to Cross"
summary: "We scored every block and corner in the city by the share of people who'd feel comfortable walking or riding a bike there. Riding falls short almost everywhere, and walking falls short at the crossings."
status: draft
---

We scored every block and corner in San Francisco by the share of people who'd feel comfortable walking or riding a bike there ([how we score them](/transportation/comfort-map/about/)). We call a place comfortable when at least three in four people would be.

<MapStory map="comfort">
<MapStep state={{"mode": "bike"}}>

At the morning peak, only {{ map.bike_ok_miles }} of the city's {{ map.bike_miles }} miles of street are comfortable to ride.

</MapStep>
<MapStep state={{"mode": "bike", "ctx": ["fac"], "camera": {"bounds": [[-122.452, 37.752], [-122.392, 37.792]]}}}>

Nearly all of those miles, {{ map.ok_separated_pct }}%, are separated lanes or paths. Painted lanes clear the bar on {{ map.painted_ok_pct }}% of their miles, and the {{ map.shared_miles }} miles where you share the lane with cars average {{ map.shared_mean_pct }}% comfortable. We score each kind of lane from SF residents' answers to [SFMTA's 2023 survey](https://www.sfmta.com/media/36093/download?inline).

</MapStep>
<MapStep state={{"camera": {"center": [-122.412, 37.777], "zoom": 14.6}}}>

Walking is the other way round. Every block scores at least {{ map.walk_block_min_pct }}% to walk along, but {{ map.walk_corners_hard }} of the {{ map.walk_corners }} corners we score have a crossing that isn't comfortable.

</MapStep>
<MapStep state={{"camera": {"center": [-122.47642, 37.75424], "zoom": 16.3}, "corner": [-122.47642, 37.75424]}}>

Corners with a traffic signal are the hardest: {{ map.signals_hard }} of {{ map.signals }} have a crossing that isn't comfortable. 19th Avenue has {{ map.hardest_signals_19th }} of the 10 hardest, like this one at Noriega.

</MapStep>
<MapStep state={{"t": "nt", "camera": {"center": [-122.412, 37.777], "zoom": 14.6}}}>

Late at night, when traffic is light, those corners fall from {{ map.walk_corners_hard }} to {{ map.walk_corners_hard_night }}, but comfortable miles to ride only go from {{ map.bike_ok_miles }} to {{ map.bike_ok_miles_night }}. So crossings get easier with less traffic, and riding takes a lane of your own. [Open the full map](/transportation/comfort-map/) to look up any block or corner.

</MapStep>
</MapStory>
