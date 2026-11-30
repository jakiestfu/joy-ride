import { test } from 'vitest';
import assert from 'node:assert/strict';
import { centeredVehicleIndex } from '../packages/ui/src/components/vehicle-showcase/vehicle-showcase-state.ts';
test('vehicle showcase regressions', async () => {
  const centers = [82, 246, 410, 574, 738, 902, 1066, 1230];
  assert.equal(centeredVehicleIndex(centers, 738), 4);
  assert.equal(centeredVehicleIndex(centers, 740), 4);
  assert.equal(centeredVehicleIndex(centers, 821), 5);
  assert.equal(centeredVehicleIndex(centers, -100), 0);
  assert.equal(centeredVehicleIndex(centers, 2000), 7);
  assert.equal(centeredVehicleIndex([], 0), -1);
  assert.equal(
    centeredVehicleIndex([54, 162, 270], 162),
    1,
    'responsive slot widths still select the centered vehicle',
  );
  assert.equal(
    centeredVehicleIndex(centers, 164),
    0,
    'a tie is stable until the next car is nearer',
  );
  assert.equal(centeredVehicleIndex(centers, 164.01), 1);
  console.log(
    'Vehicle showcase: centered selection, responsive slots and endpoint selection pass.',
  );
});
