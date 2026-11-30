import { createSignalListApp } from "../../shared/scripts/signal-list-app.js?v=20261106-tds3";
import { createChart } from "../../shared/scripts/chart.js?v=20261130-samples";

const $ = (id) => document.getElementById(id);
const colors = {
  original: "#168665",
  processed: "#e07a2d",
  window: "#7564c9",
};
const windows = {
  rectangular: ["Rectangulaire", "#168665"],
  hann: ["Hann", "#e07a2d"],
  hamming: ["Hamming", "#7564c9"],
  blackman: ["Blackman", "#2384bd"],
};
const dbMode = () => $("amplitudeScale").value === "db";
const number = (value) => Number(value.toPrecision(6)).toLocaleString("fr-FR");
const sampleTooltip = (axis, unit) => (rows) =>
  rows
    .map(
      (row) =>
        `<span><i style="background:${row.color}"></i><b>${row.label}</b> : ${axis} = ${number(row.x)} ${unit} · A = ${number(row.y)}</span>`,
    )
    .join("");
const temporal = createChart({
  stage: $("timeStage"),
  canvas: $("timeChart"),
  tooltip: $("timeTooltip"),
  xLabel: "Temps (s)",
  yLabel: () => "Amplitude",
  formatTooltip: sampleTooltip("t", "s"),
  snapToSamples: true,
});
const frequency = createChart({
  stage: $("frequencyStage"),
  canvas: $("frequencyChart"),
  tooltip: $("frequencyTooltip"),
  xLabel: "Fréquence (Hz)",
  yLabel: () => (dbMode() ? "Amplitude (dB)" : "Amplitude"),
  formatTooltip: sampleTooltip("f", "Hz"),
  snapToSamples: true,
});
let latest = null;
let previousSignal = "",
  resetLength = true;
const signalKey = (signals) =>
  JSON.stringify(
    signals.map((signal) =>
      Object.fromEntries(
        [
          "id",
          "definition",
          "sampleRate",
          "start",
          "end",
          "equationTree",
          "expression",
          "variables",
          "periodic",
        ].map((key) => [key, signal[key]]),
      ),
    ),
  );
const series = (x, y, label, color) => ({
  x,
  y,
  label,
  color,
  width: 1.7,
  showPoints: true,
});
function legend(id, curves) {
  $(id).replaceChildren(
    ...curves.map(({ label, color }) => {
      const span = document.createElement("span");
      span.textContent = label;
      span.style.setProperty("--curve-color", color);
      return span;
    }),
  );
}
function resetControls() {
  $("amplitudeScale").value = "linear";
  $("fftLength").value = "";
  $("windowKind").value = "rectangular";
  $("showOriginal").checked = $("showProcessed").checked = true;
  $("showWindow").checked = false;
  previousSignal = "";
  resetLength = true;
}
function clearView() {
  latest = null;
  temporal.setData([]);
  frequency.setData([]);
  $("timeEmpty").hidden = $("frequencyEmpty").hidden = false;
  $("samplingInfo").hidden = true;
  $("lengthEffect").textContent = "";
  legend("timeLegend", []);
  legend("frequencyLegend", []);
}
function display() {
  if (!latest) return;
  const { result, signals } = latest;
  const output = result.dft,
    input = result.signals[0];
  if (!output || !input) return;
  const format = (value) =>
    Number(value.toPrecision(6)).toLocaleString("fr-FR");
  const metrics = [
    ["Échantillons acquis N", output.n],
    ["Échantillons conservés", output.retained],
    ["Durée observée", `${format(output.retained / output.sampleRate)} s`],
    ["Points de TFD L", output.length],
    ["Pas fréquentiel fe/L", `${format(output.spacing)} Hz`],
    ["Échelle fe/N conservé", `${format(output.resolution)} Hz`],
  ];
  $("samplingInfo").replaceChildren(
    ...metrics.flatMap(([label, value]) => {
      const dt = document.createElement("dt"),
        dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      return [dt, dd];
    }),
  );
  $("samplingInfo").hidden = false;
  $("lengthEffect").textContent =
    output.length > output.n
      ? `${output.length - output.n} zéros ajoutés.`
      : output.length < output.n
        ? `${output.n - output.length} échantillons supprimés en fin de signal.`
        : "";
  const timeCurves = [],
    frequencyCurves = [];
  let timeOptions = {},
    frequencyOptions = {};
  const visible = signals[0]?.visible !== false;
  const processingActive =
    output.length !== output.n || output.windowKind !== "rectangular";
  $("showProcessed").disabled = !processingActive;
  const transformed = (spectrum) =>
    dbMode()
      ? Float64Array.from(
          spectrum.amplitudes,
          (amplitude) => 20 * Math.log10(Math.max(amplitude, 1e-12)),
        )
      : spectrum.amplitudes;
  if ($("showWindow").checked)
    timeCurves.push({
      ...series(
        output.times,
        output.window,
        windows[$("windowKind").value][0],
        colors.window,
      ),
      snap: false,
    });
  if (visible && $("showOriginal").checked) {
    timeCurves.push(
      series(input.times, input.values, "Original", colors.original),
    );
    frequencyCurves.push(
      series(
        output.original.frequencies,
        transformed(output.original),
        "Original",
        colors.original,
      ),
    );
  }
  if (visible && processingActive && $("showProcessed").checked) {
    const padding = output.paddingTimes?.length || 0;
    const times = new Float64Array(output.times.length + padding);
    const values = new Float64Array(times.length);
    times.set(output.times);
    values.set(output.values);
    if (padding) times.set(output.paddingTimes, output.times.length);
    timeCurves.push(series(times, values, "Traité", colors.processed));
    frequencyCurves.push(
      series(
        output.processed.frequencies,
        transformed(output.processed),
        "Traité",
        colors.processed,
      ),
    );
  }

  const start = input.times[0],
    end = start + Math.max(output.n, output.length) / output.sampleRate;
  const region =
    output.length > output.n
      ? {
          start: start + output.n / output.sampleRate,
          end,
          color: "#71809616",
        }
      : output.length < output.n
        ? {
            start: start + output.length / output.sampleRate,
            end,
            color: "#71809620",
          }
        : null;
  timeOptions = { domain: [start, end], regions: region ? [region] : [] };
  frequencyOptions = {
    domain: [-output.sampleRate / 2, output.sampleRate / 2],
  };
  temporal.setData(timeCurves, timeOptions);
  frequency.setData(frequencyCurves, frequencyOptions);
  legend("timeLegend", timeCurves);
  legend("frequencyLegend", frequencyCurves);
  $("timeEmpty").hidden = $("frequencyEmpty").hidden = true;
}
const app = createSignalListApp({
  workerURL: "./scripts/scientific-worker.js?v=20261130",
  single: true,
  extraPayload(signals) {
    const key = signalKey(signals);
    if (key !== previousSignal) {
      previousSignal = key;
      resetLength = true;
    }
    let length = null;
    if (!resetLength) {
      length = Number($("fftLength").value);
      if (!Number.isSafeInteger(length) || length < 1)
        throw Error(
          "La longueur de TFD doit être un entier strictement positif.",
        );
    }
    return {
      dft: {
        length,
        window: $("windowKind").value,
        compensate: true,
      },
    };
  },
  onReset: resetControls,
  clearView,
  displayResult(result, signals) {
    if (resetLength && result.dft) {
      $("fftLength").value = result.dft.n;
      resetLength = false;
    }
    latest = { result, signals };
    display();
  },
});
$("windowKind").addEventListener("change", () => app.schedule());
$("fftLength").addEventListener("input", () => {
  resetLength = false;
  app.schedule();
});
for (const id of [
  "amplitudeScale",
  "showOriginal",
  "showProcessed",
  "showWindow",
])
  $(id).addEventListener("change", display);
