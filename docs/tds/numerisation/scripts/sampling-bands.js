export function samplingBands(initialRate, targetRate) {
  if (Math.abs(initialRate - targetRate) <= 1e-10 * Math.max(initialRate, targetRate)) return null;
  const outer = Math.max(initialRate, targetRate) / 2,
    inner = Math.min(initialRate, targetRate) / 2;
  const reduced = targetRate < initialRate;
  const color = reduced ? "#16866525" : "#2384bd25";
  return {
    domain: [-outer, outer],
    side: reduced ? "before" : "after",
    regions: reduced
      ? [{ start: -inner, end: inner, color }]
      : [
          { start: -outer, end: -inner, color },
          { start: inner, end: outer, color },
        ],
    guides: [-inner, inner].map((value) => ({
      axis: "time",
      value,
      color: reduced ? "#168665" : "#237bab",
      label: "",
    })),
    kind: reduced ? "reduced" : "extended",
    label: reduced ? "Bande conservée" : "Bande étendue",
  };
}
