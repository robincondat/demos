import { createNavigationContext } from "../scripts/navigation-context.js";

export async function mountPlatformNavigation({ id, course, root, platforms }) {
  const destinations = platforms.map(
    ([folder]) => new URL(folder + "/", root).href,
  );
  const context = createNavigationContext({ id, destinations });
  const enabled = context.consume();
  await customElements.whenDefined("course-header");
  const header = document.querySelector("course-header"),
    dialogId = id + "Navigation";
  if (!enabled || !header || document.getElementById(dialogId)) return;
  const current = platforms.find(([folder]) =>
    location.pathname.startsWith(new URL(folder + "/", root).pathname),
  );
  const button = document.createElement("button");
  button.type = "button";
  button.className = "platform-menu-button";
  button.setAttribute("aria-label", `Ouvrir le menu des plateformes ${course}`);
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", dialogId);
  button.setAttribute("aria-expanded", "false");
  button.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
  header.querySelector(".course-identity").prepend(button);
  header.classList.add("has-platform-menu");
  const drawer = document.createElement("dialog");
  drawer.id = dialogId;
  drawer.className = "platform-navigation";
  drawer.setAttribute("aria-labelledby", dialogId + "Title");
  drawer.innerHTML =
    '<div class="platform-navigation-heading"><h2></h2><button class="platform-menu-close" type="button" aria-label="Fermer le menu">×</button></div><nav><a class="platform-home-link"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8"/></svg><span>Accueil</span></a><ul class="platform-links"></ul></nav>';
  drawer.querySelector("h2").id = dialogId + "Title";
  drawer.querySelector("h2").textContent = `Plateformes ${course}`;
  drawer
    .querySelector("nav")
    .setAttribute("aria-label", `Navigation entre les plateformes ${course}`);
  drawer.querySelector(".platform-home-link").href = root.href;
  for (const [folder, title] of platforms) {
    const item = document.createElement("li"),
      link = document.createElement("a");
    link.href = new URL(folder + "/", root).href;
    link.textContent = title;
    if (folder === current?.[0]) link.setAttribute("aria-current", "page");
    item.append(link);
    drawer.querySelector("ul").append(item);
  }
  document.body.append(drawer);
  context.bindLinks(drawer, ".platform-links a");
  button.addEventListener("click", () => {
    drawer.showModal();
    button.setAttribute("aria-expanded", "true");
  });
  drawer
    .querySelector(".platform-menu-close")
    .addEventListener("click", () => drawer.close());
  drawer.addEventListener("click", (event) => {
    const bounds = drawer.getBoundingClientRect();
    if (
      event.target === drawer &&
      (event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom)
    )
      drawer.close();
  });
  drawer.addEventListener("close", () => {
    button.setAttribute("aria-expanded", "false");
    button.focus({ preventScroll: true });
  });
}
