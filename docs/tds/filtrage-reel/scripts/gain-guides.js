/** User-defined levels and frequencies; no automatic transition-band answers. */
export function createGainGuides(chart, onChange) {
  const $ = (id) => document.getElementById(id);
  let entries, nextId;
  const palette = ["#a45b00", "#7652a5", "#2384bd", "#b44363"];
  function render() {
    $("gainGuidesList").replaceChildren(
      ...entries.map((entry) => {
        const row = document.createElement("div");
        row.className = "guide-row";
        const label = document.createElement("label"),
          enabled = document.createElement("input");
        enabled.type = "checkbox";
        enabled.checked = entry.enabled;
        const name = document.createElement("span");
        name.textContent = `${entry.axis === "gain" ? "Gain" : "Fréquence"} (${entry.axis === "gain" ? "dB" : "Hz"})`;
        label.append(enabled, name);
        const input = document.createElement("input");
        input.type = "number";
        input.step = "any";
        input.value = entry.value;
        input.setAttribute("aria-label", `Valeur du repère ${entry.id}`);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "×";
        remove.setAttribute("aria-label", "Supprimer ce repère");
        enabled.onchange = () => {
          entry.enabled = enabled.checked;
          onChange();
        };
        input.oninput = () => {
          const value = input.value.trim() ? Number(input.value) : NaN;
          if (
            !Number.isFinite(value) ||
            (entry.axis === "frequency" && value < 0)
          ) {
            input.setCustomValidity("Saisissez une valeur valide");
            return;
          }
          input.setCustomValidity("");
          entry.value = value;
          onChange();
        };
        remove.onclick = () => {
          entries = entries.filter((item) => item !== entry);
          render();
          onChange();
        };
        row.append(label, input, remove);
        return row;
      }),
    );
  }
  $("gainGuidesButton").onclick = () => $("gainGuidesDialog").showModal();
  $("closeGainGuides").onclick = () => $("gainGuidesDialog").close();
  $("addGainGuide").onsubmit = (event) => {
    event.preventDefault();
    const axis = $("guideAxis").value,
      value = Number($("guideValue").value);
    if (!Number.isFinite(value) || (axis === "frequency" && value < 0)) {
      $("guideError").textContent = "Saisissez une valeur valide.";
      return;
    }
    entries.push({ id: nextId++, axis, value, enabled: true });
    $("guideError").textContent = "";
    render();
    onChange();
  };
  for (const id of ["gainMin", "gainMax"])
    $(id).oninput = () => {
      if (
        $("gainMin").value === "" ||
        $("gainMax").value === "" ||
        Number($("gainMin").value) >= Number($("gainMax").value)
      ) {
        $("guideError").textContent =
          "Le minimum doit être inférieur au maximum.";
        return;
      }
      $("guideError").textContent = "";
      onChange();
    };
  return {
    reset() {
      entries = [];
      nextId = 1;
      $("gainMin").value = -100;
      $("gainMax").value = 5;
      $("guideError").textContent = "";
      $("gainGuidesDialog").close();
      render();
    },
    apply(active, logarithmic, curve) {
      chart.setGuides(
        active
          ? entries
              .filter((item) => item.enabled)
              .map((item) => ({
                axis: item.axis === "gain" ? "amplitude" : "time",
                value:
                  item.axis === "gain" && !logarithmic
                    ? 10 ** (item.value / 20)
                    : item.value,
                label: "",
                color: palette[(item.id - 1) % palette.length],
                points: intersections(
                  curve,
                  item.axis,
                  item.axis === "gain" && !logarithmic
                    ? 10 ** (item.value / 20)
                    : item.value,
                ),
              }))
          : [],
      );
    },
    range() {
      const min = Number($("gainMin").value),
        max = Number($("gainMax").value);
      return $("gainMin").value &&
        $("gainMax").value &&
        Number.isFinite(min) &&
        Number.isFinite(max) &&
        min < max
        ? [min, max]
        : [-100, 5];
    },
  };
}

// Linear interpolation on the displayed filter response (never the ideal mask).
export function intersections(curve, axis, value) {
  if (!curve?.x.length) return [];
  const coordinates = axis === "frequency" ? curve.x : curve.y;
  const points = [];
  for (let i = 0; i < coordinates.length; i++) {
    if (coordinates[i] === value) {
      if (i === 0 || coordinates[i - 1] !== value)
        points.push({ x: curve.x[i], y: curve.y[i] });
    } else if (i &&
      ((coordinates[i - 1] < value && coordinates[i] > value) ||
       (coordinates[i - 1] > value && coordinates[i] < value))) {
      const ratio = (value - coordinates[i - 1]) / (coordinates[i] - coordinates[i - 1]);
      points.push({
        x: curve.x[i - 1] + ratio * (curve.x[i] - curve.x[i - 1]),
        y: curve.y[i - 1] + ratio * (curve.y[i] - curve.y[i - 1]),
      });
    }
  }
  return points;
}
