import { expect, test, vi } from 'vitest';
import {
  VehicleMasks,
  maskDocumentBounds,
  maskOverlapsRect,
} from '../packages/engine/src/physics/vehicle/vehicle-mask';
import { vehiclePresets } from '../packages/engine/src/vehicle/presets';

const preset = vehiclePresets.porsche911997;
const shape = {
  center: { x: 380, y: 280 },
  forward: { x: 1, y: 0 },
  side: { x: 0, y: 1 },
  halfLength: 70,
  halfWidth: 32,
};

function rasterHarness({ empty = false, decode = Promise.resolve() } = {}) {
  const images: PendingImage[] = [];
  class PendingImage {
    naturalWidth = 400;
    naturalHeight = 180;
    onload: (() => void | Promise<void>) | null = null;
    decode = vi.fn(() => decode);
    constructor() {
      images.push(this);
    }
  }
  const context = {
    drawImage: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, width: number, height: number) => {
      const data = new Uint8ClampedArray(width * height * 4);
      if (!empty) for (let i = 3; i < data.length; i += 4) data[i] = 255;
      return { data };
    }),
  };
  vi.stubGlobal('Image', PendingImage);
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
  return { masks: new VehicleMasks(), images, context };
}

function expectClickable(mask: ReturnType<VehicleMasks['forPreset']>) {
  const bounds = maskDocumentBounds(mask.alpha, shape);
  expect(bounds.width).toBeGreaterThan(0);
  expect(bounds.height).toBeGreaterThan(0);
  expect(maskOverlapsRect(mask.alpha, shape, { x: 378, y: 278, width: 4, height: 4 })).toBe(true);
}

test('vehicle hit masks wait for decode and keep geometry usable while decoding is slow', async () => {
  const decoded = Promise.withResolvers<void>();
  const { masks, images, context } = rasterHarness({ decode: decoded.promise });
  expectClickable(masks.forPreset(preset));
  const loaded = images[0].onload!();
  expect(images[0].decode).toHaveBeenCalledOnce();
  expect(context.drawImage).not.toHaveBeenCalled();
  expectClickable(masks.forPreset(preset));
  expect(images).toHaveLength(1);
  decoded.resolve();
  await loaded;
  expect(context.drawImage).toHaveBeenCalledOnce();
  const raster = masks.forPreset(preset);
  expect(raster.alpha.columns).toBe(128);
  expectClickable(raster);
  expect(masks.forPreset(preset)).toBe(raster);
});

test('an empty alpha readback cannot permanently erase the vehicle click and collision target', async () => {
  const { masks, images } = rasterHarness({ empty: true });
  masks.forPreset(preset);
  await images[0].onload!();
  const fallback = masks.forPreset(preset);
  expectClickable(fallback);
  expect(fallback.lengthM).toBe(preset.geometry.lengthM);
  expect(masks.forPreset(preset)).toBe(fallback);
  expect(images).toHaveLength(1);
});

test('a failed alpha decode retains the existing geometry fallback', async () => {
  const decoded = Promise.withResolvers<void>();
  const { masks, images, context } = rasterHarness({ decode: decoded.promise });
  masks.forPreset(preset);
  const loaded = images[0].onload!();
  decoded.reject(new Error('Decode failed'));
  // The loader owns the decode rejection, just as it owns CORS/readback errors.
  await loaded;
  expect(context.drawImage).not.toHaveBeenCalled();
  expectClickable(masks.forPreset(preset));
});
