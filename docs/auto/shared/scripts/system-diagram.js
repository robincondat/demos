// SVG owns the geometry; foreignObject keeps the shared KaTeX renderer.
export function createSystemDiagram(container) {
  container.innerHTML = `
    <svg class="system-diagram-svg" viewBox="0 0 1000 210" role="group" aria-label="Schéma du système">
      <defs><marker id="systemArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 9 5 L 0 9" fill="none" stroke="currentColor" stroke-width="1.5" /></marker></defs>
      <g class="diagram-wires" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#systemArrow)">
        <path id="openInputWire" d="M 230 85 H 350" />
        <path id="closedInputWire" d="M 230 85 H 260" hidden />
        <path id="sumOutputWire" d="M 300 85 H 350" hidden />
        <path d="M 750 85 H 950" />
      </g>
      <g id="feedbackSum" hidden>
        <circle cx="280" cy="85" r="20" fill="white" stroke="currentColor" stroke-width="1.6" />
        <text x="271" y="90" text-anchor="middle">+</text>
        <text x="280" y="101" text-anchor="middle">−</text>
      </g>
      <rect class="diagram-transfer-box" x="350" y="30" width="400" height="110" rx="8" />
      <g id="correctorBlock" hidden>
        <rect class="diagram-transfer-box" x="350" y="30" width="180" height="110" rx="8" />
        <foreignObject x="358" y="38" width="164" height="94"><div xmlns="http://www.w3.org/1999/xhtml" id="correctorDiagram" class="diagram-formula"></div></foreignObject>
        <path d="M 530 85 H 570" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#systemArrow)" />
      </g>
      <foreignObject x="10" y="45" width="210" height="80"><div xmlns="http://www.w3.org/1999/xhtml" id="inputLabel" class="diagram-formula"></div></foreignObject>
      <foreignObject x="362" y="38" width="376" height="94"><div xmlns="http://www.w3.org/1999/xhtml" id="transferPreview" class="diagram-formula"></div></foreignObject>
      <text x="960" y="91" class="diagram-output">y(t)</text>
      <g id="feedbackReturn" hidden aria-label="Retour unitaire négatif">
        <circle cx="870" cy="85" r="3.5" fill="currentColor" />
        <path d="M 870 85 V 175 H 580 M 520 175 H 280 V 106" fill="none" stroke="currentColor" stroke-width="1.6" />
        <path d="M 280 145 V 106" fill="none" stroke="currentColor" stroke-width="1.6" marker-end="url(#systemArrow)" />
        <rect x="520" y="155" width="60" height="40" rx="4" fill="white" stroke="currentColor" stroke-width="1.6" />
        <text x="550" y="181" text-anchor="middle">1</text>
      </g>
    </svg>`;
  function fitFormulas() {
    for (const element of container.querySelectorAll(".diagram-formula")) {
      const formula = element.querySelector(".katex-display");
      if (!formula || !element.clientWidth || !element.clientHeight) continue;
      const width = Math.max(formula.offsetWidth, formula.scrollWidth);
      const height = Math.max(formula.offsetHeight, formula.scrollHeight);
      const scale = Math.min(
        1,
        (element.clientWidth - 12) / width,
        (element.clientHeight - 12) / height,
      );
      formula.style.transform = `scale(${Math.max(0.01, scale)})`;
    }
  }
  let frame;
  const scheduleFit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fitFormulas);
  };
  const resize = new ResizeObserver(scheduleFit);
  for (const element of container.querySelectorAll(".diagram-formula")) resize.observe(element);
  new MutationObserver(scheduleFit).observe(container, { childList: true, subtree: true });
  document.fonts?.ready.then(scheduleFit);
  return {
    setCorrector(enabled) {
      container.querySelector("#correctorBlock").toggleAttribute("hidden", !enabled);
      const box = container.querySelector("svg > .diagram-transfer-box");
      box.setAttribute("x", enabled ? "570" : "350");
      box.setAttribute("width", enabled ? "180" : "400");
      const formula = container.querySelector("#transferPreview").parentElement;
      formula.setAttribute("x", enabled ? "578" : "362");
      formula.setAttribute("width", enabled ? "164" : "376");
      scheduleFit();
    },
    setClosed(closed) {
      for (const id of ["feedbackSum", "feedbackReturn", "closedInputWire", "sumOutputWire"])
        container.querySelector("#" + id).toggleAttribute("hidden", !closed);
      container.querySelector("#openInputWire").toggleAttribute("hidden", closed);
    },
  };
}
