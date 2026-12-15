import {
  mountImageComponents,
  imageComponentHTML,
} from "../../shared/scripts/image-components.js";
import { drawFileToCanvas } from "../../shared/scripts/image-loaders.js";
import { renderImage } from "../../shared/scripts/image-display.js";
import { createImageViewer } from "../../shared/scripts/viewer.js";
import { dataRange } from "../../shared/compute/image.js";
import {
  bindImageCursor,
  downloadCanvas,
} from "../../shared/scripts/image-actions.js";
import { loadOpenCV } from "../../shared/scripts/opencv-runtime.js";
import { renderMatrix } from "./matrix-display.js";
import {
  analyzeHSV,
  histogramImage,
  cropImage,
  prepareBackprojection,
  segment,
} from "./compute.js";

mountImageComponents();
const $ = (id) => document.getElementById(id);
let image = null,
  roi = null,
  imageAnalysis = null,
  roiAnalysis = null;
let prepared = null,
  roiRect = null,
  roiMode = null,
  roiName = "",
  extractionTimer = null,
  segmented = null,
  runtime,
  busy = false;
const displays = { original: null, result: null };
const geometry = { original: "", result: "" };
const panels = {};
const overlay = document.createElementNS("http://www.w3.org/2000/svg", "svg");
overlay.id = "roiOverlay";
overlay.setAttribute("aria-label", "Zone extraite pour la ROI");
overlay.innerHTML =
  '<rect class="roi-outline-halo" vector-effect="non-scaling-stroke"/><rect class="roi-outline" vector-effect="non-scaling-stroke"/>';
$("originalStage").append(overlay);
function refreshOverlay() {
  overlay.hidden = !roiRect || !image || $("sourceView").value !== "rgb";
  overlay.style.display = overlay.hidden ? "none" : "block";
  if (overlay.hidden) return;
  overlay.setAttribute("viewBox", `0 0 ${image.width} ${image.height}`);
  const canvas = $("originalCanvas");
  overlay.style.width = canvas.style.width;
  overlay.style.height = canvas.style.height;
  overlay.style.transform = canvas.style.transform;
  for (const rect of overlay.children)
    for (const key of ["x", "y", "width", "height"])
      rect.setAttribute(key, roiRect[key]);
}
new ResizeObserver(() => requestAnimationFrame(refreshOverlay)).observe(
  $("originalStage"),
);
const fmt = (n) => Number(n.toPrecision(6)).toLocaleString("fr-FR");
const matrixView = (side) =>
  side === "original"
    ? ["histogram", "R"].includes($("sourceView").value)
    : $("roiView").value === "histogram";
function updateNavigation() {
  for (const side of ["original", "result"]) {
    panels[side].zoomSlider.disabled = panels[side].fitButton.disabled =
      !displays[side];
  }
}
for (const side of ["original", "result"]) {
  const footer = document.createElement("div");
  footer.className = "viewer-footer";
  footer.innerHTML =
    '<div class="viewer-information"><span id="' +
    side +
    'Range">Plage : \u2014</span><output id="' +
    side +
    'PixelReadout">Sous le curseur : \u2014</output></div>' +
    imageComponentHTML("navigation");
  for (const element of footer.querySelectorAll("[id]")) {
    if (!element.id.startsWith(side))
      element.id = side + element.id[0].toUpperCase() + element.id.slice(1);
  }
  footer.querySelector(".view-toolbar-heading").remove();
  $(side + "Stage").after(footer);
  const zoomLabel = $(side + "ZoomLabel"),
    zoomSlider = $(side + "ZoomSlider"),
    fitButton = $(side + "FitView");
  zoomLabel.setAttribute("for", zoomSlider.id);
  zoomSlider.setAttribute(
    "aria-label",
    side === "original" ? "Zoom de l’image" : "Zoom de la ROI",
  );
  const viewer = createImageViewer({
    stages: [$(side + "Stage")],
    canvases: [$(side + "Canvas")],
    zoomLabel,
    zoomSlider,
    fitButton,
    onViewChange() {
      refreshOverlay();
    },
  });
  panels[side] = { viewer, zoomLabel, zoomSlider, fitButton };
}
async function run(action) {
  if (busy) return;
  busy = true;
  $("error").hidden = true;
  $("busyDialog").showModal();
  try {
    await new Promise((resolve) => setTimeout(resolve, 30));
    runtime ??= (await loadOpenCV()).runtime;
    await action();
  } catch (error) {
    $("error").textContent = error.message || String(error);
    $("error").hidden = false;
  } finally {
    busy = false;
    $("busyDialog").close();
  }
}
$("error").onclick = () => ($("error").hidden = true);
async function readFile(file) {
  const canvas = document.createElement("canvas");
  await drawFileToCanvas(file, canvas);
  const rgba = canvas
    .getContext("2d")
    .getImageData(0, 0, canvas.width, canvas.height).data;
  const data = new Uint8Array(canvas.width * canvas.height * 3);
  for (let i = 0; i < data.length / 3; i++)
    data.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
  return { width: canvas.width, height: canvas.height, channels: 3, data };
}
function component(source, hsv, view) {
  return view === "rgb"
    ? source
    : {
        width: source.width,
        height: source.height,
        channels: 1,
        data: Uint8Array.from(
          { length: source.width * source.height },
          (_, i) => hsv[i * 3 + { h: 0, s: 1, v: 2 }[view]],
        ),
        range: { min: 0, max: view === "h" ? 180 : 255 },
      };
}
function imageView() {
  if (!image) return null;
  const view = $("sourceView").value;
  if (["rgb", "h", "s", "v"].includes(view))
    return component(image, imageAnalysis.hsv, view);
  if (view === "histogram") return histogramImage(imageAnalysis.histogram);
  if (!prepared) return null;
  if (view === "R") return histogramImage(prepared.R);
  if (view === "selected") return { ...image, data: segmented.selected };
  const data =
    view === "B"
      ? prepared.B
      : view === "filtered"
        ? prepared.filtered
        : segmented[view];
  return {
    width: image.width,
    height: image.height,
    channels: 1,
    data,
    range: { min: 0, max: view === "B" ? 1 : 255 },
  };
}
function paint(side) {
  const display = displays[side];
  if (!display) {
    $(side + "Range").textContent = "Plage : \u2014";
    return;
  }
  const mode = side === "original" ? $("sourceView").value : $("roiView").value;
  const range =
    matrixView(side) || ["B", "filtered"].includes(mode)
      ? dataRange(display)
      : { min: 0, max: mode === "h" ? 180 : 255 };
  const renderingRange =
    range.min === range.max ? { min: range.min, max: range.min + 1 } : range;
  $(side + "Range").textContent =
    "Plage : " + fmt(renderingRange.min) + " \u2192 " + fmt(renderingRange.max);
  if (matrixView(side))
    renderMatrix($(side + "Canvas"), display, renderingRange, true);
  else renderImage($(side + "Canvas"), display, renderingRange);
}
function render() {
  $("originalPixelReadout").textContent = $("resultPixelReadout").textContent =
    "Sous le curseur : \u2014";
  displays.original = imageView();
  displays.result = !roi
    ? null
    : $("roiView").value === "histogram"
      ? histogramImage(roiAnalysis.histogram)
      : component(roi, roiAnalysis.hsv, $("roiView").value);
  for (const side of ["original", "result"]) {
    const display = displays[side];
    $(side + "Stage").classList.toggle("empty", !display);
    $(side + "Canvas").hidden = !display;
    paint(side);
    if (!display) continue;
    const key = `${display.width}:${display.height}:${matrixView(side)}`;
    if (geometry[side] !== key) {
      geometry[side] = key;
      panels[side].viewer.setImageSize(display.width, display.height);
    } else panels[side].viewer.refresh();
  }
  $("originalStage").querySelector(".empty-state p").textContent = !image
    ? "Chargez une image pour commencer."
    : "Chargez une ROI pour calculer cette étape.";
  $("downloadButton").disabled = !displays.original;
  updateNavigation();
  refreshOverlay();
}
function recompute() {
  prepared = image && roi ? prepareBackprojection(image, roi, runtime) : null;
  updateSegmentation();
}
function updateSegmentation() {
  $("thresholdValue").textContent = $("threshold").value;
  segmented = prepared
    ? segment(image, prepared, {
        threshold: Number($("threshold").value),
      })
    : null;
  render();
}
bindImageCursor({
  stages: [$("originalStage"), $("resultStage")],
  viewer: (stage) =>
    panels[stage.id === "originalStage" ? "original" : "result"].viewer,
  enabled: (stage) =>
    !!displays[stage.id === "originalStage" ? "original" : "result"],
  onPoint({ x, y }, stage) {
    const side = stage.id === "originalStage" ? "original" : "result",
      display = displays[side];
    const mode =
      side === "original" ? $("sourceView").value : $("roiView").value;
    const i = y * display.width + x;
    let text;
    if (matrixView(side)) {
      const name = mode === "R" ? "R" : side === "original" ? "I" : "M";
      text =
        "H = " +
        x +
        " \u00b7 S = " +
        (255 - y) +
        " \u00b7 " +
        name +
        " = " +
        fmt(display.data[i]);
    } else {
      const name =
        display.channels === 3
          ? "RGB"
          : { h: "H", s: "S", v: "V", B: "B" }[mode] || "Valeur";
      const value =
        display.channels === 3
          ? Array.from(display.data.subarray(i * 3, i * 3 + 3)).join(", ")
          : fmt(display.data[i]);
      text = "(" + x + ", " + y + ") \u00b7 " + name + " : " + value;
    }
    $(side + "PixelReadout").textContent = text;
  },
  clear() {
    $("originalPixelReadout").textContent = $(
      "resultPixelReadout",
    ).textContent = "Sous le curseur : \u2014";
  },
});
function resetParameters() {
  $("threshold").value = 50;
  $("sourceView").value = $("roiView").value = "rgb";
}
for (const [id, role] of [
  ["imageInput", "image"],
  ["roiInput", "roi"],
]) {
  $(id).onchange = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    run(async () => {
      const loaded = await readFile(file);
      if (role === "image") {
        const analysis = analyzeHSV(loaded, runtime);
        image = loaded;
        imageAnalysis = analysis;
        clearTimeout(extractionTimer);
        roiRect = null;
        resetParameters();
        $("roiWidth").value = Math.min(100, image.width);
        $("roiHeight").value = Math.min(100, image.height);
        $("roiX").value = $("roiY").value = 0;
        geometry.original = "";
        if (roiMode === "extract") {
          extractRegion();
          return;
        }
      } else if (role === "roi") {
        roiAnalysis = analyzeHSV(loaded, runtime);
        roi = loaded;
        roiRect = null;
        clearTimeout(extractionTimer);
        roiMode = "upload";
        roiName = file.name;
        geometry.result = "";
      }
      renderROIState();
      recompute();
    });
    event.target.value = "";
  };
}
function renderROIState() {
  document.querySelector(".roi-actions").hidden = roiMode !== null;
  $("roiCard").hidden = roiMode === null;
  $("extractionFields").hidden = roiMode !== "extract";
  $("roiTitle").textContent =
    roiMode === "upload" ? "ROI chargée" : "ROI extraite de l’image";
  $("roiFileName").hidden = roiMode !== "upload";
  $("roiFileName").textContent = roiName;
}
function extractRegion() {
  clearTimeout(extractionTimer);
  if (roiMode !== "extract") return;
  $("roiError").hidden = true;
  try {
    if (!image) throw Error("Chargez d’abord une image.");
    const region = Object.fromEntries(
      [
        ["x", "roiX"],
        ["y", "roiY"],
        ["width", "roiWidth"],
        ["height", "roiHeight"],
      ].map(([key, id]) => [
        key,
        $(id).value === "" ? NaN : Number($(id).value),
      ]),
    );
    const loaded = cropImage(image, region);
    roiAnalysis = analyzeHSV(loaded, runtime);
    roi = loaded;
    roiRect = region;
    geometry.result = "";
  } catch (error) {
    roi = null;
    roiAnalysis = null;
    roiRect = null;
    $("roiError").textContent = error.message;
    $("roiError").hidden = false;
  }
  renderROIState();
  recompute();
}
$("extractROI").onclick = () => {
  roiMode = "extract";
  roiName = "";
  renderROIState();
  extractRegion();
  $("roiX").focus();
};
for (const id of ["roiX", "roiY", "roiWidth", "roiHeight"])
  $(id).oninput = () => {
    clearTimeout(extractionTimer);
    extractionTimer = setTimeout(extractRegion, 120);
  };
$("removeROI").onclick = () => {
  clearTimeout(extractionTimer);
  roi = null;
  roiAnalysis = null;
  roiRect = null;
  roiMode = null;
  roiName = "";
  $("roiError").hidden = true;
  $("roiView").value = "rgb";
  $("sourceView").value = "rgb";
  renderROIState();
  recompute();
};
$("threshold").oninput = updateSegmentation;
for (const id of ["sourceView", "roiView"]) $(id).onchange = render;
$("downloadButton").onclick = () =>
  downloadCanvas(
    $("originalCanvas"),
    `backprojection-${$("sourceView").value}.png`,
  );
$("resetButton").onclick = () =>
  run(() => {
    resetParameters();
    updateSegmentation();
    panels.original.viewer.fit();
    panels.result.viewer.fit();
  });
renderROIState();
render();
