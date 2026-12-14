# Convenience map: requirements

The convenience map ("Estimated Residents with Competitive Alternatives to Driving") shows, for each trip type and each populated census block, whether residents have a comfortable walk, bike ride or Muni trip that is competitive with driving. The builder is [`convenience-map.py`](convenience-map.py), the page logic is [`convenience-map-core.js`](convenience-map-core.js), and the pages are [`convenience-map.html`](convenience-map.html) and [`convenience-overview.html`](convenience-overview.html).

Each requirement below quotes Bryan's ruling with its date. "Test" names the automated check: `py` is [`tests/test_convenience_map.py`](tests/test_convenience_map.py), which reads the builder and `out/convenience-map/map.json`, and `js` is [`../../site/tests/convenience-map-test.mjs`](../../site/tests/convenience-map-test.mjs), which runs the page logic over the site's data. Both run in CI. A requirement marked "review" is checked by eye.

## What is measured

**R1. Trip types.** Work; elementary, middle and high school; any grocery and major grocery; pharmacy; doctor or clinic; shops and services; post office; laundromat; hardware store; restaurant; pizza; coffee shop; all parks; large parks; Golden Gate Park; library; BART; Caltrain.
- 2026-12-02: "Can you separate access to a major grocery store (no parking time) vs any grocery store." "Can you add nearest BART and nearest Caltrain. And also pharmacy and doctor/clinic?" "Let's group parks into all parks. Parks > 15 acres (e.g. Dolores), Parks > 50 acres (e.g. Glen Canyon, Stern Grove)." "please also add Golden Gate Park as a special special park." On the errand types: "Great, can we make "Restaurant", "Pizza", and "Coffee Shop" categories?", "Yeah, let's add hardware store", "Sure, let's include post office".
- 2026-12-03, on the overview: "sorting the trips by frequency ... And reducing the list by a lot". The overview shows twelve trip types, most frequent first, and the full map keeps every trip type.
- Test: `py` Params.test_trip_types.

**R2. Work uses where each block's commuters actually go.** A block's work trips are its block group's commutes (LEHD LODES 2023), each destination weighted by its commuters, including jobs outside SF. A block is shaded by the share of those commuters whose own commute is competitive, and the citywide figure is commuters over commuters.
- 2026-12-02: "How do you handle the work destination for each location? People go different places for work." Then: "We should cover jobs elsewhere too. Consider the bike to public transit route (and bike on other end) for commuters elsewhere."
- 2026-12-04: "Work looks broken? I thought work was taking into account distribution of work trips from each location?"
- Test: `py` Spread.test_share_is_flow_weighted, MapData.test_work_share_matches_its_subsets, MapData.test_citywide_work_is_commuter_weighted, Routes.test_work_share_from_commutes (local only); `js` R2.

**R3. High school uses the schools each zip's students attend, and counts students.** Each block's trips are its zip's SFUSD 9-12 students by school (2025-26). A block is shaded by the share of its students whose trip is competitive, and the citywide or district figure is students over students. Elementary and middle school go to the nearest SFUSD school.
- 2026-12-02: "Yeah, high school is like work, people go all over. For elementary, more people go to the local school." Then: "Count students instead of blocks and use the same 1.5x threshold. And have. away to summarize that per block and over the whole city or district."
- Test: `py` MapData.test_high_school_counts_students, SchoolSet (walk, bike and car go to the same 72 elementary and 21 middle schools); `js` R3.

**R4. Some trips go to the third-nearest place.** Doctor or clinic, major grocery, restaurant, pizza and coffee shop use the third-nearest place; every other single-place trip uses the nearest.
- 2026-12-02: "In other people's research, check how they search for this -- like is it just the closest doctor? Or closest couple of doctors and clinics? People don't always go to the closest doctor." On the food types and the third-nearest rule: "Sounds good".
- Test: `py` Params.test_third_nearest.

**R5. The car pays for parking, except at a school drop-off.** Car time adds MTC's parking and walking time for the zone at each end. School trips add the walk to the car at home but nothing at the school. Major grocery trips park like any other trip.
- 2026-12-02: "For school trips, usually there's a drop off zone that doesn't require finding parking so cut out parking". "Are your parking assumptions actually realistic? Do we have data on how hard it is to find parking at any given point in the city at a particular time?"
- 2026-12-03: "you do need to park at a major grocery store and it easily takes a few minutes to walk into the store and back out ... So can we add back in standard parking time for grocery store".
- Test: `py` Params.test_parking.

## What counts as competitive

**R6. The driving choices are three centres of one smooth curve: Typical, Easy Car Access and Expensive Paid Parking, and high school is centred at 2x.** Each trip counts by a smooth curve on its time ratio r, the quickest walk, bike or Muni time over the drive's: 1 / (1 + (r / centre)^1.735), so half of people count at the centre and the share falls smoothly either side, with no jump. The centres are 1.5x for Typical, 1.1x for Easy Car Access and 2.4x for Expensive Paid Parking; high school is centred at 2x under every choice. The slope, 1.735 per log ratio, is the one the centred-curve test used (sf-works repo scratch/runs/qa-curves/curve_3.py), fitted to our ActivitySim run of MTC Travel Model One. No mode constant, parking cost or household car ownership enters, so the map measures who has a competitive option, not how people travel today. The choices keep the keys of the cuts they replaced (1.5, 1.1, 2.4; 2 for high school).
- 2026-12-13, answering "Convenience map: measure who has an option, or how people will travel?": "Smooth 1.5x curve". By voice, just before: "Right we want a model that responds to changes in the street. And not just builds in assumptions about what can't be changed. So it sounds like MTC is not quite the right thing for biking?"
- 2026-12-04: "for elementary, 2x is not right. Since most parents won't let elementary school students go independently. And so 2x would be super annoying for parents that walk both ways (or that need to go on to commute by car). For high school 2x might be good." On middle school: "parents probably still don't let their kids go alone mostly". Then, to the proposal of 1.5x for elementary and middle school and 2x for high school: "Sounds good, let's keep it at 1.5x for elementary and 2x for high school".
- Test: `py` Params.test_cuts, Params.test_curve_settings_are_only_slope_and_centres, Tiers; `js` R6, site/tests/convenience-curve-test.mjs.

**R7. There is no control to change the cutoff.** Old links that carry a cutoff open on the cutoffs in R6.
- 2026-12-04: "Never asked for an advanced cutoff option that works like this. Remove this."
- Test: `js` R7.

**R8. The driving selector.** Headed "What Is Competitive?", with three choices named plainly, with no multiplier: "Expensive Paid Parking", "Typical" (the default) and "Easy Car Access". The choice moves every trip but high school to its centre (R6), elementary and middle school included. High school stays centred at 2x. A link's `car=1`, from when this was an on/off switch, opens Easy Car Access; `car=2.4` opens Expensive Paid Parking.
- 2026-12-13: "Plain + 1-hr parking", the option reading "option labels drop the ratios: Typical, Easy Car Access, Expensive Paid Parking". Paid parking is now only the 2.4x centre ("Smooth 1.5x curve", R6).
- 2026-12-13: the heading "What Is Competitive?"; "For the labels, show "Typical (1.5x as long as driving)""; the third named "Easy Car Access (1.1x)".
- 2026-12-10: "Can we add a 2.2x threshold on the other side and change the selector to "Expensive paid parking (2.2x)" "Typical (1.5x)" "Easy Access to Car (1.1x)"". Moved to 2.4x the same day, where our run of MTC's model crosses 50% not driving for work trips to priced parking (2.44x).
- 2026-12-03: "add a slider that says whether family already owns a car? If so, make all of the places that have a 1.5x multiplier 1.1x".
- Test: `py` Params.test_cuts; `js` R8.

**R9. A ride counts by the share of people comfortable on its route; walks count by time.** For each comfort level from 10% to 90% in steps of 10, the fastest ride uses only blocks at that level or higher, and that route stands for the 10% of people whose bar sits there. A block's figure for a trip type is its residents times the share of them whose own route is competitive (each slice of people by comfort has `p_noncar`, the curve's share free to not drive, over the routes it is comfortable on). The map draws and times the 70% level's route. Walks, and a Muni trip's walks to and from the stops, count by their minutes alone, with no comfort level (Bryan, 2026-12-08); corners add wait time only (lib/corner_waits.py).
- 2026-12-02: "Uh, how are we coloring the commute bubbles? We should only be counting routes that are both safe and comfortable enough for most people."
- 2026-12-03, on the 70% threshold: "a bit more lenient and accepts streets with hit posts as 'separated'".
- 2026-12-04: "for bikers that are in the top 20% most comfortable, would be fine going on routes that only 20% of people feel safe on. And so on."
- 2026-12-04: the competitive test sits behind one function, `p_competitive`.
- 2026-12-13: it is a curve, one per driving choice: "I feel like the map is both too optimistic and too pessimistic and so is unrealistic. Like for Muni, one block over it goes from 0% to 100%. ... we can have Typical be one curve, Paid parking be a different one and car owner be a third curve." Then "Smooth 1.5x curve" (R6): a ride counts by its route's comfort share once, times the curve, which carries no comfort of its own. Tested in tools/travel/tests/test_convenience_map.py and site/tests/convenience-curve-test.mjs.
- Test: `py` Params.test_comfort_and_speeds, Tiers, MapData.test_headline_is_residents_times_share, MapData.test_shares_are_whole_tiers; `js` R9.

**R10. Speeds and limits.** Walking at 230 feet a minute (Google's pace on the same trips), riding at 10 mph, and any trip over 60 minutes counts as no trip. A bike crossing a signal isn't stopped by it. The car takes the quickest route on OpenStreetMap's streets with their one-way streets kept, each street at SFCTA's SF-CHAMP congested speed for the period (Bryan, 2026-12-05: "Borrow speeds please"). Car and bike times are fit to Google Routes on general trips (QA test A8), which stays a check, not an input: the car is a fixed start plus a fitted multiple of SF-CHAMP's minutes, and every ride adds a fixed minute or so for getting on and off the bike.
- 2026-12-03: "Let signals pass".
- Test: `py` Params.test_comfort_and_speeds, Params.test_calibration, Params.test_bike_start.

**R11. Muni is timed as a Muni trip.** A Muni trip rides Muni at least once, even where walking is faster. Its last ride stays on to the stop where that bus gets the rider there soonest, never off early and walking.
- 2026-12-02: "for muni show me the trip time including walking even if walking is better".
- 2026-12-06: "Why is it that this census block 0258001000 takes 28 minutes to get to BART and two blocks to the west it takes 46?"
- Test: review; the last ride, [`tests/test_muni_stay_on.py`](tests/test_muni_stay_on.py).

## The mode boxes

**R27. Muni waits as long as riders actually wait, and a crowded bus counts longer.** Each boarding adds its line's measured excess wait in that hour (TfL's method, from SFMTA's vehicle positions over the latest twelve months). Each bus ride counts a crowded minute as 1.4 minutes (Bryan, 2026-12-03: "And 1.4 sounds fine."), scaled by the share of the line's 511 occupancy reads at standing room only or fuller in that direction and hour; MTC Travel Model One's crowding bands are kept as a comparison setting only. Each trip is the fastest total trip (Bryan, 2026-12-08: "For transit please use the fastest total trip, including walking, using whatever mode works"): for each departure minute of the hour the fastest trip on any feed, its wait at home included, then the median over the minutes, from R5's travel time matrix where it beats R5's own walk; the waits and crowding added to it come from one itinerary search over the hour, which can ride another line than the trip the matrix timed. Light rail, the F and cable cars carry no crowding penalty, since they send no passenger counts.
- 2026-12-03: "let's use actual wait times per line from our excess wait analysis".
- 2026-12-05, Bryan: "Add real waits and crowding based on time of day to the convenience map."
- Test: `py` Params.test_muni_waits_and_crowding.

**R28. The map has weekday times of day: AM peak, midday, PM peak and evening.** It opens on the AM peak, the period school and commute trips fall in, and one Time of Day picker switches every figure on the page. A period moves Muni (its hour's schedule, excess wait and crowding) and walking and biking (the comfort score on its traffic); the car keeps its morning drive. The picked period is in the page's address. Another period draws no route, since the route files are the AM peak's.
- 2026-12-05, Bryan: "And update convenience map to use different times of day (i.e. AM peak, PM peak, etc.)".
- Test: `py` Params.test_periods; `js` R28.

**R12. The Muni, Bike and Walk boxes pick the modes a resident has, and every figure is the best comfortable option among them.** All three are checked by default. With one box checked, every map equals that mode's own map. The best option is never worse than any checked mode alone, and unchecking a box never raises a share. This holds on the full map and on the overview.
- 2026-12-02: "At the top level, can you also let me select travel modes that are available?"
- 2026-12-04: "Oh I think it was buggy when the best available option was selected." With only Bike checked, the Work map under the best option and under Bike drew two different maps.
- 2026-12-04: "Remove the getting there by dropdown. It doesn't do anything anymore".
- Test: `py` Spread.test_subsets, MapData.test_subsets_never_rise_when_a_mode_is_unchecked; `js` R12 (four checks).

**R13. A bike trip is a ride.** A route never walks the bike mid route; only the bit from home to the street and from the street to the door is walked. A ride slower than the comfortable walk still counts: with Walk checked the walk wins anyway, and with Walk unchecked the ride is the trip. Bike plus transit counts only when it beats transit without the bike, and offers bike then transit then walk, or bike at both ends.
- 2026-12-02: "A trip where you need to walk most of the trip with a bike seems worse than walking if walking is similar in length. Nobody walks their bike around -- you'd just choose to drive. It's annoying." "We only need a bike to transit + walk option and bike + transit + bike option".
- 2026-12-04: with only Bike checked, the small maps showed almost nothing, restaurants included.
- 2026-12-04: "Bike routes that require lots of walking shouldn't count as comfortable." The walk-the-bike stretches went with the tiers (R9).
- Test: `py` Tiers.test_bike_and_transit_must_beat_transit; `js` R13 and R12 (Bike alone).

**R14. A block next door to a place scores competitive by walking.** A comfortable walk of 5 minutes or less to the place counts for at least the 70% of people comfortable on it.
- Test: `js` R14 (single-place trips); `py` Routes.test_high_school_next_door_is_walkable (local only, each school a block's students attend).

**R15. The build checks itself.** Every block appears once, residents sum to the 2020 Census total, every time is in range, and a comfortable time is never faster than the fastest of its mode.
- Test: `py` MapData.test_build_checks.

## What the page shows

These are checked in review, at 1366 and 390 pixels wide.

**R16. Title and districts.** "Estimated Residents with Competitive Alternatives to Driving", which becomes "in District N" in the same place when a district is picked, with an × to clear it. Picking a district recounts every figure for that district and moves nothing else on the page.
- 2026-12-02: "Safe and Convenient Trips in Each Community". Then: "Please design the UX so it remains stable. When I choose a district, the whole page shouldn't shift. Keep the title the same. By Default "Safe and Convenient Trips from Each Community" is the title. Change it to "from District <x>" when district is selected and no need to provide a back arrow for district selection -- it's clear enough how to go back in the filter. Put an x in the filter for quickly clearing it." "Please make it possible to focus on specific districts too."
- 2026-12-08, on Part 1.6: "Please make sure all map titles for convenience map say 'Estimated Safe and Convenient Trips from Each Community'".

**R17. The share line reads "N% of residents free to not drive"** ("of commuters" for work, "of students" for high school).
- 2026-12-02, his edit: "**24%** of residents free to not drive".

**R18. Short labels; the method goes in About this data.** No label over five words; the block panel keeps its heading, one share line and the minutes table.
- 2026-12-02: "Too much explanatory text. Show much less of this. We will explain the method in "About this Data"". "Any time you have any label like this with more than 5 words, you probably have a problem."

**R19. The trip menu is grouped**, with example park names in the park entries.
- 2026-12-02: "Dropdown is too hard to use, please group into smaller number of sections". "please in the dropdown, give the example park names so people have context." "Glen Canyon and Mclaren are both good examples of major parks."

**R20. Every view has its own address and a Share button**, and there is a clear way back to the citywide view.
- 2026-12-02: "Convenience map URLs should update based on current filters". "Please make sure that for this tool and all future tools, we make browser state shaerable and addressable and there should be a share button". "Have a clear way to get back to the city level overview".

**R21. Picking a block shows where it goes and how.** For a one-place trip: the place, named, with its kind for groceries, and the route of each mode. For work and high school: a circle per destination sized by its trips, arrows toward the main job areas, and arrows with names to each high school.
- 2026-12-02: "When I choose a trip type and location can you show me where the target destination is? And show me the routes you found?" "when I choose a target home block on the map and choose a trip type where people have multiple destinations, change the map to show a circle per destination region and what the comfort score is for those trios". "On the work view when you select a location, show subtle large arrows that go towards the main clusters of work". "When I click on a region for high schools, plese show arrows to each high school and add a label name for each high school." "Name the Bart station here and label with mode if it's by bike or walking and for Muni, say Muni: <line>".

**R22. Routes are labelled on the map, not in a legend, and only with what a reader needs.** The start has a home icon labelled "Home" and the end carries the destination's name ("4th & King"). Each Muni leg carries its line's badge in SFMTA's colours and shape, as on the Muni pages, and stays labelled when zoomed in; walk and bike legs carry no label. A stop's name shows only on hover, or on a tap on a touch screen. A ride's least comfortable stretch is named by a callout beside it with a leader line ("Market St: 42% comfortable"), not in the panel. The picked block is outlined, with no circle around it. Labels don't overlap, and few basemap labels show while a route is drawn. Routes follow streets to the door. Walk and bike rows give miles as well as minutes.
- 2026-12-02: "No need for a legend if you label clearly enough on the map". "indicate the starting point with a home icon and "Home" label". "For Muni trips, show station where you get on and station name where you get off on the map drawing". "Can you choose a label layout method where the labels don't overlap? Use callouts where needed". "Can we have fewer landmarks for context, but a few might be helpful". "Directions should respect streets for the destination, and not just go directly through the final block into the desination". "Show me number of miles too for biking and walking routes".

**R23. The route colour stands out for colour-blind readers**, and the time-against-the-car chips' darkest step is "about as fast as driving", at 1.1x or less. Blocks are shaded by their share free to not drive, every trip type alike (R9).
- 2026-12-02: "Black as a path color doesn't pop out enough ... Please use a different color that stands out for color blind users from the other colors on the map already".
- 2026-12-03: "change the color scheme so the hue split happens above 1.1x and 1.1x and below is 'about as fast as driving' and keeps the dark blue color".
- 2026-12-04: "I want the map to mainly show who's free to choose ... keep the threshold at 1.5x and try to make all other upgrades from this morning's discussion (i.e. don't have a 70% cutoff for comfort)". So the shading is the share, not the 70% route's ratio.

**R24. Markers for every place of a kind** when there aren't too many of them.
- 2026-12-02: "In the zoomed in single trip type maps, please show the locations of each thing on the map when there's not too many things".

**R25. Quick, steady interaction.** A double-click only zooms. Picking a new block moves the highlight straight to it and cross-fades the destinations in under 250 ms.
- 2026-12-02: "Double clicking is selecting census tracts too". "If I choose a different census tract, we shouldn't show the whole region with no highlight as an intermediate step. Transition the highlight directly over, and also transition the destination locations in a cross fade and make the transition quick (under 250ms)".

**R26. Tapping a mode shows its route, and a detour shows why.** In a block's table, tapping Muni, Walk or Bike draws that mode's route; the row drawn is marked. A walk or ride is drawn at the 70% level and labelled as one example route, since the map counts every comfort level as a share. For high school the route goes to the school tapped, or else to the one most of the block's students attend (walk and bike only). When the comfortable walk or ride takes a minute or more longer than the shortest one, or there is none, the shortest route is drawn too, grey and dashed, with its place and the spot that rules it out, and the panel names both.
- 2026-12-04: "On the map detailed view, please let me tap on in a census block a mode and see what route it picked. Like it doesn't make sense that the walking route is 24 minutes, 1.2 miles to go 4 blocks from Census block 0303013002 to Alice Fong Elementary." Then: "In this view, can you show me the routes? Or make it possible to click on Walk and see the route?"
