#!/usr/bin/env python3
"""The front page's intro-trends chart rebuilds from tracked inputs: tools/street-safety/intro-trends-embed.py's SFPD,
speed camera and Berkeley series pass their quality checks on data/extract/enforcement/, and the published chart's
injury series is the one the script last checked.

    python3 tools/street-safety/tests/test_intro_trends.py

Standard library only. The injury series itself reads DataSF nwes-mmgh, so it is not rerun here.
"""
import importlib.util, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
spec = importlib.util.spec_from_file_location("itr", os.path.join(ROOT, "tools", "street-safety", "intro-trends-embed.py"))
IT = importlib.util.module_from_spec(spec)
spec.loader.exec_module(IT)

monthly = IT.sfpd_monthly()                    # raises CheckFailed on a missing month or a bad TACT version
years, gaps = IT.sfpd_years(monthly)           # raises CheckFailed on a year outside 25% of the Jury's bar
assert min(years) == 2014, sorted(years)[:3]
cy, cam = IT.camera_years()                    # raises CheckFailed on a gap in the camera months
f7 = IT.fig7()                                 # raises CheckFailed on an out-of-range digitized week
assert f7, "no Berkeley series"

page = open(os.path.join(ROOT, "site", "data", "embeds", "intro-core.html")).read()
D = json.loads(re.search(r"const D = (\{.*?\});\n", page).group(1))
assert {y: n for y, n in D["inj"]} == {y: n for y, n in IT.INJURIES_CHECKED.items() if y in dict(D["inj"])}, D["inj"]
assert [y for y, _ in D["inj"]] == sorted(IT.INJURIES_CHECKED)[:len(D["inj"])], D["inj"]

man = json.load(open(os.path.join(ROOT, "data", "extract", "enforcement", "manifest.json")))
for f in man["files"]:
    assert os.path.isfile(os.path.join(ROOT, "data", "extract", "enforcement", f["path"])), f["path"]
print("test_intro_trends: SFPD %d months and %d camera years pass their checks; the front page's injury series matches"
      % (len(monthly), len(cy)))
