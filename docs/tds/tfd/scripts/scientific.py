"""Thin adapter connecting the common signal editor to the DFT engine."""
from tds_signals import prepare_signals, sample_counts
from tds_dft import analyze_dft


def validate_payload(payload):
    if len(payload["signals"]) > 1:
        raise ValueError("Un seul signal est autorisé")
    sample_counts(payload["signals"])


def compute(payload):
    validate_payload(payload)
    prepared = prepare_signals(payload["signals"])
    if not prepared:
        return {"signals": [], "dft": None}
    signal = payload["signals"][0]
    result = analyze_dft(prepared[0]["values"], signal["sampleRate"], start=signal["start"],
                         **payload.get("dft", {}))
    return {"signals": prepared, "dft": result}
