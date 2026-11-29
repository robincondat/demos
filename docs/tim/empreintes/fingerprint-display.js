// Display-only transparency: the scientific buffers remain untouched.
export function renderFingerprint(canvas, { width, height, data }) {
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const frame = context.createImageData(width, height);
  for (let i = 0; i < data.length; i++) frame.data[i * 4 + 3] = 255 - data[i];
  context.putImageData(frame, 0, 0);
}
