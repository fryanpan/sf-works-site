# out

Intermediate outputs the scripts write and other scripts or the site read, one folder per tool. Generated: change the script or its data, never these files. The folders have no README of their own; each file's script is in [`datapackage.json`](../datapackage.json) if Part 1 uses it.

The folders Part 1 uses most:

| Folder | Holds |
| --- | --- |
| `hin-cut-through/`, `block-volume-model/` | Summaries of the rush-hour traffic figures and how well the model fits the counts |
| `convenience-map/` | The convenience map's results before they're packed for the site |
| `neighborhood-travel/` | Each census tract's gaps in comfortable bike routes, and its trip times to City Hall |
| `program-coverage/` | The programs table in Part 1.8 |

    python3 pipeline/transportation-update.py --dry-run
