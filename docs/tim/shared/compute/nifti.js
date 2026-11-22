// NIfTI-1 monofichier, coupes 2D : conserve les intensités physiques et le pas spatial.
export async function readNifti(buffer) {
  let bytes = new Uint8Array(buffer);
  if (bytes[0] === 31 && bytes[1] === 139) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  if (bytes.length < 352) throw Error("Fichier NIfTI incomplet.");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = header.getInt32(0, true) === 348;
  if (header.getInt32(0, little) !== 348 || String.fromCharCode(...bytes.slice(344, 347)) !== "n+1")
    throw Error("Seuls les fichiers NIfTI-1 monofichiers (.nii ou .nii.gz) sont acceptés.");
  const dimensions = header.getInt16(40, little);
  const width = header.getInt16(42, little),
    height = header.getInt16(44, little);
  if (dimensions < 2 || dimensions > 7 || width < 1 || height < 1)
    throw Error("Dimensions NIfTI invalides.");
  for (let axis = 3; axis <= dimensions; axis++)
    if (header.getInt16(40 + 2 * axis, little) !== 1)
      throw Error(
        "Cette V1 accepte des coupes 2D, pas des volumes. Chargez les fichiers de coupes du TP.",
      );
  const types = {
    2: [1, "getUint8"],
    4: [2, "getInt16"],
    8: [4, "getInt32"],
    16: [4, "getFloat32"],
    64: [8, "getFloat64"],
    256: [1, "getInt8"],
    512: [2, "getUint16"],
    768: [4, "getUint32"],
  };
  const type = types[header.getInt16(70, little)];
  if (!type) throw Error("Type de pixels NIfTI non pris en charge.");
  const offset = header.getFloat32(108, little);
  if (!Number.isInteger(offset) || offset < 352 || offset + width * height * type[0] > bytes.length)
    throw Error("Données NIfTI manquantes ou décalage invalide.");
  let slope = header.getFloat32(112, little),
    intercept = header.getFloat32(116, little);
  if (!Number.isFinite(slope) || slope === 0) {
    slope = 1;
    intercept = 0;
  }
  if (!Number.isFinite(intercept)) throw Error("Échelle d’intensités NIfTI invalide.");
  const data = new Float64Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      // Même orientation de présentation que np.flip(get_fdata(), axis=1).T dans le TP.
      const value = header[type[1]](offset + ((height - 1 - y) * width + x) * type[0], little);
      if (!Number.isFinite(value)) throw Error("La coupe contient des intensités non finies.");
      data[y * width + x] = value * slope + intercept;
    }
  const unit = bytes[123] & 7,
    factor = { 1: 1000, 2: 1, 3: 0.001 }[unit];
  const sx = Math.abs(header.getFloat32(80, little)),
    sy = Math.abs(header.getFloat32(84, little));
  const spacing =
    factor && sx > 0 && sy > 0 && Number.isFinite(sx * sy) ? [sx * factor, sy * factor] : null;
  return {
    width,
    height,
    channels: 1,
    data,
    colorSpace: "gray",
    range: null,
    spacing,
    rawSpacing: sx > 0 && sy > 0 && Number.isFinite(sx * sy) ? [sx, sy] : null,
    spatialUnit: unit,
  };
}
