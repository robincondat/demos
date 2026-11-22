export function createSidebar(container) {
  const sections = [...container.querySelectorAll("details.workbench-section")];
  let frame;
  function fitFormulas() {
    for (const element of container.querySelectorAll(".saved-formula")) {
      const formula = element.querySelector(".katex-display");
      if (!formula || !element.clientWidth) continue;
      element.style.fontSize = "";
      const size = parseFloat(getComputedStyle(element).fontSize);
      const width = Math.max(formula.offsetWidth, formula.scrollWidth);
      if (width)
        element.style.fontSize = `${size * Math.min(1, (element.clientWidth - 8) / width)}px`;
    }
  }
  const scheduleFit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fitFormulas);
  };
  for (const section of sections)
    section.addEventListener("toggle", scheduleFit);
  const resize = new ResizeObserver(scheduleFit);
  for (const element of container.querySelectorAll(".saved-formula")) resize.observe(element);
  new MutationObserver(scheduleFit).observe(container, { childList: true, subtree: true });
  document.fonts?.ready.then(scheduleFit);
}
