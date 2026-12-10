"""Corners the maps count as controlled beyond calm-inputs.json's signal_nodes, from DataSF ybh5-27n2's traffic signal
inventory (data/muni-ewt/lever/signals.json, May 2024). Standard library only.

SIGNAL COMPLEXES (tools/travel/convenience-map.py and tools/travel/comfort-map.py). The inventory gives one point and
up to four street names per signal, and calm-inputs.json's signal_nodes marks only one corner of each, so the other
corners of the same signalized junction read as uncontrolled (Hayes St & Larkin St at the 9th/Hayes/Larkin/Market
signal; JFK Dr & Kezar Dr, whose signal the layer files as Kezar "midblock"). A corner within SIGNAL_COMPLEX_FT of a
signal's point where two or more of its streets are two of the signal's named streets is taken as signalized too
(complex_signal_nodes()).

THE COMFORT MAP'S OWN CONTROLS (comfort_controls(); the Fable review of 2026-12-09). The shared
SIGNAL_TYPES (pipeline/crash-augment/street/street_fields.py) keeps SIGNAL and CALTRANS rows only, which the crash
profiles, fix reach and crossing markings rely on, so it stays as it is and the walking grades read their own sets:
  COMFORT_SIGNAL_TYPES  a pedestrian hybrid beacon (CALTRANS - HAWK: drivers get a solid red while people cross) and a
                        signal another agency runs (DALY CITY) are signals for walking.
  BEACON_TYPES          an active rectangular rapid flashing beacon, beacon, flasher or lighted crosswalk. Drivers must
                        yield there as at any crosswalk, and the light makes more of them do it: the crossing waits
                        for a gap with drivers yielding, 80% at a rapid flashing beacon (RRFB_TYPES,
                        comfort_rrfb()) and the marking's rate at any other, and takes a wait grade like any
                        uncontrolled crossing (lib/walk_comfort.py, "beacon" and DRIVERS YIELDING).
Rows typed PENDING or FUTURE aren't built and count as nothing here; MIDBLOCK rows aren't at a corner. Each counted row
goes to the nearest corner within SNAP_FT of its point that one of its streets meets, and to the other corners of the
same junction by the complex rule.
"""
import json
import math
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SIGNALS = os.path.join(os.path.dirname(HERE), "data", "muni-ewt", "lever", "signals.json")

SIGNAL_COMPLEX_FT = 250
SNAP_FT = 100   # calm-inputs.py SIGNAL_SNAP_FT: a row's point to its own corner
SIGNAL_TYPES = ("SIGNAL", "SIGNAL (CONTRACTOR MAINTAINED)")
COMFORT_SIGNAL_TYPES = ("CALTRANS - HAWK", "DALY CITY")
BEACON_TYPES = ("BEACON", "BEACON - RRFB", "BEACON - RRFB/PENDING SIGNAL", "FLASHER", "CALTRANS - FLASHER",
                "LIGHTED CROSSWALK")
RRFB_TYPES = ("BEACON - RRFB", "BEACON - RRFB/PENDING SIGNAL")   # rapid flashing beacons, a higher yield rate

LAT0 = math.radians(37.76)      # tools/travel/residents-travel.py fxy()
FT_PER_DEG_LAT = 364000.0
_SUFFIX = re.compile(r"\b(ST|AVE|AV|DR|BLVD|WAY|HWY|HIGHWAY|PL|TER|RD|LN|CT|CIR|PARK)\b")


def fxy(lon, lat):
    """Feet east and north on a flat plane (residents-travel.py fxy())."""
    return (lon * math.cos(LAT0) * FT_PER_DEG_LAT, lat * FT_PER_DEG_LAT)


def street_key(s):
    """A street name as both the inventory and the centerlines print it, its type word dropped ("HAYES ST", "HAYES")."""
    s = (s or "").upper().replace("BAYSHORE", "BAY SHORE").replace("THE ", "")
    return re.sub(r"\s+", " ", _SUFFIX.sub("", s)).strip()


def read_rows(path=SIGNALS):
    with open(path, encoding="utf-8") as f:
        return json.load(f)   # fail loudly: without it no complex corner is found


def corner_names(B):
    """{corner: street keys meeting it} from streets.json blocks."""
    names = {}
    for i in range(len(B["cnn"])):
        if B["a"][i] != B["b"][i]:
            for p in (B["a"][i], B["b"][i]):
                names.setdefault(p, set()).add(street_key(B["name"][i]))
    return names


class _Grid:
    """Corners by flat-plane feet, for every corner within a radius of a point (distance <= r)."""

    def __init__(self, pts, cell):
        self.cell, self.xy, self.g = cell, {}, {}
        for q, p in enumerate(pts):
            if p:
                x, y = fxy(*p)
                self.xy[q] = (x, y)
                self.g.setdefault((int(x // cell), int(y // cell)), []).append(q)

    def near(self, lon, lat, r):
        x, y = fxy(lon, lat)
        gx, gy, k = int(x // self.cell), int(y // self.cell), int(math.ceil(r / self.cell))
        out = []
        for dx in range(-k, k + 1):
            for dy in range(-k, k + 1):
                for q in self.g.get((gx + dx, gy + dy), ()):
                    d = math.hypot(self.xy[q][0] - x, self.xy[q][1] - y)
                    if d <= r:
                        out.append((d, q))
        return sorted(out)


def _row_streets(r):
    return {street_key(r.get(f)) for f in ("street1", "street2", "street3", "street4")} - {""}


def _usable(r, types):
    return r.get("type") in types and r.get("shape") and "MIDBLOCK" not in _row_streets(r)


def complex_signal_nodes(B, pts, have, rows=None, types=SIGNAL_TYPES):
    """The corners the complex rule signalizes that aren't in have: within SIGNAL_COMPLEX_FT of a signal row's point
    (types), two or more of its streets among the row's. B: streets.json blocks; pts: each corner's (lon, lat) or
    None (residents-travel.py node_xy())."""
    rows = read_rows() if rows is None else rows
    names = corner_names(B)
    grid = _Grid(pts, SIGNAL_COMPLEX_FT)
    out = set()
    for r in rows:
        if r.get("type") not in types or not r.get("shape"):
            continue
        st = _row_streets(r) - {"MIDBLOCK"}
        for _d, q in grid.near(*map(float, r["shape"]["coordinates"]), SIGNAL_COMPLEX_FT):
            if q not in have and len(names.get(q, set()) & st) >= 2:
                out.add(int(q))
    return out


def placed_nodes(B, pts, rows, types):
    """Corners for the built rows of `types`: the nearest corner within SNAP_FT of a row's point that one of its
    streets meets, and every corner the complex rule gives (complex_signal_nodes())."""
    names = corner_names(B)
    grid = _Grid(pts, SNAP_FT)
    out = set()
    for r in rows:
        if not _usable(r, types):
            continue
        st = _row_streets(r)
        for _d, q in grid.near(*map(float, r["shape"]["coordinates"]), SNAP_FT):
            if names.get(q, set()) & st:
                out.add(int(q))
                break
    return out | complex_signal_nodes(B, pts, out, rows, types)


def comfort_controls(B, pts, signal, rows=None):
    """(corners to add to the signal set, beacon corners) for the Comfort Map's walking grades (docstring): every
    signal complex's other corners, pedestrian hybrid beacons and other agencies' signals as signals, and the corners
    of active beacons that aren't signals."""
    rows = read_rows() if rows is None else rows
    signal = set(signal)
    add = complex_signal_nodes(B, pts, signal, rows)
    add |= placed_nodes(B, pts, rows, COMFORT_SIGNAL_TYPES) - signal
    beacon = placed_nodes(B, pts, rows, BEACON_TYPES) - signal - add
    return add, beacon


def comfort_rrfb(B, pts, beacon, rows=None):
    """The beacon corners (comfort_controls()) that have a rectangular rapid flashing beacon, RRFB_TYPES: drivers yield
    there at signal_comfort.YIELD_RRFB rather than at the crosswalk marking's rate (lib/walk_comfort.py, DRIVERS
    YIELDING)."""
    rows = read_rows() if rows is None else rows
    return placed_nodes(B, pts, rows, RRFB_TYPES) & set(beacon)
