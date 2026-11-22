import { nicholsGrid } from "./nichols-grid.js?v=20261117-settings";
import { intersections } from "./reading-tools.js?v=20261117-settings";
import { createChart } from "../../../tds/shared/scripts/chart.js?v=20261117-settings";

export function createFrequencyView(root = document) {
  const $ = (id) => root.getElementById(id);
  const number = (value) => Number(value.toPrecision(5)).toString();
  let frequency = null,
    bodeSeries = [];
  const grid = nicholsGrid();
  const tooltip = (rows) => {
    return rows
      .map((row) => {
        const index = row.index,
          f = row.meta.frequency;
        const label = document.createElement("span");
        label.textContent = row.label;
        return `<strong>${label.innerHTML}</strong><span>ω : ${number(f.omega[index])} rad/s</span><span>Gain : ${number(f.gain[index])} dB · Phase : ${number(f.phase[index])}°</span>`;
      })
      .join("");
  };
  const chart = (name, options) =>
    createChart({
      stage: $(name + "Stage"),
      canvas: $(name + "Chart"),
      tooltip: $(name + "Tooltip"),
      formatTooltip: tooltip,
      ...options,
    });
  const gain = chart("gain", {
    xLabel: "Pulsation ω (rad/s)",
    yLabel: () => "Gain (dB)",
    formatX: (value) => number(10 ** value),
    onPointerTime: (value) => phase.setCursor(value),
  });
  const phase = chart("phase", {
    xLabel: "Pulsation ω (rad/s)",
    yLabel: () => "Phase (°)",
    formatX: (value) => number(10 ** value),
    onPointerTime: (value) => gain.setCursor(value),
  });
  const black = chart("black", {
    xLabel: "Phase (°)",
    yLabel: () => "Gain (dB)",
    parametric: true,
  });
  gain.onViewChange((view) => phase.setView(view));
  phase.onViewChange((view) => gain.setView(view));
  const cursorChart = {
    setGuides(guides) {
      for (const [target, item, sourceAxis] of [
        [gain, "gain", "input"],
        [phase, "phase", "output"],
      ]) {
        target.setGuides(
          guides.map((guide) => ({
            ...guide,
            axis: guide.axis === "time" ? "time" : guide.axis === sourceAxis ? "output" : "points",
            points: guide.points.map((point) => ({
              ...point,
              y:
                intersections(
                  bodeSeries.find((s) => s.kind === item && s.seriesKey === point.seriesKey),
                  "time",
                  point.x,
                )[0]?.y ?? point.y,
            })),
          })),
        );
      }
    },
  };
  return {
    cursorChart,
    getSeries: () => bodeSeries,
    render(configs) {
      const entries = configs?.filter((c) => c.analysis.frequency?.omega.length) || [];
      const data = entries[0]?.analysis.frequency;
      frequency = data;
      const available = Boolean(data?.omega.length);
      $("gainEmpty").hidden = $("phaseEmpty").hidden = $("blackEmpty").hidden = available;
      if (!available) {
        bodeSeries = [];
        gain.setData([]);
        phase.setData([]);
        black.setData([]);
        for (const name of ["gain", "phase", "black"])
          $(name + "Empty").textContent = data
            ? "Gain nul ou réponse fréquentielle non définie"
            : "Définissez H(s)";
        return;
      }
      bodeSeries = entries.flatMap((config) => {
        const f = config.analysis.frequency,
          x = Array.from(f.omega, Math.log10);
        return [
          {
            x,
            y: f.gain,
            label: "Gain · " + config.label,
            kind: "gain",
            seriesKey: config.key,
            color: config.color,
            meta: { frequency: f },
          },
          {
            x,
            y: f.phase,
            label: "Phase · " + config.label,
            kind: "phase",
            seriesKey: config.key,
            color: config.color,
            meta: { frequency: f },
          },
        ];
      });
      gain.setData(bodeSeries.filter((s) => s.kind === "gain"));
      phase.setData(bodeSeries.filter((s) => s.kind === "phase"));
      const allPhases = entries.flatMap((c) => Array.from(c.analysis.frequency.phase)),
        allGains = entries.flatMap((c) => Array.from(c.analysis.frequency.gain));
      const min = Math.min(-360, ...allPhases),
        max = Math.max(0, ...allPhases);
      black.setData(
        [
          ...grid,
          { x: [min, max], y: [0, 0], label: "", tooltip: false, color: "#7e8ea1", dash: [5, 4] },
          {
            x: [-180, -180],
            y: [-200, 200],
            label: "",
            tooltip: false,
            color: "#7e8ea1",
            dash: [5, 4],
          },
          {
            x: [-180],
            y: [0],
            label: "",
            tooltip: false,
            color: "#25364b",
            marker: "cross",
            width: 2,
          },
          ...entries.map((c) => ({
            x: c.analysis.frequency.phase,
            y: c.analysis.frequency.gain,
            label: c.label,
            color: c.color,
            width: 2,
            meta: { frequency: c.analysis.frequency },
          })),
        ],
        {
          domain: [min, max],
          yRange: [Math.min(-40, ...allGains) - 3, Math.max(30, ...allGains) + 3],
        },
      );
    },
  };
}
