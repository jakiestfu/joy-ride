import { test } from 'vitest';
import assert from 'node:assert/strict';
import { vehiclePresets } from '../packages/engine/src/vehicle/presets.ts';
import { vehicleExhaustMounts } from '../packages/engine/src/vehicle/exhaust-mounts.ts';
import { parseVehiclePreset } from '../packages/engine/src/vehicle/catalog.ts';
import { VehiclePainter } from '../packages/engine/src/rendering/vehicle/vehicle-painter.ts';
import { vehiclePreviewPoints } from '../packages/ui/src/components/vehicle-preview/vehicle-preview-points.ts';

test('explicit asymmetric exhaust positions survive JSON and reach the production renderer unchanged', () => {
  const car = structuredClone(vehiclePresets.porsche911997);
  car.exhaust = {
    layout: 'left-right',
    outlets: [
      { xM: -car.geometry.lengthM / 2 + 0.14, yM: -0.52 },
      { xM: -0.4, yM: 0.81 },
    ],
  };
  const restored = parseVehiclePreset(JSON.parse(JSON.stringify(car)));
  assert.deepEqual(vehicleExhaustMounts(restored), car.exhaust.outlets);
  const simulation = { car: { preset: restored } };
  assert.deepEqual(VehiclePainter.prototype.exhaustOutlets.call({}, simulation), [
    { x: car.exhaust.outlets[0].xM, y: -0.52 },
    { x: -0.4, y: 0.81 },
  ]);
  const detached = vehicleExhaustMounts(restored);
  detached[0].yM = 99;
  assert.equal(restored.exhaust.outlets[0].yM, -0.52, 'editor markers cannot mutate the preset');
});

test('legacy layouts remain valid while an explicit empty list hides every outlet', () => {
  const car = structuredClone(vehiclePresets.porsche911997);
  for (const [layout, signs] of [
    ['left', [-1]],
    ['right', [1]],
    ['center', [0]],
    ['left-right', [-1, 1]],
  ]) {
    car.exhaust = { layout };
    const outlets = vehicleExhaustMounts(parseVehiclePreset(car));
    assert.deepEqual(
      outlets.map(({ yM }) => Math.sign(yM)),
      signs,
    );
    assert.ok(outlets.every(({ xM }) => xM < 0));
  }
  car.exhaust.outlets = [];
  assert.deepEqual(vehicleExhaustMounts(parseVehiclePreset(car)), []);
  assert.deepEqual(VehiclePainter.prototype.exhaustOutlets.call({}, { car: { preset: car } }), []);
});

test('exhaust point overlays select one outlet without mirroring or moving other authoring markers', () => {
  const car = structuredClone(vehiclePresets.porsche911997);
  car.exhaust.outlets = [
    { xM: -1.9, yM: -0.5 },
    { xM: -1.8, yM: 0.6 },
  ];
  assert.deepEqual(vehiclePreviewPoints(car, 'exhaust', 1), [
    { x: -1.9, y: -0.5, selected: false },
    { x: -1.8, y: 0.6, selected: true },
  ]);
  const front = vehiclePreviewPoints(car, 'front');
  assert.equal(front.length, 2);
  assert.equal(front[0].x, car.geometry.frontAxleXM ?? car.geometry.wheelbaseM / 2);
  assert.equal(front[0].y, -front[1].y);
  assert.equal(vehiclePreviewPoints(car, 'roof').length, 1);
  assert.equal(vehiclePreviewPoints(car, 'headlights').length, 2);
});

test('invalid exhaust arrays and off-vehicle points are rejected before reaching canvas', () => {
  for (const outlets of [
    null,
    {},
    [{ xM: NaN, yM: 0 }],
    [{ xM: -999, yM: 0 }],
    [{ xM: 0, yM: 999 }],
    [null],
    Array.from({ length: 9 }, () => ({ xM: -1, yM: 0 })),
  ]) {
    const car = structuredClone(vehiclePresets.porsche911997);
    car.exhaust.outlets = outlets;
    assert.throws(() => parseVehiclePreset(car), /exhaust/);
  }
});

test('sprite body-width fractions must be finite, positive fractions of the source crop', () => {
  for (const bodyWidthRatio of [0, -0.1, 1.1, NaN, Infinity, '0.9', null]) {
    const car = structuredClone(vehiclePresets.porsche911997);
    car.image.bodyWidthRatio = bodyWidthRatio;
    assert.throws(() => parseVehiclePreset(car), /tuning/);
  }
  const car = structuredClone(vehiclePresets.porsche911997);
  car.image.bodyWidthRatio = 0.82;
  assert.equal(parseVehiclePreset(car).image.bodyWidthRatio, 0.82);
});
