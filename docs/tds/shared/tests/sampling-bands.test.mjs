import { test } from "node:test";
import assert from "node:assert/strict";
import { samplingBands } from "../../numerisation/scripts/sampling-bands.js";

test("Sampling highlights the retained band before reduction and added bands after extension", () => {
  const reduction = samplingBands(2048, 16);
  assert.deepEqual(reduction.domain, [-1024, 1024]);
  assert.deepEqual(
    reduction.regions.map((r) => [r.start, r.end]),
    [[-8, 8]],
  );
  assert.equal(reduction.kind, "reduced");
  assert.equal(reduction.side, "before");
  assert.equal(reduction.label, "Bande conservée");
  const extension = samplingBands(16, 2048);
  assert.deepEqual(
    extension.guides.map((g) => g.value),
    [-8, 8],
  );
  assert.equal(extension.kind, "extended");
  assert.equal(extension.side, "after");
  assert.deepEqual(
    extension.regions.map((r) => [r.start, r.end]),
    [
      [-1024, -8],
      [8, 1024],
    ],
  );
  assert.equal(samplingBands(32, 32), null);
});
