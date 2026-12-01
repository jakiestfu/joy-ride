import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('liquid exit regressions', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const { createCanvas } = require('@napi-rs/canvas');
  {
    const [
      { TirePaint },
      { applyVehicleLiquidContacts },
      { VehicleEntity },
      { Simulation },
      { liquidResidue },
      { drawLiquidTread },
    ] = await Promise.all([
      import('../packages/engine/src/rendering/marks/tire-paint.ts'),
      import('../packages/engine/src/rendering/vehicle/vehicle-liquid-contact.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/physics/liquid/liquid-config.ts'),
      import('../packages/engine/src/rendering/fluid/liquid-tread.ts'),
    ]);
    for (const material of ['paint', 'oil', 'mud', 'concept-water', 'element', 'mixed-paint']) {
      for (const hz of [30, 60, 120]) {
        const ppm = 40,
          source = {
            id: `source:${material}`,
            color: 'rgb(120 30 160)',
            opacity: 1,
            distanceM: 20,
            material: liquidResidue(
              material === 'element' || material === 'mixed-paint' ? 'paint' : material,
            ),
          };
        const vehicle = new VehicleEntity('exit', new Simulation());
        if (material === 'mixed-paint')
          for (let wheel = 0; wheel < 4; wheel++)
            vehicle.tirePaint.touch(wheel, {
              id: 'old-blue',
              color: 'rgb(30 60 220)',
              opacity: 1,
              distanceM: 30,
              material: liquidResidue('paint'),
            });
        const frames = [];
        // A curved wheel trajectory, sampled independently of the liquid's visual deformation.
        for (let i = 0; i <= hz; i++) {
          const x = 40 + (i / hz) * 240,
            y = 80 + Math.sin((i / hz) * 1.7) * 12;
          const wet = x <= 160;
          const contact =
            wet && material !== 'element'
              ? {
                  kind:
                    material === 'concept-water'
                      ? 'water'
                      : material === 'mixed-paint'
                        ? 'paint'
                        : material,
                  kinds: [material === 'mixed-paint' ? 'paint' : material],
                  materials: [material === 'mixed-paint' ? 'paint' : material],
                  paint: source,
                  paints: [source],
                  splashFieldId: 1,
                }
              : undefined;
          vehicle.sim.body.velocity = { x: 6, y: 0 };
          applyVehicleLiquidContacts(
            vehicle,
            Array(4).fill(contact),
            Array(4).fill({ x, y }),
            1 / hz,
            ppm,
            true,
            true,
            Array(4).fill(wet && material === 'element' ? source : null),
          );
          frames.push({ x, y });
        }
        const marks = vehicle.tirePaint.marks.filter((mark) => mark.exit);
        assert.ok(marks.length > 4, `${material} at ${hz}Hz has a persistent source-to-tire film`);
        assert.ok(
          marks.some((mark) => mark.from.x < 145),
          'film starts safely inside the source, surviving edge recoil',
        );
        assert.ok(
          marks.some((mark) => mark.from.x <= 160 && mark.point.x > 160),
          'first dry mark crosses the actual wet/dry boundary',
        );
        for (const mark of marks) {
          assert.ok(
            frames.some(
              (point) => Math.hypot(point.x - mark.from.x, point.y - mark.from.y) < 0.001,
            ),
            'exit film uses sampled wheel positions',
          );
          assert.ok(
            frames.some(
              (point) => Math.hypot(point.x - mark.point.x, point.y - mark.point.y) < 0.001,
            ),
            'exit film follows the real trajectory',
          );
        }
        const canvas = createCanvas(320, 160),
          ctx = canvas.getContext('2d');
        // Recede the source edge by 12px after exit. Deposited film must still bridge to the tread.
        ctx.fillStyle = source.color;
        ctx.fillRect(0, 0, 148, 160);
        for (const mark of vehicle.tirePaint.marks)
          drawLiquidTread(ctx, mark, mark.from, mark.point, mark.widthM * ppm, ppm);
        for (const point of frames.filter((point) => point.x >= 145 && point.x <= 180)) {
          const pixel = ctx.getImageData(Math.round(point.x), Math.round(point.y), 1, 1).data;
          assert.ok(
            pixel[3] > 8,
            `${material} at ${hz}Hz has no bare-road gap after source recoil`,
          );
        }
        const saved = vehicle.tirePaint.captureState();
        vehicle.tirePaint.reset();
        vehicle.tirePaint.restoreState(saved);
        assert.deepEqual(
          vehicle.tirePaint.captureState(),
          saved,
          'exit-film state replays exactly',
        );
      }
    }
    const paint = new TirePaint(),
      source = {
        id: 'paint',
        color: 'rgb(200 30 60)',
        opacity: 1,
        distanceM: 10,
        material: liquidResidue('paint'),
      };
    paint.touch(0, source);
    for (let i = 0; i < 2000; i++) {
      paint.trackWet(0, { x: i * 0.02, y: 0 }, 0, 0.25, 40);
      paint.step([0.0005]);
    }
    assert.ok(paint.wetPaths.get(0).marks.length <= 128, 'slow wet travel has bounded history');
    paint.track(0, { x: 900, y: 0 }, 0, 0.25, 40);
    assert.equal(paint.marks.at(-1).exit, undefined, 'teleports never create an exit bridge');
    assert.deepEqual(paint.marks.at(-1).from, paint.marks.at(-1).point);
    paint.trackWet(0, { x: 901, y: 0 }, 0, 0.25, 40);
    paint.wash(0);
    paint.track(0, { x: 905, y: 0 }, 0, 0.25, 40);
    assert.equal(paint.wetPaths.size, 0, 'washing retires exit history');
    assert.equal(paint.exits.size, 0);
    console.log(
      'Liquid exits passed: paint/oil/mud/colored water/DOM sources, 30/60/120Hz curved wheel paths, source recoil, no pixel gaps, bounded history, washing, teleports and replay.',
    );
  }
});
