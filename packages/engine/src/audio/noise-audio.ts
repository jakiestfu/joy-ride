import { timeScaled } from './time-scale';

const buffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(context: BaseAudioContext) {
  let buffer = buffers.get(context);
  if (buffer) return buffer;
  buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 2), context.sampleRate);
  const data = buffer.getChannelData(0);
  let low = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    low += 0.025 * (white - low);
    data[i] = white * 0.25 + low * 2.3;
  }
  // Close the repeating boundary; the highpass removes this slow correction.
  const drift = data[data.length - 1] - data[0];
  for (let i = 0; i < data.length; i++) data[i] -= drift * (i / (data.length - 1));
  buffers.set(context, buffer);
  return buffer;
}

type Voice = { source: AudioBufferSourceNode; gain: GainNode };

/** Context-shared generated noise, shaped per effect and released while idle. */
export class NoiseLoop {
  private readonly highpass: BiquadFilterNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly voices = new Set<Voice>();
  private current: Voice | null = null;
  private disposed = false;
  private level = 0;

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
    kind: 'flame' | 'ghost',
    private readonly volume: number,
  ) {
    this.highpass = context.createBiquadFilter();
    this.highpass.type = 'highpass';
    this.highpass.frequency.value = kind === 'flame' ? 70 : 220;
    this.highpass.Q.value = 0.55;
    this.lowpass = context.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = kind === 'flame' ? 1800 : 950;
    this.lowpass.Q.value = 0.65;
    this.highpass.connect(this.lowpass).connect(destination);
  }

  setLevel(level: number) {
    if (this.disposed) return;
    const next = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
    if (next === this.level) return;
    this.level = next;
    const now = this.context.currentTime;
    if (next <= 0) {
      const voice = this.current;
      if (!voice) return;
      this.current = null;
      voice.gain.gain.setTargetAtTime(0, now, 0.035);
      voice.source.stop(now + 0.18);
      return;
    }
    if (!this.current) {
      const source = timeScaled(this.context.createBufferSource());
      const gain = this.context.createGain();
      source.buffer = noiseBuffer(this.context);
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain).connect(this.highpass);
      const voice = { source, gain };
      this.voices.add(voice);
      this.current = voice;
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        this.voices.delete(voice);
        if (this.current === voice) this.current = null;
      };
      source.start();
    }
    this.current.gain.gain.setTargetAtTime(next * this.volume, now, 0.065);
  }

  silence() {
    this.setLevel(0);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.current = null;
    this.level = 0;
    for (const voice of this.voices) {
      voice.source.stop();
      voice.source.disconnect();
      voice.gain.disconnect();
    }
    this.voices.clear();
    this.highpass.disconnect();
    this.lowpass.disconnect();
  }
}
