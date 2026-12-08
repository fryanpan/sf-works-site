---
title: "Few San Francisco Streets Feel Comfortable to Bike, and Many Corners Feel Hard to Cross"
summary: "We scored every block and corner in the city by the share of people who'd feel comfortable walking or riding a bike there. Riding falls short almost everywhere, and walking falls short at the crossings."
status: draft
---

We scored San Francisco's blocks and corners by the share of people who'd feel comfortable walking or riding a bike there ([how we score them](/transportation/comfort-map/about/)). We call a place comfortable when at least 70% of people would be. That's our own threshold, set against [SFMTA's 2023 survey](https://www.sfmta.com/media/36093/download?inline).

<MapStory map="comfort">
<MapStep state={{"mode": "walk"}}>

**Intro to Walking Comfort Map.** This is our map where each dot shows an estimate of what percent of pedestrians find the intersection comfortable, based on traffic volumes, speed, number of lanes and other factors.

</MapStep>
<MapStep state={{"mode": "walk", "d": 3}}>

**District 3.** Let’s focus on District 3.

</MapStep>
<MapStep state={{"mode": "walk", "d": 3, "ctx": ["hin"]}}>

**High Injury Network.** Intersections where many pedestrians feel unsafe largely overlap with the High Injury Network shown in green, as we can see here in District 3.

</MapStep>
<MapStep state={{"mode": "walk", "d": 3, "top": "traffic"}}>

**Traffic.** However, unlike injuries, which happen infrequently, walking stress only depend on traffic and street characteristics, so it’s easier to report frequently on comfort using live traffic counts. And easier to use in scenario planning.

</MapStep>
<MapStep state={{"mode": "bike", "lay": "streets"}}>

**Intro to Biking Comfort Map.** Switching from walking to biking, the first thing you might notice is that most of the city feels unsafe to bike in for most people. Also our estimates top out at about 80% comfortable — in surveys, roughly 20% of people won’t or can’t ride a bike regardless of how safe it is.

</MapStep>
<MapStep state={{"mode": "bike", "lay": "streets", "min": 70}}>

**All-Ages and Abilities.** If we only show routes where more than 70% of people might be comfortable biking, we’re left with a few car-free streets like JFK and physically separated bikeways.

</MapStep>
<MapStep state={{"mode": "bike", "lay": "streets", "min": 70, "streets": ["17th St"], "camera": {"bounds": [[-122.4126, 37.7634], [-122.3937, 37.766]]}}}>

**17th St.** 17th Street is one street where we’ve improved the bikeway with Quick Build separated bike lanes.

</MapStep>
<MapStep state={{"mode": "bike", "lay": "both", "t": "am", "streets": ["17th St"], "camera": {"bounds": [[-122.4126, 37.7634], [-122.3937, 37.766]]}}}>

**Intersections.** However, even when riding in the middle of each block feels comfortable, during rush hour, the intersections on 17th have enough through traffic and cross traffic to be uncomfortable for most.

</MapStep>
</MapStory>
