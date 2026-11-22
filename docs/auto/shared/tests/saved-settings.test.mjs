import { test } from "node:test";
import assert from "node:assert/strict";
import { captureSetting } from "../scripts/saved-settings.js";

test("Saved settings freeze H and C parameters without capturing input or loop", () => {
  const state = {
    expression: "K/(s+1)",
    parameters: { K: 2 },
    corrector: { expression: "Kc", parameters: { Kc: 3 } },
    loop: "closed",
    input: { expression: "t" },
  };
  const saved = captureSetting(state, true);
  state.parameters.K = 9;
  state.corrector.parameters.Kc = 8;
  assert.equal(saved.system.parameters.K, 2);
  assert.equal(saved.corrector.parameters.Kc, 3);
  assert.equal(saved.loop, undefined);
  assert.equal(saved.input, undefined);
  assert.equal(captureSetting(state, false).corrector, null);
  assert.throws(() => captureSetting({ expression: "", parameters: {} }, false));
  assert.throws(() => captureSetting({ expression: "K", parameters: { K: null } }, false));
});
