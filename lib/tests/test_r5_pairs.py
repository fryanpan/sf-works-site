"""lib/r5_pairs.py: the jar it loads is built from the Java source beside it. That its minutes are R5's own needs R5 and a
network, on a VM: tools/muni/area-scenarios/area-scenario-library.py --against-r5py compares every pair."""
import hashlib
import pathlib
import sys
import unittest
import zipfile
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import r5_pairs  # noqa: E402


class Jar(unittest.TestCase):
    def test_jar_is_built_from_the_source_beside_it(self):
        """lib/r5_java/build.sh PairMinutes writes the source's SHA-256 into the jar; an edit without a rebuild fails here."""
        source = ROOT / "lib/r5_java/PairMinutes.java"
        with zipfile.ZipFile(r5_pairs.JAR) as z:
            self.assertIn(r5_pairs.CLASS.replace(".", "/") + ".class", z.namelist())
            self.assertEqual(z.read("sfworks/SOURCE_SHA256").decode().strip(), hashlib.sha256(source.read_bytes()).hexdigest(),
                             "run lib/r5_java/build.sh PairMinutes")


if __name__ == "__main__":
    unittest.main()
