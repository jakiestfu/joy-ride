import { test } from 'vitest';
test('damage regressions', async () => {
  {
    const { VehicleDamage } =
      await import('../packages/engine/src/physics/vehicle/vehicle-damage.ts');
    const { maskContainsPoint } =
      await import('../packages/engine/src/physics/vehicle/vehicle-mask.ts');
    const base = {
      lengthM: 4,
      widthM: 2,
      alpha: { columns: 80, rows: 40, solid: new Uint8Array(80 * 40).fill(1) },
    };
    const shape = {
      center: { x: 0, y: 0 },
      forward: { x: 1, y: 0 },
      side: { x: 0, y: 1 },
      halfLength: 80,
      halfWidth: 40,
    };
    const damage = new VehicleDamage();
    const pristineRevision = damage.geometryRevision;
    if (
      damage.hit({ x: 80, y: 0 }, { x: -1, y: 0 }, shape, 20, 40) ||
      damage.maskFor(base) !== base
    )
      throw Error('Disabled deformation altered the vehicle');
    damage.setEnabled(true);
    damage.hit({ x: 80, y: 0 }, { x: -1, y: 0 }, shape, 10, 40);
    if (damage.geometryRevision <= pristineRevision)
      throw Error('A new dent did not invalidate the vehicle shadow geometry');
    const lightNose = damage.point({ x: 2, y: 0 });
    if (lightNose.x >= 2 || lightNose.x <= 1.925)
      throw Error('Ordinary impact should leave a dent smaller than 3 pixels');
    const dentRevision = damage.geometryRevision;
    damage.reset();
    if (damage.geometryRevision <= dentRevision)
      throw Error('Reset did not invalidate the vehicle shadow geometry');
    if (!damage.hit({ x: 80, y: 0 }, { x: -1, y: 0 }, shape, 20, 40))
      throw Error('Strong frontal impact did not dent the body');
    const nose = damage.point({ x: 2, y: 0 });
    if (nose.x >= 1.81 || nose.x < 1.79 || nose.y !== 0)
      throw Error('Frontal dent missed the 8-pixel depth cap');
    const dented = damage.maskFor(base);
    if (
      dented === base ||
      maskContainsPoint(dented.alpha, shape, { x: 76, y: 0 }) ||
      !maskContainsPoint(dented.alpha, shape, { x: 55, y: 0 })
    )
      throw Error('Collision mask did not follow the crumpled front');
    const savedDamage = damage.captureState();
    damage.reset();
    damage.restoreState(savedDamage);
    if (damage.point({ x: 2, y: 0 }).x !== nose.x || damage.maskFor(base) === dented)
      throw Error('Damage checkpoint failed to restore dents or invalidate the cached mask');
    damage.hit({ x: 80, y: 20 }, { x: -0.7, y: -0.7 }, shape, 12, 40);
    const corner = damage.point({ x: 2, y: 0.5 });
    if (corner.x >= 2 || corner.y >= 0.5 || Math.hypot(corner.x - 2, corner.y - 0.5) > 0.201)
      throw Error('Angled dent missed its direction or depth limit');
    damage.reset();
    if (damage.hasDamage || damage.maskFor(base) !== base)
      throw Error('Vehicle damage did not reset');
    console.log('Light, frontal, and angled damage, depth cap, collision mask, and reset passed.');
  }
});
