// Vector annotations share the image transform without rasterizing the markers.
const NS = "http://www.w3.org/2000/svg";
export function createAnnotations(canvas) {
  const svg = document.createElementNS(NS, "svg");
  svg.classList.add("image-annotations");
  svg.setAttribute("aria-hidden", "true");
  const group = document.createElementNS(NS, "g");
  svg.append(group);
  canvas.after(svg);
  function sync() {
    const stage = canvas.parentElement;
    svg.setAttribute("viewBox", `0 0 ${stage.clientWidth || 1} ${stage.clientHeight || 1}`);
    svg.style.width = `${stage.clientWidth}px`;
    svg.style.height = `${stage.clientHeight}px`;
    // Transform the vector geometry, not the SVG surface: CSS scaling the
    // surface would also magnify strokes and can reuse a rasterized layer.
    const matrix = new DOMMatrixReadOnly(canvas.style.transform || undefined);
    group.setAttribute("transform", `matrix(${matrix.a} ${matrix.b} ${matrix.c} ${matrix.d} ${matrix.e} ${matrix.f})`);
  }
  new MutationObserver(sync).observe(canvas, {
    attributes: true,
    attributeFilter: ["style", "width", "height"],
  });
  return {
    clear() {
      group.replaceChildren();
      sync();
    },
    path(d, color, opacity = 1) {
      if (!d) return;
      const path = document.createElementNS(NS, "path");
      for (const [key, value] of Object.entries({
        d,
        stroke: color,
        fill: "none",
        "stroke-width": 2.3,
        "stroke-opacity": opacity,
        "vector-effect": "non-scaling-stroke",
      }))
        path.setAttribute(key, value);
      group.append(path);
      sync();
    },
  };
}
export function circle(x, y, radius = 3.5) {
  return `M${x + radius},${y}a${radius},${radius} 0 1,0 ${-2 * radius},0a${radius},${radius} 0 1,0 ${2 * radius},0 `;
}
