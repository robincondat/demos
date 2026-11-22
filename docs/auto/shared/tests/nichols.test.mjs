import { test } from "node:test";
import assert from "node:assert/strict";
import { nicholsGrid } from "../scripts/nichols-grid.js";

test("Nichols iso-gain contours map to their stated closed-loop magnitude", () => {
  for (const line of nicholsGrid().filter(line => line.labelText.endsWith("dB"))) {
    const expected = parseFloat(line.labelText);
    for (let i = 0; i < line.x.length; i += 31) {
      const magnitude = 10 ** (line.y[i] / 20), angle = line.x[i] * Math.PI / 180;
      const denominator = Math.hypot(1 + magnitude * Math.cos(angle), magnitude * Math.sin(angle));
      const actual = 20 * Math.log10(magnitude / denominator);
      assert.ok(Math.abs(actual - expected) < 1e-8);
    }
  }
});
