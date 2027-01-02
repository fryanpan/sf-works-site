"""What the gap between buses costs a trip before its first ride: GAP_COST minutes of riding for each minute between
buses, with no cap. One constant for every Muni tool that counts a first wait.

Bryan, 2026-12-31: a bus every 5 minutes is far more convenient than one every 20, even for riders who know the
timetable, since with the second you plan around it. The figure covers both the wait at the stop and that planning, so it takes the place of a
first wait and nothing is added on top for either. Transfers and late or bunched buses count as they did.

The value is borrowed: European studies of short city bus trips put it at 0.5 to 0.78 (Wardman and others' review of time
multipliers, https://eprints.whiterose.ac.uk/id/eprint/225392/, 0.65 for bus commuters on the shortest trips, Table 6; the 2016
meta-analysis, https://eprints.whiterose.ac.uk/id/eprint/104595/, 0.78 the raw urban average). Results are tested at both ends.

R5 has riders reach the stop at any minute, so its minutes already hold half the gap. extra() is what the rule adds to
that, so at 0.5 it adds nothing.
"""
GAP_COST = 0.65
GAP_COST_LOW, GAP_COST_HIGH = 0.5, 0.78


def extra(half_gap, cost=GAP_COST):
    """Minutes to add to a trip's R5 minutes. half_gap: the wait R5 has in them, half the gap between buses."""
    return (2.0 * cost - 1.0) * max(0.0, half_gap or 0.0)


def felt_after(before, after, k, line, rides, half_gap, cost=GAP_COST):
    """A trip's minutes with k times the buses on a line, on R5's own base ("before" today, "after" with the buses),
    with the saving from a shorter first gap counted at the rule. rides: today's lines in order. Buses on the trip's first line shorten that gap; R5's
    saving may be smaller, where another line comes along the same street, and the gap can't shorten by more than it.
    Buses on any other line leave the first gap as it is: a transfer's wait is R5's, and a trip that moves to a line it
    doesn't use today keeps R5's saving, since R5 doesn't say what its new first gap is (this counts low)."""
    if after >= before or not rides or rides[0] != line:
        return after
    return after - extra(min((half_gap or 0.0) * (1.0 - 1.0 / k), before - after), cost)
