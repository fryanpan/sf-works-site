# data

Source data the scripts fetched or were given, one folder per source or tool. Most of it is refreshed by the steps in `pipeline/`; each folder's script names its source in its docstring, and some folders carry their own README. This page covers the folders that don't. Files of 1 MB or more are in Git LFS.

[`datapackage.json`](../datapackage.json) lists the files Part 1 of the white paper uses, with each one's source, license and script. It's at the top of the repo because some of those files are outside `data/`.

The folders Part 1 uses most:

| Folder | Holds |
| --- | --- |
| `extract/` | One folder per source, trimmed to what the scripts read: the census, traffic counts, crossing markings, SF-CHAMP's car speeds, speed cameras and others |
| `muni-ewt/` | Muni's waits, crowding and on-time records, by line, stop and hour |
| `convenience-map/` | Parking at each library, and which elementary schools feed each middle school |
| `full-map/` | The places the maps time trips to, and where transit trips start |
| `street-grades/` | How steep each block is |
| `slow-streets/` | Traffic and speeds on Slow Streets, from SFMTA's evaluations |
| `sfusd-residence/` | How many of each public school's students live in each ZIP code |

    python3 pipeline/transportation-update.py --dry-run    # which steps would refresh what
