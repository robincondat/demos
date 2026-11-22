import { test } from "node:test";
import assert from "node:assert/strict";
import { configurations, correctorPresets } from "../scripts/correctors.js";

test("Correction is absent until defined, and visibility can compare either or both configurations", () => {
  const base = { analysis: { stable: true }, response: null };
  assert.deepEqual(
    configurations(base).map((c) => c.key),
    ["original"],
  );
  assert.equal(configurations(base, { without: false, withCorrection: true }).length, 0);
  const result = { ...base, corrected: { analysis: { stable: false }, response: null } };
  assert.deepEqual(
    configurations(result, { without: true, withCorrection: true }).map((c) => c.key),
    ["original", "corrected"],
  );
  assert.equal(
    configurations(result, { without: false, withCorrection: true })[0].analysis.stable,
    false,
  );
  assert.equal(configurations(result, { without: false, withCorrection: false }).length, 0);
  assert.equal(correctorPresets.length, 5);
});
