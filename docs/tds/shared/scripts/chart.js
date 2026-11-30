const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const escapeLabel = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
const format = (value) => {
  const absolute = Math.abs(value);
  if (absolute && (absolute >= 1e4 || absolute < 1e-3)) return value.toExponential(3);
  return Number(value.toPrecision(5)).toString();
};

/**
 * Réduit une série dense sans perdre ses extrema locaux.
 *
 * Un échantillonnage régulier par pas peut entièrement sauter une raie FFT
 * étroite. Chaque colonne conserve donc les indices de son minimum et de son
 * maximum, dans leur ordre temporel/fréquentiel d'origine.
 */
export function peakPreservingIndices(values, start, end, targetBuckets) {
  const count = Math.max(0, end - start),
    buckets = Math.max(1, Math.floor(targetBuckets));
  if (count <= buckets * 2) return Array.from({ length: count }, (_, index) => start + index);
  const indices = [];
  for (let bucket = 0; bucket < buckets; bucket++) {
    const from = start + Math.floor((bucket * count) / buckets),
      to = start + Math.floor(((bucket + 1) * count) / buckets);
    if (from >= to) continue;
    let minIndex = from,
      maxIndex = from;
    for (let index = from + 1; index < to; index++) {
      if (values[index] < values[minIndex]) minIndex = index;
      if (values[index] > values[maxIndex]) maxIndex = index;
    }
    const first = Math.min(minIndex, maxIndex),
      second = Math.max(minIndex, maxIndex);
    if (indices.at(-1) !== first) indices.push(first);
    if (second !== first) indices.push(second);
  }
  return indices;
}

export function createChart({
  stage,
  canvas,
  tooltip,
  xLabel,
  yLabel,
  onPointerTime,
  crosshair = true,
  parametric = false,
  formatX = format,
  formatTooltip = null,
  snapToSamples = false,
}) {
  let linkedCursor = null;
  let pointerClientX = null;
  let cursor = null;
  let parametricHover = null;
  const viewListeners = new Set();
  const notifyView = () => viewListeners.forEach((listener) => listener([viewMin, viewMax]));
  let series = [],
    fullMin = 0,
    fullMax = 1,
    viewMin = 0,
    viewMax = 1,
    drag = null;
  const margins = { left: 62, right: 18, top: 18, bottom: 42 };
  let fixedYRange = null;
  let regions = [];
  let guides = [];
  let guideTargets = [],
    hoveredGuide = null;
  function hitGuide(event) {
    const rect = stage.getBoundingClientRect();
    return (
      guideTargets.find(
        (target) =>
          Math.hypot(event.clientX - rect.left - target.x, event.clientY - rect.top - target.y) <=
          9,
      ) || null
    );
  }
  let yCache = null;
  const samplingCache = new WeakMap();
  const reading = {
    reticle: false,
    enabled: false,
    allCurves: false,
    seriesLabel: null,
    placing: null,
  };
  let measurements = [null, null];
  const measurementListeners = new Set();
  function readingSeries() {
    return (
      series.find((item) => item.label === reading.seriesLabel) ||
      series.filter((item) => item.tooltip !== false).at(-1)
    );
  }
  function sampleAt(value, item = readingSeries()) {
    if (!item || value === null) return null;
    const next = clamp(lowerBound(item.x, value), 0, item.x.length - 1),
      previous = Math.max(0, next - 1);
    const index =
      Math.abs(item.x[previous] - value) < Math.abs(item.x[next] - value) ? previous : next;
    return { x: item.x[index], y: item.y[index] };
  }
  function readMeasurements() {
    const points = measurements.map((value) => sampleAt(value));
    return {
      a: points[0],
      b: points[1],
      label: readingSeries()?.label || "",
      dx: points.every(Boolean) ? points[1].x - points[0].x : null,
      dy: points.every(Boolean) ? points[1].y - points[0].y : null,
      ...(reading.allCurves
        ? {
            curves: series
              .filter((item) => item.tooltip !== false)
              .map((item) => {
                const [a, b] = measurements.map((value) => sampleAt(value, item));
                return {
                  label: item.label,
                  color: item.color,
                  a,
                  b,
                  dy: a && b ? b.y - a.y : null,
                };
              }),
          }
        : {}),
    };
  }
  function notifyMeasurements() {
    const values = readMeasurements();
    measurementListeners.forEach((listener) => listener(values));
  }
  const axisLabel = () => (typeof xLabel === "function" ? xLabel() : xLabel);
  function setData(nextSeries, options = {}) {
    parametricHover = null;
    yCache = null;
    for (const item of nextSeries) samplingCache.delete(item);
    fixedYRange = options.yRange || null;
    regions = options.regions || [];
    series = nextSeries.filter(({ x, y }) => x.length && y.length);
    if (!series.length) {
      linkedCursor = null;
      pointerClientX = null;
      measurements = [null, null];
    }
    if (series.length) {
      fullMin = Math.min(...series.map(({ x }) => (parametric ? Math.min(...x) : x[0])));
      fullMax = Math.max(...series.map(({ x }) => (parametric ? Math.max(...x) : x[x.length - 1])));
      if (fullMin === fullMax) fullMax = fullMin + 1;
    }
    if (options.domain) [fullMin, fullMax] = options.domain;
    if (options.preserveView) render();
    else fit();
  }
  function visibleYRange() {
    if (fixedYRange) return fixedYRange;
    if (yCache && yCache.min === viewMin && yCache.max === viewMax) return yCache.range;
    let min = Infinity,
      max = -Infinity;
    for (const item of series)
      for (
        let i = parametric ? 0 : lowerBound(item.x, viewMin);
        i < item.x.length && (parametric || item.x[i] <= viewMax);
        i++
      ) {
        if (parametric && (item.x[i] < viewMin || item.x[i] > viewMax)) continue;
        min = Math.min(min, item.y[i]);
        max = Math.max(max, item.y[i]);
      }
    let range;
    if (!Number.isFinite(min)) range = [-1, 1];
    else if (min === max) {
      const padding = Math.abs(min) * 0.1 || 1;
      range = [min - padding, max + padding];
    } else {
      const padding = (max - min) * 0.08;
      range = [min - padding, max + padding];
    }
    yCache = { min: viewMin, max: viewMax, range };
    return range;
  }
  function lowerBound(values, target) {
    let low = 0,
      high = values.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[middle] < target) low = middle + 1;
      else high = middle;
    }
    return low;
  }
  function resize() {
    const ratio = devicePixelRatio || 1,
      width = Math.max(320, stage.clientWidth),
      height = Math.max(210, stage.clientHeight);
    if (
      canvas.width !== Math.round(width * ratio) ||
      canvas.height !== Math.round(height * ratio)
    ) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    return { ratio, width, height };
  }
  function render() {
    cursor = parametricHover
      ? parametricHover.x
      : series.length
        ? pointerClientX !== null
          ? pointerX({ clientX: pointerClientX })
          : linkedCursor
        : null;
    if (snapToSamples && !parametric && cursor !== null) cursor = nearestSampleX(cursor);
    const { ratio, width, height } = resize(),
      context = canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const plotWidth = width - margins.left - margins.right,
      plotHeight = height - margins.top - margins.bottom,
      [yMin, yMax] = visibleYRange();
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.font = "11px Inter, system-ui, sans-serif";
    context.lineWidth = 1;
    for (let index = 0; index <= 5; index++) {
      const x = margins.left + (plotWidth * index) / 5,
        xValue = viewMin + ((viewMax - viewMin) * index) / 5;
      context.strokeStyle = "#e4eaf1";
      context.beginPath();
      context.moveTo(x, margins.top);
      context.lineTo(x, margins.top + plotHeight);
      context.stroke();
      context.fillStyle = "#65758c";
      context.textAlign = "center";
      context.fillText(formatX(xValue), x, height - 19);
      const y = margins.top + (plotHeight * index) / 5,
        yValue = yMax - ((yMax - yMin) * index) / 5;
      context.strokeStyle = "#e4eaf1";
      context.beginPath();
      context.moveTo(margins.left, y);
      context.lineTo(width - margins.right, y);
      context.stroke();
      context.textAlign = "right";
      context.fillText(format(yValue), margins.left - 8, y + 4);
    }
    const mapX = (value) => margins.left + ((value - viewMin) / (viewMax - viewMin)) * plotWidth,
      mapY = (value) => margins.top + ((yMax - value) / (yMax - yMin)) * plotHeight;
    context.save();
    context.beginPath();
    context.rect(margins.left, margins.top, plotWidth, plotHeight);
    context.clip();
    for (const region of regions) {
      const left = Math.max(viewMin, region.start),
        right = Math.min(viewMax, region.end);
      if (right <= left) continue;
      context.fillStyle = region.color || "#e07a2d20";
      context.fillRect(mapX(left), margins.top, mapX(right) - mapX(left), plotHeight);
    }
    for (const item of series) {
      const start = parametric ? 0 : Math.max(0, lowerBound(item.x, viewMin) - 1),
        end = parametric ? item.x.length : Math.min(item.x.length, lowerBound(item.x, viewMax) + 1),
        cached = samplingCache.get(item),
        visibleIndices =
          cached && cached.start === start && cached.end === end && cached.width === plotWidth
            ? cached.indices
            : parametric || item.pointsOnly
              ? Array.from({ length: end - start }, (_, i) => start + i)
              : peakPreservingIndices(item.y, start, end, plotWidth);
      samplingCache.set(item, { start, end, width: plotWidth, indices: visibleIndices });
      if (item.signedFill && visibleIndices.length) {
        for (const [positive, color] of [
          [true, "#16866540"],
          [false, "#d34d7245"],
        ]) {
          context.save();
          context.beginPath();
          const zero = clamp(mapY(0), margins.top, margins.top + plotHeight);
          context.rect(
            margins.left,
            positive ? margins.top : zero,
            plotWidth,
            positive ? zero - margins.top : margins.top + plotHeight - zero,
          );
          context.clip();
          context.fillStyle = color;
          if (visibleIndices.length === 1) {
            const i = visibleIndices[0],
              half = (item.samplePeriod || 1) / 2;
            context.fillRect(
              mapX(item.x[i] - half),
              Math.min(mapY(0), mapY(item.y[i])),
              mapX(item.x[i] + half) - mapX(item.x[i] - half),
              Math.abs(mapY(item.y[i]) - mapY(0)),
            );
          } else {
            context.beginPath();
            context.moveTo(mapX(item.x[visibleIndices[0]]), mapY(0));
            for (const i of visibleIndices) context.lineTo(mapX(item.x[i]), mapY(item.y[i]));
            context.lineTo(mapX(item.x[visibleIndices.at(-1)]), mapY(0));
            context.closePath();
            context.fill();
          }
          context.restore();
        }
        continue;
      }
      context.beginPath();
      context.strokeStyle = item.color;
      context.lineWidth = item.width || 1.5;
      context.setLineDash(item.dash || []);
      if (item.marker === "cross") {
        for (const index of visibleIndices) {
          const x = mapX(item.x[index]),
            y = mapY(item.y[index]);
          context.moveTo(x - 5, y - 5);
          context.lineTo(x + 5, y + 5);
          context.moveTo(x - 5, y + 5);
          context.lineTo(x + 5, y - 5);
        }
      } else if (item.impulse) {
        context.moveTo(mapX(item.x[0]), mapY(0));
        context.lineTo(mapX(item.x[item.x.length - 1]), mapY(0));
        for (const index of visibleIndices) {
          if (!item.y[index]) continue;
          const x = mapX(item.x[index]),
            y = mapY(item.y[index]);
          const direction = item.y[index] > 0 ? 1 : -1;
          context.moveTo(x, mapY(0));
          context.lineTo(x, y);
          context.moveTo(x - 5, y + direction * 8);
          context.lineTo(x, y);
          context.lineTo(x + 5, y + direction * 8);
        }
      } else if (!item.pointsOnly)
        visibleIndices.forEach((index, position) => {
          const x = mapX(item.x[index]),
            y = mapY(item.y[index]);
          if (position === 0) context.moveTo(x, y);
          else {
            if (item.step) {
              const previous = visibleIndices[position - 1];
              const previousY = mapY(item.y[previous]);
              context.lineTo(x, previousY);
            }
            context.lineTo(x, y);
          }
        });
      context.stroke();
      if (item.showPoints && visibleIndices.length <= (item.pointLimit ?? 256)) {
        context.fillStyle = item.color;
        for (const index of visibleIndices) {
          context.beginPath();
          context.arc(mapX(item.x[index]), mapY(item.y[index]), 2.5, 0, 2 * Math.PI);
          context.fill();
        }
      }
    }
    context.setLineDash([]);
    const annotationBoxes = [];
    for (const item of series.filter((item) => item.labelText)) {
      const i = item.labelIndex ?? 0;
      context.font = "600 11px Inter, system-ui, sans-serif";
      context.textAlign = "left";
      const x = mapX(item.x[i]) + 3,
        y = mapY(item.y[i]) - 3;
      const w = context.measureText(item.labelText).width;
      if (
        x < margins.left ||
        x + w > width - margins.right ||
        y < margins.top + 10 ||
        y > height - margins.bottom
      )
        continue;
      if (
        annotationBoxes.some(
          (box) => x < box.x + box.w + 4 && x + w + 4 > box.x && Math.abs(y - box.y) < 13,
        )
      )
        continue;
      annotationBoxes.push({ x, y, w });
      context.fillStyle = "#ffffffed";
      context.fillRect(x - 3, y - 11, w + 6, 15);
      context.fillStyle = item.labelColor || "#425b7a";
      context.fillText(item.labelText, x, y);
    }
    guideTargets = [];
    for (const guide of guides) {
      context.save();
      context.strokeStyle = guide.color || "#7652a5";
      context.fillStyle = context.strokeStyle;
      context.lineWidth = 1;
      context.setLineDash([6, 4]);
      context.beginPath();
      if (guide.axis === "points") {
        // Only project selected intersections on this companion chart.
      } else if (guide.axis === "time") {
        context.moveTo(mapX(guide.value), margins.top);
        context.lineTo(mapX(guide.value), margins.top + plotHeight);
      } else {
        context.moveTo(margins.left, mapY(guide.value));
        context.lineTo(width - margins.right, mapY(guide.value));
      }
      context.stroke();
      context.setLineDash([]);
      for (const [index, point] of (guide.points || []).entries()) {
        const active = guide.activeIndices == null || guide.activeIndices.includes(index);
        const hovered = hoveredGuide?.guide === guide && hoveredGuide.index === index;
        if (
          guide.activeIndices != null &&
          point.x >= viewMin &&
          point.x <= viewMax &&
          mapY(point.y) >= margins.top &&
          mapY(point.y) <= margins.top + plotHeight
        )
          guideTargets.push({ guide, index, x: mapX(point.x), y: mapY(point.y) });
        if (active) {
          context.setLineDash([3, 4]);
          context.beginPath();
          context.moveTo(mapX(point.x), margins.top + plotHeight);
          context.lineTo(mapX(point.x), mapY(point.y));
          context.lineTo(margins.left, mapY(point.y));
          context.stroke();
          context.setLineDash([]);
        }
        if (hovered) {
          context.save();
          context.globalAlpha = 0.2;
          context.beginPath();
          context.arc(mapX(point.x), mapY(point.y), 10, 0, 2 * Math.PI);
          context.fill();
          context.restore();
        }
        context.beginPath();
        context.arc(mapX(point.x), mapY(point.y), hovered ? 6 : active ? 4 : 3, 0, 2 * Math.PI);
        if (active || hovered) context.fill();
        else context.stroke();
        if (!active) continue;
        context.font = "11px Inter, system-ui, sans-serif";
        context.textAlign = "left";
        const labelWidth = context.measureText(guide.label).width;
        context.fillText(
          guide.label,
          clamp(mapX(point.x) + 8, margins.left + 4, width - margins.right - labelWidth - 4),
          clamp(mapY(point.y) - 8, margins.top + 12, height - margins.bottom - 5),
        );
      }
      context.restore();
    }
    if (reading.enabled) {
      for (const [index, value] of measurements.entries()) {
        const point = sampleAt(value);
        if (!point || point.x < viewMin || point.x > viewMax) continue;
        const x = mapX(point.x),
          y = mapY(point.y),
          color = index === 0 ? "#a45b00" : "#7652a5";
        context.strokeStyle = color;
        context.lineWidth = 1.5;
        context.setLineDash([7, 4]);
        context.beginPath();
        context.moveTo(x, margins.top);
        context.lineTo(x, margins.top + plotHeight);
        context.stroke();
        context.setLineDash([]);
        context.fillStyle = color;
        context.beginPath();
        context.arc(x, y, 4, 0, 2 * Math.PI);
        context.fill();
        if (reading.allCurves)
          for (const item of series.filter((item) => item.tooltip !== false)) {
            const intersection = sampleAt(point.x, item);
            if (!intersection) continue;
            context.save();
            context.strokeStyle = item.color;
            context.fillStyle = item.color;
            context.globalAlpha = 0.55;
            context.setLineDash([3, 4]);
            context.beginPath();
            context.moveTo(margins.left, mapY(intersection.y));
            context.lineTo(width - margins.right, mapY(intersection.y));
            context.stroke();
            context.globalAlpha = 1;
            context.setLineDash([]);
            context.beginPath();
            context.arc(mapX(intersection.x), mapY(intersection.y), 4, 0, 2 * Math.PI);
            context.fill();
            context.restore();
          }
        context.textAlign = "left";
        context.fillText(index === 0 ? "A" : "B", x + 5, margins.top + 14 + index * 14);
      }
    }
    const reticlePoint = parametricHover || (reading.reticle ? sampleAt(cursor) : null);
    const reticlePoints = reticlePoint
      ? parametricHover
        ? [parametricHover]
        : reading.allCurves
          ? series
              .filter((item) => item.tooltip !== false)
              .map((item) => ({ ...sampleAt(cursor, item), color: item.color }))
          : [{ ...reticlePoint, color: "#6543a3" }]
      : [];
    if (crosshair && cursor !== null && cursor >= viewMin && cursor <= viewMax) {
      context.strokeStyle = "#7564c9";
      context.lineWidth = 1;
      context.setLineDash([4, 4]);
      context.beginPath();
      context.moveTo(mapX(reticlePoint?.x ?? cursor), margins.top);
      context.lineTo(mapX(reticlePoint?.x ?? cursor), margins.top + plotHeight);
      context.stroke();
      for (const point of reticlePoints) {
        context.strokeStyle = point.color;
        context.fillStyle = point.color;
        context.beginPath();
        context.moveTo(margins.left, mapY(point.y));
        context.lineTo(width - margins.right, mapY(point.y));
        context.stroke();
        context.beginPath();
        context.arc(mapX(point.x), mapY(point.y), 3.5, 0, 2 * Math.PI);
        context.fill();
      }
      context.setLineDash([]);
    }
    context.restore();
    // Coordinate labels are drawn outside the plot clip, directly on the axes.
    const guideLabels = { time: [], amplitude: [] };
    for (const guide of guides) {
      const color = guide.color || "#7652a5";
      const add = (axis, value) => {
        const position = axis === "time" ? mapX(value) : mapY(value);
        if (
          axis === "time"
            ? value < viewMin || value > viewMax
            : position < margins.top || position > margins.top + plotHeight
        )
          return;
        const text = axis === "time" ? formatX(value) : format(value);
        if (!guideLabels[axis].some((item) => item.text === text))
          guideLabels[axis].push({ position, text, color });
      };
      if (guide.axis !== "points") add(guide.axis === "time" ? "time" : "amplitude", guide.value);
      for (const [index, point] of (guide.points || []).entries()) {
        if (guide.activeIndices != null && !guide.activeIndices.includes(index)) continue;
        if (point.x < viewMin || point.x > viewMax) continue;
        add("time", point.x);
        add("amplitude", point.y);
      }
    }
    context.save();
    context.font = "11px Inter, system-ui, sans-serif";
    for (const [axis, labels] of Object.entries(guideLabels)) {
      labels.sort((a, b) => a.position - b.position);
      const lanes = [];
      const horizontal = axis === "time";
      const spacing = Math.min(17, (plotHeight - 20) / Math.max(1, labels.length - 1));
      if (!horizontal) {
        for (let i = 0; i < labels.length; i++)
          labels[i].position = Math.max(
            labels[i].position,
            i ? labels[i - 1].position + spacing : margins.top + 12,
          );
        for (let i = labels.length - 1; i >= 0; i--)
          labels[i].position = Math.min(
            labels[i].position,
            i === labels.length - 1
              ? height - margins.bottom - 5
              : labels[i + 1].position - spacing,
          );
      }
      for (const label of labels) {
        const w = Math.min(context.measureText(label.text).width + 8, plotWidth - 8);
        const x = horizontal
          ? clamp(label.position - w / 2, margins.left + 4, width - margins.right - w - 4)
          : margins.left + 4;
        let lane = lanes.findIndex((end) => end + 5 <= x);
        if (lane < 0) lane = lanes.length;
        lanes[lane] = x + w;
        const y = horizontal ? height - margins.bottom - 6 - lane * 18 : label.position;
        context.fillStyle = "#f0eafa";
        context.fillRect(x, y - 10, w, 15);
        context.textAlign = "left";
        context.fillStyle = label.color;
        context.fillText(label.text, x + 4, y + 1, w - 8);
      }
    }
    context.restore();
    if (reticlePoint && cursor >= viewMin && cursor <= viewMax) {
      const label = (text, x, y, align, color = "#6543a3") => {
        context.font = "11px Inter, system-ui, sans-serif";
        context.textAlign = align;
        const w = context.measureText(text).width + 8;
        context.fillStyle = "#f0eafa";
        context.fillRect(align === "right" ? x - w : x - w / 2, y - 10, w, 15);
        context.fillStyle = color;
        context.fillText(text, x, y + 1);
      };
      label(
        format(reticlePoint.x),
        clamp(mapX(reticlePoint.x), margins.left + 25, width - margins.right - 25),
        height - 19,
        "center",
      );
      const positions = reticlePoints
        .map((point) => ({
          point,
          y: clamp(mapY(point.y), margins.top + 10, height - margins.bottom - 4),
        }))
        .sort((a, b) => a.y - b.y);
      for (let i = 1; i < positions.length; i++)
        positions[i].y = Math.max(positions[i].y, positions[i - 1].y + 16);
      const overflow = Math.max(0, (positions.at(-1)?.y ?? 0) - (height - margins.bottom - 4));
      for (const { point, y } of positions)
        label(format(point.y), margins.left - 5, y - overflow, "right", point.color);
    }
    context.strokeStyle = "#aebac9";
    context.strokeRect(margins.left + 0.5, margins.top + 0.5, plotWidth, plotHeight);
    context.fillStyle = "#43536a";
    context.textAlign = "center";
    context.fillText(axisLabel(), margins.left + plotWidth / 2, height - 3);
    context.save();
    context.translate(13, margins.top + plotHeight / 2);
    context.rotate(-Math.PI / 2);
    context.fillText(yLabel(), 0, 0);
    context.restore();
    notifyMeasurements();
  }
  function fit() {
    parametricHover = null;
    viewMin = fullMin;
    viewMax = fullMax;
    tooltip.hidden = true;
    cursor = null;
    render();
    notifyView();
  }
  function pointerX(event) {
    const rect = stage.getBoundingClientRect(),
      plotWidth = rect.width - margins.left - margins.right;
    return (
      viewMin +
      clamp((event.clientX - rect.left - margins.left) / plotWidth, 0, 1) * (viewMax - viewMin)
    );
  }
  function nearestSampleX(value) {
    let nearest = value, distance = Infinity;
    for (const item of series) {
      if (item.tooltip === false || item.snap === false) continue;
      const index = Math.min(lowerBound(item.x, value), item.x.length - 1);
      for (const i of [Math.max(0, index - 1), index]) {
        const x = item.x[i], delta = Math.abs(x - value);
        if (x >= viewMin && x <= viewMax && delta < distance) {
          nearest = x; distance = delta;
        }
      }
    }
    return nearest;
  }
  stage.addEventListener(
    "wheel",
    (event) => {
      if (!series.length) return;
      event.preventDefault();
      pointerClientX = event.clientX;
      parametricHover = null;
      const anchor = pointerX(event),
        factor = Math.exp(event.deltaY * 0.0015),
        span = clamp((viewMax - viewMin) * factor, (fullMax - fullMin) / 1000, fullMax - fullMin);
      viewMin = clamp(
        anchor - ((anchor - viewMin) / (viewMax - viewMin)) * span,
        fullMin,
        fullMax - span,
      );
      viewMax = viewMin + span;
      cursor = null;
      render();
      notifyView();
      onPointerTime?.(pointerX(event));
    },
    { passive: false },
  );
  stage.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !series.length) return;
    const target = hitGuide(event);
    if (target) {
      hoveredGuide = null;
      tooltip.hidden = true;
      target.guide.onSelect?.(target.index);
      render();
      return;
    }
    stage.setPointerCapture(event.pointerId);
    if (reading.enabled) {
      const rect = stage.getBoundingClientRect(),
        width = rect.width - margins.left - margins.right;
      const hit =
        reading.placing !== null
          ? reading.placing
          : measurements.findIndex((value) => {
              const point = sampleAt(value);
              return (
                point &&
                Math.abs(
                  event.clientX -
                    rect.left -
                    margins.left -
                    ((point.x - viewMin) / (viewMax - viewMin)) * width,
                ) <= 10
              );
            });
      if (hit !== -1) {
        measurements[hit] = pointerX(event);
        reading.placing = null;
        drag = { measurement: hit };
        tooltip.hidden = true;
        render();
        return;
      }
    }
    drag = { x: event.clientX, min: viewMin, max: viewMax };
    parametricHover = null;
    stage.classList.add("dragging");
  });
  stage.addEventListener("pointermove", (event) => {
    pointerClientX = event.clientX;
    hoveredGuide = drag ? null : hitGuide(event);
    stage.style.cursor = hoveredGuide ? "pointer" : "";
    if (hoveredGuide) {
      cursor = null;
      tooltip.hidden = true;
      render();
      return;
    }
    if (drag) {
      if (drag.measurement !== undefined) {
        measurements[drag.measurement] = pointerX(event);
        tooltip.hidden = true;
        render();
        return;
      }
      const plotWidth = stage.clientWidth - margins.left - margins.right,
        shift = ((event.clientX - drag.x) / plotWidth) * (drag.max - drag.min),
        span = drag.max - drag.min;
      viewMin = clamp(drag.min - shift, fullMin, fullMax - span);
      viewMax = viewMin + span;
      tooltip.hidden = true;
      cursor = null;
      render();
      notifyView();
      onPointerTime?.(pointerX(event));
      return;
    }
    if (!series.length) return;
    const value = snapToSamples ? nearestSampleX(pointerX(event)) : pointerX(event),
      rect = stage.getBoundingClientRect(),
      rows = series
        .filter((item) => item.tooltip !== false)
        .map((item) => {
          const index = clamp(lowerBound(item.x, value), 0, item.x.length - 1),
            previous = Math.max(0, index - 1),
            nearestX =
              Math.abs(item.x[previous] - value) < Math.abs(item.x[index] - value)
                ? previous
                : index;
          let nearest = nearestX;
          let pointDistance = Infinity;
          if (parametric) {
            const [yMin, yMax] = visibleYRange();
            let best = Infinity;
            for (let i = 0; i < item.x.length; i++) {
              const dx =
                margins.left +
                ((item.x[i] - viewMin) / (viewMax - viewMin)) *
                  (rect.width - margins.left - margins.right) -
                (event.clientX - rect.left);
              const dy =
                margins.top +
                ((yMax - item.y[i]) / (yMax - yMin)) *
                  (rect.height - margins.top - margins.bottom) -
                (event.clientY - rect.top);
              const distance = dx * dx + dy * dy;
              if (distance < best) {
                best = distance;
                nearest = i;
              }
            }
            pointDistance = best;
          }
          return {
            index: nearest,
            distance: pointDistance,
            meta: item.meta,
            label: item.label,
            color: item.color,
            x: item.x[nearest],
            y: item.y[nearest],
          };
        });
    if (parametric && rows.length > 1) {
      rows.sort((a, b) => a.distance - b.distance);
      rows.splice(1);
    }
    if (!rows.length) {
      tooltip.hidden = true;
      return;
    }
    if (crosshair) {
      parametricHover = parametric ? rows[0] : null;
      cursor = value;
      render();
    }
    onPointerTime?.(value);
    tooltip.innerHTML = formatTooltip
      ? formatTooltip(rows)
      : `<strong>${axisLabel()} : ${formatX(rows[0].x)}</strong>${rows.map((row) => `<span><i style="background:${row.color}"></i>${escapeLabel(row.label)} : ${format(row.y)}</span>`).join("")}`;
    tooltip.hidden = false;
    tooltip.style.left = `${clamp(event.clientX - rect.left + 14, 8, rect.width - tooltip.offsetWidth - 8)}px`;
    tooltip.style.top = `${clamp(event.clientY - rect.top + 14, 8, rect.height - tooltip.offsetHeight - 8)}px`;
  });
  const end = () => {
    drag = null;
    stage.classList.remove("dragging");
  };
  function clearPointer() {
    parametricHover = null;
    hoveredGuide = null;
    stage.style.cursor = "";
    pointerClientX = null;
    linkedCursor = null;
    cursor = null;
    tooltip.hidden = true;
    render();
    onPointerTime?.(null);
  }
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", () => {
    end();
    clearPointer();
  });
  stage.addEventListener("pointerleave", clearPointer);
  stage.addEventListener("dblclick", fit);
  new ResizeObserver(render).observe(stage);
  return {
    setGuides(nextGuides) {
      guides = nextGuides;
      hoveredGuide = null;
      render();
    },
    setReadingTools(options) {
      Object.assign(reading, options);
      if (reading.enabled && measurements.every((value) => value === null) && series.length)
        measurements = [viewMin + 0.25 * (viewMax - viewMin), viewMin + 0.75 * (viewMax - viewMin)];
      render();
    },
    setMeasurements(a, b) {
      measurements = [a, b].map((value) =>
        Number.isFinite(value) ? clamp(value, fullMin, fullMax) : null,
      );
      render();
    },
    getMeasurements: readMeasurements,
    onMeasurements(listener) {
      measurementListeners.add(listener);
      return () => measurementListeners.delete(listener);
    },
    setData,
    render,
    fit,
    setCursor(time) {
      pointerClientX = null;
      linkedCursor = time;
      render();
    },
    onViewChange(listener) {
      viewListeners.add(listener);
    },
    getView() {
      return [viewMin, viewMax];
    },
    setView([min, max]) {
      parametricHover = null;
      if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return;
      viewMin = min;
      viewMax = max;
      tooltip.hidden = true;
      cursor = null;
      render();
    },
    setDomain([min, max]) {
      fullMin = min;
      fullMax = max > min ? max : min + 1;
      fit();
    },
  };
}
