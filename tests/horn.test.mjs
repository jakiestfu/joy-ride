import { test } from 'vitest';
test('horn regressions', async () => {
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
  };
  {
    const [{ HornAudio }, { vehiclePresets }] = await Promise.all([
      import('../packages/engine/src/audio/horn-audio.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
    ]);
    const presets = Object.values(vehiclePresets);
    const signatures = new Set();
    for (const preset of presets) {
      const { lowHz, highHz, tone, level } = preset.sound.horn;
      check(
        lowHz >= 250 && highHz <= 600 && lowHz < highHz,
        `${preset.name} has invalid horn frequencies`,
      );
      check(level > 0 && level <= 1, `${preset.name} has an invalid horn level`);
      signatures.add(`${lowHz}/${highHz}/${tone}`);
    }
    check(signatures.size === presets.length, 'vehicle horn profiles are not distinct');
    const counts = { started: 0, stopped: 0 };
    class Parameter {
      value = 0;
      setValueAtTime(value) {
        this.value = value;
      }
      linearRampToValueAtTime(value) {
        this.value = value;
      }
      setTargetAtTime(value) {
        this.value = value;
      }
      cancelScheduledValues() {}
    }
    class Node {
      connect(target) {
        return target;
      }
      disconnect() {}
    }
    class Gain extends Node {
      gain = new Parameter();
    }
    class Filter extends Node {
      frequency = new Parameter();
      Q = new Parameter();
    }
    class Oscillator extends Node {
      frequency = new Parameter();
      detune = new Parameter();
      onEnded = null;
      start() {
        counts.started++;
      }
      stop() {
        counts.stopped++;
        this.onEnded?.();
      }
      addEventListener(name, handler) {
        if (name === 'ended') this.onEnded = handler;
      }
    }
    const context = {
      currentTime: 0,
      destination: new Node(),
      createGain: () => new Gain(),
      createBiquadFilter: () => new Filter(),
      createOscillator: () => new Oscillator(),
    };
    const horn = new HornAudio(context, presets[0].sound.horn);
    horn.setPressed(true);
    horn.setPressed(true);
    check(counts.started === 2, 'a held horn started more than its two tones');
    horn.setProfile(presets[1].sound.horn);
    check(
      counts.started === 4 && counts.stopped === 2,
      'swapping presets did not replace the sounding horn',
    );
    horn.setPressed(false);
    horn.setPressed(false);
    check(counts.stopped === 4, 'releasing the horn did not stop both tones');
    horn.setPressed(true);
    horn.dispose();
    check(
      counts.started === 6 && counts.stopped === 6,
      'disposing a sounding horn left voices running',
    );
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    throw new Error('Regression assertions failed; see diagnostics above.');
  } else console.log('Nine distinct horns and held/release/swap/disposal checks passed.');
});
