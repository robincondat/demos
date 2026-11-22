// Inverse closed-loop map: T = L/(1+L), hence L = T/(1-T).
export function nicholsGrid() {
  const lines = [];
  function contour(values, label) {
    let x = [],
      y = [];
    const flush = () => {
      if (x.length > 1)
        lines.push({
          x,
          y,
          label: "",
          tooltip: false,
          color: label.endsWith("dB") ? "#8799b0" : "#809d99",
          width: 1.15,
          dash: label.endsWith("dB") ? [5, 3] : [2, 3],
          labelText: label,
          labelColor: label.endsWith("dB") ? "#425b7a" : "#3f7068",
          labelIndex: label.endsWith("dB")
            ? y.indexOf(Math.max(...y))
            : y.reduce(
                (best, value, i) => (Math.abs(value + 25) < Math.abs(y[best] + 25) ? i : best),
                0,
              ),
        });
      x = [];
      y = [];
    };
    for (const [m, angle] of values) {
      const a = m * Math.cos(angle),
        b = m * Math.sin(angle),
        d = (1 - a) ** 2 + b * b;
      const re = (a - m * m) / d,
        im = b / d;
      const phase = (((((Math.atan2(im, re) * 180) / Math.PI) % 360) + 360) % 360) - 360;
      const gain = 20 * Math.log10(Math.hypot(re, im));
      if (!Number.isFinite(gain) || Math.abs(phase - (x.at(-1) ?? phase)) > 180) flush();
      if (Number.isFinite(gain)) {
        x.push(phase);
        y.push(gain);
      }
    }
    flush();
  }
  for (const db of [-40, -20, -12, -6, -3, -1, -0.5, 0, 0.25, 0.5, 1, 3, 6, 12])
    contour(
      Array.from({ length: 721 }, (_, i) => [
        10 ** (db / 20),
        ((-359.75 + (i * 359.5) / 720) * Math.PI) / 180,
      ]),
      `${db} dB`,
    );
  for (const deg of [-315, -270, -225, -180, -135, -90, -45])
    contour(
      Array.from({ length: 601 }, (_, i) => [
        10 ** ((-60 + (i * 100) / 600) / 20),
        (deg * Math.PI) / 180,
      ]),
      `${deg}°`,
    );
  return lines;
}
