import { test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { vehiclePresets } from '../packages/engine/src/vehicle/presets.ts';
import {
  vehicleImageFootprint,
  vehicleSpriteMetrics,
} from '../packages/engine/src/vehicle/image-footprint.ts';
import { wheelVisualSize } from '../packages/engine/src/vehicle/wheel-visual.ts';
import { vehicleExhaustMounts } from '../packages/engine/src/vehicle/exhaust-mounts.ts';
import { Simulation } from '../packages/engine/src/vehicle/simulation.ts';
import { VehiclePainter } from '../packages/engine/src/rendering/vehicle/vehicle-painter.ts';

const artwork = await Promise.all(
  Object.values(vehiclePresets).map(async (preset) => {
    const filename = preset.image.src.split('/').at(-1).split('?')[0];
    const image = await loadImage(
      fileURLToPath(new URL(`../packages/engine/src/assets/vehicles/${filename}`, import.meta.url)),
    );
    const canvas = createCanvas(image.width, image.height),
      context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const rgba = context.getImageData(0, 0, image.width, image.height).data;
    const footprint = vehicleImageFootprint(preset, image.width, image.height);
    const alphaAt = (x, y) => {
      const px = Math.round(
        footprint.source.x + (0.5 + x / footprint.lengthM) * footprint.source.width,
      );
      const py = Math.round(
        footprint.source.y + (0.5 - y / footprint.widthM) * footprint.source.height,
      );
      return px < 0 || py < 0 || px >= image.width || py >= image.height
        ? 0
        : rgba[(py * image.width + px) * 4 + 3];
    };
    return { preset, image, rgba, footprint, alphaAt };
  }),
);

test('all 16 sprites preserve their native aspect and the same chosen body-width scale', () => {
  for (const { preset, image, rgba, footprint } of artwork) {
    const measured = vehicleSpriteMetrics(image.width, image.height, rgba);
    assert.deepEqual(
      preset.image.crop,
      measured.crop,
      `${preset.name}: crop must include all visible artwork without transparent padding`,
    );
    assert.equal(
      preset.image.bodyWidthRatio,
      measured.bodyWidthRatio,
      `${preset.name}: body span must ignore mirror projections`,
    );
    assert.ok(
      Math.abs(
        footprint.lengthM / footprint.source.width - footprint.widthM / footprint.source.height,
      ) < 1e-12,
      `${preset.name}: artwork was stretched`,
    );
    assert.ok(
      Math.abs(footprint.widthM * measured.bodyWidthRatio - preset.geometry.widthM) < 1e-12,
      `${preset.name}: wrong door-to-door width`,
    );
    assert.ok(
      Math.abs(footprint.lengthM - preset.geometry.lengthM) < 0.0001,
      `${preset.name}: physics and sprite lengths disagree`,
    );
    const retina = vehicleImageFootprint(preset, image.width * 2, image.height * 2);
    assert.equal(retina.lengthM, footprint.lengthM);
    assert.equal(retina.widthM, footprint.widthM);
  }
  const ram = artwork.find(({ preset }) => preset.id.startsWith('ram-')).footprint;
  const mx5 = artwork.find(({ preset }) => preset.id.startsWith('mazda-mx5')).footprint;
  assert.ok(
    ram.lengthM > mx5.lengthM * 1.6,
    'truck length must vary instead of all sprites being fitted to a fixed length',
  );
});

test('every simulated tire touches its painted fender at rest and at both steering locks', () => {
  for (const { preset, alphaAt } of artwork) {
    const sim = new Simulation();
    sim.setMode('car');
    sim.setPreset(preset);
    const size = wheelVisualSize(preset);
    for (const tire of sim.car.tires)
      for (const angle of tire.front
        ? [-preset.maxSteerAngleRad, 0, preset.maxSteerAngleRad]
        : [0]) {
        let covered = 0,
          count = 0;
        for (let i = 0; i < 13; i++)
          for (let j = 0; j < 7; j++) {
            const x = (i / 12 - 0.5) * size.length,
              y = (j / 6 - 0.5) * size.width;
            const px = tire.local.x + x * Math.cos(angle) - y * Math.sin(angle);
            const py = tire.local.y + x * Math.sin(angle) + y * Math.cos(angle);
            if (alphaAt(px, py) >= 160) covered++;
            count++;
          }
        const minimum = angle === 0 ? 0.7 : 0.4;
        assert.ok(
          covered / count >= minimum,
          `${preset.name}: ${tire.front ? 'front' : 'rear'} tire floats outside the body (${((covered / count) * 100).toFixed(1)}% covered at ${angle.toFixed(2)} rad)`,
        );
      }
  }
});

test('all calibrated exhaust outlets touch bodywork, including the truck side exit', () => {
  for (const { preset, alphaAt } of artwork) {
    const outlets = vehicleExhaustMounts(preset);
    assert.ok(preset.exhaust.outlets, `${preset.name}: missing authored exhaust anchors`);
    for (const { xM, yM } of outlets) {
      let touches = false;
      for (const dx of [-0.035, 0, 0.035])
        for (const dy of [-0.035, 0, 0.035]) if (alphaAt(xM + dx, yM + dy) >= 160) touches = true;
      assert.ok(touches, `${preset.name}: detached exhaust at ${xM}, ${yM}`);
    }
  }
  const truck = artwork.find(({ preset }) => preset.id.startsWith('ram-')).preset;
  assert.ok(
    truck.exhaust.outlets[0].xM > -truck.geometry.lengthM / 2 + 0.5,
    'side-exit truck exhaust must not be forced behind the bumper',
  );
});

test('wide mirrors do not change the chosen body width on image upload', () => {
  const width = 600,
    height = 300,
    rgba = new Uint8ClampedArray(width * height * 4);
  const fill = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) rgba[(y * width + x) * 4 + 3] = 255;
  };
  fill(50, 80, 500, 140);
  fill(390, 30, 25, 240);
  const metrics = vehicleSpriteMetrics(width, height, rgba);
  assert.equal(metrics.bodyWidthRatio, 140 / 240);
  const preset = structuredClone(vehiclePresets.ram2500);
  preset.image = { src: 'test', ...metrics };
  const footprint = vehicleImageFootprint(preset, width, height);
  assert.equal(footprint.widthM * metrics.bodyWidthRatio, preset.geometry.widthM);
  assert.ok(Math.abs(footprint.lengthM - (preset.geometry.widthM * 500) / 140) < 1e-12);
});

// Opt-in visual proof uses the actual production painter, not a second drawing implementation.
// JOYRIDE_VEHICLE_REVIEW=1 pnpm exec vitest run tests/vehicle-art-crop.test.mjs
if (process.env.JOYRIDE_VEHICLE_REVIEW === '1') {
  const cellWidth = 440,
    cellHeight = 200,
    columns = 4,
    zoom = 48;
  for (const dark of [false, true])
    for (const locked of [false, true]) {
      const canvas = createCanvas(
          columns * cellWidth,
          Math.ceil(artwork.length / columns) * cellHeight,
        ),
        context = canvas.getContext('2d');
      context.fillStyle = dark ? '#171b20' : '#f6f8fa';
      context.fillRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < artwork.length; i++) {
        const { preset, image } = artwork[i],
          x = (i % columns) * cellWidth,
          y = Math.floor(i / columns) * cellHeight;
        const camera = {
          zoom,
          screen: ({ x: px, y: py }) => ({
            x: x + cellWidth / 2 + px * zoom,
            y: y + cellHeight / 2 - py * zoom,
          }),
        };
        const painter = new VehiclePainter(camera);
        painter.imageFor = () => image;
        const sim = new Simulation();
        sim.setMode('car');
        sim.setPreset(preset);
        if (locked)
          for (const tire of sim.car.tires) if (tire.front) tire.angle = preset.maxSteerAngleRad;
        painter.carGround(context, sim, null, 1, false);
        painter.car(context, sim.body, sim, null, 0);
        painter.exhaust(context, sim);
        context.fillStyle = dark ? '#edf1f4' : '#1b222a';
        context.font = '14px sans-serif';
        context.fillText(preset.name, x + 14, y + 20);
        context.font = '11px sans-serif';
        context.fillText(
          `${preset.geometry.widthM.toFixed(2)}m body width · ${preset.geometry.lengthM.toFixed(2)}m long`,
          x + 14,
          y + cellHeight - 12,
        );
        painter.dispose();
      }
      const output = fileURLToPath(
        new URL(
          `../.artifacts/vehicles/${dark ? 'dark' : 'light'}-${locked ? 'full-lock' : 'straight'}.png`,
          import.meta.url,
        ),
      );
      await mkdir(fileURLToPath(new URL('../.artifacts/vehicles/', import.meta.url)), {
        recursive: true,
      });
      await writeFile(output, canvas.toBuffer('image/png'));
    }
}
