// About the data for the Street Roles Map: the role rules with their reasons, how bike stress is rated today and
// with the network, which commutes count and what "connected" means, how many residents would be comfortable biking to
// daily places, the sources and the limits. The long form is the docstring of tools/street-roles/street-roles.py,
// and every number here is read from out/street-roles/summary.json or site/data/street-roles/comfort.json, or for one example tools/street-roles/residents-cases.json.

import fs from "node:fs";
import path_ from "node:path";
import { page } from "../layout.mjs";
import { pathShown } from "../features.mjs";
import { SLOW_CARS, OFFICIAL, DATA_UPDATED, SUMMARY, COMFORT, TRIP_WEIGHTS, MARKET, ridesUnder, SOURCES, sig2 } from "../street-roles.mjs";

export const path = "/transportation/street-roles/about";
export const file = "transportation/street-roles/about/index.html";
export const dataUpdated = DATA_UPDATED;

// Whole miles, as the map's key gives them. summary.json counts a divided street once (street-roles.py street_miles()).
const mi = (v) => Math.round(v).toLocaleString("en-US");
const R = SUMMARY.miles_by_rule, M = SUMMARY.miles_by_role;
const pc = (x) => `${Math.round(100 * x)}%`;
const F = COMFORT.factor_basis, P = COMFORT.params;
// Residents Page Street loses as a through street, by the build's own count, and with each home block split over the
// corners nearly as close as its nearest (street-roles.py recount).
const CASES = JSON.parse(fs.readFileSync(path_.resolve(import.meta.dirname, "..", "..", "..", "tools/street-roles/residents-cases.json"), "utf8")), TIES = CASES.near_ties;
const PAGE = COMFORT.figures.bike.network - CASES.cases.find((c) => c.name === "PAGE ST to through").residents, PAGE_TIES = TIES.network - TIES.residents;
// The same with fewer (A) or more (C) trips counted as ones to a commercial district, and each kind of place's weight.
const [PAGE_A, PAGE_C] = ["A", "C"].map((k) => CASES.shops[k].network - CASES.shops[k].residents), WT = TRIP_WEIGHTS.kinds;
// The Slow Streets SFMTA counted before and after, by the names people use, and the comfort score's factor for the rest.
const COUNTED = Object.entries(SLOW_CARS).filter(([, c]) => c[1]).map(([n, c]) => [n.toLowerCase().replace(/(^| )([a-z])/g, (m, a, b) => a + b.toUpperCase()), c]);
const BACK = (COMFORT.factor_basis.through / COMFORT.factor_basis.slow_street).toFixed(1);
// The stretches set by hand (tools/street-roles/rulings.json), and their miles by role, summed from the blocks.
const SET = SUMMARY.rulings, setMi = (role) => SUMMARY.set_by_hand_miles[role], T = SUMMARY.through_miles;
const par = R.par + (R["par-set"] || 0);   // a street kept local beside one we then made local still counts here
const RULES = JSON.parse(fs.readFileSync(path_.resolve(import.meta.dirname, "..", "..", "..", "tools/street-roles/rulings.json"), "utf8")).rulings;
const street = (s) => s.toLowerCase().replace(/^0/, "").replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/ St$/, " Street").replace(/ Ave$/, " Avenue").replace(/^Mclea Ct$/, "McLea Court");
const setRows = SET.map((r) => `<tr><td>${street(r.street)}</td><td>${street(r.from)} to ${street(r.to)}</td><td>${r.role === "local" ? "Local" : "Through"}</td><td>${RULES.find((x) => x.id === r.id).reason}</td></tr>`).join("\n");
const E = SUMMARY.every_block;   // the same count from every home block to every work block (street-roles.py trip_ends())
const chg = (f) => `${Math.round(100 * Math.abs(1 - f))}%`;

export function render() {
  const body = `<div class="sr-about">
<h1>About the Street Roles Map</h1>
<p class="lede">How the <a href="/transportation/street-roles">Street Roles Map</a> picks each street's role, rates bike stress, counts connected commutes and counts the residents who'd be comfortable biking to daily places, and what it leaves out. The "with our network" figures rest on the assumptions we name below.</p>

<h2>What the Two Main Figures Mean</h2>
<ul>
<li><strong>Commutes with low-stress biking</strong>: about ${sig2(SUMMARY.connected_today)} today and ${sig2(SUMMARY.connected_network)} with our network, of about ${sig2(SUMMARY.commuters_in_window)} commutes inside SF. These have a bike route that's low stress on every block and not much longer than the shortest one.</li>
<li><strong>Residents comfortable reaching daily places</strong>: about ${sig2(COMFORT.figures.bike.today)} today and ${sig2(COMFORT.figures.bike.network)} with our network, of about ${sig2(COMFORT.residents)} residents. We estimate they'd be comfortable biking the whole way to places such as the nearest grocery store, park or school.</li>
</ul>
<p>Both say who could bike on these streets, not who would. Neither counts the cars that would move to other streets.</p>

<h2>The Three Roles</h2>
<p>We follow the Dutch road safety approach, <a href="https://swov.nl/en/fact/sustainable-safety-has-sustainable-safety-increased-road-safety">Sustainable Safety</a>, where each street has one job and its design follows from it. We give each block the first role whose rule it fits, in this order. A divided street's miles count once, here and on the map:</p>
<ul>
<li><strong>Through</strong>: a major, arterial or collector street in the city's <a href="https://data.sfgov.org/d/3psu-pn9h">street classification</a>, such as Sunset Boulevard and Noriega Street, and the Broadway and Stockton Street tunnels. That's ${mi(M.through)} miles on ${SUMMARY.through_streets} streets. On ${mi(T.separated)} of those miles the <a href="https://www.sfmta.com/media/41810/download">Biking and Rolling Plan</a> puts a separated bikeway, which keeps bikes and through traffic apart. The rest is ${mi(T.major)} miles of major streets, arterials and tunnels and ${mi(T.collector)} miles of collectors${T.residential >= 0.5 ? ` and ${mi(T.residential)} miles of residential streets` : ""}. We round each figure, so the parts may not add up to the total. We set ${mi(setMi("through"))} of the ${mi(M.through)} miles by hand (the table below).</li>
<li><strong>Bike</strong>: any other block on the plan's North Star network, the bike routes the City aims to build, ${mi(M.bike)} miles. That includes ${mi(R["art-brp"])} miles of major, arterial and collector streets where the plan routes bikes with no separated bikeway. We move through traffic off them. It also includes the Upper Great Highway between Lincoln Way and Sloat Boulevard, closed to private cars since voters passed <a href="https://www.sfmta.com/projects/great-highway-pilot-project">Prop K</a>, though the city's classification still lists it as an arterial.</li>
<li><strong>Local</strong>: every other surface street, ${mi(M.local)} miles. That's the residential streets in the city's classification, plus ${mi(par)} miles of major, arterial and collector streets that run a block from a bigger through street (see the parallel street rule below) and ${mi(setMi("local"))} miles we set by hand.</li>
</ul>
<p>"Separated" is the plan's own group: "Separated facilities are those that provide some kind of vertical separation between people biking and rolling and cars" (<a href="https://www.sfmta.com/media/41810/download">Biking and Rolling Plan</a>, printed pages 74 to 75). Its Separated, Car-free and Shared-use Path facilities count. Its Shared, Shared Level III and Undecided streets don't count. We leave out freeways and ramps.</p>
<p>Stairways and footpaths (${SUMMARY.walk_blocks} blocks, ${mi(M.walk)} miles) show as local streets. Bike routes skip them, walking routes use them, and you can't change their role.</p>
<p>You also can't change the role of a street closed to private cars. Those are the Upper Great Highway, <a href="https://www.sfmta.com/media/30547/download">roads in Golden Gate Park</a> such as JFK Promenade and part of MLK Drive, Twin Peaks Boulevard from Burnett Avenue to Christmas Tree Point Road, the top of Bernal Heights Boulevard, the Buchanan Street Mall, Jack Kerouac Alley, and <a href="https://www.sfmta.com/node/21169">Market Street</a> between Steuart Street and Van Ness Avenue. Muni, taxis and commercial vehicles still use Market. Eastbound, it's closed only from 10th Street to Main Street, so the card there says which direction it means.</p>
<p>We make collectors through streets so through streets sit closer together. That gives drivers less reason to cut across a neighborhood. With collectors, ${pc(SUMMARY.local_far_from_through)} of local and bike street miles are more than a quarter mile from a through street. With arterials alone, it's ${pc(SUMMARY.local_far_arterials_only)}. We measure along the street from a block's nearer end, and a quarter mile is our yardstick. The far streets include Treasure Island, the Presidio and hilltops such as Twin Peaks Boulevard.</p>
<p>Where two main streets run side by side one block apart (up to 700 feet, enough to span a SoMa block), only the bigger one stays a through street: Geary over O'Farrell, Van Ness over Franklin, Larkin over Hyde, Harrison over Folsom and Bryant. Bigger means a higher class in the city's classification, then more lanes, then a longer through stretch. The other becomes local unless that would put a block that's now within a quarter mile of a through street farther away, or cut the through network into pieces. A block that meets a freeway ramp stays through, so drivers can still reach it.</p>
<p>The rules give the wrong answer in a few places, so we set these stretches by hand:</p>
<table>
<thead><tr><th>Street</th><th>Limits</th><th>Role</th><th>Why</th></tr></thead>
<tbody>
${setRows}
</tbody>
</table>

<h2>The Official Maps</h2>
<p>The map can also show five official maps of through streets: ${OFFICIAL.map((o) => `<a href="${o.url}">${o.name}</a> (${o.when})`).join(", ")}. A street counts as through on one of them in any class the map's key names. Map 6 is a scan with no data behind it, so we read each street's class and its two ends by eye. Caltrans' lines don't carry the City's block numbers, so each block takes the nearest line that runs the same way. Its freeway class counts only where a state highway runs on the street itself, as US-101 does on South Van Ness Avenue.</p>

<h2>How We Rate Bike Stress</h2>
<p>Bike level of traffic stress rates a block from 1 to 4. Level 2 is the most stress "the mainstream adult population" will tolerate, in the judgment of <a href="https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-connectivity.pdf">Mekuria, Furth and Nixon's 2012 report</a>, which set the method. We call levels 1 and 2 low stress, and they're teal on the map. That rates the street. It doesn't say most San Franciscans would ride it (see <a href="#comfort">the comfort figures</a>).</p>
<p>Today's rating is SFMTA's <a href="https://services6.arcgis.com/bom7L4u7y1k0qkF1/arcgis/rest/services/Bike_Comfort_Index_Score/FeatureServer/4">2023 draft Bike Comfort Index</a>, the worse of its two directions. A block with a path, a protected bike lane or a Slow Street in <a href="/transportation/bike/about">our bikeway data</a> is level 1. The ${sig2(SUMMARY.unrated_blocks)} blocks the index doesn't rate get a level from the 2012 report's mixed traffic table, by <a href="https://data.sfgov.org/d/3t7b-gebn">speed limit</a> and <a href="https://services.sfmta.com/arcgis/rest/services/DataSF/master/MapServer/54">lanes</a>. That table gives a lower level when traffic is light, and residential streets get it.</p>
<p>With our network, each block gets a rating from its role. The plan sorts its shared streets into Levels I to III.</p>
<table>
<thead><tr><th>Role</th><th>Rating with our network</th></tr></thead>
<tbody>
<tr><td>Any role, where the plan puts a separated bikeway</td><td>1.</td></tr>
<tr><td>Through</td><td>Today's rating.</td></tr>
<tr><td>Local</td><td>The mixed traffic table, with light traffic. We assume every local street gets diverters, barriers such as posts or planters that make cars turn while bikes go straight, to keep through drivers off it. One lane each way at 25 mph is 1, and at 30 mph 2. Two lanes each way is 3 or more.</td></tr>
<tr><td>Bike, shared in the plan, off a Muni line</td><td>1, as a Slow Street with filters, when it has one lane each way. The plan calls its Level I and II shared streets "All Ages and Abilities". Two lanes each way follow the next row.</td></tr>
<tr><td>Bike, other shared streets</td><td>The mixed traffic table, without the light traffic level. That covers shared streets on a Muni line and the plan's Level III streets, which "manage motor vehicle speed not volume".</td></tr>
<tr><td>Bike, undecided in the plan</td><td>As a local street.</td></tr>
</tbody>
</table>
<p>We never rate a block worse than today. When you change a street's role, the map rerates it with the same rules. The one exception is a Slow Street you make a through street: it stops being a Slow Street, so its blocks take their rating in SFMTA's index instead of 1. The ratings don't use car counts.</p>

<h2>Connected Commutes</h2>
<p>We count jobs held by San Francisco residents in San Francisco, from the Census Bureau's <a href="https://lehd.ces.census.gov/data/lodes/LODES8/ca/od/">LODES 2023</a> data. Each job is one commute, so someone with two jobs counts twice. Each has a home and a work Census block group, an area of a few city blocks. The Biking and Rolling Plan doesn't define a connected commute, so we start from the <a href="https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-connectivity.pdf">2012 report's</a> definitions.</p>
<p>The report counts commutes of half a mile to 6 miles. We keep its half-mile floor and end the window at a 30-minute e-bike ride. At 13.6 mph (21.9 km/h), the average e-bike speed in <a href="https://www.swissinfo.ch/eng/various/e-bike-riders-regularly-break-speed-limit-in-residential-areas/89734992">ETH Zurich's GPS study of 17,000 rides</a>, that's ${SUMMARY.bike_max_mi.toFixed(1)} miles (Maurer and others, Journal of Cycling and Micromobility Research, 2025, as swissinfo.ch reported it on July 25, 2025). The study measured speed along stretches of route, and whole trips door to door were slower, so ${SUMMARY.bike_max_mi.toFixed(1)} miles is on the long side. It doesn't adjust for hills, and neither do we.</p>
<p>We count about ${sig2(SUMMARY.commuters_in_window)} commutes, ${pc(SUMMARY.commuters_in_window / SUMMARY.sf_to_sf_jobs)} of the jobs SF residents hold in SF. That includes about ${sig2(SUMMARY.no_route)}, to or from Treasure Island, with no route on city streets, which we count as not connected. We leave out about ${sig2(SUMMARY.left_out.under_half_mile)} commutes under half a mile, ${sig2(SUMMARY.left_out.over_the_window)} over ${SUMMARY.bike_max_mi.toFixed(1)} miles, and ${sig2(SUMMARY.left_out.inside_one_block_group)} inside one block group.</p>
<p>A commute is connected when a route on only level 1 or 2 streets is less than 25% longer than the shortest, or less than 1,760 feet (a third of a mile) longer, whichever allows more. One Census block stands for all the homes in a block group, and one for all its jobs: the block closest to the rest. That's our approximation, not anyone's real address. As in the 2012 report, a trip can use any corner around its block, so someone on a busy street can walk their bike to a calmer corner. Counting from every home block to every work block gives nearly the same share with our network, ${pc(E.network / E.window)} against ${pc(SUMMARY.connected_network / SUMMARY.commuters_in_window)}. We don't give results by neighborhood, because one block can be a poor stand-in for a single area.</p>
<p>A stressful crossing breaks a route too, by the 2012 report's table: where a side street meets a street with six lanes, four at 35 mph, or up to three at 40 mph, and there's no traffic signal. That covers ${SUMMARY.stressful_crossings} blocks. A stop sign or a median doesn't help in our version.</p>
<p>The range beside each count shows how much rests on getting to a calm street. The low end counts a trip only if its home and work blocks each have a calm side. The high end lets it go one more block on any street.${MARKET.about ? ` ${MARKET.about}` : ""}</p>

<h2 id="comfort">Comfortable Trips to Daily Places</h2>
<p>The table on the <a href="/transportation/street-roles">map page</a> uses the comfort score from ${pathShown("/transportation/how-residents-travel/about") ? `<a href="/transportation/how-residents-travel/about">How Residents Travel</a>` : "How Residents Travel"}, on the same trips: every resident's ride of up to ${P.short_min} minutes to the nearest grocery store, library, park, commercial district, elementary school and high school. Each block gets the share of people who'd be comfortable biking it, a ride scores as its least comfortable block on its best route within the time limit, and the table gives the residents expected to be comfortable. That's an expected count, not a head count: 100 residents whose route scores 42% count as 42. For each kind of place, today's count is How Residents Travel's.</p>
<p>The figure averages six counts, one for each kind of place, and weights each by its share of the weekday trips SF residents make to them: commercial districts ${pc(WT.commercial.weight)}, parks ${pc(WT.park.weight)}, grocery stores ${pc(WT.grocery.weight)}, libraries ${pc(WT.library.weight)}, elementary schools ${pc(WT.elementary.weight)} and high schools ${pc(WT.high.weight)}. The shares start from <a href="${TRIP_WEIGHTS.sources.bats.url}">MTC's 2023 Bay Area Travel Study</a> (Table 32), which gives SF residents' trips by purpose on Tuesdays, Wednesdays and Thursdays, so it leaves out weekend trips to parks and shops. The <a href="${TRIP_WEIGHTS.sources.nhts.url}">2017 National Household Travel Survey</a> and the <a href="${TRIP_WEIGHTS.sources.groceries.url}">American Time Use Survey</a> split those purposes further, for dense parts of the SF and Oakland metro and for the whole country. Library trips come from <a href="${TRIP_WEIGHTS.sources.sfpl.url}">San Francisco Public Library's own count</a>, 4,315,363 visits in the year to June 2025. Two splits are our choice. Trips for exercise stand in for park visits, because the travel surveys count parks together with outings such as movies and museums. And a trip to a commercial district is any shopping trip except groceries, so hardware stores and pharmacies count.</p>
<p>Two of these move one street's result the most: what counts as a commercial district, and how many trips go to libraries. Making Page Street a through street lowers the count by about ${sig2(PAGE)}. With hardware stores and pharmacies left out it's about ${sig2(PAGE_A)}, and with restaurants, pizza and coffee added it's about ${sig2(PAGE_C)}. With library trips at half to one and a half times the library's count, it's about ${CASES.library.map(sig2).join(" to ")}. With all our choices varied together, parks and groceries too, Page Street's figure runs from about ${CASES.choices.loss.map(sig2).join(" to ")}, today's count from ${CASES.choices.today.map(sig2).join(" to ")}, and the count with our network from ${CASES.choices.network.map(sig2).join(" to ")}.</p>
<p>We don't give a walking figure. The build counts every walk of ${P.short_min} minutes or less as comfortable, whatever it crosses, so it can only say who has places nearby.</p>
<p>With our network, each street's role changes what the score reads. Local streets carry ${chg(F.local)} less traffic, the median inside London's low traffic neighborhoods, and through streets ${chg(F.through)} more, the median on their boundary roads (Thomas and Aldred 2024, as <a href="https://researchonline.lshtm.ac.uk/id/eprint/4676732/1/Furlong-etal-2025-Low-traffic-neighbourhoods.pdf">Furlong and others, 2025</a>, report it). A shared bike street with one lane each way, off a Muni line and posted 25 mph or less, becomes a Slow Street, with ${chg(F.slow_street)} less traffic and cars ${F.slow_street_mph_cut} mph slower where SFMTA counted them (elsewhere it takes a 15 mph limit, as every Slow Street does in the score), as on SF's own Slow Streets (<a href="https://www.sfmta.com/sites/default/files/reports-and-documents/2023/12/2023_slow_streets_evaluation_report_accessible.pdf">SFMTA's 2023 evaluation</a>), and it's scored as a Slow Street in <a href="https://www.sfmta.com/media/36093/download?inline">SFMTA's 2023 survey</a>. Where the plan puts a separated bikeway, the block gets a lane with flexible posts. We have no measured speed change for filtered local streets, so their speed stays as it is.</p>
<p>When you make a Slow Street a through street, the comfort score puts back the cars SFMTA counted before it was one, where its <a href="https://www.sfmta.com/sites/default/files/reports-and-documents/2023/12/2023_slow_streets_evaluation_report_accessible.pdf">2023 evaluation</a> gives counts from before and from 2023. In cars a day, those are ${COUNTED.map(([n, [a, b]]) => `${n} ${a.toLocaleString("en-US")} and ${b.toLocaleString("en-US")}`).join(", ")}. That's what the street carried, not a forecast. The other Slow Streets weren't counted both times, so they take the average change on SF's Slow Streets, about ${BACK} times today's cars. So these streets are scored on two bases, SFMTA's own counts for some and the average for the rest, and a counted street's result can't be ranked against an uncounted one's.</p>
<p>With our network, connected commutes reach ${(SUMMARY.connected_network / SUMMARY.connected_today).toFixed(1)} times today's count while this figure grows ${pc(COMFORT.figures.bike.network / COMFORT.figures.bike.today - 1)}, because the two measure different things. A commute counts when every block is rated 1 or 2, so fixing one stressful block can connect the whole route. The comfort score is the share of all adults who'd be comfortable, including people who never bike. In <a href="https://www.sfmta.com/media/36093/download?inline">SFMTA's 2023 survey</a> of 1,000 residents, 53% never use a bike, scooter or similar device, and 20% were very uncomfortable on every kind of bike facility or unable to use one.</p>
<p>The 2012 report and our comfort score also disagree about quiet streets. The report rates them low stress, while we estimate 42% of SF adults would be comfortable on one shared with cars, from <a href="https://doi.org/10.25338/B8KG77">UC Davis video ratings</a> weighted to match SF. The survey puts a Slow Street at 55% and a lane with flexible posts at 74%. With our network, about ${pc(ridesUnder(50).share)} of these rides still use a block where under half would be comfortable. So the commute count says where a low-stress route exists, not how many people would ride it.</p>
<p>When you change a street's role, the page counts residents again in your browser, the same way, and compares the result with our network, not with today. So making a planned Slow Street local can lower the count while the street stays as comfortable as it is today: what's lost is the gain our network plans there. The card says when that's the case.</p>
<p>Every trip can switch to its new best route, or to another place of the same kind, within the time limit. We set no limit on detours beyond that, so a trip can take a long way round to stay comfortable. Making Page Street a through street lowers the count by about ${sig2(PAGE)}, after allowing for those switches. That rests on where trips start. We place each Census block's residents at its nearest corner, often nearest by only a few feet. If we split them among all the corners nearly as close (within ${TIES.ft} feet), Page Street's figure is about ${sig2(PAGE_TIES)}.</p>
<p>We give no number for a gain under 100 residents, only "slightly more". Making a street like Geary Boulevard local takes about a third of its cars away in our estimate and puts them nowhere, so a gain that small could really be a loss.</p>
<p>The two counts on a card follow different rules, so one can move a lot while the other stays put. A commute counts only when every block is rated 1 or 2, so one block can connect or cut many commutes. Residents count by the comfort score of their route's least comfortable block, which can stay the same when that rating changes. Neither count adds the cars that would move onto a street you make a through street. It also doesn't add the cars a through street would send elsewhere when you make it local or bike. The card says so each time.</p>
<h2>What This Doesn't Show</h2>
<ul>
<li>The two bikeability maps and the comfort figures rate blocks only, not crossings. The connected counts rate crossings with no signal.</li>
<li>Many residential blocks have no traffic count, so they take the typical traffic for their kind of street, and a role's change in traffic moves that typical figure.</li>
<li>The connected counts route bikes both ways on every street, one-way or not, so they run high. The comfort figures ride one-way streets only with traffic, unless there's a lane both ways. Bike paths that aren't in the city's centerlines, such as some in Golden Gate Park, aren't in the network.</li>
<li>SFMTA's <a href="https://services.sfmta.com/arcgis/rest/services/DataSF/master/MapServer/54">lane layer</a> gives lanes in one direction, so we double it on two-way streets. A block with no count gets one lane each way. We don't remove lanes, so a local street with two lanes each way stays level 3 or 4.</li>
<li>A divided street drawn as two lines can have sides with different ratings, and a shortest route takes just one side.</li>
<li>LODES puts a job where the employer reports it, which can be a head office. The connected counts are commutes only; the comfort figures are trips to daily places.</li>
<li>We don't move traffic from a local street onto the streets beside it, so making a street local never lowers our commute count. With every street local, about ${sig2(SUMMARY.connected_all_local)} commutes would connect, more than the ${sig2(SUMMARY.connected_network)} with our network. That comes from what we leave out, and it isn't a better plan. When you make a street through, our estimate doesn't show where the extra cars come from. Every through street that isn't a Slow Street today gets the same ${chg(F.through)} more, whichever streets near it go local.</li>
<li>We don't model buses. We assume diverters on a street with a Muni line let buses pass, so we count no gain or delay for riders.</li>
<li>We ignore hills.</li>
<li>This map is a snapshot of the sources below, read on the dates given.</li>
</ul>
</div>`;
  return page({
    title: "About the Street Roles Map",
    description: "How the Street Roles Map picks each San Francisco street's role, rates traffic stress, counts connected commutes and counts the residents who'd be comfortable biking to daily places.",
    path,
    body,
    sources: SOURCES,
    dataUpdated,
    monthFirst: true,
  });
}
