import { createEquationEditor } from "../../../tds/shared/scripts/tds-signals/equation-editor.js?v=20261106-tds3";
export function createInputEditor({ getSignal, onSave, root = document }) {
  const $ = (id) => root.getElementById(id);
  let inputDraft = null;
  const inputEditor = createEquationEditor({
    signals: () => (inputDraft ? [inputDraft] : []),
    onSave,
  });
  $("editInput").addEventListener("click", () => {
    inputDraft = getSignal()
      ? structuredClone(getSignal())
      : {
          id: "input",
          code: "x",
          name: "x(t)",
          definition: "equation",
          expression: "",
          variables: {},
        };
    inputEditor.open(inputDraft);
  });
  const shortcuts = root.createElement("div");
  shortcuts.className = "dialog-shortcuts";
  for (const [label, expression] of [
    ["Réponse indicielle", "echelon(t)"],
    ["Réponse impulsionnelle", "dirac(t)"],
  ]) {
    const button = root.createElement("button");
    button.type = "button";
    button.className = "secondary-button";
    button.textContent = label;
    button.dataset.inputShortcut = expression;
    button.addEventListener("click", () => {
      const single = root.querySelector('[name="equationMode"][value="single"]');
      single.checked = true;
      single.dispatchEvent(new Event("change", { bubbles: true }));
      $("periodicEnabled").checked = false;
      $("periodicEnabled").dispatchEvent(new Event("change", { bubbles: true }));
      $("equationInput").value = expression;
      $("equationInput").dispatchEvent(new Event("input", { bubbles: true }));
      $("equationInput").focus();
    });
    shortcuts.append(button);
  }
  $("equationDialog").querySelector(".equation-dialog-heading").after(shortcuts);
  return { close: () => inputEditor.close() };
}
