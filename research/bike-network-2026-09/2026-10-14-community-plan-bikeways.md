# Community plan bikeways that the Biking and Rolling Plan leaves out

Read 2026-10-14. Data: [`data/community-plans/bikeway-proposals.json`](../../data/community-plans/bikeway-proposals.json), 19 plans and 96 street segments. Each segment carries the plan, printed page, street and extent, the facility as written, a verbatim phrase, whether the plan recommends it or only lists it as an option, and whether the [BrP North Star](https://www.sfmta.com/media/41810/download) draws an all-ages line on that extent (`yes`, `partial`, `no`), checked against [`site/data/north-star/traced.geojson`](../../site/data/north-star/traced.geojson) joined to DataSF centerline blocks. The nine deferred areas are the ones in [the gap-areas note](2026-09-29-brp-gap-areas.md).

Of the 96 segments, 28 are fully drawn in BrP, 32 are drawn in part and 36 not at all. The 68 that fill a gap in part or in full, by area:

| BrP deferred area | Gap-filling segments | What they are |
| --- | --- | --- |
| Mission District and American Indian Cultural District | 12 | Capp St 15th to 26th (2009 plan, Mission Streetscape), 15th St separation (BrP action plan), 26th St and Hampshire St calming (Mission Streetscape), Cesar Chavez west of Hampshire and the 17th St Undecided stretch (2009 plan), McCoppin to Market |
| Ocean Avenue / City College | 9 | Ocean Ave itself, four times over (2009 lanes Alemany to Lee, 2015 buffered lanes Phelan to San Jose, 2009 Balboa Park map lanes, 2023 shared path at BART), Geneva protected lanes I-280 to Ocean, Harold Ave, Havelock bridge link |
| Japantown / Western Addition | 8 | Golden Gate Ave Polk to Divisadero (three plans), Turk and Eddy as alternatives, Bush and Pine (BrP Fillmore action plan), Geary west of Masonic and east of Presidio |
| Illinois Street / Eastern Waterfront | 7 | Illinois 20th to 23rd and 16th to Mariposa (Safer Illinois, Dogpatch plan, 2009 plan, Port Bay Trail policy), Pennsylvania Ave, 22nd St Illinois to Minnesota |
| Excelsior | 6 | Alemany Blvd Lyell to Farragut (BrP action plan), Geneva east of I-280 (Balboa Park map), Persia Ave, Still St link to Bosworth, McLaren Park crossing, Mission St connections with no street named |
| Columbus Avenue / North Beach | 1 | Columbus road diet Washington to Beach, no bike lane drawn |
| Chinatown | 1 | Kearny St Bush to Jackson, a road diet with a protected lane as one option |
| 17th Street corridor, easterly gaps | 1 | 16th St Missouri to Kansas (2007 Showplace plan) |
| Polk / Larkin | 0 | No community plan proposes a bikeway on Polk or Larkin. The nearest are O'Farrell Market to Polk and Broadway Polk to Webster, both 2009 plan items |
| Outside the nine areas | 23 | Bayview routes on Phelps, Newhall, Lane, Jennings and Industrial, Innes Hawes to Newhall, Gilman, Candlestick and Shipyard streets, Glen Park links (Milton, Rousseau, Still), Monterey Blvd, San Bruno Silver to Woolsey, McAllister, Stanyan, Mission Creek Bikeway, Embarcadero gaps |

Mileage is not computed here. The JSON holds cross streets, so a block match against the centerline gives it.

## Plans with street proposals

### Bayview Community Based Transportation Plan, SFMTA, 2020

| | |
| --- | --- |
| What | Adopted by the SFMTA Board 2020-02-18. Nine bike network projects totalling $2.2M, one prioritised (p. 94). Text proposes protected lanes on major streets and "low-stress neighborhood bike route options for north-south streets so people on bikes can avoid Third Street" (p. 89). Extents are map only (p. 82). [primary — read 2026-10-14] |
| Link | [bayview_cbtp_final_2020.pdf](https://es.mtc.ca.gov/sites/default/files/bayview_cbtp_final_2020.pdf) |
| BrP leaves out | Jennings St south of Evans, Phelps and Newhall between Jerrold and McKinnon, the unlabelled route north of Bayshore near Industrial. Bayshore, Evans, Cargo, Mendell, Hudson and Hunters Point Blvd are all drawn. |

### Western Addition Community-Based Transportation Plan, SFCTA, 2017

| | |
| --- | --- |
| What | Adopted by the SFCTA Board 2017-04-25. Its own recommendations are pedestrian and transit. The bikeway entry is an inventory of SFMTA's Downtown Bikeway Connector, "a potential new east-west bicycle corridor" with candidates Golden Gate Avenue, Turk Street and Eddy Street, Polk to the Panhandle (p. 41). [primary — read 2026-10-14] |
| Link | [sfmta.com/media/1625/download](https://sfmta.com/media/1625/download) |
| BrP leaves out | Golden Gate Polk to Divisadero, Turk Polk to Baker, all of Eddy. |

### BrP Community Action Plans, SFMTA with PODER and NCLF, 2025

| | |
| --- | --- |
| What | Attached to the adopted BrP. The Fillmore plan asks SFMTA to "explore a bike lane on Golden Gate Avenue" and to "focus on alternative routes like Bush St and Pine St" (p. 55). The Mission and Excelsior plan lists 15th St separation, McCoppin to Market, Lyell to Bosworth, Alemany "enhanced protection", a McLaren Park crossing and Brotherhood Way gaps (pp. 10 to 11). SFMTA's note says no funding is identified. [primary — read 2026-10-14] |
| Link | [sfmta.com/media/41478/download](https://sfmta.com/media/41478/download), summary table [41807](https://sfmta.com/media/41807/download) |
| BrP leaves out | Golden Gate Polk to Divisadero, Bush, Pine, 15th St, Alemany Lyell to Farragut, Still St, the Arco Way end of Havelock, Persia. |

### District 4 Mobility Study, SFCTA, 2021

| | |
| --- | --- |
| What | Adopted 2021-09-14. Recommends a Family Neighborway Network on 47th, 41st, 34th and 28th Avenues and Kirkham, Ortega, Rivera and Vicente (p. 31, Table 3-10, Figure 3-8), extents to be confirmed by SFMTA. [primary — read 2026-10-14] |
| Link | [D4 Mobility Study Final Report](https://www.sfcta.org/sites/default/files/2021-09/SFCTA-D4_Mobility_Study_Report_2021-09-17_FINAL.pdf) |
| BrP leaves out | Nothing. All eight streets are Shared over the mapped extents. |

### Chinatown Neighborhood Transportation Plan, SFCTA, 2015

| | |
| --- | --- |
| What | Final report July 2015. Kearny St Bush to Jackson is a corridor concept for further study, "remove a travel lane and repurpose the space for some other use, such as a protected bicycle lane" (p. 42). Broadway is noted as a bike route with no facility (p. 2.4). [primary — read 2026-10-14] |
| Link | [Chinatown NTP Final Report](https://www.sfcta.org/sites/default/files/2019-03/Chinatown%20NTP%20Final%20Report.pdf) |
| BrP leaves out | Kearny, the whole street. |

### Columbus Avenue Neighborhood Transportation Study, SFCTA, 2010

| | |
| --- | --- |
| What | Final report January 2010. "The key recommendation related to bicycling is the reduction of traffic lanes from two in each direction to one" (section 6.5). No bike lane is drawn, the road diet "would allow for future dedicated space for bicyclists". [primary — read 2026-10-14] |
| Link | [Columbus Ave Final Report](https://www.sfcta.org/sites/default/files/2019-04/Columbus%20Ave%20Final%20Report.pdf) |
| BrP leaves out | Columbus Washington to Beach, 23 blocks. |

### Tenderloin-Little Saigon Neighborhood Transportation Plan, SFCTA, 2007

| | |
| --- | --- |
| What | Final report March 2007. "A potential east/west bicycle facility should be implemented as soon as possible" and an action to "develop bicycle facility designs for McAllister / 7th Street" (p. 5-7 and Table 5-1). [primary — read 2026-10-14] |
| Link | [sfmta.com/media/308/download](https://www.sfmta.com/media/308/download) |
| BrP leaves out | McAllister, the whole street. |

### Ocean Avenue Mobility Action Plan, SFCTA, 2023

| | |
| --- | --- |
| What | Final June 2023. Recommends Holloway Avenue bikeway improvements Junipero Serra to Lee (pp. 32 to 33), a Lee Ave green lane, green markings on Ocean across the I-280 overpass, and "a shared pedestrian and bike path on the westbound side of Ocean Ave" at Balboa Park BART (p. 37). Geneva protected lanes I-280 to Ocean were the runner-up (p. 38). A dedicated bikeway on Ocean was considered and not pursued (p. 51). [primary — read 2026-10-14] |
| Link | [Ocean Avenue Mobility Action Plan](https://www.sfcta.org/sites/default/files/2023-08/Ocean_Avenue_Mobility_Action_Plan_Report_FINAL_2023-08-10_0.pdf) |
| BrP leaves out | Ocean Ave at BART and the shared path, Geneva I-280 to Ocean. Holloway and Lee are drawn. |

### Ocean and Geneva Corridor Design, Ocean Ave Phelan to San Jose, SF Planning, 2015

| | |
| --- | --- |
| What | Conceptual design sheet. "Add a buffered bike lane in both the eastbound and westbound directions", possible only with the roadway widened into City College land. [primary — read 2026-10-14] |
| Link | [Ocean_Phelan_to_SJ_Conceptual_Design_Expanded_ROW.pdf](https://default.sfplanning.org/plans-and-programs/in-your-neighborhood/ocean_ave_corridor/Ocean_Phelan_to_SJ_Conceptual_Design_Expanded_ROW.pdf) |
| BrP leaves out | Ocean Phelan to San Jose. |

### Balboa Park Station Area Plan, bicycle and transit map, SF Planning, 2009

| | |
| --- | --- |
| What | Adopted General Plan map. "Proposed Bicycle Lanes" on Phelan Ocean to Judson, Ocean Ave east from Phelan past Geneva, Geneva east of I-280, and a short piece of Alemany at the plan's southeast corner. "Proposed Bike Improvements" dashed on Holloway. Map only, no cross streets printed at the arrow ends. [primary — read 2026-10-14] |
| Link | [bps_map_bike_and_transit.pdf](https://generalplan.sfplanning.org/images/balboa/bps_map_bike_and_transit.pdf) |
| BrP leaves out | Ocean Ave, Geneva east of I-280, Alemany. Phelan and Holloway are drawn. |

### Excelsior and Outer Mission Neighborhood Strategy, SF Planning and OEWD, 2018

| | |
| --- | --- |
| What | Draft 2018-11-02 in the Planning Commission packet. The only bike action is MOB 4.1.A, "explore creating bike-friendly streets and placing traffic calming measures in key locations. For example, Cayuga Avenue", plus connections to the two BART stations with no street named (p. 141). [primary — read 2026-10-14] |
| Link | [2016-013551CWP.pdf](https://commissions.sfplanning.org/cpcpackets/2016-013551CWP.pdf) |
| BrP leaves out | Nothing named. Cayuga is drawn as Shared. |

### Mission District Streetscape Plan, SF Planning, 2010

| | |
| --- | --- |
| What | Final draft October 2010. Lists Capp 16th to 26th, Hampshire 20th to 26th, 20th Mission to Potrero and 26th Valencia to Potrero as residential green streets with traffic calming "improving conditions for pedestrian and bikes" (p. 54), and repeats the 2009 plan's long-term Capp and Shotwell items (p. 6). [primary — read 2026-10-14] |
| Link | [MDSP_FINAL_DRAFT_OCT2010.pdf](https://archives.sfplanning.org/CDG/docs/missionstreets/MDSP_FINAL_DRAFT_OCT2010.pdf) |
| BrP leaves out | Capp, Hampshire, 26th, 20th Shotwell to Mission. |

### Showplace Square / Potrero Hill Area Plan, SF Planning, 2007 draft

| | |
| --- | --- |
| What | Adopted 2008-12-19. Objective 4.7 names "extension of the Potrero Avenue bicycle lanes to Division Street and a new bicycle lane along small segments of Kansas Street and 23rd Streets" and the Mission Creek Bikeway as a future landscaped path (p. 59). [primary — read 2026-10-14] |
| Link | [2543-Showplace_Potrero_Plan_2007.pdf](https://archives.sfplanning.org/documents/2543-Showplace_Potrero_Plan_2007.pdf) |
| BrP leaves out | 16th St Missouri to Kansas, the Mission Creek Bikeway. Potrero, Kansas and 23rd are drawn. |

### Eastern Neighborhoods pedestrian, bicycle and traffic calming map, SF Planning, 2008

| | |
| --- | --- |
| What | Adopted December 2008. Dotted "planned bicycle improvements" on 2nd, 5th, Townsend, Potrero, Cesar Chavez, 26th, Indiana, Illinois and 17th, each "contingent on environmental clearance of the San Francisco Bicycle Plan", and a dashed Mission Creek Bikeway to be "evaluated for feasibility". Map only. [primary — read 2026-10-14] |
| Link | [Eastern_Neighborhoods_Maps.pdf](https://default.sfplanning.org/publications_reports/library_of_cartography/Eastern_Neighborhoods_Maps.pdf) |
| BrP leaves out | 26th St, Cesar Chavez west of Hampshire, the Mission Creek Bikeway. |

### Central Waterfront / Dogpatch Public Realm Plan, SF Planning, 2018

| | |
| --- | --- |
| What | Adopted October 2018. Figure 3-27 (p. 46) recommends a Class III route on Minnesota Mariposa to 20th and on Pennsylvania east of 22nd, and "bike-friendly trackways" on Illinois. Figure 3-28 (p. 47) shows other agencies' plans: Class III on 22nd and Mariposa, Class II on Indiana, Class IV on Illinois north of Mariposa. Appendix C.32 is the Indiana bikeway study. [primary — read 2026-10-14] |
| Link | [CWD_Public_Realm_Plan_ADOPTED_Oct2018.pdf](https://default.sfplanning.org/Citywide/Dogpatch_CtrlWaterfront/CWD_Public_Realm_Plan_ADOPTED_Oct2018.pdf) |
| BrP leaves out | Pennsylvania Ave, Illinois 20th to 23rd and 16th to Mariposa, 22nd Illinois to Minnesota. |

### Safer Illinois draft designs, community coalition, 2023

| | |
| --- | --- |
| What | Ten engineered sheets dated 2023-05-25, "Illinois Street Bikeway Conceptual Plan Line", legend "two-way cycle track", Mariposa to Marin. The vision page calls it "a high-quality, protected two-way bikeway" and says SFMTA and the Port have not weighed in. [primary — read 2026-10-14] |
| Link | [Illinois-St-Draft-Designs.pdf](https://safer-illinois.org/our-vision/documents/Illinois-St-Draft-Designs.pdf), [vision page](https://safe-illinois.org/our-vision/) |
| BrP leaves out | Illinois 20th to 23rd (the BrP study box) and 16th to Mariposa. |

### Port of San Francisco Waterfront Plan, 2024

| | |
| --- | --- |
| What | Policy 13: "complete the San Francisco Bay Trail as a continuous walking and cycling path along the entire waterfront, from Aquatic Park to India Basin" by 2030. Policy 18: "a protected bicycle facility along The Embarcadero from King Street to Fisherman's Wharf" (pp. 98 to 99). [primary — read 2026-10-14] |
| Link | [waterfront_plan_jan2024_final_web_version.pdf](https://sfport.com/files/2024-01/waterfront_plan_jan2024_final_web_version.pdf) |
| BrP leaves out | Embarcadero Berry to Townsend and Chestnut to Sansome, the Bay Trail through the Illinois gaps. |

### Candlestick Point Hunters Point Shipyard Phase II Transportation Plan, 2018 draft

| | |
| --- | --- |
| What | "A two-way, dedicated cycle track (Class IV) will be provided through the project, connecting the Candlestick Point and Hunters Point Shipyard sites" (p. 65), Figure 15 (p. 67) draws it on Harney Way, Arelious Walker, Crisp Rd and shipyard streets. [primary — read 2026-10-14] |
| Link | [sfmta.com/media/11537/download](https://sfmta.com/media/11537/download) |
| BrP leaves out | Crisp Rd and the shipyard streets. Harney and Arelious Walker are drawn. |

### San Francisco Bicycle Plan, Chapter 1, SFMTA, 2009

| | |
| --- | --- |
| What | Adopted 2009. The near-term list (pp. 1-14 to 1-17) and long-term list (pp. 1-17 to 1-18) are the source most later plans cite. 21 items touch a BrP gap. Live SFMTA copy is gone, read from the Wayback Machine. [primary — read 2026-10-14] |
| Link | [Chapter1BikeRoute_003.pdf, 2012 snapshot](https://web.archive.org/web/20120326124053id_/http://sfmta.com/cms/bproj/documents/Chapter1BikeRoute_003.pdf) |
| BrP leaves out | Broadway Polk to Webster, O'Farrell Market to Polk, McAllister, Capp, Ocean Alemany to Lee, Harold Holloway to Ocean, Stanyan, Industrial, Monterey Junipero Serra to San Benito, plus partial gaps on Golden Gate, Geary, 17th, Cesar Chavez, Innes, Gilman, Glen Park links, Mansell/Persia, Monterey, San Bruno and Illinois. |

## Plans read with no street bikeway proposal

[Geneva/San Jose Intersection Study](https://www.sfcta.org/sites/default/files/2020-06/SFMTA_CAC_D11Geneva-SanJoseNTIPEnclosure_2020-06-24.pdf) 2020 (policy only, "improve and expand bicycle connections throughout the plan area"), [Bayview NTP](https://www.sfcta.org/sites/default/files/2019-03/Bayview_NTP_final_report.pdf) 2010 ("the community's network of bicycle routes should be expanded"), [JCHESS](https://default.sfplanning.org/plans-and-programs/in-your-neighborhood/japantown/JCHESS_FINAL_WEB2.pdf) 2013 (no bike content), [Market and Octavia Area Plan](https://generalplan.sfplanning.org/Market_Octavia.htm) (Octavia Fulton to Golden Gate for walking and biking, lanes on Market to 8th and Howard to 11th, all built or drawn), the [Mission](https://generalplan.sfplanning.org/Mission.htm), [Central Waterfront](https://generalplan.sfplanning.org/Central_Waterfront.htm) and [Bayview Hunters Point](https://generalplan.sfplanning.org/Bayview_Hunters_Point.htm) area plan pages (policies, no extents). All [primary — read 2026-10-14].

## Not opened or not found

The [Potrero Hill NTP](https://www.sfcta.org/sites/default/files/2019-03/Potrero_NTP.pdf) 2015 did not download intact from sfcta.org or the Wayback Machine, so its recommendations are not in the JSON [web search — verify]. No community plan was found for Polk/Larkin, Mission Bay, India Basin or Japantown transportation. The Mission/Alemany CBTP is in progress with a final report due June 2027 [web search — verify]. The SFCTA Geary Boulevard Community Study for the Western Addition launched in 2026 with no published recommendations [web search — verify].

## Draft Biking and Rolling Plan and advocacy maps, added 2026-10-14

### Biking and Rolling Plan first draft, SFMTA, November 2024

| | |
| --- | --- |
| What | "Biking and Rolling Plan First Draft 11.19.24", presented to the SFMTA Board 2024-11-19. Its Northstar Network map is printed page 59 (PDF page 31), a vector page in the same format as the adopted map, with the callout "We invite feedback on this first draft map". [primary — read 2026-10-14] |
| Link | [sfmta.com/media/41119/download](https://www.sfmta.com/media/41119/download), linked from the [project page](https://www.sfmta.com/projects/biking-and-rolling-plan) |
| How read | Traced with a copy of `scripts/north-star-map-trace.py` set to the draft's legend colours (georeference scale agreement 0.00014, median residual 6.2 m): 2,981 blocks, 243.8 miles. Compared by cnn with `site/data/north-star/traced.geojson`, dropping differences within 40 m of an adopted line as redrawing. The JSON keeps only the 19 extents the adopted map doesn't draw, or draws as Undecided: Noe St Duboce to Beaver, a Golden Gate Heights and Forest Hill route of 15 streets drawn "Shared - Level 3 Traffic Calming", JFK Dr Transverse to 30th Ave, Sutter St Sansome to Polk and Clarendon Ave. |
| Not rows | Lines still all-ages in the adopted map but downgraded, such as Euclid Ave Bush to Arguello, Separated in the draft and Shared adopted. The v.2 draft of 2025-01-16 ([41466](https://www.sfmta.com/media/41466/download)) matches the adopted map on 3,053 of 3,058 blocks. The June 2024 open house scenarios ([39976](https://www.sfmta.com/media/39976/download), slides 20 to 22) are low-resolution rasters and were not traced. No ArcGIS layer of any draft was found on services.sfmta.com or ArcGIS Online. |

### Advocacy plans

| Plan | Source | Rows |
| --- | --- | --- |
| San Francisco Bicycle Coalition, Connecting the City, 2010 | [archived campaign page](https://web.archive.org/web/20101027124502/http://www.sfbike.org:80/?ctc) and archived connectingthecity.org route pages | 15, from the route text; the maps name no streets |
| The People's Slow Streets, SF Parks Alliance coalition, 2022 | [archived plan](https://web.archive.org/web/20221206195721/https://docs.google.com/document/d/1ANv4ftrDQOMKORXwARv_w49A54bWANg5QMWAioJx_K4/edit) | 3; its Streamline map is an unlabelled raster |
| KidSafe SF, Kid-Safe Valencia, 2022 | [blog post](https://www.kidsafesf.com/blog/a-vibrant-kid-safe-valencia-for-everyone) | 2 |
| KidSafe SF, Ocean Beach Park, 2024 | [campaign page](https://www.kidsafesf.com/great-walkway-park) | 1, built as Sunset Dunes in 2025 |
| Duboce Triangle Neighborhood Association, Slow Triangle, 2022 | [presentation](https://www.dtna.org/resources/Documents/DTNA%20Slow%20Triangle%20Presentation%2020220903.pdf) | 3 |

Rows whose ends were read from a landmark or "the length of" a street carry "UNSURE" in their note: JFK Dr, San Jose Ave, The Embarcadero, Marina Blvd, Fell and Oak at Golden Gate Park, Jefferson, 3rd St over the Lefty O'Doul Bridge, Cargo Way, and KidSafe's Valencia south of 24th. [primary — read 2026-10-14]

Searched with no usable network: the Coalition's [2024 proposal for a transformative plan](https://web.archive.org/web/20241119005355/https://sfbike.org/wp-content/uploads/2024/11/SFBike-proposal-for-a-transformative-biking-and-rolling-plan.pdf) asks for "at least three" protected crosstown corridors each way and names no streets. KidSafe's 2023 network brief has no map. Walk SF has no network map; its [2019 car-free post](https://walksf.org/2019/07/25/winning-car-free-space-on-octavia-is-just-the-start/) lists followers' walking-space ideas, not bikeways, so it isn't a layer. Livable City, Folks for Polk and "bike grid" proposals turned up no street map.
