import { test } from 'vitest';
import assert from 'node:assert/strict';
test('reset regressions', async () => {
  {
    const [
      { Simulation },
      { vehiclePresets },
      { effectResetAlpha, effectResetFadeMs },
      { keyboardControls, shortcutKeys },
      { SessionController },
      { Renderer },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/rendering/effect-reset.ts'),
      import('../packages/engine/src/input/keyboard.ts'),
      import('../packages/browser/src/session/session-controller.ts'),
      import('../packages/engine/src/rendering/renderer.ts'),
    ]);
    const sim = new Simulation();
    sim.setPreset(vehiclePresets.porsche911997);
    sim.body.position = { x: 14, y: -8 };
    sim.body.angle = 1.3;
    sim.body.velocity = { x: 9, y: 2 };
    sim.body.spin = 0.9;
    sim.car.tires[0].heat = 0.8;
    sim.car.tires[0].skidding = true;
    sim.car.boostCharge = 1;
    sim.barrier = true;
    sim.resetAtCurrentPose();
    assert.deepEqual(sim.body.position, { x: 14, y: -8 });
    assert.equal(sim.body.angle, 1.3);
    assert.deepEqual(sim.body.velocity, { x: 0, y: 0 });
    assert.equal(sim.body.spin, 0);
    assert.equal(sim.car.tires[0].heat, 0);
    assert.equal(sim.car.tires[0].skidding, false);
    assert.equal(sim.car.boostCharge, 0);
    assert.equal(sim.barrier, true);
    assert.equal(effectResetAlpha(null, 5000), 1);
    assert.equal(effectResetAlpha(5000, 5000), 1);
    assert.equal(effectResetAlpha(5000, 5000 + effectResetFadeMs / 2), 0.5);
    assert.equal(effectResetAlpha(5000, 5000 + effectResetFadeMs), 0);
    assert.ok(effectResetFadeMs <= 300);
    const liquidResets = [];
    Renderer.prototype.fadeEffects.call({
      effectsFadeStartedAt: null,
      liquidLayer: {
        clearEffects: () => liquidResets.push('clear'),
        restoreInitialPuddles: () => liquidResets.push('restore'),
      },
      volumetrics: { clearSmokeSources() {} },
      activeVehicles: [],
      focusVehicle: null,
      screenShake: { reset() {} },
      skidTracks: { fade() {} },
      combustion: { clearTireHistory() {} },
    });
    assert.deepEqual(liquidResets, ['clear', 'restore'], 'paint snaps back when the fade begins');
    assert.equal(keyboardControls.find((control) => control.id === 'clean')?.codes[0], 'KeyC');
    assert.ok(shortcutKeys.has('KeyC') && !shortcutKeys.has('KeyR'));
    let sceneResets = 0,
      visualFades = 0,
      worldResets = 0;
    const scene = {
      simulation: sim,
      world: { renderer: { fadeEffects: () => visualFades++ }, resetScene: () => worldResets++ },
      playground: { reset: () => sceneResets++ },
    };
    const controller = new SessionController({
      scene: () => scene,
      options: () => ({ paused: false }),
      audio: () => null,
      hasStarted: () => true,
      startPlaying: () => {},
      acceptsKeyboard: () => true,
    });
    const cleanKey = new Event('keydown', { cancelable: true });
    Object.assign(cleanKey, { code: 'KeyC' });
    controller.keyDown(cleanKey);
    assert.equal(
      sceneResets,
      1,
      'C resets authored objects and interactions, not only renderer effects',
    );
    assert.equal(visualFades, 0);
    controller.handle.reset();
    assert.equal(sceneResets, 2, 'keyboard and public reset share the same scene reset');
    scene.playground = null;
    controller.handle.reset();
    assert.equal(worldResets, 1, 'canvas sessions also reset without a page playground');
    console.log('In-place reset, wheel state, and effect retirement checks passed.');
  }
});
