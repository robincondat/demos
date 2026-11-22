import { test } from "node:test";
import assert from "node:assert/strict";
import { inputDefinition } from "../scripts/definitions.js";
import { intersections } from "../scripts/reading-tools.js";

const standard = name => ({
  equationTree: { kind: "function", name, args: [{ kind: "symbol", name: "t" }] },
  equationLatex: "",
});

test("Seules les entrées unitaires non périodiques utilisent les réponses continues exactes", () => {
  assert.equal(inputDefinition(standard("dirac")).kind, "impulse");
  for (const name of ["step", "echelon", "u"])
    assert.equal(inputDefinition(standard(name)).kind, "step");
  assert.equal(inputDefinition({ ...standard("dirac"), periodic: { enabled: true } }).kind, "custom");
  const delayed = standard("dirac");
  delayed.equationTree.args = [{ kind: "operator", op: "-" }];
  assert.equal(inputDefinition(delayed).kind, "custom");
});

test("Les curseurs interpolent les croisements multiples sans doubler un sommet", () => {
  const series = { x: [0, 1, 2], y: [0, 2, 0] };
  assert.deepEqual(intersections(series, "output", 1), [{ x: 0.5, y: 1 }, { x: 1.5, y: 1 }]);
  assert.deepEqual(intersections(series, "output", 2), [{ x: 1, y: 2 }]);
  assert.deepEqual(intersections(series, "time", 0.5), [{ x: 0.5, y: 1 }]);
  assert.deepEqual(intersections(series, "output", 3), []);
});
