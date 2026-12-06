---
title: "Who's Free to Choose"
summary: "Most San Franciscans can skip the car for a trip to the shops. Only about half can for the commute, and the people who already own a car need a trip that's about as fast as driving."
status: draft
---

We timed a trip from every block in San Francisco to work, school, errands, parks and train stations, by car and by walking, biking or Muni on routes most people find comfortable. We count someone as free to choose not to drive when that comfortable trip takes no more than 1.5 times as long as driving and parking (2 times for high school). The [About page](/transportation/convenience-map/about/) has the method.

<MapStory map="convenience">
<MapStep state={{"kind": "work"}}>

**The commute is where we fall short.** Only {{ map.work_n }} of our {{ map.work_of }} commuters ({{ map.work_pc }}%) have a comfortable walk, bike or Muni trip to work within 1.5 times the drive.

</MapStep>
<MapStep state={{"kind": "commercial"}}>

Short trips are another story. {{ map.commercial_n }} residents ({{ map.commercial_pc }}%) can reach a shopping street that way and {{ map.park_pc }}% a park, so the gap is in longer trips like work, big supermarkets ({{ map.major_pc }}%) and Caltrain ({{ map.caltrain_pc }}%).

</MapStep>
<MapStep state={{"kind": "work", "modes": "muni"}}>

Muni on its own gets {{ map.work_muni_n }} commuters ({{ map.work_muni_pc }}%) to work in time.

</MapStep>
<MapStep state={{"kind": "work", "modes": "bike"}}>

A bike on its own gets about as many, {{ map.work_bike_n }} ({{ map.work_bike_pc }}%), but they're different people. Together the two reach {{ map.work_munibike_pc }}%, nearly the sum, so better Muni and better bike routes each free commuters the other can't.

</MapStep>
<MapStep state={{"kind": "work", "district": 4}}>

Where you live matters. In District 4, the Sunset, {{ map.work_d4_pc }}% of commuters are free to not drive, against {{ map.work_d3_pc }}% in District 3 in the northeast.

</MapStep>
<MapStep state={{"kind": "work", "car": true}}>

People who already have a car set a higher bar: it takes a trip about as fast as driving (1.1 times) to shift them. If every commuter had a car at home, only {{ map.work_car_n }} ({{ map.work_car_pc }}%) would have a trip that fast, so a fix has to make trips faster, not just possible.

</MapStep>
<MapStep state={{"kind": "work"}}>

That's the commute and 20 other trips, block by block. [Open the full map](/transportation/convenience-map/) to pick a trip, a district or your own block.

</MapStep>
</MapStory>
