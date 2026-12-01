import { timeScaled } from './time-scale';
import { soundBank, soundCatalog, type SoundId } from './sound-bank';
import { audioMixDb, gainFromDb } from './audio-mix';

export type CrashClip = 'low' | 'mid' | 'high';
const crashSounds: Record<CrashClip, SoundId> = {
  low: 'collision-soft',
  mid: 'collision-medium',
  high: 'collision-hard',
};
// Exposed for audio diagnostics; selection and decoding belong to the sound bank.
export const crashClipUrls = {
  low: soundCatalog['collision-soft'].url,
  mid: soundCatalog['collision-medium'].url,
  high: soundCatalog['collision-hard'].url,
};

export function crashClipFor(impactSpeedMps: number): CrashClip {
  return impactSpeedMps < 4 ? 'low' : impactSpeedMps < 10 ? 'mid' : 'high';
}

/** Scale impact loudness and subtly pitch the recording by hit speed. */
export function crashPlayback(impactSpeedMps: number, variation: number) {
  const speed = Math.max(0, Math.min(18, impactSpeedMps));
  const intensity = speed / 18;
  return {
    clip: crashClipFor(speed),
    volume: Math.min(1, 0.1 + 0.9 * Math.pow(intensity, 0.8)),
    rate: Math.max(0.9, Math.min(1.06, 0.94 + speed * 0.004 + (variation - 0.5) * 0.06)),
  };
}

type Voice = { source: AudioBufferSourceNode; gain: GainNode };

/** Short recorded impacts on the same master/proximity bus as the engine. */
export class CrashAudio {
  private readonly output: GainNode;
  private readonly clips: Partial<Record<CrashClip, AudioBuffer>> = {};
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
    void this.load();
  }

  private async load() {
    await Promise.all(
      (Object.entries(crashSounds) as [CrashClip, SoundId][]).map(async ([kind, id]) => {
        try {
          const clip = await soundBank(this.context).load(id);
          if (!this.disposed) this.clips[kind] = clip;
        } catch (error) {
          if (!this.disposed) console.warn(`Joy Ride ${kind} crash sound could not load.`, error);
        }
      }),
    );
  }

  play(impactSpeedMps: number) {
    if (this.disposed || !Number.isFinite(impactSpeedMps) || impactSpeedMps < 0.8) return;
    const now = this.context.currentTime;
    if (now < this.nextAt) return;
    const playback = crashPlayback(impactSpeedMps, Math.random());
    const clip = this.clips[playback.clip];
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
    this.output.disconnect();
  }
}
