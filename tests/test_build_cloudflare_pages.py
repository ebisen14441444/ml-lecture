import importlib.util
from pathlib import Path
import tempfile
import unittest


SPEC = importlib.util.spec_from_file_location(
    "pages_build", Path(__file__).resolve().parents[1] / "scripts/build_cloudflare_pages.py"
)
BUILD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILD)


class PagesPdfExclusionTests(unittest.TestCase):
    def test_archive_pdf_copies_are_excluded_while_page_assets_remain(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ["lecture.pdf", "SLIDES.PDF", "index.html", "figure.png", "exercise.ipynb"]:
                (root / name).write_bytes(b"source")
            (root / "chapter.pdf").mkdir()
            ignored = BUILD.ignore_public_artifacts(str(root), [path.name for path in root.iterdir()])
            self.assertEqual(ignored, {"lecture.pdf", "SLIDES.PDF"})


if __name__ == "__main__":
    unittest.main()
