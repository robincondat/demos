import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile(
  new URL("../scripts/compute.js", import.meta.url),
  "utf8",
);
const {
  histogramHS,
  ratioHistogram,
  backproject,
  normalizeFiltered,
  thresholdMask,
  cropImage,
  histogramImage,
} = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
test("H/S counts include S=255, ignore V, and do not overflow uint16", () => {
  const hsv = new Uint8Array(70000 * 3);
  for (let i = 0; i < hsv.length; i += 3) {
    hsv[i] = 179;
    hsv[i + 1] = 255;
    hsv[i + 2] = i % 256;
  }
  const histogram = histogramHS(hsv);
  assert.equal(histogram[179 * 256 + 255], 70000);
  assert.equal(
    histogram.reduce((a, b) => a + b),
    70000,
  );
});
test("histogram display preserves raw values with H horizontal and S increasing upward", () => {
  const values = new Float64Array(180 * 256);
  values[0] = 29314;
  values[255] = 3956;
  values[179 * 256 + 255] = 0.125;
  const display = histogramImage(values);
  assert.equal(display.width, 180);
  assert.equal(display.height, 256);
  assert.equal(display.data[255 * 180], 29314);
  assert.equal(display.data[0], 3956);
  assert.equal(display.data[179], 0.125);
  assert.equal(values[0], 29314);
});
test("M/I is zero at absent source colors and lookup clips at 1", () => {
  const I = histogramHS(new Uint8Array([0, 0, 20, 0, 0, 80, 10, 255, 40]));
  const M = histogramHS(
    new Uint8Array([0, 0, 20, 10, 255, 40, 10, 255, 40, 50, 20, 10]),
  );
  const R = ratioHistogram(M, I);
  assert.equal(R[0], 0.5);
  assert.equal(R[10 * 256 + 255], 1);
  assert.equal(R[50 * 256 + 20], 0);
  assert.deepEqual(
    [...backproject(new Uint8Array([0, 0, 255, 10, 255, 255]), R)],
    [0.5, 1],
  );
});
test("normalization truncates, zero response stays zero, threshold is strict", () => {
  assert.deepEqual([...normalizeFiltered([0, 1, 2])], [0, 127, 255]);
  assert.deepEqual([...normalizeFiltered([0, 0])], [0, 0]);
  assert.deepEqual([...thresholdMask([49, 50, 51], 50)], [0, 0, 255]);
});
test("ROI uses Python row/column slicing and rejects out-of-bounds zones", () => {
  const image = {
    width: 3,
    height: 2,
    data: Uint8Array.from({ length: 18 }, (_, i) => i),
  };
  assert.deepEqual(
    [...cropImage(image, { x: 1, y: 1, width: 2, height: 1 }).data],
    [12, 13, 14, 15, 16, 17],
  );
  assert.throws(() => cropImage(image, { x: 2, y: 1, width: 2, height: 1 }));
});
