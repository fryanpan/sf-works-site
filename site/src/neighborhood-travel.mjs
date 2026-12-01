// What "How Residents Travel: One City, Many Neighborhoods" and its About page
// share: the tract data, each measure's label, format, colour range and
// one-line source, and the sources list.
//
// The data is site/data/neighborhood-travel.json, written by
// tools/travel/neighborhood-travel.py, which documents every measure's definition
// and runs the checks.

import fs from "node:fs";
import nodePath from "node:path";

const readData = (f) => JSON.parse(fs.readFileSync(nodePath.join(import.meta.dirname, "..", "data", f), "utf8"));
export const D = readData("neighborhood-travel.json");
// The article's added measures: comfortable trips to daily places, City Hall by bike and car, and crime at Muni stops
// (tools/travel/residents-travel.py), and the Daily Trips map's block data for Muni frequency near home.
export const R = readData("residents-travel.json");
const DT = readData("daily-trips.json");

// City Hall by bike and by car, in the tract order of D (residents-travel.py writes them in that order).
if (R.city_hall.geoid.join() !== D.geoid.join()) throw new Error("residents-travel.json's tracts aren't neighborhood-travel.json's");
D.metrics.cityhall_bike = R.city_hall.bike;
D.metrics.cityhall_car = R.city_hall.car;

// Muni near home: the most frequent route at a stop within a quarter mile on foot, 7 to 9 AM, per block (Daily
// Trips: 5, 10 or 0 for less often or none). Per tract, the share of residents with one every 5 minutes.
export const MUNI_BANDS = (() => {
  const n = { 5: 0, 10: 0, 0: 0 };
  const byTract = new Map();
  DT.pop.forEach((p, i) => {
    const b = DT.muni[i];
    n[b] += p;
    const t = DT.geoid[i].slice(0, 11);
    const a = byTract.get(t) || [0, 0];
    a[0] += p; if (b === 5) a[1] += p;
    byTract.set(t, a);
  });
  D.metrics.muni5 = D.geoid.map((g) => { const a = byTract.get(g); return a && a[0] ? Math.round(1000 * a[1] / a[0]) / 1000 : null; });
  return { every5: n[5], every10: n[10], less: n[0], residents: DT.residents, schedule: DT.asof.schedule };
})();

const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const month = (ym) => `${MON[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const a = (href, text) => `<a href="${href}">${text}</a>`;
const ACS = (t) => a(`https://data.census.gov/table?q=${t}&g=050XX00US06075$1400000`, `Census ACS 2020 to 2024, table ${t}`);
const MODE_SRC = `${ACS("B08301")}, workers 16 and over.`;
const GAP_SRC = "Distance of the best bike route off the all-ages network. We did the routing.";

// [key, panel title, format, group, one-line source, button label]. Formats: pct (a 0 to 1 share), dec (one decimal), min (minutes), ft (feet).
export const MEASURES = [
  ["mode_car", "Drive to work", "pct", "work", MODE_SRC, "Drive to work"],
  ["mode_transit", "Take transit to work", "pct", "work", MODE_SRC, "Transit to work"],
  ["mode_bike", "Bike to work", "pct", "work", MODE_SRC, "Bike to work"],
  ["mode_walk", "Walk to work", "pct", "work", MODE_SRC, "Walk to work"],
  ["mode_wfh", "Work from home", "pct", "work", MODE_SRC, "Work from home"],
  ["zero_car", "Households without a car", "pct", "cars", `${ACS("B25044")}.`, "No car at home"],
  ["vmt", "Car miles per resident a weekday", "dec", "cars", `${a("https://services3.arcgis.com/i2dkYWmb4wHvYPda/arcgis/rest/services/mtc_vmt_home_work_pba2050p/FeatureServer/0", "MTC's 2023 travel model")}, trips that start or end at home.`, "Car miles a day"],
  ["hurt", "People hurt in traffic a year, per 1,000 residents", "dec", "safety", `${a("https://data.sfgov.org/d/nwes-mmgh", "Police crash reports")}, ${month(D.asof.injuries.from)} to ${month(D.asof.injuries.to)}.`, "People hurt"],
  ["hin", "Streets on the High Injury Network", "pct", "safety", `${a("https://www.sfmta.com/en/node/45244", "SFMTA and SFDPH's 2024 network")}.`, "High Injury Network streets"],
  ["night", "Feel unsafe walking alone at night", "pctw", "safety", `${a("https://data.sfgov.org/d/nufj-bfbw", "City Survey")} 2023, by neighborhood.`, "Unsafe at night"],
  ["ewt", "Extra wait for Muni at the nearest frequent stop", "min1", "muni", `${a("https://511.org/open-data/transit", "511's Muni arrival records")}, ${month(D.asof.muni_wait[0])} to ${month(D.asof.muni_wait[1])}.`, "Extra Muni wait"],
  ["cityhall_muni", "Minutes to City Hall by Muni", "min", "muni", `${a("https://www.sfmta.com/reports/gtfs-transit-data", "SFMTA's schedule")}, leaving 8 to 9 AM.`, "City Hall by Muni"],
  ["cityhall_walk", "Minutes to City Hall on foot", "min", "muni", "Walking at 2 mph on OpenStreetMap's streets.", "City Hall on foot"],
  ["cityhall_bike", "Minutes to City Hall by bike", "min", "muni", "Riding at 10 mph on any street. We did the routing.", "City Hall by bike"],
  ["cityhall_car", "Minutes to City Hall by car", "min", "muni", `${a("https://api.sfcta.org/api/inrix_rt_hourly_exp?date=eq.2026-09&period=eq.8", "SFCTA's morning speeds")}, plus 3 minutes to park.`, "City Hall by car"],
  ["muni5", "Muni every 5 minutes near home", "pct", "muni", `${a("https://www.sfmta.com/reports/gtfs-transit-data", "SFMTA's schedule")}, 7 to 9 AM.`, "Muni every 5 minutes"],
  ["grocery", "Minutes on foot to the nearest grocery store", "min", "errands", `${a("https://www.openstreetmap.org/copyright", "OpenStreetMap")} stores, walking at 2 mph.`, "Walk to a grocery"],
  ["gap_ggp", "Bike gap to Golden Gate Park", "ft", "gaps", GAP_SRC, "Bike gap: Golden Gate Park"],
  ["gap_ferry", "Bike gap to the Ferry Building", "ft", "gaps", GAP_SRC, "Bike gap: Ferry Building"],
  ["gap_bart", "Bike gap to the nearest BART station", "ft", "gaps", GAP_SRC, "Bike gap: nearest BART"],
  ["gap_caltrain", "Bike gap to the nearest Caltrain station", "ft", "gaps", GAP_SRC, "Bike gap: nearest Caltrain"],
  ["gap_lungfung", "Bike gap to Lung Fung Bakery", "ft", "gaps", GAP_SRC, "Bike gap: Lung Fung Bakery"],
].filter(([k]) => D.metrics[k]);

// What each panel's number counts, under its name.
export const UNITS = {
  mode_car: "share of workers, carpools included", mode_transit: "share of workers", mode_bike: "share of workers", mode_walk: "share of workers",
  mode_wfh: "share of workers", zero_car: "share of households", vmt: "per resident, trips from or to home, modeled", hurt: "a year per 1,000 residents",
  hin: "share of street length", night: "share of residents, by neighborhood", ewt: "beyond the schedule, nearest frequent stop",
  cityhall_muni: "minutes, leaving 8 to 9 AM", cityhall_walk: "minutes at 2 mph", cityhall_bike: "minutes at 10 mph",
  cityhall_car: "minutes, with parking", muni5: "share of residents, a stop within a quarter mile", grocery: "minutes at 2 mph",
  gap_ggp: "bike route off the network", gap_ferry: "bike route off the network", gap_bart: "bike route off the network",
  gap_caltrain: "bike route off the network", gap_lungfung: "bike route off the network, 1823 Clement St",
};

export const GROUPS = [
  ["work", "How Workers Get to Work"],
  ["cars", "Cars"],
  ["safety", "Safety"],
  ["muni", "Muni and Walking"],
  ["errands", "Errands"],
  ["gaps", "Gaps in the All-Ages Bike Network"],
];

// The one categorical view: a map per way to work, on one shared scale.
export const MODES = MEASURES.filter((m) => m[3] === "work").map((m) => m[0]);
export const MAX_SHOWN = 4;
export const DEFAULT = { view: "modes", show: [] };

// Each measure's colour range: 0 to its 95th percentile across tracts, rounded up to two figures, so one
// outlier tract doesn't wash out the rest. The mode maps share the highest of their five.
const nice = (v) => {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)) - 1);
  return Math.ceil(v / p) * p;
};
const p95 = (vals) => {
  const s = vals.filter((v) => v != null).sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))];
};
export const RANGE = Object.fromEntries(MEASURES.map(([k]) => [k, nice(p95(D.metrics[k]))]));
const modeHi = Math.max(...MODES.map((k) => RANGE[k]));
for (const k of MODES) RANGE[k] = modeHi;

// Citywide: the published county figure where the data carries one, else the resident-weighted mean of tracts.
export const CITY = Object.fromEntries(MEASURES.map(([k]) => {
  if (D.city[k] != null) return [k, D.city[k]];
  let n = 0, s = 0;
  D.metrics[k].forEach((v, i) => { if (v != null) { n += D.pop[i]; s += v * D.pop[i]; } });
  return [k, n ? s / n : null];
}));

// One calm sequential ramp, light to dark with the value (Observable's blues, as the whitepaper's maps used).
export const RAMP = ["#eef3fb", "#c6dbef", "#9ecae1", "#6baed6", "#3a87c0", "#1f5fa3"];
export const NONE = "#e4e7eb";

const lastDay = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
// The oldest read among the live sources (crashes, High Injury Network, street centerlines), so the page's
// "Data updated" line never claims newer data than one of its maps holds.
// The article's live sources are the crime reports and the street data the comfort score reads; its "Data updated" line gives the
// older of their reads, so it never claims newer data than one of its figures holds.
export const READ = [R.crime.read, R.comfort_basis.data_read].filter(Boolean).map((d) => String(d).slice(0, 10)).sort().slice(0, 1);

export const SOURCES = [
  { label: "U.S. Census Bureau, American Community Survey 2020-2024 5-year, tables B01003 and B08301, by tract (via Census Reporter)", href: "https://api.censusreporter.org/1.0/data/show/acs2024_5yr?table_ids=B01003,B08301,B25044&geo_ids=140|05000US06075", read: "2026-11-17" },
  { label: "U.S. Census Bureau, American Community Survey 2024 1-year, table B08301, San Francisco County", href: "https://data.census.gov/table/ACSDT1Y2024.B08301?g=050XX00US06075", read: "2026-09-24" },
  { label: "DataSF, Census 2020: Census Tracts for San Francisco", href: "https://data.sfgov.org/d/sevw-6tgi", read: D.asof.tracts_read },
  { label: "DataSF, Census 2020: Blocks for San Francisco (residents per block)", href: "https://data.sfgov.org/d/p2fw-hsrv", read: "2026-09-22" },
  { label: "U.S. Census Bureau, LEHD Origin-Destination Employment Statistics (LODES 8), 2023, San Francisco residents who work in San Francisco", href: "https://lehd.ces.census.gov/data/", read: "2026-11-28" },
  { label: "SF Works comfort score, on the Street Roles Map's street data (DataSF street centerlines and speed surveys, SFMTA traffic lanes, counts and bikeways)", href: "/transportation/street-roles/about", read: R.comfort_basis.data_read },
  { label: "DataSF, Sidewalk Widths (SFMTA, 2014)", href: "https://data.sfgov.org/d/4g86-grxu", read: R.walk_inputs.read["4g86-grxu"] },
  { label: "DataSF, On-Street Parking Census (SFMTA, 2008 to 2014)", href: "https://data.sfgov.org/d/9ivs-nf5y", read: R.walk_inputs.read["9ivs-nf5y"] },
  { label: "DataSF, San Francisco Street Tree Inventory (Public Works)", href: "https://data.sfgov.org/d/tkzw-k3nq", read: R.walk_inputs.read["tkzw-k3nq"] },
  { label: "SFMTA, Residential Permit Parking Evaluation and Reform Project, Table 3, parking occupancy by survey route", href: "https://www.sfmta.com/media/10164/download", read: "2026-11-30" },
  { label: "EMC Research for SFMTA, 2023 survey of residents' comfort on bike facilities", href: "https://www.sfmta.com/media/36093/download?inline", read: "2026-11-29" },
  { label: "S. U. Jensen, Pedestrian and Bicycle Level of Service on Roadway Segments (2007), and at Intersections, Roundabouts and other Crossings", href: "https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf", read: "2026-11-29" },
  { label: "DataSF, Police Department Incident Reports: 2018 to Present", href: "https://data.sfgov.org/d/wg3w-h783", read: R.crime.read, through: R.crime.to },
  { label: "City Controller's Office, City Survey 2023 (DataSF)", href: "https://data.sfgov.org/d/nufj-bfbw", read: "2026-11-17" },
  { label: "DataSF, Analysis Neighborhoods (outlines for the City Survey map)", href: "https://data.sfgov.org/d/j2bu-swwd", read: "2026-11-27" },
  { label: "SFMTA, GTFS Transit Data (the Muni schedule)", href: "https://www.sfmta.com/reports/gtfs-transit-data", read: "2026-11-17" },
  { label: "SFCTA, INRIX speeds on Congestion Management Program segments, September 2026, 8 to 9 AM", href: "https://api.sfcta.org/api/inrix_rt_hourly_exp?date=eq.2026-09&period=eq.8", read: "2026-10-08" },
  { label: "California Department of Education, Public Schools and Districts data file", href: "https://www.cde.ca.gov/ds/si/ds/pubschls.asp", read: "2026-09-22" },
  { label: "DataSF, City Facilities (library branches)", href: "https://data.sfgov.org/d/nc68-ngbr", read: "2026-09-22" },
  { label: "DataSF, Recreation and Parks Properties", href: "https://data.sfgov.org/d/gtr9-ntp6", read: "2026-11-11" },
  { label: "DataSF, Zoning Map – Zoning Districts", href: "https://data.sfgov.org/d/3i4a-hu95", read: "2026-11-10" },
  { label: "OpenStreetMap contributors: streets, paths, drivable streets and grocery stores", href: "https://www.openstreetmap.org/copyright", read: "2026-11-17" },
];
