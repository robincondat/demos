"""Finite observation, FFT length and symmetric NumPy windows (TDM9)."""
import numpy as np

WINDOWS = {"rectangular": np.ones, "hann": np.hanning,
           "hamming": np.hamming, "blackman": np.blackman}


def window_values(kind, size):
    if kind not in WINDOWS:
        raise ValueError("Fenêtre inconnue")
    return WINDOWS[kind](size)


def coefficients(values, rate, length, denominator):
    transformed = np.fft.fftshift(np.fft.fft(values, n=length))
    return dict(frequencies=np.fft.fftshift(np.fft.fftfreq(length, 1 / rate)),
                amplitudes=np.abs(transformed) / denominator)


def analyze_dft(values, sample_rate, start=0, length=None, window="rectangular", compensate=True):
    values = np.asarray(values, dtype=float)
    if values.ndim != 1 or not values.size or not np.isfinite(values).all():
        raise ValueError("Le signal doit être un vecteur non vide de valeurs finies")
    if not np.isfinite(sample_rate) or sample_rate <= 0:
        raise ValueError("La fréquence d’échantillonnage doit être positive")
    n = values.size
    if length is None:
        length = n
    if isinstance(length, bool) or not isinstance(length, (int, float)) or not np.isfinite(length) or int(length) != length or length < 1:
        raise ValueError("La longueur de TFD doit être un entier strictement positif")
    length = int(length)
    m = min(n, length)
    weights = window_values(window, m)
    gain = float(weights.mean())
    if compensate and abs(gain) < 1e-12:
        raise ValueError("Cette fenêtre est nulle pour cette taille : augmentez le nombre d’échantillons ou désactivez la compensation")
    processed = values[:m] * weights
    result = dict(n=n, retained=m, length=length, sampleRate=sample_rate, windowKind=window,
                  duration=n / sample_rate, resolution=sample_rate / m,
                  spacing=sample_rate / length, gain=gain,
                  times=start + np.arange(m) / sample_rate, window=weights, values=processed,
                  original=coefficients(values, sample_rate, n, n),
                  processed=coefficients(processed, sample_rate, length,
                                         float(weights.sum()) if compensate else m))
    if length > n:
        result["paddingTimes"] = start + np.arange(n, length) / sample_rate
    return result
