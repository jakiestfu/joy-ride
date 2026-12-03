import { expect, test, vi } from 'vitest';
import { VehiclePainter } from '../packages/engine/src/rendering/vehicle/vehicle-painter';
import { vehiclePresets } from '../packages/engine/src/vehicle/presets';
import { Simulation } from '../packages/engine/src/vehicle/simulation';

test('vehicle artwork waits for loading and decoding, supports cancellation, and never draws a substitute', async () => {
  const images = [];
  class PendingImage extends EventTarget {
    complete = false;
    naturalWidth = 0;
    constructor() {
      super();
      images.push(this);
    }
  }
  vi.stubGlobal('Image', PendingImage);
  const painter = new VehiclePainter({});
  const sim = new Simulation();
  sim.setMode('car');
  sim.setPreset(vehiclePresets.porsche911997);
  const noPaint = new Proxy(
    {},
    {
      get: () => {
        throw new Error('Pending artwork must not paint');
      },
    },
  );
  expect(painter.imageLoadState(sim.car.preset)).toBe('loading');
  painter.car(noPaint, sim.body, sim, null, 0);
  painter.carGround(noPaint, sim, null, 1, true);

  const abort = new AbortController();
  const canceled = painter.loadImage(sim.car.preset, abort.signal);
  abort.abort();
  await expect(canceled).rejects.toThrow();

  let finishDecode;
  const decoded = new Promise((resolve) => {
    finishDecode = resolve;
  });
  images[0].decode = () => decoded;
  const loaded = painter.loadImage(sim.car.preset, new AbortController().signal);
  let finished = false;
  void loaded.then(() => {
    finished = true;
  });
  images[0].complete = true;
  images[0].naturalWidth = 400;
  images[0].dispatchEvent(new Event('load'));
  await Promise.resolve();
  expect(finished).toBe(false);
  finishDecode();
  await loaded;
  expect(finished).toBe(true);
  expect(images).toHaveLength(1);

  const failure = { ...sim.car.preset, image: { ...sim.car.preset.image, src: '/missing.webp' } };
  const failed = painter.loadImage(failure, new AbortController().signal);
  images[1].complete = true;
  images[1].dispatchEvent(new Event('error'));
  await expect(failed).rejects.toThrow('Could not load vehicle image');
  sim.setPreset(failure);
  painter.car(noPaint, sim.body, sim, null, 0);
  painter.carGround(noPaint, sim, null, 1, true);
  expect(painter.imageLoadState(failure)).toBe('failed');
  const noImage = { ...failure, image: undefined };
  await expect(painter.loadImage(noImage, new AbortController().signal)).rejects.toThrow(
    'has no image',
  );
  sim.setPreset(noImage);
  painter.car(noPaint, sim.body, sim, null, 0);
  painter.carGround(noPaint, sim, null, 1, true);
  painter.dispose();
});
