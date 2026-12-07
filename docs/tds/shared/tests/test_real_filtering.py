import sys
import unittest
from pathlib import Path
import numpy as np
from scipy import signal

sys.path.insert(0, str(Path(__file__).parents[1] / "compute"))
from tds_real_filtering import design_filter, analyze_filter, StreamingFilter


class RealFilteringTests(unittest.TestCase):
    def test_tp_sinc_and_delay_without_hidden_scaling(self):
        for size in [51, 1001, 5001]:
            d = design_filter(1000, taps=size, cutoff=50, window="hann")
            n = np.arange(size) - size//2
            expected = .1 * np.sinc(.1*n) * np.hanning(size)
            np.testing.assert_allclose(d["b"], expected, atol=1e-14)
            self.assertEqual(d["delay"], (size-1)/2000)
            np.testing.assert_allclose(d["b"], d["b"][::-1], atol=1e-14)

    def test_fir_four_kinds_are_linear_combinations(self):
        lower = design_filter(1000, cutoff=50)["b"]
        upper = design_filter(1000, cutoff=150)["b"]
        impulse = np.zeros(201); impulse[100] = 1
        np.testing.assert_allclose(design_filter(1000, kind="highpass", cutoff=50)["b"], impulse-lower, atol=1e-15)
        np.testing.assert_allclose(design_filter(1000, kind="bandpass")["b"], upper-lower, atol=1e-15)
        np.testing.assert_allclose(design_filter(1000, kind="bandstop")["b"], impulse-upper+lower, atol=1e-15)

    def test_fir_matches_full_convolution_cropped_to_input(self):
        x = np.random.default_rng(42).normal(size=1000)
        d = design_filter(800, cutoff=100)
        y = analyze_filter(x,d)["values"]
        np.testing.assert_allclose(y,np.convolve(x,d["b"],"full")[:len(x)],atol=1e-12)
        np.testing.assert_allclose(StreamingFilter(d).process(x),y,atol=1e-12)

    def test_butterworth_coefficients_match_tp(self):
        for order in [1,3,4,8]:
            d=design_filter(800,family="iir",cutoff=100,order=order)
            b,a=signal.butter(order,100,fs=800)
            np.testing.assert_allclose(d["b"],b,atol=1e-14)
            np.testing.assert_allclose(d["a"],a,atol=1e-14)
            self.assertEqual(d["realizedOrder"],order)

    def test_all_iir_prototypes_and_kinds_preserve_streaming_state(self):
        x=np.random.default_rng(8).normal(size=1001)
        for prototype in ["butter","cheby1","cheby2","ellip"]:
            for kind in ["lowpass","highpass","bandpass","bandstop"]:
                with self.subTest(prototype=prototype,kind=kind):
                    d=design_filter(800,family="iir",prototype=prototype,kind=kind)
                    engine=StreamingFilter(d)
                    y=np.concatenate([engine.process(x[:1]),engine.process(x[1:37]),engine.process(x[37:500]),engine.process(x[500:])])
                    expected=signal.sosfilt(d["sos"],x)
                    np.testing.assert_allclose(y,expected,atol=1e-12)
                    engine.reset()
                    np.testing.assert_allclose(engine.process(x),expected,atol=1e-12)
                    self.assertTrue(np.isfinite(analyze_filter(x,d)["gain"]).all())

    def test_filter_response_is_not_normalized_like_signal_spectrum(self):
        d=design_filter(1000,taps=1001,cutoff=50)
        result=analyze_filter(np.ones(1000),d)
        self.assertAlmostEqual(result["gain"][0],np.sum(d["b"]),places=12)
        self.assertGreater(result["gain"][0],.99)
        self.assertAlmostEqual(result["values"][-1],np.sum(d["b"][:-1]),places=10)

    def test_invalid_parameters(self):
        for config in [dict(taps=20),dict(taps=None),dict(cutoff=500),dict(cutoff=None),dict(kind="bandpass",low=200,high=100),dict(family="iir",order=0),dict(family="iir",prototype="ellip",ripple=4,attenuation=2)]:
            with self.subTest(config=config), self.assertRaises(ValueError): design_filter(1000,**config)


if __name__ == "__main__": unittest.main()
