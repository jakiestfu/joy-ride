import { test } from 'vitest';
import assert from 'node:assert/strict';
import { vehiclePresets } from '../packages/engine/src/vehicle/presets.ts';
import { vehiclePreviewScale } from '../packages/ui/src/components/vehicle-preview/vehicle-preview-framing.ts';

test('all stock previews share a scale so a truck cannot be squeezed narrower than a compact', () => {
  for (const [width, height] of [
    [240, 190],
    [380, 220],
    [900, 400],
  ]) {
    const scale = vehiclePreviewScale(vehiclePresets.mazdaMx5Nd, width, height);
    assert.ok(scale > 0);
    for (const preset of Object.values(vehiclePresets)) {
      assert.equal(vehiclePreviewScale(preset, width, height), scale, preset.name);
    }
    const truckPixels = vehiclePresets.ram2500.geometry.widthM * scale;
    const compactPixels = vehiclePresets.mazdaMx5Nd.geometry.widthM * scale;
    assert.ok(
      truckPixels >= compactPixels,
      'preview framing must preserve the authored body-width relationship',
    );
    assert.equal(vehiclePreviewScale(vehiclePresets.ram2500, width * 2, height * 2), scale * 2);
  }
});

test('an oversized custom vehicle may fit without changing normal stock framing', () => {
  const custom = structuredClone(vehiclePresets.ram2500);
  custom.geometry.lengthM *= 3;
  const normal = vehiclePreviewScale(vehiclePresets.ram2500, 380, 220);
  assert.ok(vehiclePreviewScale(custom, 380, 220) < normal);
  assert.equal(vehiclePreviewScale(vehiclePresets.ram2500, 380, 220), normal);
});
