"""Refit of a model's traffic volumes to newer counts: one level factor on top of an older fit, estimated street by
street so a street counted on many blocks counts once, with its holdout error. Used by
tools/street-safety/hin-cut-through.py to bring SF-CHAMP's scaled volumes (a mid-2019-or-earlier run, scaled to SFMTA's
2014 to 2019 counts) to the level of SFMTA's counts since 2022.

Bryan approved it on the board on 2026-12-02 (review item "Refit now"): SF-CHAMP's scaled main-street volumes read about
twice SFMTA's counts since 2020, and the residents' Telraam counters agree. On 2026-12-10 UTC he narrowed it to small
streets ("Small streets only"): hin-cut-through.py small_collectors() says which blocks take the factor.

    refit(pairs)   pairs: (street, count, predicted) per block, predicted from the older fit. The factor is the median
                   over streets of each street's median count / predicted. Returns the factor, the streets and blocks it
                   rests on, a 95% interval from resampling streets, and the leave-one-street-out holdout error: each
                   street's blocks predicted with the factor fitted on the other streets.

Errors are typical factors off: exp(median |log(count / predicted)|), so 1.5 means the prediction is typically off by
half again or by a third, either way.
"""
import collections
import math
import random
import statistics


def _street_factor(groups):
    return statistics.median(statistics.median(v) for v in groups.values())


def typical_error(ratios):
    """exp(median |log r|): the typical factor a prediction is off by, either way."""
    return round(math.exp(statistics.median(abs(math.log(r)) for r in ratios)), 3) if ratios else None


def refit(pairs, n_boot=2000, seed=20261202):
    """The level factor and its checks; pairs is [(street, count, predicted)], counts and predictions above 0."""
    groups = collections.defaultdict(list)
    for s, c, p in pairs:
        if c > 0 and p > 0:
            groups[s].append(c / p)
    if len(groups) < 2:
        raise ValueError("a refit needs counts on at least 2 streets (%d)" % len(groups))
    factor = _street_factor(groups)
    rnd = random.Random(seed)
    keys = sorted(groups)
    boot = sorted(_street_factor({i: groups[k] for i, k in enumerate(rnd.choice(keys) for _ in keys)})
                  for _ in range(n_boot))
    held, before = [], []
    for k in keys:
        f = _street_factor({o: v for o, v in groups.items() if o != k})
        held += [r / f for r in groups[k]]
        before += groups[k]
    return {"factor": round(factor, 4), "streets": len(groups), "blocks": sum(len(v) for v in groups.values()),
            "ci95": [round(boot[int(0.025 * n_boot)], 3), round(boot[int(0.975 * n_boot) - 1], 3)],
            "block_median": round(statistics.median(r for v in groups.values() for r in v), 3),
            "error_before": typical_error(before), "error_holdout": typical_error(held),
            "street_medians": {k: round(statistics.median(v), 3) for k, v in sorted(groups.items())}}


def check_against(pairs, factor):
    """An independent check: (count, predicted) pairs against the refitted prediction (predicted x factor)."""
    rs = [c / p for c, p in pairs if c > 0 and p > 0]
    if not rs:
        return {"blocks": 0}
    return {"blocks": len(rs), "median_before": round(statistics.median(rs), 3),
            "median_after": round(statistics.median(r / factor for r in rs), 3),
            "error_before": typical_error(rs), "error_after": typical_error([r / factor for r in rs])}
