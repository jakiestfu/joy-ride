import { test, expect, vi } from 'vitest';
import { applyVehicleWallImpact } from '../packages/engine/src/physics/vehicle/vehicle-wall-impact.ts';

test('wall response ignores low-speed contact and applies the same local hit to vehicle and object', () => {
  const takeImpact = vi.fn();
  const hit = vi.fn();
  const damageObject = vi.fn();
  const sim = { car: { takeImpact } };
  const damage = { hit };
  const shape = {
    center: { x: 100, y: 100 },
    forward: { x: 0, y: 1 },
    side: { x: -1, y: 0 },
    halfLength: 30,
    halfWidth: 15,
  };
  const impact = {
    point: { x: 90, y: 120 },
    normal: { x: 1, y: 0 },
    speedMps: 0.8,
    pixelsPerMeter: 20,
  };
  expect(applyVehicleWallImpact(sim, damage, shape, impact, damageObject)).toBe(false);
  expect(takeImpact).not.toHaveBeenCalled();
  expect(hit).not.toHaveBeenCalled();
  expect(damageObject).not.toHaveBeenCalled();

  impact.speedMps = Number.NaN;
  expect(applyVehicleWallImpact(sim, damage, shape, impact, damageObject)).toBe(false);
  expect(takeImpact).not.toHaveBeenCalled();

  impact.speedMps = 4;
  expect(applyVehicleWallImpact(sim, damage, shape, impact, damageObject)).toBe(true);
  expect(takeImpact).toHaveBeenCalledWith(4, { x: 1, y: 0.5 });
  expect(hit).toHaveBeenCalledWith(impact.point, impact.normal, shape, 4, 20);
  expect(damageObject).toHaveBeenCalledOnce();
});
