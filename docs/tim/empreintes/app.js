import { createImageViewer } from "../shared/scripts/viewer.js";
import { renderFingerprint } from "./fingerprint-display.js";
import { createAnnotations, circle } from "./annotations.js";

const $ = (id) => document.getElementById(id);
const worker = new Worker(new URL("./worker.js", import.meta.url));
const pending = new Map();
let nextId = 0,
  generation = 0,
  busy = false,
  references = [],
  selected = null,
  suspect = null,
  ranking = [];
worker.onmessage = ({ data }) => {
  const task = pending.get(data.id);
  if (!task) return;
  pending.delete(data.id);
  if (data.error) task.reject(Error(data.error));
  else task.resolve(data.result);
};
worker.onerror = (event) => {
  for (const task of pending.values())
    task.reject(
      Error(event.message || "Le moteur scientifique a été interrompu."),
    );
  pending.clear();
  $("error").hidden = false;
  $("error").textContent =
    "Le moteur scientifique est indisponible. Rechargez la page pour réessayer.";
};
function request(payload) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...payload, id });
  });
}
function report(error) {
  $("error").textContent = error?.message || "";
  $("error").hidden = !error;
}
function updateButton() {
  $("match").disabled = busy || !suspect || !references.length;
}
function startLoading(message, total) {
  $("status").textContent = message;
  $("progress").max = total || 1;
  if (total) $("progress").value = 0;
  else $("progress").removeAttribute("value");
  $("loadingDialog").showModal();
}
function stopLoading() {
  $("loadingDialog").close();
  $("status").textContent = "";
}
$("loadingDialog").addEventListener("cancel", (event) =>
  event.preventDefault(),
);
async function analyze(item) {
  if (item.analysis) return item.analysis;
  item.promise ??= (async () => {
    const blob =
      item.file ||
      (await fetch(item.url).then((r) => {
        if (!r.ok) throw Error(`Impossible de charger ${item.name}.`);
        return r.blob();
      }));
    const encoded = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(Error("Lecture du fichier impossible."));
      reader.readAsDataURL(blob);
    });
    item.analysis = await request({
      action: "analyze",
      key: item.key,
      encoded,
      reference: item.reference === true,
    });
    return item.analysis;
  })().catch((error) => {
    item.promise = null;
    throw error;
  });
  return item.promise;
}

const choices = [
  ["original", "Image binaire"],
  ["skeleton", "Squelette nettoyé"],
  ["raw", "Minuties détectées"],
  ["filtered", "Minuties retenues"],
  ["oriented", "Minuties orientées"],
];
function createPanel(id, title, getItem) {
  const panel = $(id);
  panel.innerHTML = `<div class="panel-heading"><h2>${title}</h2><select aria-label="Visualisation ${title}">${choices.map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></div><div class="canvas-stage empty"><canvas></canvas><span></span></div><div class="minutiae-counts" aria-live="polite"><span><i class="termination">●</i> <strong class="termination-count"></strong> terminaisons</span><span><i class="bifurcation">●</i> <strong class="bifurcation-count"></strong> bifurcations</span></div><div class="navigation"><button type="button" disabled>Ajuster</button><input type="range" min="0" max="1000" disabled aria-label="Zoom ${title}"/><output>100 %</output></div>`;
  const stage = panel.querySelector(".canvas-stage"),
    canvas = panel.querySelector("canvas"),
    select = panel.querySelector("select");
  const upload = panel.parentElement.querySelector(".file-button");
  const uploadName =
    id === "referencePanel"
      ? "Charger la base FBI"
      : "Charger l’empreinte du suspect";
  upload.firstChild.textContent = "Charger";
  upload.title = uploadName;
  upload.setAttribute("aria-label", uploadName);
  upload.setAttribute("role", "button");
  upload.tabIndex = 0;
  upload.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      upload.querySelector("input").click();
    }
  });
  select.before(upload);
  const viewer = createImageViewer({
    stages: [stage],
    canvases: [canvas],
    zoomLabel: panel.querySelector("output"),
    zoomSlider: panel.querySelector(".navigation input"),
    fitButton: panel.querySelector(".navigation button"),
    enabled: () => !!getItem()?.analysis,
  });
  const annotations = createAnnotations(canvas);
  let renderedKey;
  select.value = "oriented";
  function draw() {
    const item = getItem(),
      data = item?.analysis;
    if (!data) return;
    stage.classList.remove("empty");
    stage.querySelector("span").hidden = true;
    const view = select.value;
    renderFingerprint(canvas, {
      width: data.width,
      height: data.height,
      data: view === "skeleton" ? data.skeleton : data.original,
    });
    annotations.clear();
    const groups = data[view] || data.oriented;
    const showCounts = ["raw", "filtered", "oriented"].includes(view);
    panel.querySelector(".minutiae-counts").style.visibility = showCounts
      ? "visible"
      : "hidden";
    panel.querySelector(".termination-count").textContent = showCounts
      ? groups[0].length
      : "";
    panel.querySelector(".bifurcation-count").textContent = showCounts
      ? groups[1].length
      : "";
    if (!["original", "skeleton"].includes(view))
      groups.forEach((points, type) => {
        let path = "";
        points.forEach(([y, x, ...angles]) => {
          path += circle(x, y);
          if (view === "oriented")
            angles
              .filter((a) => a !== null)
              .forEach((angle) => {
                path += `M${x},${y}L${x + 12 * Math.cos(angle)},${y - 12 * Math.sin(angle)} `;
              });
        });
        annotations.path(path, type === 0 ? "#de374f" : "#16844e");
      });
    if (item.key !== renderedKey) {
      viewer.setImageSize(data.width, data.height);
      renderedKey = item.key;
    } else viewer.refresh();
  }
  select.onchange = draw;
  return { draw };
}
// Match indices are ordered (suspect, reference), as in the TP.
const left = createPanel("referencePanel", "Base FBI", () => selected);
const right = createPanel("suspectPanel", "Suspect", () => suspect);
async function selectReference(item) {
  selected = item;
  document
    .querySelectorAll("#gallery button, #results button")
    .forEach((button) =>
      button.setAttribute(
        "aria-current",
        String(button.dataset.key === item.key),
      ),
    );
  try {
    await analyze(item);
    if (selected === item) {
      left.draw();
      right.draw();
      drawPairs();
    }
  } catch (error) {
    report(error);
  }
}
$("upload").onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const token = ++generation;
  const previous = suspect;
  busy = true;
  $("upload").disabled = true;
  $("database").disabled = true;
  suspect = null;
  ranking = [];
  $("pairsDialog").close();
  $("results").replaceChildren();

  startLoading("Détection des minuties du suspect…");

  updateButton();
  report(null);
  // Clear the old image while a replacement is being validated.
  const stage = $("suspectPanel").querySelector(".canvas-stage");
  stage.classList.add("empty");
  stage.querySelector("span").hidden = false;

  try {
    const item = { name: file.name, file, key: `suspect-${token}` };
    await analyze(item);
    if (token !== generation) {
      await request({ action: "release", key: item.key });
      return;
    }
    suspect = item;
    right.draw();
    left.draw();
    $("status").textContent = "";
  } catch (error) {
    if (token === generation) {
      report(error);
      $("status").textContent = "";
    }
  } finally {
    busy = false;
    stopLoading();
    $("upload").disabled = false;
    $("database").disabled = false;
    if (previous) await request({ action: "release", key: previous.key });
    updateButton();
    event.target.value = "";
  }
};
function renderResults() {
  $("results").replaceChildren(
    ...ranking.map((result, index) => {
      const li = document.createElement("li"),
        button = document.createElement("button");
      button.dataset.key = result.key;
      button.setAttribute("aria-current", String(result.key === selected?.key));
      const label = document.createElement("span"),
        score = document.createElement("strong");
      label.textContent = `${index + 1}. ${result.name}`;
      score.textContent = `${result.score.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
      button.append(label, score);
      button.title = "Voir les appariements";
      button.setAttribute("aria-haspopup", "dialog");
      button.onclick = async () => {
        await selectReference(references.find((r) => r.key === result.key));
        $("pairsDialog").showModal();
        drawPairs();
      };
      li.append(button);
      return li;
    }),
  );
}
$("match").onclick = async () => {
  const token = generation,
    current = suspect;
  busy = true;
  updateButton();
  report(null);
  ranking = [];
  startLoading("Comparaison des empreintes…", references.length);
  $("upload").disabled = true;
  $("database").disabled = true;
  try {
    for (const [index, item] of references.entries()) {
      $("status").textContent =
        `Comparaison ${index + 1}/${references.length} : ${item.name}…`;
      await analyze(item);
      const result = await request({
        action: "compare",
        suspect: current.key,
        reference: item.key,
      });
      if (token !== generation) return;
      ranking.push({ ...result, key: item.key, name: item.name });
      ranking.sort((a, b) => b.score - a.score);
      renderResults();
      $("progress").value = index + 1;
    }
    $("status").textContent = "";

    await selectReference(references.find((r) => r.key === ranking[0].key));
  } catch (error) {
    report(error);
    $("status").textContent = "";
  } finally {
    busy = false;
    stopLoading();
    $("upload").disabled = false;
    $("database").disabled = false;
    updateButton();
    left.draw();
    right.draw();
  }
};
const pairsViewer = createImageViewer({
  stages: [$("pairsCanvas").parentElement],
  canvases: [$("pairsCanvas")],
  zoomLabel: $("pairsZoomLabel"),
  zoomSlider: $("pairsZoom"),
  fitButton: $("pairsFit"),
  enabled: () => !!ranking.length,
});
let pairsKey;
const pairAnnotations = createAnnotations($("pairsCanvas"));
$("pairsClose").onclick = () => $("pairsDialog").close();
$("pairsDialog").addEventListener("click", (event) => {
  const rect = $("pairsDialog").getBoundingClientRect();
  if (
    event.target === $("pairsDialog") &&
    (event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom)
  )
    $("pairsDialog").close();
});
function drawPairs() {
  if (!$("pairsDialog").open) return;
  const reference = selected?.analysis,
    input = suspect?.analysis;
  const result = ranking.find((r) => r.key === selected?.key);
  if (!reference || !input || !result) return;
  const gap = 50,
    offset = reference.width + gap;
  const canvas = $("pairsCanvas");
  canvas.width = offset + input.width;
  canvas.height = Math.max(reference.height, input.height);
  const ctx = canvas.getContext("2d");
  [reference, input].forEach((data, index) => {
    const image = document.createElement("canvas");
    renderFingerprint(image, {
      width: data.width,
      height: data.height,
      data: data.original,
    });
    ctx.drawImage(image, index ? offset : 0, 0);
  });
  pairAnnotations.clear();
  result.pairs.forEach(([suspectIndices, referenceIndices], type) => {
    let lines = "",
      markers = "";
    suspectIndices.forEach((index, pair) => {
      const [sy, sx] = input.oriented[type][index];
      const [ry, rx] = reference.oriented[type][referenceIndices[pair]];
      lines += `M${rx},${ry}L${offset + sx},${sy} `;
      for (const [x, y] of [
        [rx, ry],
        [offset + sx, sy],
      ]) {
        markers += circle(x, y);
      }
    });
    const color = type === 0 ? "#de374f" : "#16844e";
    pairAnnotations.path(lines, color, 0.65);
    pairAnnotations.path(markers, color);
  });
  $("pairsCount").textContent =
    `${result.pairs[0][0].length} terminaisons · ${result.pairs[1][0].length} bifurcations`;
  const key = `${selected.key}/${suspect.key}`;
  if (key !== pairsKey) {
    pairsViewer.setImageSize(canvas.width, canvas.height);
    pairsKey = key;
  } else pairsViewer.refresh();
}
$("database").onchange = async (event) => {
  const files = [...event.target.files];
  if (!files.length) return;
  busy = true;
  updateButton();
  report(null);
  $("database").disabled = true;
  $("upload").disabled = true;
  $("pairsDialog").close();
  startLoading("Chargement de la base FBI…", files.length);
  ranking = [];
  $("results").replaceChildren();
  const errors = [];
  try {
    for (const item of references)
      await request({ action: "release", key: item.key });
    references = [];
    selected = null;
    $("count").textContent = "0";
    $("gallery").replaceChildren();
    const stage = $("referencePanel").querySelector(".canvas-stage");
    stage.classList.add("empty");
    stage.querySelector("span").hidden = false;
    for (const [index, file] of files.entries()) {
      $("status").textContent =
        `Chargement de la base ${index + 1}/${files.length} : ${file.name}…`;
      const item = {
        file,
        name: file.name.replace(/\.[^.]+$/, ""),
        key: `reference-${++nextId}`,
        reference: true,
      };
      try {
        const data = await analyze(item);
        references.push(item);
        const button = document.createElement("button"),
          thumbnail = document.createElement("canvas"),
          label = document.createElement("span");
        renderFingerprint(thumbnail, {
          width: data.width,
          height: data.height,
          data: data.original,
        });
        button.dataset.key = item.key;
        label.textContent = item.name;
        button.append(thumbnail, label);
        button.onclick = () => selectReference(item);
        $("gallery").append(button);
      } catch (error) {
        errors.push(`${file.name} : ${error.message}`);
      }
      $("count").textContent = references.length;
      $("progress").value = index + 1;
    }
    if (references.length) await selectReference(references[0]);

    $("status").textContent = "";

    if (errors.length) report(Error(errors.join("\n")));
  } catch (error) {
    report(error);
  } finally {
    busy = false;
    stopLoading();
    updateButton();
    $("database").disabled = false;
    $("upload").disabled = false;
    event.target.value = "";
  }
};
updateButton();
