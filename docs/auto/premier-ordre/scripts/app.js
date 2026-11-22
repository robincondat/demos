import { createSavedSettings } from "../../shared/scripts/saved-settings.js?v=20261117-settings";
import { createSidebar } from "../../shared/scripts/sidebar.js?v=20261117-settings";
import { correctorPresets, configurations } from "../../shared/scripts/correctors.js";
import { createSystemDiagram } from "../../shared/scripts/system-diagram.js?v=20261117-settings";
import { createFrequencyView } from "../../shared/scripts/frequency-view.js?v=20261117-settings";
import { createChart } from "../../../tds/shared/scripts/chart.js?v=20261117-settings";
import { createReadingTools } from "../../shared/scripts/reading-tools.js?v=20261117-settings";
import {
  createComputationController,
  validateSignalParameters,
} from "../../../tds/shared/scripts/computation-controller.js?v=20261117-settings";
import { renderFormula } from "../../../tds/shared/scripts/tds-signals/equations.js?v=20261117-settings";
import { parseTransfer as transfer, inputDefinition } from "../../shared/scripts/definitions.js";
import { createAnalysisView } from "../../shared/scripts/analysis-view.js?v=20261117-settings";
import { createTransferEditor } from "../../shared/scripts/transfer-editor.js?v=20261117-settings";
import { createInputEditor } from "../../shared/scripts/input-editor.js";

const $ = (id) => document.getElementById(id);
const systemDiagram = createSystemDiagram(document.querySelector(".system-diagram"));
createSidebar(document.querySelector(".signal-workbench"));
const defaults = () => ({
  expression: "",
  parameters: {},
  input: null,
  loop: "open",
  corrector: null,
});
let state = defaults();
let lastResult = null;
const chart = createChart({
  stage: $("timeStage"),
  canvas: $("timeChart"),
  tooltip: $("timeTooltip"),
  xLabel: "Temps (s)",
  yLabel: () => "Amplitude",
});
const readingTools = createReadingTools(chart);
const polesChart = createChart({
  stage: $("polesStage"),
  canvas: $("polesChart"),
  tooltip: $("polesTooltip"),
  xLabel: "Partie réelle (s⁻¹)",
  yLabel: () => "Partie imaginaire (s⁻¹)",
});
const renderAnalysis = createAnalysisView(polesChart);
const frequencyView = createFrequencyView();
const number = (id) => ($(id).value.trim() ? Number($(id).value) : NaN);
function fields(target, values) {
  $(target).replaceChildren(
    ...Object.keys(values).map((name) => {
      const label = document.createElement("label"),
        input = document.createElement("input");
      label.textContent =
        {
          Ti: "Ti (s)",
          Ta: "Ta (s)",
          Td: "T_d (s)",
          Tf: "T_f (s)",
          tau: "τ (s)",
          wn: "ωₙ (rad/s)",
          xi: "ξ",
        }[name] || name;
      input.type = "number";
      input.step = "any";
      input.value = values[name] ?? "";
      input.addEventListener("input", () => {
        values[name] = input.value.trim() ? Number(input.value) : null;
        computation.schedule(update);
      });
      label.append(input);
      return label;
    }),
  );
}
function previews() {
  const h = state.expression ? transfer(state.expression) : null;
  const x = state.input ? inputDefinition(state.input) : null;
  const closed = state.loop === "closed";
  systemDiagram.setClosed(closed);
  const corrected = Boolean(state.corrector && $("showCorrected").checked);
  systemDiagram.setCorrector(corrected);
  $("showCorrected").disabled = !state.corrector;
  $("removeCorrector").hidden = !state.corrector;
  if (state.corrector) {
    const c = transfer(state.corrector.expression);
    renderFormula($("sidebarCorrector"), `C(s)=${c.latex}`);
    renderFormula($("correctorDiagram"), `C(s)=${c.latex}`);
  } else $("sidebarCorrector").replaceChildren();
  fields("correctorParameters", state.corrector?.parameters || {});
  document
    .querySelectorAll("[data-loop]")
    .forEach((button) =>
      button.setAttribute("aria-pressed", String(button.dataset.loop === state.loop)),
    );
  renderFormula(
    $("analyzedTransfer"),
    closed
      ? corrected
        ? "H_{BF,C}(s)=\\frac{C(s)H(s)}{1+C(s)H(s)}"
        : "H_{BF}(s)=\\frac{H(s)}{1+H(s)}"
      : corrected
        ? "H_{BO,C}(s)=C(s)H(s)"
        : "H_{BO}(s)=H(s)",
  );
  if (h) {
    renderFormula($("transferPreview"), `H(s)=${h.latex}`);
    renderFormula($("sidebarTransfer"), `H(s)=${h.latex}`);
  } else {
    $("transferPreview").textContent = "H(s)";
    $("sidebarTransfer").replaceChildren();
  }
  if (x) {
    renderFormula($("inputLabel"), `x(t)=${x.latex}`);
    renderFormula($("inputPreview"), `x(t)=${x.latex}`);
  } else {
    $("inputLabel").textContent = "x(t)";
    $("inputPreview").replaceChildren();
  }
  $("responseTitle").textContent =
    {
      step: "Réponse indicielle",
      impulse: "Réponse impulsionnelle",
      custom: "Entrée et réponse du système",
    }[x?.kind] || "Réponse temporelle";
  fields("transferParameters", state.parameters);
  fields("inputParameters", state.input?.variables || {});
}
function clear() {
  lastResult = null;
  frequencyView.render(null);
  if ($("chartView").value === "bode")
    readingTools.setContext("bode", frequencyView.cursorChart, []);
  chart.setData([]);
  readingTools.setSeries([]);
  $("timeEmpty").hidden = false;
  $("timeEmpty").textContent =
    !state.expression || !state.input
      ? "Définissez H(s) et x(t) pour commencer"
      : "En attente du calcul";
  $("responseNote").textContent = "";
  polesChart.setData([]);
  $("polesEmpty").hidden = false;
  $("polesEmpty").textContent = "Définissez H(s)";
  $("poleValues").textContent = "";
  $("performanceValues").replaceChildren();
  $("performanceMessage").textContent = "Définissez H(s)";
}
function update() {
  try {
    $("signalError").textContent = "";
    if (!state.expression) {
      clear();
      return;
    }
    const x = state.input ? inputDefinition(state.input) : null,
      duration = number("duration"),
      sampleRate = number("sampleRate");
    for (const [name, value] of [
      ...Object.entries(state.parameters),
      ...Object.entries(state.corrector?.parameters || {}),
    ])
      if (value === null || !Number.isFinite(value))
        throw Error(`Définissez le paramètre ${name}.`);
    const input = {
      id: "input",
      code: "x",
      name: "x(t)",
      definition: "equation",
      start: 0,
      ...state.input,
      sampleRate,
      end: duration,
    };
    if (state.input) validateSignalParameters([input]);
    if (!computation.ready) return;
    computation.submit({
      system: { mode: "manual", expression: state.expression, parameters: state.parameters },
      saved: savedSettings.payload(),
      loop: state.loop,
      corrector: state.corrector ? { mode: "manual", ...state.corrector } : null,
      inputKind: x?.kind ?? null,
      duration,
      sampleRate,
      signals: x?.kind === "custom" ? [input] : [],
    });
  } catch (error) {
    clear();
    $("signalError").textContent = error.message;
  }
}
const computation = createComputationController({
  workerURL: "./scripts/scientific-worker.js?v=20261117-settings",
  onReady: update,
  onError(message) {
    clear();
    $("signalError").textContent = message;
  },
  onResult(result) {
    lastResult = result;
    $("signalError").textContent = (result.saved || [])
      .filter((item) => item.error)
      .map((item) => item.label + " : " + item.error)
      .join(" ; ");
    renderResponse(result);
  },
});
function renderResponse(result, preserveView = false) {
  const configs = configurations(result, {
    without: $("showOriginal").checked,
    withCorrection: $("showCorrected").checked,
  });
  configs.push(
    ...(result.saved || []).filter(
      (item) => item.analysis && savedSettings.visible().has(item.key),
    ),
  );
  if (!preserveView) {
    renderAnalysis(configs);
    frequencyView.render(configs);
    updateChartView();
  }
  const r = configs.find((c) => c.response)?.response;
  if (!r) {
    chart.setData([]);
    readingTools.setSeries([]);
    $("timeEmpty").hidden = false;
    $("timeEmpty").textContent = configs.length
      ? "Définissez x(t) pour tracer la réponse"
      : "Sélectionnez une configuration à afficher.";
    return;
  }
  const x = inputDefinition(state.input);
  const series = [];
  if (r.input)
    series.push({ x: r.times, y: r.input, label: "Entrée x(t)", color: "#2384bd", width: 1.7 });
  else if (x.kind === "impulse") {
    const impulse = new Float64Array(r.times.length);
    impulse[0] = 1;
    series.push({
      x: r.times,
      y: impulse,
      label: "Entrée δ(t)",
      color: "#2384bd",
      width: 1.7,
      impulse: true,
    });
  }
  for (const config of configs)
    if (config.response)
      series.push({
        x: config.response.times,
        y: config.response.output,
        label: "Sortie y(t) · " + config.label,
        color: config.color,
        width: 2,
      });
  const visible = series.filter((item) =>
    item.label.startsWith("Entrée") ? $("showInput").checked : $("showOutput").checked,
  );
  chart.setData(visible, {
    ...(x.kind === "impulse"
      ? { domain: [-0.025 * r.times[r.times.length - 1], r.times[r.times.length - 1]] }
      : {}),
    preserveView: preserveView && visible.length > 0,
  });
  readingTools.setSeries(visible);
  $("timeEmpty").hidden = visible.length > 0;
  if (!visible.length) $("timeEmpty").textContent = "Activez x(t) ou y(t) pour afficher une courbe";
  $("responseNote").textContent = "";
  $("responseNote").textContent = configs
    .filter((c) => !c.analysis.stable)
    .map((c) => c.label + " : système non asymptotiquement stable.")
    .join(" ");
}
for (const id of ["showInput", "showOutput"])
  $(id).addEventListener("change", () => {
    if (lastResult) renderResponse(lastResult, true);
  });
const transferEditor = createTransferEditor({
  getDefinition: () => state,
  onSave({ expression, parameters }) {
    state.expression = expression;
    state.parameters = parameters;
    previews();
    computation.schedule(update);
  },
});
for (const [id, label] of correctorPresets) {
  const button = document.createElement("button");
  button.id = id;
  button.type = "button";
  button.className = "secondary-button";
  button.textContent = label;
  $("correctorPresets").append(button);
}
const correctorEditor = createTransferEditor({
  prefix: "corrector",
  symbol: "C",
  presets: correctorPresets.map(([id, label, expression]) => [id, expression]),
  getDefinition: () => state.corrector,
  onSave(corrector) {
    state.corrector = corrector;
    $("showCorrected").checked = true;
    previews();
    computation.schedule(update);
  },
});
$("removeCorrector").addEventListener("click", () => {
  state.corrector = null;
  $("showCorrected").checked = false;
  $("showOriginal").checked = true;
  previews();
  computation.schedule(update);
});
for (const id of ["showOriginal", "showCorrected"])
  $(id).addEventListener("change", () => {
    previews();
    if (lastResult) renderResponse(lastResult);
  });
const inputEditor = createInputEditor({
  getSignal: () => state.input,
  onSave(signal) {
    state.input = signal;
    previews();
    computation.schedule(update);
  },
});
const savedSettings = createSavedSettings({
  getState: () => state,
  onChange(recompute) {
    if (recompute) computation.schedule(update);
    else if (lastResult) renderResponse(lastResult);
  },
  onRestore(setting) {
    computation.invalidate();
    state.expression = setting.system.expression;
    state.parameters = setting.system.parameters;
    state.corrector = setting.corrector;
    $("showCorrected").checked = Boolean(setting.corrector);
    $("showOriginal").checked = true;
    previews();
    computation.schedule(update);
  },
});
for (const id of ["duration", "sampleRate"])
  $(id).addEventListener("input", () => computation.schedule(update));
function updateChartView() {
  const view = $("chartView").value;
  const loop = state.loop;
  const suffix = loop === "closed" ? "BF" : "BO";
  const poles = view === "poles",
    time = view === "time";
  const input = state.input ? inputDefinition(state.input) : null;
  $("responseTitle").textContent =
    ({
      step: "Réponse indicielle",
      impulse: "Réponse impulsionnelle",
      custom: "Entrée et réponse du système",
    }[input?.kind] || "Réponse temporelle") +
    " · " +
    suffix;
  $("polesTitle").textContent = "Pôles du système · " + suffix;
  $("bodeTitle").textContent = "Diagrammes de Bode · " + suffix;
  $("blackTitle").textContent = "Lieu de Black · " + suffix;
  $("performanceTitle").textContent = "Performances indicielles · " + suffix;
  $("diagramStage").hidden = $("diagramTitle").hidden = view !== "diagram";
  $("diagramTitle").textContent = "Schéma du système · " + suffix;
  $("timeStage").hidden = !time;
  $("polesStage").hidden = !poles;
  $("poleValues").hidden = !poles;
  $("polesTitle").hidden = !poles;
  $("responseTitle").hidden = !time;
  $("bodeTitle").hidden = view !== "bode";
  $("blackTitle").hidden = view !== "black";
  $("gainStage").hidden = $("phaseStage").hidden = view !== "bode";
  $("blackStage").hidden = view !== "black";
  $("performanceTitle").hidden = view !== "performance";
  $("performanceStage").hidden = view !== "performance";
  document.querySelector(".curve-visibility").hidden = !time;
  $("responseNote").hidden = !time;
  $("addCursor").hidden = !time && view !== "bode";
  if (time) readingTools.setContext("time", chart);
  else if (view === "bode")
    readingTools.setContext("bode", frequencyView.cursorChart, frequencyView.getSeries());
}
$("chartView").addEventListener("change", updateChartView);
document.querySelectorAll("[data-loop]").forEach((button) =>
  button.addEventListener("click", () => {
    if (state.loop === button.dataset.loop) return;
    computation.invalidate();
    state.loop = button.dataset.loop;
    clear();
    previews();
    updateChartView();
    computation.schedule(update);
  }),
);
$("resetButton").addEventListener("click", () => {
  computation.invalidate();
  state = defaults();
  savedSettings.reset();
  readingTools.reset();
  $("chartView").value = "time";
  updateChartView();
  $("showInput").checked = $("showOutput").checked = true;
  $("duration").value = 10;
  $("sampleRate").value = 200;
  $("showOriginal").checked = true;
  $("showCorrected").checked = false;
  correctorEditor.close();
  transferEditor.close();
  inputEditor.close();
  previews();
  update();
});
previews();
clear();
updateChartView();
