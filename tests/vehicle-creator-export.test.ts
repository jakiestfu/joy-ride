// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { runInNewContext } from 'node:vm';
import { PlaygroundRegistry } from '../packages/engine/src/authoring/bindings/registry';
import { copyVehiclePreset, vehiclePresets } from '../packages/engine/src/public/vehicles';
import {
  vehicleCode,
  vehicleConfiguration,
} from '../apps/site/src/app/vehicle-creator/_components/vehicle-export';

test('creator configurations resolve through the public vehicle catalog without losing tuning', () => {
  const custom = copyVehiclePreset(vehiclePresets.porsche911997);
  custom.name = 'My custom vehicle';
  custom.engineForceN += 1000;
  custom.exhaust.outlets = [{ xM: -1, yM: 0.2 }];
  for (const preset of [...Object.values(vehiclePresets), custom]) {
    const options = vehicleConfiguration(preset);
    const registry = new PlaygroundRegistry(document, options.definitions);
    try {
      const restored = registry.resolveVehicle(options.player!.vehicle);
      expect({ ...restored, id: preset.id }).toEqual(preset);
      expect(options.game?.requireFocus).toBe(true);
      expect(options.persist).toEqual({ vehicle: false });
    } finally {
      registry.dispose();
    }
  }
});

test('generated JavaScript mounts a portable vehicle, including escaped names and its image', () => {
  const preset = copyVehiclePreset(vehiclePresets.porsche911997);
  preset.name = 'My "car"\nSecond line';
  preset.image = { ...preset.image!, src: 'data:image/webp;base64,AAAA' };
  let received: unknown;
  const script = vehicleCode(preset)
    .replace("import { mount } from '@joy-ride/game';", '')
    .replace('export const ride =', 'const ride =');
  runInNewContext(script, {
    mount: (options: unknown) => {
      received = options;
    },
  });
  expect(JSON.stringify(received)).toBe(JSON.stringify(vehicleConfiguration(preset)));
  expect(
    (received as ReturnType<typeof vehicleConfiguration>).definitions!.vehicles!['my-vehicle'].image
      ?.src,
  ).toBe(preset.image.src);
});

test('external image code resolves the downloaded asset beside its module', () => {
  const preset = copyVehiclePreset(vehiclePresets.porsche911997);
  let received: ReturnType<typeof vehicleConfiguration> | undefined;
  const script = vehicleCode(preset, { imageSrc: './my-car.webp', format: 'html' })
    .replace(/^import .*;\n/, '')
    .replaceAll('import.meta.url', "'https://example.com/assets/my-car.js'")
    .replace('export const ride =', 'const ride =');
  runInNewContext(script, {
    URL,
    mount: (options: ReturnType<typeof vehicleConfiguration>) => {
      received = options;
    },
  });
  expect(received?.definitions?.vehicles?.['my-vehicle'].image?.src).toBe(
    'https://example.com/assets/my-car.webp',
  );
  expect(vehicleCode(preset, { format: 'html' })).toContain(
    'https://unpkg.com/@joy-ride/game@latest/index.js',
  );
});
