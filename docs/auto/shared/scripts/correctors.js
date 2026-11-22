export const correctorPresets = [
  ["correctorP", "P", "Kc"],
  ["correctorI", "I", "1 / (Ti * s)"],
  ["correctorPI", "PI", "Kc * (1 + Ti * s) / (Ti * s)"],
  ["correctorLead", "Avance de phase", "Kc * (1 + a * Ta * s) / (1 + Ta * s)"],
  ["correctorPID", "PID filtré", "Kc * (1 + 1 / (Ti * s) + Td * s / (1 + Tf * s))"],
];

export function configurations(result, { without = true, withCorrection = false } = {}) {
  const selected = [];
  if (without)
    selected.push({ ...result, label: "Sans correction", color: "#c93f55", key: "original" });
  if (withCorrection && result.corrected)
    selected.push({
      ...result.corrected,
      label: "Avec correction",
      color: "#16836b",
      key: "corrected",
    });
  return selected;
}
