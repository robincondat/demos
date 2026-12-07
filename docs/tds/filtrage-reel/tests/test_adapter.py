import importlib.util
from pathlib import Path
import sys
import unittest
import numpy as np

root = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root / "shared" / "compute"))
spec=importlib.util.spec_from_file_location("real_filter_adapter",Path(__file__).resolve().parents[1]/"scripts"/"scientific.py")
adapter=importlib.util.module_from_spec(spec); spec.loader.exec_module(adapter)

def source():
    return dict(id="S1",code="S1",definition="equation",sampleRate=1000,start=0,end=.1,equationTree={"kind":"symbol","name":"t"})

class AdapterTests(unittest.TestCase):
    def test_initial_state_has_neither_filter_nor_signal(self):
        result=adapter.compute({"signals":[],"filter":None})
        self.assertEqual(result["signals"],[])
        self.assertIsNone(result["filter"])

    def test_filter_can_be_created_without_signal(self):
        result=adapter.compute({"signals":[],"sampleRate":1000,"filter":{"cutoff":50,"window":"rectangular"}})
        self.assertEqual(len(result["filter"]["impulse"]),201)
        self.assertNotIn("values",result["filter"])

    def test_signal_can_be_created_without_filter(self):
        result=adapter.compute({"signals":[source()],"filter":None})
        self.assertIsNone(result["filter"])
        np.testing.assert_allclose(result["signals"][0]["values"],np.arange(100)/1000)
        self.assertEqual(len(result["inputSpectrum"]["amplitudes"]),51)

    def test_filtered_output_is_causal_and_uses_signal_sampling_rate(self):
        result=adapter.compute({"signals":[source()],"sampleRate":2000,"filter":{"cutoff":100}})
        self.assertEqual(result["filter"]["sampleRate"],1000)
        x=result["signals"][0]["values"]
        np.testing.assert_allclose(result["filter"]["values"],np.convolve(x,result["filter"]["b"])[:len(x)],atol=1e-12)

if __name__=="__main__": unittest.main()
