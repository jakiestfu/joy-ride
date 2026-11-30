import { timeScaled } from './time-scale';
import type { VehiclePreset } from '../vehicle/presets';
import { audioMixDb, gainFromDb } from './audio-mix';

const cylinderCounts: Record<string, number> = {
  i3: 3,
  i4: 4,
  boxer4: 4,
  i5: 5,
  i6: 6,
  v6: 6,
  v6tt: 6,
  flat6: 6,
  v8cross: 8,
  v8tt: 8,
  v8flat: 8,
  v10: 10,
  v12: 12,
};

/** Synthetic wind-down tail when the procedural engine stops. */
export class EngineShutdownAudio {
  private readonly output: GainNode;
  private readonly noise: AudioBuffer;
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private disposed = false;

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode = context.destination,
  ) {
    this.output = context.createGain();
    this.output.gain.value = gainFromDb(audioMixDb.engineShutdown);
    this.output.connect(destination);
    this.noise = context.createBuffer(1, Math.ceil(context.sampleRate), context.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  private run(source: AudioScheduledSourceNode, when: number, duration: number) {
    this.sources.add(source);
    source.onended = () => {
      source.disconnect();
      this.sources.delete(source);
    };
    source.start(when);
    source.stop(when + duration);
  }

  private tone(
    when: number,
    duration: number,
    startHz: number,
    endHz: number,
    level: number,
    cutoff: number,
    shape: OscillatorType = 'sawtooth',
  ) {
    const ctx = this.context;
    const oscillator = timeScaled(ctx.createOscillator());
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(startHz, when);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), when + duration);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.linearRampToValueAtTime(level, when + Math.min(0.025, duration * 0.3));
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    oscillator.connect(filter).connect(envelope).connect(this.output);
    oscillator.addEventListener(
      'ended',
      () => {
        filter.disconnect();
        envelope.disconnect();
      },
      { once: true },
    );
    this.run(oscillator, when, duration);
  }

  private hiss(when: number, duration: number, centerHz: number, level: number) {
    const ctx = this.context;
    const source = timeScaled(ctx.createBufferSource());
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = centerHz;
    filter.Q.value = 0.7;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.linearRampToValueAtTime(level, when + Math.min(0.014, duration * 0.25));
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter).connect(envelope).connect(this.output);
    source.addEventListener(
      'ended',
      () => {
        filter.disconnect();
        envelope.disconnect();
      },
      { once: true },
    );
    this.run(source, when, duration);
  }

  /** Returns the time needed for the shutdown tail. */
  stop(preset: VehiclePreset): number {
    if (this.disposed) return 0;
    this.cancel();
    const now = this.context.currentTime + 0.01;
    const cylinders = cylinderCounts[preset.sound.engineId] ?? 6;
    const heaviness = Math.max(0.8, Math.min(1.3, Math.sqrt(preset.massKg / 1400)));
    const pitch = (75 + cylinders * 3) / heaviness;
    this.tone(now, 0.48, pitch, pitch * 0.38, 0.09, 280, 'triangle');
    for (let i = 0; i < 4; i++) {
      const at = now + i * (0.095 + i * 0.022);
      this.tone(
        at,
        0.08,
        pitch * (0.9 - i * 0.16),
        pitch * (0.72 - i * 0.13),
        0.055 * (1 - i * 0.18),
        240,
        'sawtooth',
      );
    }
    this.hiss(now + 0.4, 0.1, 360, 0.045); // final mechanical clunk
    return 0.55;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancel();
    this.output.disconnect();
  }

  private cancel() {
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
  }
}
