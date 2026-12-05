#!/usr/bin/env python3
"""Tests that a fix's slug in the Stacking Fixes explorer never disappears.

    python3 lib/tests/test_fix_slugs.py

Shows lib/fix_slugs.py giving each fix its id as a slug, keeping a renamed fix's old slug as a redirect, keeping a
dropped fix's slug unlisted, and its check failing when a published slug is gone, an alias leads nowhere or a fix
has no slug. No data is read: the registry is written to a temporary file.
"""
import os
import pathlib
import sys
import tempfile
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import fix_slugs  # noqa: E402


class FixSlugs(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "fix-slugs.json")

    def tearDown(self):
        self.dir.cleanup()

    def run_assign(self, fixes, aliases=None):
        fixes = [dict(f) for f in fixes]
        reg = fix_slugs.assign(fixes, aliases, path=self.path)
        fix_slugs.save(reg, path=self.path)
        return reg, {f["id"]: f["slug"] for f in fixes}

    def test_first_slug_is_the_id(self):
        reg, got = self.run_assign([{"id": "no-turn-on-red", "name": "No turn on red"}])
        self.assertEqual(got, {"no-turn-on-red": "no-turn-on-red"})
        self.assertEqual(fix_slugs.problems(reg, fix_ids=["no-turn-on-red"]), [])

    def test_rename_keeps_old_slug_as_redirect(self):
        self.run_assign([{"id": "hardened-daylighting", "name": "Daylighting"}])
        reg, got = self.run_assign([{"id": "daylighting-hardened", "name": "Daylighting"}],
                                   {"hardened-daylighting": "daylighting-hardened"})
        self.assertEqual(got["daylighting-hardened"], "daylighting-hardened")
        self.assertEqual(reg["hardened-daylighting"]["alias"], "daylighting-hardened")
        self.assertEqual(fix_slugs.resolve(reg, "hardened-daylighting"), "daylighting-hardened")
        self.assertEqual(fix_slugs.problems(reg, base={"hardened-daylighting": {}}, fix_ids=["daylighting-hardened"]), [])

    def test_dropped_fix_keeps_its_slug(self):
        self.run_assign([{"id": "a-fix", "name": "A"}, {"id": "b-fix", "name": "B"}])
        reg, _ = self.run_assign([{"id": "a-fix", "name": "A"}])
        self.assertIn("b-fix", reg)
        self.assertFalse(reg["b-fix"]["listed"])
        self.assertEqual(fix_slugs.problems(reg, base={"a-fix": {}, "b-fix": {}}, fix_ids=["a-fix"]), [])

    def test_slug_stays_when_id_changes_twice(self):
        self.run_assign([{"id": "x", "name": "X"}])
        self.run_assign([{"id": "y", "name": "X"}], {"x": "y"})
        reg, _ = self.run_assign([{"id": "z", "name": "X"}], {"x": "z", "y": "z"})
        self.assertEqual(fix_slugs.resolve(reg, "x"), "z")
        self.assertEqual(fix_slugs.resolve(reg, "y"), "z")

    def test_check_fails_on_a_lost_slug(self):
        reg, _ = self.run_assign([{"id": "a-fix", "name": "A"}])
        base = dict(reg, **{"gone-fix": {"fix": "gone-fix"}})
        bad = fix_slugs.problems(reg, base=base, fix_ids=["a-fix"])
        self.assertTrue(any("gone-fix" in b for b in bad))

    def test_check_fails_on_a_broken_alias_or_missing_fix(self):
        reg = {"a-fix": {"fix": "a-fix", "listed": True}, "old": {"alias": "nowhere"}}
        bad = fix_slugs.problems(reg, fix_ids=["a-fix", "b-fix"])
        self.assertTrue(any("old" in b for b in bad))
        self.assertTrue(any("b-fix" in b for b in bad))

    def test_check_fails_on_a_bad_slug(self):
        bad = fix_slugs.problems({"Bad Slug": {"fix": "x", "listed": True}}, fix_ids=["x"])
        self.assertTrue(any("Bad Slug" in b for b in bad))


if __name__ == "__main__":
    unittest.main()
