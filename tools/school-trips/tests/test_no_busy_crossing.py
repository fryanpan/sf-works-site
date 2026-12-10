#!/usr/bin/env python3
"""The school tool has no busy-crossing rule (Bryan, 2026-12-08, sf-works docs/decisions/street-safety.md: "We should
drop all of the intersection-level work"). The rule broke a bike route at an unsignalled crossing of a 4-lane or
35 mph street; with BUSY_CROSSINGS off, joined_graph() marks no node, so no route breaks and no search pays the
crossing penalty.

    python3 tools/school-trips/tests/test_no_busy_crossing.py

Reads school-sim.py's source rather than importing it, since the sim needs numpy and CI's python has none.
"""
import ast
import pathlib
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
SRC = (ROOT / "tools" / "school-trips" / "school-sim.py").read_text()


def constant(name):
    for node in ast.parse(SRC).body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == name for t in node.targets):
            return ast.literal_eval(node.value)
    raise KeyError(name)


class NoBusyCrossing(unittest.TestCase):
    def test_rule_is_off(self):
        self.assertIs(constant("BUSY_CROSSINGS"), False)

    def test_joined_graph_marks_no_node_when_off(self):
        body = SRC[SRC.index("def joined_graph("):SRC.index("def _busy_way(")]
        clear = body.index("if not BUSY_CROSSINGS:")
        # cleared before the approach edges (xapp, which sets the search penalty) are derived from it
        self.assertLess(clear, body.index("xapp = ~xedge & (xnode[eua] | xnode[eva])"))
        self.assertIn("xnode[:] = False", body[clear:clear + 80])

    def test_rule_is_in_the_trip_cache_key(self):
        # so cached trip times made under the rule are recomputed
        self.assertIn("BREAK_FT, BUSY_CROSSINGS]", SRC)


if __name__ == "__main__":
    unittest.main()
