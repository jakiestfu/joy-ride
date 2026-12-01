import { test } from 'vitest';
test('proximity regressions', async () => {
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
  };
  {
    const [{ documentProximity, vehicleProximity }, { EngineAudio }, { vehiclePresets }] =
      await Promise.all([
        import('../packages/engine/src/audio/proximity.ts'),
        import('../packages/engine/src/audio/engine-audio.ts'),
        import('../packages/engine/src/vehicle/presets.ts'),
      ]);
    const viewport = { width: 1200, height: 800 };
    const centered = { x: 600, y: 400 };
    const oneViewportAbove = { x: 600, y: -400 };
    check(vehicleProximity(centered, viewport, false) === 1, 'centered car is not full volume');
    check(
      vehicleProximity(oneViewportAbove, viewport, false) === 0,
      'car one viewport away is not silent',
    );
    check(
      vehicleProximity({ x: 600, y: 0 }, viewport, false) === 0.5,
      'half-viewport scroll does not halve the volume',
    );
    check(
      vehicleProximity(oneViewportAbove, viewport, true) === 1,
      'interacting with an offscreen car is not full proximity',
    );
    check(
      documentProximity({ x: 1700, y: 1050 }, { x: 1100, y: 650 }, viewport) === 1,
      'a centered DOM explosion becomes inaudible after page or virtual scrolling',
    );
    const audio = new EngineAudio(vehiclePresets.porsche911997, { masterVolume: 0.5 });
    audio.setProximity(vehicleProximity(centered, viewport, false));
    check(audio.outputVolume === 0.5, 'master volume does not cap centered car output');
    audio.setProximity(vehicleProximity(oneViewportAbove, viewport, false));
    check(audio.outputVolume === 0, 'offscreen car is not fully muted');
    audio.setProximity(vehicleProximity(oneViewportAbove, viewport, true));
    check(audio.outputVolume === 0.5, 'interaction does not restore the capped output');
    audio.setMasterVolume(2);
    check(audio.outputVolume === 1, 'master volume did not clamp at 1');
    audio.dispose();
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    throw new Error('Regression assertions failed; see diagnostics above.');
  } else console.log('Proximity and master volume checks passed.');
});
