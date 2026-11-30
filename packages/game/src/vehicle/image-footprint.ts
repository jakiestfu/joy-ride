import type { VehiclePreset } from './presets';

/** The exact source crop and painted size shared by the renderer and collision mask. */
export function vehicleImageFootprint(
  preset: VehiclePreset,
  imageWidth: number,
  imageHeight: number,
) {
  const crop = preset.image?.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const source = {
    x: crop.x * imageWidth,
    y: crop.y * imageHeight,
    width: crop.width * imageWidth,
    height: crop.height * imageHeight,
  };
  const ratio = source.width / source.height;
  const geometry = preset.geometry;
  const footprintRatio = geometry.lengthM / geometry.widthM;
  const scale = preset.image?.scale ?? 1;
  return {
    source,
    lengthM: (ratio > footprintRatio ? geometry.lengthM : geometry.widthM * ratio) * scale,
    widthM: (ratio > footprintRatio ? geometry.lengthM / ratio : geometry.widthM) * scale,
  };
}

/** Uploads share a 1200 × 600 artboard at 240 pixels/metre. Transparent pixels
 * do not become bodywork; mount positions retain their proportions on replacement. */
export function vehicleFromSpriteAlpha(
  preset: VehiclePreset,
  src: string,
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
): VehiclePreset {
  if (width < 1 || height < 1 || rgba.length !== width * height * 4)
    throw Error('Invalid vehicle image pixels.');
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < 48) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  if (right < left) throw Error('This image is empty. Upload a visible vehicle cutout.');
  const lengthM = (right - left + 1) / 240;
  const widthM = (bottom - top + 1) / 240;
  if (lengthM < 1 || widthM < 0.5)
    throw Error('The vehicle is too small. Use a larger cutout on a 1200 × 600 artboard.');
  const next = structuredClone(preset),
    g = next.geometry;
  const sx = lengthM / g.lengthM,
    sy = widthM / g.widthM;
  g.lengthM = lengthM;
  g.widthM = widthM;
  g.wheelbaseM *= sx;
  g.trackWidthM *= sy;
  if (g.frontAxleXM !== undefined) g.frontAxleXM *= sx;
  if (g.rearAxleXM !== undefined) g.rearAxleXM *= sx;
  if (g.frontTrackWidthM !== undefined) g.frontTrackWidthM *= sy;
  if (g.rearTrackWidthM !== undefined) g.rearTrackWidthM *= sy;
  g.tireLengthM *= sx;
  g.tireWidthM *= sy;
  next.roofRocket.xM *= sx;
  next.roofRocket.yM *= sy;
  next.roofRocket.sizeM *= Math.min(sx, sy);
  if (next.machineGuns?.xM !== undefined) next.machineGuns.xM *= sx;
  if (next.lights)
    for (const lamp of Object.values(next.lights)) {
      lamp.xM *= sx;
      lamp.yM *= sy;
    }
  next.image = {
    src,
    crop: {
      x: left / width,
      y: top / height,
      width: (right - left + 1) / width,
      height: (bottom - top + 1) / height,
    },
  };
  return next;
}
