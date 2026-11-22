export function createAnalysisView(polesChart, root = document) {
  const $ = (id) => root.getElementById(id);
  const format = (value) =>
    value === null || !Number.isFinite(value)
      ? "—"
      : value.toLocaleString("fr-FR", { maximumSignificantDigits: 6 });
  return function renderAnalysis(configs) {
    const a = configs[0]?.analysis;
    if (!a) {
      polesChart.setData([]);
      $("performanceValues").replaceChildren();
      $("poleValues").textContent = "";
      $("performanceMessage").textContent = "Sélectionnez une configuration à afficher.";
      $("polesEmpty").hidden = false;
      $("polesEmpty").textContent = "Sélectionnez une configuration à afficher.";
      return;
    }
    const poles = configs.flatMap((config) => config.analysis.poles).sort((p, q) => p[0] - q[0]);
    const realBound = Math.max(1, ...poles.map((p) => Math.abs(p[0]))) * 1.25;
    const imagBound = Math.max(1, ...poles.map((p) => Math.abs(p[1]))) * 1.25;
    polesChart.setData(
      [
        {
          x: [-realBound, realBound],
          y: [0, 0],
          label: "",
          tooltip: false,
          color: "#aebac9",
          width: 1,
        },
        {
          x: [0, 0],
          y: [-imagBound, imagBound],
          label: "",
          tooltip: false,
          color: "#aebac9",
          width: 1,
        },
        ...configs.map((config) => ({
          x: config.analysis.poles.map((p) => p[0]),
          y: config.analysis.poles.map((p) => p[1]),
          label: config.label,
          color: config.color,
          width: 2.5,
          marker: "cross",
        })),
      ],
      { domain: [-realBound, realBound], yRange: [-imagBound, imagBound] },
    );
    $("polesEmpty").hidden = poles.length > 0;
    $("polesEmpty").textContent = "Aucun pôle (gain pur)";
    $("poleValues").textContent = configs
      .map(
        (config) =>
          config.label +
          " : " +
          (config.analysis.stable ? "Stable" : "Non asymptotiquement stable"),
      )
      .join(" · ");
    const metrics = [
      ["SteadyStateValue", "Valeur finale", ""],
      ["RiseTime", "Temps de montée (10–90 %)", "s"],
      ["SettlingTime", "Temps de réponse à 5 %", "s"],
      ["Overshoot", "Dépassement", "%"],
      ["PeakTime", "Temps du pic", "s"],
    ];
    const table = document.createElement("table"),
      head = document.createElement("thead"),
      body = document.createElement("tbody");
    const header = document.createElement("tr");
    for (const label of ["Indicateur", ...configs.map((c) => c.label)]) {
      const th = document.createElement("th");
      th.textContent = label;
      th.scope = "col";
      header.append(th);
    }
    head.append(header);
    for (const [key, label, unit] of metrics) {
      const row = document.createElement("tr"),
        title = document.createElement("th");
      title.textContent = label;
      title.scope = "row";
      row.append(title);
      for (const config of configs) {
        const td = document.createElement("td"),
          value = config.analysis.performance?.[key] ?? null;
        td.textContent = format(value) + (value !== null && unit ? " " + unit : "");
        row.append(td);
      }
      body.append(row);
    }
    table.append(head, body);
    $("performanceValues").replaceChildren(table);
    $("performanceMessage").textContent = configs
      .filter((c) => c.analysis.message)
      .map((c) => c.label + " : " + c.analysis.message)
      .join(" · ");
  };
}
