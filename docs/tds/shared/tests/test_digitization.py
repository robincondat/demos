import pathlib
import sys
import unittest
import numpy as np
from scipy.signal import resample

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "compute"))
from tds_digitization import digitize, quantize, signal_to_noise_ratio


def sine(rate=2048, frequency=12, end=1, start=0):
    return dict(
        id="s",
        code="S1",
        name="S1",
        definition="equation",
        start=start,
        end=end,
        sampleRate=rate,
        equationTree={
            "kind": "function",
            "name": "sin",
            "args": [
                {
                    "kind": "operator",
                    "op": "*",
                    "args": [
                        {"kind": "number", "value": 2 * np.pi * frequency},
                        {"kind": "symbol", "name": "t"},
                    ],
                }
            ],
        },
    )


class DigitizationTests(unittest.TestCase):
    def test_snr_uses_dequantified_amplitudes_and_reconstructed_grid(self):
        signal = sine(frequency=12.7)
        result = digitize(
            signal,
            {"enabled": True, "sampleRate": 32},
            {"enabled": True, "bits": 4, "boundsSource": "input"},
        )
        original = result["before"]["values"]
        reconstructed = resample(result["after"]["values"], len(original))
        expected = 10 * np.log10(
            np.sum(original.astype(float) ** 2)
            / np.sum((original - reconstructed) ** 2)
        )
        self.assertAlmostEqual(result["snr"], expected, places=12)
        # The integer codes cannot be substituted for physical amplitudes.
        incorrect = signal_to_noise_ratio(
            original, resample(result["codes"].astype(float), len(original))
        )
        self.assertGreater(abs(result["snr"] - incorrect), 10)

    def test_snr_quantization_only_and_zero_energy_cases(self):
        result = digitize(sine(), quantization={"enabled": True, "bits": 4})
        original = result["before"]["values"]
        reconstructed = result["after"]["values"]
        expected = 10 * np.log10(
            np.sum(original**2) / np.sum((original - reconstructed) ** 2)
        )
        self.assertAlmostEqual(result["snr"], expected)
        self.assertEqual(signal_to_noise_ratio([1, 2], [1, 2]), float("inf"))
        self.assertIsNone(signal_to_noise_ratio([0, 0], [0, 0]))
        self.assertEqual(signal_to_noise_ratio([0, 0], [1, 1]), float("-inf"))
        with self.assertRaises(ValueError):
            signal_to_noise_ratio([1, 2], [1])

    def test_default_bounds_follow_input_even_when_resampling_removes_it(self):
        result = digitize(
            sine(),
            {"enabled": True, "sampleRate": 16},
            {"enabled": True, "bits": 4, "boundsSource": "input"},
        )
        self.assertAlmostEqual(result["quantizationBounds"]["minimum"], -1)
        self.assertAlmostEqual(result["quantizationBounds"]["maximum"], 1)
        self.assertEqual(result["quantization"]["minimum"], result["before"]["minimum"])
        self.assertEqual(result["quantization"]["maximum"], result["before"]["maximum"])

    def test_no_processing_by_default(self):
        result = digitize(sine())
        np.testing.assert_array_equal(
            result["before"]["values"], result["after"]["values"]
        )
        np.testing.assert_array_equal(
            result["before"]["amplitudes"], result["after"]["amplitudes"]
        )
        self.assertIsNone(result["quantization"])
        self.assertEqual(
            result["quantizationBounds"]["minimum"], result["before"]["minimum"]
        )
        self.assertEqual(
            result["quantizationBounds"]["maximum"], result["before"]["maximum"]
        )
        self.assertEqual(result["snr"], float("inf"))

    def test_aliasing_vs_fft_antialiasing(self):
        direct = digitize(
            sine(), {"enabled": True, "sampleRate": 16, "antiAlias": False}
        )
        fft = digitize(sine(), {"enabled": True, "sampleRate": 16, "antiAlias": True})
        f = direct["after"]
        peak = np.argmax(f["amplitudes"])
        self.assertEqual(abs(f["frequencies"][peak]), 4)
        self.assertAlmostEqual(f["amplitudes"][peak], 0.5)
        np.testing.assert_allclose(fft["after"]["values"], 0, atol=1e-13)

    def test_reconstruct_sampled_sine(self):
        r = digitize(
            sine(rate=32), {"enabled": True, "sampleRate": 2048, "antiAlias": True}
        )
        np.testing.assert_allclose(
            r["after"]["values"],
            np.sin(2 * np.pi * 12 * np.arange(2048) / 2048),
            atol=1e-12,
        )

    def test_wav_without_antialiasing_and_default_filter(self):
        signal = dict(
            id="wav",
            code="W",
            definition="wav",
            start=0,
            end=1,
            sampleRate=64,
            sourceSampleRate=64,
            samples=np.sin(2 * np.pi * 12 * np.arange(64) / 64),
        )
        filtered = digitize(signal, {"enabled": True, "sampleRate": 16})
        np.testing.assert_allclose(filtered["after"]["values"], 0, atol=1e-13)
        self.assertEqual(filtered["sampling"]["cutoff"], 8)
        direct = digitize(
            signal, {"enabled": True, "sampleRate": 16, "antiAlias": False}
        )
        self.assertGreater(np.max(np.abs(direct["after"]["values"])), 0.99)

    def test_four_bits_matches_tp_rounding_and_saturation(self):
        values = np.array([-2, -1, -0.5, 0, 0.5, 1, 2])
        reconstructed, codes, info = quantize(values, 4, -1, 1)
        expected = np.clip(np.round((values + 1) / (2 / 15)), 0, 15).astype(np.int64)
        np.testing.assert_array_equal(codes, expected)
        np.testing.assert_allclose(reconstructed, -1 + expected * 2 / 15)
        self.assertEqual(info["levels"], 16)

    def test_combination_is_sampling_then_quantization(self):
        signal = sine()
        raw = digitize(signal, {"enabled": True, "sampleRate": 32, "antiAlias": True})[
            "after"
        ]["values"]
        result = digitize(
            signal,
            {"enabled": True, "sampleRate": 32, "antiAlias": True},
            {"enabled": True, "bits": 4},
        )
        expected, _, _ = quantize(raw, 4)
        np.testing.assert_allclose(result["after"]["values"], expected)
        self.assertEqual(result["after"]["count"], 32)

    def test_constant_and_validation(self):
        values, codes, info = quantize(np.ones(10) * 3, 4)
        np.testing.assert_array_equal(values, np.ones(10) * 3)
        self.assertEqual(info["delta"], 0)
        for bits in [0, 1.5, 33, None]:
            with self.assertRaises(ValueError):
                quantize(np.array([0, 1]), bits)
        with self.assertRaises(ValueError):
            quantize(np.array([0, 1]), 4, 1, 1)
        with self.assertRaises(ValueError):
            digitize(sine(), {"enabled": True, "sampleRate": 0})

    def test_target_rate_reports_effective_fft_grid(self):
        r = digitize(
            sine(rate=100, end=0.37),
            {"enabled": True, "sampleRate": 32, "antiAlias": True},
        )
        self.assertEqual(r["after"]["count"], 12)
        self.assertAlmostEqual(r["after"]["sampleRate"], 12 / 0.37)
        self.assertLess(r["after"]["times"][-1], 0.37)


if __name__ == "__main__":
    unittest.main()
