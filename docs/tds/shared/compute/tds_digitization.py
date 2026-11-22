"""Sampling and uniform quantization, using the conventions of TDM8."""

import numpy as np
from scipy.signal import resample
from tds_signals import prepare_signals, evaluate
from tds_fourier import spectrum


def quantize(values, bits, minimum=None, maximum=None, *, reference=None):
    values = np.asarray(values, dtype=float)
    if (
        not isinstance(bits, (int, float))
        or not np.isfinite(bits)
        or int(bits) != bits
        or not 1 <= bits <= 32
    ):
        raise ValueError("Choisissez un nombre entier de bits entre 1 et 32.")
    automatic = minimum is None and maximum is None
    if automatic:
        bounds = values if reference is None else np.asarray(reference, dtype=float)
        minimum, maximum = float(bounds.min()), float(bounds.max())
    if (
        minimum is None
        or maximum is None
        or not np.isfinite(minimum)
        or not np.isfinite(maximum)
    ):
        raise ValueError("Définissez deux bornes de quantification finies.")
    if maximum < minimum or (maximum == minimum and not automatic):
        raise ValueError("La borne maximale doit être supérieure à la borne minimale.")
    levels = 2 ** int(bits)
    delta = (maximum - minimum) / (levels - 1)
    codes = (
        np.zeros(values.size, dtype=np.int64)
        if delta == 0
        else np.clip(np.rint((values - minimum) / delta), 0, levels - 1).astype(
            np.int64
        )
    )
    return (
        minimum + codes * delta,
        codes,
        {
            "bits": int(bits),
            "levels": levels,
            "minimum": minimum,
            "maximum": maximum,
            "delta": delta,
        },
    )


def describe(times, values, rate):
    frequencies, amplitudes, _ = spectrum(values, 1 / rate, "fft")
    return {
        "times": times,
        "values": values,
        "sampleRate": rate,
        "frequencies": frequencies,
        "amplitudes": amplitudes,
        "count": values.size,
        "minimum": float(values.min()),
        "maximum": float(values.max()),
    }


def signal_to_noise_ratio(original, reconstructed):
    """TDM8: noise is the reconstruction error on the original sample grid."""
    original = np.asarray(original, dtype=float)
    reconstructed = np.asarray(reconstructed, dtype=float)
    if original.shape != reconstructed.shape:
        raise ValueError(
            "Le rapport S/B nécessite deux signaux sur les mêmes instants."
        )
    signal_energy = float(np.sum(original**2))
    error_energy = float(np.sum((original - reconstructed) ** 2))
    if error_energy == 0:
        return float("inf") if signal_energy > 0 else None
    if signal_energy == 0:
        return float("-inf")
    return float(10 * np.log10(signal_energy / error_energy))


def digitize(signal, sampling=None, quantization=None):
    source = prepare_signals([signal])[0]
    original = source["values"]
    rate = float(signal["sampleRate"])
    duration = original.size / rate
    start = float(signal["start"])
    times, values = source["times"], original.copy()
    sampling = sampling or {}
    quantization = quantization or {}
    output_rate = rate
    if sampling.get("enabled", False):
        requested = sampling.get("sampleRate")
        if requested is None or not np.isfinite(requested) or requested <= 0:
            raise ValueError(
                "La fréquence cible doit être strictement positive et finie."
            )
        count = int(np.floor(duration * requested + 0.5))
        if count < 1:
            raise ValueError(
                "La fréquence cible doit permettre au moins un échantillon."
            )
        if count > np.iinfo(np.intp).max // 8:
            raise ValueError("Le nombre d'échantillons demandé est trop grand.")
        output_rate = count / duration
        times = start + np.arange(count) / output_rate
        if sampling.get("antiAlias", True):
            values = resample(original, count)
        elif signal["definition"] == "equation":
            definition = {**signal, "end": start + duration, "sampleRate": output_rate}
            values = evaluate(definition, times, [], 1 / output_rate, {})
        else:
            values = np.interp(times, source["times"], original)
    if not np.all(np.isfinite(values)):
        raise ValueError("Le traitement produit des valeurs non finies.")
    quantization_info, codes = None, None
    bounds = original if quantization.get("boundsSource") == "input" else values
    quantization_bounds = {
        "minimum": float(bounds.min()),
        "maximum": float(bounds.max()),
    }
    if quantization.get("enabled", False):
        automatic = quantization.get("automatic", True)
        values, codes, quantization_info = quantize(
            values,
            quantization.get("bits", 4),
            None if automatic else quantization.get("minimum"),
            None if automatic else quantization.get("maximum"),
            reference=bounds if automatic else None,
        )
    reconstructed = (
        values if values.size == original.size else resample(values, original.size)
    )
    snr = signal_to_noise_ratio(original, reconstructed)
    return {
        "signals": [source],
        "before": describe(source["times"], original, rate),
        "after": describe(times, values, output_rate),
        "sampling": {
            "enabled": bool(sampling.get("enabled", False)),
            "antiAlias": bool(sampling.get("antiAlias", True)),
            "cutoff": min(rate, output_rate) / 2,
        },
        "quantization": quantization_info,
        "quantizationBounds": quantization_bounds,
        "codes": codes,
        "snr": snr,
    }
