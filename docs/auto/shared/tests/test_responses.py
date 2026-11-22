import pathlib
import sys
import unittest
import numpy as np
from scipy import signal as scipy_signal

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path[:0] = [
    str(ROOT / "tds/shared/compute"),
    str(ROOT / "auto/shared/compute"),
]
from responses import compute, transfer_function


class ResponsesTest(unittest.TestCase):
    def test_saved_settings_share_current_input_and_loop(self):
        p = self.payload()
        p["saved"] = [{"key":"saved-1", "label":"K=4", "color":"purple",
                       "system":{"mode":"manual", "expression":"K/(0.5*s+1)", "parameters":{"K":4}},
                       "corrector":None}]
        result=compute(p)
        np.testing.assert_allclose(result["saved"][0]["response"]["output"],2*result["response"]["output"])
        p["loop"]="closed"
        saved=compute(p)["saved"][0]
        self.assertAlmostEqual(saved["analysis"]["performance"]["SteadyStateValue"],0.8)
        p["inputKind"]=None
        self.assertIsNone(compute(p)["saved"][0]["response"])

    def test_optional_corrector_and_closed_loop_comparison(self):
        p = self.payload()
        baseline = compute(p)
        self.assertNotIn("corrected", baseline)
        p["corrector"] = dict(mode="manual", expression="Kc", parameters={"Kc": 2})
        result = compute(p)
        np.testing.assert_allclose(result["response"]["output"], baseline["response"]["output"])
        np.testing.assert_allclose(result["corrected"]["response"]["output"], 2*baseline["response"]["output"])
        p["loop"] = "closed"
        result = compute(p)
        r = result["corrected"]["response"]
        np.testing.assert_allclose(r["output"], 0.8*(1-np.exp(-10*r["times"])), atol=1e-10)
        p["inputKind"] = None
        p["corrector"]["expression"] = "(1+s)/s"
        corrected = compute(p)["corrected"]
        self.assertIsNone(corrected["response"])
        self.assertAlmostEqual(corrected["analysis"]["performance"]["SteadyStateValue"], 1)

    def test_unit_negative_feedback(self):
        p = self.payload()
        p["loop"] = "closed"
        result = compute(p)
        # H=2/(0.5s+1) -> H_BF=2/(0.5s+3)
        r, a = result["response"], result["analysis"]
        np.testing.assert_allclose(r["output"], (2/3)*(1-np.exp(-6*r["times"])), atol=1e-10)
        self.assertEqual(a["loop"], "closed")
        self.assertAlmostEqual(a["poles"][0][0], -6)
        self.assertAlmostEqual(a["performance"]["SteadyStateValue"], 2/3)
        p["inputKind"] = None
        self.assertIsNone(compute(p)["response"])
        p["system"] = dict(mode="manual", expression="2/(s-1)")
        self.assertTrue(compute(p)["analysis"]["stable"])
        p["system"]["expression"] = "-1"
        with self.assertRaises(ValueError):
            compute(p)

    def test_frequency_response_without_temporal_input(self):
        p = self.payload()
        p["inputKind"] = None
        f = compute(p)["analysis"]["frequency"]
        omega = np.asarray(f["omega"])
        self.assertTrue(np.all(omega > 0))
        self.assertTrue(np.all(np.diff(omega) > 0))
        # payload: K=2, tau=0.5
        expected = 2 / (1 + 0.5j * omega)
        np.testing.assert_allclose(f["gain"], 20 * np.log10(np.abs(expected)), atol=1e-10)
        np.testing.assert_allclose(f["phase"], np.angle(expected, deg=True), atol=1e-10)

    def test_poles_and_step_performance_without_input(self):
        p = self.payload()
        p["inputKind"] = None
        result = compute(p)
        self.assertIsNone(result["response"])
        a = result["analysis"]
        self.assertEqual(a["poles"], [[-2.0, 0.0]])
        self.assertTrue(a["stable"])
        self.assertEqual(set(a["performance"]), {"SteadyStateValue", "RiseTime", "SettlingTime", "Overshoot", "PeakTime"})
        self.assertAlmostEqual(a["performance"]["SteadyStateValue"], 2)
        self.assertAlmostEqual(
            a["performance"]["SettlingTime"], -np.log(0.05) * 0.5, delta=0.01
        )
        self.assertAlmostEqual(
            a["performance"]["RiseTime"], np.log(9) * 0.5, delta=0.01
        )
        self.assertEqual(a["performance"]["Overshoot"], 0)

    def test_unstable_and_complex_poles(self):
        p = self.payload()
        p["inputKind"] = None
        p["system"] = dict(mode="manual", expression="1/(s-1)")
        a = compute(p)["analysis"]
        self.assertFalse(a["stable"])
        self.assertIsNone(a["performance"])
        p["system"]["expression"] = "1/(s^2+2*s+2)"
        a = compute(p)["analysis"]
        self.assertTrue(a["stable"])
        np.testing.assert_allclose(sorted(p[1] for p in a["poles"]), [-1, 1])

    def test_matches_previous_scipy_engine(self):
        for expr in ["2/(0.5*s+1)", "(s+2)/(s^2+3*s+2)", "1/(s+1)^2"]:
            for kind in ["step", "impulse", "custom"]:
                p = self.payload(kind)
                p["system"] = dict(mode="manual", expression=expr)
                if kind == "custom":
                    p["signals"] = [
                        dict(
                            id="input",
                            code="x",
                            definition="equation",
                            start=0,
                            end=5,
                            sampleRate=100,
                            equationTree={
                                "kind": "function",
                                "name": "cos",
                                "args": [{"kind": "symbol", "name": "t"}],
                            },
                        )
                    ]
                r = compute(p)["response"]
                n, d = transfer_function(p["system"])
                if kind == "step":
                    _, expected = scipy_signal.step((n, d), T=r["times"])
                elif kind == "impulse":
                    _, expected = scipy_signal.impulse((n, d), T=r["times"])
                else:
                    _, expected, _ = scipy_signal.lsim(
                        (n, d), U=r["input"], T=r["times"]
                    )
                np.testing.assert_allclose(
                    r["output"], expected, atol=1e-11, rtol=1e-10
                )

    def payload(self, kind="step"):
        return dict(
            system=dict(mode="first", gain=2, tau=0.5),
            inputKind=kind,
            duration=5,
            sampleRate=100,
            signals=[],
        )

    def test_step(self):
        r = compute(self.payload())["response"]
        np.testing.assert_allclose(
            r["output"], 2 * (1 - np.exp(-r["times"] / 0.5)), atol=1e-12
        )

    def test_impulse_independent_of_rate(self):
        p = self.payload("impulse")
        r = compute(p)["response"]
        np.testing.assert_allclose(
            r["output"], 4 * np.exp(-r["times"] / 0.5), atol=1e-12
        )
        p["sampleRate"] = 200
        np.testing.assert_allclose(
            compute(p)["response"]["output"][::2], r["output"], atol=1e-12
        )

    def test_manual_equivalence(self):
        p = self.payload()
        expected = compute(p)["response"]["output"]
        p["system"] = dict(
            mode="manual", expression="K/(tau*s+1)", parameters=dict(K=2, tau=0.5)
        )
        np.testing.assert_allclose(compute(p)["response"]["output"], expected)

    def test_rational_and_invalid(self):
        n, d = transfer_function(dict(mode="manual", expression="(s+2)/(s^2+3*s+2)"))
        np.testing.assert_equal(n, [1, 2])
        np.testing.assert_equal(d, [1, 3, 2])
        for expr in ["sin(s)", "1/0", "s^50", "s.a", "[1,2]", "__import__('os')"]:
            with self.assertRaises(ValueError):
                transfer_function(dict(mode="manual", expression=expr))

    def test_zero_and_feedthrough(self):
        p = self.payload("impulse")
        p["system"]["gain"] = 0
        np.testing.assert_equal(compute(p)["response"]["output"], 0)
        p["system"] = dict(mode="manual", expression="s/(s+1)")
        with self.assertRaisesRegex(ValueError, "Dirac"):
            compute(p)

    def test_custom_constant_matches_step(self):
        p = self.payload("custom")
        p["signals"] = [
            dict(
                code="S1",
                name="S1",
                definition="equation",
                start=0,
                end=5,
                sampleRate=100,
                equationTree={"kind": "number", "value": 1},
            )
        ]
        r = compute(p)["response"]
        np.testing.assert_allclose(
            r["output"], 2 * (1 - np.exp(-r["times"] / 0.5)), atol=1e-12
        )


if __name__ == "__main__":
    unittest.main()
