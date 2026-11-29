"""Fixed TDM9 pipeline and JSON bridge for the browser worker."""
import base64
import io
import json
import numpy as np
import cv2
from PIL import Image
from .detection import preprocessing, detect_terminaisons, detect_bifurcations, filter_minutiaes
from .orientation import orientation_minutiae
from .appariement import match

cache = {}


def analyze(key, encoded, reference=False):
    content = base64.b64decode(encoded)
    image = Image.open(io.BytesIO(content))
    image.load()
    rgb = np.asarray(image.convert("RGB"))
    if not reference and (not np.all(rgb == rgb[:, :, :1]) or not np.isin(rgb, [0, 255]).all()):
        raise ValueError("Chargez une image binaire (0 et 255), avec les crêtes noires sur fond blanc.")
    gray = cv2.imdecode(np.frombuffer(content, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
    if gray is None:
        raise ValueError("Impossible de décoder cette image.")
    skeleton = preprocessing(gray)
    raw_t, raw_b = detect_terminaisons(skeleton), detect_bifurcations(skeleton)
    filtered_t, filtered_b = filter_minutiaes(skeleton, raw_t, raw_b)
    t, b = orientation_minutiae(skeleton, filtered_t, filtered_b)
    cache[key] = (t, b)
    def points(array):
        return [] if array is None else np.where(np.isfinite(array), array, np.nan).tolist()
    # JSON null represents orientations that cannot be estimated reliably.
    result = dict(width=gray.shape[1], height=gray.shape[0],
                  original=gray.ravel().tolist(), skeleton=(255 * (~skeleton).astype(np.uint8)).ravel().tolist(),
                  raw=[points(raw_t), points(raw_b)], filtered=[points(filtered_t), points(filtered_b)],
                  oriented=[points(t), points(b)])
    return json.dumps(result).replace("NaN", "null")


def compare(suspect, reference):
    t, b = cache[suspect]
    if not any(len(a) and np.isfinite(a[:, 2:]).all(axis=1).any() for a in (t, b)):
        raise ValueError("L’image du suspect ne contient aucune minutie orientée exploitable.")
    score, pairs_t, pairs_b = match(t, b, *cache[reference])
    return json.dumps(dict(score=float(score), pairs=[pairs_t.tolist(), pairs_b.tolist()]))
