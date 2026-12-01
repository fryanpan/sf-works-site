// About the data for How Residents Travel: what each tract measure counts, where it comes from, and what it
// can't tell you. tools/travel/neighborhood-travel.py's docstring is the long form; the figures here are read from
// the data file.

import { page } from "../layout.mjs";
import { D, R, MEASURES, MODES, SOURCES, MUNI_BANDS, month } from "../neighborhood-travel.mjs";

export const path = "/transportation/how-residents-travel/about";
export const file = "transportation/how-residents-travel/about/index.html";

const other = Math.round(100 * (1 - MODES.reduce((t, k) => t + D.city[k], 0)));
const n = (v) => Math.round(v).toLocaleString("en-US");
const has = (k) => MEASURES.some((m) => m[0] === k);
const ch = D.asof.city_hall;
const P = R.params;
const walkMph = Math.round((P.walk_fpm * 60) / 5280 * 10) / 10;
const pc = (x) => `${Math.round(100 * x)}%`;
const EMC = R.comfort_basis.emc_share;
const WI = R.walk_inputs;
const WB = WI.blocks;
const day = ch ? new Date(`${ch.departure.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;

export function render() {
  const body = `<div class="nt-about">
<h1>About the How Residents Travel Data</h1>
<p class="lede">What each map on <a href="/transportation/how-residents-travel">How Residents Travel</a> counts, and what it can't tell you.</p>

<h2>Comfortable Walks and Rides</h2>
<p>Each street block gets a comfort score: the share of people who'd be comfortable walking or biking it. It comes from <a href="https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf">Søren Underlien Jensen's models</a>, fitted to over 15,000 ratings of street videos by randomly chosen Danes, run on each block's traffic at the busiest hour, its speed, its number of lanes and its bike facility. For biking, each kind of street takes the share of San Franciscans who said they'd be comfortable on it in <a href="${"https://www.sfmta.com/media/36093/download?inline"}">SFMTA's 2023 survey</a> of 1,000 residents: ${pc(EMC.rigid)} behind a rigid barrier or on a path, ${pc(EMC.flex)} behind flexible posts, ${pc(EMC.paint)} in a painted lane, ${pc(EMC.paint_busy)} in a painted lane on a busy street, ${pc(EMC.slow)} on a Slow Street and ${pc(EMC.shared)} sharing the lane with cars. Jensen's model then ranks blocks within each kind. Walking has no San Francisco survey to match, so its scores are Jensen's as published.</p>
<p>Walking also reads each block's sidewalk width from <a href="https://data.sfgov.org/d/4g86-grxu">SFMTA's 2014 survey</a> (held between about 3 and 15 feet, the widths Jensen's videos showed), its curb parking from <a href="https://data.sfgov.org/d/9ivs-nf5y">SFMTA's parking census</a>, its street trees from <a href="https://data.sfgov.org/d/tkzw-k3nq">Public Works' tree inventory</a>, and whether it has a median. We take ${pc(WI.occupancy)} of curb spaces as filled, the weekday daytime average on the blocks SFMTA counted for its <a href="https://www.sfmta.com/media/10164/download">permit parking review</a> (Table 3). The ${n(WB.sidewalk_class_median[0])} of ${n(WB.all[0])} blocks with no sidewalk width take the typical width for their kind of street.</p>
<p>A crossing with no signal, where not every approach faces a stop sign, gets its own score from <a href="https://trafitec.dk/wp-content/uploads/2023/07/158-Pedestrian-and-Bicycle-Level-of-Service-at-Intersections-Roundabouts-and-other-Crossings.pdf">Jensen's crossing models</a>, from the traffic on the street crossed. A walk pays for every street it crosses to get from one corner of an intersection to another, by the easier crosswalk, so turning onto a busy street and off it again still crosses it. A ride pays for a crossing only where it goes straight through a corner, as the Street Roles Map does. Walking across a street at a signal gets a score from the <a href="https://www.lewis.ucla.edu/wp-content/uploads/sites/2/2014/09/HCM-BICYCLE-AND-PEDESTRIAN-LEVEL-OF-SERVICE-THE-ULTIMATE-WHITE-PAPER.pdf">Highway Capacity Manual's pedestrian model</a>, from the lanes crossed, the traffic and its speed, and the cars turning across, which we turn into a share comfortable using a <a href="https://rosap.ntl.bts.gov/view/dot/93236">national video survey</a> of how people rate crossings. Older walkers who can't get across in the walk and flashing time, set for 3 feet a second, count as not comfortable. Riding straight through a signal gets the same manual's <a href="https://www.lewis.ucla.edu/wp-content/uploads/sites/2/2014/09/HCM-BICYCLE-AND-PEDESTRIAN-LEVEL-OF-SERVICE-THE-ULTIMATE-WHITE-PAPER.pdf">bicycle score</a>, from the traffic on the street you're riding and the width of the street you cross, with a bike lane helping, turned into a share the same way. All-way stops don't lower a trip's score. A trip takes the most comfortable route within ${P.short_min} minutes that's no more than ${P.detour_pct}% or ${n(P.detour_ft)} feet longer than the shortest, whichever allows more, the cap <a href="https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-connectivity.pdf">Mekuria, Furth and Nixon</a> use. That route scores as its least comfortable block or crossing, and the dark bar adds up each resident times their trip's score.</p>
<p>Each resident starts at the corner nearest their census block's center, with residents from the <a href="https://data.sfgov.org/d/p2fw-hsrv">2020 Census</a> (${n(R.residents)} people). A place is reached at the corner nearest it, using the Daily Trips map's <a href="/daily-trips/about">schools, libraries, parks, grocery stores and commercial districts</a>. Schools are public and private (DataSF's private school list, with grades from the state's school file). A school counts as an elementary school when a child can start there by 1st grade, and as a high school when a student can start in 9th grade and stay through 11th. A trip is short when it takes ${P.short_min} minutes or less: walking at ${P.walk_fpm} feet a minute (about ${walkMph} mph) and riding at ${P.ride_mph} mph. The light bar counts residents whose nearest place of that kind is that close on any street. The comfortable route can end at a different place of the same kind, such as another grocery store. Work is each person's own commute rather than the nearest job: San Francisco jobs held by city residents, by home and work block group, from the <a href="https://lehd.ces.census.gov/data/">Census Bureau's LODES 2023</a> (${n(R.sf_to_sf_jobs)} jobs, all jobs, so someone with two counts twice). We count the ${n(R.commuters)} that leave their home block group. The rest, mostly commutes inside one block group and so the shortest, aren't in the Work bar. The walk from home to the nearest corner, and from a place to its nearest corner, counts toward each trip.</p>
<p>Most side streets have never had their speed measured, so a block without a count takes its speed limit times the ratio measured streets of its kind show. Traffic comes from SFMTA's counts where a block has one, and otherwise from the typical figure for its kind of street.</p>

<h2>The Maps</h2>
<p>Each tract map shades San Francisco's ${n(D.geoid.length)} census tracts from the <a href="https://data.sfgov.org/d/sevw-6tgi">2020 Census</a>. Darker means more, and gray means no figure, not zero. Most scales run from 0 to the level 95% of tracts fall under, so a few extreme tracts don't wash out the rest, and tracts above it get the darkest shade, marked + on the key. The tick marks the citywide figure. The five maps of how workers get to work share one scale, and so do the four maps of time to City Hall, which run to 60 minutes, with an hour or more in the darkest shade. A tract with fewer than ${n(D.min_pop)} residents gets no figure for a share of workers.</p>

<h2>What Each Measure Counts</h2>
<ul>
<li><strong>Feel unsafe walking alone at night</strong>: residents who rated their safety walking alone in their neighborhood at night 1 or 2 of 5 in the <a href="https://data.sfgov.org/d/nufj-bfbw">2023 City Survey</a>. We map it by Analysis Neighborhood, the survey's own reporting areas (outlines from <a href="https://data.sfgov.org/d/j2bu-swwd">DataSF</a>), with a margin of error of about 10 points either way. Neighborhoods with fewer than ${R.night.min_answers} answers get no figure.</li>
<li><strong>Crime near Muni stops</strong>: <a href="https://data.sfgov.org/d/wg3w-h783">SFPD incident reports</a> of assault, robbery, rape and weapons offenses from ${R.crime.from} to ${R.crime.to}, one per incident, with supplements and reports outside the city dropped (${n(R.crime.incidents)} reports). SFPD places each report at its nearest intersection, so a report counts at a stop when it lies within ${P.stop_ft} feet of it, which takes in the stop's own corner and sometimes the next one on a short block. Paired stops on opposite sides of a street share most of their reports, so the stop counts on the map don't add up. The stops are the ${n(R.crime.stops.length)} on Muni's frequent lines. The comparison counts the same reports at each of the ${n(R.crime.corners_with_stop + R.crime.corners_without)} corners of the city's street network: ${n(R.crime.corners_with_stop)} have a frequent stop within ${P.stop_ft} feet. Reports are filed days to weeks late, so the newest weeks undercount.</li>
<li><strong>How workers get to work</strong>: the usual way workers 16 and over got to work, from the <a href="https://data.census.gov/table?q=B08301&g=050XX00US06075$1400000">American Community Survey's table B08301</a>, 2020 to 2024. Driving counts driving alone and carpooling. Taxi, motorcycle and other ways (about ${other}%) aren't mapped, so the five shares don't add to 100%. The survey's margins of error are wide for a single tract, and widest for biking: in about half the tracts the margin is as large as the share itself, so read the bike map for its broad pattern, not tract by tract.</li>
${has("cityhall_muni") ? `<li><strong>Minutes to City Hall by Muni</strong>: the median time for trips leaving every minute from 8 to 9 AM on a weekday, from the middle of where a tract's residents live to City Hall's front door. It counts the walk to the stop and the wait, and where walking all the way is faster, we use the walk. It's Muni only, because BART isn't in <a href="https://www.sfmta.com/reports/gtfs-transit-data">SFMTA's schedule</a>. We used the schedule for ${day}, a regular weekday in the one SFMTA publishes for ${ch ? ch.gtfs_calendar.map((d) => month(d)).join(" to ") : ""}.</li>
<li><strong>On foot</strong>: the same trip, walked at 2 mph on OpenStreetMap's streets, the pace our school and daily trip maps use.</li>` : ""}
<li><strong>By bike</strong>: riding time only, with no time to lock up: the shortest ride on the city's streets at ${P.ride_mph} mph, the Daily Trips map's riding speed, with every street allowed, stairways and paths left out, and hills not counted. Treasure Island has no figure, because the Bay Bridge has no bike path into the city.</li>
<li><strong>By car</strong>: the Daily Trips map's car rule: the shortest drive on OpenStreetMap's streets at <a href="https://api.sfcta.org/api/inrix_rt_hourly_exp?date=eq.2026-09&period=eq.8">SFCTA's 13.4 mph morning median speed</a>, adjusted to match Google's drive times, plus 3 minutes to park and walk in. It doesn't model one-way streets or turns.</li>
<li><strong>Muni frequency near home</strong>: for each census block, the most frequent single route at any stop within a quarter mile on foot, 7 to 9 AM on SFMTA's ${MUNI_BANDS.schedule} schedule, from the <a href="/daily-trips/about">Daily Trips map</a>, in four bands by the minutes between buses or trains: 5 or better (12 or more an hour), 6 to 10, 11 to 15, and longer than 15 or no stop that close (${n(R.muni.residents[3])} residents).</li>
</ul>

<h2>What This Doesn't Show</h2>
<ul>
<li>A tract figure is an average. Blocks inside a tract can differ a lot.</li>
<li>Hills aren't counted in the walking or biking figures.</li>
<li>The comfort score doesn't look at lighting, foot traffic or what's along the street. Walking scores run high, because Jensen's walking model rates a sidewalk next to city traffic well, and they haven't been checked against San Francisco ratings. Sidewalk widths are from 2014 and parking counts from 2008 to 2014, so a sidewalk widened or a curb changed since then shows its old layout.</li>
<li>The city doesn't publish signal timing or turn counts, so every signal gets the same cycle and the same share of turning cars.</li>
<li>Crime at a stop's corner isn't crime caused by the stop. Stops sit on busy commercial streets, where more people are around at all hours.</li>
</ul>
</div>`;
  return page({
    title: "About the How Residents Travel Data",
    description: "How we count comfortable walks and rides, night safety, crime at Muni stops, commute modes, trips to City Hall and Muni frequency.",
    path,
    body,
    sources: SOURCES,
  });
}
