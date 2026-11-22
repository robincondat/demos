"""Continuous-time transfer functions and time responses, shared by Automatique demos."""

import ast
import math
import warnings
import numpy as np
import control as ct
from tds_signals import prepare_signals, sample_counts


def transfer_function(config):
    if config.get("mode", "first") == "first":
        try:
            gain, tau = float(config["gain"]), float(config["tau"])
        except (TypeError, ValueError) as error:
            raise ValueError("Saisissez K et τ.") from error
        if not np.isfinite(gain) or not np.isfinite(tau) or tau <= 0:
            raise ValueError("K doit être fini et τ strictement positif.")
        return np.array([gain]), np.array([tau, 1.0])
    expression = config.get("expression", "").replace("^", "**")
    if len(expression) > 2000:
        raise ValueError("Expression de H(s) trop longue.")
    parameters = config.get("parameters", {})

    def checked(pair):
        n, d = (np.trim_zeros(np.asarray(p, dtype=float), "f") for p in pair)
        if not d.size:
            raise ValueError("Dénominateur nul dans H(s).")
        if not n.size:
            n = np.array([0.0])
        if max(n.size, d.size) > 13 or not all(np.all(np.isfinite(p)) for p in (n, d)):
            raise ValueError(
                "H(s) doit être rationnelle, finie et de degré au plus 12."
            )
        return n, d

    def visit(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return checked(([node.value], [1]))
        if isinstance(node, ast.Name):
            if node.id == "s":
                return np.array([1.0, 0.0]), np.array([1.0])
            value = {"pi": math.pi, "e": math.e, **parameters}.get(node.id)
            if value is None:
                raise ValueError(f"Définissez le paramètre {node.id}.")
            return checked(([float(value)], [1]))
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            n, d = visit(node.operand)
            return (-n if isinstance(node.op, ast.USub) else n), d
        if isinstance(node, ast.BinOp):
            n, d = visit(node.left)
            if isinstance(node.op, ast.Pow):
                power = node.right
                if (
                    not isinstance(power, ast.Constant)
                    or type(power.value) is not int
                    or not 0 <= power.value <= 12
                ):
                    raise ValueError(
                        "Les puissances doivent être des entiers entre 0 et 12."
                    )
                a, b = np.array([1.0]), np.array([1.0])
                for _ in range(power.value):
                    a, b = np.polymul(a, n), np.polymul(b, d)
                    checked((a, b))
                return checked((a, b))
            m, e = visit(node.right)
            if isinstance(node.op, (ast.Add, ast.Sub)):
                sign = -1 if isinstance(node.op, ast.Sub) else 1
                return checked(
                    (
                        np.polyadd(np.polymul(n, e), sign * np.polymul(m, d)),
                        np.polymul(d, e),
                    )
                )
            if isinstance(node.op, ast.Mult):
                return checked((np.polymul(n, m), np.polymul(d, e)))
            if isinstance(node.op, ast.Div):
                return checked((np.polymul(n, e), np.polymul(d, m)))
        raise ValueError(
            "Utilisez s, des paramètres réels et les opérateurs +, −, *, /, ^ avec parenthèses."
        )

    try:
        return visit(ast.parse(expression, mode="eval").body)
    except (SyntaxError, RecursionError) as error:
        raise ValueError("Expression H(s) invalide.") from error


def validate_payload(payload):
    if len(payload.get("signals", [])) > 1:
        raise ValueError("Un seul signal d’entrée est autorisé.")
    sample_counts(payload.get("signals", []))


def analyze_system(system):
    poles = ct.poles(system)
    stable = bool(np.all(poles.real < 0))
    analysis = {
        "poles": [[float(p.real), float(p.imag)] for p in poles],
        "stable": stable,
        "performance": None,
        "message": "",
        "frequency": frequency_response(system),
    }
    if not stable:
        analysis["message"] = (
            "Les performances indicielles ne sont pas définies pour ce système non asymptotiquement stable."
        )
        return analysis
    try:
        gain = float(ct.dcgain(system))
        if not np.isfinite(gain) or gain == 0:
            analysis["message"] = (
                "Les temps relatifs à une valeur finale nulle ne sont pas définis."
            )
            analysis["performance"] = {
                "SteadyStateValue": gain if np.isfinite(gain) else None
            }
            return analysis
        info = ct.step_info(
            system,
            SettlingTimeThreshold=0.05,
            RiseTimeLimits=(0.1, 0.9),
            timepts_num=2000,
        )
        analysis["performance"] = {
            name: float(info[name]) if np.isfinite(info[name]) else None
            for name in ("SteadyStateValue", "RiseTime", "SettlingTime", "Overshoot", "PeakTime")
        }
    except (ValueError, IndexError, OverflowError, np.linalg.LinAlgError):
        analysis["message"] = (
            "Les performances indicielles ne peuvent pas être estimées pour ce système."
        )
    return analysis


def frequency_response(system):
    """Positive pulsations, independent of the temporal input and sampling rate."""
    features = np.concatenate((ct.poles(system), ct.zeros(system)))
    scales = np.abs(features)
    scales = scales[np.isfinite(scales) & (scales > 0)]
    low = np.floor(np.log10(np.min(scales))) - 2 if scales.size else -2
    high = np.ceil(np.log10(np.max(scales))) + 2 if scales.size else 2
    omega = np.logspace(low, high, 2001)
    with np.errstate(divide="ignore", invalid="ignore"):
        response = ct.frequency_response(system, omega)
        magnitude = np.asarray(response.magnitude).reshape(-1)
        phase = np.rad2deg(np.unwrap(np.asarray(response.phase).reshape(-1)))
        gain = 20 * np.log10(magnitude)
    valid = np.isfinite(gain) & np.isfinite(phase)
    return {"omega": omega[valid], "gain": gain[valid], "phase": phase[valid]}


def compute_configuration(payload, corrected=False):
    validate_payload(payload)
    n, d = transfer_function(payload["system"])
    if corrected:
        cn, cd = transfer_function(payload["corrector"])
        n, d = np.polymul(n, cn), np.polymul(d, cd)
    if len(n) > len(d):
        raise ValueError(
            "La fonction de transfert doit être propre (degré numérateur ≤ dénominateur)."
        )
    system = ct.tf(n, d)
    loop = payload.get("loop", "open")
    if loop not in {"open", "closed"}:
        raise ValueError("Choisissez une boucle ouverte ou fermée.")
    if loop == "closed":
        try:
            system = ct.feedback(system, 1, sign=-1)
        except (ValueError, ZeroDivisionError) as error:
            raise ValueError("Le retour unitaire conduit à une fonction de transfert non définie.") from error
        n = np.asarray(system.num[0][0], dtype=float)
        d = np.asarray(system.den[0][0], dtype=float)
        if len(n) > len(d):
            raise ValueError("Le système bouclé doit être propre.")
    analysis = analyze_system(system)
    analysis["loop"] = loop
    if payload.get("inputKind") is None:
        return {"signals": [], "response": None, "analysis": analysis}
    kind = payload.get("inputKind", "step")
    prepared = []
    if kind == "custom":
        prepared = prepare_signals(payload["signals"])
        if not prepared:
            return {"signals": [], "response": None, "analysis": analysis}
        times = np.asarray(prepared[0]["times"], float)
        values = np.asarray(prepared[0]["values"], float)
    elif kind in {"step", "impulse"}:
        try:
            duration, rate = float(payload["duration"]), float(payload["sampleRate"])
        except (TypeError, ValueError) as error:
            raise ValueError(
                "Saisissez la durée et la fréquence d’échantillonnage."
            ) from error
        if (
            not np.isfinite(duration)
            or not np.isfinite(rate)
            or duration <= 0
            or rate <= 0
        ):
            raise ValueError(
                "La durée et la fréquence d’échantillonnage doivent être positives."
            )
        count = math.ceil(duration * rate)
        if count < 2 or count > 200000:
            raise ValueError("Choisissez entre 2 et 200 000 échantillons.")
        times = np.arange(count) / rate
        values = np.ones(count) if kind == "step" else None
    else:
        raise ValueError("Type d’entrée inconnu.")
    if times.size < 2:
        raise ValueError("Le signal doit comporter au moins deux échantillons.")
    relative = times - times[0]
    if kind == "impulse" and len(n) == len(d) and n[0] != 0:
        raise ValueError(
            "La réponse impulsionnelle comporte un Dirac en sortie : choisissez une fonction strictement propre pour cette vue."
        )
    with warnings.catch_warnings():
        warnings.filterwarnings(
            "ignore", message="Badly conditioned filter coefficients.*"
        )
        if not np.any(n):
            output = np.zeros_like(times)
        elif kind == "impulse":
            response = ct.impulse_response(system, timepts=relative)
            output = np.asarray(response.outputs).reshape(-1)
        elif kind == "step":
            response = ct.step_response(system, timepts=relative)
            output = np.asarray(response.outputs).reshape(-1)
        else:
            response = ct.forced_response(
                system, timepts=relative, inputs=values, initial_state=0
            )
            output = np.asarray(response.outputs).reshape(-1)
    if not np.all(np.isfinite(output)):
        raise ValueError(
            "La réponse diverge numériquement : réduisez la durée ou vérifiez H(s)."
        )
    poles = ct.poles(system)
    return {
        "signals": prepared,
        "analysis": analysis,
        "response": {
            "times": times,
            "input": values,
            "output": output,
            "numerator": n,
            "denominator": d,
            "stable": bool(np.all(poles.real < 0)),
        },
    }


def compute(payload):
    result = compute_configuration(payload)
    if payload.get("corrector") is not None:
        result["corrected"] = compute_configuration(payload, corrected=True)
    result["saved"] = []
    for setting in payload.get("saved", []):
        model = {**payload, "system": setting["system"], "corrector": setting.get("corrector")}
        try:
            comparison = compute_configuration(model, corrected=model["corrector"] is not None)
            result["saved"].append({**comparison, **{key: setting[key] for key in ("key", "label", "color")}})
        except (ValueError, OverflowError, np.linalg.LinAlgError) as error:
            result["saved"].append({"key": setting["key"], "label": setting["label"], "error": str(error)})
    return result
