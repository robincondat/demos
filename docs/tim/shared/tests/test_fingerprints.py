"""Run with numpy, scipy, scikit-image, opencv-python and pillow installed."""
import base64
import io
import json
from pathlib import Path
import sys
import unittest

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "compute"))
from fingerprints.pipeline import analyze, compare, cache


class FingerprintTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        images = Path(__file__).resolve().parents[2] / "empreintes" / "images"
        for name in ("Chandler", "Ted"):
            analyze(name, base64.b64encode((images / f"{name}.png").read_bytes()).decode(), True)

    def test_identity_preserves_all_valid_minutiae(self):
        result = json.loads(compare("Chandler", "Chandler"))
        self.assertAlmostEqual(result["score"], 100)
        for points, pairs in zip(cache["Chandler"], result["pairs"]):
            self.assertEqual(len(pairs[0]), int(np.isfinite(points[:, 2:]).all(axis=1).sum()))

    def test_distinct_fingerprints_are_less_similar(self):
        result = json.loads(compare("Chandler", "Ted"))
        self.assertGreaterEqual(result["score"], 0)
        self.assertLess(result["score"], 100)

    def test_grayscale_input_is_rejected_without_thresholding(self):
        buffer = io.BytesIO()
        Image.fromarray(np.full((40, 40), 128, dtype=np.uint8)).save(buffer, format="PNG")
        with self.assertRaisesRegex(ValueError, "binaire"):
            analyze("gray", base64.b64encode(buffer.getvalue()).decode())

    def test_blank_input_cannot_produce_a_false_match(self):
        buffer = io.BytesIO()
        Image.fromarray(np.full((40, 40), 255, dtype=np.uint8)).save(buffer, format="PNG")
        analyze("blank", base64.b64encode(buffer.getvalue()).decode())
        with self.assertRaisesRegex(ValueError, "minutie"):
            compare("blank", "Chandler")


if __name__ == "__main__":
    unittest.main()
