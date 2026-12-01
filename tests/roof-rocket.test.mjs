import { test, vi } from 'vitest';
test('roof rocket regressions', async () => {
  vi.stubGlobal('document', {
    createElement: () => {
      const context = {
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: () => {},
      };
      return { width: 0, height: 0, getContext: () => context };
    },
  });
  {
    const [{ RoofRocket }, { Simulation }, { vehiclePresets }] = await Promise.all([
      import('../packages/engine/src/rendering/weapons/roof-rocket.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    for (const preset of Object.values(vehiclePresets)) {
      const { xM, yM, sizeM } = preset.roofRocket;
      if (!(
        sizeM > 0 &&
        Math.abs(xM) + sizeM / 2 < preset.geometry.lengthM / 2 &&
        Math.abs(yM) + sizeM / 2 < preset.geometry.widthM / 2
      ))
        throw Error(`Rocket hatch is outside ${preset.id}'s body`);
    }
    const sim = new Simulation();
    sim.setPreset(vehiclePresets.porsche911997);
    const rocket = new RoofRocket();
    const smoke = [];
    const launches = [];
    const ignitions = [];
    const step = (seconds, pressed = false) => {
      sim.lastInput = { throttle: 0, steer: 0, action: false, rocket: pressed };
      rocket.step(
        seconds,
        sim,
        (event) => smoke.push(event),
        undefined,
        undefined,
        (point) => launches.push(point),
        undefined,
        (point) => ignitions.push(point),
      );
    };
    step(0.01, true);
    if (rocket.state !== 'opening') throw Error('First press did not open the roof');
    step(0.4, true);
    if (rocket.state !== 'raising') throw Error('Held key retriggered or roof failed to raise');
    step(0.55);
    if (rocket.state !== 'igniting') throw Error('Rocket did not ignite before launch');
    if (ignitions.length !== 1 || !Number.isFinite(ignitions[0].x))
      throw Error('Ignition did not report its sound position');
    step(0.2);
    if (!smoke.length || rocket.projectile) throw Error('Ignition smoke or launch timing is wrong');
    step(0.3);
    if (rocket.state !== 'closing' || !rocket.projectile)
      throw Error('Ignited rocket did not launch');
    if (launches.length !== 1 || !Number.isFinite(launches[0].x))
      throw Error('Rocket launch did not report its sound position');
    const start = rocket.projectile.position;
    step(0.1);
    if (!(
      rocket.projectile.position.x > start.x &&
      rocket.projectile.speedMps > 20 &&
      Math.abs(rocket.projectile.position.y - start.y) < 1e-8 &&
      smoke.length > 1
    ))
      throw Error('Rocket did not travel straight ahead with a smoke trail');
    step(0.01, true);
    step(0.01, false);
    for (let i = 0; i < 210; i++) step(1 / 120);
    if (rocket.launchCount !== 2)
      throw Error('A second quick tap opened and closed without firing its rocket');
    const heldRocket = new RoofRocket();
    for (let i = 0; i < 480; i++) {
      sim.lastInput = { throttle: 0, steer: 0, action: false, rocket: true };
      heldRocket.step(1 / 120, sim, (event) => smoke.push(event));
    }
    if (heldRocket.launchCount < 3 || heldRocket.projectileCount < 1)
      throw Error('Holding rocket key did not launch repeatedly');
    for (let i = 0; i < 70; i++) {
      sim.lastInput = { throttle: 0, steer: 0, action: false, rocket: false };
      heldRocket.step(1 / 120, sim, (event) => smoke.push(event));
    }
    if (heldRocket.state !== 'idle') throw Error('Roof did not retract after release');
    const fastRocket = new RoofRocket();
    sim.setPreset({
      ...vehiclePresets.porsche911997,
      id: 'rapid-test',
      rockets: { roundsPerSecond: 5 },
    });
    for (let i = 0; i < 360; i++) {
      sim.lastInput = { throttle: 0, steer: 0, action: false, rocket: true };
      fastRocket.step(1 / 120, sim, () => {});
    }
    if (fastRocket.launchCount < 7)
      throw Error('Configured rocket firing rate was capped by the ignition animation');
    sim.setPreset(vehiclePresets.porsche911997);
    const impactRocket = new RoofRocket();
    const impactSmoke = [];
    const impacts = [];
    let sweeps = 0;
    const impactStep = (seconds, pressed = false, collide) => {
      sim.lastInput = { throttle: 0, steer: 0, action: false, rocket: pressed };
      impactRocket.step(
        seconds,
        sim,
        (event) => impactSmoke.push(event),
        collide,
        undefined,
        undefined,
        (point) => impacts.push(point),
      );
    };
    impactStep(0.01, true);
    impactStep(0.4);
    impactStep(0.55);
    impactStep(0.49);
    if (!impactRocket.projectile) throw Error('Impact rocket did not launch');
    impactStep(0.1, false, (from, to) => {
      sweeps++;
      return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    });
    if (
      sweeps !== 1 ||
      impactRocket.projectile ||
      impactRocket.state !== 'closing' ||
      impactSmoke.length < 7 ||
      impacts.length !== 1 ||
      !Number.isFinite(impacts[0].x)
    )
      throw Error('Rocket did not explode and stop at the swept impact');
    console.log('All preset hatches, repeated launch, swept impact explosion, and smoke passed.');
  }
});
