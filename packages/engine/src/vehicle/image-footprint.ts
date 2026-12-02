import type { VehiclePreset } from './presets';

/** One uniform scale anchored to body width; mirrors never squeeze the bodywork. */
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
  const widthM =
    (preset.geometry.widthM * (preset.image?.scale ?? 1)) / (preset.image?.bodyWidthRatio ?? 1);
  return { source, lengthM: (widthM * source.width) / source.height, widthM };
}

/** Pure pixel analysis shared by imports and the offline vehicle audit. The upper
 * middle width ignores narrow noses and isolated mirror projections. */
export function vehicleSpriteMetrics(width: number, height: number, rgba: Uint8ClampedArray) {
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
  const cropWidth = right - left + 1,
    cropHeight = bottom - top + 1;
  const spans: number[] = [];
  for (let x = Math.round(left + cropWidth * 0.15); x < left + cropWidth * 0.85; x++) {
    let first = height,
      last = -1;
    for (let y = top; y <= bottom; y++) {
      if (rgba[(y * width + x) * 4 + 3] < 160) continue;
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
    if (last >= first) spans.push(last - first + 1);
  }
  spans.sort((a, b) => a - b);
  const bodySpan = spans[Math.floor(spans.length * 0.65)] ?? cropHeight;
  return {
    crop: {
      x: left / width,
      y: top / height,
      width: cropWidth / width,
      height: cropHeight / height,
    },
    bodyWidthRatio: bodySpan / cropHeight,
  };
}

/** Keep the chosen body width on upload and let the sprite determine its length.
 * Mounts retain their relative longitudinal positions until adjusted in the editor. */
export function vehicleFromSpriteAlpha(
  preset: VehiclePreset,
  src: string,
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
): VehiclePreset {
  const metrics = vehicleSpriteMetrics(width, height, rgba);
  const next = structuredClone(preset),
    g = next.geometry;
  next.image = { src, ...metrics };
  const lengthM = vehicleImageFootprint(next, width, height).lengthM;
  if (lengthM < 1) throw Error('The vehicle cutout is too short for its width.');
  const sx = lengthM / g.lengthM;
  g.lengthM = lengthM;
  g.wheelbaseM *= sx;
  if (g.frontAxleXM !== undefined) g.frontAxleXM *= sx;
  if (g.rearAxleXM !== undefined) g.rearAxleXM *= sx;
  next.roofRocket.xM *= sx;
  if (next.machineGuns?.xM !== undefined) next.machineGuns.xM *= sx;
  if (next.lights) for (const lamp of Object.values(next.lights)) lamp.xM *= sx;
  if (next.exhaust.outlets) for (const outlet of next.exhaust.outlets) outlet.xM *= sx;
  return next;
}
