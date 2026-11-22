export function captureSetting(state, corrected) {
  if (!state.expression) throw Error("Définissez H(s) avant de mémoriser un réglage.");
  const system = { mode: "manual", expression: state.expression, parameters: state.parameters };
  const corrector = corrected && state.corrector ? { mode: "manual", ...state.corrector } : null;
  for (const definition of [system, corrector].filter(Boolean))
    for (const [name, value] of Object.entries(definition.parameters))
      if (!Number.isFinite(value)) throw Error(`Définissez le paramètre ${name}.`);
  return structuredClone({ system, corrector });
}

export function createSavedSettings({ getState, onChange, onRestore, root = document }) {
  const $ = (id) => root.getElementById(id);
  let items = [],
    nextId = 1;
  function render() {
    $("savedSettingsButton").textContent = items.length ? `Réglages (${items.length})` : "Réglages";
    $("savedSettingsEmpty").hidden = items.length > 0;
    $("savedSettingsList").replaceChildren(
      ...items.map((item) => {
        const row = document.createElement("div"),
          label = document.createElement("label"),
          check = document.createElement("input");
        row.className = "saved-setting-row";
        check.type = "checkbox";
        check.checked = item.visible;
        check.style.accentColor = item.color;
        check.addEventListener("change", () => {
          item.visible = check.checked;
          onChange(false);
        });
        label.append(check, document.createTextNode(item.label));
        label.style.color = item.color;
        row.append(label);
        for (const [text, action] of [
          [
            "Rappeler",
            () => {
              onRestore(structuredClone(item));
              $("savedSettingsDialog").close();
            },
          ],
          [
            "Supprimer",
            () => {
              items = items.filter((other) => other !== item);
              render();
              onChange(false);
            },
          ],
        ]) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "secondary-button";
          button.textContent = text;
          button.addEventListener("click", action);
          row.append(button);
        }
        return row;
      }),
    );
  }
  $("savedSettingsButton").addEventListener("click", () => {
    $("savedSettingsName").value = `Réglage ${nextId}`;
    $("savedSettingsKind").options[1].disabled = !getState().corrector;
    $("savedSettingsKind").value =
      getState().corrector && $("showCorrected").checked ? "corrected" : "original";
    $("savedSettingsError").textContent = "";
    render();
    $("savedSettingsDialog").showModal();
  });
  $("closeSavedSettings").addEventListener("click", () => $("savedSettingsDialog").close());
  $("savedSettingsForm").addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      const label = $("savedSettingsName").value.trim();
      if (!label) throw Error("Donnez un nom au réglage.");
      const model = captureSetting(getState(), $("savedSettingsKind").value === "corrected");
      const color = ["#7652a5", "#b87012", "#24759b", "#ad498c", "#577d32"][(nextId - 1) % 5];
      items.push({ ...model, key: `saved-${nextId++}`, label, color, visible: true });
      $("savedSettingsError").textContent = "";
      $("savedSettingsName").value = `Réglage ${nextId}`;
      render();
      onChange(true);
    } catch (error) {
      $("savedSettingsError").textContent = error.message;
    }
  });
  return {
    payload: () =>
      items.map(({ key, label, color, system, corrector }) => ({
        key,
        label,
        color,
        system,
        corrector,
      })),
    visible: () => new Set(items.filter((item) => item.visible).map((item) => item.key)),
    reset() {
      items = [];
      nextId = 1;
      render();
      $("savedSettingsDialog").close();
    },
  };
}
