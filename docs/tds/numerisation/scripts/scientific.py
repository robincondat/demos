from tds_signals import sample_counts
from tds_digitization import digitize


def validate_payload(payload):
    if len(payload["signals"]) != 1:
        raise ValueError("Définissez un seul signal d'entrée.")
    sample_counts(payload["signals"])


def compute(payload):
    validate_payload(payload)
    return digitize(
        payload["signals"][0], payload.get("sampling"), payload.get("quantization")
    )
