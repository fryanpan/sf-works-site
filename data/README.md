# data

Source data the scripts fetched or were given, one folder per source or tool. Most of it is refreshed by the steps in `pipeline/`; each folder's script names its source in its docstring, and some folders carry their own README. Files of 1 MB or more are in Git LFS.

[`datapackage.json`](../datapackage.json) lists the files Part 1 of the white paper uses, with each one's source, license and script. It's at the top of the repo because some of those files are outside `data/`.

    python3 pipeline/transportation-update.py --dry-run    # which steps would refresh what
