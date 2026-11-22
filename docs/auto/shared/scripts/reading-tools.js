// Persistent coordinate guides; intersections use the original signal samples.
export function intersections(item, axis, value) {
  const points = [];
  if (!item?.x.length) return points;
  const a = axis === "time" ? item.x : item.y;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === value) {
      if (i === 0 || a[i - 1] !== value) points.push({ x: item.x[i], y: item.y[i] });
    } else if (i && ((a[i - 1] < value && a[i] > value) || (a[i - 1] > value && a[i] < value))) {
      const r = (value - a[i - 1]) / (a[i] - a[i - 1]);
      points.push({
        x: item.x[i - 1] + r * (item.x[i] - item.x[i - 1]),
        y: item.y[i - 1] + r * (item.y[i] - item.y[i - 1]),
      });
    }
  }
  return points;
}
export function createReadingTools(chart, root = document) {
  const $ = (id) => root.getElementById(id);
  let targetChart = chart,
    mode = "time";
  const contexts = new Map();
  let temporalSeries = [];
  let series = [],
    cursors = [],
    nextId = 1;
  const format = (v) => v.toLocaleString("fr-FR", { maximumSignificantDigits: 6 });
  chart.setReadingTools({ reticle: false, allCurves: false, enabled: false });
  function refresh() {
    const guides = [];
    $("cursorList").replaceChildren();
    $("cursorEmpty").hidden = cursors.length > 0;
    for (const cursor of cursors) {
      const items =
        cursor.axis === "time"
          ? series
          : series.filter((item) =>
              mode === "bode"
                ? item.kind === (cursor.axis === "input" ? "gain" : "phase")
                : item.label.startsWith(cursor.axis === "input" ? "Entrée" : "Sortie"),
            );
      const points = items.flatMap((item) =>
        intersections(
          item,
          cursor.axis,
          mode === "bode" && cursor.axis === "time" ? Math.log10(cursor.value) : cursor.value,
        ).map((point, index) => ({
          ...point,
          label: item.label,
          key: `${item.label}:${index}`,
          seriesKey: item.seriesKey,
        })),
      );
      const color = ["#7652a5", "#a45b00", "#16836b", "#c93f55"][(cursor.id - 1) % 4];
      cursor.activePoints ??= new Set(points.length === 1 ? [points[0].key] : []);
      const activeIndices = points.flatMap((point, index) =>
        cursor.activePoints.has(point.key) ? [index] : [],
      );
      guides.push({
        axis: cursor.axis,
        value: mode === "bode" && cursor.axis === "time" ? Math.log10(cursor.value) : cursor.value,
        points,
        color,
        label: "C" + cursor.id,
        activeIndices,
        onSelect(index) {
          const key = points[index].key;
          if (cursor.activePoints.has(key)) cursor.activePoints.delete(key);
          else cursor.activePoints.add(key);
          refresh();
        },
      });
      const row = document.createElement("div");
      row.className = "measurement-times";
      const label = document.createElement("strong");
      label.style.color = color;
      label.textContent =
        "C" +
        cursor.id +
        " : " +
        (mode === "bode"
          ? { time: "ω (rad/s)", input: "Gain (dB)", output: "Phase (°)" }
          : { time: "t", input: "x(t)", output: "y(t)" })[cursor.axis] +
        " =";
      const value = document.createElement("span");
      value.textContent = format(cursor.value);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "secondary-button";
      remove.textContent = "Supprimer";
      remove.addEventListener("click", () => {
        cursors = cursors.filter((c) => c !== cursor);
        refresh();
      });
      row.append(label, value, remove);
      $("cursorList").append(row);
    }
    targetChart.setGuides(guides);
  }
  $("addCursor").addEventListener("click", () => {
    $("cursorDialog").showModal();
    $("cursorValue").focus();
  });
  $("cancelCursor").addEventListener("click", () => $("cursorDialog").close());
  $("cursorForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const value = $("cursorValue").valueAsNumber;
    if (!Number.isFinite(value)) return;
    if (mode === "bode" && $("cursorAxis").value === "time" && value <= 0) {
      $("cursorValue").setCustomValidity("La pulsation doit être strictement positive.");
      $("cursorValue").reportValidity();
      return;
    }
    cursors.push({ id: nextId++, axis: $("cursorAxis").value, value });
    refresh();
    $("cursorValue").focus();
    $("cursorValue").select();
    $("cursorList").lastElementChild?.scrollIntoView({ block: "nearest" });
  });
  $("cursorValue").addEventListener("input", () => $("cursorValue").setCustomValidity(""));
  $("cursorAxis").addEventListener("change", () => $("cursorValue").setCustomValidity(""));
  return {
    setContext(nextMode, nextChart, nextSeries) {
      contexts.set(mode, { cursors, nextId });
      mode = nextMode;
      targetChart = nextChart;
      ({ cursors, nextId } = contexts.get(mode) || { cursors: [], nextId: 1 });
      series = nextSeries ?? temporalSeries;
      $("addCursor").disabled = !series.length;
      const labels =
        mode === "bode"
          ? ["ω (rad/s) =", "Gain (dB) =", "Phase (°) ="]
          : ["t =", "x(t) =", "y(t) ="];
      Array.from($("cursorAxis").options).forEach(
        (option, index) => (option.textContent = labels[index]),
      );
      $("cursorValue").setCustomValidity("");
      refresh();
    },
    setSeries(next) {
      temporalSeries = next;
      if (mode === "time") {
        series = next;
        refresh();
      }
      $("addCursor").disabled = !series.length;
    },
    reset() {
      contexts.clear();
      cursors = [];
      nextId = 1;
      $("cursorDialog").close();
      refresh();
    },
  };
}
