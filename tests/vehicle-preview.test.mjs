import { test } from 'vitest';
import assert from 'node:assert/strict';
test('vehicle preview regressions', async () => {
  {
    const [
      { vehicleFromSpriteAlpha, vehicleImageFootprint },
      { vehiclePresets, vehicleLightMounts },
      { parseVehiclePreset },
      { RoofRocket },
      { Simulation },
      { vehiclePreviewInput },
      { VehiclePreviewAudioMotion },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/image-footprint.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/vehicle/catalog.ts'),
      import('../packages/engine/src/rendering/weapons/roof-rocket.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/ui/src/components/vehicle-preview/vehicle-preview-input.ts'),
      import('../packages/ui/src/components/vehicle-preview/vehicle-preview-audio.ts'),
    ]);
    const original = vehiclePresets.porsche911997;
    for (const hz of [30, 60, 120]) {
      const firstPress = new VehiclePreviewAudioMotion(original);
      firstPress.rev();
      for (let i = 0; i < hz; i++) {
        const waiting = firstPress.step(1 / hz, i === 0 ? 'engine' : null, false, false);
        assert.equal(waiting.speedMps, 0, 'audio startup cannot consume the queued rev');
        assert.equal(waiting.active, true, 'releasing during startup preserves the first audition');
      }
      let audibleThrottleSeconds = 0;
      for (let i = 0; i < hz; i++) {
        const playing = firstPress.step(1 / hz, null);
        if (playing.controls.throttle) audibleThrottleSeconds += 1 / hz;
      }
      assert.ok(audibleThrottleSeconds >= 0.25, 'one tap provides an audible rev after startup');
      assert.ok(
        audibleThrottleSeconds < 0.3,
        'a tap releases the throttle after its short audition',
      );
      firstPress.rev();
      firstPress.reset(original);
      assert.equal(firstPress.step(1 / hz, null).active, false, 'reset cancels a queued audition');
      const audio = new VehiclePreviewAudioMotion(original);
      let held;
      for (let i = 0; i < hz * 2; i++) held = audio.step(1 / hz, 'engine');
      assert.ok(held.speedMps > 1, 'holding Engine accelerates the audio drivetrain');
      const released = audio.step(1 / hz, null);
      assert.equal(released.controls.throttle, 0, 'release lifts off the throttle');
      assert.equal(released.controls.action, false, 'release does not brake the audio drivetrain');
      assert.equal(released.active, true, 'audio stays active during deceleration');
      assert.ok(
        released.speedMps > held.speedMps * 0.95,
        'release cannot reset audio speed to zero',
      );
      assert.ok(released.speedMps < held.speedMps, 'released audio begins to coast normally');
      const pressedAgain = audio.step(1 / hz, 'engine');
      assert.ok(
        pressedAgain.speedMps > released.speedMps,
        'pressing again accelerates from the coasting speed',
      );
      let coast = released;
      for (let i = 0; i < hz * 60 && coast.active; i++) coast = audio.step(1 / hz, null);
      assert.equal(
        coast.active,
        false,
        'coasting audio eventually settles instead of staying on forever',
      );
      audio.reset(original);
      assert.equal(audio.step(1 / hz, null).active, false, 'preset/reset cancels the audio tail');
      assert.equal(
        audio.step(1 / hz, 'horn').active,
        true,
        'a stationary horn still activates audio',
      );
      assert.equal(audio.step(1 / hz, null).active, false, 'horn-only release remains immediate');
    }
    const before = JSON.stringify(original);
    const pixels = (x0, y0, w, h) => {
      const data = new Uint8ClampedArray(1200 * 600 * 4);
      for (let y = y0; y < y0 + h; y++)
        for (let x = x0; x < x0 + w; x++) data[(y * 1200 + x) * 4 + 3] = 255;
      data[3] = 20; // A faint photographic shadow must not inflate the body.
      return data;
    };
    const src = 'data:image/png;base64,AAAA';
    const large = vehicleFromSpriteAlpha(original, src, 1200, 600, pixels(120, 80, 960, 400));
    const long = vehicleFromSpriteAlpha(original, src, 1200, 600, pixels(360, 180, 480, 150));
    assert.equal(large.geometry.widthM, original.geometry.widthM);
    assert.equal(long.geometry.widthM, original.geometry.widthM);
    assert.equal(long.geometry.trackWidthM, original.geometry.trackWidthM);
    assert.equal(long.geometry.tireLengthM, original.geometry.tireLengthM);
    assert.equal(long.geometry.tireWidthM, original.geometry.tireWidthM);
    assert.ok(Math.abs(large.geometry.lengthM - original.geometry.widthM * (960 / 400)) < 1e-10);
    assert.ok(Math.abs(long.geometry.lengthM - original.geometry.widthM * (480 / 150)) < 1e-10);
    assert.ok(long.geometry.lengthM > large.geometry.lengthM);
    assert.deepEqual(large.image.crop, { x: 0.1, y: 80 / 600, width: 0.8, height: 400 / 600 });
    for (const next of [large, long]) {
      const roundTrip = parseVehiclePreset(JSON.parse(JSON.stringify(next)));
      const footprint = vehicleImageFootprint(roundTrip, 1200, 600);
      assert.ok(Math.abs(footprint.lengthM - next.geometry.lengthM) < 1e-10);
      assert.ok(Math.abs(footprint.widthM - next.geometry.widthM) < 1e-10);
      const mounts = vehicleLightMounts(next),
        initial = vehicleLightMounts(original);
      for (const name of ['headlights', 'taillights']) {
        assert.ok(
          Math.abs(
            mounts[name].xM / next.geometry.lengthM - initial[name].xM / original.geometry.lengthM,
          ) < 1e-10,
        );
        assert.ok(
          Math.abs(
            mounts[name].yM / next.geometry.widthM - initial[name].yM / original.geometry.widthM,
          ) < 1e-10,
        );
      }
      assert.ok(
        Math.abs(
          next.geometry.wheelbaseM / next.geometry.lengthM -
            original.geometry.wheelbaseM / original.geometry.lengthM,
        ) < 1e-10,
      );
    }
    assert.equal(JSON.stringify(original), before, 'Uploading must not mutate a shipped preset');
    assert.throws(
      () => vehicleFromSpriteAlpha(original, src, 1200, 600, new Uint8ClampedArray(1200 * 600 * 4)),
      /empty/,
    );
    assert.throws(
      () => vehicleFromSpriteAlpha(original, src, 1200, 600, pixels(10, 10, 10, 40)),
      /too short/,
    );
    const sim = new Simulation();
    assert.equal(
      vehiclePreviewInput(false, true).action,
      true,
      'parked dark previews illuminate brake lamps',
    );
    assert.equal(
      vehiclePreviewInput(false, false).action,
      false,
      'day previews do not force braking',
    );
    assert.equal(
      vehiclePreviewInput(true, true).action,
      false,
      'driving previews release the brake',
    );
    sim.setMode('car');
    sim.setPreset(original);
    const rocket = new RoofRocket();
    rocket.previewOpen = true;
    for (let i = 0; i < 600; i++) rocket.step(1 / 120, sim, () => {});
    assert.equal(rocket.state, 'raising');
    assert.equal(rocket.launchCount, 0);
    assert.equal(rocket.projectileCount, 0);
    rocket.previewOpen = false;
    for (let i = 0; i < 60; i++) rocket.step(1 / 120, sim, () => {});
    assert.equal(rocket.state, 'idle');
    // Leaving inspection must not change tap-to-launch semantics.
    for (let i = 0; i < 240; i++) {
      sim.lastInput = { throttle: 0, steer: 0, action: false, rocket: i === 0 };
      rocket.step(1 / 120, sim, () => {});
    }
    assert.equal(rocket.launchCount, 1);
    console.log(
      'Vehicle preview: audio coasting/repress/reset at 30/60/120 Hz, horn release, alpha sizing/crop, proportional mounts, JSON round trip and unarmed rocket inspection passed.',
    );
  }
});
