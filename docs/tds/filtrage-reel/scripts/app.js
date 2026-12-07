import { createSignalListApp } from "../../shared/scripts/signal-list-app.js?v=20261207";
import { createChart } from "../../shared/scripts/chart.js?v=20261130-samples";
import { createGainGuides } from "./gain-guides.js";

const $ = (id) => document.getElementById(id);
const family = () =>
  document.querySelector('input[name="family"]:checked').value;
const number = (id) => ($(id).value.trim() === "" ? null : Number($(id).value));
const format = (value) => Number(value.toPrecision(6)).toLocaleString("fr-FR");
const db = (values) =>
  Float64Array.from(values, (value) => 20 * Math.log10(Math.max(value, 1e-12)));
const temporal = () => $("signalView").value === "time";
const curve = (x, y, label, color, points = false) => ({
  x,
  y,
  label,
  color,
  width: 1.7,
  showPoints: points,
});
let filterCreated = false,
  current = null,
  linking = false;
const tooltip = (time) => (rows) =>
  rows
    .map(
      (row) =>
        `<span><i style="background:${row.color}"></i><b>${row.label}</b> : ${time() ? "t" : "f"} = ${format(row.x)} ${time() ? "s" : "Hz"} · ${format(row.y)}</span>`,
    )
    .join("");
const filterChart = createChart({
  stage: $("firstStage"),
  canvas: $("firstChart"),
  tooltip: $("firstTooltip"),
  xLabel: () =>
    $("filterView").value === "impulse" ? "Temps (s)" : "Fréquence (Hz)",
  yLabel: () =>
    $("filterView").value === "impulse"
      ? "Amplitude"
      : $("filterView").value === "phase"
        ? "Phase (rad)"
        : $("filterView").value === "gain-db"
          ? "Gain (dB)"
          : "Gain",
  formatTooltip: tooltip(() => $("filterView").value === "impulse"),
});
function signalChart(prefix, onPointerTime) {
  return createChart({
    stage: $(prefix + "Stage"),
    canvas: $(prefix + "Chart"),
    tooltip: $(prefix + "Tooltip"),
    xLabel: () =>
      prefix === "input" ? "" : temporal() ? "Temps (s)" : "Fréquence (Hz)",
    yLabel: () => "Amplitude",
    snapToSamples: true,
    formatTooltip: (rows) => {
      const sample = rows[0],
        result = current?.result;
      if (!sample || !result?.signals[0]) return "";
      const index = sample.index;
      const before = temporal()
        ? result.signals[0].values
        : result.inputSpectrum.amplitudes;
      const after = temporal()
        ? result.filter?.values
        : result.filter?.outputAmplitude;
      return `<strong>${temporal() ? "t" : "f"} = ${format(sample.x)} ${temporal() ? "s" : "Hz"}</strong><span><i style="background:#168665"></i>Entrée : ${format(before[index])}</span><span><i style="background:#e07a2d"></i>Sortie : ${after ? format(after[index]) : "—"}</span>`;
    },
    onPointerTime,
  });
}
const inputChart = signalChart("input", (value) =>
  outputChart.setCursor(value),
);
const outputChart = signalChart("output", (value) =>
  inputChart.setCursor(value),
);
for (const [source, target] of [
  [inputChart, outputChart],
  [outputChart, inputChart],
])
  source.onViewChange((view) => {
    if (linking) return;
    linking = true;
    target.setView(view);
    linking = false;
  });
for (const id of ["inputStage", "outputStage"])
  $(id).addEventListener("pointerleave", () => {
    inputChart.setCursor(null);
    outputChart.setCursor(null);
  });
const gainGuides = createGainGuides(filterChart, () => drawFilter(true));

function controls() {
  $("createFilter").hidden = filterCreated;
  $("filterSettings").hidden = !filterCreated;
  $("filterControls").hidden = !filterCreated;
  $("filterSummary").textContent =
    `Filtre ${$("filterKind").selectedOptions[0].textContent.toLocaleLowerCase("fr-FR")} ${family() === "fir" ? "RIF" : "RII"}`;
  const band = ["bandpass", "bandstop"].includes($("filterKind").value);
  $("singleCutoff").hidden = band;
  $("bandCutoffs").hidden = !band;
  $("firSettings").hidden = family() !== "fir";
  $("iirSettings").hidden = family() !== "iir";
  $("rippleField").hidden = !["cheby1", "ellip"].includes($("prototype").value);
  $("attenuationField").hidden = !["cheby2", "ellip"].includes(
    $("prototype").value,
  );
  const gain = $("filterView").value.startsWith("gain-");
  $("idealControl").hidden = $("gainGuidesButton").hidden = !gain;
  $("firstTitle").textContent = !filterCreated
    ? "Filtre"
    : gain
      ? "Gain du filtre"
      : $("filterView").value === "phase"
        ? "Phase du filtre"
        : `Réponse impulsionnelle${current?.result.filter?.family === "iir" ? " · extrait" : ""}`;
}
function drawFilter(preserveView = false) {
  controls();
  const filter = current?.result.filter;
  if (!filter) {
    filterChart.setData([]);
    gainGuides.apply(false, false);
    $("firstEmpty").hidden = false;
    return;
  }
  const view = $("filterView").value,
    logarithmic = $("filterView").value === "gain-db";
  let curves,
    options = {};
  if (view === "impulse")
    curves = [
      curve(filter.impulseTimes, filter.impulse, "h[n]", "#7564c9", true),
    ];
  else {
    curves = [
      curve(
        filter.responseFrequencies,
        view === "phase"
          ? filter.phase
          : logarithmic
            ? db(filter.gain)
            : filter.gain,
        "Filtre",
        "#7564c9",
      ),
    ];
    if (view.startsWith("gain-") && $("showIdeal").checked)
      curves.push({
        ...curve(
          filter.responseFrequencies,
          logarithmic ? db(filter.ideal) : filter.ideal,
          "Idéal",
          "#7b879b",
        ),
        step: true,
      });
    options = {
      domain: [0, filter.sampleRate / 2],
      ...(view.startsWith("gain-") && logarithmic
        ? { yRange: gainGuides.range() }
        : {}),
    };
  }
  filterChart.setData(curves, { ...options, preserveView });
  gainGuides.apply(view.startsWith("gain-"), logarithmic, curves[0]);
  $("firstEmpty").hidden = true;
}
function drawSignals() {
  const result = current?.result,
    source = result?.signals[0];
  const visible = current?.signals[0]?.visible !== false;
  const filter = result?.filter;
  const rate = filter?.sampleRate || current?.signals[0]?.sampleRate || 1;
  const options = source
    ? {
        domain: temporal()
          ? [source.times[0], source.times[0] + source.times.length / rate]
          : [0, rate / 2],
      }
    : {};
  inputChart.setData(
    source && visible
      ? [
          curve(
            temporal() ? source.times : result.inputSpectrum.frequencies,
            temporal() ? source.values : result.inputSpectrum.amplitudes,
            "Entrée",
            "#168665",
            temporal(),
          ),
        ]
      : [],
    options,
  );
  outputChart.setData(
    source && filter && visible
      ? [
          curve(
            temporal() ? source.times : filter.frequencies,
            temporal() ? filter.values : filter.outputAmplitude,
            "Sortie",
            "#e07a2d",
            temporal(),
          ),
        ]
      : [],
    options,
  );
  $("inputEmpty").hidden = !!source;
  $("outputEmpty").hidden = !!source && !!filter;
}
function clearView() {
  current = null;
  drawFilter();
  drawSignals();
}
function reset() {
  filterCreated = false;
  $("filterSettings").open = false;
  gainGuides.reset();
  document.querySelector('input[name="family"][value="fir"]').checked = true;
  for (const [id, value] of Object.entries({
    filterKind: "lowpass",
    cutoff: 50,
    low: 50,
    high: 150,
    taps: 201,
    windowKind: "rectangular",
    filterSampleRate: 1000,
    prototype: "butter",
    order: 4,
    ripple: 1,
    attenuation: 40,
    filterView: "impulse",
    signalView: "time",
  }))
    $(id).value = value;
  $("showIdeal").checked = true;
  controls();
}
const app = createSignalListApp({
  workerURL: "./scripts/scientific-worker.js?v=20261207-layout",
  single: true,
  visibility: false,
  computeWithoutSignals: true,
  extraPayload(signals) {
    $("filterSampleRate").disabled = !!signals.length;
    $("filterSampleRate").title = signals.length
      ? "Fréquence définie par le signal d’entrée"
      : "";
    if (signals.length) $("filterSampleRate").value = signals[0].sampleRate;
    return {
      sampleRate: number("filterSampleRate"),
      filter: filterCreated
        ? {
            family: family(),
            kind: $("filterKind").value,
            cutoff: number("cutoff"),
            low: number("low"),
            high: number("high"),
            taps: number("taps"),
            window: $("windowKind").value,
            prototype: $("prototype").value,
            order: number("order"),
            ripple: number("ripple"),
            attenuation: number("attenuation"),
          }
        : null,
    };
  },
  onReset: reset,
  clearView,
  displayResult(result, signals) {
    current = { result, signals };
    drawFilter();
    drawSignals();
  },
});
$("createFilter").onclick = () => {
  filterCreated = true;
  $("filterSettings").open = true;
  controls();
  app.schedule();
};
$("removeFilter").onclick = () => {
  filterCreated = false;
  controls();
  app.schedule();
};
for (const id of ["filterKind", "windowKind", "prototype"])
  $(id).addEventListener("change", () => {
    controls();
    app.schedule();
  });
document.querySelectorAll('input[name="family"]').forEach((input) =>
  input.addEventListener("change", () => {
    controls();
    app.schedule();
  }),
);
for (const id of [
  "cutoff",
  "low",
  "high",
  "taps",
  "order",
  "ripple",
  "attenuation",
  "filterSampleRate",
])
  $(id).addEventListener("input", () => app.schedule());
for (const id of ["filterView", "showIdeal"])
  $(id).addEventListener("change", () => drawFilter());
$("signalView").addEventListener("change", drawSignals);
