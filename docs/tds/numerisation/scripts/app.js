import { samplingBands } from "./sampling-bands.js?v=20261122-v7";
import { createSignalListApp } from "../../shared/scripts/signal-list-app.js?v=20261122-digitization";
import { createChart } from "../../shared/scripts/chart.js?v=20261122-digitization";

const $ = (id) => document.getElementById(id);
const number = (id) => ($(id).value.trim() ? Number($(id).value) : null);
const format = (value) =>
  value === null
    ? "—"
    : value === Infinity
      ? "∞"
      : value.toLocaleString("fr-FR", { maximumSignificantDigits: 6 });
let drawing = false;
const sameView = () => $("beforeView").value === "time" && $("afterView").value === "time";
let boundsSignature = null,
  boundsEdited = false;
const charts = {};
for (const side of ["before", "after"]) {
  const other = side === "before" ? "after" : "before";
  charts[side] = createChart({
    stage: $(side + "Stage"),
    canvas: $(side + "Chart"),
    tooltip: $(side + "Tooltip"),
    xLabel: () => ($(side + "View").value === "time" ? "Temps (s)" : "Fréquence (Hz)"),
    yLabel: () => ($(side + "View").value === "time" ? "Amplitude" : "Amplitude du spectre"),
    onPointerTime: (value) => {
      if (sameView()) charts[other].setCursor(value);
    },
  });
  charts[side].onViewChange((view) => {
    if (!drawing && sameView()) charts[other].setView(view);
  });
}
let sourceRate = null;
const processingActive = () => $("samplingEnabled").checked || $("quantizationEnabled").checked;
function controls(signals) {
  $("samplingFields").disabled = !$("samplingEnabled").checked;
  $("quantizationFields").disabled = !$("quantizationEnabled").checked;
  for (const id of ["samplingEnabled", "quantizationEnabled"])
    $(id).closest("details").dataset.active = String($(id).checked);
  if (signals) sourceRate = signals[0]?.sampleRate ?? null;
  const target = number("targetRate");
  $("cutoffInfo").textContent =
    $("antiAlias").checked && target > 0
      ? "Coupure : " + format(Math.min(sourceRate ?? target, target) / 2) + " Hz"
      : "";
  if (!processingActive()) {
    $("snrValue").hidden = true;
    charts.after.setData([]);
    $("afterEmpty").hidden = false;
    $("afterEmpty").textContent = "Activez un traitement pour afficher le résultat.";
  }
}
const settings = (signals) => {
  controls(signals);
  const source = signals[0];
  const signature = JSON.stringify([
    source?.id,
    source?.definition,
    source?.expression,
    source?.equationTree,
    source?.variables,
    source?.periodic,
    source?.start,
    source?.end,
    source?.sampleRate,
    $("samplingEnabled").checked,
    $("samplingEnabled").checked ? [number("targetRate"), $("antiAlias").checked] : null,
  ]);
  if (signature !== boundsSignature) {
    boundsSignature = signature;
    boundsEdited = false;
  }
  return {
    sampling: {
      enabled: $("samplingEnabled").checked,
      sampleRate: number("targetRate"),
      antiAlias: $("antiAlias").checked,
    },
    quantization: {
      enabled: $("quantizationEnabled").checked,
      bits: number("bits"),
      automatic: !boundsEdited,
      boundsSource: "input",
      minimum: number("minimum"),
      maximum: number("maximum"),
    },
  };
};
const app = createSignalListApp({
  workerURL: "./scripts/scientific-worker.js?v=20261122-v7",
  single: true,
  extraPayload: settings,
  onReset() {
    $("samplingEnabled").checked = $("quantizationEnabled").checked = false;
    $("targetRate").value = 32;
    $("antiAlias").checked = true;
    $("bits").value = 4;
    boundsSignature = null;
    boundsEdited = false;
    $("minimum").value = -1;
    $("maximum").value = 1;
    $("beforeView").value = $("afterView").value = "time";
    document.querySelectorAll(".processing-section").forEach((section) => (section.open = false));
    controls([]);
  },
  clearView() {
    $("snrValue").hidden = true;
    for (const side of ["before", "after"]) {
      charts[side].setData([]);
      $(side + "Empty").hidden = false;
      charts[side].setGuides([]);
      $(side + "BandLabel").hidden = true;
    }
  },
  displayResult(result, signals) {
    controls(signals);
    drawing = true;
    const bands = result.sampling?.enabled
      ? samplingBands(result.before.sampleRate, result.after.sampleRate, result.sampling.antiAlias)
      : null;
    for (const side of ["before", "after"]) {
      if (side === "after" && !processingActive()) {
        charts[side].setGuides([]);
        $(side + "BandLabel").hidden = true;
        continue;
      }
      const data = result[side],
        temporal = $(side + "View").value === "time";
      const highlighted = !temporal && bands?.side === side && signals[0].visible;
      $(side + "BandLabel").hidden = !highlighted;
      if (highlighted) {
        $(side + "BandLabel").textContent = bands.label;
        $(side + "BandLabel").dataset.kind = bands.kind;
      }
      charts[side].setGuides(highlighted ? bands.guides : []);
      charts[side].setData(
        signals[0].visible
          ? [
              {
                x: temporal ? data.times : data.frequencies,
                y: temporal ? data.values : data.amplitudes,
                label: side === "before" ? "Avant" : "Après",
                color: side === "before" ? "#168665" : "#e07a2d",
                width: 1.7,
                showPoints: temporal,
              },
            ]
          : [],
        temporal
          ? {}
          : {
              domain: [-data.sampleRate / 2, data.sampleRate / 2],
              regions: highlighted ? bands.regions : [],
            },
      );
      $(side + "Empty").hidden = signals[0].visible;
      if (!signals[0].visible) $(side + "Empty").textContent = "Activez l’affichage du signal.";
    }
    drawing = false;
    if (sameView() && processingActive() && signals[0].visible)
      charts.after.setView(charts.before.getView());
    if (!boundsEdited) {
      $("minimum").value = result.before.minimum;
      $("maximum").value = result.before.maximum;
    }
    $("snrValue").hidden = !processingActive();
    const snr = result.snr;
    const value =
      snr === null
        ? "indéfini"
        : snr === Infinity
          ? "∞"
          : snr === -Infinity
            ? "−∞"
            : snr.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
    $("snrValue").textContent = `S/B : ${value}${snr === null ? "" : " dB"}`;
    if (result.sampling?.enabled && result.sampling.antiAlias)
      $("cutoffInfo").textContent = "Coupure : " + format(result.sampling.cutoff) + " Hz";
  },
});
for (const id of ["samplingEnabled", "quantizationEnabled", "antiAlias"])
  $(id).addEventListener("change", () => {
    controls();
    app.schedule();
  });
document
  .querySelectorAll(".processing-section summary .enable-processing")
  .forEach((label) => label.addEventListener("click", (event) => event.stopPropagation()));
for (const id of ["targetRate", "bits"]) $(id).addEventListener("input", () => app.schedule());
for (const id of ["minimum", "maximum"])
  $(id).addEventListener("input", () => {
    boundsEdited = true;
    app.schedule();
  });
for (const id of ["beforeView", "afterView"])
  $(id).addEventListener("change", () => {
    charts.before.setCursor(null);
    charts.after.setCursor(null);
    app.redisplay();
  });
