// About the data for the Street Roles Map: the role rules with their reasons, how bike stress is rated today and
// with the network, what "short" and "connected" mean, how much of a commute's route is low stress, the sources and
// the limits. The long form is the docstring of tools/street-roles/street-roles.py, and every number here is read
// from out/street-roles/summary.json.

import { page } from "../layout.mjs";
import { SUMMARY, SOURCES, sig2 } from "../street-roles.mjs";

export const path = "/transportation/street-roles/about";
export const file = "transportation/street-roles/about/index.html";
export const dataUpdated = SUMMARY.data_read;

const mi = (v) => sig2(v);
const R = SUMMARY.miles_by_rule, M = SUMMARY.miles_by_role;
const pc = (x) => `${Math.round(100 * x)}%`;

export function render() {
  const body = `<div class="sr-about">
<h1>About the Street Roles Map</h1>
<p class="lede">How the <a href="/transportation/street-roles">Street Roles Map</a> picks each street's role, rates bike stress, counts connected commutes and measures how much of them runs on calm streets, and what it leaves out. The "with the network" figures rest on the assumptions we name below.</p>

<h2>The Three Roles</h2>
<p>We follow the Dutch road safety approach, <a href="https://swov.nl/en/fact/sustainable-safety-has-sustainable-safety-increased-road-safety">Sustainable Safety</a>, where each street has one job and its design follows from it. We give each block the first role whose rule it fits, in this order:</p>
<ul>
<li><strong>Through</strong>: a major, arterial or collector street in the city's <a href="https://data.sfgov.org/d/3psu-pn9h">street classification</a>, such as Sunset Boulevard and Noriega Street, and the Broadway and Stockton Street tunnels. That's ${mi(M.through)} miles on ${SUMMARY.through_streets} streets. On ${mi(R["art-sep"])} of those miles the <a href="https://www.sfmta.com/media/41810/download">Biking and Rolling Plan</a> puts a separated bikeway, which keeps bikes and through traffic apart. The other ${mi(R.art)} miles of major streets and arterials and ${mi(R.col)} miles of collectors aren't on the plan's network.</li>
<li><strong>Bike</strong>: any other block on the plan's North Star network, ${mi(M.bike)} miles. That includes ${mi(R["art-brp"])} miles of major, arterial and collector streets where the plan routes bikes with no separated bikeway. We move through traffic off them.</li>
<li><strong>Local</strong>: every other surface street, ${mi(M.local)} miles. That's the residential streets in the city's classification, plus ${mi(R.par)} miles of major, arterial and collector streets that run a block from a bigger through street (see the parallel street rule below). The Upper Great Highway between Lincoln Way and Sloat Boulevard is never a through street, because it's been closed to private cars since voters passed <a href="https://www.sfmta.com/projects/great-highway-pilot-project">Prop K</a>, though the city's classification still lists it as an arterial.</li>
</ul>
<p>"Separated" is the plan's own group: "Separated facilities are those that provide some kind of vertical separation between people biking and rolling and cars" (<a href="https://www.sfmta.com/media/41810/download">Biking and Rolling Plan</a>, printed pages 74 to 75). Its Separated, Car-free and Shared-use Path facilities count. Its Shared, Shared Level III and Undecided streets don't count. We leave out freeways and ramps.</p>
<p>Stairways and footpaths (${SUMMARY.walk_blocks} blocks, ${mi(M.walk)} miles) show as local streets. Bike routes skip them, walking routes use them, and you can't change their role.</p>
<p>We make collectors through streets so through streets sit closer together. That gives drivers less reason to cut across a neighborhood. With collectors, ${pc(SUMMARY.local_far_from_through)} of local and bike street miles are more than a quarter mile from a through street. With arterials alone, it's ${pc(SUMMARY.local_far_arterials_only)}. We measure along the street from a block's nearer end, and a quarter mile is our yardstick. The far streets include Treasure Island, the Presidio and hilltops such as Twin Peaks Boulevard.</p>
<p>Where two main streets run side by side one block apart (up to 700 feet, enough to span a SoMa block), only the bigger one stays a through street: Geary over O'Farrell, Larkin over Hyde, Harrison over Folsom and Bryant. Bigger means a higher class in the city's classification, then more lanes, then a longer through stretch. The other becomes local unless that would put a block that's now within a quarter mile of a through street farther away, or cut the through network into pieces. A block that meets a freeway ramp stays through, so drivers can still reach it. In a one-way pair, one side goes local: Oak becomes local and Fell stays through, so through traffic there runs only westbound. Franklin goes local beside Van Ness the same way.</p>

<h2>How We Rate Bike Stress</h2>
<p>Bike level of traffic stress rates a block from 1 to 4. Level 2 is what "the mainstream adult population" will ride, in the words of <a href="https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-connectivity.pdf">Mekuria, Furth and Nixon's 2012 report</a>, which set the method. On the map, levels 1 and 2 are teal.</p>
<p>Today's rating is SFMTA's <a href="https://services6.arcgis.com/bom7L4u7y1k0qkF1/arcgis/rest/services/Bike_Comfort_Index_Score/FeatureServer/4">2023 draft Bike Comfort Index</a>, the worse of its two directions. A block with a path, a protected bike lane or a Slow Street in <a href="/transportation/bike/about">our bikeway data</a> is level 1. The ${sig2(SUMMARY.unrated_blocks)} blocks the index doesn't rate get a level from the 2012 report's mixed traffic table, by <a href="https://data.sfgov.org/d/3t7b-gebn">speed limit</a> and <a href="https://services.sfmta.com/arcgis/rest/services/DataSF/master/MapServer/54">lanes</a>. That table gives a lower level when traffic is light, and residential streets get it.</p>
<p>With the network, each block gets a rating from its role. The plan sorts its shared streets into Levels I to III.</p>
<table>
<thead><tr><th>Role</th><th>Rating with the network</th></tr></thead>
<tbody>
<tr><td>Through</td><td>Today's rating, or 1 where the plan puts a separated bikeway.</td></tr>
<tr><td>Local</td><td>The mixed traffic table, with light traffic. We assume every local street gets diverters or other filters that keep through drivers off it. One lane each way at 25 mph is 1, and at 30 mph 2. Two lanes each way is 3 or more.</td></tr>
<tr><td>Bike, separated in the plan</td><td>1.</td></tr>
<tr><td>Bike, shared in the plan, off a Muni line</td><td>1, as a Slow Street with filters, when it has one lane each way. The plan calls its Level I and II shared streets "All Ages and Abilities". Two lanes each way follow the next row.</td></tr>
<tr><td>Bike, other shared streets</td><td>The mixed traffic table, without the light traffic level. That covers shared streets on a Muni line and the plan's Level III streets, which "manage motor vehicle speed not volume".</td></tr>
<tr><td>Bike, undecided in the plan</td><td>As a local street.</td></tr>
</tbody>
</table>
<p>We never rate a block worse than today. When you change a street's role, the map rerates it with the same rules.</p>

<h2>Short and Connected Commutes</h2>
<p>We count jobs held by San Francisco residents in San Francisco, from the Census Bureau's <a href="https://lehd.ces.census.gov/data/lodes/LODES8/ca/od/">LODES 2023</a> data. Each job has a home and a work Census block group, an area of a few city blocks. The Biking and Rolling Plan doesn't define short or connected, so we start from the <a href="https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-connectivity.pdf">2012 report's</a> definitions.</p>
<p>The report counts commutes of half a mile to 6 miles. We keep its half-mile floor and end the window at a 30-minute e-bike ride. At 13.6 mph (21.9 km/h), the average e-bike speed in <a href="https://www.swissinfo.ch/eng/various/e-bike-riders-regularly-break-speed-limit-in-residential-areas/89734992">ETH Zurich's GPS study of 17,000 rides</a>, that's ${SUMMARY.bike_max_mi.toFixed(1)} miles (Maurer and others, Journal of Cycling and Micromobility Research, 2025, as swissinfo.ch reported it on July 25, 2025 [secondary — verify]). That window holds ${sig2(SUMMARY.commuters_in_window)} of the ${sig2(SUMMARY.sf_to_sf_jobs)} jobs. The study measured speed along stretches of route, and whole trips door to door were slower, so ${SUMMARY.bike_max_mi.toFixed(1)} miles is on the long side. It doesn't adjust for hills, and neither do we.</p>
<p>A commute is connected when a route on only level 1 or 2 streets is less than 25% longer than the shortest, or less than 1,760 feet (a third of a mile) longer, whichever allows more. Each trip runs from the street corner nearest the middle of a block group's residents to the corner nearest the middle of its jobs. That's our approximation, not anyone's real address.</p>

<h2>Low-Stress Share of Commutes</h2>
<p>The low-stress table on the <a href="/transportation/street-roles">map page</a> takes each commute's shortest route and shows how much of it runs on level 1 or 2 streets. Each share is the commuter miles on those streets out of all commuter miles on the routes. It shows today first, then with the network. Both use the same shortest route, so a change comes from calmer streets, not longer routes.</p>
<p>The biking share covers the short commutes above. The walking share covers the ${sig2(SUMMARY.trip_low_share.walk.commuters)} commutes of a 30-minute walk or less, ${SUMMARY.walk_max_mi.toFixed(1)} miles at 270 feet a minute (about 3 mph), the average walking speed <a href="https://www.nyc.gov/assets/planning/download/pdf/plans/transportation/td_pedlosappendices.pdf">NYC City Planning's pedestrian study</a> takes from John Fruin's research (Pedestrian Level of Service Study, Phase I, April 2006, Appendix A, page 91 [secondary — verify]). Walking routes can use any street, stairway or path, and this set includes commutes under half a mile. Jobs in a resident's own block group aren't in either.</p>
<p>We have no pedestrian stress rating for SF streets. So we rate the traffic beside a walking route with the 2012 report's mixed traffic table, by speed limit and lanes, and give no credit for a bike lane. That's our stand-in, not a published method. Today no street gets the light traffic level. With the network, local streets do, and so do the plan's Slow Streets. Stairways and paths count as low stress. Most residential streets already rate 2 or better this way, so the walking share moves only when a faster street changes role.</p>
<p>Much of the biking gain rests on our assumption that local streets get filters. If local streets kept today's rating, ${pc(SUMMARY.trip_low_share.bike.network_without_filters)} of biking would be low stress with the network.</p>

<h2>What This Doesn't Show</h2>
<ul>
<li>Crossings aren't rated. The report rates a crossing of a wide or fast street on its own, but SFMTA's index rates blocks. So our connected counts and low-stress shares run high.</li>
<li>We route bikes both ways on every street, one-way or not, so connected counts run high. Bike paths that aren't in the city's centerlines, such as some in Golden Gate Park, aren't in the network.</li>
<li>SFMTA's <a href="https://services.sfmta.com/arcgis/rest/services/DataSF/master/MapServer/54">lane layer</a> gives lanes in one direction, so we double it on two-way streets. A block with no count gets one lane each way. We don't remove lanes, so a local street with two lanes each way stays level 3 or 4.</li>
<li>A divided street drawn as two lines can have sides with different ratings, and a shortest route takes just one side.</li>
<li>LODES counts jobs, so someone with two jobs counts twice. It puts a job where the employer reports it, which can be a head office. We count only commutes, not errands or school trips.</li>
<li>We ignore hills.</li>
<li>This map is a snapshot of the sources below, read on the dates given.</li>
</ul>
</div>`;
  return page({
    title: "About the Street Roles Map",
    description: "How the Street Roles Map picks each San Francisco street's role, rates traffic stress, counts connected short commutes and measures how much of them runs on low-stress streets.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
  });
}
