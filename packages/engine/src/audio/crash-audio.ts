import { timeScaled } from './time-scale';
import { soundBank } from './sound-bank';
import { audioMixDb, gainFromDb } from './audio-mix';

/** Impact speed controls loudness and a restrained half-semitone pitch range. */
export function crashPlayback(impactSpeedMps: number) {
  const speed = Math.max(0, Math.min(18, impactSpeedMps));
  const intensity = speed / 18;
  return {
    volume: Math.min(1, 0.1 + 0.9 * Math.pow(intensity, 0.8)),
    rate: 2 ** ((intensity - 0.5) / 12),
  };
}

type Voice = { source: AudioBufferSourceNode; gain: GainNode };

/** Short recorded impacts on the same master/proximity bus as the engine. */
export class CrashAudio {
  private readonly output: GainNode;
  readonly loadComplete: Promise<void>;
  private clip: AudioBuffer | null = null;
  private readonly voices: Voice[] = [];
  private nextAt = 0;
  private disposed = false;

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode = context.destination,
  ) {
    this.output = context.createGain();
    this.output.gain.value = gainFromDb(audioMixDb.collision);
    this.output.connect(destination);
    this.loadComplete = soundBank(context)
      .load('collision')
      .then((clip) => {
        if (!this.disposed) this.clip = clip;
      })
      .catch((error) => {
        if (!this.disposed) console.warn('Joy Ride collision sound could not load.', error);
      });
  }

  play(impactSpeedMps: number) {
    if (this.disposed || !Number.isFinite(impactSpeedMps) || impactSpeedMps < 0.8) return;
    const now = this.context.currentTime;
    if (now < this.nextAt) return;
    const playback = crashPlayback(impactSpeedMps);
    const clip = this.clip;
    if (!clip) return;
    this.nextAt = now + 0.16;

    const source = timeScaled(this.context.createBufferSource());
    const gain = this.context.createGain();
    source.buffer = clip;
    source.playbackRate.value = playback.rate;
    gain.gain.value = playback.volume;
    source.connect(gain).connect(this.output);
    const voice = { source, gain };
    this.voices.push(voice);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      const index = this.voices.indexOf(voice);
      if (index >= 0) this.voices.splice(index, 1);
    };
    source.start(now);
  }

  silence() {
    for (const voice of this.voices) {
      try {
        voice.source.stop();
      } catch {
        /* already ended */
      }
    }
    this.nextAt = 0;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.silence();
    this.clip = null;
    this.output.disconnect();
  }
}
