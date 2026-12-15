# Rerunning the data

You don't need any of this to build the site. The finished data is already in the repo. Use this page to check our numbers or change how we computed them.

We ran the two biggest jobs on a rented cloud computer. Any Linux computer of the size listed will do.

| Job | What it makes | Computer | Keys | Time |
| --- | --- | --- | --- | --- |
| [Smaller steps](#smaller-steps) | Comfort, traffic and injury maps | A laptop | Telraam, for the comfort map only | Minutes each |
| [Convenience map](#convenience-map) | Trip times from every block | 16 CPUs, 64 GB memory, 100 GB disk | None | About an hour for the morning rush |
| [Muni waits](#muni-waits) | How long riders wait past the timetable | 16 CPUs, 64 GB memory, 100 GB disk | 511 | Allow a few hours for one month |
| [Muni crowding](#muni-crowding) | How full each bus is | A small computer that stays on | 511, Google Cloud | At least 4 weeks |

## Keys

Each is free to sign up for, though Google may charge for heavy use. Never commit one.

| Key | What it's for | Where our scripts look |
| --- | --- | --- |
| [511 token](https://511.org/open-data/token) | Muni's past and live bus data | The file `~/.511token` |
| [Telraam](https://telraam.net) | Hourly traffic counts, for the comfort map | `TELRAAM_API_KEY` |
| [Mapillary](https://www.mapillary.com/developer) | Street photos, to read crosswalk markings | `MAPILLARY_TOKEN` |
| [Google Maps](https://developers.google.com/maps) | Google's base map. Without it, maps use OpenFreeMap | `GOOGLE_MAPS_KEY` |
| Google Cloud | A bucket for the crowding archive | `RT_ARCHIVE_BUCKET`, `GCP_PROJECT` |

## Set up

On Ubuntu 24.04:

```sh
sudo apt-get update
sudo apt-get install -y git-lfs python3.12-venv poppler-utils openjdk-21-jre-headless osmium-tool
git lfs install
cd ~ && git clone https://github.com/fryanpan/sf-works-site.git && cd sf-works-site
python3.12 -m venv ~/.venvs/sf-works-geo
~/.venvs/sf-works-geo/bin/pip install -r pipeline/requirements-geo.txt -r pipeline/requirements-refresh.txt
```

The smaller steps don't need Java or osmium. On a Mac, use `brew install git-lfs python@3.13 poppler`, and `python3.13` for `python3.12`.

Run every command below from the repo's top folder, after setting `P`:

```sh
P=~/.venvs/sf-works-geo/bin/python
```

## Smaller steps

**To see whether a step worked**, check that it ended without an error, such as `CHECK FAILED`. Then run `git diff --stat` to see what changed. City data changes daily, so recent dates and counts can differ from ours.

**Injury map**

```sh
python3 pipeline/transportation-update.py --only osm-drive-network,muni-gtfs,street-safety-crashes,crash-augment,hin-injuries,street-safety-map
```

**Costs**

```sh
python3 analysis/economic-costs/economic_costs.py
```

**Rush-hour traffic map.** Run the injury map first. The first step reads road data from SFCTA's server, which timed out in our test from GitHub's computers. If that happens, try again from another network.

```sh
$P tools/street-safety/hin-cut-through.py
$P tools/street-safety/side-street-traffic.py --no-shot
```

**How Residents Travel.** Run the injury map first.

```sh
$P tools/travel/walk-inputs.py
$P tools/travel/residents-travel.py
```

**Comfort map.** You need a [Telraam](https://telraam.net) key, since we can't share the hourly counts it uses.

```sh
TELRAAM_API_KEY=<your-key> $P tools/street-safety/telraam-sf.py --update
$P tools/travel/comfort-map.py --factors
$P tools/travel/comfort-map.py --site
```

The [refresh](../pipeline/README.md) that runs daily can also run any one step:

```sh
python3 pipeline/transportation-update.py --dry-run        # list the steps
python3 pipeline/transportation-update.py --only <step>    # run one
```

## Convenience map

This times walking, biking, Muni and driving from every block. Transit uses [R5](https://github.com/conveyal/r5), an open source trip planner.

### 1. Install R5

It needs Java 21, and its own Python packages:

```sh
python3.12 -m venv ~/r5
~/r5/bin/pip install numpy scipy geopandas shapely pyproj pandas r5py==1.1.7
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64   # Ubuntu; only if R5 says "incorrect Java version"
```

### 2. Download the streets and timetables

```sh
curl -fL -o ~/norcal.osm.pbf https://download.geofabrik.de/north-america/us/california/norcal-latest.osm.pbf
osmium extract -b -122.53,37.69,-122.34,37.84 ~/norcal.osm.pbf -o ~/sf.osm.pbf
python3 pipeline/transportation-update.py --only osm-drive-network,muni-gtfs,rail-gtfs
```

The street map is about 630 MB from OpenStreetMap. The last line gets Muni, BART and Caltrain timetables.

### 3. Run it

```sh
export PYTHONHASHSEED=0
MAP=tools/travel/convenience-map.py
MUNI=$PWD/.cache/muni-gtfs/muni_gtfs-current.zip
$P $MAP --high-schools
$P $MAP --assigned-schools
$P tools/travel/convenience-map-rerun.py --periods am --from routes --cores 16 --caches none \
  --r5-python ~/r5/bin/python --osm ~/sf.osm.pbf --gtfs $MUNI \
  --gtfs-sha $(sha256sum $MUNI | cut -c1-16) --gtfs-fetched $(date +%F) \
  --osm-timestamp $(osmium fileinfo -g header.option.osmosis_replication_timestamp ~/norcal.osm.pbf)
```

Our map covers four times of day. Use `--periods am,pm,md,ev` for all of them. R5 uses about 3.6 GB of memory per worker. Add `--r5-workers 3` on a smaller computer.

### 4. Check it

```sh
$P $MAP --check          # the totals add up
$P $MAP --html --site    # write the website's files
git diff --stat out/convenience-map site/data/convenience-map
```

Results go in `out/convenience-map/`, and logs in `scratch/runs/convenience-map-rerun/`. Expect small differences from ours, since Muni's timetable and the street map have changed. Ours used Muni's timetable from November 15, 2026.

## Muni waits

511 keeps a record of when every Muni bus reached every stop. This downloads one month and measures the waits.

```sh
mkdir -p ~/muni-511/history && cd ~/muni-511
S=~/sf-works-site/tools/muni/muni-ewt
P=~/.venvs/sf-works-geo/bin/python
M=2026-10
H=history/regional-$M-so-sf

$P $S/pull_all.py $M $M                    # download, 380 to 625 MB
mkdir -p ewt/stops ewt/stophours ewt/stoppeak ewt/daily
$P $S/dist_table.py history ewt/ref
$P $S/ewt_month.py $H ewt $M
$P $S/trip_time.py $H ewt $M --tables ewt/ref
$P $S/ewt_stops.py ewt/hourly/$M.parquet ewt/stops/$M.csv
$P $S/ewt_stop_hours.py ewt/hourly/$M.parquet ewt/stophours/$M.csv.gz ewt/stops/$M.csv
$P $S/ewt_stop_peak.py ewt/hourly/$M.parquet ewt/stoppeak/$M.csv.gz ewt/stophours/$M.csv.gz
$P $S/ewt_daily.py ewt/hourly/$M.parquet ewt/seg/$M.parquet ewt/daily/$M.csv
$P $S/ontime_month.py $H ewt $M
```

**To check it**, compare your waits with ours:

```sh
diff ewt/stops/$M.csv ~/sf-works-site/data/muni-ewt/stops/$M.csv
```

- **More months:** `pull_all.py 2022-01 2026-10` gets them all. It keeps under 511's hourly limit, so it takes most of a day.
- **Gaps:** 511 has no Muni timetable for August to December 2022. Its records are incomplete from November 2024 to March 2025.
- **The full history:** `rerun_all.py` rebuilds every month, but it needs older files that 511 and Muni no longer offer. Use the steps above for later months.

## Muni crowding

511 says how full each bus is right now, but doesn't keep a history. So you have to save it as it goes by.

1. Make a small Linux virtual machine on Google Cloud, with a storage bucket it can write to.
2. Follow [Set up](#set-up), and save your 511 token in `~/.511token`.
3. Start saving:

```sh
cd ~/sf-works-site
RT_ARCHIVE_BUCKET=<your-bucket> GCP_PROJECT=<your-project> bash tools/muni/rt-archive/vm-setup.sh
systemctl --user list-timers 'rt-archive-*'     # the timers should be listed
```

It asks 511 about 50 times an hour. The limit is 60, so don't download other 511 data with the same token.

After four weeks, run the [convenience map](#convenience-map), then make the charts' data:

```sh
cd ~/sf-works-site
P=~/.venvs/sf-works-geo/bin/python
mkdir -p ~/muni-511/history      # the script checks for this folder
$P -I tools/muni/muni-ewt/crowding_update.py
$P tools/muni/muni-ewt/muni_peak_data.py
$P tools/muni/crowded-commutes.py --legs out/convenience-map/muni-legs.json \
  --routes out/convenience-map/routes.json --high-schools out/convenience-map/high-schools.json
git diff --stat data/muni-ewt/optimizer site/data
```

Your numbers will cover different weeks than ours, so expect a similar pattern, not the same counts.

## Through traffic

The [results](../data/extract/through-traffic) are in the repo, and the [script](../tools/street-safety/through-traffic.py) explains the method. Its three raw inputs are public downloads, about 490 MB in all. Each has a fetch script that downloads it into `scratch/` and checks it against [inputs-manifest.json](../data/extract/through-traffic/inputs-manifest.json):

```sh
python3 tools/street-safety/through-traffic-fetch-mtc.py     # MTC Travel Model 1.6, 2023 run: trips, land use, zones
python3 tools/street-safety/through-traffic-fetch-lodes.py   # LEHD LODES 8, California, 2024
python3 tools/street-safety/through-traffic-fetch-champ.py   # SF-CHAMP's network from api.sfcta.org
```

A file whose checksum has changed stops the script and keeps the old copy. The routing itself runs on a cloud computer; the script's docstring gives its stages.
