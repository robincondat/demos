// Notebook pipeline: raw H/S counts, M/I, clipped lookup, elliptical sum,
// max-normalization followed by uint8 truncation and strict thresholding.
export function histogramHS(hsv) {
  const counts = new Float64Array(180 * 256);
  for (let i = 0; i < hsv.length; i += 3) counts[hsv[i] * 256 + hsv[i + 1]]++;
  return counts;
}
export function ratioHistogram(model, image) {
  return Float64Array.from(model, (value, i) =>
    image[i] > 0 ? Math.min(value / image[i], 1) : 0,
  );
}
export function backproject(hsv, ratio) {
  const data = new Float64Array(hsv.length / 3);
  for (let i = 0; i < data.length; i++)
    data[i] = Math.min(ratio[hsv[i * 3] * 256 + hsv[i * 3 + 1]], 1);
  return data;
}
export function normalizeFiltered(data) {
  let max = 0;
  for (const value of data) max = Math.max(max, value);
  return Uint8Array.from(data, (value) =>
    max > 0 ? Math.min(255, Math.floor((value * 255) / max)) : 0,
  );
}
export function thresholdMask(data, threshold) {
  return Uint8Array.from(data, (value) => (value > threshold ? 255 : 0));
}
export function cropImage(image, { x, y, width, height }) {
  if (
    ![x, y, width, height].every(Number.isInteger) ||
    x < 0 ||
    y < 0 ||
    width < 1 ||
    height < 1 ||
    x + width > image.width ||
    y + height > image.height
  )
    throw Error("La ROI doit être entièrement comprise dans l’image.");
  const data = new Uint8Array(width * height * 3);
  for (let row = 0; row < height; row++)
    data.set(
      image.data.subarray(
        ((y + row) * image.width + x) * 3,
        ((y + row) * image.width + x + width) * 3,
      ),
      row * width * 3,
    );
  return { width, height, channels: 3, data };
}
export function analyzeHSV(source, cv) {
  let rgb, hsv;
  try {
    rgb = cv.matFromArray(source.height, source.width, cv.CV_8UC3, source.data);
    hsv = new cv.Mat();
    cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV);
    const data = new Uint8Array(hsv.data);
    return { hsv: data, histogram: histogramHS(data) };
  } finally {
    rgb?.delete();
    hsv?.delete();
  }
}
// Transpose H-first scientific arrays for display: H horizontal, S upwards.
// Keep original values so display ranges and cursor readings remain meaningful.
export function histogramImage(values) {
  const data = new Float64Array(180 * 256);
  for (let h = 0; h < 180; h++)
    for (let s = 0; s < 256; s++)
      data[(255 - s) * 180 + h] = values[h * 256 + s];
  return { width: 180, height: 256, channels: 1, data };
}
export function prepareBackprojection(image, roi, cv) {
  const mats = [];
  const mat = (...args) => {
    const m = new cv.Mat(...args);
    mats.push(m);
    return m;
  };
  function hsv(source) {
    const rgb = mat(source.height, source.width, cv.CV_8UC3),
      result = mat();
    rgb.data.set(source.data);
    cv.cvtColor(rgb, result, cv.COLOR_RGB2HSV);
    return new Uint8Array(result.data);
  }
  try {
    const imageHSV = hsv(image),
      roiHSV = hsv(roi);
    const I = histogramHS(imageHSV),
      M = histogramHS(roiHSV),
      R = ratioHistogram(M, I);
    const B = backproject(imageHSV, R);
    const src = mat(image.height, image.width, cv.CV_64FC1),
      filtered = mat();
    src.data64F.set(B);
    const kernel = cv.getStructuringElement(
      cv.MORPH_ELLIPSE,
      new cv.Size(5, 5),
    );
    mats.push(kernel);
    cv.filter2D(
      src,
      filtered,
      -1,
      kernel,
      new cv.Point(-1, -1),
      0,
      cv.BORDER_DEFAULT,
    );
    return {
      imageHSV,
      roiHSV,
      I,
      M,
      R,
      B,
      filtered: normalizeFiltered(filtered.data64F),
    };
  } finally {
    mats.forEach((m) => m.delete());
  }
}
export function segment(image, prepared, { threshold = 50 } = {}) {
  const mask = thresholdMask(prepared.filtered, threshold);
  const selected = Uint8Array.from(image.data, (value, i) =>
    mask[Math.floor(i / 3)] ? value : 0,
  );
  return { mask, selected };
}
