---
title: "Who's Free to Choose"
summary: "Most San Franciscans can skip the car for a trip to the shops. Only about half can for the commute, and that depends a lot on where they live."
status: published
draft: true
---

**Only {{ map.work_n }} of our {{ map.work_of }} commuters ({{ map.work_pc }}%) are free to choose not to drive to work.** We count someone as [free to choose](/transportation/convenience-map/about/) when a comfortable walk, bike or Muni trip takes no more than 1.5 times as long as driving and parking.

<MapStory map="convenience">
<MapStep state={{"kind": "commercial"}}>

Short trips are a different story. {{ map.commercial_n }} residents ({{ map.commercial_pc }}%) are free to choose for a trip to shops and services.

</MapStep>
<MapStep state={{"kind": "major"}}>

A major grocery store is farther away for most of us, and only {{ map.major_n }} residents ({{ map.major_pc }}%) can get there without the car in time.

</MapStep>
<MapStep state={{"kind": "work", "district": 4}}>

For the commute, where you live matters. In District 4, the Sunset, {{ map.work_d4_n }} of {{ map.work_d4_of }} commuters ({{ map.work_d4_pc }}%) are free to choose.

</MapStep>
<MapStep state={{"kind": "work", "district": 3}}>

In District 3 in the northeast, it's {{ map.work_d3_n }} of {{ map.work_d3_of }} ({{ map.work_d3_pc }}%).

</MapStep>
<MapStep state={{"kind": "work", "modes": "muni"}}>

Across the city, Muni on its own gets {{ map.work_muni_n }} commuters ({{ map.work_muni_pc }}%) to work in time.

</MapStep>
<MapStep state={{"kind": "work", "modes": "bike"}}>

A bike on its own gets about as many, {{ map.work_bike_n }} ({{ map.work_bike_pc }}%).

</MapStep>
<MapStep state={{"kind": "work", "modes": "muni,bike"}}>

With both, {{ map.work_munibike_n }} ({{ map.work_munibike_pc }}%) can, a little more than the two added up.

</MapStep>
<MapStep state={{"kind": "work"}}>

That's the commute and 20 other trips, block by block. [Open the full map](/transportation/convenience-map/) to pick a trip, a district or your own block.

</MapStep>
</MapStory>
