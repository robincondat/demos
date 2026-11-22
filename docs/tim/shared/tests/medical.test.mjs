import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readNifti } from "../compute/nifti.js";
import { windowCT } from "../compute/medical.js";

function fixture() {
  const buffer = new ArrayBuffer(360),
    h = new DataView(buffer);
  h.setInt32(0, 348, true);
  h.setInt16(40, 2, true);
  h.setInt16(42, 2, true);
  h.setInt16(44, 2, true);
  h.setInt16(70, 4, true);
  h.setInt16(72, 16, true);
  h.setFloat32(108, 352, true);
  h.setFloat32(112, 2, true);
  h.setFloat32(116, -1000, true);
  h.setFloat32(80, 0.5, true);
  h.setFloat32(84, 0.75, true);
  new Uint8Array(buffer).set([110, 43, 49, 0], 344);
  new Uint8Array(buffer)[123] = 2;
  [0, 100, 200, 300].forEach((v, i) => h.setInt16(352 + 2 * i, v, true));
  return buffer;
}
test("NIfTI retains calibrated intensities, TP orientation, spacing, and gzip support", async () => {
  const image = await readNifti(fixture());
  assert.deepEqual([...image.data], [-600, -400, -1000, -800]);
  assert.deepEqual(image.spacing, [0.5, 0.75]);
  const gzip = gzipSync(new Uint8Array(fixture()));
  assert.deepEqual(
    [
      ...(await readNifti(gzip.buffer.slice(gzip.byteOffset, gzip.byteOffset + gzip.byteLength)))
        .data,
    ],
    [-600, -400, -1000, -800],
  );
  const truncated = fixture().slice(0, 355);
  await assert.rejects(readNifti(truncated), /manquantes/);
  const volume = fixture();
  const header = new DataView(volume);
  header.setInt16(40, 3, true);
  header.setInt16(46, 2, true);
  await assert.rejects(readNifti(volume), /volumes/);
});
test("CT windowing clips and floors to uint8 without changing physical intensities", () => {
  const image = {
    width: 5,
    height: 1,
    channels: 1,
    data: new Float64Array([-1200, -1000, -650, -300, 0]),
  };
  assert.deepEqual([...windowCT(image, -650, 700).data], [0, 0, 127, 255, 255]);
  assert.equal(image.data[0], -1200);
  assert.throws(() => windowCT(image, 0, 0), /positive/);
});
