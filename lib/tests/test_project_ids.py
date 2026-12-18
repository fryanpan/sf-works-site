#!/usr/bin/env python3
"""Tests that a City program keeps a stable id in data/project-ids.json beside the projects.

    python3 lib/tests/test_project_ids.py

Shows lib/project_ids.py adding a program once, keeping its slug on later runs, refusing to change its id, and a
project run neither taking a program's slug, marking it unlisted, nor giving it a page. No data is read except the
tracked registry, whose programs are checked as they stand.
"""
import json
import os
import pathlib
import re
import sys
import tempfile
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import project_ids  # noqa: E402

PAGE = "https://www.sfmta.com/projects/slow-streets-program"


class Programs(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "project-ids.json")

    def tearDown(self):
        self.dir.cleanup()

    def add(self, pid="sfmta-program:slow-streets", name="Slow Streets Program", page=PAGE, checked="2026-12-18"):
        return project_ids.add_program(pid, name, page, checked, path=self.path)

    def test_added_once_and_kept(self):
        slug = self.add()
        self.assertRegex(slug, r"^[0-9a-f]{6}$")
        before = open(self.path).read()
        self.assertEqual(self.add(), slug)
        self.assertEqual(open(self.path).read(), before)
        self.assertEqual(json.loads(before)[slug]["type"], "program")

    def test_rename_keeps_the_slug(self):
        slug = self.add()
        self.assertEqual(self.add(name="Slow Streets"), slug)
        self.assertEqual(project_ids.load(self.path)[slug]["name"], "Slow Streets")

    def test_bad_input_is_refused(self):
        with self.assertRaises(ValueError):
            self.add(pid="slow-streets")
        with self.assertRaises(ValueError):
            self.add(page="")
        self.assertFalse(os.path.exists(self.path))

    def test_a_project_run_leaves_a_program_alone(self):
        slug = self.add()
        before = project_ids.load(self.path)[slug]
        # A new project linking the program's own page must not inherit its slug.
        p = {"id": "sfmta:1", "name": "Page Slow Street", "links": [{"url": PAGE, "kind": "page"}]}
        reg = project_ids.assign([p], path=self.path)
        self.assertNotEqual(p["slug"], slug)
        self.assertEqual(reg[slug], before)
        self.assertNotIn("listed", reg[slug])

    def test_project_rows_exclude_programs(self):
        slug = self.add()
        self.assertNotIn(slug, project_ids.project_rows(project_ids.load(self.path)))


class Tracked(unittest.TestCase):
    def test_every_program_has_a_page_and_one_slug(self):
        reg = project_ids.load()
        programs = {s: e for s, e in reg.items() if e.get("type") == "program"}
        self.assertTrue(programs)
        ids = [e["id"] for e in programs.values()]
        self.assertEqual(len(ids), len(set(ids)))
        for slug, e in programs.items():
            self.assertTrue(e["id"].startswith("sfmta-program:"), slug)
            self.assertTrue(e["pages"][0].startswith("https://www.sfmta.com/"), slug)
            self.assertTrue(re.fullmatch(r"\d{4}-\d{2}-\d{2}", e["checked"]), slug)


if __name__ == "__main__":
    unittest.main()
