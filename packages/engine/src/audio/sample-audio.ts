import { timeScaled } from './time-scale';
import { loadSound } from './sound-bank';

/** One proximity-controlled loop backed by a decoded audio file. */
export class SampleLoop {
  readonly loadComplete: Promise<void>;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode;
  private disposed = false;
  private level = 0;

  constructor(
    private context: AudioContext,
    destination: AudioNode,
    sound: string,
    private volume = 1,
    private envelope: {
      loop?: boolean;
      attackSeconds?: number;
      releaseSeconds?: number;
      /** The caller supplies the lifecycle fade; only bridge adjacent simulation frames. */
      followLevel?: boolean;
      /** Play the intro once, then repeat from this point. */
      loopStartSeconds?: number;
      /** Release the source when the effect is no longer held. */
      stopWhenSilent?: boolean;
    } = { attackSeconds: 0.055, releaseSeconds: 0.055 },
  ) {
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(destination);
    this.loadComplete = loadSound(context, sound)
      .then((buffer) => {
        if (this.disposed) return;
        this.buffer = buffer;
        if (this.level > 0) {
          this.gain.gain.setValueAtTime(0, this.context.currentTime);
          this.start();
          this.setGain(this.level, 0);
        }
      })
      .catch((error) => {
        if (!this.disposed) console.warn('Joy Ride sound could not load.', error);
      });
  }

  private start() {
    if (this.source || !this.buffer) return;
    const source = timeScaled(this.context.createBufferSource());
    source.buffer = this.buffer;
    source.loop = this.envelope.loop ?? true;
    if (this.envelope.loopStartSeconds !== undefined)
      source.loopStart = Math.min(this.envelope.loopStartSeconds, this.buffer.duration);
    source.connect(this.gain);
    source.onended = () => {
      source.disconnect();
      if (this.source === source) this.source = null;
    };
    source.start();
    this.source = source;
  }

  private setGain(next: number, previous: number) {
    const gain = this.gain.gain;
    const now = this.context.currentTime;
    if (this.envelope.followLevel) {
      const current = gain.value;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(current, now);
      gain.linearRampToValueAtTime(next * this.volume, now + 1 / 120);
    } else {
      gain.setTargetAtTime(
        next * this.volume,
        now,
        (next > previous ? this.envelope.attackSeconds : this.envelope.releaseSeconds) ?? 0.055,
      );
    }
  }

  setLevel(level: number) {
    if (this.disposed) return;
    const next = Math.max(0, Math.min(1, level));
    if (next === this.level) return;
    if (!this.envelope.followLevel && next !== 0 && Math.abs(next - this.level) < 0.005) return;
    const previous = this.level;
    this.level = next;
    if (this.level > 0) this.start();
    this.setGain(next, previous);
    if (next === 0 && this.envelope.stopWhenSilent && this.source) {
      this.source.stop(this.context.currentTime + 0.18);
      this.source = null;
    }
  }

  silence() {
    this.setLevel(0);
  }

  dispose() {
    if (this.disposed) return;
    this.silence();
    this.disposed = true;
    this.source?.stop();
    this.source?.disconnect();
    this.source = null;
    this.buffer = null;
    this.gain.disconnect();
  }
}

/** One-shot bank sound with lightweight overlapping voices. */
export class SampleShot {
  readonly loadComplete: Promise<void>;
  private buffer: AudioBuffer | null = null;
  private voices = new Set<AudioBufferSourceNode>();
  private disposed = false;
  private pending: { level: number; playbackRate: number; queuedAt: number } | null = null;

  constructor(
    private context: AudioContext,
    private destination: AudioNode,
    sound: string,
    private volume = 1,
    private options: { queueWhileLoading?: boolean } = {},
  ) {
    this.loadComplete = loadSound(context, sound)
      .then((buffer) => {
        if (this.disposed) return;
        this.buffer = buffer;
        const pending = this.pending;
        this.pending = null;
        if (pending && Date.now() - pending.queuedAt < 2500)
          this.play(pending.level, pending.playbackRate);
      })
      .catch((error) => {
        if (!this.disposed) console.warn('Joy Ride sound could not load.', error);
      });
  }

  play(level = 1, playbackRate = 1) {
    if (this.disposed || level <= 0) return;
    if (!this.buffer) {
      if (this.options.queueWhileLoading)
        this.pending = { level, playbackRate, queuedAt: Date.now() };
      return;
    }
    const source = timeScaled(this.context.createBufferSource());
    const gain = this.context.createGain();
    source.buffer = this.buffer;
    source.playbackRate.value = playbackRate;
    gain.gain.value = Math.min(1, level) * this.volume;
    source.connect(gain).connect(this.destination);
    this.voices.add(source);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      this.voices.delete(source);
    };
    source.start();
  }

  get duration() {
    return this.buffer?.duration ?? 0;
  }

  silence() {
    this.pending = null;
    for (const source of this.voices) source.stop();
    this.voices.clear();
  }

  dispose() {
    this.disposed = true;
    this.silence();
    this.buffer = null;
  }
}
