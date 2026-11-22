import { readNifti } from "../../shared/compute/nifti.js?v=20261112-v1";
import {
  MEDICAL_DEFAULTS,
  windowCT,
  segmentCT,
} from "../../shared/compute/medical.js?v=20261112-v1";
import { dataRange } from "../../shared/compute/image.js?v=20261106-science1";
import { renderImage } from "../../shared/scripts/image-display.js?v=20261106-science1";
import { loadOpenCV } from "../../shared/scripts/opencv-runtime.js?v=20261106-science1";
import { createImageViewer } from "../../shared/scripts/viewer.js?v=20261106-science1";
import {
  bindImageCursor,
  downloadCanvas,
} from "../../shared/scripts/image-actions.js?v=20261106-ui2";

const $ = (id) => document.getElementById(id);
const scans = [];
let active = -1,
  cv = null,
  generation = 0,
  timer;
const viewer = createImageViewer({
  stages: [$("stage")],
  canvases: [$("canvas")],
  zoomLabel: $("zoomLabel"),
  zoomSlider: $("zoom"),
  fitButton: $("fit"),
  enabled: () => active >= 0,
});
const settings = () =>
  Object.fromEntries(
    Object.keys(MEDICAL_DEFAULTS).map((key) => [
      key,
      $(key).value.trim() ? Number($(key).value) : NaN,
    ]),
  );
const number = (id) => ($(id).value.trim() ? Number($(id).value) : NaN);
const spacingFor = (image) =>
  image.spacing || (image.spatialUnit === 0 && $("assumeMM").checked ? image.rawSpacing : null);

const phases = {
  scan: { title: "Visualisation du scan", views: ["scan"] },
  lung: { title: "Segmentation du poumon", views: ["lungs", "normalized", "binary", "allEdges", "edges", "lungMask"] },
  vessel: { title: "Segmentation des veines", views: ["vessels", "erodedMask", "uncorrected", "vesselMask", "both"] },
  diagnosis: { title: "Diagnostic", views: ["both", "lungs", "vessels", "scan"] },
};
const viewOptions = new Map(Array.from($("view").options, option => [option.value, option.textContent]));
const phaseViews = {};
let phase = "scan";
let lungStep = "preprocessing";
const lungSteps = {
  preprocessing: { title: "Prétraitement de l’image", views: ["normalized", "binary"] },
  contours: { title: "Extraction et filtrage des contours", views: ["allEdges", "edges"] },
  area: { title: "Masque et calcul de l’aire", views: ["lungMask", "lungs"] },
};
function changeLungStep(step, updateView = true) {
  lungStep = step;
  for (const button of document.querySelectorAll("[data-lung-step]")) {
    const selected = button.dataset.lungStep === step;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
  for (const panel of document.querySelectorAll("[data-lung-panel]")) panel.hidden = panel.dataset.lungPanel !== step;
  if (phase === "lung") {
    $("phaseTitle").textContent = lungSteps[step].title;
    if (updateView) $("view").value = lungSteps[step].views[0];
    render();
  }
}
const lungTabButtons = [...document.querySelectorAll("[data-lung-step]")];
for (const [index, button] of lungTabButtons.entries()) {
  button.addEventListener("click", () => changeLungStep(button.dataset.lungStep));
  button.addEventListener("keydown", event => {
    let target;
    if (event.key === "ArrowRight") target = (index + 1) % lungTabButtons.length;
    if (event.key === "ArrowLeft") target = (index + lungTabButtons.length - 1) % lungTabButtons.length;
    if (event.key === "Home") target = 0;
    if (event.key === "End") target = lungTabButtons.length - 1;
    if (target === undefined) return;
    event.preventDefault(); lungTabButtons[target].focus();
    changeLungStep(lungTabButtons[target].dataset.lungStep);
  });
}
function changePhase(next) {
  phaseViews[phase] = $("view").value;
  phase = next;
  const config = phases[phase];
  for (const button of document.querySelectorAll("[data-phase]")) {
    if (button.dataset.phase === phase) button.setAttribute("aria-current", "step");
    else button.removeAttribute("aria-current");
  }
  for (const panel of document.querySelectorAll("[data-phase-panel]")) panel.hidden = panel.dataset.phasePanel !== phase;
  $("phaseTitle").textContent = config.title;
  $("measurements").hidden = phase === "scan";
  $("segmentationInfo").hidden = phase === "scan";
  $("lungTabs").hidden = phase !== "lung";
  $("displaySettings").hidden = phase === "lung";
  $("overlaySettings").hidden = phase === "scan" || phase === "lung";
  $("overlaySettings").open = phase !== "scan" && phase !== "lung";
  $("displaySettings").open = phase === "scan";
  $("view").replaceChildren(...config.views.map(value => new Option(viewOptions.get(value), value)));
  $("view").value = phaseViews[phase] || config.views[0];
  if (phase === "lung") changeLungStep(lungStep);
  render();
}
for (const button of document.querySelectorAll("[data-phase]")) button.addEventListener("click", () => changePhase(button.dataset.phase));
for (const button of document.querySelectorAll("[data-view]")) button.addEventListener("click", () => {
  $("view").value = button.dataset.view;
  render();
});
$("view").addEventListener("change", () => {
  if (phase !== "lung") return;
  const step = Object.keys(lungSteps).find(key => lungSteps[key].views.includes($("view").value));
  if (step) changeLungStep(step, false);
});

function result(scan) {
  const s = settings(),
    key = JSON.stringify(s);
  if (scan.key !== key) {
    scan.result = segmentCT(scan.image, s, cv);
    scan.key = key;
  }
  return scan.result;
}
function render() {
  $("download").disabled = true;
  if (active < 0) return;
  try {
    const scan = scans[active],
      image = scan.image,
      r = result(scan),
      view = $("view").value;
    const gray = windowCT(image, number("displayLevel"), number("displayWindow"));
    const maskKeys = {
      lungMask: "lungs",
      erodedMask: "eroded",
      vesselMask: "vessels",
      binary: "binary",
    };
    const raw = maskKeys[view]
      ? r[maskKeys[view]]
      : view === "normalized"
        ? r.normalized
        : gray.data;
    renderImage($("canvas"), { ...gray, data: raw }, { min: 0, max: 255 });
    const ctx = $("canvas").getContext("2d"),
      frame = ctx.getImageData(0, 0, image.width, image.height);
    const opacity = number("opacity") / 100;
    for (let i = 0; i < image.data.length; i++) {
      let color;
      if (["lungs", "both"].includes(view) && r.lungs[i]) color = [24, 181, 213];
      if (
        (["vessels", "both"].includes(view) && r.vessels[i]) ||
        (["allEdges", "edges", "uncorrected"].includes(view) && r[view][i])
      )
        color = [239, 84, 84];
      if (color) {
        const alpha = ["allEdges", "edges"].includes(view) ? 1 : opacity;
        for (let c = 0; c < 3; c++)
          frame.data[4 * i + c] = (1 - alpha) * frame.data[4 * i + c] + alpha * color[c];
      }
    }
    ctx.putImageData(frame, 0, 0);
    const spacing = spacingFor(image);
    const pixelArea = spacing ? spacing[0] * spacing[1] : null;
    const area = (count) =>
      `${count.toLocaleString("fr-FR")} px${pixelArea ? ` · ${(count * pixelArea / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} cm²` : ""}`;
    $("lungArea").textContent = area(r.lungPixels);
    $("vesselArea").textContent = area(r.vesselPixels);
    $("ratio").textContent =
      r.ratio === null
        ? "—"
        : `${(100 * r.ratio).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
    $("segmentationInfo").textContent =
      `${r.contourCount} contours détectés · ${r.selectedCount} retenus${r.lungPixels ? "" : " · Aucun poumon segmenté : ajustez les paramètres."}`;
    $("lungMeasure").textContent = area(r.lungPixels);
    $("diagnosisSummary").textContent = `Rapport veines / poumons : ${$("ratio").textContent}`;
    $("error").textContent = "";
    $("download").disabled = false;
  } catch (error) {
    $("error").textContent = error.message;
  }
}
function select(index) {
  if (index < 0 || index >= scans.length) return;
  active = index;
  const scan = scans[index],
    image = scan.image,
    range = dataRange(image);
  $("activeName").textContent = scan.name;
  $("empty").hidden = true;
  $("stage").classList.remove("empty");
  const spacing = spacingFor(image);
  $("metadata").textContent =
    `${image.width} × ${image.height} px · [${range.min}, ${range.max}] HU · ${spacing ? spacing.map((v) => v.toLocaleString("fr-FR", { maximumFractionDigits: 4 })).join(" × ") + " mm / pixel" + (image.spacing ? "" : " (unité supposée)") : "Espacement physique inconnu : mesures en pixels uniquement"}`;
  $("position").textContent = `${index + 1} / ${scans.length}`;
  $("previous").disabled = index === 0;
  $("next").disabled = index === scans.length - 1;
  for (let i = 0; i < scans.length; i++)
    scans[i].button.setAttribute("aria-current", String(i === index));
  viewer.setImageSize(image.width, image.height);
  $("cursor").textContent = "Survolez l’image pour lire les intensités.";
  render();
}
$("files").addEventListener("change", async () => {
  const files = Array.from($("files").files).sort((a, b) =>
    a.name.localeCompare(b.name, "fr", { numeric: true }),
  );
  $("files").value = "";
  if (!files.length) return;
  const current = ++generation,
    errors = [],
    initialCount = scans.length;
  try {
    $("status").textContent = "Chargement du moteur de calcul…";
    const loaded = await loadOpenCV();
    if (current !== generation) return;
    cv = loaded.runtime;
    for (let i = 0; i < files.length; i++) {
      if (current !== generation) return;
      $("status").textContent = `Chargement ${i + 1} / ${files.length} : ${files[i].name}`;
      try {
        const image = await readNifti(await files[i].arrayBuffer());
        if (current !== generation) return;
        const button = document.createElement("button"),
          thumbnail = document.createElement("canvas"),
          label = document.createElement("span");
        renderImage(thumbnail, windowCT(image, -600, 1500), { min: 0, max: 255 });
        label.textContent = files[i].name;
        button.title = files[i].name;
        const scan = { image, name: files[i].name, button };
        button.append(thumbnail, label);
        button.addEventListener("click", () => select(scans.indexOf(scan)));
        scans.push(scan);
        $("gallery").append(button);
      } catch (error) {
        errors.push(`${files[i].name} : ${error.message}`);
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    $("count").textContent = scans.length;
    $("galleryEmpty").hidden = !!scans.length;
    if (scans.length > initialCount) select(initialCount);
  } catch (error) {
    errors.push(error.message);
  } finally {
    if (current === generation) {
      $("status").textContent = "";
      if (errors.length) $("error").textContent = errors.join("\n");
    }
  }
});
$("previous").addEventListener("click", () => select(active - 1));
$("assumeMM").addEventListener("change", () => {
  if (active >= 0) select(active);
});
$("next").addEventListener("click", () => select(active + 1));
for (const id of ["view", "displayLevel", "displayWindow", "opacity"])
  $(id).addEventListener("input", () => {
    if (id.startsWith("display")) $("preset").value = "custom";
    $("opacityValue").textContent = `${$("opacity").value} %`;
    render();
  });
$("preset").addEventListener("change", () => {
  const preset = { lung: [-600, 1500], tissue: [50, 350], bone: [40, 1800] }[$("preset").value];
  if (preset) {
    $("displayLevel").value = preset[0];
    $("displayWindow").value = preset[1];
    render();
  }
});
$("segmentationSettings").addEventListener("input", () => {
  $("download").disabled = true;
  clearTimeout(timer);
  timer = setTimeout(render, 150);
});
$("reset").addEventListener("click", () => {
  for (const [key, value] of Object.entries(MEDICAL_DEFAULTS)) $(key).value = value;
  $("displayLevel").value = -600;
  $("displayWindow").value = 1500;
  $("preset").value = "lung";
  $("opacity").value = 40;
  $("opacityValue").textContent = "40 %";
  $("assumeMM").checked = true;
  $("view").value = phases[phase].views[0];
  render();
});
$("clear").addEventListener("click", () => {
  generation++;
  clearTimeout(timer);
  scans.length = 0;
  active = -1;
  $("gallery").replaceChildren();
  $("count").textContent = "0";
  $("galleryEmpty").hidden = false;
  $("empty").hidden = false;
  $("canvas").width = $("canvas").height = 0;
  $("activeName").textContent = "Scan";
  for (const id of ["lungArea", "vesselArea", "ratio", "metadata", "position", "lungMeasure", "diagnosisSummary"])
    $(id).textContent = "—";
  for (const id of ["previous", "next", "download", "zoom", "fit"]) $(id).disabled = true;
  for (const id of ["error", "status", "cursor", "segmentationInfo"]) $(id).textContent = "";
});
changePhase("scan");
bindImageCursor({
  stages: [$("stage")],
  viewer,
  enabled: () => active >= 0,
  onPoint({ x, y }) {
    const scan = scans[active],
      i = y * scan.image.width + x;
    $("cursor").textContent =
      `(${x}, ${y}) · ${scan.image.data[i].toLocaleString("fr-FR", { maximumFractionDigits: 2 })} HU`;
  },
  clear() {
    $("cursor").textContent = "Survolez l’image pour lire les intensités.";
  },
});
$("download").addEventListener("click", () => {
  if (active >= 0)
    downloadCanvas(
      $("canvas"),
      `${scans[active].name.replace(/\.nii(\.gz)?$/i, "")}-${$("view").value}.png`,
    );
});
