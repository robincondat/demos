import sys
import unittest
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).parents[1] / "compute"))
from tds_dft import analyze_dft


class DFTTests(unittest.TestCase):
    def test_numpy_parity_for_truncation_padding_and_odd_lengths(self):
        values = np.random.default_rng(42).normal(size=51)
        before = values.copy()
        for length in [1, 25, 50, 51, 101, 256]:
            output = analyze_dft(values, 500, length=length)
            expected = np.fft.fftshift(np.fft.fft(values, length))
            np.testing.assert_allclose(output["processed"]["amplitudes"], abs(expected) / min(51, length))
            np.testing.assert_allclose(output["processed"]["frequencies"], np.fft.fftshift(np.fft.fftfreq(length, 1/500)))
        np.testing.assert_array_equal(values, before)

    def test_padding_does_not_change_normalization(self):
        values = np.sin(2*np.pi*50*np.arange(100)/1000)
        for length in [100, 200, 1000]:
            output = analyze_dft(values, 1000, length=length)
            f = output["processed"]["frequencies"]
            index = np.argmin(abs(f - 50))
            self.assertAlmostEqual(output["processed"]["amplitudes"][index], .5)
            self.assertEqual(output["resolution"], 10)
            self.assertEqual(output["spacing"], 1000 / length)

    def test_window_compensation_and_symmetric_numpy_definitions(self):
        values = np.ones(101)
        for kind, function in [("hann", np.hanning), ("hamming", np.hamming), ("blackman", np.blackman)]:
            for length in [75, 101, 512]:
                result = analyze_dft(values, 500, length=length, window=kind)
                w = function(min(101, length))
                np.testing.assert_allclose(result["window"], w)
                zero = np.argmin(abs(result["processed"]["frequencies"]))
                self.assertAlmostEqual(result["processed"]["amplitudes"][zero], 1)
                uncorrected = analyze_dft(values, 500, length=length, window=kind, compensate=False)
                self.assertAlmostEqual(uncorrected["processed"]["amplitudes"][zero], w.mean())

    def test_degenerate_window_and_invalid_length(self):
        for length in [0, -1, 1.5, True, float("nan")]:
            with self.assertRaises(ValueError): analyze_dft([1,2,3], 500, length=length)
        with self.assertRaises(ValueError): analyze_dft([1,2], 500, window="hann")
        result = analyze_dft([1,2], 500, window="hann", compensate=False)
        np.testing.assert_array_equal(result["values"], [0,0])


if __name__ == "__main__":
    unittest.main()
