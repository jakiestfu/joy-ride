import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('vehicle lighting regressions', async () => {
  {
    const { VehicleLighting } =
      await import('../packages/engine/src/rendering/vehicle/vehicle-lighting.ts');
    const { smokeLightStrength } =
      await import('../packages/engine/src/rendering/vehicle/vehicle-light-field.ts');
    const { defaultVehicleLighting, normalizeVehicleLighting } =
      await import('../packages/engine/src/rendering/vehicle/vehicle-lighting-config.ts');
    const { vehicleLightMounts, vehiclePresets } =
      await import('../packages/engine/src/vehicle/presets.ts');
    const { parseVehiclePreset } = await import('../packages/engine/src/vehicle/catalog.ts');
    for (const preset of Object.values(vehiclePresets)) {
      assert.deepEqual(
        vehicleLightMounts(parseVehiclePreset(JSON.parse(JSON.stringify(preset)))),
        preset.lights,
        'each built-in preserves its sprite-aligned lamp points',
      );
    }
    const legacy = structuredClone(vehiclePresets.porsche911997);
    delete legacy.lights;
    assert.ok(
      vehicleLightMounts(parseVehiclePreset(legacy)).headlights.xM > 0,
      'older saved vehicles retain sensible lamp defaults',
    );
    assert.throws(
      () => parseVehiclePreset({ ...legacy, lights: { headlights: { xM: 100, yM: 0 } } }),
      /light points/,
    );
    assert.deepEqual(normalizeVehicleLighting(), defaultVehicleLighting);
    assert.equal(normalizeVehicleLighting({ underglowOpacity: 2 }).underglowOpacity, 1);
    assert.equal(normalizeVehicleLighting({ underglowOpacity: -1 }).underglowOpacity, 0);
    assert.equal(normalizeVehicleLighting({ underglowOpacity: NaN }).underglowOpacity, 0.6);
    assert.equal(normalizeVehicleLighting({ underglow: 'invalid' }).underglow, undefined);
    assert.equal(normalizeVehicleLighting({ underglow: '#c93cff' }).underglow, '#c93cff');
    assert.deepEqual(
      JSON.parse(JSON.stringify(normalizeVehicleLighting({ underglow: '#66e6ff' }))),
      { ...JSON.parse(JSON.stringify(defaultVehicleLighting)), underglow: '#66e6ff' },
      'lighting options round-trip through embeds',
    );
    const lighting = new VehicleLighting();
    const input = {
      center: { x: 100, y: 100 },
      angle: 0,
      width: 100,
      height: 40,
      mounts: {
        headlights: [
          { x: 40, y: -12 },
          { x: 40, y: 12 },
        ],
        taillights: [
          { x: -43, y: -12 },
          { x: -43, y: 12 },
        ],
      },
      dark: false,
      braking: 0,
      options: { ...JSON.parse(JSON.stringify(defaultVehicleLighting)), underglow: '#66e6ff' },
    };
    assert.deepEqual(
      lighting.smokeLights(input),
      [],
      'decorative light stays off on light backgrounds',
    );
    const brakeLights = lighting.smokeLights({ ...input, braking: 1 });
    assert.equal(brakeLights.length, 2, 'brakes remain visible on light backgrounds');
    assert.ok(brakeLights.every((light) => light.color[0] > light.color[1] * 8));
    const darkInput = { ...input, dark: true };
    const darkLights = lighting.smokeLights(darkInput);
    assert.equal(
      darkLights.length,
      7,
      'headlight pair, rear pair, and a chassis-length neon field',
    );
    const headlight = darkLights[0];
    assert.deepEqual(
      headlight.point,
      { x: 140, y: 88 },
      'smoke beams begin at the configured lamp point',
    );
    assert.ok(
      smokeLightStrength(headlight, { x: headlight.point.x + 350, y: headlight.point.y }) > 0.8,
      'headlights illuminate distant smoke',
    );
    assert.equal(
      smokeLightStrength(headlight, { x: headlight.point.x - 10, y: headlight.point.y }),
      0,
      'no headlight cone behind its source',
    );
    assert.ok(
      smokeLightStrength(headlight, { x: headlight.point.x + 150, y: headlight.point.y + 120 }) <
        0.0001,
      'light stays in a soft finite beam',
    );
    const rotated = lighting.smokeLights({ ...darkInput, angle: Math.PI / 2 })[0];
    assert.ok(
      Math.abs(rotated.direction.x) < 0.00001 && Math.abs(rotated.direction.y - 1) < 0.00001,
      'light follows vehicle heading',
    );
    assert.ok(
      Math.abs(rotated.point.x - (input.center.x - (headlight.point.y - input.center.y))) < 0.00001,
    );
    const off = { underglow: false, headlights: false, taillights: false };
    assert.equal(defaultVehicleLighting.brakeLights, true, 'brakes work automatically by default');
    assert.equal(normalizeVehicleLighting({ brakeLights: false }).brakeLights, false);
    assert.equal(
      lighting.smokeLights({ ...darkInput, options: { ...input.options, ...off } }).length,
      0,
      'all decorative light toggles can be disabled',
    );
    assert.equal(
      lighting.smokeLights({ ...darkInput, options: { ...input.options, ...off }, braking: 1 })
        .length,
      2,
      'braking is a physical signal independent of decorative toggles',
    );
    assert.deepEqual(
      lighting.smokeLights({
        ...darkInput,
        options: { ...input.options, ...off, brakeLights: false },
        braking: 1,
      }),
      [],
      'code can disable brake illumination independently, including its smoke contribution',
    );
    const require = createRequire(new URL('../package.json', import.meta.url));
    const { createCanvas, Image } = require('@napi-rs/canvas');
    const previousDocument = globalThis.document;
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    try {
      // Synthetic source has transparent notches and a small pair of red tail lamps.
      const source = createCanvas(192, 80),
        sourceContext = source.getContext('2d');
      sourceContext.fillStyle = '#a0a3a5';
      sourceContext.fillRect(8, 10, 176, 60);
      sourceContext.clearRect(8, 10, 20, 10);
      sourceContext.clearRect(8, 60, 20, 10);
      sourceContext.fillStyle = '#e91609';
      sourceContext.fillRect(9, 22, 4, 5);
      sourceContext.fillRect(9, 53, 4, 5);
      const image = new Image();
      image.src = source.toBuffer('image/png');
      await image.decode();
      const canvas = createCanvas(600, 400),
        c = canvas.getContext('2d');
      const wall = { x: 220, y: 60, width: 30, height: 80 };
      const beams = {
        ...darkInput,
        options: { ...defaultVehicleLighting, taillights: false },
      };
      const beamPixel = (x, y) => c.getImageData(x, y, 1, 1).data[3];
      lighting.ground(c, beams);
      assert.ok(beamPixel(400, 100) > 0, 'a headlight reaches the far side without an obstacle');
      c.clearRect(0, 0, 600, 400);
      lighting.ground(c, { ...beams, walls: [wall] });
      assert.equal(beamPixel(400, 100), 0, 'the ground beam cannot pass through a wall');
      assert.ok(beamPixel(190, 100) > 0, 'the incident side of a wall remains illuminated');
      lighting.ground(c, { ...beams, center: { x: 500, y: 100 }, angle: Math.PI, walls: [wall] });
      assert.ok(
        beamPixel(400, 100) > 0,
        'an unobstructed lamp can illuminate another lamp’s shadow',
      );
      const blocked = lighting.smokeLights({ ...beams, walls: [wall] })[0];
      assert.equal(
        smokeLightStrength(blocked, { x: 400, y: 88 }),
        0,
        'smoke beyond the wall receives no light',
      );
      assert.ok(
        smokeLightStrength(blocked, { x: 190, y: 88 }) > 0,
        'smoke before the wall remains lit',
      );
      const embedded = lighting.smokeLights({
        ...beams,
        walls: [{ x: 130, y: 70, width: 30, height: 60 }],
      });
      assert.equal(
        smokeLightStrength(embedded[0], { x: 400, y: 88 }),
        0,
        'a lamp inside a wall cannot shine through it',
      );
      wall.y = 250;
      c.clearRect(0, 0, 600, 400);
      lighting.ground(c, { ...beams, walls: [wall] });
      assert.ok(beamPixel(400, 100) > 0, 'moving the wall restores the beam on the next frame');
      assert.ok(
        smokeLightStrength(lighting.smokeLights({ ...beams, walls: [wall] })[0], {
          x: 400,
          y: 88,
        }) > 0,
        'volumetric lighting follows live wall positions',
      );
      c.clearRect(0, 0, 600, 400);
      const visualInput = {
        ...darkInput,
        center: { x: 300, y: 200 },
        image,
        braking: 1,
        width: 192,
        height: 80,
        mounts: {
          headlights: [
            { x: 80, y: -24 },
            { x: 80, y: 24 },
          ],
          taillights: [
            { x: -85, y: -16 },
            { x: -85, y: 16 },
          ],
        },
      };
      lighting.ground(c, {
        ...visualInput,
        braking: 0,
        options: { ...visualInput.options, headlights: false, taillights: false },
      });
      const neon = c.getImageData(0, 0, 600, 400).data;
      const alphaAt = (x, y) => neon[(y * 600 + x) * 4 + 3];
      assert.ok(
        alphaAt(300, 200) > alphaAt(300, 155),
        'neon is a ground pool occluded by the car, with a brighter core than its spill',
      );
      assert.ok(alphaAt(300, 155) > alphaAt(300, 130), 'light spill softens away from the chassis');
      assert.equal(alphaAt(300, 90), 0, 'underglow has a finite footprint');
      c.clearRect(0, 0, 600, 400);
      lighting.glints(c, {
        ...visualInput,
        braking: 0,
        options: { ...visualInput.options, taillights: false },
        mounts: {
          ...visualInput.mounts,
          headlights: [
            { x: 60, y: -18 },
            { x: 60, y: 18 },
          ],
        },
      });
      assert.ok(
        c.getImageData(360, 182, 1, 1).data[3] > 0,
        'headlamp bloom follows its edited point',
      );
      assert.equal(
        c.getImageData(397, 177, 1, 1).data[3],
        0,
        'no extra bulb appears at the old generic bumper position',
      );
      c.clearRect(0, 0, 600, 400);
      lighting.glints(c, {
        ...visualInput,
        options: { ...visualInput.options, headlights: false },
        mounts: {
          ...visualInput.mounts,
          taillights: [
            { x: -40, y: -8 },
            { x: -40, y: 8 },
          ],
        },
      });
      assert.equal(
        c.getImageData(215, 184, 1, 1).data[3],
        0,
        'moving tail points cannot leave a second brake glow at the old sprite position',
      );
      c.clearRect(0, 0, 600, 400);
      lighting.ground(c, visualInput);
      const before = c.getImageData(0, 0, 600, 400).data;
      assert.ok(
        before.some((v, index) => index % 4 === 3 && v > 0),
        'real source silhouette produces ground illumination',
      );
      lighting.glints(c, visualInput);
      const after = c.getImageData(0, 0, 600, 400).data;
      const brakeIndex = ((200 - 40 + 24) * 600 + 300 - 96 + 11) * 4;
      assert.ok(
        after[brakeIndex] > after[brakeIndex + 1] * 1.3 &&
          after[brakeIndex] > before[brakeIndex] + 70,
        'the original red rear sprite pixels bloom under braking',
      );
      c.clearRect(0, 0, 600, 400);
      lighting.ground(c, { ...visualInput, dark: false, braking: 0 });
      lighting.glints(c, { ...visualInput, dark: false, braking: 0 });
      assert.ok(
        c.getImageData(0, 0, 600, 400).data.every((v) => v === 0),
        'no neon or headlamp artifacts in light mode',
      );
      for (const dark of [false, true]) {
        c.clearRect(0, 0, 600, 400);
        const disabled = {
          ...visualInput,
          dark,
          options: { ...visualInput.options, ...off, brakeLights: false },
        };
        lighting.ground(c, disabled);
        lighting.glints(c, disabled);
        assert.ok(
          c.getImageData(0, 0, 600, 400).data.every((value) => value === 0),
          'disabling brakes in code removes ground spill and sprite bloom in both themes',
        );
      }
      const blockedImage = new Image();
      blockedImage.src = source.toBuffer('image/png');
      await blockedImage.decode();
      let deniedReads = 0;
      vi.stubGlobal('document', {
        createElement: () => {
          const unreadable = createCanvas(1, 1);
          const getContext = unreadable.getContext.bind(unreadable);
          unreadable.getContext = (...args) => {
            const context = getContext(...args);
            context.getImageData = () => {
              deniedReads++;
              throw new Error('Cross-origin image readback denied');
            };
            return context;
          };
          return unreadable;
        },
      });
      const corsLighting = new VehicleLighting();
      corsLighting.ground(c, { ...visualInput, image: blockedImage });
      corsLighting.ground(c, { ...visualInput, image: blockedImage });
      corsLighting.glints(c, { ...visualInput, image: blockedImage });
      assert.equal(
        deniedReads,
        1,
        'unreadable images use the geometric fallback without repeated readback',
      );
    } finally {
      vi.stubGlobal('document', previousDocument);
    }
    console.log(
      'Vehicle lights: background gating, beam travel/rotation, source alpha, brake sampling, and toggles passed.',
    );
  }
});
