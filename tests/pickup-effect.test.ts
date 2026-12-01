import { test, expect } from 'vitest';
import { VehiclePickupEffect } from '../packages/engine/src/vehicle/pickup-effect';

test.each([
  ['#ff6b19', [255, 107, 25]],
  ['#5F2A89', [95, 42, 137]],
  ['#91b73d', [145, 183, 61]],
  ['#01a2f3', [1, 162, 243]],
  ['#eeccaa', [238, 204, 170]],
  ['#000000', [0, 0, 0]],
  ['#ffffff', [255, 255, 255]],
] as const)('pickup pulses preserve arbitrary supplied hex color %s', (color, channels) => {
  const effect = new VehiclePickupEffect();
  effect.trigger({ color, angle: 0, velocity: 22 });
  expect(effect.active[0].color.map((channel) => Math.round(channel * 255))).toEqual(channels);
});

test('each pickup gets a stable new distortion pattern that survives checkpoint restoration', () => {
  const variations = [0.13, 0.77];
  let calls = 0;
  const effect = new VehiclePickupEffect(() => variations[calls++]);
  const input = { color: '#ff6b19', angle: 0.6, velocity: 24 };
  effect.trigger(input);
  const first = effect.active[0].variation;
  effect.step(0.08);
  expect(effect.active[0].variation).toBe(first);
  effect.trigger(input);
  expect(effect.active[1].variation).not.toBe(first);
  expect(effect.active[1].color).toEqual(effect.active[0].color);
  expect(effect.active[1].angle).toBe(effect.active[0].angle);
  const checkpoint = effect.captureState();
  effect.reset();
  effect.restoreState(checkpoint);
  expect(effect.captureState()).toEqual(checkpoint);
  expect(calls).toBe(2);
});

test('pickup optical pulses keep their local direction, bound overlap and restore their clock', () => {
  const effect = new VehiclePickupEffect();
  effect.trigger({ color: '#349dff', angle: Math.PI / 2, velocity: 0 });
  const slowDuration = effect.active[0].duration;
  effect.step(0.1);
  effect.trigger({ color: [255, 0, 128], angle: -Math.PI / 4, velocity: 32 });
  expect(effect.active[1].duration).toBeLessThan(slowDuration);
  expect(effect.active[1].color).toEqual([1, 0, 128 / 255]);
  const saved = effect.captureState();
  effect.step(0.1);
  expect(saved[0].age).toBe(0.1);
  effect.restoreState(saved);
  expect(effect.active[0].age).toBe(0.1);
  expect(effect.active[0].angle).toBe(Math.PI / 2);
  expect(effect.active[1].angle).toBe(-Math.PI / 4);
  for (let i = 0; i < 20; i++) effect.trigger({ color: '#ffffff', angle: i, velocity: 100000 });
  expect(effect.active).toHaveLength(3);
  expect(
    effect.active.every((pulse) => Math.abs(pulse.duration - 0.28) < 1e-9 && pulse.strength === 1),
  ).toBe(true);
  effect.step(1);
  expect(effect.active).toHaveLength(0);
  effect.trigger({ color: '#000000', angle: 0, velocity: -32 });
  effect.step(NaN);
  effect.step(-10);
  expect(effect.active[0].age).toBe(0);
  effect.reset();
  expect(effect.active).toHaveLength(0);
  expect(() => effect.trigger({ color: '#ffffff', angle: NaN, velocity: 1 })).toThrow();
  expect(() => effect.trigger({ color: '#ffffff', angle: 0, velocity: Infinity })).toThrow();
  expect(() => effect.trigger({ color: '#abc', angle: 0, velocity: 0 })).toThrow();
});

test('pickup radial origins and relative speed remain independent values and are copied into checkpoints', () => {
  const effect = new VehiclePickupEffect(() => 0.4);
  const origin = { x: -0.37, y: 0.21 };
  effect.trigger({ color: '#239a7f', origin, angle: -0.73, velocity: 75 });
  origin.x = 0.5;
  expect(effect.active[0]).toMatchObject({
    origin: { x: -0.37, y: 0.21 },
    velocity: 75,
    strength: 1,
  });
  const saved = effect.captureState();
  saved[0].origin!.y = -0.4;
  expect(effect.active[0].origin!.y).toBe(0.21);
  effect.restoreState(saved);
  saved[0].origin!.y = 0.4;
  expect(effect.active[0].origin!.y).toBe(-0.4);
  for (const point of [
    { x: 0.51, y: 0 },
    { x: 0, y: -0.51 },
    { x: NaN, y: 0 },
  ])
    expect(() =>
      effect.trigger({ color: '#239a7f', origin: point, angle: 0, velocity: 5 }),
    ).toThrow();
});
