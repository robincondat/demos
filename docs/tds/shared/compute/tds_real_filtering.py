"""Causal RIF/RII design, analysis and stateful block filtering for TP8."""
import numpy as np
from scipy import signal
from tds_convolution import convolve_signals
from tds_fourier import spectrum


def design_filter(sample_rate, family="fir", kind="lowpass", cutoff=100, low=50, high=150,
                  taps=201, window="hann", prototype="butter", order=4, ripple=1, attenuation=40):
    try:
        rate = float(sample_rate)
    except (ValueError, TypeError) as error:
        raise ValueError("Saisissez une fréquence d’échantillonnage positive") from error
    if not np.isfinite(rate) or rate <= 0:
        raise ValueError("La fréquence d’échantillonnage doit être positive")
    if family not in {"fir", "iir"} or kind not in {"lowpass", "highpass", "bandpass", "bandstop"}:
        raise ValueError("Famille ou type de filtre inconnu")
    try:
        edges = [float(low), float(high)] if kind in {"bandpass", "bandstop"} else [float(cutoff)]
    except (TypeError, ValueError) as error:
        raise ValueError("Saisissez les fréquences de coupure") from error
    if any(not np.isfinite(edge) or not 0 < edge < rate / 2 for edge in edges):
        raise ValueError(f"Les coupures doivent être strictement comprises entre 0 et {rate / 2:g} Hz")
    if len(edges) == 2 and edges[0] >= edges[1]:
        raise ValueError("La coupure basse doit être inférieure à la coupure haute")
    if family == "fir":
        if not isinstance(taps, (int, float)) or isinstance(taps, bool) or not np.isfinite(taps) or taps < 3 or int(taps) != taps or int(taps) % 2 == 0:
            raise ValueError("Le nombre de coefficients RIF doit être un entier impair supérieur ou égal à 3")
        taps = int(taps)
        n = np.arange(taps) - (taps - 1) / 2
        def lowpass(edge):
            return 2 * edge / rate * np.sinc(2 * edge * n / rate)
        impulse = np.zeros(taps); impulse[taps // 2] = 1
        if kind == "lowpass": b = lowpass(edges[0])
        elif kind == "highpass": b = impulse - lowpass(edges[0])
        elif kind == "bandpass": b = lowpass(edges[1]) - lowpass(edges[0])
        else: b = impulse - (lowpass(edges[1]) - lowpass(edges[0]))
        windows = {"rectangular": np.ones, "hann": np.hanning, "hamming": np.hamming, "blackman": np.blackman}
        if window not in windows: raise ValueError("Fenêtre inconnue")
        b *= windows[window](taps)
        return dict(family=family, kind=kind, rate=rate, edges=edges, b=b, a=np.ones(1), sos=None,
                    h=b.copy(), delay=(taps - 1) / (2 * rate), realizedOrder=taps - 1)
    if not isinstance(order, (int, float)) or isinstance(order, bool) or not np.isfinite(order) or order < 1 or order > 20 or int(order) != order:
        raise ValueError("L’ordre RII doit être un entier entre 1 et 20")
    if prototype not in {"butter", "cheby1", "cheby2", "ellip"}:
        raise ValueError("Prototype RII inconnu")
    extra = {}
    if prototype in {"cheby1", "ellip"}:
        if ripple is None or not np.isfinite(ripple) or ripple <= 0: raise ValueError("L’ondulation doit être positive")
        extra["rp"] = ripple
    if prototype in {"cheby2", "ellip"}:
        if attenuation is None or not np.isfinite(attenuation) or attenuation <= 0: raise ValueError("L’atténuation doit être positive")
        extra["rs"] = attenuation
    if prototype == "ellip" and attenuation <= ripple:
        raise ValueError("L’atténuation doit être supérieure à l’ondulation")
    sos = getattr(signal, prototype)(int(order), **extra, Wn=edges if len(edges) == 2 else edges[0], btype=kind, fs=rate, output="sos")
    b, a = signal.sos2tf(sos)
    while len(b) > 1 and len(a) > 1 and b[-1] == 0 and a[-1] == 0:
        b, a = b[:-1], a[:-1]
    poles = signal.sos2zpk(sos)[1]
    radius = float(np.max(np.abs(poles)))
    if radius >= 1: raise ValueError("Le filtre conçu n’est pas stable numériquement")
    size = int(np.clip(np.ceil(np.log(1e-6) / np.log(max(radius, 1e-12))), 256, 20000))
    impulse = np.zeros(size); impulse[0] = 1
    return dict(family=family, kind=kind, rate=rate, edges=edges, b=b, a=a, sos=sos,
                h=signal.sosfilt(sos, impulse), delay=None, realizedOrder=int(order) * (2 if len(edges) == 2 else 1))


class StreamingFilter:
    """Zero initial state; state survives consecutive calls, never future input."""
    def __init__(self, design):
        self.design = design
        self.reset()

    def reset(self):
        self.state = np.zeros((len(self.design["sos"]), 2)) if self.design["sos"] is not None else np.zeros(len(self.design["b"]) - 1)

    def process(self, values):
        values = np.asarray(values, dtype=float)
        if values.ndim != 1 or not np.isfinite(values).all():
            raise ValueError("Le bloc doit contenir des échantillons finis")
        if not values.size: return values.copy()
        if self.design["sos"] is None:
            output, self.state = signal.lfilter(self.design["b"], self.design["a"], values, zi=self.state)
        else:
            output, self.state = signal.sosfilt(self.design["sos"], values, zi=self.state)
        if not np.isfinite(output).all(): raise ValueError("Le filtrage produit une valeur non finie")
        return output


def analyze_filter(values, design):
    values = np.asarray(values, dtype=float)
    if values.ndim != 1 or not values.size or not np.isfinite(values).all():
        raise ValueError("Le signal doit être un vecteur réel fini non vide")
    rate = design["rate"]
    if design["sos"] is None:
        output = convolve_signals(values, design["b"], sample_rate=rate)["values"][:values.size]
    else:
        output = StreamingFilter(design).process(values)
    f, amplitude, _ = spectrum(values, 1 / rate, "rfft")
    _, filtered_amplitude, _ = spectrum(output, 1 / rate, "rfft")
    result = analyze_response(design)
    result.update(values=output, frequencies=f, inputAmplitude=amplitude, outputAmplitude=filtered_amplitude)
    return result


def analyze_response(design):
    """Analyze a filter independently of an input signal."""
    rate = design["rate"]
    count = max(4096, min(65536, len(design["b"]) * 8))
    if design["sos"] is None: frequencies, response = signal.freqz(design["b"], design["a"], worN=count, fs=rate)
    else: frequencies, response = signal.sosfreqz(design["sos"], worN=count, fs=rate)
    edges = design["edges"]
    if design["kind"] == "lowpass": ideal = frequencies <= edges[0]
    elif design["kind"] == "highpass": ideal = frequencies >= edges[0]
    else:
        ideal = (frequencies >= edges[0]) & (frequencies <= edges[1])
        if design["kind"] == "bandstop": ideal = ~ideal
    return dict(responseFrequencies=frequencies, gain=np.abs(response),
                phase=np.unwrap(np.angle(response)), ideal=ideal.astype(float),
                impulseTimes=np.arange(len(design["h"])) / rate, impulse=design["h"],
                b=design["b"], a=design["a"], family=design["family"],
                delay=design["delay"], realizedOrder=design["realizedOrder"], sampleRate=rate)
