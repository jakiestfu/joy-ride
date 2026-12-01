import { test } from 'vitest';
test('electric audio regressions', async () => {
  {
    const [{ electricSoundLevels }, { vehiclePresets }] = await Promise.all([
      import('../packages/engine/src/audio/electric-audio.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const range = vehiclePresets.electricGt.sound.electric;
    const level = (kmh, throttle = 1) => electricSoundLevels(kmh / 3.6, throttle, range);
    const at30 = level(30),
      at60 = level(60),
      at100 = level(100);
    const checks = [
      [level(0, 0).warning > 0, 'idle warning tone is silent'],
      [at30.warning < 0.001, 'pedestrian warning did not fade by 30 km/h'],
      [
        at30.motor > 0.07 && at60.motor > 0.07 && at100.motor > 0.07,
        'motor sound disappeared during normal acceleration',
      ],
      [
        level(150).motor < at100.motor && level(180).motor < 0.001,
        'motor sound did not fade at its configured high-speed limit',
      ],
      [level(60, 1).motor > level(60, 0).motor, 'accelerating does not increase the motor sound'],
    ];
    const errors = checks.filter(([passed]) => !passed).map(([, message]) => message);
    if (errors.length) {
      console.error(errors.join('\n'));
      throw new Error('Regression assertions failed; see diagnostics above.');
    } else console.log('Electric warning and higher-speed motor envelopes passed.');
  }
});
