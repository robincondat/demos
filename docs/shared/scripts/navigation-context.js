// A one-use handoff for a known destination, then state attached to that history
// entry. There is deliberately no permanent session-wide navigation switch.
export function createNavigationContext({
  id,
  destinations,
  scope = window,
  now = Date.now,
}) {
  const pendingKey = `platform-navigation:pending:${id}`;
  const stateKey = "platformNavigation";
  const normalize = (href) => {
    const url = new URL(href, scope.location.href);
    url.hash = "";
    if (url.pathname.endsWith("/index.html"))
      url.pathname = url.pathname.slice(0, -10);
    return url.href;
  };
  const allowed = new Set(destinations.map(normalize));
  function clearPending() {
    try {
      scope.sessionStorage.removeItem(pendingKey);
    } catch {
      /* Storage may be disabled. */
    }
  }
  function consume() {
    const destination = normalize(scope.location.href);
    let pending = null;
    try {
      pending = JSON.parse(scope.sessionStorage.getItem(pendingKey));
    } catch {
      /* Invalid or unavailable storage. */
    }
    clearPending();
    if (!allowed.has(destination)) return false;
    const saved = scope.history.state?.[stateKey]?.[id];
    if (saved?.version === 1 && saved.destination === destination) return true;
    if (
      pending?.version !== 1 ||
      pending.destination !== destination ||
      !Number.isFinite(pending.created) ||
      now() - pending.created < 0 ||
      now() - pending.created > 30000
    )
      return false;
    const previous = scope.history.state;
    const state =
      previous && typeof previous === "object" && !Array.isArray(previous)
        ? previous
        : {};
    try {
      scope.history.replaceState(
        {
          ...state,
          [stateKey]: { ...state[stateKey], [id]: { version: 1, destination } },
        },
        "",
      );
    } catch {
      return false;
    }
    return true;
  }
  function bindLinks(root, selector) {
    root.addEventListener("click", (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target.closest?.(selector);
      if (
        !link ||
        link.hasAttribute("download") ||
        (link.target && link.target !== "_self")
      )
        return;
      const destination = normalize(link.href);
      if (!allowed.has(destination)) return;
      clearPending();
      try {
        scope.sessionStorage.setItem(
          pendingKey,
          JSON.stringify({ version: 1, destination, created: now() }),
        );
      } catch {
        /* The destination still works without the menu. */
      }
      event.preventDefault();
      scope.location.assign(link.href);
    });
  }
  return { consume, bindLinks, clearPending };
}
