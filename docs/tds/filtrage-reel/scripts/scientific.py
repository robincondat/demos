"""Independent filter and signal creation, with causal finite filtering."""
from tds_signals import prepare_signals, sample_counts
from tds_fourier import spectrum
from tds_real_filtering import design_filter, analyze_filter, analyze_response


def validate_payload(payload):
    if len(payload["signals"]) > 1: raise ValueError("Un seul signal est autorisé")
    sample_counts(payload["signals"])


def compute(payload):
    validate_payload(payload)
    prepared = prepare_signals(payload["signals"])
    source = payload["signals"][0] if prepared else None
    rate = source["sampleRate"] if source else payload.get("sampleRate", 1000)
    result = None
    if payload.get("filter") is not None:
        design = design_filter(rate, **payload["filter"])
        result = analyze_filter(prepared[0]["values"], design) if prepared else analyze_response(design)
    input_spectrum = None
    if prepared:
        if result:
            input_spectrum = dict(frequencies=result["frequencies"], amplitudes=result["inputAmplitude"])
        else:
            frequencies, amplitudes, _ = spectrum(prepared[0]["values"], 1/rate, "rfft")
            input_spectrum = dict(frequencies=frequencies, amplitudes=amplitudes)
    return {"signals": prepared, "filter": result, "inputSpectrum": input_spectrum}
