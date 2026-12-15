// Display-only transfer function. Scientific values and cursor readings stay raw.
const stops = [
  [68, 1, 84],
  [59, 82, 139],
  [33, 145, 140],
  [94, 201, 98],
  [253, 231, 37],
];
export function matrixPixels(image, { min, max }, logarithmic = true) {
  const rgba = new Uint8ClampedArray(image.data.length * 4);
  for (let i = 0; i < image.data.length; i++) {
    let t = Math.max(0, Math.min(1, (image.data[i] - min) / (max - min)));
    if (logarithmic) {
      const span = Math.max(99, max - min);
      t = Math.log1p(span * t) / Math.log1p(span);
    }
    const position = t * (stops.length - 1),
      index = Math.min(stops.length - 2, Math.floor(position));
    const fraction = position - index;
    for (let c = 0; c < 3; c++)
      rgba[i * 4 + c] =
        stops[index][c] + fraction * (stops[index + 1][c] - stops[index][c]);
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
export function renderMatrix(canvas, image, range, logarithmic) {
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d"),
    frame = context.createImageData(image.width, image.height);
  frame.data.set(matrixPixels(image, range, logarithmic));
  context.putImageData(frame, 0, 0);
}
