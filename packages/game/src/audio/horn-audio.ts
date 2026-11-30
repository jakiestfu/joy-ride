import { timeScaled } from './time-scale';
import type { HornProfile } from '../vehicle/presets';
import { audioMixDb, gainFromDb } from './audio-mix';

type HornVoice = {
  envelope: GainNode;
  oscillators: OscillatorNode[];
  filters: BiquadFilterNode[];
  gains: GainNode[];
};

/** Held, dual-note car horn synthesized entirely with Web Audio nodes. */
export class HornAudio {
  private voice: HornVoice | null = null;
  private disposed = false;
  private pressed = false;

  constructor(
    private readonly context: AudioContext,
    private profile: HornProfile,
    private readonly destination: AudioNode = context.destination,
  ) {}

  setProfile(profile: HornProfile) {
    this.profile = profile;
    if (this.pressed) {
      this.release();
      this.start();
    }
  }

  setPressed(pressed: boolean) {
    if (this.disposed || this.pressed === pressed) return;
    this.pressed = pressed;
    if (pressed) this.start();
    else this.release();
  }

  private start() {
    const now = this.context.currentTime;
    const { lowHz, highHz, tone, level } = this.profile;
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(
      gainFromDb(audioMixDb.horn) * level,
      now + (tone === 'electronic' ? 0.012 : tone === 'trumpet' ? 0.032 : 0.022),
    );
    envelope.connect(this.destination);
    const voice: HornVoice = { envelope, oscillators: [], filters: [], gains: [] };
    for (const [index, frequency] of [lowHz, highHz].entries()) {
      const oscillator = timeScaled(this.context.createOscillator());
      oscillator.type = tone === 'electronic' ? 'triangle' : 'sawtooth';
      oscillator.frequency.value = frequency;
      oscillator.detune.value = index ? 2 : -2;
      const filter = this.context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = tone === 'trumpet' ? 2300 : tone === 'electronic' ? 1050 : 1600;
      filter.Q.value = tone === 'trumpet' ? 0.8 : 0.55;
      const gain = this.context.createGain();
      gain.gain.value = index ? 0.55 : 0.7;
      oscillator.connect(filter).connect(gain).connect(envelope);
      oscillator.start(now);
      voice.oscillators.push(oscillator);
      voice.filters.push(filter);
      voice.gains.push(gain);
    }
    this.voice = voice;
  }

  private release() {
    const voice = this.voice;
    if (!voice) return;
    this.voice = null;
    const now = this.context.currentTime;
    voice.envelope.gain.cancelScheduledValues(now);
    voice.envelope.gain.setTargetAtTime(0, now, 0.022);
    let remaining = voice.oscillators.length;
    for (const oscillator of voice.oscillators) {
      oscillator.addEventListener(
        'ended',
        () => {
          oscillator.disconnect();
          if (--remaining === 0) {
            voice.filters.forEach((filter) => filter.disconnect());
            voice.gains.forEach((gain) => gain.disconnect());
            voice.envelope.disconnect();
          }
        },
        { once: true },
      );
      oscillator.stop(now + 0.16);
    }
  }

  silence() {
    this.pressed = false;
    this.release();
  }

  dispose() {
    if (this.disposed) return;
    this.silence();
    this.disposed = true;
  }
}
