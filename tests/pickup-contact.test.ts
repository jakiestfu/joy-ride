import { expect, test } from 'vitest';
import {
  pickupContact,
  type PickupVehicleGeometry,
} from '../packages/engine/src/authoring/interactions/pickup-contact';
import type { StopZoneBox } from '../packages/engine/src/physics/zones/stop-zones';
import type { VehicleMask } from '../packages/engine/src/physics/vehicle/vehicle-mask';

const target = (x = 0, y = 0, half = 0.1): StopZoneBox => ({
  center: { x, y },
  halfX: { x: half, y: 0 },
  halfY: { x: 0, y: half },
});
const vehicle = (overrides: Partial<PickupVehicleGeometry> = {}): PickupVehicleGeometry => ({
  position: { x: 0, y: 0 },
  angle: 0,
  lengthPx: 4,
  widthPx: 2,
  speedMps: 20,
  pixelsPerMeter: 1,
  ...overrides,
});
const expectAngle = (actual: number, expected: number) => {
  expect(Math.cos(actual)).toBeCloseTo(Math.cos(expected), 8);
  expect(Math.sin(actual)).toBeCloseTo(Math.sin(expected), 8);
};

test.each([
  [{ x: -10, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, Math.PI, { x: 0.5, y: 0 }],
  [{ x: 10, y: 0 }, { x: -10, y: 0 }, { x: -20, y: 0 }, 0, { x: -0.5, y: 0 }],
  [{ x: 0, y: 10 }, { x: 0, y: -10 }, { x: 0, y: -20 }, -Math.PI / 2, { x: 0, y: 0.5 }],
] as const)(
  'swept contact uses the actual edge and inward relative trajectory %#',
  (start, end, velocity, angle, origin) => {
    const result = pickupContact(
      vehicle({ position: end, velocityMps: velocity }),
      target(),
      { position: start, angle: 0 },
      1,
    );
    expect(result.inside).toBe(false);
    expect(result.contact).not.toBeNull();
    expect(result.contact!.fraction).toBeGreaterThan(0);
    expect(result.contact!.fraction).toBeLessThan(0.5);
    expect(result.contact!.origin.x).toBeCloseTo(origin.x, 3);
    expect(result.contact!.origin.y).toBeCloseTo(origin.y, 3);
    expectAngle(result.contact!.angle, angle);
    expect(result.contact!.velocity).toBe(20);
  },
);

test('trajectory follows drift velocity in the body frame rather than the pickup centre', () => {
  const heading = 0.7;
  const result = pickupContact(
    vehicle({ angle: heading, velocityMps: { x: 3, y: -4 } }),
    target(0.2, 0.3),
    undefined,
    1 / 120,
  );
  expect(result.inside).toBe(true);
  expectAngle(result.contact!.angle, heading - Math.atan2(4, -3));
  expect(result.contact!.velocity).toBe(5);
});

test('a stationary centre can sweep into a pickup by rotation alone', () => {
  const omega = Math.PI;
  const result = pickupContact(
    vehicle({
      angle: Math.PI / 4,
      widthPx: 1,
      speedMps: 0,
      velocityMps: { x: 0, y: 0 },
      angularVelocity: omega,
    }),
    target(1.85, 0, 0.05),
    { position: { x: 0, y: 0 }, angle: -Math.PI / 4 },
    0.5,
  );
  expect(result.inside).toBe(false);
  const contact = result.contact!;
  expect(contact).not.toBeNull();
  expect(contact.fraction).toBeGreaterThan(0);
  expect(contact.fraction).toBeLessThan(0.5);
  const localX = contact.origin.x * 4,
    localY = contact.origin.y;
  expect(contact.velocity).toBeCloseTo(omega * Math.hypot(localX, localY), 8);
  // In body coordinates, a stationary target moves opposite the rotating contact patch.
  expectAngle(contact.angle, Math.atan2(omega * localX, -omega * localY));
});

test('moving targets are swept and their relative velocity controls the optical impulse', () => {
  const result = pickupContact(
    vehicle({ speedMps: 0, velocityMps: { x: 0, y: 0 } }),
    target(-10, 0),
    {
      position: { x: 0, y: 0 },
      angle: 0,
      target: { x: 10, y: 0 },
    },
    1,
  );
  expect(result.inside).toBe(false);
  expect(result.contact!.origin.x).toBeCloseTo(0.5, 3);
  expect(result.contact!.velocity).toBe(20);
  expectAngle(result.contact!.angle, Math.PI);
});

const insetMask: VehicleMask = {
  lengthM: 4,
  widthM: 4,
  alpha: {
    columns: 4,
    rows: 4,
    solid: new Uint8Array([0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0]),
  },
};

test('transparent sprite bounds do not collect a pickup; the painted silhouette does', () => {
  const car = vehicle({ mask: insetMask });
  expect(pickupContact(car, target(1.6, 0), undefined, 1 / 120).contact).toBeNull();
  expect(pickupContact(car, target(0.8, 0), undefined, 1 / 120).inside).toBe(true);
  const crossing = pickupContact(
    { ...car, position: { x: 10, y: 0 } },
    target(),
    {
      position: { x: -10, y: 0 },
      angle: 0,
    },
    1,
  );
  expect(crossing.contact!.origin.x).toBeCloseTo(0.25, 3);
});

test('world scale does not change normalized origin or physical impact velocity', () => {
  const run = (scale: number) =>
    pickupContact(
      vehicle({
        position: { x: 10 * scale, y: 0 },
        pixelsPerMeter: scale,
        mask: insetMask,
        velocityMps: { x: 20, y: 0 },
      }),
      target(0, 0, 0.1 * scale),
      { position: { x: -10 * scale, y: 0 }, angle: 0 },
      1,
    );
  const a = run(10).contact!,
    b = run(50).contact!;
  expect(a.origin.x).toBeCloseTo(b.origin.x, 5);
  expect(a.origin.y).toBeCloseTo(b.origin.y, 5);
  expect(a.velocity).toBe(b.velocity);
  expectAngle(a.angle, b.angle);
});

test('a long high-speed path refines the contact interval rather than skipping the pickup', () => {
  const result = pickupContact(
    vehicle({ position: { x: 10000, y: 0 }, velocityMps: { x: 100, y: 0 } }),
    target(),
    {
      position: { x: -9000, y: 0 },
      angle: 0,
    },
    1 / 120,
  );
  expect(result.inside).toBe(false);
  expect(result.contact).not.toBeNull();
  expect(result.contact!.origin.x).toBeCloseTo(0.5, 3);
  expect(result.contact!.velocity).toBe(100);
});
