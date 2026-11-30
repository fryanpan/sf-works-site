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
const [bShort, bCalm, bLow, bHigh] = R.calm.bike.grocery;
const day = ch ? new Date(`${ch.departure.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;

export function render() {
  const body = `<div class="nt-about">
<h1>About the How Residents Travel Data</h1>
<p class="lede">What each map on <a href="/transportation/how-residents-travel">How Residents Travel</a> counts, and what it can't tell you.</p>

<h2>Calm Walks and Rides</h2>
<p>A street block is calm under the rule the <a href="/transportation/street-roles/about">Street Roles Map</a> uses: fewer than 100 cars at the busiest hour, both directions together, and for biking an 85th percentile speed of 20 mph or less. A separated bikeway with curbs, posts or parked cars counts as calm for biking whatever the traffic beside it. A crossing is stressful when you go straight through a corner with no signal, not every approach faces a stop sign, and the average wait for a gap in traffic is over 10 seconds. A calm trip uses only calm blocks and never goes straight through a stressful crossing.</p>
<p>Each resident starts at the corner nearest their census block's center, with residents from the <a href="https://data.sfgov.org/d/p2fw-hsrv">2020 Census</a> (${n(R.residents)} people). A place is reached at the corner nearest it, using the Daily Trips map's <a href="/daily-trips/about">schools, libraries, parks, grocery stores and commercial districts</a>. Schools are public and private (DataSF's private school list, with grades from the state's school file). A school counts as an elementary school when a child can start there by 1st grade, and as a high school when a student can start in 9th grade and stay through 11th. A trip is short when it takes ${P.short_min} minutes or less: walking at ${P.walk_fpm} feet a minute (about ${walkMph} mph) and riding at ${P.ride_mph} mph. The light bar counts residents whose nearest place of that kind is that close on any street, and the dark bar those who can also get to one that close on a calm route. Work is each person's own commute rather than the nearest job: San Francisco jobs held by city residents, by home and work block group, from the <a href="https://lehd.ces.census.gov/data/">Census Bureau's LODES 2023</a> (${n(R.sf_to_sf_jobs)} jobs, all jobs, so someone with two counts twice). We count the ${n(R.commuters)} that leave their home block group. The rest, mostly commutes inside one block group and so the shortest, aren't in the Work bar. The walk from home to the nearest corner, and from a place to its nearest corner, counts toward each trip.</p>
<p>Most side streets have never had their speed measured, so for biking each one gets the chance of being calm that measured streets like it show. We decide every uncertain street at once, one draw a street, ${P.draws} times and give the average. The range is wide: for grocery stores, ${n(bLow)} residents have a calm ride counting only the blocks we know are calm, and ${n(bHigh)} if every block that might be calm is. Walking doesn't use the speed test, so it has no range.</p>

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
<li>The calm test looks at traffic and speed, not at sidewalk width, lighting or how a street feels.</li>
<li>Crime at a stop's corner isn't crime caused by the stop. Stops sit on busy commercial streets, where more people are around at all hours.</li>
</ul>
</div>`;
  return page({
    title: "About the How Residents Travel Data",
    description: "How we count calm walks and rides, night safety, crime at Muni stops, commute modes, trips to City Hall and Muni frequency.",
    path,
    body,
    sources: SOURCES,
  });
}
