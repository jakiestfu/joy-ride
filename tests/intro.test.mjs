import { test } from 'vitest';
import assert from 'node:assert/strict';

test('opening entrance accelerates, drifts, and stops near its target', async () => {
  const [
    { IntroDriver, IntroPath, introEntryPoint },
    { Simulation, magnitude, v },
    { vehiclePresets },
  ] = await Promise.all([
    import('../packages/engine/src/public/intro.ts'),
    import('../packages/engine/src/vehicle/simulation.ts'),
    import('../packages/engine/src/vehicle/presets.ts'),
  ]);
  const preset = vehiclePresets.porsche911997;
  const scale = 28;
  const toWorld = (point) => v(point.x / scale, -point.y / scale);
  const toDocument = (point) => v(point.x * scale, -point.y * scale);
  const step = 1 / 120;
  for (const [width, height, targetY] of [
    [1200, 800, 500],
    [2048, 822, 550],
    [800, 700, 480],
    [390, 844, 430],
  ]) {
    const end = v(width / 2, targetY);
    const start = introEntryPoint({ x: 0, y: 0, width, height }, preset.geometry.lengthM * scale);
    const control1 = v(width + Math.min(50, width * 0.08), end.y + 120);
    const control2 = v(
      end.x + Math.min(300, Math.max(140, width * 0.25)),
      end.y - Math.min(150, Math.max(100, height * 0.22)),
    );
    const intro = new IntroDriver(new IntroPath(start, control1, control2, end), end);
    const sim = new Simulation();
    sim.setPreset(preset);
    sim.body.position = toWorld(start);
    sim.body.angle = -Math.atan2(control1.y - start.y, control1.x - start.x);
    let frames = 0;
    let accelerated = false;
    let drifted = false;
    let braked = false;
    while (!intro.complete && frames++ < 1000) {
      const before = { ...sim.body.position };
      const input = intro.drive(sim, toDocument(before), scale, step, toWorld);
      accelerated ||= input.throttle > 0 && !input.action;
      braked ||= input.action && input.throttle === 0;
      sim.tick(input, step, null);
      assert.ok(
        magnitude(v(sim.body.position.x - before.x, sim.body.position.y - before.y)) < 0.35,
      );
      drifted ||= sim.car.fastDrifting;
    }
    const stopped = toDocument(sim.body.position);
    assert.ok(intro.complete && accelerated && drifted && braked, `entrance phases at ${width}px`);
    assert.ok(
      magnitude(v(stopped.x - end.x, stopped.y - end.y)) < 180,
      `stopping position at ${width}px`,
    );
    assert.ok(magnitude(sim.body.velocity) < 0.4, `stopping speed at ${width}px`);
  }
});
