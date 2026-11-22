import { parseTransfer as transfer } from "./definitions.js";
import { renderFormula } from "../../../tds/shared/scripts/tds-signals/equations.js?v=20261113-symbols2";
import {
  colorizeInput,
  expressionTokens,
} from "../../../tds/shared/scripts/tds-signals/syntax-colors.js?v=20261113-laplace";
export function createTransferEditor({
  getDefinition,
  onSave,
  root = document,
  prefix = "transfer",
  symbol = "H",
  presets = [
    ["firstOrderShortcut", "K / (tau * s + 1)"],
    ["secondOrderShortcut", "K * wn^2 / (s^2 + 2 * xi * wn * s + wn^2)"],
  ],
}) {
  const $ = (id) =>
    root.getElementById(
      prefix === "transfer"
        ? id
        : id.replace("Transfer", "Corrector").replace(/^transfer/, "corrector"),
    );
  const transferColors = colorizeInput(
    $("transferExpression"),
    () => [],
    (text) =>
      expressionTokens(text).map((token) => ({
        ...token,
        type: token.text === "s" ? "constant" : token.text === "t" ? "parameter" : token.type,
      })),
  );
  function draft() {
    $("applyTransfer").disabled = true;
    if (!$("transferExpression").value.trim()) {
      transferColors.refresh();
      $("transferDraft").replaceChildren();
      $("transferVariables").replaceChildren();
      $("transferError").textContent = "";
      return;
    }
    try {
      transferColors.refresh();
      const parsed = transfer($("transferExpression").value);
      renderFormula($("transferDraft"), `${symbol}(s)=${parsed.latex}`);
      $("transferError").textContent = "";
      $("applyTransfer").disabled = false;
      $("transferVariables").replaceChildren(
        ...parsed.names.map((name) => {
          const chip = document.createElement("span");
          chip.className = "parameter-chip";
          chip.textContent = name;
          return chip;
        }),
      );
    } catch (error) {
      $("transferDraft").textContent = "";
      $("transferError").textContent = error.message;
      $("transferVariables").replaceChildren();
    }
  }
  $("editTransfer").addEventListener("click", () => {
    $("transferExpression").value = getDefinition()?.expression || "";
    draft();
    $("transferDialog").showModal();
    $("transferExpression").focus();
  });
  $("transferExpression").addEventListener("input", draft);
  for (const [id, expression] of presets) {
    $(id).addEventListener("click", () => {
      $("transferExpression").value = expression;
      draft();
      $("transferExpression").focus();
    });
  }
  $("applyTransfer").addEventListener("click", () => {
    try {
      const parsed = transfer($("transferExpression").value);
      onSave({
        expression: parsed.expression,
        parameters: Object.fromEntries(
          parsed.names.map((name) => [name, getDefinition()?.parameters?.[name] ?? 1]),
        ),
      });
      $("transferDialog").close();
    } catch (error) {
      $("transferError").textContent = error.message;
    }
  });
  return { close: () => $("transferDialog").close() };
}
