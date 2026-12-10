"""The run stamp of a convenience map build: a hash of the trip minutes and shares the page shows, so the route files a
tap draws can be checked against the page's data.

The page's data (site/data/convenience-map/data.json) and the route files (a release archive, too large for git) are
built and published apart. On 2026-12-09 the page had that day's rerun and the route files were two days older, and
nothing said so. So convenience-map.py's write_routes() puts this stamp in the folder's version.json, the pack refuses
a folder whose stamp isn't the page's and copies it to routes.json, and site/src/convenience-run.mjs (the twin of this
file) recomputes it from data.json: site/tests/convenience-routes-run-test.mjs and the site build fail where the two
differ. Words on the page (About, labels) aren't in it, so editing them asks for no new route files.
"""
import hashlib
import math

KEYS = ("geoid", "kinds", "modes", "rows", "tshare")


def _flat(x, out):
    """x as text that Python and JavaScript write alike: every number to a thousandth, as a whole number."""
    if x is None:
        out.append("-")
    elif isinstance(x, (int, float)):
        out.append(str(math.floor(x * 1000 + 0.5)))
    elif isinstance(x, str):
        out.append(x)
    elif isinstance(x, dict):
        out.append("{")
        for k in sorted(x):
            out.append(k)
            _flat(x[k], out)
        out.append("}")
    else:
        out.append("[")
        for y in x:
            _flat(y, out)
        out.append("]")


def run_stamp(d):
    """The run stamp of map.json or the page's data.json, d."""
    out = []
    for k in KEYS:
        out.append(k)
        _flat(d.get(k), out)
    return hashlib.sha256(",".join(out).encode()).hexdigest()[:16]
