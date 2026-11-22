import { createImage } from "./image.js?v=20261106-science1";

export const MEDICAL_DEFAULTS = {
  level: -650,
  window: 700,
  threshold: 220,
  minArea: 1000,
  maxMean: 127,
  erosion: 5,
  vesselThreshold: -500,
};

export function windowCT(image, level, window) {
  if (!Number.isFinite(level) || !Number.isFinite(window) || window <= 0)
    throw Error("Le niveau doit être fini et la fenêtre strictement positive.");
  const min = level - window / 2;
  const data = Uint8Array.from(image.data, (value) =>
    Math.floor(255 * Math.max(0, Math.min(1, (value - min) / window))),
  );
  return createImage({ ...image, data, range: { min: 0, max: 255 } });
}

export function segmentCT(image, settings, cv) {
  const s = { ...MEDICAL_DEFAULTS, ...settings };
  if (
    !Number.isFinite(s.threshold) ||
    s.threshold < 0 ||
    s.threshold > 255 ||
    !Number.isFinite(s.minArea) ||
    s.minArea < 0 ||
    !Number.isFinite(s.maxMean) ||
    s.maxMean < 0 ||
    s.maxMean > 255 ||
    !Number.isFinite(s.vesselThreshold)
  )
    throw Error("Paramètres de segmentation invalides.");
  if (!Number.isInteger(s.erosion) || s.erosion < 1 || s.erosion > 51 || s.erosion % 2 !== 1)
    throw Error("L’érosion exige une taille impaire entre 1 et 51.");
  const normalized = windowCT(image, s.level, s.window),
    owned = [];
  const keep = (m) => {
    owned.push(m);
    return m;
  };
  try {
    const input = keep(cv.matFromArray(image.height, image.width, cv.CV_8UC1, normalized.data));
    const binary = keep(new cv.Mat());
    cv.threshold(input, binary, s.threshold, 255, cv.THRESH_BINARY);
    const contours = keep(new cv.MatVector()),
      hierarchy = keep(new cv.Mat());
    cv.findContours(binary, contours, hierarchy, cv.RETR_TREE, cv.CHAIN_APPROX_NONE);
    const allEdges = keep(cv.Mat.zeros(image.height, image.width, cv.CV_8UC1));
    const edges = keep(cv.Mat.zeros(image.height, image.width, cv.CV_8UC1));
    const lungs = keep(cv.Mat.zeros(image.height, image.width, cv.CV_8UC1));
    const region = keep(new cv.Mat()),
      selected = keep(new cv.MatVector());
    cv.drawContours(allEdges, contours, -1, new cv.Scalar(255), 1);
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      try {
        if (cv.contourArea(contour) <= s.minArea) continue;
        region.create(image.height, image.width, cv.CV_8UC1);
        region.setTo(new cv.Scalar(0));
        cv.drawContours(region, contours, i, new cv.Scalar(255), cv.FILLED);
        if (cv.mean(binary, region)[0] < s.maxMean) selected.push_back(contour);
      } finally {
        contour.delete();
      }
    }
    if (selected.size()) {
      cv.drawContours(lungs, selected, -1, new cv.Scalar(255), cv.FILLED);
      cv.drawContours(edges, selected, -1, new cv.Scalar(255), 1);
    }
    const kernel = keep(
      cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(s.erosion, s.erosion)),
    );
    const eroded = keep(new cv.Mat());
    cv.erode(lungs, eroded, kernel);
    const vessels = new Uint8Array(image.data.length);
    const uncorrected = new Uint8Array(image.data.length);
    let lungPixels = 0,
      vesselPixels = 0;
    for (let i = 0; i < vessels.length; i++) {
      if (lungs.data[i]) lungPixels++;
      if (image.data[i] >= s.vesselThreshold) {
        if (lungs.data[i]) uncorrected[i] = 255;
        if (eroded.data[i]) {
          vessels[i] = 255;
          vesselPixels++;
        }
      }
    }
    return {
      normalized: normalized.data,
      binary: binary.data.slice(),
      allEdges: allEdges.data.slice(),
      edges: edges.data.slice(),
      lungs: lungs.data.slice(),
      eroded: eroded.data.slice(),
      vessels,
      uncorrected,
      lungPixels,
      vesselPixels,
      ratio: lungPixels ? vesselPixels / lungPixels : null,
      contourCount: contours.size(),
      selectedCount: selected.size(),
    };
  } finally {
    for (const mat of owned.reverse()) mat.delete();
  }
}
