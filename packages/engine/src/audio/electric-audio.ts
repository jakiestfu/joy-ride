import { timeScaled } from './time-scale';
import { clamp } from '../vehicle/simulation';

export type ElectricSoundRange = {
  fadeStartMps: number;
  fadeEndMps: number;
  motorFadeStartMps: number;
  motorFadeEndMps: number;
};
type Voice = { oscillator: OscillatorNode; ratio: number; gain: GainNode };

const fadeOut = (speed: number, start: number, end: number) => {
  const progress = clamp((speed - start) / Math.max(0.1, end - start), 0, 1);
  return 1 - progress * progress * (3 - 2 * progress);
};

/** Independent envelopes let the pedestrian warning fade while the motor remains audible. */
export function electricSoundLevels(speedMps: number, throttle: number, range: ElectricSoundRange) {
  const speed = Math.max(0, speedMps);
  const warningMotion = 0.62 + 0.38 * clamp(speed / Math.max(0.1, range.fadeStartMps), 0, 1);
  const warning = 0.105 * warningMotion * fadeOut(speed, range.fadeStartMps, range.fadeEndMps);
  const motorRise = clamp(speed / (12 / 3.6), 0, 1);
  const motor =
    (0.025 + 0.055 * motorRise + 0.015 * clamp(Math.abs(throttle), 0, 1)) *
    fadeOut(speed, range.motorFadeStartMps, range.motorFadeEndMps);
  return { warning, motor };
}

/** An original, choir-like EV warning sound for the game, not an OEM or compliance sound. */
export class ElectricVehicleAudio {
  private readonly output: GainNode;
  private readonly tone: GainNode;
  private readonly warning: GainNode;
  private readonly motor: GainNode;
  private readonly motorFundamental: OscillatorNode;
  private readonly motorHarmonic: OscillatorNode;
  private readonly motorHarmonicGain: GainNode;
  private readonly choir: GainNode;
  private readonly voices: Voice[] = [];
  private readonly formants: { filter: BiquadFilterNode; gain: GainNode }[] = [];
  private readonly pitchLfo: OscillatorNode;
  private readonly pitchDepth: GainNode;
  private readonly breathLfo: OscillatorNode;
  private readonly breathDepth: GainNode;
  private readonly chorusLfo: OscillatorNode;
  private readonly chorusDepth: GainNode;
  private readonly chorusDelay: DelayNode;
  private readonly chorusGain: GainNode;
  private readonly air: AudioBufferSourceNode;
  private readonly airFilter: BiquadFilterNode;
  private readonly airGain: GainNode;
  private disposed = false;
  private enabled = false;

  constructor(
    private readonly context: AudioContext,
    private range: ElectricSoundRange,
    destination: AudioNode = context.destination,
  ) {
    this.output = context.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);

    this.warning = context.createGain();
    this.warning.gain.value = 0;
    this.warning.connect(this.output);
    this.tone = context.createGain();
    this.tone.gain.value = 0.86;
    this.tone.connect(this.warning);

    this.motor = context.createGain();
    this.motor.gain.value = 0;
    this.motor.connect(this.output);
    this.motorFundamental = timeScaled(context.createOscillator());
    this.motorFundamental.type = 'sine';
    this.motorFundamental.frequency.value = 72;
    this.motorFundamental.connect(this.motor);
    this.motorFundamental.start();
    this.motorHarmonic = timeScaled(context.createOscillator());
    this.motorHarmonic.type = 'triangle';
    this.motorHarmonic.frequency.value = 144;
    this.motorHarmonicGain = context.createGain();
    this.motorHarmonicGain.gain.value = 0.24;
    this.motorHarmonic.connect(this.motorHarmonicGain).connect(this.motor);
    this.motorHarmonic.start();

    // A short, moving delay gives the held notes a soft chorus without a sample or reverb tail.
    this.chorusDelay = context.createDelay(0.05);
    this.chorusDelay.delayTime.value = 0.021;
    this.chorusGain = context.createGain();
    this.chorusGain.gain.value = 0.24;
    this.tone.connect(this.chorusDelay).connect(this.chorusGain).connect(this.warning);
    this.chorusLfo = timeScaled(context.createOscillator());
    this.chorusLfo.frequency.value = 0.31;
    this.chorusDepth = context.createGain();
    this.chorusDepth.gain.value = 0.0025;
    this.chorusLfo.connect(this.chorusDepth).connect(this.chorusDelay.delayTime);
    this.chorusLfo.start();

    this.pitchLfo = timeScaled(context.createOscillator());
    this.pitchLfo.frequency.value = 0.47;
    this.pitchDepth = context.createGain();
    this.pitchDepth.gain.value = 0.7;
    this.pitchLfo.connect(this.pitchDepth);
    this.pitchLfo.start();

    this.breathLfo = timeScaled(context.createOscillator());
    this.breathLfo.frequency.value = 0.37;
    this.breathDepth = context.createGain();
    this.breathDepth.gain.value = 0.09;
    this.breathLfo.connect(this.breathDepth).connect(this.tone.gain);
    this.breathLfo.start();

    this.choir = context.createGain();
    this.choir.gain.value = 1;
    // Open fifth + suspended fourth: a floating chord that does not sound like a melody.
    const notes = [1, 4 / 3, 3 / 2, 2, 3, 4];
    for (const [index, ratio] of notes.entries()) {
      const body = timeScaled(context.createOscillator());
      body.type = 'sine';
      body.frequency.value = 116 * ratio;
      const bodyGain = context.createGain();
      bodyGain.gain.value =
        index === 0 ? 0.29 : index === 3 ? 0.08 : index === 4 ? 0.045 : index === 5 ? 0.022 : 0.19;
      body.connect(bodyGain).connect(this.tone);
      this.pitchDepth.connect(body.frequency);
      body.start();
      this.voices.push({ oscillator: body, ratio, gain: bodyGain });

      if (index >= 3) continue;
      // Quiet saw harmonics, shaped by shared vowel bands below, suggest a distant choir.
      const vowel = timeScaled(context.createOscillator());
      vowel.type = 'sawtooth';
      vowel.frequency.value = 116 * ratio;
      vowel.detune.value = index % 2 ? 4 : -4;
      const vowelGain = context.createGain();
      vowelGain.gain.value = 0.12;
      vowel.connect(vowelGain).connect(this.choir);
      this.pitchDepth.connect(vowel.frequency);
      vowel.start();
      this.voices.push({ oscillator: vowel, ratio, gain: vowelGain });
    }
    const bands: [number, number, number][] = [
      [650, 0.85, 0.55],
      [1180, 1.2, 0.35],
      [2250, 1.6, 0.14],
    ];
    for (const [frequency, q, level] of bands) {
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = context.createGain();
      gain.gain.value = level;
      this.choir.connect(filter).connect(gain).connect(this.tone);
      this.formants.push({ filter, gain });
    }

    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.air = timeScaled(context.createBufferSource());
    this.air.buffer = buffer;
    this.air.loop = true;
    this.airFilter = context.createBiquadFilter();
    this.airFilter.type = 'bandpass';
    this.airFilter.frequency.value = 1100;
    this.airFilter.Q.value = 0.65;
    this.airGain = context.createGain();
    this.airGain.gain.value = 0.055;
    this.air.connect(this.airFilter).connect(this.airGain).connect(this.tone);
    this.air.start();
  }

  setRange(range: ElectricSoundRange) {
    this.range = range;
  }

  update(speedMps: number, throttle: number, enabled: boolean) {
    if (this.disposed) return;
    const now = this.context.currentTime;
    const speed = Math.max(0, speedMps);
    const levels = electricSoundLevels(speed, throttle, this.range);
    if (enabled !== this.enabled) {
      this.enabled = enabled;
      this.output.gain.cancelScheduledValues(now);
      this.output.gain.setValueAtTime(this.output.gain.value, now);
      if (enabled) this.output.gain.linearRampToValueAtTime(1, now + 0.3);
      else this.output.gain.setTargetAtTime(0, now, 0.045);
    }
    this.warning.gain.setTargetAtTime(levels.warning, now, 0.08);
    this.motor.gain.setTargetAtTime(levels.motor, now, 0.08);
    const baseHz = 116 + Math.min(speed, this.range.fadeEndMps) * 4 + Math.abs(throttle) * 4;
    for (const voice of this.voices) {
      voice.oscillator.frequency.setTargetAtTime(baseHz * voice.ratio, now, 0.08);
    }
    const motorHz = 72 + Math.min(speed, this.range.motorFadeEndMps) * 7 + Math.abs(throttle) * 12;
    this.motorFundamental.frequency.setTargetAtTime(motorHz, now, 0.07);
    this.motorHarmonic.frequency.setTargetAtTime(motorHz * 2.01, now, 0.07);
    this.airFilter.frequency.setTargetAtTime(1000 + speed * 65, now, 0.1);
  }

  silence() {
    if (!this.disposed) {
      this.enabled = false;
      const now = this.context.currentTime;
      this.output.gain.cancelScheduledValues(now);
      this.output.gain.setValueAtTime(this.output.gain.value, now);
      this.output.gain.setTargetAtTime(0, now, 0.045);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const { oscillator, gain } of this.voices) {
      oscillator.stop();
      oscillator.disconnect();
      gain.disconnect();
    }
    this.pitchLfo.stop();
    this.pitchLfo.disconnect();
    this.pitchDepth.disconnect();
    this.breathLfo.stop();
    this.breathLfo.disconnect();
    this.breathDepth.disconnect();
    this.chorusLfo.stop();
    this.chorusLfo.disconnect();
    this.chorusDepth.disconnect();
    this.chorusDelay.disconnect();
    this.chorusGain.disconnect();
    this.air.stop();
    this.air.disconnect();
    this.motorFundamental.stop();
    this.motorFundamental.disconnect();
    this.motorHarmonic.stop();
    this.motorHarmonic.disconnect();
    this.motorHarmonicGain.disconnect();
    this.airFilter.disconnect();
    this.airGain.disconnect();
    for (const { filter, gain } of this.formants) {
      filter.disconnect();
      gain.disconnect();
    }
    this.choir.disconnect();
    this.tone.disconnect();
    this.warning.disconnect();
    this.motor.disconnect();
    this.output.disconnect();
  }
}
