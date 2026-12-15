import { test } from "node:test";
import assert from "node:assert/strict";
import { createNavigationContext } from "../scripts/navigation-context.js";

const destination = "https://example.test/demos/tim/coins/";
function fixture() {
  const storage = new Map(),
    listeners = {};
  const scope = {
    location: {
      href: destination,
      assign(href) {
        this.href = href;
      },
    },
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    history: {
      state: { unrelated: 42 },
      replaceState(state) {
        this.state = state;
      },
    },
  };
  const context = createNavigationContext({
    id: "tim",
    destinations: [destination],
    scope,
    now: () => 1000,
  });
  const root = {
    addEventListener(type, handler) {
      listeners[type] = handler;
    },
  };
  context.bindLinks(root, "a");
  const click = (href = destination, extra = {}) =>
    listeners.click({
      button: 0,
      target: {
        closest: () => ({ href, target: "", hasAttribute: () => false }),
      },
      preventDefault() {},
      ...extra,
    });
  return { context, scope, storage, click };
}
test("direct URLs do not activate navigation", () => {
  const { context } = fixture();
  assert.equal(context.consume(), false);
});
test("handoff is consumed once and refresh retains only this history entry", () => {
  const { context, scope, storage, click } = fixture();
  click();
  assert.equal(storage.size, 1);
  assert.equal(context.consume(), true);
  assert.equal(storage.size, 0);
  assert.equal(scope.history.state.unrelated, 42);
  assert.equal(context.consume(), true);
  scope.history.state = null;
  assert.equal(context.consume(), false);
});
test("wrong destination and expired or malformed handoffs are discarded", () => {
  for (const payload of [
    "invalid JSON",
    JSON.stringify({ version: 1, destination, created: -30001 }),
    JSON.stringify({
      version: 1,
      destination: destination + "other/",
      created: 1000,
    }),
    JSON.stringify({ version: 1, destination, created: 2000 }),
  ]) {
    const { context, storage } = fixture();
    storage.set("platform-navigation:pending:tim", payload);
    assert.equal(context.consume(), false);
    assert.equal(storage.size, 0);
  }
});
test("unrecognized destinations, modified clicks and other course contexts cannot enable the menu", () => {
  const { context, scope, storage, click } = fixture();
  click(destination, { ctrlKey: true });
  click("https://example.test/demos/tds/fourier/");
  assert.equal(storage.size, 0);
  scope.history.state = {
    platformNavigation: { tds: { version: 1, destination } },
  };
  assert.equal(context.consume(), false);
});
test("unavailable session storage leaves the platform usable without navigation", () => {
  const { context, scope, click } = fixture();
  scope.sessionStorage.setItem = () => {
    throw Error("disabled");
  };
  scope.sessionStorage.getItem = () => {
    throw Error("disabled");
  };
  assert.doesNotThrow(() => click());
  assert.equal(context.consume(), false);
});
